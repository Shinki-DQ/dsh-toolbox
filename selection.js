import { randomUUID } from 'node:crypto';

export const PREPARE_MS = 30 * 60 * 1_000;
export const IDLE_TURNS = 3;
export const IDLE_MINUTES = 60;
const MAX_BORROWED = 8;
const MAX_PREPARED = 3;

// A checkout pins a definition, not just its name. If an administrator disables
// or replaces a contribution, a previously selected name never reveals its
// replacement. The host registry remains the authority for the current entry.
export function uniqueDefinitions(definitions) {
  const current = new Map();
  for (const definition of definitions) {
    if (!current.has(definition.name)) current.set(definition.name, definition);
    else if (current.get(definition.name) !== definition) current.set(definition.name, undefined);
  }
  return current;
}

export function createSelections({ turnOf, now = Date.now, taskIdleMs = IDLE_MINUTES * 60_000,
  taskIdleTurns = IDLE_TURNS, maxTaskTools = 8 }) {
  const byAgent = new WeakMap();
  const idle = item => item.unusedTurns >= taskIdleTurns;
  const expired = (item, time) => idle(item) && time - item.lastAt >= taskIdleMs;

  function remove(state, name) {
    state.task.tools.delete(name);
    if (!state.task.tools.size) state.task = undefined;
  }

  function sweep(state, time, current) {
    if (!state.task) return;
    for (const [name, item] of state.task.tools) {
      if (expired(item, time) || (current && current.get(name) !== item.definition)) remove(state, name);
    }
  }

  // A completed user turn is one boundary, not a count of messages, steps or calls.
  function complete(agent, turn) {
    const state = byAgent.get(agent);
    if (!state?.task || turn == null || turn <= state.task.lastClosed) return;
    state.task.lastClosed = turn;
    for (const item of state.task.tools.values()) {
      if (item.usedTurn < turn) item.unusedTurns++;
    }
    sweep(state, now());
  }

  function markUsed(task, item, turn, time) {
    item.lastAt = time;
    item.usedTurn = turn;
    item.unusedTurns = 0;
    item.order = ++task.serial;
  }

  // A late result cannot renew a later checkout, even of the very same definition.
  function capture(agent, definition) {
    const state = byAgent.get(agent);
    const item = state?.task?.tools.get(definition.name);
    if (!item || item.definition !== definition) return;
    const turn = turnOf(agent);
    if (expired(item, now())) return remove(state, definition.name);
    if (turn != null) return { item, turn };
  }

  function touch(agent, ticket) {
    const state = byAgent.get(agent);
    if (!state?.task || !ticket || ticket.turn !== turnOf(agent)) return false;
    const { item, turn } = ticket;
    if (state.task.tools.get(item.definition.name) !== item) return false;
    const time = now();
    if (expired(item, time)) {
      remove(state, item.definition.name);
      return false;
    }
    markUsed(state.task, item, turn, time);
    return true;
  }

  function view(agent, current) {
    const state = agent?.session ? byAgent.get(agent) : undefined;
    if (!state) return () => undefined;
    if (current && state.task) sweep(state, now(), current);
    return name => {
      const turn = turnOf(agent);
      if (turn == null) return undefined;
      const time = now();
      const item = state.task?.tools.get(name);
      if (item) {
        if (!expired(item, time)) return item.definition;
        remove(state, name);
      }
      const borrowed = state.turn === turn ? state.borrowed.get(name) : undefined;
      const tag = state.prepared.get(name);
      return borrowed ?? (tag && tag.until > time ? tag.definition : undefined);
    };
  }

  function oldestIdle(task, requested) {
    let oldest;
    for (const item of task.tools.values()) {
      if (!idle(item) || requested.has(item.definition.name)) continue;
      if (!oldest || item.lastAt < oldest.lastAt ||
          (item.lastAt === oldest.lastAt && item.order < oldest.order)) oldest = item;
    }
    return oldest?.definition.name;
  }

  function describe(task, time, detailed) {
    const entries = [...task.tools];
    const result = { id: task.id, names: [...task.tools.keys()],
      idle: entries.filter(([, item]) => idle(item)).map(([name]) => name) };
    if (detailed) {
      result.policy = { idleAfterTurns: taskIdleTurns, alsoUnusedForSec: taskIdleMs / 1000, capacity: maxTaskTools };
      result.usage = entries.map(([name, item]) => ({ name, unusedTurns: item.unusedTurns,
        ageSec: Math.max(0, Math.floor((time - item.lastAt) / 1000)) }));
    }
    return result;
  }

  function update(agent, { action, names }, current, isReady) {
    const turn = turnOf(agent);
    if (turn == null) throw new Error('The toolbox requires an active turn.');
    const time = now();
    const state = byAgent.get(agent) ?? { turn, borrowed: new Map(), prepared: new Map() };
    if (state.turn !== turn) state.borrowed.clear();
    state.turn = turn;
    for (const [name, definition] of state.borrowed) {
      if (current.get(name) !== definition) state.borrowed.delete(name);
    }
    for (const [name, tag] of state.prepared) {
      if (tag.until <= time || current.get(name) !== tag.definition) state.prepared.delete(name);
    }
    sweep(state, time, current);
    const changed = [];
    const unavailable = [];
    const atCapacity = [];
    const evicted = [];
    if (action === 'return') {
      const returning = new Set(names ?? [...state.borrowed.keys(), ...state.prepared.keys(), ...(state.task?.tools.keys() ?? [])]);
      for (const name of returning) {
        const wasBorrowed = state.borrowed.delete(name);
        const wasPrepared = state.prepared.delete(name);
        const wasRetained = state.task?.tools.delete(name);
        if (wasBorrowed || wasPrepared || wasRetained) changed.push(name);
      }
      if (state.task && !state.task.tools.size) state.task = undefined;
    } else if (action === 'borrow' || action === 'prepare' || action === 'keep') {
      const requested = new Set(names);
      for (const name of requested) {
        const definition = current.get(name);
        if (!definition) { unavailable.push(name); continue; }
        if (isReady(name) || state.task?.tools.has(name)) continue;
        if (action === 'keep') {
          if (state.task?.tools.size >= maxTaskTools) {
            const victim = oldestIdle(state.task, requested);
            if (victim === undefined) { atCapacity.push(name); continue; }
            state.task.tools.delete(victim);
            evicted.push(victim);
          }
          state.task ??= { id: randomUUID(), tools: new Map(), serial: 0, lastClosed: -1 };
          const item = { definition };
          markUsed(state.task, item, turn, time);
          state.task.tools.set(name, item);
          state.borrowed.delete(name);
          state.prepared.delete(name);
        } else if (action === 'borrow') {
          if (state.borrowed.has(name) || state.prepared.has(name)) continue;
          if (state.borrowed.size >= MAX_BORROWED) { atCapacity.push(name); continue; }
          state.borrowed.set(name, definition);
        } else {
          if (!state.prepared.has(name) && state.prepared.size >= MAX_PREPARED) { atCapacity.push(name); continue; }
          state.prepared.set(name, { definition, until: time + PREPARE_MS });
          state.borrowed.delete(name);
        }
        changed.push(name);
      }
    }
    if (state.borrowed.size || state.prepared.size || state.task) byAgent.set(agent, state);
    else byAgent.delete(agent);
    return {
      ready: [...current].filter(([name, definition]) => definition && isReady(name)).map(([name]) => name),
      borrowed: [...state.borrowed.keys()],
      prepared: [...state.prepared].map(([name, tag]) => ({ name, expiresInSec: Math.ceil((tag.until - time) / 1000) })),
      ...(state.task && { task: describe(state.task, time, action === 'status') }),
      ...(evicted.length && { evicted }),
      changed,
      unavailable,
      atCapacity,
    };
  }

  return { view, update, capture, touch, complete };
}
