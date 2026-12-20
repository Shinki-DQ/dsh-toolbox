import assert from 'node:assert/strict';
import test from 'node:test';
import { PREPARE_MS, uniqueDefinitions, createSelections } from '../selection.js';

function harness() {
  let time = 1000;
  const createAgent = (turn = 1) => ({ session: { turn } });
  const selections = createSelections({ turnOf: agent => agent.session.turn, now: () => time });
  const agent = createAgent();
  const definitions = ['read', ...Array.from({ length: 12 }, (_, i) => `tool_${i + 1}`)]
    .map(name => Object.freeze({ name }));
  const live = uniqueDefinitions(definitions);
  const update = (action, names, who = agent) => selections.update(who, { action, names }, live, name => name === 'read');
  const turn = value => { agent.session.turn = value; };
  const advance = ms => { time += ms; };
  return { update, live, agent, createAgent, turn, advance, view: selections.view };
}

test('start light; borrow exact native identity for just one open turn', () => {
  const { view, update, agent, createAgent, live, turn } = harness();
  assert.equal(view(agent)('tool_1'), undefined);
  assert.deepEqual(update('borrow', ['tool_1', 'tool_1', 'read', 'not_installed']), {
    ready: ['read'], borrowed: ['tool_1'], prepared: [], changed: ['tool_1'], unavailable: ['not_installed'], atCapacity: [],
  });
  assert.equal(view(agent)('tool_1'), live.get('tool_1'));
  assert.equal(view(createAgent())('tool_1'), undefined);
  assert.equal(view()('tool_1'), undefined);
  turn(undefined);
  assert.equal(view(agent)('tool_1'), undefined);
  assert.throws(() => update('status'), /active turn/);
  turn(4);
  assert.deepEqual(update('status').borrowed, []);
});

test('prepare is bounded, can promote a borrowed tool, never moves to other agents', () => {
  const { view, update, agent, createAgent, turn, live, advance } = harness();
  update('borrow', ['tool_1', 'tool_5']);
  const check = update('prepare', ['tool_1', 'tool_2', 'tool_3', 'tool_4']);
  assert.deepEqual(check.borrowed, ['tool_5']);
  assert.deepEqual(check.atCapacity, ['tool_4']);
  assert.deepEqual(check.prepared, ['tool_1', 'tool_2', 'tool_3'].map(name => ({ name, expiresInSec: 1800 })));
  turn(null);
  assert.equal(view(agent)('tool_1'), undefined, 'No tools are prepared into an idle request');
  turn(9);
  assert.equal(view(agent)('tool_1'), live.get('tool_1'));
  assert.equal(view(agent)('tool_5'), undefined);
  assert.equal(view(createAgent(9))('tool_1'), undefined);
  advance(PREPARE_MS - 1);
  assert.equal(update('status').prepared[0].expiresInSec, 1);
  advance(1);
  assert.equal(view(agent)('tool_1'), undefined);
  assert.deepEqual(update('status').prepared, []);
});

test('new definitions under the same name never inherit earlier selections', () => {
  const { view, update, agent, live } = harness();
  update('borrow', ['tool_1']);
  update('prepare', ['tool_2']);
  const tool = live.get('tool_1');
  live.set('tool_1', { name: 'tool_1' });
  live.delete('tool_2');
  assert.equal(view(agent)('tool_1'), tool);
  assert.notEqual(view(agent)('tool_1'), live.get('tool_1'));
  const status = update('status');
  assert.deepEqual(status.borrowed, []);
  assert.deepEqual(status.prepared, []);
  update('borrow', ['tool_1']);
  assert.equal(view(agent)('tool_1'), live.get('tool_1'));
});

test('partial and complete returns free slots, never hide ready tools', () => {
  const { view, update, agent } = harness();
  const names = Array.from({ length: 9 }, (_, i) => `tool_${i + 1}`);
  update('borrow', names.slice(0, 6));
  assert.deepEqual(update('borrow', names.slice(6)).atCapacity, ['tool_9']);
  assert.deepEqual(update('return', ['read', 'tool_1']).changed, ['tool_1']);
  assert.equal(view(agent)('tool_1'), undefined);
  assert.deepEqual(update('borrow', ['tool_9']).atCapacity, []);
  assert.deepEqual(update('prepare', ['tool_9']).changed, ['tool_9']);
  const result = update('return');
  assert.deepEqual(result.ready, ['read']);
  assert.deepEqual(result.borrowed, []);
  assert.deepEqual(result.prepared, []);
});

test('ambiguous names cannot be acquired; repeated identical references are fine', () => {
  const a = { name: 'tool_1' }, b = { name: 'tool_2' }, c = { name: 'tool_1' };
  const current = uniqueDefinitions([a, b, c, a, b]);
  assert.equal(current.get('tool_1'), undefined);
  assert.equal(current.get('tool_2'), b);
});
