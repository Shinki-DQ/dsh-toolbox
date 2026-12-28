import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { main, makeRequest, summarize, testHooks } from './probe.mjs';

const env = {
  DSH_REPRO_RESPONSES_URL: 'https://service.invalid/v1/responses',
  DSH_REPRO_MODEL: 'synthetic-model', DSH_REPRO_API_KEY: 'test-only-token',
};
const unexpected = () => { assert.fail('Unexpected environment or transport access'); };

test('no opt-in: help and invalid arguments do not read any environment or send', async () => {
  for (const [args, code] of [[[], 0], [['--help'], 0], [['--online', 'extra'], 2], [['--online=true'], 2]]) {
    assert.equal(await main(args, { getEnv: unexpected, send: unexpected, print() {} }), code);
  }
});

test('online with unsafe or incomplete config does not send', async () => {
  const rejected = ['http://service.invalid/responses', 'https://u:p@service.invalid/responses',
    'https://@service.invalid/responses', 'https://service.invalid/responses?secret=x',
    'https://service.invalid/responses#', 'https://service.invalid/base', 'https:\\service.invalid\\responses'];
  for (const input of [{}, { ...env, DSH_REPRO_API_KEY: 'test\n' }, ...rejected.map(DSH_REPRO_RESPONSES_URL => (
    { ...env, DSH_REPRO_RESPONSES_URL }))]) {
    let sent = false;
    assert.equal(await main(['--online'], { getEnv: () => input, send() { sent = true; }, print() {} }), 2);
    assert.equal(sent, false);
  }
});

test('one pair crosses the fake transport; reports only allowlisted summaries', async () => {
  const requests = [];
  const prints = [];
  const code = await main(['--online'], {
    getEnv: () => env,
    print: text => prints.push(text),
    send: async (_, body) => {
      requests.push(body);
      return { httpStatus: 200, outcome: 'parsed', ...summarize({
        status: 'completed', secret: env.DSH_REPRO_API_KEY,
        output: [{ type: 'function_call', name: 'sample_list', arguments: JSON.stringify({ group: 'blue',
          ...(!Object.hasOwn(body.tools[0], 'strict') ? { 'private-key-name': 'private-value' } : {}),
        }) }],
      }) };
    },
  });
  assert.equal(code, 0);
  assert.equal(requests.length, 2);
  const modified = structuredClone(requests[0]);
  modified.tools[0].strict = false;
  assert.deepEqual(requests[1], modified);
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].max_output_tokens, 768);
  assert.deepEqual(JSON.parse(prints[0]).rows.map(r => [r.echo, r.arguments.exact]), [[null, false], [null, true]]);
  for (const sensitive of [...Object.values(env), 'private-key-name', 'private-value']) {
    assert(!prints.join('\n').includes(sensitive));
  }
});

test('no retry, auth/redirect stop, schema rejection can be compared; errors are not printed', async () => {
  for (const [reply, count] of [
    [{ httpStatus: 307, outcome: 'redirect-blocked' }, 1], [{ httpStatus: 401, outcome: 'http-error' }, 1],
    [{ httpStatus: 429, outcome: 'http-error' }, 1], [{ outcome: 'timeout' }, 1],
    [new Error('do-not-print-this'), 1], [{ httpStatus: 400, outcome: 'http-error' }, 2],
  ]) {
    let calls = 0;
    assert.equal(await main(['--online'], {
      getEnv: () => env,
      send() { calls++; if (reply instanceof Error) throw reply; return reply; },
      print: text => assert(!text.includes('do-not-print-this')),
    }), 1);
    assert.equal(calls, count);
  }
});

test('no recognized or parseable call does not masquerade as empty arguments', () => {
  const call = { type: 'function_call', name: 'sample_list', arguments: '{}' };
  for (const output of [[], [call, call], [{ ...call, name: 'unsolicited' }],
    [{ ...call, arguments: '{' }], [{ ...call, arguments: '[]' }]]) {
    assert.equal(summarize({ output }).arguments, null);
  }
  assert.deepEqual(summarize({ output: [call] }).arguments, {
    keys: [], unexpectedKeys: 0, emptyStrings: 0, nulls: 0, exact: false,
  });
});

test('HTTPS transport wiring uses an injected in-memory request, never real sockets', async () => {
  const config = { url: new URL(env.DSH_REPRO_RESPONSES_URL), key: env.DSH_REPRO_API_KEY };
  for (const [status, data, outcome] of [
    [307, '', 'redirect-blocked'], [200, 'not-json-or-secret', 'invalid-json'],
    [200, 'x'.repeat(256 * 1024 + 1), 'response-too-large'], [200, '{}', 'parsed'],
  ]) {
    let count = 0;
    const result = await testHooks.sendOnce(config, makeRequest('synthetic', false), (url, options, receive) => {
      count++;
      assert.equal(url.protocol, 'https:');
      assert.equal(options.agent, false);
      assert.equal(options.rejectUnauthorized, true);
      assert(options.signal instanceof AbortSignal);
      assert.equal(options.headers.authorization, `Bearer ${config.key}`);
      const req = new EventEmitter();
      req.end = payload => {
        assert.equal(Buffer.byteLength(payload), options.headers['content-length']);
        const res = Object.assign(new EventEmitter(), { statusCode: status, destroy() {} });
        receive(res);
        res.emit('data', Buffer.from(data));
        res.emit('end');
      };
      return req;
    });
    assert.equal(count, 1);
    assert.equal(result.outcome, outcome);
    assert(!JSON.stringify(result).includes('not-json-or-secret'));
  }
});
