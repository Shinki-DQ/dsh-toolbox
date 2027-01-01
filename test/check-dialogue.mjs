import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Drive the real inbox, step loop, provider conversion and scoped tools. Only
// the responses and Date.now are scripted. Never issue an outbound request.
export async function checkDialogue({ ctx, home, mount, mode }) {
  const model = 'offline-toolbox', provider = 'toolbox-loop', baseURL = 'https://toolbox.invalid/v1';
  const previousKey = process.env.TOOLBOX_OFFLINE_DUMMY;
  process.env.TOOLBOX_OFFLINE_DUMMY = 'synthetic-fixture';
  const realNow = Date.now, priorFetch = globalThis.fetch;
  const requests = [], responses = [];
  let handle, clock = realNow(), turns = 0;
  const names = tools => tools.map(entry => entry.function.name);
  const tool = (name, args = {}) => ({ name, arguments: JSON.stringify(args) });
  const keep = (...list) => tool('toolbox_use', { names: list });
  const status = tool('toolbox_manage', { action: 'status' });
  const jobs = tool('job_list');
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `${baseURL}/chat/completions`);
    assert.equal(init.method, 'POST');
    assert.ok(responses.length, 'unexpected request');
    const { tools } = JSON.parse(init.body);
    requests.push(tools);
    const fn = responses.shift();
    const call = { index: 0, id: `call_${requests.length}`, type: 'function', function: fn };
    const delta = { role: 'assistant', ...(fn ? { tool_calls: [call] } : { content: 'ok' }) };
    const chunk = (d, finish_reason = null) => `data: ${JSON.stringify({ id: `test-${requests.length}`,
      object: 'chat.completion.chunk', model, created: 1, choices: [{ index: 0, delta: d, finish_reason }] })}\n\n`;
    return new Response(chunk(delta) + chunk({}, fn ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  };
  try {
    await mount([['dsh-llm-pi-ai', { providers: { [provider]: { api: 'openai-completions', baseURL,
      apiKeyEnv: 'TOOLBOX_OFFLINE_DUMMY', models: [{ id: model, contextWindow: 128000, maxTokens: 1024 }],
      retryPolicy: { mode: 'normal', maxRetries: 0 }, streamIdleTimeoutMs: 5000 } } }]]);
    handle = await ctx.agents.create({ sessionId: `toolbox-loop-${randomUUID()}`, meta: { cwd: home, agentPreset: mode },
      agentOptions: { provider, model }, async setup(scope) { await ctx.agentPresets.mount(scope, mode); } });
    const { agent } = handle;
    Date.now = () => clock;
    async function send(...script) {
      const from = agent.session.seq, first = requests.length;
      responses.push(...script, null);
      agent.followup({ id: randomUUID(), role: 'user', source: { kind: 'user' },
        content: [{ type: 'text', text: `Offline fixture ${++turns}` }] });
      await agent.whenIdle();
      const events = agent.session.snapshotEvents(from);
      const reasons = events.filter(e => e.type === 'turn/end').map(e => e.data.reason);
      assert.deepEqual(reasons, [{ kind: 'completed' }]);
      assert.equal(responses.length, 0, `turn ${turns} did not consume the expected steps`);
      const results = events.filter(e => e.type === 'tool/result').map(e => e.data.message);
      assert.equal(results.length, script.length);
      for (const result of results) assert.ok(!result.isError, JSON.stringify(result.content));
      return { steps: requests.slice(first), result: i => JSON.parse(results[i].content[0].text) };
    }

    const first = await send(keep('job_list', 'glob'), jobs);
    assert.ok(!names(first.steps[0]).includes('job_list'));
    const active = first.steps[1];
    assert.ok(names(active).includes('job_list') && names(active).includes('glob'));
    const start = clock;
    for (let turn = 1; turn <= 20; turn++) {
      clock += 30_000;
      const { steps } = await send();
      assert.deepEqual(steps[0], active, `idle changed wire tools on unused turn ${turn}`);
    }
    clock = start + 3_599_999;
    const renewed = await send(status, jobs, status);
    assert.deepEqual(renewed.result(0).task.idle, ['job_list', 'glob']);
    assert.deepEqual(renewed.result(0).task.usage.map(x => x.unusedTurns), [20, 20]);
    assert.deepEqual(renewed.result(2).task.idle, ['glob']);
    for (const tools of renewed.steps) assert.deepEqual(tools, active);
    clock++;
    const boundary = await send();
    assert.deepEqual(boundary.steps[0], active.filter(t => t.function.name !== 'glob'));
    clock += 3 * 3_600_000;
    assert.deepEqual((await send()).steps[0], boundary.steps[0]);
    const afterPause = await send(status, jobs);
    assert.equal(afterPause.result(0).task.usage[0].unusedTurns, 2);
    assert.deepEqual(afterPause.steps[0], boundary.steps[0]);
    clock += 3_600_000;
    for (let i = 0; i < 3; ++i) assert.deepEqual((await send()).steps[0], boundary.steps[0]);
    assert.deepEqual((await send()).steps[0], first.steps[0], 'first request after both conditions drops the member');

    // Never run the other selected tools. Use only job_list and toolbox controls.
    const full = await send(keep('job_list', 'glob', 'grep', 'timeline_read', 'timeline_pull', 'timeline_tree'),
      keep('timeline_tasks', 'apply_patch'), keep('job_output'));
    assert.deepEqual(full.result(2).atCapacity, ['job_output']);
    for (let i = 0; i < 3; ++i) await send();
    const swapped = await send(jobs, keep('job_output'), status, tool('toolbox_manage', { action: 'finish' }));
    assert.deepEqual(swapped.result(1).evicted, ['glob']);
    assert.equal(swapped.result(2).task.names.length, 8);
    assert.ok(!names(swapped.steps[2]).includes('glob') && names(swapped.steps[2]).includes('job_output'));
    assert.deepEqual(swapped.steps.at(-1), first.steps[0]);
    return { turns, scriptedResponses: requests.length, network: 0, equalWireToolsDuring20Turns: true,
      retainedAfterThreeHours: true, expiredAtOneHour: 'glob only', atCapacity: full.result(2).atCapacity,
      replaced: swapped.result(1).evicted, released: swapped.result(3).changed.length };
  } finally {
    Date.now = realNow;
    globalThis.fetch = priorFetch;
    if (previousKey === undefined) delete process.env.TOOLBOX_OFFLINE_DUMMY;
    else process.env.TOOLBOX_OFFLINE_DUMMY = previousKey;
    await handle?.dispose();
  }
}
