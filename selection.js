import { randomUUID } from 'node:crypto';

export const PREPARE_MS = 30 * 60 * 1_000;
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

export function createSelections({ turnOf, now = Date.now, taskIdleMs = PREPARE_MS, maxTaskTools = 8 }) {
  const byAgent = new WeakMap();

  // A work set belongs to one agent. Only a new acquisition or a successful
  // use of a member renews it. A late completion cannot revive an expired set.
  function touch(agent, definition) {
    const task = byAgent.get(agent)?.task;
    if (!task || task.tools.get(definition.name) !== definition || turnOf(agent) == null) return false;
    const time = now();
    if (task.until <= time) return false;
    task.until = time + taskIdleMs;
    return true;
  }

  function view(agent) {
    const state = agent?.session ? byAgent.get(agent) : undefined;
    if (!state) return () => undefined;
    return name => {
      const turn = turnOf(agent);
      if (turn == null) return undefined;
      const time = now();
      if (state.task?.until > time && state.task.tools.has(name)) return state.task.tools.get(name);
      const borrowed = state.turn === turn ? state.borrowed.get(name) : undefined;
      const tag = state.prepared.get(name);
      return borrowed ?? (tag && tag.until > time ? tag.definition : undefined);
    };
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
    if (state.task?.until <= time) state.task = undefined;
    if (state.task) {
      for (const [name, definition] of state.task.tools) {
        if (current.get(name) !== definition) state.task.tools.delete(name);
      }
      if (!state.task.tools.size) state.task = undefined;
    }
    const changed = [];
    const unavailable = [];
    const atCapacity = [];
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
      for (const name of new Set(names)) {
        const definition = current.get(name);
        if (!definition) { unavailable.push(name); continue; }
        if (isReady(name) || state.task?.tools.has(name)) continue;
        if (action === 'keep') {
          if (state.task?.tools.size >= maxTaskTools) { atCapacity.push(name); continue; }
          state.task ??= { id: randomUUID(), tools: new Map() };
          state.task.tools.set(name, definition);
          state.task.until = time + taskIdleMs;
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
      ...(state.task && { task: { id: state.task.id, names: [...state.task.tools.keys()],
        expiresInSec: Math.ceil((state.task.until - time) / 1000) } }),
      changed,
      unavailable,
      atCapacity,
    };
  }

  return { view, update, touch };
}
