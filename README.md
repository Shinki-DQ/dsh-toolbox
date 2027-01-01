# 按需工具箱

[English](README.en.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)

**新建会话，发送第一条消息前，选「任务工作（按需工具箱最新版） / Task work」。**

「按需工具箱」是插件名。旧视频里同名的按轮模式已退出菜单，查一次和连续做一件事都选「任务工作」。原有任务工作名称及编号 `toolbox-task` 不变。

这是 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 的可选模式。助手带着少量工具开始工作，再按需查找本会话已有的工具。你照常交代任务，不用记工具名。插件不改权限、模型配置或你的默认模式设置。

例如：刚查完日志，聊了五轮但只过了十分钟，查日志的工具还在。隔了两小时回来，只过去一轮，工具也还在。每件工具要**连续 3 个完整用户轮次没用，而且满 60 分钟没用**，才会自动归还。常用工具不会替别的工具续期。

**明明是可选参数，却总被填成空字符串？** 不用安装插件，先看[三组真实对照和直接验证方法](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/repro)。仅在特定 Responses 连接观察到差异，不是通用结论，插件也不会自动修复模型设置。另见[试验一到八的过程和反例](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/docs/history)及[正式版验收与复测步骤](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md)。

## 安装

先在 Desktop「关于」或 `dsh --version` 核对版本。**v0.3.0 仅支持 `0.4.1-alpha.1` 和 `0.4.1-alpha.2`**，无需构建或安装会议桌。旧宿主不支持隐藏旧预设；`0.3.0-rc.3` 至 `rc.5` 以及 `0.4.0-alpha.1`、`alpha.2`、`rc.1` 用户请用 [v0.2.2](https://github.com/Shinki-DQ/dsh-toolbox/releases/tag/v0.2.2)，命令行固定 `#v0.2.2`，不要跟踪最新标签。

### DSH Desktop 界面

1. 从[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)下载并解压 `dsh-toolbox-*.zip`。
2. 在 DSH 左侧选「插件 → 添加插件」，填入直接包含 `package.json` 的目录的绝对路径，安装并按提示启用。用本地目录安装时请保留该目录。
3. 新建会话，**发送第一条消息前**打开输入区的模式菜单，选「任务工作（按需工具箱最新版） / Task work」。

### Windows 命令行（可选）

先打开过一次 DSH Desktop，然后完全退出。需要预先安装 Git。下面使用 Desktop 随附的 `dsh.cmd`；若安装位置不同，把 `$dsh` 改成实际路径。

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

这条命令跟踪正式 Git 标签，不会按 DSH 版本自动挑包。更新前先看[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)的兼容范围。需要锁定本版时，把末尾的 `#semver:*` 换成 `#v0.3.0`。跟踪正式标签的安装可在退出 DSH 后运行：

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### 升级或更换安装来源

以前的「按需工具箱」会话按原编号 `toolbox-work` 恢复，使用新的任务工作规则，不改历史。**原来把按轮模式设为默认的用户，请改选「任务工作」**，否则 DSH 会回落到其他可见模式。已经默认选「任务工作」的不用改。先完成手头的操作；更换期间不要打开旧会话，待新包启用并重启后再续聊。

本地目录安装要换到新的 ZIP，或改用 Git 安装时，先在「插件」卸载旧包，再按相应步骤安装新版；两种来源的包名相同。命令行操作完成后重新打开 DSH。到「插件」确认版本和启用状态；若 DSH 提示需要重启，重启后再核对。用新会话验证，不要把旧会话当成版本检查。

模式菜单没有工具箱时，先检查安装版本和启用状态；如果仍不出现，在 DSH 的会话模式设置中查看预设的加载诊断。

## 怎么用

在「任务工作」里试两句：「帮我找出哪些 Markdown 文件提到了‘待验收’，给我文件名和行号，不改文件。先别收尾，我还要换个词查。」「再查‘已验收’，然后结束这项工作并释放工具。」如果没有结果，让助手说明是没有匹配、工具缺失还是调用被拒绝。

- **留用和闲置**：默认留用 8 件。每件从最后一次成功调用起计时，从没用过就从首次借入算。连续 3 个完整用户轮次不用就标为闲置，仍可直接调用。两项到期条件都满足后，在后续检查时自动归还，不需要后台计时器。
- **满额**：借新工具时，只替换最久没用的闲置项。没有合适的闲置项就报告满额，不挤掉活跃工具。只用一次可以借本轮临时工具（`lifetime: turn`）。
- **主动归还**：切换任务前可以说「结束这项工作，释放工具」。`toolbox_manage` 的 `status` 只检查，`return` 要指定名称，`finish` 全部归还。取消一轮不等于结束任务。已选工具不会随重启、重载、分支或其他助手迁移，续聊时可重新取用。
- 没搜到工具时可换关键词、按准确名称查找或浏览。取用后从下一步起才能调用。必填键提示只看简单声明的顶层；空列表不保证可以无参调用。遇到参数错误时，原生拒绝保留，插件不代填、删参或重试。
- 查找和借用不会执行工具、安装其他插件或授权操作。真正调用仍经过 DSH 与插件原有的权限、审批和沙箱。与已安装的[会议桌](https://github.com/Shinki-DQ/dsh-meeting-table)配合使用时，也不改变房间的任务授权。
- 首步工具定义更少，但查找和借用可能增加模型步骤。不保证每项任务都更快或更省费用。

## 开发

从[本版源码](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.3.0)根目录运行（安装 ZIP 不含实验和测试）。Node.js ≥24.9，无需安装依赖、账号或联网：

```sh
node docs/history/verify.mjs
node repro/verify.mjs
node --test "test/*.test.js" repro/probe.test.mjs
```

见[本版隔离验收和复测步骤](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.3.0/docs/task-work.md)。自定义原生预设使用 `@local/dsh-toolbox` 时，显式指定 `acquisitionMode: work` 才启用任务工作；省略时仍兼容旧的显式借还接口。同一预设只能有一个工具根，不能同时挂载 PTC 或其他工具根。
