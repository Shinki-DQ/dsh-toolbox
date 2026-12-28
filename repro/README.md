# Responses 可选参数：离线证据与独立复现

**从症状判断：** 如果原生定义中一个字段不在 `required` 里，但每次调用都带上它，尤其是多出一串 `""`，先查最终发出的函数定义和返回实参。参数确实被要求、动作有条件约束、工具根本没声明，都是别的问题。此处不需要安装工具箱。

**English quick check.** From this directory, run the three offline commands below (Node ≥24.9). Six archived requests on one custom Responses route showed extra arguments with `strict` omitted, but the intended arguments with `strict: false`. This is an observation, not a guarantee. [Host-level offline checks](../docs/verification.md) use a fake transport. Optional: set `DSH_REPRO_RESPONSES_URL` (full trusted HTTPS URL ending in `/responses`), `DSH_REPRO_MODEL` and `DSH_REPRO_API_KEY` in a private environment, then run `node probe.mjs --online`. Up to two billable requests, synthetic data, no tools executed. Compare `arguments.exact` and `echo`; a missing echo is inconclusive. Exit 0 means two parseable completed calls, **not** proof of a fix. Never share secrets or raw logs.

在本目录运行（仅需 Node.js 24，无需 DSH、账号、第三方依赖）：

```sh
node verify.mjs
node --test probe.test.mjs
node probe.mjs
```

前两条离线核对历史脱敏记录、合成机制和 CLI 边界；最后一条只显示说明，不读取连接变量。测试使用内存替身，不访问网络或本地工具。

## 历史实测：一条连接、每组各一次

2026-12-28，DSH Desktop 0.4.0-rc.1、pi-ai 1.11.0、按需工具箱 trial.7。六个真实 **Responses** 请求均 HTTP 200；每对比对了解析后的出站请求体，唯一差别在函数定义：原配置省略 `strict`，在仅对被测模型设置 `compat.supportsStrictMode: true` 后，客户端明确发送 `strict: false`（不是 `strict: true`）。六次出站都没有必填参数。

| 场景 | 省略 `strict` | 显式 `strict: false` |
| --- | --- | --- |
| 无过滤项 | 服务回显严格、2 项必填；模型参数 `group`、`tag` 都是空字符串 | 回显非严格、`required: []`；参数是 `{}` |
| 只筛选 blue | 回显严格、2 项必填；`group` 正确，多一个空 `tag` | 回显非严格、`required: []`；只有 `group` |
| 原生时间线 | 回显严格、6 项必填；多 4 个空字段，**未执行** | 回显非严格、未回显 `required` 数组；只有 `status: "unfinished"` 和 `limit: 12`，在隔离环境执行成功 |

前两组只是合成查询，没有执行。原生基线的 `not-run` 不是执行失败；两侧工具取用最终都释放了。`echo.requiredCount: null` 表示看不到数组，**不是** `[]`；独立 CLI 若连整个工具都没回显则用 `echo: null`。历史的 `unexpectedKeys: 0` 只表示没出现 schema 之外的字段，不表示没多填可选字段。六条记录均报告返回流与 SDK 参数语义一致；看不到服务端内部，无法归因到网关还是后端。一次小样本不是成功率，也不能外推到其他连接、模型、工具或会话。非严格模式仍需要宿主的参数校验和审批。试验发生在 trial.7；v0.2.0 的新预设不在这批数据中。

### 出处与可验证边界

[脱敏归档](live-sanitized.json) 是该批历史记录的逐字节副本；[离线验证器](verify.mjs) 固定其 SHA-256，并检查 3 对观察值、原生执行状态、原始程序的记录摘要，以及 6 次请求、0 次重试、接口报告合计 21,907 token（非费用）。历史运行器名为 `paired.mjs`，原始字节的 SHA-256 为 `c2e4fa03396e90280faabac206980314d33b7d52a24b06fa0be3d46f556e687d`，整理归档时已与原文件核对。该文件依赖原环境的 DSH 宿主和试验插件，不在公开包中；若持有可信的原文件，可直接以 SHA-256 比对。本包不含原始请求/响应或连接信息，不能独立证明历史请求确实发生，摘要也不是签名。原程序核对出站的 `strict` 与请求体单一差异，从服务 SSE 观察定义回显和工具参数，比较 SDK 工具参数，仅在原生参数完全匹配时提交隔离执行。公开验证器另外构造了固定假返回来检查分析和分支；这不是实测。

## 如何判断是否适合自己的 DSH

1. 先用[宿主模拟](../docs/verification.md)核对本机适配器。看的是最后交给 HTTP 层的 `tools[].strict`，不是提示词、工具参数 `required` 的原始副本或客户端里看到的参数面板。再选择是否用下方合成题测自己的服务。若已显式发送 `false`，或两边都能省略，不要为套用结论而改设置。
2. **只适用于已经核实的自定义 `openai-responses` 路径**。在这里测试的 DSH/适配器版本中，能力开关 `supportsStrictMode: true` 表示“允许发送这个标记”，不是“要求严格生成”。只有确认端点接受标记，且显式 `false` 有帮助时，才考虑对实际命中的连接、模型单独试用。不要把设置加到所有连接、同名的其他模型或工具箱预设。不要套用到 Chat Completions、Codex 或其他 SDK。若只支持严格输出或拒绝该标记，停下，不要吞掉校验错误。
3. 在宿主支持的模型配置编辑入口，找到 `providers.<目标连接>.models` 中原有的**那个模型条目**，先记下原值。在它原有的 `compat` 下仅合并这一项，而不是覆盖整个条目、替换模型列表或照抄示例新建连接。若界面不提供该选项，先用隔离测试或请管理员处理，不直接改运行中 Desktop 的配置文件。

```yaml
# 相对于目标模型条目的局部增量；不是完整配置
compat:
  supportsStrictMode: true
```

4. 在同连接新会话里，用一项无副作用查询只指定必要筛选，查看**第一次**实参及原生结果。若有条件，另测同连接一个未改模型。仅此模型的配置不等于仅此会话：使用它的其他会话和普通函数也可能受影响。遇到新错误、不再需要或升级后，恢复该键原值（原来没有就移除新增键），保留相邻项，按宿主提示重新加载后复测。非严格输出可能产生不合法参数，不能移除校验、审批或沙箱。

背景资料：[OpenAI 函数调用的 strict mode 说明](https://developers.openai.com/api/docs/guides/function-calling#strict-mode)、pi-ai 同类讨论 [#7250](https://github.com/earendil-works/pi/issues/7250) 和 [#12286](https://github.com/earendil-works/pi/issues/12286)。它们解释了为什么值得对照，不能证明第三方服务的实现。另见[历史排查与失败路径](../docs/history/README.md)。

## 可选在线：只在你信任的服务上测一对

为当前进程设置以下专用环境变量，再显式运行 `node probe.mjs --online`：

- `DSH_REPRO_RESPONSES_URL`：完整 HTTPS Responses 端点，路径以 `/responses` 结尾；不接受用户名、密码、查询或片段。
- `DSH_REPRO_MODEL`：此服务上的模型标识。
- `DSH_REPRO_API_KEY`：专用于该端点的 Bearer 凭据。通过你信任的密钥管理方式注入，不放命令行或共享日志，测试完可清除。**不要将其他服务的密钥发给第三方**。

最多 2 次 POST，每种写法各一次；不重试、不跟随重定向，每个请求最多 20 秒、768 输出 token，响应体上限 256 KiB。认证等 HTTP 错误会停止；若第一个请求返回 400 或 422，仍试另一个变体以便对照。服务可能收费，也可能不兼容，或不遵守 `store: false`。只发送模型标识、固定合成指令与 `sample_list` 定义（以及必要的认证）；不发送聊天、用户数据、真实工具或其结果，不执行工具调用。输出仅有离散状态、固定字段名、统计与匹配布尔值，不包含 URL、模型标识、密钥、原始响应或错误原文。

先看 `outcome` 与 `responseState`，再比较 `arguments.exact`、多填字段和 `echo`。没有回显就只能比较参数输出，不能断言服务端如何改写 schema；没有可解析的工具调用也不是 `{}`。退出码 0 仅表示两次都拿到已完成且可解析的该合成工具调用，不表示存在差异、改善或服务支持假设；1 表示未得到这类完整对照，2 表示参数或配置无效。该独立测试走非流式 JSON，不走 DSH、SDK、权限系统、历史原生时间线或原来的请求链路，因此不能重验历史 DSH 适配效果。
