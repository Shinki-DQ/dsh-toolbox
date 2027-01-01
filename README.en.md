# On-demand toolbox

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

**Choose 任务工作（按需工具箱最新版） / Task work before the first message in a new session.**

On-demand toolbox is the plugin name. The old per-turn Toolbox mode shown in earlier videos is retired. Choose Task work for one-off queries and longer tasks alike. Its name and ID (`toolbox-task`) stay the same.

This optional mode for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) starts with a few basic tools and finds others when needed. Ask for work normally. Installation does not edit your default selection, grant permissions or change model settings.

For example, a log reader stays available after five quick follow-ups in ten minutes, or a two-hour break with only one unused turn. Each tool expires only after **both three completed user turns without use and 60 minutes of inactivity**. Using another tool no longer resets its timer.

**Optional tool fields keep turning into empty strings?** See the [Responses comparison and standalone probe](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/repro), [experiment history and counterexamples](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/docs/history) and [release verification](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md). The tested custom Responses route treated an omitted `strict` differently from explicit `strict: false`. This is not a universal setting or a fix shipped by the plugin.

## Install

Check About in DSH Desktop or run `dsh --version`. **v0.3.0 supports only `0.4.1-alpha.1` and `0.4.1-alpha.2`**. No build or Meeting Table installation is required. Earlier hosts lack hidden presets. For `0.3.0-rc.3` through `rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2` and `0.4.0-rc.1`, use [v0.2.2](https://github.com/Shinki-DQ/dsh-toolbox/releases/tag/v0.2.2) or pin `#v0.2.2` instead of tracking the latest tag.

### DSH Desktop

1. Download and extract `dsh-toolbox-*.zip` from the [release page](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest).
2. Choose **Plugins → Add plugin** and enter the absolute path of the folder that directly contains `package.json`. Install and enable it. Keep that folder if you install from a local directory.
3. Start a new session. **Before sending the first message**, open the composer mode menu and choose **任务工作（按需工具箱最新版） / Task work**.

### Windows command line (optional)

Open DSH Desktop once, then quit it fully. Install Git first. If you installed DSH somewhere other than the default location, adjust `$dsh` accordingly.

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

This follows stable Git tags; it does not choose a tag based on your DSH version. Check the [release notes](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest) before updating. To pin this release, use `#v0.3.0` instead of `#semver:*`. For a tag-tracking installation, quit DSH and run:

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### Upgrade or change installation sources

Existing Toolbox sessions resume under the original `toolbox-work` ID with the new Task work behavior. No history is rewritten. **If the retired mode was your default, choose Task work as the default** or DSH will fall back to another visible mode. No change is needed if Task work was already your default. Finish active operations before switching. Resume old sessions only after enabling the new package and restarting.

To update a local-directory installation or switch it to Git, uninstall the old bundle in **Plugins**, then install from the new source. Both packages use the same name. Reopen DSH after a command-line installation. Check the version and enabled status in **Plugins**, and restart if DSH asks. Test in a new session rather than using an existing one to check the version.

If the toolbox is missing from the mode menu, check the installed version and enabled status first. If it still does not appear, check the preset diagnostics in DSH's session mode settings.

## Use it

In **Task work** try: “Find the Markdown files that mention ‘pending review’. Give me file names and line numbers. Don't edit anything. I'll ask about a second phrase next, so keep the tools.” Then: “Now search for ‘approved’, finish this task and release the tools.” Ask the assistant to distinguish no matches from a missing tool or a denied call.

- **Retention**: up to 8 tools by default. Each tool's clock starts at its last successful call, or its first selection if never used. After 3 unused user turns the tool is idle but still callable. Expiry is checked lazily once both conditions hold.
- **At capacity**: only the least recently used idle tools can be replaced. If none are idle, the request reports capacity instead of dropping active tools. Temporary loans (`lifetime: turn`) are also available.
- **Early release**: ask the assistant to finish the task and release tools. In `toolbox_manage`, `status` only inspects, `return` requires names and `finish` releases all. Cancelling a turn does not finish the task. Selections do not transfer across restarts, reloads, agents or branches; select tools again when resuming.
- Search by keywords, browse or use exact names. Newly selected tools become callable on the next step. Hints show only top-level required keys for simple schemas; an empty list does not guarantee that `{}` works. Native errors remain visible. No argument rewriting or automatic retries.
- Searching and selecting tools do not run them, install plugins, or grant permissions. Actual calls use the original DSH execution pipeline, sandbox, and approvals. The optional [Meeting Table](https://github.com/Shinki-DQ/dsh-meeting-table) integration leaves room authorization unchanged.
- Starting with fewer tool definitions can help, but looking up and borrowing tools can add model steps. Lower latency or cost is not guaranteed.

## Development

Run from the [source tree](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.3.0), not the runtime ZIP. Node.js ≥24.9 only; no installation, account or network needed:

```sh
node docs/history/verify.mjs
node repro/verify.mjs
node --test "test/*.test.js" repro/probe.test.mjs
```

See [isolated tests for this release](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.3.0/docs/task-work.md). A custom native preset may mount `@local/dsh-toolbox` with `acquisitionMode: work` as its only tool root. Omitting the mode preserves the explicit acquisition API for custom compositions. Do not mount it alongside PTC or another root.
