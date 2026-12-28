import { createHash } from 'node:crypto';

// Only inspect the selected definition. Skip computed and conditional shapes;
// the native schema and action rules always have the last word.
const hasConditions = ['oneOf', 'anyOf', 'allOf', 'if', 'not', '$ref', '$dynamicRef', 'dependentRequired', 'dependentSchemas', 'dependencies'];
const ownValue = (obj, key) => Object.getOwnPropertyDescriptor(obj, key)?.value;
function fields(definition) {
  const schema = ownValue(definition, 'parameters');
  if (!schema || ownValue(schema, 'type') !== 'object' || hasConditions.some(k => Object.hasOwn(schema, k))) return;
  const properties = ownValue(schema, 'properties');
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return;
  const keys = Object.keys(properties);
  const names = Object.hasOwn(schema, 'required') ? ownValue(schema, 'required') : [];
  if (!Array.isArray(names) || names.length > 10 || names.length >= keys.length) return;
  const required = Array.from({length: names.length}, (_, i) => ownValue(names, i));
  if (!required.every(k => typeof k === 'string' && /^[\p{L}_][\p{L}\p{N}_.-]{0,47}$/u.test(k) && Object.hasOwn(properties, k))) return;
  return { required, optional: keys.filter(k => !required.includes(k)) };
}

// Only on new selections. An empty schema-required list does not imply that
// an empty call is meaningful; tools may enforce action-dependent rules.
export function acquisitionAdvice(definitions) {
  const required = [];
  let budget = 360;
  for (const definition of definitions) {
    try {
      const info = fields(definition);
      if (!info) continue;
      const entry = [definition.name, info.required];
      const size = JSON.stringify(entry).length;
      if (size > budget) continue;
      budget -= size;
      required.push(entry);
    } catch { /* A dynamic schema must not break acquisition. */ }
  }
  if (required.length) return {
    schemaRequired: required,
    hint: 'Include other fields only as needed by the action. Omit unused options; do not invent placeholders or permission requests.',
  };
}

// Ephemeral equality check only. No values, identifiers, or digests in logs.
function fingerprint(args) {
  // Input is parsed JSON. Skip oversized calls rather than sorting or copying
  // arbitrarily large collections for a nonessential hint.
  let remaining = 32768;
  const skip = Symbol();
  try {
    const text = JSON.stringify(args, (key, value) => {
      remaining -= key.length + 1 + (typeof value === 'string' ? value.length : 0);
      if (remaining < 0) throw skip;
      if (!value || typeof value !== 'object') return value;
      if (Array.isArray(value)) {
        if (value.length > remaining) throw skip;
        return value;
      }
      const keys = Object.keys(value);
      if (keys.length > 1024) throw skip;
      return Object.fromEntries(keys.sort().map(k => [k, value[k]]));
    });
    if (text && text.length <= 32768) return createHash('sha256').update(text).digest('hex');
  } catch { /* No comparison; the original diagnostic still applies. */ }
}

// An advisory only, never a tool retry or argument rewrite. Keep the original
// failure code, text and downstream policy decisions intact.
export function argumentFeedback({turnOf, eligible}) {
  const attempts = new WeakMap();
  return async (exec, result, next) => {
    const decision = await next();
    if (decision.kind !== 'accept' || exec.signal.aborted || !exec.agent || !exec.definition || exec.parent !== undefined) return decision;
    try {
      const {agent, definition, arguments: args} = exec;
      const prior = attempts.get(agent);
      const code = result.error?.info?.code;
      if (!result.isError || typeof code !== 'string' || !/(?:^|_)INVALID_(?:ARGS|ARGUMENTS?|PARAMETERS?)$/u.test(code)) {
        prior?.failures.delete(definition);
        return decision;
      }
      if (Object.hasOwn(decision, 'content') || Object.hasOwn(decision, 'value') || !eligible(exec)) return decision;
      const turn = turnOf(agent);
      if (turn == null) return decision;
      const state = prior?.turn === turn ? prior : {turn, failures: new WeakMap()};
      attempts.set(agent, state);
      const key = fingerprint(args);
      const last = state.failures.get(definition);
      const repeated = key && last?.key === key && last.code === code;
      state.failures.set(definition, {key, code});
      const placeholders = fields(definition)?.optional.some(k => {
        if (!args || !Object.hasOwn(args, k)) return false;
        const v = args[k];
        return v === null || v === '' || (Array.isArray(v) && v.length === 0);
      });
      const text = repeated
        ? 'Repeated rejected arguments. Stop repeating this call. If the interface forces extra fields, report the mismatch.'
        : placeholders
          ? 'Empty optional fields still count as supplied. Omit unused options; keep intentional empty values. Do not repeat unchanged arguments.'
          : 'Check the action and its required fields. Do not repeat unchanged arguments.';
      return {...decision, content: [...result.content, {type: 'text', text}]};
    } catch { return decision; }
  };
}
