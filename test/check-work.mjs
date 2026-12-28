import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// No user messages or model turns. Only the public toolbox controls and a
// read of the new agent's own empty timeline. Do not log the inventory.
export async function checkWork({ ctx, load, home }) {
  const { buildSessionHeader, checkSessionLog } = load('dsh-session');
  const { ArraySessionData } = load('dsh-session-data');
  const { ToolStep } = load('dsh-tools/pipeline');
  const id = `session-${randomUUID()}`;
  const mode = 'toolbox-task';
  const header = buildSessionHeader(id, { cwd: home, agentPreset: mode });
  const data = new ArraySessionData(checkSessionLog(id, header, undefined, undefined, 'snapshot'), ctx.sessionData);
  const handle = await ctx.agents.createFromData(data, {
    async setup(scope) { assert.equal((await ctx.agentPresets.mount(scope, mode)).id, mode); },
  });
  const { agent } = handle;
  const target = 'timeline_read';
  const step = () => ToolStep.capture(ctx.tools, agent);
  let seq = 0, turn = 0;
  function start(n) { agent.session.append('turn/start', { turn: n }); turn = n; }
  function end() { agent.session.append('turn/end', { turn, reason: { kind: 'completed' } }); turn = 0; }
  async function call(name, args) {
    const { results } = await ctx.tools.execute({ agent, toolStep: step(), signal: AbortSignal.timeout(5000),
      calls: [{ type: 'tool-call', id: `work-${++seq}`, name, arguments: JSON.stringify(args) }] });
    assert.equal(results[0].result.isError, false, `Native call failed: ${name}`);
    return results[0].result.value;
  }
  try {
    start(1);
    const original = ctx.tools.getRegistration(target, agent);
    assert.ok(original && !step().declares(original));
    const inventory = new Set();
    let offset = 0, pages = 0;
    do {
      assert.ok(++pages <= 128);
      const { matches, nextOffset } = await call('toolbox_search', { limit: 8, offset });
      for (const { name } of matches) { assert.ok(!inventory.has(name)); inventory.add(name); }
      assert.ok(nextOffset === null || nextOffset > offset);
      offset = nextOffset;
    } while (offset !== null);
    assert.ok(inventory.has(target));
    const ranks = {};
    for (const [query, expected] of [['任务树', 'timeline_tree'], ['查任务进度', 'timeline_pull'],
      ['查询任务进度', 'timeline_pull'], ['task tree', 'timeline_tree'], ['task progress', 'timeline_pull']]) {
      const { matches } = await call('toolbox_search', { query });
      ranks[query] = matches.findIndex(row => row.name === expected) + 1 || null;
    }
    const batches = ['timeline_read timeline_pull', 'timeline_tree timeline_tasks timeline_pull'];
    for (const query of batches) {
      const { matches } = await call('toolbox_search', { query });
      assert.deepEqual(matches.map(m => m.name), query.split(' '));
    }
    assert.ok(!step().declares(original));
    const selection = await call('toolbox_use', { names: [target] });
    assert.deepEqual(selection.task.names, [target]);
    assert.deepEqual(selection.callHints.schemaRequired, [[target, []]]);
    const args = { status: 'unfinished', limit: 12 };
    assert.ok(step().declares(original));
    await call(target, args);
    end(); start(2);
    assert.ok(step().declares(original));
    await call(target, args);
    const finish = await call('toolbox_manage', { action: 'finish' });
    assert.deepEqual(finish.changed, [target]);
    assert.ok(!step().declares(original));
    const status = await call('toolbox_manage', { action: 'status' });
    assert.ok(!status.task && !status.borrowed.length && !status.prepared.length);
    end();
    assert.ok(Object.values(ranks).every(rank => rank === 1), JSON.stringify(ranks));
    return { searchable: inventory.size, pages, ranks, orderedBatches: batches.length,
      calls: seq, acquisitions: 1, reads: 2, released: finish.changed.length, retained: 0 };
  } finally {
    try { if (turn) end(); } finally { await handle.dispose(); }
  }
}
