import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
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
});

const SEARCH = 'toolbox_search';
const USE = 'toolbox_use';
const controls = new Set([SEARCH, USE]);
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

export function apply(ctx, { always = [], exclude = [] } = {}) {
  if (typeof ctx.tools.setRoot !== 'function' || typeof ctx.agents.turnBoundaryOf !== 'function') {
    throw new Error('On-demand toolbox requires the DSH scoped tool registry and agent turn boundaries. Check engines.dsh.');
  }
  const base = new NativeToolRegistry('dsh-toolbox native registrations');
  const pinned = new Set([...controls, 'read', 'skill', 'ask_user_question', 'exit_plan_mode', ...meeting, ...always]);
  const blocked = new Set(exclude);
  const permitted = name => controls.has(name) || !blocked.has(name);
  const isReady = name => pinned.has(name) && permitted(name);
  const turnOf = agent => agent?.session ? ctx.agents.turnBoundaryOf(agent.session).openTurnStartSeq : undefined;
  const selections = createSelections({ turnOf });
  const liveEntries = viewer => base.getAll(viewer).filter(entry => permitted(entry.name));

  // setRoot keeps DSH's registrations, scoped restrictions and dynamic
  // inclusions as the source. Do not wrap/copy callables or call execute here.
  ctx.tools.setRoot({
    register: base.register.bind(base),
    include: base.include.bind(base),
    get(name, viewer) {
      if (!permitted(name)) return undefined;
      if (isReady(name)) return base.get(name, viewer);
      const selected = selections.view(viewer)(name);
      return selected && base.get(name, viewer) === selected ? selected : undefined;
    },
    getAll(viewer) {
      const checkout = selections.view(viewer);
      const live = liveEntries(viewer);
      const current = uniqueDefinitions(live);
      // Preserve the underlying runtime's conflict diagnostic for basics;
      // conflicting optional registrations cannot be discovered or checked out.
      return live.filter(entry => isReady(entry.name) || (current.get(entry.name) === entry && checkout(entry.name) === entry));
    },
  });

  function caller(exec) {
    const agent = exec.agent;
    if (!agent?.session || exec.toolStep?.agent !== agent || exec.parent !== undefined || turnOf(agent) == null) {
      throw new Error('Use the toolbox only from your own active model turn.');
    }
    exec.signal.throwIfAborted();
    return agent;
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
      if (names && (!names.length || names.length > 6 || names.some(name => !name || name.length > 128 || /[\s\p{C}]/u.test(name)))) {
        throw new ToolArgsError(['Provide one to six exact tool names, up to 128 characters each, with no whitespace or control characters.']);
      }
      return selections.update(agent, { action, names }, uniqueDefinitions(liveEntries(agent)), isReady);
    },
  }));
}
