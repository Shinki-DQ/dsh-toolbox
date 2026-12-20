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

export function createSelections({ turnOf, now = Date.now }) {
  const byAgent = new WeakMap();

  function view(agent) {
    const state = agent?.session ? byAgent.get(agent) : undefined;
    if (!state) return () => undefined;
    const turn = turnOf(agent);
    if (turn == null) return () => undefined;
    const time = now();
    return name => {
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
    const changed = [];
    const unavailable = [];
    const atCapacity = [];
    if (action === 'return') {
      const returning = new Set(names ?? [...state.borrowed.keys(), ...state.prepared.keys()]);
      for (const name of returning) {
        const wasBorrowed = state.borrowed.delete(name);
        const wasPrepared = state.prepared.delete(name);
        if (wasBorrowed || wasPrepared) changed.push(name);
      }
    } else if (action === 'borrow' || action === 'prepare') {
      for (const name of new Set(names)) {
        const definition = current.get(name);
        if (!definition) { unavailable.push(name); continue; }
        if (isReady(name)) continue;
        if (action === 'borrow') {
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
    if (state.borrowed.size || state.prepared.size) byAgent.set(agent, state);
    else byAgent.delete(agent);
    return {
      ready: [...current].filter(([name, definition]) => definition && isReady(name)).map(([name]) => name),
      borrowed: [...state.borrowed.keys()],
      prepared: [...state.prepared].map(([name, tag]) => ({ name, expiresInSec: Math.ceil((tag.until - time) / 1000) })),
      changed,
      unavailable,
      atCapacity,
    };
  }

  return { view, update };
}
