import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const bundleDir = fileURLToPath(new URL('../', import.meta.url));

// Use the CLI manifest, not the bundle's node_modules. A dependency of the
// shipped base may be nested in an npm installation. On Desktop, run this
// file with the shipped Electron in Node mode for ASAR filesystem support.
function installation() {
  const path = process.argv[2] ?? process.env.DSH_INSTALL_DIR;
  assert.ok(path, 'Set DSH_INSTALL_DIR or pass the installed DSH CLI path as an argument.');
  for (let dir = realpathSync(resolve(path)); ; dir = dirname(dir)) {
    const anchor = join(dir, 'package.json');
    try {
      const manifest = JSON.parse(readFileSync(anchor, 'utf8'));
      if (manifest.name === '@deepseek-ai/dsh') return { dir, anchor, version: manifest.version };
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
    if (dirname(dir) === dir) break;
  }
  throw new Error(`Cannot locate @deepseek-ai/dsh from ${path}. For an app.asar install, use DSH's Electron with ELECTRON_RUN_AS_NODE=1.`);
}

export async function withHost(label, test) {
  const { dir, anchor, version } = installation();
  const cli = createRequire(anchor);
  const anchorOf = (require, pkg) => createRequire(require.resolve(`@deepseek-ai/${pkg}/package.json`));
  const base = anchorOf(cli, 'dsh-base');
  const readers = [cli, base, anchorOf(base, 'dsh-tools'), anchorOf(cli, 'dsh-app-boot'), anchorOf(cli, 'dsh-web-app')];
  function load(name) {
    const specifier = `@deepseek-ai/${name}`;
    for (const require of readers) {
      let entry;
      try { entry = require.resolve(specifier); }
      catch (error) {
        if (error.code === 'MODULE_NOT_FOUND') continue;
        throw error;
      }
      return require(entry);
    }
    throw new Error(`${specifier} is not available from the DSH installation (${version}).`);
  }

  const cwd = process.cwd();
  const temp = await realpath(tmpdir());
  const prefix = `dsh-toolbox-${label}-`;
  const home = await mkdtemp(join(temp, prefix));
  const profileDir = join(home, 'profile');
  Object.assign(process.env, {
    DSH_INSTALL_DIR: dir,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, 'agents'),
    DSH_BUNDLED_SKILL_DIR: '',
    DSH_PROFILE: 'toolbox-smoke',
    DSH_PROFILE_DIR: profileDir,
    DSH_CACHE_DIR: join(home, 'cache'),
    DSH_TELEMETRY_DISABLED: '1',
  });
  globalThis.fetch = async () => { throw new Error('The toolbox smoke test is offline.'); };

  let ctx;
  try {
    await mkdir(profileDir);
    process.chdir(home);
    const { Context } = load('cordis');
    ctx = new Context();
    async function mount(entries) {
      for (const entry of entries) {
        const [name, config = {}] = Array.isArray(entry) ? entry : [entry];
        const pkg = load(name);
        await ctx.plugin(pkg.default ?? pkg, config);
      }
    }
    const result = await test({ ctx, home, profileDir, anchor, load, mount });
    console.log(`${label} OK (DSH ${version}): ${result}`);
  } finally {
    try { await ctx?.fiber.dispose(); }
    finally {
      process.chdir(cwd);
      assert.equal(await realpath(home), home);
      assert.equal(dirname(home), temp);
      assert.ok(basename(home).startsWith(prefix));
      await rm(home, { recursive: true });
    }
  }
}
