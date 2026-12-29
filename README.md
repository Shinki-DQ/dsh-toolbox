# 按需工具箱

[English](README.en.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)

**想用新版？选「任务工作（按需工具箱最新版） / Task work」。**

新建会话，在发送第一条消息前打开输入区的模式菜单。视频里的「按需工具箱」是插件名；菜单中同名的「按需工具箱 / Toolbox」是原来的按轮借用模式。

为 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 添加两种可选模式。助手先带着少量工具开始工作，按需查找本会话已有的工具。你照常交代任务，不需要记工具名。安装不替你切换模式，不改权限、默认预设或模型配置。

| 新建会话时选哪个 | 适合什么情况 | 追问时会怎样 |
| --- | --- | --- |
| **任务工作（按需工具箱最新版） / Task work** | 围绕一件事反复修改、检查 | 已选工具默认可以接着用，直到助手释放或闲置到期 |
| **按需工具箱 / Toolbox** | 单次查询，沿用原模式 | 一般要重新借；也可以提前预备 |

**明明是可选参数，却总被填成空字符串？** 不用安装插件，先看[三组真实对照和直接验证方法](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/repro)。仅在特定 Responses 连接观察到差异，不是通用结论，插件也不会自动修复模型设置。另见[试验一到八的过程和反例](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0/docs/history)及[正式版验收与复测步骤](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md)。

## 安装

先核对 DSH 版本（Desktop 的「关于」或 `dsh --version`）。安装范围沿用 **`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.1`、`0.4.0-alpha.2`、`0.4.0-rc.1` 和 `0.4.1-alpha.1`**。本轮在 Windows Desktop `0.4.1-alpha.1` 复验，未逐一重测旧版。0.3 保留 `workflow`，0.4 不加载已移除的两项旧 workflow 插件。插件无需构建，也不需要安装会议桌。

### DSH Desktop 界面

1. 从[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)下载并解压 `dsh-toolbox-*.zip`。
2. 在 DSH 左侧选「插件 → 添加插件」，填入直接包含 `package.json` 的目录的绝对路径，安装并按提示启用。用本地目录安装时请保留该目录。
3. 新建会话，**发送第一条消息前**打开输入区的模式菜单，选「任务工作（按需工具箱最新版） / Task work」。若只看到图标，展开菜单核对选中项以「任务工作」开头，不带「试验」字样。v0.2.0 中它叫「任务工作 / Task work」，用法相同。

### Windows 命令行（可选）

先打开过一次 DSH Desktop，然后完全退出。需要预先安装 Git。下面使用 Desktop 随附的 `dsh.cmd`；若安装位置不同，把 `$dsh` 改成实际路径。

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

这条命令跟踪正式 Git 标签；它不是按 DSH 版本自动为你挑包。更新前先看[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)的兼容范围。需要锁定本版时，把末尾的 `#semver:*` 换成 `#v0.2.2`。跟踪正式标签的安装可在退出 DSH 后运行：

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### 升级或更换安装来源

本地目录安装要换到新的 ZIP，或改用 Git 安装时，先在「插件」卸载旧包，再按相应步骤安装新版；两种来源的包名相同。命令行操作完成后重新打开 DSH。到「插件」确认版本和启用状态；若 DSH 提示需要重启，重启后再核对。用新会话验证，不要把旧会话当成版本检查。

模式菜单没有工具箱时，先检查安装版本和启用状态；如果仍不出现，在 DSH 的会话模式设置中查看预设的加载诊断。

## 怎么用

在「任务工作」里试两句：「帮我找出哪些 Markdown 文件提到了‘待验收’，给我文件名和行号，不改文件。先别收尾，我还要换个词查。」「再查‘已验收’，然后结束这项工作并释放工具。」如果没有结果，让助手说明是没有匹配、工具缺失还是调用被拒绝。

- **任务工作**默认留用最多 8 个工具。新增留用工具或成功使用其中一个会让整组的 30 分钟闲置计时重新开始。可以另借本轮临时工具。不会自动判断你换了话题；换事前可直接说「结束这项工作，释放工具」，用 `toolbox_manage` 的 `status` 检查，`finish` 才是全还。取消一轮不等于结束整项工作。
- **按需工具箱**借用最多 8 个，本轮完成或取消后失效。**预备**最多 3 个，至多 30 分钟。两种模式都只在同一运行中的助手实例有效，不随重载、分支或其他助手迁移。
- **提前归还**：旧模式用 `toolbox_use` 的 `return`，省略 `names` 才是全还；任务工作用 `toolbox_manage` 的 `return` 必须点名，全还用 `finish`。
- 没搜到工具时可换关键词、按准确名称查找或浏览。取用后从下一步起才能调用。必填键提示只看简单声明的顶层；空列表不保证可以无参调用。遇到参数错误时，原生拒绝保留，插件不代填、删参或重试。
- 查找和借用不会执行工具、安装其他插件或授权操作。真正调用仍经过 DSH 与插件原有的权限、审批和沙箱。与已安装的[会议桌](https://github.com/Shinki-DQ/dsh-meeting-table)配合使用时，也不改变房间的任务授权。
- 首步工具定义更少，但查找和借用可能增加模型步骤。不保证每项任务都更快或更省费用。

## 开发

从[本版源码](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.1)根目录运行（安装 ZIP 不含实验和测试）。Node.js ≥24.9，无需安装依赖、账号或联网：

```sh
node docs/history/verify.mjs
node repro/verify.mjs
node --test "test/*.test.js" repro/probe.test.mjs
```

另有[使用已安装 DSH 的隔离测试和模型模拟](https://github.com/Shinki-DQ/dsh-toolbox/blob/v0.2.0/docs/verification.md)。自定义预设可挂载 `@local/dsh-toolbox`，但同一预设只能有一个工具根，不能同时挂载 PTC 或其他工具根。
