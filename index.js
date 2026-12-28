import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { acquisitionAdvice, argumentFeedback } from './argument-hints.js';
import { searchCatalog } from './catalog.js';
import { createSelections, uniqueDefinitions } from './selection.js';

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
  taskIdleMinutes: z.number().min(1).max(240).default(30).description('Task tool idle lifetime in minutes.'),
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

export function apply(ctx, { always = [], exclude = [], taskIdleMinutes = 30, maxTaskTools = 8, acquisitionMode = 'explicit' } = {}) {
  if (typeof ctx.tools.setRoot !== 'function' || typeof ctx.agents.turnBoundaryOf !== 'function') {
    throw new Error('On-demand toolbox requires the DSH scoped tool registry and agent turn boundaries. Check engines.dsh.');
  }
  if (!Number.isSafeInteger(maxTaskTools) || maxTaskTools < 1 || maxTaskTools > 24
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
  const selections = createSelections({ turnOf, now: () => Date.now(), maxTaskTools, taskIdleMs: Math.round(taskIdleMinutes * 60_000) });
  const liveEntries = viewer => base.getAll(viewer).filter(entry => permitted(entry.name));
  const visibleEntries = viewer => {
    const checkout = selections.view(viewer);
    const live = liveEntries(viewer);
    const current = uniqueDefinitions(live);
    return live.filter(entry => isReady(entry.name) || (current.get(entry.name) === entry && checkout(entry.name) === entry));
  };
  ctx.on('tools/post-execute', argumentFeedback({
    turnOf,
    eligible: exec => !controls.has(exec.name) && permitted(exec.name)
      && exec.toolStep?.agent === exec.agent && exec.toolStep.declares(exec.definition)
      && base.get(exec.name, exec.agent) === exec.definition,
  }));
  if (acquisitionMode === 'work') ctx.on('tools/result', (exec, result) => {
    if (result.isError === false && exec.agent && exec.definition && !exec.parent
        && permitted(exec.name) && base.get(exec.name, exec.agent) === exec.definition) {
      selections.touch(exec.agent, exec.definition);
    }
  });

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
      description: 'Select existing native tools for the current work; call newly selected tools in a later model step. Selection does not execute tools or grant permission.',
      required: ['names'],
      properties: {
        names: namesProperty,
        lifetime: { type: 'string', enum: ['work', 'turn'], default: 'work', description: 'work (default): retain across follow-ups until finish or idle expiry. turn: borrow additional tools for this turn; tools already retained stay retained.' },
      },
      run({ names, lifetime = 'work' }, exec) {
        const agent = caller(exec); exactNames(names);
        return select(agent, { action: lifetime === 'turn' ? 'borrow' : 'keep', names });
      },
    }));
    ctx.tools.register(control({
      name: MANAGE,
      description: 'Inspect or release selections. Finish when this work is complete or before starting unrelated work.',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['finish', 'return', 'status'], description: 'finish: end this work and release all retained and temporary tools. return: release named selections. status: inspect without renewing the idle deadline.' },
        names: { ...namesProperty, default: [], description: 'return: one to six names. finish or status: [] (or omit names). Empty names never means return all here; use finish.' },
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
