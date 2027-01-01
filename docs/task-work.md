# Task work v0.3.0 · 使用与复验

**一个入口。** 新会话选「任务工作（按需工具箱最新版） / Task work」。`toolbox-task` 保留原名和编号；老会话的 `toolbox-work` 不出现在选择器里，但仍能按原编号恢复。两个编号共用一套任务工作配置，旧的按轮模式不再提供。重启后会话还在，已借的工具需要重新取。原来把按轮模式设为默认的用户请在设置中改选「任务工作」。

**One picker entry.** `toolbox-task` keeps its name and ID. The hidden `toolbox-work` ID lets saved sessions resume with the same new policy, not the old per-turn preset. The plugin does not edit logs, choose a new default or persist checkouts. Select Task work as the new default if the retired mode was your default. The hidden entry is for compatibility, not an access restriction.

## 先手动试一次 / Quick check

1. 请助手在一个测试目录找出 Markdown 文件，先不收尾。再围绕同一件事聊三轮，不用刚才的查找工具。
2. 在一小时内问「只查看工具箱状态，不重新借，哪些工具闲置了？」。原工具在 `task.idle` 中，仍可直接用。检查状态不续期；一次完整的状态问答仍算一轮。
3. 请助手再用它查找另一种文件，然后归还全部工具。对照两次取用之间有没有重新借用。若已提前收尾、借的是临时工具或发生满额替换，不能当作超时。

Ask for a file search in a test directory and keep the tools. After three short follow-ups without searching, ask for status only. The search tool should be idle but callable before the hour is up. Ask for one more search and then finish. Check for repeat acquisitions, early release, temporary loans or capacity replacement before attributing a change to time expiry.

| 情况 / Case | 预期 / Expected |
|---|---|
| 20 轮未用，10 分钟 / 20 unused turns, 10 minutes | 闲置但可用 / idle, callable |
| 2 轮未用，3 小时 / 2 unused turns, 3 hours | 保留 / retained |
| 至少 3 轮且至少 60 分钟 / ≥3 unused turns **and** ≥60 minutes | 下次检查时归还该件 / removed on the next check |
| 8 件满额 / 8 retained | 只替换最久未用且不在本批申请中的闲置件，否则报告满额 / replace the least recently used eligible idle tool outside the requested batch, or report capacity |

`toolbox_use` 留用成功后从下一步调用；`lifetime: turn` 是临时借用，不会降级已留用工具。`toolbox_manage` 的 `status` 给出当前任务的 `policy` 和逐件 `usage`，`return` 指定工具，`finish` 全部归还。既有自定义 `acquisitionMode: explicit` 不是新模式，也不出现在菜单中。

The acquisition turn does not count as unused. A successful top-level call renews only that tool. Repeated selection, a failed or denied call, or checking status does not renew it. A completed user turn counts once regardless of the number of model steps. A cancelled turn does not count. New registrations do not inherit old checkouts. Permissions still belong to the host.

## 开发复验 / Developer checks

在源码根目录运行[基础检查](../README.md#开发)。以下是 Windows Desktop 的隔离检查，使用安装自带的 Electron 读取 ASAR；从源码根目录在临时 PowerShell 里运行，不要在已开启的 DSH 进程里执行。测试不用正式配置，不向模型发请求。支持 DSH `0.4.1-alpha.1` 和 `0.4.1-alpha.2`。更旧宿主缺少隐藏预设功能，请固定对应的旧版本。

Run the [base checks](../README.en.md#development) from the source tree. For each supported Windows Desktop installation, run the following in a disposable PowerShell from that same directory. Adjust the installation directory if needed. Each script runs in a separate process with a temporary profile; model responses and time jumps are simulated.

```powershell
$desk = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness'
$env:ELECTRON_RUN_AS_NODE = '1'
$env:DSH_INSTALL_DIR = Join-Path $desk 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh'
foreach ($name in 'compose','tools','work-mode','catalog','wire','compat') {
  & (Join-Path $desk 'DeepSeek Harness.exe') --expose-internals "test/host-$name.mjs" | Out-Host
  if ($LASTEXITCODE) { throw "host-$name failed" }
}
```

- [组合与菜单 / Composition](../test/host-compose.mjs)：核对原生配置、默认项、实际选择和旧编号，执行原生工具；[离线对话 / Offline dialogue](../test/check-dialogue.mjs) 让真实对话循环跑 34 轮、48 个脚本响应，包括满额替换与收尾。
- [逐件策略 / Work policy](../test/host-work-mode.mjs) 与 [状态机 / State](../test/work.test.js)：检查阈值、延迟返回、身份隔离和替换顺序；[兼容接口 / Explicit API](../test/host-tools.mjs) 和 [动态注册 / Dynamic catalog](../test/host-catalog.mjs) 检查旧自定义组合及重注册。
- [请求声明 / Wire](../test/host-wire.mjs) 与 [单模型对照 / Compatibility](../test/host-compat.mjs)：只比对模拟请求，不修改真实模型。工具列表保持相同不证明线上缓存命中、价格或自然选用率。No live cache, cost or model reliability claims.
