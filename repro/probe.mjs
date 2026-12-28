import { request } from 'node:https';
import { pathToFileURL } from 'node:url';

const NAME = 'sample_list';
const MAX_BYTES = 256 * 1024;
const DEADLINE_MS = 20_000;

export function makeRequest(model, enabled) {
  return {
    model,
    input: 'Call sample_list once for entries with group blue. No other filter. Omit all unspecified fields.',
    store: false,
    stream: false,
    max_output_tokens: 768,
    tools: [{
      type: 'function', name: NAME, description: 'List entries. With no filters it lists all entries.',
      parameters: {
        type: 'object', properties: { group: { type: 'string' }, tag: { type: 'string' } },
        required: [], additionalProperties: false,
      },
      ...(enabled ? { strict: false } : {}),
    }],
  };
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function summarize(body) {
  const tool = Array.isArray(body?.tools)
    ? body.tools.find(t => t?.type === 'function' && t.name === NAME) : undefined;
  const echo = tool ? {
    strict: !Object.hasOwn(tool, 'strict') ? 'omitted' : typeof tool.strict === 'boolean' ? tool.strict : 'other',
    requiredCount: Array.isArray(tool.parameters?.required) ? tool.parameters.required.length : null,
  } : null;
  const responseState = ['completed', 'failed', 'incomplete', 'in_progress', 'queued', 'cancelled'].includes(body?.status)
    ? body.status : 'unreported';
  const calls = Array.isArray(body?.output) ? body.output.filter(item => item?.type === 'function_call') : [];
  const oneToolCall = calls.length === 1 && calls[0].name === NAME;
  let args;
  if (oneToolCall && typeof calls[0].arguments === 'string') {
    try { args = JSON.parse(calls[0].arguments); } catch { /* no argument summary */ }
  }
  const known = record(args) ? ['group', 'tag'].filter(k => Object.hasOwn(args, k)) : null;
  return {
    responseState, echo, oneToolCall,
    arguments: known ? {
      keys: known,
      unexpectedKeys: Object.keys(args).length - known.length,
      emptyStrings: Object.values(args).filter(v => v === '').length,
      nulls: Object.values(args).filter(v => v === null).length,
      exact: Object.keys(args).length === 1 && args.group === 'blue',
    } : null,
  };
}

function readConfig(env) {
  const { DSH_REPRO_RESPONSES_URL: address, DSH_REPRO_MODEL: model, DSH_REPRO_API_KEY: key } = env;
  if (!address || address.length > 2048 || address.trim() !== address || /[?#\\\s]/u.test(address)) return null;
  if (!model || model.length > 200 || /[\u0000-\u001f\u007f]/u.test(model) || model.trim() !== model) return null;
  if (!/^[\x21-\x7e]{1,2048}$/u.test(key ?? '')) return null;
  let url;
  try { url = new URL(address); } catch { return null; }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password ||
    !url.pathname.endsWith('/responses') || !/^https:\/\/[^/@]+(?:\/|$)/iu.test(address)) return null;
  return { url, model, key };
}

// No shared agent, automatic redirect, or retry. Abort applies to the whole exchange.
function sendOnce(config, body, httpsRequest = request) {
  const payload = JSON.stringify(body);
  const signal = AbortSignal.timeout(DEADLINE_MS);
  return new Promise(resolve => {
    const finish = result => resolve(result);
    const req = httpsRequest(config.url, {
      agent: false, method: 'POST', signal, rejectUnauthorized: true,
      headers: {
        'content-type': 'application/json', accept: 'application/json',
        'accept-encoding': 'identity', 'content-length': Buffer.byteLength(payload),
        authorization: `Bearer ${config.key}`,
      },
    }, res => {
      const httpStatus = res.statusCode;
      res.on('error', () => finish({ httpStatus, outcome: signal.aborted ? 'timeout' : 'transport-error' }));
      if (httpStatus < 200 || httpStatus >= 300) {
        finish({ httpStatus, outcome: httpStatus >= 300 && httpStatus < 400 ? 'redirect-blocked' : 'http-error' });
        res.destroy();
        return;
      }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          finish({ httpStatus, outcome: 'response-too-large' });
          res.destroy();
        } else chunks.push(chunk);
      });
      res.on('end', () => {
        let result;
        try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
        catch { return finish({ httpStatus, outcome: 'invalid-json' }); }
        if (!record(result)) return finish({ httpStatus, outcome: 'invalid-json' });
        finish({ httpStatus, outcome: 'parsed', ...summarize(result) });
      });
    });
    req.on('error', () => finish({ outcome: signal.aborted ? 'timeout' : 'transport-error' }));
    req.end(payload);
  });
}

export async function main(args, { getEnv = () => process.env, send = sendOnce, print = console.log } = {}) {
  if (!args.length || (args.length === 1 && args[0] === '--help')) {
    print('默认离线，不读取配置。离线复核：node verify.mjs。可选在线说明见 README.md。');
    return 0;
  }
  if (args.length !== 1 || args[0] !== '--online') {
    print('参数无效：只接受 --help 或 --online。');
    return 2;
  }
  const config = readConfig(getEnv());
  if (!config) {
    print('未发送：请按 README.md 设置三项专用环境变量及完整 HTTPS /responses 端点。');
    return 2;
  }
  const rows = [];
  for (const enabled of [false, true]) {
    let observed;
    try { observed = await send(config, makeRequest(config.model, enabled)); }
    catch { observed = { outcome: 'transport-error' }; }
    rows.push({ strictSent: enabled ? false : 'omitted', ...observed });
    // A schema error on omission can be a useful contrast; otherwise stop on failure.
    if (observed.outcome !== 'parsed' && !([400, 422].includes(observed.httpStatus) && observed.outcome === 'http-error')) break;
  }
  print(JSON.stringify({ kind: 'independent-synthetic-pair', rows }, null, 2));
  return rows.length === 2 && rows.every(row => row.outcome === 'parsed' &&
    row.responseState === 'completed' && row.arguments !== null) ? 0 : 1;
}

export const testHooks = { sendOnce };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch { console.log('未能完成探测；未输出诊断详情。'); process.exitCode = 1; }
}
