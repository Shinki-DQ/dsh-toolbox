import assert from 'node:assert/strict';
import { mountToolHost, withHost } from './host-test-support.mjs';

await withHost('host-work-mode', async host => {
  const { ctx, home, load } = host;
  const { createScope, bindScopeParent } = load('dsh-scope');
  const { defineTool } = load('dsh-tools');
  const { ToolStep } = load('dsh-tools/pipeline');
  await mountToolHost(host);
  const [alpha, beta, temporary, excluded] = ['alpha', 'beta', 'temporary', 'excluded'].map(x => `work_fixture_${x}`);
  const executed = [];
  let waiting;
  function fixture(name, label = name) {
    return defineTool({
      name, description: 'Read a harmless offline fixture.', host: 'independent',
      parameters: { deny: { type: 'boolean' }, fail: { type: 'boolean' } },
      output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
      async execute({ fail }) {
        executed.push(label);
        if (waiting && name === alpha) {
          waiting.started.resolve();
          await waiting.release.promise;
        }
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
  let msgId = 0;
  const message = (agent, kind = 'user') => agent.session.append('user/message', {
    id: `fixture-message-${++msgId}`, role: 'user', source: { kind }, content: [{ type: 'text', text: 'offline test' }],
  }, { surfaceOp: 'append' });
  function start(agent, turn, kind = 'user') {
    agent.session.append('turn/start', { turn });
    if (kind) message(agent, kind);
  }
  const end = (agent, turn, reason = { kind: 'completed' }) => agent.session.append('turn/end', { turn, reason });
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
  const usage = async name => (await manage('status')).task?.usage.find(u => u.name === name);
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

  // Historical control declaration character budgets, not a token or cache-hit measurement.
  assert.ok(firstDeclarations.work.total <= 1865);
  assert.ok(firstDeclarations.explicit.total <= 1855);
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  try {
    const first = await use({ names: [alpha, beta] }, firstWork);
    assert.deepEqual(first.task.names, [alpha, beta]);
    assert.deepEqual(first.task.idle, []);
    assert.equal(first.task.expiresInSec, undefined, 'no whole-pool expiry');
    assert.deepEqual((await manage('status')).task.policy, { idleAfterTurns: 3, alsoUnusedForSec: 60, capacity: 2 });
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
    assert.deepEqual(beforeInvalid.task.usage, [alpha, beta].map(name => ({ name, unusedTurns: 0, ageSec: 58 })));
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
    assert.deepEqual(await manage('status'), beforeInvalid, 'invalid calls leave the pool and usage unchanged');

    clock += 1_000;
    const partial = await manage('return', { names: [beta, excluded] });
    assert.deepEqual(partial.changed, [beta]);
    assert.deepEqual(partial.task.names, [alpha]);
    assert.deepEqual(await usage(alpha), { name: alpha, unusedTurns: 0, ageSec: 59 });
    hidden(work, beta, excluded);
    await unknown(work, beta);
    assert.equal(await ok(work, alpha, {}), alpha);
    clock += 2_000;
    assert.equal((await usage(alpha)).ageSec, 2, 'successful original call renewed retention');
    assert.equal(lookup(step(work), alpha), alphaDef);

    end(work, 2);
    start(work, 3); end(work, 3, { kind: 'aborted', reason: { kind: 'user' } });
    start(work, 4); end(work, 4, { kind: 'blocked' });
    start(work, 5); end(work, 5, { kind: 'max-tokens' });
    start(work, 6); end(work, 6, { kind: 'error', error: { code: 'UNKNOWN', message: 'fixture' } });
    start(work, 7, null); end(work, 7);
    start(work, 8, 'time-context'); end(work, 8);
    start(work, 9);
    assert.equal((await usage(alpha)).unusedTurns, 0, 'aborted, unsuccessful, empty and context-only turns do not count');
    message(work); message(work, 'runtime-context');
    for (let i = 1; i <= 20; ++i) {
      work.session.append('step/start', { turn: 9, step: i });
      work.session.append('step/end', { turn: 9, step: i });
    }
    end(work, 9); start(work, 10);
    assert.equal((await usage(alpha)).unusedTurns, 1, 'messages and steps in one turn count once');
    end(work, 10); start(work, 11);
    assert.equal((await usage(alpha)).unusedTurns, 2);
    const declarations = step(work).declarations;
    end(work, 11); start(work, 12);
    assert.deepEqual((await manage('status')).task.idle, [alpha]);
    assert.deepEqual(step(work).declarations, declarations, 'becoming idle alone does not change declarations');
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
    assert.deepEqual(await usage(alpha), { name: alpha, unusedTurns: 3, ageSec: 59 }, 'guard denial, execute failure and status do not renew');
    const beforeExpiry = step(work);
    clock += 1_000;
    hidden(work, alpha);
    await unknown(work, alpha, beforeExpiry);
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

    // Completion of an in-flight call belongs to its old lease, not the same
    // native definition after a return and reacquisition during that call.
    waiting = { started: Promise.withResolvers(), release: Promise.withResolvers() };
    const delayed = call(work, alpha, {});
    await Promise.race([waiting.started.promise, delayed.then(() => assert.fail('fixture never waited'))]);
    try {
      await manage('return', { names: [alpha] });
      await use({ names: [alpha, beta] });
      clock += 5_000;
    } finally { waiting.release.resolve(); waiting = undefined; }
    assert.equal((await delayed).isError, false);
    assert.equal((await usage(alpha)).ageSec, 5, 'delayed result did not renew reacquired member');
    for (let turn = 12; turn <= 15; ++turn) { end(work, turn); start(work, turn + 1); }
    assert.deepEqual((await manage('status')).task.idle, [alpha, beta]);
    assert.equal(await ok(work, alpha, {}), alpha, 'idle tools can be called directly');
    assert.deepEqual((await manage('status')).task.idle, [beta]);
    const swap = await use({ names: [excluded, temporary] });
    assert.deepEqual(swap.evicted, [beta]);
    assert.deepEqual(swap.unavailable, [excluded]);
    assert.deepEqual(swap.task.names, [alpha, temporary]);
    assert.deepEqual(swap.callHints.schemaRequired, [[temporary, []]]);
    hidden(work, beta);
    assert.equal(lookup(step(work), temporary), temporaryDef);
    end(work, 16); start(work, 17);
    clock += 3 * 3_600_000;
    end(work, 17); start(work, 18); end(work, 18); start(work, 19);
    assert.equal(lookup(step(work), temporary), temporaryDef, 'two unused turns plus three hours still retains');
    await ok(work, alpha, {});
    end(work, 19); start(work, 20);
    hidden(work, temporary);
    assert.equal(lookup(step(work), alpha), alphaDef);
    assert.equal((await usage(alpha)).unusedTurns, 0);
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
  end(explicit, 2); end(work, 20); end(sibling, 1);

  // Exercise the release defaults as well as the two-slot/one-minute edge
  // fixtures above. Make the oldest idle member neither the first selected
  // nor the first lexical name, so FIFO or an arbitrary eviction would fail.
  const publicKey = {};
  await createScope(ctx, publicKey).ctx.plugin(toolbox, { acquisitionMode: 'work' });
  const defaultWork = await create('work-default-capacity', publicKey);
  const slots = Array.from({ length: 9 }, (_, i) => `work_fixture_slot_${i}`);
  const [next, victim] = [slots[8], slots[5]];
  for (const name of slots) ctx.tools.register(fixture(name));
  const keep = names => ok(defaultWork, 'toolbox_use', { names });
  const status = () => ok(defaultWork, 'toolbox_manage', { action: 'status' });
  clock = realNow();
  Date.now = () => clock;
  try {
    start(defaultWork, 1);
    await keep(slots.slice(0, 6));
    clock += 1000;
    await keep(slots.slice(6, 8));
    for (const name of slots.slice(0, 5)) await ok(defaultWork, name, {});
    assert.deepEqual((await status()).task.policy, { idleAfterTurns: 3, alsoUnusedForSec: 3600, capacity: 8 });
    assert.deepEqual((await keep([next])).atCapacity, [next]);
    for (let turn = 1; turn <= 4; turn++) {
      end(defaultWork, turn);
      start(defaultWork, turn + 1);
    }
    assert.equal((await status()).task.idle.length, 8);
    const beforeSwap = step(defaultWork);
    const swap = await keep([next]);
    assert.deepEqual(swap.evicted, [victim]);
    assert.deepEqual(swap.task.names, [...slots.slice(0, 8).filter(name => name !== victim), next]);
    hidden(defaultWork, victim);
    await unknown(defaultWork, victim, beforeSwap);
    assert.equal(lookup(step(defaultWork), next)?.name, next);
    assert.equal((await status()).task.idle.length, 7);
    end(defaultWork, 5);
  } finally { Date.now = realNow; }

  return `per-tool expiry and oldest idle eviction at capacity eight, old-lease race, scoped legacy dispatch; first-declaration characters explicit=${firstDeclarations.explicit.total}, work=${firstDeclarations.work.total} (not tokens)`;
});
