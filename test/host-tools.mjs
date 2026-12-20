import assert from 'node:assert/strict';
import { withHost } from './host-test-support.mjs';

const search = 'toolbox_search';
const use = 'toolbox_use';
const target = 'smoke_count_stars';
const privateTool = 'smoke_private_marker';
const ready = [search, use];
const starArgs = { pattern: 'three' };

await withHost('host-tools', async ({ ctx, home, load, mount }) => {
  const { bindScopeParent, createScope } = load('dsh-scope');
  const { defineTool } = load('dsh-tools');
  const { ToolStep } = load('dsh-tools/pipeline');
  await mount([
    'dsh-session-data-persisted', 'dsh-session-store', 'dsh-session-projection',
    'dsh-agent', 'dsh-llm', 'dsh-system-prompt', 'dsh-tools',
    'dsh-tool-registry-native', 'dsh-agent-loop',
  ]);

  const presetKey = {};
  const limitedKey = {};
  const preset = createScope(ctx, presetKey);
  const limited = createScope(ctx, limitedKey);
  bindScopeParent(limitedKey, presetKey);
  await preset.ctx.plugin(await import('../index.js'), {});

  let executions = 0;
  const fixture = name => defineTool({
    name, description: 'Count fixture stars in an observatory sample.',
    parameters: { pattern: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    host: 'independent',
    async execute({ pattern }) { executions++; return pattern; },
  });
  const definition = fixture(target);
  ctx.tools.register(definition);
  await limited.ctx.plugin({ inject: ['tools'], apply(scope) { scope.tools.restrict({ deny: [target] }); } });
  ctx.tools.guard(exec => {
    if (exec.name === target && exec.arguments?.pattern === 'denied') {
      return { reason: 'Fixture calls with this pattern are denied.', info: { name: 'FixtureGuard', code: 'FIXTURE_DENIED' } };
    }
  });

  const create = async (id, key) => (await ctx.agents.create({
    sessionId: id, meta: { cwd: home },
    setup(_ctx, agent) { bindScopeParent(agent, key); },
  })).agent;
  const a = await create('smoke-a', presetKey);
  const b = await create('smoke-b', presetKey);
  const restricted = await create('smoke-restricted', limitedKey);
  await b.ctx.plugin({ inject: ['tools'], apply(scope) { scope.tools.register(fixture(privateTool)); } });

  // This harness supplies the turn boundaries and raw model replies. Agent,
  // Session projection, ToolStep, root lookup, and policy are all shipped DSH.
  const start = (agent, turn) => agent.session.append('turn/start', { turn });
  const end = (agent, turn) => agent.session.append('turn/end', { turn, reason: { kind: 'completed' } });
  const step = agent => ToolStep.capture(ctx.tools, agent);
  const names = snapshot => snapshot.declarations.map(tool => tool.name).sort();
  let callId = 0;
  async function batch(agent, toolStep, ...calls) {
    const { results } = await ctx.tools.execute({
      agent, toolStep, maxParallelToolCalls: 1, signal: AbortSignal.timeout(5_000),
      calls: calls.map(([name, args]) => ({ type: 'tool-call', name, id: `smoke-${++callId}`, arguments: JSON.stringify(args) })),
    });
    assert.equal(results.length, calls.length);
    return results.map(({ result }) => result);
  }
  const call = async (agent, snapshot, name, args) => (await batch(agent, snapshot, [name, args]))[0];
  const success = result => {
    assert.notEqual(result.isError, true, JSON.stringify(result));
    return result.value;
  };
  const error = (result, code) => {
    assert.equal(result.isError, true, JSON.stringify(result));
    if (code) assert.equal(result.error?.info?.code ?? result.error?.code, code, JSON.stringify(result));
  };

  assert.deepEqual(names(step(a)), ready);
  error(await call(a, step(a), use, { action: 'status' }));
  start(a, 1);
  start(b, 1);
  start(restricted, 1);
  const before = step(a);
  assert.deepEqual(names(before), ready);
  const discovery = success(await call(a, before, search, { query: 'observatory stars' }));
  assert.equal(discovery.matches.length, 1);
  const [candidate] = discovery.matches;
  assert.deepEqual(Object.keys(candidate).sort(), ['name', 'summary']);
  assert.equal(candidate.name, target);
  assert.match(candidate.summary, /observatory/);
  assert.ok(success(await call(b, step(b), search, {})).matches.some(entry => entry.name === privateTool));
  assert.equal(executions, 0);

  const borrow = { action: 'borrow', names: [candidate.name] };
  const [borrowed, sameStep] = await batch(a, before, [use, borrow], [target, starArgs]);
  assert.deepEqual(success(borrowed).borrowed, [target]);
  error(sameStep, 'UNKNOWN_TOOL');
  error(await call(a, before, target, starArgs), 'UNKNOWN_TOOL');
  assert.equal(executions, 0);

  const next = step(a);
  assert.deepEqual(names(next), [target, ...ready]);
  assert.equal(next.declarations.find(tool => tool.name === target), definition);
  error(await call(a, next, target, { pattern: 'denied' }), 'FIXTURE_DENIED');
  error(await call(a, next, target, { pattern: 3 }), 'INVALID_ARGS');
  assert.equal(executions, 0, 'denied and invalid calls must not reach the original body');
  assert.equal(success(await call(a, next, target, starArgs)), 'three');

  assert.deepEqual(names(step(b)), ready);
  assert.deepEqual(success(await call(b, step(b), use, { action: 'status' })).borrowed, []);
  error(await call(b, step(b), target, starArgs), 'UNKNOWN_TOOL');
  const restrictedStep = step(restricted);
  assert.deepEqual(success(await call(restricted, restrictedStep, search, { query: target })).matches, []);
  assert.deepEqual(success(await call(restricted, restrictedStep, use, borrow)).unavailable, [target]);
  error(await call(restricted, step(restricted), target, starArgs), 'UNKNOWN_TOOL');
  end(restricted, 1);

  end(a, 1);
  assert.deepEqual(names(step(a)), ready);
  start(a, 2);
  assert.deepEqual(names(step(a)), ready);
  error(await call(a, step(a), target, starArgs), 'UNKNOWN_TOOL');
  const prepare = { action: 'prepare', names: [target] };
  error(await call(a, undefined, use, prepare));
  assert.deepEqual(success(await call(a, step(a), use, prepare)).prepared.map(entry => entry.name), [target]);
  end(a, 2);

  start(a, 3);
  const prepared = step(a);
  assert.deepEqual(names(prepared), [target, ...ready]);
  assert.deepEqual(names(step(b)), ready);
  assert.deepEqual(success(await call(b, step(b), use, { action: 'status' })).prepared, []);
  assert.deepEqual(success(await call(a, prepared, use, { action: 'return' })).changed, [target]);
  error(await call(a, prepared, target, starArgs), 'UNKNOWN_TOOL');
  end(a, 3);
  end(b, 1);
  assert.equal(executions, 1);
  return 'discovery, same-step rejection, next-step dispatch, guard and schema, inherited deny, per-Agent and turn isolation';
});
