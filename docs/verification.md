# v0.2.0 验收与复测 / Release verification

**2026-12-28 · Windows · DSH Desktop 0.4.0-rc.1 · pi-ai 1.11.0 · Node 24.22.3**

只想知道为什么可选字段会被强填？先看[独立复现](../repro/README.md)。想了解为什么保留两种预设、为什么不加入字段预检和说明同步？见[试验一至八、失败和统计口径](history/README.md)。本页只记录从旧正式版 `v0.1.4` 合入 `v0.2.0` 后的验证，以及**单独**试用模型设置的结果。

**English.** Run the commands below from the tagged **source tree**, not the runtime ZIP. The first group needs only Node ≥24.9. The second uses an installed DSH in isolated temporary profiles; no live model, no web server. The last two scripts intercept HTTP in memory. The 147-tool observation is a separate, scripted in-memory session on the running desktop, not a model benchmark or the expected size of your own catalog. See [the opt-in online comparison](../repro/README.md) to test a trusted Responses service. Nothing in the plugin changes model configuration.

## 1. 不安装插件，先复核证据

从 [v0.2.0 源码](https://github.com/Shinki-DQ/dsh-toolbox/tree/v0.2.0) 根目录运行。已有源码不需要网络、不需要 `npm install`。

```sh
node docs/history/verify.mjs
node repro/verify.mjs
node --test "test/*.test.js" repro/probe.test.mjs
```

也可以用 `npm run verify`。第一条复算历史汇总及缺失范围，第二条校验六行脱敏记录的摘要、三组观察、零重试和 21,907 token，并运行合成对照。第三条在本版为 34 个测试，包括同类竞争、换名、撤换、权限边界相关的选择状态、提示和离线网络替身。测试失败会以非零状态退出。三条都**不会**重发历史请求。离线复算是内部一致性检查，不是证明原服务曾如此返回的签名。

## 2. 用本机 DSH 复跑原生逻辑

本轮核对的组合为上面的确切宿主和适配器版本；旧版本未一一重测。请在临时终端里运行，每个文件一个独立进程。脚本另建临时主目录和配置，结束后清理。不加载你的插件清单或模型连接。Desktop 用随附 Electron 是为了读 `app.asar`；这些命令不启动另一个应用服务，也不修改你正在用的配置。

```powershell
$app = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness'
$env:DSH_INSTALL_DIR = Join-Path $app 'resources\app.asar\dsh\node_modules\@deepseek-ai\dsh'
$env:ELECTRON_RUN_AS_NODE = '1'
$exe = Join-Path $app 'DeepSeek Harness.exe'
foreach ($name in 'compose','tools','work-mode','catalog','wire','compat') {
  & $exe --expose-internals ".\test\host-$name.mjs" | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "host-$name failed: $LASTEXITCODE" }
}
```

如果安装的是非 ASAR 的 DSH，令 `DSH_INSTALL_DIR` 指向其 `@deepseek-ai/dsh` 包目录，用 Node 逐个运行这些文件，如 `node test/host-compose.mjs`。若版本、内置模型表或原生工具形状变化，应先检查实际声明，不要放宽断言来凑结果。

| 入口 | 通过条件与本次观察 |
| --- | --- |
| [装配](../test/host-compose.mjs) | 原版 239 项配置序列化一致；仅加两个非默认预设。干净配置的默认仍为 Standard，双语元数据及图标可解析。第二轮无需重取即可执行原生 `job_list`，`finish` 后移出。另跑下方内存检查。 |
| [旧模式](../test/host-tools.mjs) | 同步快照中不能提前调用，下一步才可用；原生守卫、参数校验、继承的拒绝、助手及轮次隔离成立。 |
| [工作模式](../test/host-work-mode.mjs) | 留用、单轮、容量、点名归还、有效和空释放、换名同名替换；用可控时钟确认成功使用才续期，拒绝、失败和查状态不会续期。真正新增留用工具也会刷新整组期限。 |
| [目录与错误](../test/host-catalog.mjs) | 42 次原生调用，**包括预期拒绝**。临时注册、撤换和跨助手可见性；原生时间线只给 `status` 和 `limit` 成功，多给四个互斥空串则 `TIMELINE_INVALID_ARGUMENT`。插件保留原错误，等价重复仅追加停止提示，不合成重试。 |
| [最终请求体](../test/host-wire.mjs) | 8 份内存模拟 HTTP 请求，原生时间线和合成工具的参数声明均原样。6 种自定义 Responses 配置去掉 `strict` 后请求体相同；另列内置目录和 Chat Completions 对照。为脱敏换用公开目录标识和假地址，**不是**原线上模型或历史字节重放。 |
| [设置作用域](../test/host-compat.mjs) | 同路径两种合成模型 × 初始、单模型开启、恢复，6 份模拟请求，仅目标模型中间那份多了 `strict: false`。另一模型和恢复后的两者保持原样。不是对真实配置反复写入。 |

两项模型模拟都在内存截住最终 `fetch`，返回固定的模拟事件流，没有转发。它们只能说明这一版调用链如何**发送**，不能检验任何线上服务如何**接收**。查看[实测对照及适用条件](../repro/README.md)再决定是否另做在线测试。

## 3. 上机核验：从 ZIP 到正在运行的宿主

安装附件 `dsh-toolbox-0.2.0.zip` 只包含清单、运行代码、预设、图标和语言包、双语说明、变更及许可，共 14 个文件。与开发目录分开解压。SHA-256：

```text
8e9621f0f702cf2855c1033349402c8861df75da983ddd8d235c82032809755a
```

可用 `Get-FileHash .\dsh-toolbox-0.2.0.zip -Algorithm SHA256` 核对。这里指发行附件，**不是** GitHub 自动生成的 Source code 压缩包。

1. 专用临时 Desktop 配置从解压目录加包，版本、清单及文件一致，移除后回到原包列表。第一次移除给包管理器多带了仅安装接受的 `--ignore-scripts`，命令被拒；修正验收命令后从空配置重跑安装和移除通过。这不是插件执行失败。
2. 在实际桌面通过内置管理器更换旧的本地目录链接。安装与启用结果为 `applied`，未重启。核对安装链接下 14 个文件与源码、解压目录逐字节一致。除工具箱来源及列表位置外，其他包清单一致；试验包仍可并存。**插件不设置默认项**：第一次检查器误把“两个入口都不能是默认”套在自定义环境，停在入口检查，未开始工具测试。确认该环境本来就选了旧的 Toolbox 后，改为核对入口存在、无加载错误并保留原默认，不更改用户设置。干净环境仍要求 Standard。
3. 由一次性本地检查器在当前宿主中为正式 `toolbox-task` 创建空的内存会话，执行与上面装配测试相同的 [check-work.mjs](../test/check-work.mjs)，释放后卸载检查器。没有接管原会话，没有让模型选工具，没有 UI 点击或新的模型探测。仅发布[白名单结果、脚本与附件摘要](desktop-check.json)，不公开实际目录、会话、配置或临时管理组件。

| 观察 | 临时宿主 | 实际桌面新内存会话 |
| --- | ---: | ---: |
| 可检索项 / 每页 8 项的页数 | 31 / 4 | 147 / 19 |
| “任务树”、`task tree` → `timeline_tree` | 均第 1 | 均第 1 |
| “查任务进度”、“查询任务进度”、`task progress` → `timeline_pull` | 均第 1 | 均第 1 |
| 多名称按序命中 | 2 组 | 2 组 |
| 选取 / 读取 / 释放 / 最终留用 | 1 / 2 / 1 / 0 | 1 / 2 / 1 / 0 |
| 总工具调用（含浏览和管理，不是模型请求） | 16 | 31 |

只在每轮调用一次 `timeline_read({status:"unfinished",limit:12})`，第一轮首调即成功，第二轮没有重取。实际可检索数随本机安装和作用域变化。旧版试验七日用窗口同三句中文是第三、第三、无结果；这是前后观察，**不是**冻结整个用户目录的 A/B。能反复运行的固定竞争集和改名负例见[竞争测试](../test/competition.test.js)。检索排名不代表所有问法都能找到，也不代表 `timeline_pull` 能代替 `timeline_read` 阅读详细条目。

**单独的配置验证**：历史六次测试未改日用配置。之后才在有授权的桌面连接对单一目标模型使用宿主配置编辑器。安装事务内再请求配置编辑会因热更新事务嵌套被拒，早期检查未写入；改为安装完成后的独立操作，核实设置只增该模型一个能力位。原本运行中的**试验七**会话此后第一次时间线读取只给两键就成功，无参清单也能提交；这是对该配置的验证，不是正式版的模型成绩。插件安装不包含这个设置或编辑器。没有采集大批新的费用、缓存或长任务成功率样本。

## 4. 自己验证与恢复

- 新建会话，在首条消息前选择无试验标识的「任务工作 / Task work」。要求先仅查询工具目录，不执行目标，然后选取 `timeline_read`，下一步仅用上面两项参数读取。若所在配置不提供时间线，改用你已有的无副作用查询工具，相应调整判据。普通聊天会使用模型，可能产生费用。
- 明确还有下一轮，不要提前结束。追问时应能直接再次调用；要求助手 `finish` 后再看 `status`，不应再有 `task`、借用或预备项。确认释放前确有成员，不能把空 `finish` 当作有效收尾。若模型在首轮自己结束、填了空字段或多次重试，按实际记录，别把后来成功写成首成。
- 旧模式保留 `borrow`、`prepare`、`return`、`status`。工作模式的 `toolbox_use` 每次取 1–6 个准确名称，`lifetime` 默认为 `work`，另可 `turn`；`toolbox_manage` 提供 `status`、点名 `return`、全还 `finish`。自定义挂载的参数为 `acquisitionMode: explicit | work`、`maxTaskTools`（1–24，默认 8）、`taskIdleMinutes`（1–240，默认 30），`always` 和 `exclude` 仍适用。旧试验的 `task`、`keep`、`fields` 不是公开动作。
- 想停用跨轮工作，另开会话选「按需工具箱」或 Standard 即可。要退回上一正式版，先结束相关工作、保留旧目录，经管理器移除新版后重新安装 [v0.1.4](https://github.com/Shinki-DQ/dsh-toolbox/releases/tag/v0.1.4)，核对版本及默认项。回退模型选项是[另一项操作](../repro/README.md)，卸载工具箱不会改变模型设置。

**边界**：插件管理器和预设实际装配已经核验，双语、入口和提示做了静态审阅；没有用 GUI 视觉检查代替工具执行，未验所有主题、屏幕及版本。正式模式不自动识别任务切换，不保证模型每次主动收尾，也不保证降低费用。
