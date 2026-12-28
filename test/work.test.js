import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelections } from '../selection.js';

function fixture() {
  const agent = { session: { turn: 1 } };
  const live = new Map(['pinned', 'a', 'b', 'c'].map(name => [name, { name }]));
  let time = 0;
  const { view, touch, update } = createSelections({ turnOf: a => a.session.turn, now: () => time,
    taskIdleMs: 10_000, maxTaskTools: 2 });
  const act = (action, ...names) => update(agent, { action, names: names.length ? names : undefined },
    live, name => name === 'pinned');
  return { agent, live, view, touch, act, advance(ms) { time += ms; } };
}

test('promotion, partial release, whole release and cross-turn identity', () => {
  const { agent, live, view, act } = fixture();
  act('borrow', 'a');
  const first = act('keep', 'a', 'b');
  assert.deepEqual(first.borrowed, []);
  assert.deepEqual(first.task.names, ['a', 'b']);
  const lookup = view(agent);
  agent.session.turn = undefined;
  assert.equal(lookup('a'), undefined);
  agent.session.turn = 2;
  assert.equal(lookup('a'), live.get('a'));
  assert.equal(view({ ...agent })('a'), undefined);
  assert.deepEqual(act('borrow', 'b', 'c').borrowed, ['c']);
  assert.deepEqual(act('return', 'a').task.names, ['b']);
  assert.deepEqual(new Set(act('return').changed), new Set(['b', 'c']));
  assert.equal(lookup('b'), undefined);
  assert.notEqual(act('keep', 'b').task.id, first.task.id);
});

test('no empty work set, renewal by real acquisition or live success only', () => {
  const { agent, live, act, advance, touch, view } = fixture();
  assert.equal(act('keep', 'missing', 'pinned').task, undefined);
  act('keep', 'a', 'b');
  advance(9000);
  const full = act('keep', 'a', 'missing', 'c');
  assert.deepEqual(full.atCapacity, ['c']);
  assert.deepEqual(full.unavailable, ['missing']);
  assert.equal(full.task.expiresInSec, 1);
  assert.equal(touch(agent, { name: 'a' }), false);
  assert.equal(touch(agent, live.get('a')), true);
  advance(1000);
  assert.equal(act('status').task.expiresInSec, 9);
  const lookup = view(agent);
  advance(9000);
  assert.equal(lookup('a'), undefined);
  assert.equal(touch(agent, live.get('b')), false);
  assert.equal(act('status').task, undefined);
});

test('replacing and removing members frees capacity without selecting replacements', () => {
  const { live, act } = fixture();
  act('keep', 'a', 'b');
  live.set('a', { name: 'a' });
  live.delete('b');
  assert.deepEqual(act('keep', 'c').task.names, ['c']);
  assert.deepEqual(act('keep', 'a', 'b').task.names, ['c', 'a']);
});
