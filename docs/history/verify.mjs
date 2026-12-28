import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const e = JSON.parse(readFileSync(new URL('./evidence.json', import.meta.url), 'utf8'));
assert.equal(e.schemaVersion, 1);
assert.deepEqual(e.usageColumns, ['requests', 'missingUsage', 'missingCache', 'input', 'reportedCacheRead', 'inputWithUnknownCache', 'output']);

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const combined = (rows) => e.usageColumns.map((_, i) => sum(rows.map((r) => r[i])));
const pct = (ratio) => `${(ratio * 100).toFixed(2)}%`;
function usage(row) {
  assert.equal(row.length, 7);
  assert.ok(row.every((n) => Number.isSafeInteger(n) && n >= 0));
  const [requests, missingUsage, missingCache, input, cache, unknownInput, output] = row;
  assert.ok(requests > 0 && input > 0);
  assert.ok(missingUsage + missingCache <= requests);
  assert.ok(cache + unknownInput <= input);
  assert.equal(missingCache === 0, unknownInput === 0);
  return { requests, missingUsage, missingCache, input, output, low: cache / input,
    high: (cache + unknownInput) / input, nonRead: [input - cache - unknownInput, input - cache] };
}
function printUsage(label, row) {
  const { requests, missingUsage, missingCache, input, output, low, high, nonRead } = usage(row);
  console.log(`${label}: ${requests} 请求（${missingUsage} 缺 usage，${missingCache} 缺缓存字段）；输入 ${input}，输出 ${output}；缓存 ${pct(low)}–${pct(high)}，非缓存读输入 ${nonRead.join('–')}${missingUsage ? '（仅已观测子集）' : ''}`);
}

const { first, followup, second, longFirstInput, reserveGuidanceChars } = e.cache;
const totalFirst = combined(Object.values(first));
const totalSecond = combined(Object.values(second));
assert.deepEqual(totalFirst, [61, 0, 12, 223295, 144896, 42420, 3014]);
assert.deepEqual(totalSecond, [91, 0, 16, 474149, 331177, 76354, 6769]);
for (const group of [first, followup, second]) {
  for (const [id, row] of Object.entries(group)) printUsage(id, row);
}
printUsage('E01 合计（含停止臂，不重复计追问）', totalFirst);
printUsage('E02 合计', totalSecond);
const borrowFollowup = usage(followup.borrow);
const syncFollowup = usage(followup.sync);
assert.ok(syncFollowup.low > borrowFollowup.high);
assert.ok(syncFollowup.nonRead[1] < borrowFollowup.nonRead[0]);
assert.ok(usage(first['E01-first-sync']).low < usage(first['E01-first-borrow']).high);
assert.ok(usage(first['E01-rotate-sync']).low < usage(first['E01-rotate-borrow']).high);
for (const stage of ['short', 'long']) {
  const borrow = usage(second[`E02-${stage}-${stage === 'long' ? 'borrow-recovered' : 'borrow'}`]);
  const retain = usage(second[`E02-${stage}-retain`]);
  const sync = usage(second[`E02-${stage}-sync`]);
  assert.ok(retain.requests < borrow.requests && retain.input < borrow.input);
  assert.ok(sync.requests > retain.requests && sync.input > retain.input);
}
assert.equal(reserveGuidanceChars, 8534);
assert.deepEqual(longFirstInput, { retain: 5412, sync: 3195 });
const longRetain = usage(second['E02-long-retain']);
const longSync = usage(second['E02-long-sync']);
assert.ok(longSync.nonRead[0] <= longRetain.nonRead[0] && longSync.nonRead[1] >= longRetain.nonRead[1]);
const deltas = ['input', 'output'].map((k) => (longSync[k] / longRetain[k] * 100 - 100).toFixed(1));
assert.deepEqual(deltas, ['21.5', '96.4']);
console.log(`E02 长题同步相对仅留用：全程输入 +${deltas[0]}%，输出 +${deltas[1]}%`);

for (const [id, n] of Object.entries(e.natural)) {
  assert.equal(sum(n.byCase.flat()), n.usage[0]);
  assert.deepEqual(n.adoption, [id === 'E06' ? 2 : 0, 2]);
  printUsage(`${id} 自然案例（${n.policy} ${n.adoption.join('/')}）`, n.usage);
}
assert.equal(e.natural.E03.fixtureCommandDenials, 20);
assert.equal(e.natural.E04.undeclaredEdits, 3);
assert.deepEqual(e.natural.E05.segments, [20, 0, 24]);
assert.equal(sum(e.natural.E05.segments), e.natural.E05.usage[0]);
assert.deepEqual(e.natural.E06.limitsPerCase, [14, 12, 4, 2]);
assert.ok(e.natural.E06.byCase.every((r) => r.every((v, i) => v <= e.natural.E06.limitsPerCase[i])));
assert.equal(e.natural.E06.naturalTemporaryObserved, false);
assert.equal(e.natural.E06.emptyFinish, 1);

const m = e.maintenance;
for (const [id, values] of Object.entries(m.runs)) {
  assert.equal(values.length, m.columns.length);
  const [ok, bad, count, input, output, failed, upstream, finish, empty, closure, review] = values;
  assert.ok(count < ok + bad && !review);
  assert.ok(failed === null || (failed > 0 && failed <= ok));
  assert.deepEqual([input === null, output === null], [count === 0, count === 0]);
  console.log(`${id}: 出站 ${ok + bad}，usage 缺 ${ok + bad - count}；已知输入/输出 ${input ?? '未知'}/${output ?? '未知'}；流错误证实 ${upstream === true}；有效/空 finish ${finish}/${empty}；正常结束响应 ${closure}；评审未开始`);
}
const r1 = m.runs['E07-recovery-1'];
const r2 = m.runs['E07-recovery-2'];
assert.deepEqual([0, 2, 3, 4].map((i) => r1[i] + r2[i]), [21, 19, 210177, 4720]);
assert.equal(m.runs['E07-pages'][5], 9);
assert.equal(m.runs['E07-pages'][6], null);
assert.deepEqual(r2.slice(6), [true, 0, 0, true, false]);
assert.deepEqual([m.offlineStreamCases, m.offlineStreamOutbound], [3, 0]);

assert.deepEqual(e.firstCall['E08-oldWindow'], ['first-rejected', 'modified-retry-rejected', 'identical-retry-rejected', 'different-action-success']);
assert.deepEqual(e.firstCall['E08-nativeFixture'], { calls: 92, expectedRejections: 36, oldExpectedRejections: 2, newFullFirstSucceeded: true, newModelRequests: 0 });
assert.deepEqual(e.firstCall['E09-dailyNativeRead'], ['first-rejected', 'not-retried']);
assert.deepEqual(e.search.rankings.slice(0, 3).map((r) => r.slice(1)), [[3, 3, 1, 1], [3, 3, 1, 1], [null, null, 1, 1]]);
assert.ok(e.search.rankings.every((r) => r[3] === 1 && r[4] === 1));
for (const [query, daily, old, four, fourteen] of e.search.rankings) {
  console.log(`E09/E10「${query}」：七日用 ${daily ?? (e.search.unobservedDailyRows.includes(query) ? '未测' : '无结果')}；四项旧/新 ${old ?? '无结果'}/${four}；十四项新 ${fourteen}`);
}
const f = e.fields;
assert.equal(f.routes.length, 2);
assert.equal(f.outbound, 0);
const scenarios = new Map(f.sameRowsPerRoute.map(([id, ...values]) => [id, values]));
assert.deepEqual([...scenarios], [
  ['direct-full', [3, 4, 1, 6, 'reject', 0]], ['ignore-plan', [3, 5, 1, 6, 'reject', 0]],
  ['follow-plan', [3, 5, 1, 2, 'accept', 0]], ['no-options', [3, 5, 1, 0, 'accept', 0]],
  ['stop-if-forced', [3, 4, 0, null, 'not-called', 0]], ['hypothetical-subset', [3, 5, 1, 2, 'accept', 0]],
]);
const fieldRows = f.routes.flatMap(() => [...scenarios.values()]);
const observed = (outcome) => fieldRows.filter((r) => r[4] === outcome).length;
assert.deepEqual([fieldRows.length, observed('reject'), observed('accept'), observed('not-called')], [12, 4, 6, 2]);
console.log('E10 预检：12 个脚本会话，4 首拒 / 4 实际方案首成 / 2 未调用 / 2 裁剪假设首成；均无重试、无外部请求');
assert.equal(e.probe.scopeBodies, e.probe.scopeModels * e.probe.scopeConfigRebuilds);
assert.deepEqual([e.probe.fixtureCalls, e.probe.outbound, e.probe.scopeChangedModels], [8, 0, 1]);
console.log('历史复算通过：不重放原始请求，不是正式线上验证。');
