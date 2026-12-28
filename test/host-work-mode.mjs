import assert from 'node:assert/strict';
import { withHost } from './host-test-support.mjs';

await withHost('host-work-mode', async ({ ctx, home, load, mount }) => {
  const { createScope, bindScopeParent } = load('dsh-scope');
  const { defineTool } = load('dsh-tools');
  const { ToolStep } = load('dsh-tools/pipeline');
  await mount([
    'dsh-session-data-persisted', 'dsh-session-store', 'dsh-session-projection',
    'dsh-agent', 'dsh-llm', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native', 'dsh-agent-loop',
  ]);
  const [alpha, beta, temporary, excluded] = ['alpha', 'beta', 'temporary', 'excluded'].map(x => `work_fixture_${x}`);
  const executed = [];
  function fixture(name, label = name) {
    return defineTool({
      name, description: 'Read a harmless offline fixture.', host: 'independent',
      parameters: { deny: { type: 'boolean' }, fail: { type: 'boolean' } },
      output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
      async execute({ fail }) {
        executed.push(label);
        if (fail) throw new Error('Work fixture execute failed.');
        return label;
      },
    });
  }
  const [alphaDef, betaDef, temporaryDef, excludedDef] = [alpha, beta, temporary, excluded].map(name => fixture(name));
  const removeAlpha = ctx.tools.register(alphaDef);
  for (const def of [betaDef, temporaryDef, excludedDef]) ctx.tools.register(def);
  ctx.tools.guard(exec => exec.name === alpha && exec.arguments.deny ? 'Work fixture guard denied the call.' : undefined);

  const workKey = {}, explicitKey = {};
  const workScope = createScope(ctx, workKey), explicitScope = createScope(ctx, explicitKey);
  const toolbox = await import('../index.js');
  await workScope.ctx.plugin(toolbox, { acquisitionMode: 'work', taskIdleMinutes: 1, maxTaskTools: 2, exclude: [excluded] });
  // Deliberately omit acquisitionMode to test the legacy default.
  await explicitScope.ctx.plugin(toolbox, { taskIdleMinutes: 1, maxTaskTools: 2 });
  const create = async (id, key) => (await ctx.agents.create({ sessionId: id, meta: { cwd: home },
    setup(_, agent) { bindScopeParent(agent, key); } })).agent;
  const work = await create('work-contract-subject', workKey);
  const sibling = await create('work-contract-sibling', workKey);
  const explicit = await create('work-contract-explicit', explicitKey);
  const start = (agent, turn) => agent.session.append('turn/start', { turn });
  const end = (agent, turn) => agent.session.append('turn/end', { turn, reason: { kind: 'completed' } });
  const step = agent => ToolStep.capture(ctx.tools, agent);
  const lookup = (snapshot, name) => snapshot.declarations.find(def => def.name === name);
  let sequence = 0;
  async function call(agent, name, args, snapshot = step(agent)) {
    const { results } = await ctx.tools.execute({ agent, toolStep: snapshot, signal: AbortSignal.timeout(3000),
      calls: [{ type: 'tool-call', id: `work-contract-${++sequence}`, name, arguments: JSON.stringify(args) }] });
    assert.equal(results.length, 1);
    return results[0].result;
  }
  async function ok(agent, name, args, snapshot) {
    const result = await call(agent, name, args, snapshot);
    assert.equal(result.isError, false, JSON.stringify(result));
    return result.value;
  }
  const use = (args, snapshot) => ok(work, 'toolbox_use', args, snapshot);
  const manage = (action, more = {}) => ok(work, 'toolbox_manage', { action, ...more });
  const legacy = (action, more = {}) => ok(explicit, 'toolbox_use', { action, ...more });
  async function invalid(name, args) {
    const result = await call(work, name, args);
    assert.equal(result.isError, true, JSON.stringify(result));
    assert.equal(result.error?.info?.code, 'INVALID_ARGS', JSON.stringify(result));
  }
  async function unknown(agent, name, snapshot) {
    const result = await call(agent, name, {}, snapshot);
    assert.equal(result.isError, true, JSON.stringify(result));
    assert.equal(result.error?.info?.code, 'UNKNOWN_TOOL', JSON.stringify(result));
  }
  function hidden(agent, ...names) {
    const snapshot = step(agent);
    for (const name of names) {
      assert.equal(lookup(snapshot, name), undefined, name);
      assert.equal(ctx.tools.get(name, agent), undefined, name);
    }
  }

  start(work, 1); start(sibling, 1); start(explicit, 1);
  const firstWork = step(work), firstExplicit = step(explicit);
  assert.deepEqual(firstWork.declarations.map(def => def.name).sort(), ['toolbox_manage', 'toolbox_search', 'toolbox_use']);
  assert.deepEqual(firstExplicit.declarations.map(def => def.name).sort(), ['toolbox_search', 'toolbox_use']);
  for (const name of ['toolbox_search', 'toolbox_use']) {
    assert.notEqual(lookup(firstWork, name), lookup(firstExplicit, name), `${name} must have separate native identities`);
  }
  for (const name of ['toolbox_search', 'toolbox_use', 'toolbox_manage']) assert.equal(ctx.tools.get(name), undefined);
  assert.equal(ctx.tools.get(excluded), excludedDef, 'exclude only affects its own scope');
  assert.deepEqual(Object.keys(lookup(firstWork, 'toolbox_use').parameters.properties).sort(), ['lifetime', 'names']);
  assert.deepEqual(lookup(firstWork, 'toolbox_use').parameters.required, ['names']);
  assert.deepEqual(lookup(firstExplicit, 'toolbox_use').parameters.required, ['action']);
  const firstDeclarations = Object.fromEntries([['explicit', firstExplicit], ['work', firstWork]].map(([mode, snapshot]) => {
    const lengths = Object.fromEntries(snapshot.declarations.map(({ name, description, parameters }) =>
      [name, JSON.stringify({ name, description, parameters }).length]));
    return [mode, { byTool: lengths, total: Object.values(lengths).reduce((sum, length) => sum + length, 0) }];
  }));

  // trial.7 control declaration sizes; not a token or cache-hit measurement.
  assert.ok(firstDeclarations.work.total <= 1865);
  assert.ok(firstDeclarations.explicit.total <= 1855);
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const first = await use({ names: [alpha, beta] }, firstWork);
    assert.deepEqual(first.task.names, [alpha, beta]);
    assert.equal(first.task.expiresInSec, 60);
    assert.ok(first.task.id);
    await unknown(work, alpha, firstWork); // The captured acquisition step cannot dispatch a newly selected tool.
    assert.deepEqual(executed, []);
    const acquired = step(work);
    assert.equal(lookup(acquired, alpha), alphaDef);
    assert.equal(lookup(acquired, beta), betaDef);
    assert.equal(await ok(work, alpha, {}, acquired), alpha);
    hidden(sibling, alpha, beta, temporary, excluded);
    hidden(explicit, alpha, beta, temporary, 'toolbox_manage');
    await unknown(sibling, alpha);

    const search = await ok(work, 'toolbox_search', { limit: 8 });
    assert.ok(search.matches.some(match => match.name === alpha));
    assert.ok(!search.matches.some(match => match.name === excluded));
    const capped = await use({ names: [temporary, excluded] });
    assert.deepEqual(capped.atCapacity, [temporary]);
    assert.deepEqual(capped.unavailable, [excluded]);
    assert.equal(capped.task.id, first.task.id);
    assert.deepEqual(capped.task.names, [alpha, beta]);
    hidden(work, temporary, excluded);
    await unknown(work, excluded);
    const loan = await use({ names: [alpha, temporary], lifetime: 'turn' });
    assert.equal(loan.task.id, first.task.id);
    assert.deepEqual(loan.borrowed, [temporary]);
    assert.equal(lookup(step(work), temporary), temporaryDef);
    assert.equal(await ok(work, temporary, {}), temporary);
    end(work, 1); start(work, 2);
    hidden(work, temporary, excluded);
    assert.equal(lookup(step(work), alpha), alphaDef, 'turn acquisition does not downgrade retention');
    assert.equal(lookup(step(work), beta), betaDef);
    assert.equal((await manage('status')).task.id, first.task.id, 'same ID across turns');

    clock += 58_000;
    const beforeInvalid = await manage('status');
    assert.equal(beforeInvalid.task.expiresInSec, 2);
    for (const args of [{ names: [alpha], action: 'keep' }, { names: [beta], task: 'old-task' },
      { action: 'task', task: 'old-task', names: [temporary] }, {}, { names: [], lifetime: 'turn' },
      { names: [alpha, beta, temporary, excluded, 'one', 'two', 'three'] }, { names: [''] },
      { names: ['a'.repeat(129)] }, { names: ['a b'] }, { names: ['a\u200Bb'] }, { names: [alpha], lifetime: 'prepare' }]) {
      await invalid('toolbox_use', args);
    }
    for (const args of [{}, { action: 'return' }, { action: 'return', names: [] },
      { action: 'finish', names: [alpha] }, { action: 'status', names: [alpha] }]) {
      await invalid('toolbox_manage', args);
    }
    const validEdges = ['a'.repeat(128), 'a', 'b', 'c', 'd', 'e'];
    assert.deepEqual((await use({ names: validEdges, lifetime: 'turn' })).unavailable, validEdges);
    assert.deepEqual(await manage('status'), beforeInvalid, 'invalid calls leave the pool and deadline unchanged');

    clock += 1_000;
    const partial = await manage('return', { names: [beta, excluded] });
    assert.deepEqual(partial.changed, [beta]);
    assert.deepEqual(partial.task.names, [alpha]);
    assert.equal(partial.task.expiresInSec, 1);
    assert.equal((await manage('status')).task.expiresInSec, 1);
    hidden(work, beta, excluded);
    await unknown(work, beta);
    assert.equal(await ok(work, alpha, {}), alpha);
    clock += 2_000;
    assert.equal((await manage('status')).task.expiresInSec, 58, 'successful original call renewed retention');
    assert.equal(lookup(step(work), alpha), alphaDef);

    clock += 57_000;
    const beforeGuard = executed.length;
    const denied = await call(work, alpha, { deny: true });
    assert.equal(denied.isError, true);
    assert.match(denied.error?.message ?? '', /Work fixture guard/);
    assert.equal(executed.length, beforeGuard, 'guard never enters original execute');
    const failed = await call(work, alpha, { fail: true });
    assert.equal(failed.isError, true);
    assert.match(failed.error?.message ?? '', /Work fixture execute failed/);
    assert.equal(executed.length, beforeGuard + 1, 'native execute failure is distinct from a guard denial');
    assert.equal((await manage('status')).task.expiresInSec, 1, 'guard denial, execute failure and status do not renew');
    clock += 2_000;
    hidden(work, alpha);
    await unknown(work, alpha);
    assert.equal((await manage('status')).task, undefined, 'idle work does not revive when inspected or called');

    const restarted = await use({ names: [alpha] });
    assert.notEqual(restarted.task.id, first.task.id, 'new acquisition after idle gets a fresh ID');
    await use({ names: [temporary], lifetime: 'turn' });
    const priorFinish = step(work);
    assert.equal(lookup(priorFinish, alpha), alphaDef);
    assert.equal(lookup(priorFinish, temporary), temporaryDef);
    const finished = await manage('finish');
    assert.deepEqual(new Set(finished.changed), new Set([alpha, temporary]));
    assert.equal(finished.task, undefined);
    assert.deepEqual(finished.borrowed, []);
    assert.deepEqual(finished.prepared, []);
    hidden(work, alpha, temporary);
    await unknown(work, temporary);
    const empty = await manage('finish');
    assert.deepEqual(empty.changed, []);
    assert.equal(empty.task, undefined);
    assert.deepEqual(empty.borrowed, []);
    const next = await use({ names: [alpha], lifetime: 'work' });
    assert.notEqual(next.task.id, restarted.task.id, 'new work after finish gets a fresh ID');
  } finally { Date.now = realNow; }

  // Replacing the registration must never reveal the new definition through an old selection.
  removeAlpha();
  const replacement = fixture(alpha, 'replacement');
  ctx.tools.register(replacement);
  assert.equal(ctx.tools.getRegistration(alpha, work), replacement);
  hidden(work, alpha);
  await unknown(work, alpha);
  await use({ names: [alpha] });
  assert.equal(lookup(step(work), alpha), replacement);
  assert.equal(await ok(work, alpha, {}), 'replacement');
  hidden(sibling, alpha); hidden(explicit, alpha);

  await legacy('borrow', { names: [alpha, beta] });
  await legacy('prepare', { names: [temporary] });
  assert.equal(await ok(explicit, beta, {}), beta);
  const legacyFinish = await legacy('return', { names: [alpha] });
  assert.deepEqual(legacyFinish.changed, [alpha]);
  assert.equal(legacyFinish.task, undefined);
  assert.deepEqual(legacyFinish.borrowed, [beta]);
  assert.deepEqual(legacyFinish.prepared.map(entry => entry.name), [temporary]);
  hidden(explicit, alpha);
  assert.equal(lookup(step(explicit), beta), betaDef);
  assert.equal(lookup(step(explicit), temporary), temporaryDef);
  end(explicit, 1); start(explicit, 2);
  hidden(explicit, beta);
  assert.equal(lookup(step(explicit), temporary), temporaryDef, 'legacy prepare survives the turn boundary');
  end(explicit, 2); end(work, 2); end(sibling, 1);

  return `native work/explicit contract; first-declaration characters explicit=${firstDeclarations.explicit.total}, work=${firstDeclarations.work.total} (not tokens)`;
});
