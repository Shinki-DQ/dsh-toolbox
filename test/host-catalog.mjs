import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withHost} from './host-test-support.mjs';
import {competitors, noise} from './competition.mjs';

await withHost('dynamic-catalog', async ({ctx, home, load, mount}) => {
  const {createScope, bindScopeParent} = load('dsh-scope');
  const {ToolStep} = load('dsh-tools/pipeline');
  const {defineTool, ToolArgsError} = load('dsh-tools');
  await mount(['dsh-session-data-persisted', 'dsh-session-store', 'dsh-session-projection',
    'dsh-agent', 'dsh-llm', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native', 'dsh-agent-loop',
    ['dsh-timeline', {reportsEnabled: false}]]);
  const key = {}, scoped = createScope(ctx, key);
  const names = Array.from({length: 3}, () => 'remote__tool_' + randomUUID().slice(0, 8));
  const [a,b,c] = names;
  await scoped.ctx.plugin(await import('../index.js'), {acquisitionMode: 'work', exclude: [c]});
  async function create(id, parent) {
    const {agent} = await ctx.agents.create({sessionId: id, meta: {cwd: home},
      setup(_, agent) { if (parent) bindScopeParent(agent, parent); }});
    agent.session.append('turn/start', {turn: 1});
    return agent;
  }
  const first = await create('first', key), second = await create('second', key), plain = await create('plain');
  let seq = 0, executions = 0;
  const snap = agent => ToolStep.capture(ctx.tools, agent);
  async function call(agent, name, args, step = snap(agent)) {
    const {results} = await ctx.tools.execute({agent, toolStep: step, signal: AbortSignal.timeout(4000),
      calls: [{type: 'tool-call', id: `dynamic-${++seq}`, name, arguments: JSON.stringify(args)}]});
    return results[0].result;
  }
  async function ok(...input) {
    const r = await call(...input);
    assert.equal(r.isError, false, JSON.stringify(r));
    return r.value;
  }
  const search = async (query, agent = first) => (await ok(agent, 'toolbox_search', {query})).matches.map(m => m.name);
  const use = (names, agent = first) => ok(agent, 'toolbox_use', {names});
  const fixture = (name, text, required) => defineTool({
    name, description: text, host: 'independent',
    parameters: {[required]: {type: 'string', required: true}, extra: {type: 'string'}},
    output: {schema: {type: 'string'}, render: (_, value) => [{type: 'text', text: value}]},
    async execute(args) {
      executions++;
      if (args.extra === '' && args[required] !== 'intentional') throw new ToolArgsError(['Conflicting arguments']);
      return args[required] + ':' + (args.extra ?? 'absent');
    },
  });
  const query = [b,c,a,b].join(' ');
  assert.deepEqual(await search(query), []);
  const original = fixture(a, 'Read glacier census records.', 'glacier');
  const remove = ctx.tools.register(original);
  const removePrivate = first.ctx.tools.register(fixture(b, '查看码头潮位曲线。', 'port'));
  const removeExcluded = ctx.tools.register(fixture(c, 'Excluded marker.', 'tag'));
  assert.deepEqual(await search(query), [b,a]);
  assert.deepEqual(await search(query, second), [a]);
  assert.deepEqual(await search('glacier census'), [a]);
  assert.deepEqual(await search('潮位曲线'), [b]);
  assert.deepEqual(await search('潮位曲线', second), []);
  assert.equal(executions, 0);
  const acquired = await use([a,b,c]);
  assert.deepEqual(acquired.changed, [a,b]);
  assert.deepEqual(acquired.unavailable, [c]);
  assert.deepEqual(acquired.callHints?.schemaRequired, [[a,['glacier']],[b,['port']]]);
  assert.equal((await use([a])).callHints, undefined);
  assert.equal(ctx.tools.get(a, first), original);
  const prior = snap(first);
  assert.equal(await ok(first,a,{glacier: 'intentional', extra: ''}), 'intentional:');
  const wrong = {glacier: 'marker_do_not_echo', extra: ''};
  const bad = await call(first, a, wrong);
  assert.equal(bad.error.info.code, 'INVALID_ARGS');
  assert.match(bad.content.at(-1).text, /Empty optional/);
  assert.ok(!JSON.stringify(bad.content).includes(wrong.glacier));
  const same = await call(first, a, {extra: '', glacier: wrong.glacier});
  assert.match(same.content.at(-1).text, /Repeated rejected/);
  assert.equal(executions, 3, 'no synthetic retry');
  assert.equal(await ok(first, a, {glacier: 'ok'}), 'ok:absent');
  assert.match((await call(first, a, wrong)).content.at(-1).text, /Empty optional/);
  removePrivate(); remove();
  assert.deepEqual(await search(query), []);
  assert.deepEqual((await use([a,b])).unavailable, [a,b]);
  const replacement = fixture(a, 'Inspect cormorant roosts.', 'island');
  const removeAgain = ctx.tools.register(replacement);
  assert.deepEqual(await search('glacier census'), []);
  assert.deepEqual(await search('cormorant roosts'), [a]);
  assert.equal(ctx.tools.get(a, first), undefined);
  assert.equal((await call(first, a, {island: 'one'})).error.info.code, 'UNKNOWN_TOOL');
  assert.deepEqual((await use([a])).callHints.schemaRequired, [[a,['island']]]);
  assert.equal((await call(first, a, {island: 'one'}, prior)).error.info.code, 'UNKNOWN_TOOL');
  assert.equal(await ok(first, a, {island: 'two'}), 'two:absent');
  assert.equal(ctx.tools.get(a, second), undefined);
  const timeline = 'timeline_read';
  assert.deepEqual(await search('timeline_tree timeline_tasks timeline_pull'), ['timeline_tree','timeline_tasks','timeline_pull']);
  assert.deepEqual(await search('timeline_read timeline_pull'), ['timeline_read','timeline_pull']);
  // Real timeline entries compete with temporary implementations of the
  // restart-session summaries. No desktop plugin or account is needed.
  const rivals = [...competitors.filter(t => !t.name.startsWith('timeline_')), ...noise];
  const drop = rivals.map(t => ctx.tools.register(fixture(t.name, t.description, 'input')));
  assert.deepEqual(await search(rivals.slice(0,2).map(t => t.name).join(' ')), rivals.slice(0,2).map(t => t.name));
  for (const q of ['任务树', '任務樹', '时间线 任务树', 'task tree']) {
    assert.equal((await search(q))[0], 'timeline_tree', q);
  }
  for (const q of ['查任务进度', '查询任务进度', '查詢任務進度', 'task progress', '查询任务的进度']) {
    assert.equal((await search(q))[0], 'timeline_pull', q);
  }
  assert.deepEqual(await search('查询任务进度',second), ['timeline_pull']);
  for (const dispose of drop) dispose();
  assert.deepEqual(await search('update_goal team_task_list'), []);
  assert.equal(ctx.tools.get(timeline, first), undefined, 'discovery is not acquisition');
  assert.deepEqual((await use([timeline])).callHints.schemaRequired, [[timeline,[]]]);
  const filled = {annotation: '', report: '', status: 'unfinished', limit: 12, tree: '', task: ''};
  const raw = await call(plain, timeline, filled), enriched = await call(first, timeline, filled);
  assert.equal(raw.error.info.code, 'TIMELINE_INVALID_ARGUMENT');
  assert.deepEqual(enriched.error, raw.error);
  assert.deepEqual(enriched.content.slice(0,-1), raw.content);
  assert.match(enriched.content.at(-1).text, /Empty optional/);
  assert.match((await call(first, timeline, filled)).content.at(-1).text, /Repeated rejected/);
  for (const agent of [plain, first]) await ok(agent, timeline, {status: 'unfinished', limit: 12});
  removeAgain(); removeExcluded();
  const end = await ok(first, 'toolbox_manage', {action: 'finish', names: []});
  assert.deepEqual(end.changed, [timeline]);
  assert.equal(end.task, undefined);
  return `${seq} native calls, dynamic names and arguments, same-name replacement, scope, repeat advice and native control`;
});
