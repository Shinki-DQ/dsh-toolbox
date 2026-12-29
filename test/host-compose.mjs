import assert from 'node:assert/strict';
import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleDir, withHost } from './host-test-support.mjs';
import { checkWork } from './check-work.mjs';

const bundle = '@local/dsh-toolbox';
const mode = 'toolbox-work';
const addedId = `preset-${mode}`;
const taskMode = 'toolbox-task';
const taskId = `preset-${taskMode}`;
const taskLabel = '任务工作（按需工具箱最新版） / Task work';
const originalLabel = '按需工具箱 / Toolbox';
const controls = ['toolbox_search', 'toolbox_use'];

await withHost('host-compose', async ({ ctx, home, profileDir, anchor, load, mount }) => {
  const profileAnchor = join(profileDir, 'package.json');
  const baseUrl = pathToFileURL(profileAnchor).href;
  const stock = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'];
  const layers = [...stock, bundle];
  const link = join(profileDir, 'node_modules', bundle);
  await mkdir(dirname(link), { recursive: true });
  await symlink(bundleDir, link, process.platform === 'win32' ? 'junction' : 'dir');
  await writeFile(profileAnchor, JSON.stringify({
    name: 'dsh-profile-toolbox-smoke', private: true,
    dependencies: { [bundle]: `file:${bundleDir}` },
    dsh: { profile: { bundles: layers } },
  }), { flag: 'wx' });

  const { composeEntries, createRuntimeResolution, loadProfileDirectory, PluginPackages, prepareProfileEntries } = load('dsh-app-boot');
  const { stringifyEntryYaml } = load('cordis-plugin-include');
  const { createScope, bindScopeParent } = load('dsh-scope');
  const { ToolStep } = load('dsh-tools/pipeline');
  const profile = loadProfileDirectory(process.env.DSH_PROFILE, profileDir, anchor);
  assert.deepEqual(profile.skippedBundles, []);
  assert.deepEqual(profile.layers.map(layer => layer.packageName), layers);

  const patches = profile.layers.map(layer => layer.patches);
  const baseline = composeEntries(patches.slice(0, stock.length));
  const combined = composeEntries(patches);
  const sameRows = combined.filter(row => row.id !== addedId && row.id !== taskId);
  assert.equal(combined.length, baseline.length + 2);
  assert.equal(stringifyEntryYaml(sameRows), stringifyEntryYaml(baseline), 'all stock rows must remain unchanged');
  const row = id => {
    const found = combined.find(entry => entry.id === id);
    assert.ok(found, `Missing entry ${id}`);
    return found;
  };
  const registry = row('agent-preset-registry');
  const defaultMode = baseline.find(entry => entry.id === 'agent-preset-registry')?.config?.default;
  assert.ok(defaultMode, 'host default exists');
  const defaultPreset = row('preset-' + defaultMode);
  const toolbox = row(addedId);
  const task = row(taskId);
  assert.equal(task.config.name, taskLabel);
  assert.equal(toolbox.config.name, originalLabel);
  assert.deepEqual(task.config.plugins, toolbox.config.plugins.map(plugin => plugin.id === 'toolbox'
    ? { ...plugin, config: { acquisitionMode: 'work' } } : plugin));
  assert.equal(registry.config.default, defaultMode);

  ctx.baseUrl = baseUrl;
  const resolution = await createRuntimeResolution({ installAnchor: anchor, profile, home });
  await ctx.plugin(PluginPackages, { resolution });
  await mount([['cordis-plugin-loader', { baseUrl }]]);
  const group = load('cordis-plugin-group');
  ctx.loader.builtins.group = group.default ?? group;

  const pkg = ctx.pluginPackages.packageOf(bundle, baseUrl);
  assert.equal(await realpath(pkg.dir), await realpath(bundleDir));
  const meta = ctx.pluginPackages.metaOf(bundle, baseUrl);
  assert.equal(meta?.error, undefined);
  assert.deepEqual({ en: meta?.title?.en, zh: meta?.title?.zh }, { en: 'On-demand toolbox', zh: '按需工具箱' });
  assert.ok(meta?.description?.zh?.includes(taskLabel.split(' / ')[0]));
  assert.match(meta.description.en, /Task work/);
  assert.match(meta?.icon ?? '', /^data:image\/svg\+xml;base64,[a-z\d+/=]+$/iu);

  // Only the services used by these presets, not the full Web profile. No
  // server, credentials, connector, provider, or existing user profile.
  await mount([
    'dsh-session-data-persisted', 'dsh-session-store', 'dsh-session-projection',
    'dsh-agent', 'dsh-llm', 'dsh-system-prompt', 'dsh-tools', 'dsh-tool-registry-native', 'dsh-agent-loop',
    ['dsh-working-directory', { defaultDirectory: home }], 'dsh-sandbox-policy',
    ['dsh-fs-local', { cwd: home }], 'dsh-skill', 'dsh-user-questions', 'dsh-subprocess-local',
    'dsh-sandbox-local', 'dsh-pwsh-sandbox', 'dsh-shell-env', 'dsh-jobs-local', 'dsh-commands',
    'dsh-goal', 'dsh-web', 'dsh-cordis-host-runner', 'dsh-token-meter', 'dsh-subagent',
    'dsh-subagent-spawn-in-process', 'dsh-subagent-fork-in-process', 'dsh-ptc-runtime-node',
  ]);

  const addEntries = async entries => {
    for (const entry of prepareProfileEntries(ctx, entries, baseUrl)) await ctx.loader.create(entry);
    await ctx.loader.await();
  };
  const visible = async (expected, requested) => {
    const key = { session: {} };
    const scope = createScope(ctx, key);
    try {
      assert.equal((await ctx.agentPresets.mount(scope.ctx, requested)).id, expected);
      assert.deepEqual(ctx.agentPresets.inspectCompositions(scope.ctx)[0]?.leakedServices, []);
      return ctx.tools.getAll(key).map(definition => definition.name).sort();
    } finally { await scope.dispose(); }
  };

  await addEntries([registry, defaultPreset]);
  const before = await visible(defaultMode);
  // Pin only this optional tool in the test fixture so a missing provider is
  // observable without dispatching a workflow. The shipped preset leaves it on demand.
  const toolboxWithWorkflowProbe = {
    ...toolbox,
    config: {
      ...toolbox.config,
      plugins: toolbox.config.plugins.map(row => row.id === 'toolbox'
        ? { ...row, config: { ...row.config, always: ['workflow'] } }
        : row),
    },
  };
  await addEntries([toolboxWithWorkflowProbe, task]);
  const { presets } = await ctx.agentPresets.remoteExportList();
  assert.deepEqual(presets.filter(entry => entry.isDefault).map(entry => entry.id), [defaultMode]);
  for (const id of [mode, taskMode]) {
    const listed = presets.find(entry => entry.id === id);
    assert.ok(listed);
    assert.equal(listed.name, id === taskMode ? taskLabel : originalLabel);
    assert.equal(listed.isDefault, false);
    assert.equal(listed.broken, undefined);
  }

  const after = await visible(defaultMode);
  const toolboxTools = await visible(mode, mode);
  const workTools = await visible(taskMode, taskMode);
  assert.deepEqual(after, before);
  assert.ok(after.length > 0,'host default has its original tools');
  assert.ok(toolboxTools.includes('read') && !toolboxTools.includes('glob'));
  assert.equal(toolboxTools.includes('workflow'), after.includes('workflow'), 'legacy workflow is kept exactly when the stock host exposes it');
  for (const name of controls) {
    assert.ok(!ctx.tools.get(name) && !after.includes(name) && toolboxTools.includes(name) && workTools.includes(name));
  }
  assert.ok(!after.includes('toolbox_manage') && !toolboxTools.includes('toolbox_manage'));
  assert.ok(workTools.includes('toolbox_manage') && !workTools.includes('job_list'));

  // Actually dispatch a native, read-only tool through the shipped composition.
  const key = {}, scope = createScope(ctx, key);
  await ctx.agentPresets.mount(scope.ctx, taskMode);
  const handle = await ctx.agents.create({ sessionId: 'composed-work', meta: { cwd: home },
    setup(_, agent) { bindScopeParent(agent, key); } });
  try {
    const { agent } = handle;
    const step = () => ToolStep.capture(ctx.tools, agent);
    let seq = 0;
    async function call(name, args) {
      const { results } = await ctx.tools.execute({ agent, toolStep: step(), signal: AbortSignal.timeout(3000),
        calls: [{ type: 'tool-call', id: `composed-${++seq}`, name, arguments: JSON.stringify(args) }] });
      assert.equal(results[0].result.isError, false, name);
      return results[0].result.value;
    }
    agent.session.append('turn/start', { turn: 1 });
    const original = ctx.tools.getRegistration('job_list', agent);
    assert.ok(original && !step().declares(original));
    assert.deepEqual((await call('toolbox_use', { names: ['job_list'] })).task.names, ['job_list']);
    assert.ok(step().declares(original));
    agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } });
    agent.session.append('turn/start', { turn: 2 });
    assert.ok(step().declares(original));
    await call('job_list', {});
    assert.deepEqual((await call('toolbox_manage', { action: 'finish' })).changed, ['job_list']);
    assert.ok(!step().declares(original));
    agent.session.append('turn/end', { turn: 2, reason: { kind: 'completed' } });
  } finally { await handle.dispose(); await scope.dispose(); }
  await mount([['dsh-timeline', { reportsEnabled: false }]]);
  console.log(JSON.stringify(await checkWork({ ctx, load, home })));
  assert.ok(!ctx.get('webServer'));
  return `${baseline.length} stock rows unchanged; ${mode} & ${taskMode}, original default; ${toolboxTools.includes('workflow') ? 'legacy workflow kept' : 'no legacy workflow'}; en/zh metadata and icon; native job_list across turns and finish`;
});
