import assert from 'node:assert/strict';
import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleDir, endUserTurn, mountToolHost, startUserTurn, success, withHost } from './host-test-support.mjs';
import { checkWork } from './check-work.mjs';
import { checkDialogue } from './check-dialogue.mjs';

const bundle = '@local/dsh-toolbox';
const oldMode = 'toolbox-work';
const oldId = `preset-${oldMode}`;
const taskMode = 'toolbox-task';
const taskId = `preset-${taskMode}`;
const taskLabel = '任务工作（按需工具箱最新版） / Task work';
const controls = ['toolbox_manage', 'toolbox_search', 'toolbox_use'];

await withHost('host-compose', async host => {
  const { ctx, home, profileDir, anchor, load, mount } = host;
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
  const stockIds = new Set(baseline.map(row => row.id));
  const additions = combined.filter(row => !stockIds.has(row.id));
  assert.equal(stringifyEntryYaml(combined.filter(row => stockIds.has(row.id))), stringifyEntryYaml(baseline),
    'all stock rows, including unmounted presets and their availability, must remain unchanged');
  const row = id => {
    const found = combined.find(entry => entry.id === id);
    assert.ok(found, `Missing entry ${id}`);
    return found;
  };
  const registry = row('agent-preset-registry');
  const defaultMode = baseline.find(entry => entry.id === 'agent-preset-registry')?.config?.default;
  assert.ok(defaultMode, 'host default exists');
  const defaultPreset = row('preset-' + defaultMode);
  const task = row(taskId);
  assert.equal(task.config.id, taskMode);
  assert.equal(task.config.name, taskLabel);
  assert.equal(task.config.availability, undefined);
  assert.match(task.config.description, /3 轮且满 60 分钟/u);
  assert.equal(task.config.plugins.find(plugin => plugin.id === 'toolbox')?.config?.acquisitionMode, 'work');
  const old = row(oldId);
  assert.equal(old.config.id, oldMode);
  assert.equal(old.config.availability, 'hidden', 'retaining the ID for saved sessions must not expose it as a new choice');
  assert.deepEqual(old.config.plugins, task.config.plugins, 'the saved-session ID uses the same composition');
  assert.deepEqual(additions.map(entry => entry.id).sort(), [taskId, oldId].sort(),
    'the public release does not bundle any private trial preset');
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
  await mountToolHost(host, [
    // The desktop host mounts independent services together. This sequential
    // fixture must provide fs before awaiting its working-directory consumer.
    ['dsh-fs-local', { cwd: home }], ['dsh-working-directory', { defaultDirectory: home }],
    'dsh-sandbox-policy', 'dsh-skill', 'dsh-user-questions', 'dsh-subprocess-local',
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
  const beforeRoster = (await ctx.agentPresets.remoteExportList()).presets;
  await addEntries(additions);
  const { presets, unavailable } = await ctx.agentPresets.remoteExportList();
  const choices = presets.filter(entry => !beforeRoster.some(previous => previous.id === entry.id));
  assert.deepEqual(choices.map(entry => entry.id), [taskMode]);
  assert.deepEqual(presets.filter(entry => entry.id !== taskMode), beforeRoster);
  const [listed] = choices;
  assert.equal(listed.name, taskLabel);
  assert.equal(listed.description, task.config.description);
  assert.equal(listed.isDefault, false);
  assert.equal(listed.broken, undefined);
  assert.equal(unavailable?.[oldMode]?.id, oldMode);
  assert.equal(unavailable[oldMode].broken, undefined);

  const after = await visible(defaultMode);
  const workTools = await visible(taskMode, taskMode);
  assert.deepEqual(await visible(oldMode, oldMode), workTools);
  assert.deepEqual(after, before);
  assert.ok(after.length > 0, 'host default has its original tools');
  assert.ok(workTools.includes('read') && !workTools.includes('glob'));
  for (const name of controls) {
    assert.ok(!ctx.tools.get(name) && !after.includes(name) && workTools.includes(name), name);
  }
  assert.ok(!workTools.includes('job_list') && !workTools.includes('workflow'));

  // Use the same selector as the picker on a synthetic, still-empty session.
  {
    const blank = await ctx.agents.create({ sessionId: 'toolbox-blank-picker', meta: { cwd: home },
      async setup(scope) { await ctx.agentPresets.mount(scope); } });
    try {
      const { agent } = blank;
      assert.equal(ctx.agentPresets.composedPreset(agent.ctx), defaultMode);
      const from = agent.session.seq;
      assert.equal(await ctx.agentPresets.select(agent, taskMode), taskMode);
      assert.equal(ctx.agentPresets.composedPreset(agent.ctx), taskMode);
      assert.equal(ctx.agentPresets.presetForSession(agent.session), taskMode);
      assert.deepEqual(agent.session.snapshotEvents(from).filter(e => e.type === 'agent-preset/selected')
        .map(e => e.data.agentPreset), [taskMode]);
      assert.deepEqual(ctx.tools.getAll(agent).map(t => t.name).sort(), workTools);
      assert.deepEqual(await visible(defaultMode), before);
    } finally { await blank.dispose(); }
  }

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
      assert.equal(results.length, 1);
      return success(results[0].result);
    }
    startUserTurn(agent, 1);
    const original = ctx.tools.getRegistration('job_list', agent);
    assert.ok(original && !step().declares(original));
    // Older hosts shipped an optional workflow plugin; newer ones need not.
    // It must be discoverable when registered and still start out on demand.
    const workflow = ctx.tools.getRegistration('workflow', agent);
    const found = (await call('toolbox_search', { query: 'workflow' })).matches.some(item => item.name === 'workflow');
    assert.equal(found, Boolean(workflow));
    const retained = (await call('toolbox_use', { names: ['job_list'] })).task;
    assert.deepEqual(retained.names, ['job_list']);
    assert.deepEqual(retained.idle, []);
    assert.equal(retained.expiresInSec, undefined);
    assert.deepEqual((await call('toolbox_manage', { action: 'status' })).task.policy,
      { idleAfterTurns: 3, alsoUnusedForSec: 3600, capacity: 8 });
    assert.ok(step().declares(original));
    endUserTurn(agent, 1);
    startUserTurn(agent, 2);
    assert.ok(step().declares(original));
    await call('job_list', {});
    assert.deepEqual((await call('toolbox_manage', { action: 'finish' })).changed, ['job_list']);
    assert.ok(!step().declares(original));
    endUserTurn(agent, 2);
  } finally { await handle.dispose(); await scope.dispose(); }
  await mount([['dsh-timeline', { reportsEnabled: false }]]);
  console.log(JSON.stringify(await checkWork({ ctx, load, home, mount, mode: taskMode })));
  console.log(JSON.stringify(await checkDialogue({ ctx, home, mount, mode: taskMode })));
  assert.ok(!ctx.get('webServer'));
  return `${baseline.length} stock rows unchanged; only ${taskMode} added to picker; en/zh metadata and icon; native job_list across turns and finish`;
});
