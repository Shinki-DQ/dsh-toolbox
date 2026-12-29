# On-demand toolbox

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

**For the latest On-demand toolbox mode, choose Task work.**

Start a new session and open the mode menu before sending your first message. The plugin is called On-demand toolbox (按需工具箱), but the menu entry **Toolbox** is the original, per-turn mode.

Two opt-in modes for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). Start with a few basic tools and find the rest when needed. Ask for work normally; no tool names required. Installation does not switch sessions, change the default, grant permissions or edit model settings.

| Choose in a new session | Best for | On a follow-up |
| --- | --- | --- |
| **任务工作（按需工具箱最新版） / Task work** | Iterating on one task | Keep selected tools available until release or idle expiry |
| **按需工具箱 / Toolbox** | One-off requests; the original mode | Borrow again unless explicitly prepared |

**Optional tool fields keep turning into empty strings?** See the [Responses comparison and standalone probe](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/repro), [experiment history and counterexamples](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/docs/history) and [release verification](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md). The tested custom Responses route treated an omitted `strict` differently from explicit `strict: false`. This is not a universal setting or a fix shipped by the plugin.

## Install

Check About in DSH Desktop or run `dsh --version`. The manifest retains **DSH `0.3.0-rc.3`, `0.3.0-rc.4`, `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-rc.1`, and `0.4.1-alpha.1`**. Re-tested on Windows Desktop `0.4.1-alpha.1`, not every older host. `workflow` stays available on 0.3; the preset omits the two removed workflow plugins on 0.4. No build step or Meeting Table installation is required.

### DSH Desktop

1. Download and extract `dsh-toolbox-*.zip` from the [release page](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest).
2. Choose **Plugins → Add plugin** and enter the absolute path of the folder that directly contains `package.json`. Install and enable it. Keep that folder if you install from a local directory.
3. Start a new session. **Before sending the first message**, open the composer mode menu and choose **任务工作（按需工具箱最新版） / Task work**. If you only see an icon, reopen the menu to check that **Task work** is selected, not a trial entry. In v0.2.0 this same mode was called **任务工作 / Task work**.

### Windows command line (optional)

Open DSH Desktop once, then quit it fully. Install Git first. If you installed DSH somewhere other than the default location, adjust `$dsh` accordingly.

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

This follows stable Git tags; it does not choose a tag based on your DSH version. Check the [release notes](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest) before updating. To pin this release, use `#v0.2.2` instead of `#semver:*`. For a tag-tracking installation, quit DSH and run:

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### Upgrade or change installation sources

To update a local-directory installation or switch it to Git, uninstall the old bundle in **Plugins**, then install from the new source. Both packages use the same name. Reopen DSH after a command-line installation. Check the version and enabled status in **Plugins**, and restart if DSH asks. Test in a new session rather than using an existing one to check the version.

If the toolbox is missing from the mode menu, check the installed version and enabled status first. If it still does not appear, check the preset diagnostics in DSH's session mode settings.

## Use it

In **Task work** try: “Find the Markdown files that mention ‘pending review’. Give me file names and line numbers. Don't edit anything. I'll ask about a second phrase next, so keep the tools.” Then: “Now search for ‘approved’, finish this task and release the tools.” Ask the assistant to distinguish no matches from a missing tool or a denied call.

- **Task work** retains up to 8 tools by default. Adding a new member or successfully using a retained one resets the group's 30-minute idle deadline. Temporary loans are separate. Changing topics or cancelling a turn does not automatically finish work. Ask the assistant to release the tools; `toolbox_manage` with `finish` releases all, `status` only inspects.
- **Toolbox** borrows up to 8 tools until turn completion or cancellation. Prepare up to 3 for up to 30 minutes. Neither mode transfers selections to a different agent, reload or branch.
- **Early release**: in Toolbox, `toolbox_use` with `return` releases all only if `names` is omitted. In Task work, `toolbox_manage` with `return` requires names; use `finish` for all.
- Search by keywords, browse or use exact names. Newly selected tools become callable on the next step. Hints show only top-level required keys for simple schemas; an empty list does not guarantee that `{}` works. Native errors remain visible. No argument rewriting or automatic retries.
- Searching and selecting tools do not run them, install plugins, or grant permissions. Actual calls use the original DSH execution pipeline, sandbox, and approvals. The optional [Meeting Table](https://github.com/Shinki-DQ/dsh-meeting-table) integration leaves room authorization unchanged.
- Starting with fewer tool definitions can help, but looking up and borrowing tools can add model steps. Lower latency or cost is not guaranteed.

## Development

Run from the [source tree](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.1), not the runtime ZIP. Node.js ≥24.9 only; no installation, account or network needed:

```sh
node docs/history/verify.mjs
node repro/verify.mjs
node --test "test/*.test.js" repro/probe.test.mjs
```

See [isolated host tests and a mocked adapter comparison](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md). A custom native preset may mount `@local/dsh-toolbox` as its only tool root; do not mount it alongside PTC or another root in the same preset.
