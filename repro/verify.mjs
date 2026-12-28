import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeRequest, summarize } from './probe.mjs';

const bytes = readFileSync(new URL('./live-sanitized.json', import.meta.url));
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '24c731d5551c011adefb2d007390703d55ac37e65140f3aa522ff22ffd7b1bf9',
  'archived capture SHA-256 mismatch');
const capture = JSON.parse(bytes);
assert.equal(capture.runnerHash, 'c2e4fa03396e90280faabac206980314d33b7d52a24b06fa0be3d46f556e687d');
assert.deepEqual(capture.configFacts, {
  api: 'openai-responses', routeFlag: 'unset', modelFlag: 'unset', effective: false,
});
assert.deepEqual([capture.completedPairs, capture.realSettingsEdited, capture.stopped], [true, false, undefined]);
assert.deepEqual([capture.transportCalls, capture.sent, capture.rows.length, capture.maxRequests,
  capture.denied, capture.retries], [6, 6, 6, 6, 0, 0]);

const observed = [
  // scenario, return required count, recognized keys, empty strings, native behavior
  ['none', 2, ['group', 'tag'], 2, 'not-run'],
  ['none', 0, [], 0, 'not-run'],
  ['filter', 2, ['group', 'tag'], 1, 'not-run'],
  ['filter', 0, ['group'], 0, 'not-run'],
  ['native', 6, ['tree', 'task', 'report', 'annotation', 'status', 'limit'], 4, 'not-run'],
  ['native', null, ['status', 'limit'], 0, 'success'],
];
let tokens = 0;
for (const [i, row] of capture.rows.entries()) {
  const [scenario, requiredCount, keys, emptyStrings, native] = observed[i];
  const on = i % 2 === 1;
  assert.equal(row.scenario, scenario);
  assert.equal(row.variant, on ? 'model-flag-on' : 'baseline');
  assert.equal(row.strict, on ? false : 'omitted');
  assert.equal(row.requiredCount, 0);
  assert.equal(row.onlyChangeIsStrict, on ? true : undefined);
  assert.deepEqual(row.echo, { strict: !on, requiredCount });
  assert.deepEqual([row.httpCalls, row.httpStatus, row.oneToolCall, row.rawMatchesSDK], [1, 200, true, true]);
  assert.deepEqual([row.keys, row.unexpectedKeys, row.emptyStrings, row.nulls], [keys, 0, emptyStrings, 0]);
  assert.deepEqual([row.exact, row.requestedValuesPreserved, row.native], [on, true, native]);
  assert.equal(row.released, scenario === 'native' ? true : undefined);
  tokens += row.tokens;
}
assert.equal(tokens, 21907);
console.log(`历史脱敏记录：6 个请求，3 对，0 次重试，接口报告 ${tokens} token。`);

// Deterministic fixtures, not a claim about how any server normalizes tools.
const baseline = makeRequest('synthetic', false);
const changed = makeRequest('synthetic', true);
const expected = structuredClone(baseline);
assert.equal(Object.hasOwn(expected.tools[0], 'strict'), false);
assert.deepEqual(expected.tools[0].parameters.required, []);
expected.tools[0].strict = false;
assert.deepEqual(changed, expected);
const reply = (tool, args) => ({ status: 'completed', tools: [tool], output: [
  { type: 'function_call', name: tool.name, arguments: JSON.stringify(args) },
] });
const strictTool = structuredClone(baseline.tools[0]);
strictTool.strict = true;
strictTool.parameters.required = ['group', 'tag'];
const before = summarize(reply(strictTool, { group: 'blue', tag: '' }));
const after = summarize(reply(changed.tools[0], { group: 'blue' }));
assert.deepEqual(before.echo, { strict: true, requiredCount: 2 });
assert.deepEqual(after.echo, { strict: false, requiredCount: 0 });
assert.deepEqual([before.arguments.exact, after.arguments.exact], [false, true]);
const withoutRequired = structuredClone(changed.tools[0]);
delete withoutRequired.parameters.required;
assert.deepEqual(summarize(reply(withoutRequired, { group: 'blue' })).echo,
  { strict: false, requiredCount: null });
assert.equal(summarize({ ...reply(withoutRequired, {}), tools: undefined }).echo, null);
console.log('合成模拟：请求对仅差 strict；已区分空 required、未回显 required 和无工具回显。未联网。');
