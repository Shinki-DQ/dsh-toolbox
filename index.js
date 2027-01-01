import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { acquisitionAdvice, argumentFeedback } from './argument-hints.js';
import { searchCatalog } from './catalog.js';
import { createSelections, uniqueDefinitions, IDLE_TURNS, IDLE_MINUTES } from './selection.js';

function hostRequire() {
  const anchors = [];
  if (process.env.DSH_INSTALL_DIR) anchors.push(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  if (process.resourcesPath) {
    anchors.push(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'));
  }
  if (process.argv[1]) {
    try { anchors.push(join(dirname(realpathSync(process.argv[1])), '..', 'package.json')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const manifest of anchors) {
    const load = createRequire(manifest);
    try {
      if (load(manifest).name === '@deepseek-ai/dsh') return load;
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error('On-demand toolbox could not locate the running @deepseek-ai/dsh installation.');
}

// Use the host's own Tools, not another copy from the user's profile. Tools
// is a dependency of dsh-base, not a direct production dependency of the CLI.
const loadHost = hostRequire();
const loadBase = createRequire(loadHost.resolve('@deepseek-ai/dsh-base/package.json'));
const { NativeToolRegistry } = loadBase('@deepseek-ai/dsh-tools/pipeline');
const { assertObjectJsonSchema, ToolArgsError, validateJsonSchemaValue } = loadBase('@deepseek-ai/dsh-tools');
const z = loadHost('@deepseek-ai/schemastery');

export const name = 'dsh-toolbox';
export const inject = ['tools', 'agents'];
export const Config = z.object({
  always: z.array(z.string().min(1).required()).description('Extra existing names to keep in the initial tool list.'),
  exclude: z.array(z.string().min(1).required()).description('Existing names not offered by this toolbox preset.'),
  taskIdleTurns: z.number().min(1).max(50).default(IDLE_TURNS).description('Completed user turns without use before a tool is idle.'),
  taskIdleMinutes: z.number().min(1).max(240).default(IDLE_MINUTES).description('Also require this many minutes since last success or first selection to auto-return an idle tool.'),
  maxTaskTools: z.number().min(1).max(24).default(8).description('Maximum retained task tools.'),
  acquisitionMode: z.union(['explicit', 'work']).default('explicit').description('explicit keeps legacy actions; work makes named acquisitions retained by default with separate lifecycle management.'),
});

const SEARCH = 'toolbox_search';
const USE = 'toolbox_use';
const MANAGE = 'toolbox_manage';
const meeting = ['meeting_read', 'meeting_execution', 'meeting_send'];
const jsonOutput = {
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
};

function control({ name, description, properties, required = [], run }) {
  const parameters = { type: 'object', properties, required, additionalProperties: false };
  assertObjectJsonSchema(parameters);
  return {
    name, description, parameters, output: jsonOutput, host: 'independent',
    async execute(args, exec) {
      const violations = validateJsonSchemaValue(parameters, args, '');
      if (violations.length) throw new ToolArgsError(violations);
      return run(args, exec);
    },
  };
}

export function apply(ctx, { always = [], exclude = [], taskIdleMinutes = IDLE_MINUTES,
  taskIdleTurns = IDLE_TURNS, maxTaskTools = 8, acquisitionMode = 'explicit' } = {}) {
  if (typeof ctx.tools.setRoot !== 'function' || typeof ctx.agents.turnBoundaryOf !== 'function') {
    throw new Error('On-demand toolbox requires the DSH scoped tool registry and agent turn boundaries. Check engines.dsh.');
  }
  if (!Number.isSafeInteger(maxTaskTools) || maxTaskTools < 1 || maxTaskTools > 24
      || !Number.isSafeInteger(taskIdleTurns) || taskIdleTurns < 1 || taskIdleTurns > 50
      || !Number.isFinite(taskIdleMinutes) || taskIdleMinutes < 1 || taskIdleMinutes > 240) {
    throw new RangeError('Invalid task retention limits.');
  }
  if (!['explicit', 'work'].includes(acquisitionMode)) throw new RangeError('acquisitionMode must be explicit or work.');
  const controls = new Set([SEARCH, USE, ...(acquisitionMode === 'work' ? [MANAGE] : [])]);
  const base = new NativeToolRegistry('dsh-toolbox native registrations');
  const pinned = new Set([...controls, 'read', 'skill', 'ask_user_question', 'exit_plan_mode', ...meeting, ...always]);
  const blocked = new Set(exclude);
  const permitted = name => controls.has(name) || !blocked.has(name);
  const isReady = name => pinned.has(name) && permitted(name);
  const turnOf = agent => agent?.session ? ctx.agents.turnBoundaryOf(agent.session).openTurnStartSeq : undefined;
  const selections = createSelections({ turnOf, now: () => Date.now(), maxTaskTools, taskIdleTurns,
    taskIdleMs: Math.round(taskIdleMinutes * 60_000) });
  const liveEntries = viewer => base.getAll(viewer).filter(entry => permitted(entry.name));
  const visibleEntries = viewer => {
    const live = liveEntries(viewer);
    const current = uniqueDefinitions(live);
    const checkout = selections.view(viewer, current);
    return live.filter(entry => isReady(entry.name) || (current.get(entry.name) === entry && checkout(entry.name) === entry));
  };
  ctx.on('tools/post-execute', argumentFeedback({
    turnOf,
    eligible: exec => !controls.has(exec.name) && permitted(exec.name)
      && exec.toolStep?.agent === exec.agent && exec.toolStep.declares(exec.definition)
      && base.get(exec.name, exec.agent) === exec.definition,
  }));
  if (acquisitionMode === 'work') {
    // Live only: keep just a boundary and a flag, never message text or historical logs.
    const turns = new WeakMap();
    ctx.on('session/event', (session, event) => {
      if (event.type === 'turn/start') {
        turns.set(session, { seq: event.seq, turn: event.data.turn, user: false });
      } else if (event.type === 'user/message' && event.surfaceOp === 'append' && event.data.source?.kind === 'user') {
        const open = turns.get(session);
        if (open) open.user = true;
      } else if (event.type === 'turn/end') {
        const open = turns.get(session);
        turns.delete(session);
        if (!open?.user || open.turn !== event.data.turn || event.data.reason.kind !== 'completed') return;
        const agent = ctx.agents.get(session.id);
        if (agent?.session === session) selections.complete(agent, open.seq);
      }
    });

    const pending = new WeakMap();
    ctx.on('tools/pre-execute', (exec, next) => {
      if (exec.agent && exec.definition && !exec.parent && !isReady(exec.name)
          && exec.toolStep?.agent === exec.agent && exec.toolStep.declares(exec.definition)) {
        const ticket = selections.capture(exec.agent, exec.definition);
        if (ticket) pending.set(exec, ticket);
      }
      return next();
    });
    ctx.on('tools/result', (exec, result) => {
      const ticket = pending.get(exec);
      if (!ticket) return;
      pending.delete(exec);
      if (result.isError === false && !exec.signal.aborted && permitted(exec.name)
          && base.get(exec.name, exec.agent) === exec.definition) selections.touch(exec.agent, ticket);
    });
  }

  ctx.tools.setRoot({
    register: base.register.bind(base),
    include: base.include.bind(base),
    get(name, viewer) {
      if (!permitted(name)) return undefined;
      if (isReady(name)) return base.get(name, viewer);
      const selected = selections.view(viewer)(name);
      return selected && base.get(name, viewer) === selected ? selected : undefined;
    },
    getAll: visibleEntries,
  });

  function caller(exec) {
    const agent = exec.agent;
    if (!agent?.session || exec.toolStep?.agent !== agent || exec.parent !== undefined || turnOf(agent) == null) {
      throw new Error('Use the toolbox only from your own active model turn.');
    }
    exec.signal.throwIfAborted();
    return agent;
  }

  function select(agent, args) {
    const current = uniqueDefinitions(liveEntries(agent));
    const result = selections.update(agent, args, current, isReady);
    if (args.action !== 'return' && result.changed.length) {
      const advice = acquisitionAdvice(result.changed.map(name => current.get(name)));
      if (advice) result.callHints = advice;
    }
    return result;
  }

  function exactNames(names) {
    if (!names.length || names.length > 6 || names.some(name => !name || name.length > 128 || /[\s\p{C}]/u.test(name))) {
      throw new ToolArgsError(['Use one to six exact tool names, at most 128 characters each, without whitespace or control characters.']);
    }
  }

  ctx.tools.register(control({
    name: SEARCH,
    description: 'Find existing tools in this session by task or name. Returns names and short summaries without running tools.',
    properties: {
      query: { type: 'string', description: 'Task keywords, up to 160 characters, e.g. “search the web” or “查网页”. Omit to browse.' },
      limit: { type: 'integer', description: '1 to 8 results. Default: 5.' },
      offset: { type: 'integer', description: 'Use nextOffset from the previous result to continue.' },
    },
    run({ query = '', limit = 5, offset = 0 }, exec) {
      if (query.length > 160 || limit < 1 || limit > 8 || offset < 0 || offset > 10_000) {
        throw new ToolArgsError(['query: at most 160 characters; limit: 1–8; offset: 0–10000.']);
      }
      const current = uniqueDefinitions(liveEntries(caller(exec)));
      return searchCatalog([...current].filter(([name, definition]) => definition && !controls.has(name)).map(([, definition]) => definition),
        query, { limit, offset });
    },
  }));

  if (acquisitionMode === 'work') {
    const namesProperty = { type: 'array',
      items: { type: 'string' }, description: 'One to six exact discovered tool names, at most 128 characters each.' };
    ctx.tools.register(control({
      name: USE,
      description: 'Select tools for later steps. No execution or permission grant. At capacity, new work tools replace the oldest idle tools only.',
      required: ['names'],
      properties: {
        names: namesProperty,
        lifetime: { type: 'string', enum: ['work', 'turn'], default: 'work', description: `work: retain across replies. Auto-return after BOTH ${taskIdleTurns} unused user turns and ${taskIdleMinutes} min unused. turn: temporary; never downgrades retained tools.` },
      },
      run({ names, lifetime = 'work' }, exec) {
        const agent = caller(exec); exactNames(names);
        return select(agent, { action: lifetime === 'turn' ? 'borrow' : 'keep', names });
      },
    }));
    ctx.tools.register(control({
      name: MANAGE,
      description: 'Manage tools across follow-ups. Idle tools remain callable.',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['finish', 'return', 'status'], description: 'finish: release all on request, when the whole task is clearly done or before unrelated work, not after each reply or subtask. return: release named tools. status: inspect without renewal.' },
        names: { ...namesProperty, default: [], description: 'return: one to six names. finish or status: omit or [].' },
      },
      run({ action, names = [] }, exec) {
        const agent = caller(exec);
        if (action === 'return' ? !names.length : names.length > 0) {
          throw new ToolArgsError([action === 'return'
            ? 'With action return, pass one to six names. To release all selections, use {"action":"finish","names":[]}.'
            : `With action ${action}, use ${JSON.stringify({ action, names: [] })}; non-empty names are only accepted by return.`]);
        }
        if (names.length) exactNames(names);
        return select(agent, { action: action === 'finish' ? 'return' : action, names: names.length ? names : undefined });
      },
    }));
    return;
  }

  ctx.tools.register(control({
    name: USE,
    description: 'Borrow, prepare, return, or inspect tools. Borrow known names directly. Selected tools become callable by name on the next model step; selection never runs or authorizes a tool.',
    required: ['action'],
    properties: {
      action: { type: 'string', enum: ['borrow', 'prepare', 'return', 'status'], description: 'borrow: for this turn, up to 8. prepare: for a specific follow-up, up to 3 for 30 minutes. return: release selections. status: view selections.' },
      names: { type: 'array', items: { type: 'string' }, description: 'One to six exact tool names. Required to borrow or prepare. Omit to return all or check status.' },
    },
    run({ action, names }, exec) {
      const agent = caller(exec);
      if ((!names && (action === 'borrow' || action === 'prepare')) || (action === 'status' && names)) {
        throw new ToolArgsError(['borrow and prepare require names; status does not accept names.']);
      }
      if (names) exactNames(names);
      return select(agent, { action, names });
    },
  }));
}
