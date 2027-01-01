# Changelog

## 0.3.0

- 新建会话只需选 **任务工作（按需工具箱最新版） / Task work**，名称和 `toolbox-task` 不变。退役按轮模式，保留单次临时借用。旧会话的工具选择不会跨进程保留。
- 每件工具分别计时。连续 3 个完整用户轮次没用仍可直接调用，同时满 60 分钟才自动归还。8 件满额时，新增留用优先替换最久没用的闲置项；没有可替换项则报告满额。
- 仅支持 DSH Desktop `0.4.1-alpha.1` 和 `0.4.1-alpha.2`。更早的宿主不支持隐藏旧会话入口，适用的旧版本请固定在 `v0.2.2`。如果原默认是 `toolbox-work`，请重新选「任务工作」。
- **Task work** keeps its name and ID. The old `toolbox-work` ID is hidden and uses the same new behavior. If it was your default, select Task work as the default again. Each tool expires after both three unused user turns and an hour of inactivity. At capacity only idle tools can be replaced. Temporary loans and explicit release remain available.
- Requires DSH `0.4.1-alpha.1` or `0.4.1-alpha.2` for hidden presets. Pin `v0.2.2` on previously supported older hosts.

## 0.2.2

- DSH Desktop `0.4.1-alpha.1` compatibility; retain the previously declared DSH versions.

## 0.2.1

- 新版入口标为 **任务工作（按需工具箱最新版） / Task work**，原「按需工具箱 / Toolbox」仍按轮借用。只改显示和指引，不改变默认模式、预设 ID、工具行为或权限。
- Choose **Task work** for the latest On-demand toolbox mode. The original **Toolbox** entry still borrows tools for one turn. Labels and guidance only; no changes to preset IDs, defaults, behavior or permissions.

## 0.2.0

- Add an opt-in **任务工作 / Task work** preset with bounded per-agent retention, temporary loans, status, named return and finish. Keep the original **按需工具箱 / Toolbox** preset and its four actions. No new default, automatic migration or permissions.
- Search the current catalog by mixed names or intent. Improve task-tree and progress ranking under competition. Offer bounded required-key hints and non-retrying feedback on repeated native argument errors.
- Publish the experiment history, negative results, sanitized Responses comparisons, offline checks and a separate opt-in network probe in the source tree. No model settings, network probes, field preflight or prompt synchronization in the bundle.

## 0.1.4

- Support DSH `0.4.0-rc.1` without dropping previous versions. Native tool lookup, checkout, and return are unchanged, as are the default preset and permissions.

## 0.1.3

- Add DSH `0.4.0-alpha.2` support without dropping previous versions. Re-tested preset composition and native lookup, checkout, and return; no change to default mode or tool permissions.

## 0.1.2

- Support DSH `0.3.0-rc.5` and `0.4.0-alpha.1` alongside the previously supported `0.3.0-rc.3` and `0.3.0-rc.4`.
- Keep workflow available on 0.3 and omit its removed plugins on 0.4. The default preset, native checkout behavior, and tool permissions are unchanged.

## 0.1.1

- First public release. Adds an opt-in On-demand toolbox session preset without changing the Standard preset or existing sessions.
- Finds existing tools by name or task in English and Chinese. Supports per-turn borrowing and short-lived preparation for follow-up turns.
- Resolves the native tool registry through the host installation, rather than loading a separate copy from the user's profile.
- Declares support for DSH `0.3.0-rc.3` and `0.3.0-rc.4`, without admitting untested DSH releases.
- Includes English and Chinese installation guides, an MIT license, and reproducible tests with no private workspace dependencies.
