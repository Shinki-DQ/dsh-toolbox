# On-demand toolbox

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

An opt-in session mode for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness). The assistant starts with a few basic tools, then finds and borrows tools already available to the session. Ask for the work as usual; you do not have to know the tool names. The default mode, existing sessions, and tool permissions stay unchanged.

## Install

Check About in DSH Desktop or run `dsh --version`. This release supports **DSH `0.3.0-rc.3`, `0.3.0-rc.4`, `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2`, and `0.4.0-rc.1`**. Preset composition and native tool checkout were re-tested on Windows Desktop `0.4.0-rc.1`. `workflow` remains available for checkout on 0.3; the preset leaves out the two removed workflow plugins on 0.4. Untested later versions are not included. No build step or Meeting Table installation is required.

### DSH Desktop

1. Download and extract `dsh-toolbox-*.zip` from the [release page](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest).
2. Choose **Plugins → Add plugin** and enter the absolute path of the folder that directly contains `package.json`. Install and enable it. Keep that folder if you install from a local directory.
3. Start a new session. Before sending the first message, click the current mode in the composer and select **按需工具箱 / Toolbox** directly. The mode label changes to the toolbox name.

### Windows command line (optional)

Open DSH Desktop once, then quit it fully. Install Git first. If you installed DSH somewhere other than the default location, adjust `$dsh` accordingly.

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

This follows stable Git tags; it does not choose a tag based on your DSH version. Check the [release notes](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest) before updating. To pin this release, use `#v0.1.4` instead of `#semver:*`. For a tag-tracking installation, quit DSH and run:

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### Upgrade or change installation sources

To update a local-directory installation or switch it to Git, uninstall the old bundle in **Plugins**, then install from the new source. Both packages use the same name. Reopen DSH after a command-line installation. Check the version and enabled status in **Plugins**, and restart if DSH asks. Test in a new session rather than using an existing one to check the version.

If the toolbox is missing from the mode menu, check the installed version and enabled status first. If it still does not appear, check the preset diagnostics in DSH's session mode settings.

## Use it

Try: “Find the Markdown files that mention ‘pending review’ and give me the file names and line numbers. Don't edit anything.” If you get no results, ask the assistant to distinguish a search with no matches from a missing tool or a denied call. If it can't find a tool, it can try other keywords, browse the catalog, or borrow a known name directly.

- Borrow up to 8 tools for the current turn. They are released after completion or cancellation. For an explicit follow-up, prepare up to 3 tools for up to 30 minutes in the same running session instance. You can ask the assistant to return them early. Preparation does not carry over to a reload or branch.
- Searching and selecting tools do not run them, install plugins, or grant permissions. Actual calls use the original DSH execution pipeline, sandbox, and approvals. The optional [Meeting Table](https://github.com/Shinki-DQ/dsh-meeting-table) integration leaves room authorization unchanged.
- Starting with fewer tool definitions can help, but looking up and borrowing tools can add model steps. Lower latency or cost is not guaranteed.

## Development

Run `node --test "test/*.test.js"` with Node.js 24. The host tests use temporary directories and don't start a web server or model. Set `DSH_INSTALL_DIR` to the `@deepseek-ai/dsh` package directory in a supported installation, then run:

```sh
node test/host-compose.mjs
node test/host-tools.mjs
```

For a Desktop package inside `app.asar`, set `ELECTRON_RUN_AS_NODE=1` and run those two scripts with the installed Electron executable instead of plain Node. A custom native preset may mount `@local/dsh-toolbox` as its only tool root; do not mount it alongside PTC or another root in the same preset.
