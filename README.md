# 按需工具箱

[English](README.en.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)

为 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 添加一个可选的会话模式。助手先带着少量基本工具开始工作，需要时再从本会话已有的工具中查找、借用。你照常交代任务，不需要记工具名。默认模式、现有会话和工具权限不变。

## 安装

先核对 DSH 版本（Desktop 的「关于」或 `dsh --version`）。本版兼容 **`0.3.0-rc.3`、`0.3.0-rc.4`、`0.3.0-rc.5`、`0.4.0-alpha.1`、`0.4.0-alpha.2` 和 `0.4.0-rc.1`**。此次在 Windows Desktop `0.4.0-rc.1` 重新验证了预设装配与原生工具借还。0.3 仍可借用 `workflow`，0.4 不加载宿主已移除的两项旧 workflow 插件。未验证的后续版本不在兼容范围内。插件无需构建，也不需要安装会议桌。

### DSH Desktop 界面

1. 从[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)下载并解压 `dsh-toolbox-*.zip`。
2. 在 DSH 左侧选「插件 → 添加插件」，填入直接包含 `package.json` 的目录的绝对路径，安装并按提示启用。用本地目录安装时请保留该目录。
3. 新建会话，在发送第一条消息前，点击输入区当前显示的模式，直接选「按需工具箱 / Toolbox」。选中后，模式标签会显示工具箱的名字。

### Windows 命令行（可选）

先打开过一次 DSH Desktop，然后完全退出。需要预先安装 Git。下面使用 Desktop 随附的 `dsh.cmd`；若安装位置不同，把 `$dsh` 改成实际路径。

```powershell
$dsh = Join-Path $env:LOCALAPPDATA 'Programs/DeepSeek Harness/resources/runtime/cli/bin/dsh.cmd'
& $dsh --version
& $dsh plugin --profile desktop add 'git+https://github.com/Shinki-DQ/dsh-toolbox.git#semver:*'
```

这条命令跟踪正式 Git 标签；它不是按 DSH 版本自动为你挑包。更新前先看[发布页](https://github.com/Shinki-DQ/dsh-toolbox/releases/latest)的兼容范围。需要锁定本版时，把末尾的 `#semver:*` 换成 `#v0.1.4`。跟踪正式标签的安装可在退出 DSH 后运行：

```powershell
& $dsh plugin --profile desktop update '@local/dsh-toolbox'
```

### 升级或更换安装来源

本地目录安装要换到新的 ZIP，或改用 Git 安装时，先在「插件」卸载旧包，再按相应步骤安装新版；两种来源的包名相同。命令行操作完成后重新打开 DSH。到「插件」确认版本和启用状态；若 DSH 提示需要重启，重启后再核对。用新会话验证，不要把旧会话当成版本检查。

模式菜单没有工具箱时，先检查安装版本和启用状态；如果仍不出现，在 DSH 的会话模式设置中查看预设的加载诊断。

## 怎么用

直接试一句：「帮我找出哪些 Markdown 文件提到了‘待验收’，给我文件名和行号，不改文件。」助手会自行查找和调用工具。若未找到，可让它说明是实际搜索后没有结果，还是工具缺失、调用被拒绝。查找工具没命中时，可以换关键词、浏览目录，或按准确名称借用。

- **借用**最多 8 个，本轮完成或取消后失效。**预备**适合明确的后续任务，最多 3 个，在同一运行中的会话实例里保留至多 30 分钟。可以让助手提前归还；预备不会随会话重载或分支迁移。
- 查找和借用不会执行工具、安装其他插件或授权操作。真正调用仍经过 DSH 与插件原有的权限、审批和沙箱。与已安装的[会议桌](https://github.com/Shinki-DQ/dsh-meeting-table)配合使用时，也不改变房间的任务授权。
- 首步工具定义更少，但查找和借用可能增加模型步骤。不保证每项任务都更快或更省费用。

## 开发

用 Node.js 24 运行 `node --test "test/*.test.js"`。宿主测试使用临时目录，不启动网页服务或模型。令 `DSH_INSTALL_DIR` 指向受支持的 DSH 安装中 `@deepseek-ai/dsh` 的包目录，然后运行：

```sh
node test/host-compose.mjs
node test/host-tools.mjs
```

若包位于 Desktop 的 `app.asar`，请设 `ELECTRON_RUN_AS_NODE=1`，改用该安装的 Electron 可执行文件运行两条测试，普通 Node 无法读取 ASAR。自定义原生预设可以挂载 `@local/dsh-toolbox`，但同一个预设只能有一个工具根，不能同时挂载 PTC 或其他工具根。
