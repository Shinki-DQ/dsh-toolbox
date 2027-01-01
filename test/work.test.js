import assert from 'node:assert/strict';
import test from 'node:test';
import { createSelections } from '../selection.js';

const HOUR = 3_600_000;

function fixture(options = { maxTaskTools: 2 }) {
  const agent = { session: { turn: 1 } };
  const live = new Map(['pinned', ...'abcdefghijklmn'].map(name => [name, { name }]));
  let time = 0;
  const { view, capture, touch, complete, update } = createSelections({ turnOf: a => a.session.turn, now: () => time, ...options });
  const act = (action, ...names) => update(agent, { action, names: names.length ? names : undefined },
    live, name => name === 'pinned');
  function end(count = 1) {
    for (let i = 0; i < count; i++) {
      complete(agent, agent.session.turn);
      agent.session.turn += 101; // The host exposes an event sequence, NOT a turn count.
    }
  }
  const use = name => touch(agent, capture(agent, live.get(name)));
  return { agent, live, view, capture, touch, complete, act, end, use, advance(ms) { time += ms; } };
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
  const { agent, live, act, advance, capture, use, view, end } = fixture();
  assert.equal(act('keep', 'missing', 'pinned').task, undefined);
  act('keep', 'a', 'b');
  end(3);
  advance(HOUR - 1000);
  const full = act('keep', 'a', 'missing', 'c');
  assert.deepEqual(full.atCapacity, ['c']);
  assert.deepEqual(full.unavailable, ['missing']);
  assert.ok(!('expiresInSec' in full.task));
  assert.equal(capture(agent, { name: 'a' }), undefined);
  assert.equal(use('a'), true);
  end();
  advance(1000);
  const lookup = view(agent);
  assert.equal(lookup('b'), undefined);
  assert.equal(lookup('a'), live.get('a'));
  assert.equal(use('b'), false);
  assert.deepEqual(act('status').task.usage, [{ name: 'a', unusedTurns: 0, ageSec: 1 }]);
});

test('replacing and removing members frees capacity without selecting replacements', () => {
  const { live, act } = fixture();
  act('keep', 'a', 'b');
  live.set('a', { name: 'a' });
  live.delete('b');
  assert.deepEqual(act('keep', 'c').task.names, ['c']);
  assert.deepEqual(act('keep', 'a', 'b').task.names, ['c', 'a']);
});

test('three hours alone, then two unused turns: retained until the third ends', () => {
  const { agent, live, act, advance, end, complete, view } = fixture();
  const id = act('keep', 'a').task.id;
  const lookup = view(agent);
  end(); advance(3 * HOUR);
  assert.equal(lookup('a'), live.get('a'));
  for (let step = 0; step < 300; step++) {
    assert.equal(act('status').task.usage[0].unusedTurns, 0);
    assert.equal(lookup('a'), live.get('a'));
  }
  const seq = agent.session.turn;
  end(); complete(agent, seq); complete(agent, seq); end();
  assert.deepEqual(act('status').task.usage, [{ name: 'a', unusedTurns: 2, ageSec: 10800 }]);
  assert.equal(lookup('a'), live.get('a'));
  end();
  assert.equal(lookup('a'), undefined);
  assert.notEqual(act('keep', 'a').task.id, id);
});

test('20 unused turns in ten minutes: idle, usable through 59:59.999, gone at 60:00 without management', () => {
  const { agent, live, act, advance, end, view } = fixture();
  act('keep', 'a'); end();
  const lookup = view(agent);
  for (let i = 1; i <= 20; ++i) {
    advance(30_000); end();
    assert.deepEqual(act('status').task.idle, i < 3 ? [] : ['a']);
    assert.equal(lookup('a'), live.get('a'));
  }
  advance(3_000_000 - 1);
  assert.equal(lookup('a'), live.get('a'));
  assert.deepEqual(act('keep', 'a', 'a').changed, []);
  advance(1);
  assert.equal(lookup('a'), undefined);
  advance(-2000);
  assert.equal(lookup('a'), undefined, 'an already swept item cannot return on a clock adjustment');
  assert.equal(act('status').task, undefined);
});

test('idle success renews just that member, not its neighbor; new checkout does not renew old ones', () => {
  const { act, use, end, advance } = fixture({ maxTaskTools: 3 });
  const id = act('keep', 'a', 'b').task.id;
  end(4); advance(45 * 60_000);
  assert.equal(use('b'), true);
  assert.deepEqual(act('keep', 'c').task.idle, ['a']);
  end(4); advance(15 * 60_000);
  const { task } = act('status');
  assert.equal(task.id, id);
  assert.deepEqual(task.names, ['b', 'c']);
  assert.deepEqual(task.idle, ['b', 'c']);
  assert.deepEqual(task.usage.map(x => x.ageSec), [900, 900]);
  advance(45 * 60_000);
  assert.equal(act('status').task, undefined);
});

test('default 8: full active pool refuses, only oldest idle items yield; real same-tick order breaks ties', () => {
  const { act, use, end, advance } = fixture({});
  act('keep', ...'abcdef'); act('keep', 'g', 'h');
  assert.deepEqual(act('status').task.policy, { idleAfterTurns: 3, alsoUnusedForSec: 3600, capacity: 8 });
  assert.deepEqual(act('keep', 'i').atCapacity, ['i']);
  use('a'); end(3); advance(10_000); use('b'); end();
  const swap = act('keep', 'i', 'j', 'i');
  assert.deepEqual(swap.changed, ['i', 'j']);
  assert.deepEqual(swap.evicted, ['c', 'd']);
  assert.deepEqual(swap.task.names, [...'abefghij']);
  assert.deepEqual(swap.task.idle, [...'aefgh']);
  assert.deepEqual(act('keep', 'k', 'l', 'm', 'n').evicted, [...'efgh']);
});

test('batch protection, unavailable names, pinned tools, duplicate keep and temporary loans do not evict', () => {
  const { act, end, live } = fixture();
  act('keep', 'a', 'b'); end(4);
  live.set('ambiguous', undefined);
  assert.equal(act('keep', 'missing', 'pinned', 'ambiguous', 'b', 'b').evicted, undefined);
  assert.deepEqual(act('borrow', 'a', 'c').borrowed, ['c']);
  assert.deepEqual(act('status').task.idle, ['a', 'b']);
  const kept = act('keep', 'c', 'd', 'a');
  assert.deepEqual(kept.evicted, ['b']);
  assert.deepEqual(kept.changed, ['c']);
  assert.deepEqual(kept.atCapacity, ['d']);
  assert.deepEqual(kept.borrowed, []);
  assert.deepEqual(kept.task.idle, ['a']);
  assert.deepEqual(act('keep', 'e', 'a').atCapacity, ['e']);
});

test('a replacement or removal frees its slot before any idle eviction', () => {
  const { act, end, live, view, agent } = fixture();
  act('keep', 'a', 'b'); end(4);
  live.set('b', { name: 'b' });
  assert.equal(view(agent, live)('b'), undefined);
  const kept = act('keep', 'c');
  assert.deepEqual(kept.task.names, ['a', 'c']);
  assert.deepEqual(kept.task.idle, ['a']);
  assert.equal(kept.evicted, undefined);
});

test('old results after time expiry, eviction, return and reacquisition cannot refresh or revive', () => {
  for (const action of ['expire', 'evict', 'return', 'other-turn']) {
    const { act, end, advance, live, agent, capture, touch } = fixture({ maxTaskTools: 1 });
    act('keep', 'a'); end(4);
    const old = capture(agent, live.get('a'));
    assert.ok(old);
    if (action === 'expire') advance(HOUR);
    if (action === 'evict') { act('keep', 'c'); act('return', 'c'); }
    if (action === 'return') act('return', 'a');
    if (action === 'other-turn') end();
    assert.equal(touch(agent, old), false);
    if (action === 'other-turn') continue;
    assert.equal(act('status').task, undefined);
    act('keep', 'a'); advance(5000);
    assert.equal(touch(agent, old), false);
    assert.equal(act('status').task.usage[0].ageSec, 5);
  }
});

test('time and idle are independent even when thresholds are overridden', () => {
  const { act, end, advance } = fixture({ taskIdleTurns: 5, taskIdleMs: 10_000 });
  act('keep', 'a'); end(5); advance(20_000);
  assert.deepEqual(act('status').task.idle, []);
  end(); assert.equal(act('status').task, undefined);
});
