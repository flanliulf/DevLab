# Agent 指令通信深挖（Agent Command Delivery）

2026-12-17 · 基线 [回栈方案](../远程主机互联与Agent指令通信方案.md) `db5b91c` 第 4.3、5、6、7 节 · [配套专题 · 远程主机互联](远程主机互联深挖.md) · [技术选型与架构](../技术选型与架构.md)

**人在 Mac 上点了一次“继续”，办公室 PC 可能已经开始改代码，Mac 却在收到回执前断了网。** 回来后最有用的操作是查清那一次有没有送达。建议由执行机 A 持有官方 CLI 和请求记录。操作端 B 通过已有连接发起操作、查回执和订阅事件。B 换网、关闭窗口、重新登录，都不应触发第二次发送。

**优先验证 R04 的“恢复时零执行”。** Codex 在某些队列状态下，仅恢复线程就会执行旧消息。第 3.1.1 节对照两组上游测试。若实际版本不能在恢复前排除自动执行，建议保留只读查询，暂不开放该组合的一键恢复。

## 调研范围与证据（Research Scope）

从[六产品功能矩阵](../../../产品功能对比矩阵.md)和[十产品集成决策](产品能力对比与集成决策.md)提取原机续聊、追加、切号、待批和中断场景。沿[本仓故障样本](近期体验与故障样本.md)重查上游问题，再检查固定版本的实现、发布记录和测试断言。本文的 A 是实际运行 Agent 的电脑，B 是另一个操作端。

- **本仓原型。** [走查第五节](../原型走查.md)中“回执丢失”最终查到接收一次。[原型代码](../prototype/workbench.js)第 1387–1422 行将待核正文放进 `x.pending`。点击核对后，普通分支把它追加到模拟时间线，并显示“已由原机接收 1 次”。这验证了界面流程。真实的“原机根本没收到”“已经执行但未落账”“仍无法判断”要分别构造。
- **直接核对的源码。** 本机查看 Orca、T3 Code、Paseo、Multica、Herdr Core、Pitwall Collector、Magpie。通过网络读取 OpenAI Codex、Pane、Happy 的固定提交。新旧版本分别引用，不能把开发分支当作本机已安装的 CLI。
- **证据边界。** Mira 和 Rex 采用产品文档。Pitwall 的源码结论只覆盖公开采集器。下文两组离线实验调用了上游函数，其他上游测试仅核查代码和断言。未读取个人会话或执行真实指令。

## 一、先确定哪些能力可以借用（Reuse Decisions）

| 关键动作 | 优先参考 | 回栈保留的边界 |
|---|---|---|
| 发起一轮、追加、停止、回答原生请求 | [Codex App Server](https://learn.chatgpt.com/docs/app-server) 和 [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript) 的官方入口 | 协议适配器在 A 上运行。B 只调用工作台授权的动作，不直接透传任意 JSON-RPC 或 Shell 命令 |
| 判断同一次点击是否已有结果 | [Orca 的操作指纹](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-wire/operations/structured-agent-session-mutation-admission.ts#L101-L116)和[回执查询](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-wire/operations/structured-agent-session-command-admission.ts#L53-L89) | 先校验当前设备的访问权。A 重算操作内容，旧请求可查询，新请求另验目标 |
| 受理记录、事件和后续工作一起落库 | [T3 Code 的命令写入](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/EventSink.ts#L1106-L1205) | 复用本机 SQLite 事务。进程外 CLI 的执行不属于数据库事务，不承诺外部操作恰好执行一次 |
| 运行中追加，结束后补交报告 | [Multica 的追加循环](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/internal/daemon/task_supplement.go#L165-L215)和[报告重放](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/internal/daemon/terminal_report_queue.go#L751-L780) | 追加必须仍指向用户看到的那一轮。报告可以补交，原提示不自动补发 |
| 掉线后补历史、回到当前进度 | [Paseo 的分会话游标](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/server/src/server/agent/timeline/internal/sqlite-backend.ts#L609-L636)和 [T3 Code 的回放判断](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/ThreadStream.ts#L130-L149) | 历史、当前运行状态和未决审批分别核对。不能用屏幕文本代替真实回执 |

这些项目解决的问题不同。Paseo 的消息队列希望降低丢消息的概率。回栈的 [R05](../产品需求.md) 更重视避免重复执行。因此，适合复用它查历史的步骤，但需要更严格地处理查不到结果的情况。

## 二、一次“发送”如何落到正确的进程（Dispatch Path）

### 2.1 先分清四种编号（Identifiers）

| 编号 | 回答的问题 | 不能拿来做什么 |
|---|---|---|
| RPC `id` | 当前连接的哪次调用收到了响应 | 跨重连判断是不是同一个业务动作 |
| `requestId` | 用户确认的是哪一次操作 | 证明 CLI 已经开始执行。两个内容完全相同的独立点击仍有不同的编号 |
| 原生消息编号 | 官方入口接收或回显了哪条输入 | 直接断言工具成功、测试通过，或依赖它自动去重 |
| `nativeTurnId` 或厂商提供的等价证据 | 哪一轮处理了这些输入，当前还能否追加或停止 | 假定永远一条输入对应一轮。未提供稳定轮次编号时不能用时间戳编造 |

例如，A 收到 `r1`“修改登录逻辑”，又收到用户明确追加的 `r2`“先别改测试”。两条输入可能进入同一轮。记录里应能分别回答 `r1` 和 `r2` 是否已被接收。即使这一轮结束，也不能凭轮次结束补认两条都已送达。

### 2.2 从打开历史到送达（Admission and Dispatch）

1. **只读打开。** B 打开归档不启动 CLI。需要继续时，A 区分连接现有实例、恢复已退出会话和新建。恢复不能顺带附加“继续”。外部终端仍占用时保持只读。
2. **核验目标。** `session.prepare` 核对执行环境、原生会话、工作树、真实目录、分支、CLI 实际路径、账号与组织、权限和独占写者。按[架构第七节](../技术选型与架构.md)补查原方案第 6.1 节示例中未列出的二进制路径、组织与权限配置。只把已核实的同分支正常前进视为基线更新。切分支、历史改写或目录换向需重新核验。
3. **记录用户意图。** 用户确认后，B 在本地持久记录未决 `requestId` 和目标引用，随后才提交。这样即使 B 立刻崩溃，重启后仍知道要查哪条回执。未确认草稿保留在本地。
4. **先鉴权，再查旧回执。** A 按当前设备、授权范围和原调用方检查查询权，重算方法、会话、目标、预期轮次、正文及附件引用和内容摘要。相同编号却改了目标或动作，按 `REQUEST_ID_CONFLICT` 拒绝。相同意图已有记录时返回原状态。记录不可读时返回待核。不能因当前轮次已经前进就丢掉上次回执。参见 [Orca 的冲突与未知分支](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-wire/operations/structured-agent-session-command-admission.ts#L128-L182)。
5. **只对新动作占用轮次。** A 在同一会话写锁内复验设备授权版本、`bootId`、`leaseEpoch`、`bindingHash`、`expectedTurn` 和额度。把新请求与轮次占用一起提交，随后才答复 `accepted`。并发重复请求由原机数据库的唯一约束裁决。参见 [T3 Code 的跨线程同号竞争测试](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/Orchestrator.receipt-race.test.ts#L47-L104)。
6. **在写 CLI 前固定证据。** 记录本轮 `beforeRef`、实际目标和待关联的消息编号，持久化 `dispatching`，再尝试一次原生调用。原方案第 6.5 节把记录 `beforeRef` 放在启动确认后，快速工具可能已改文件。若拿不到可靠基线，按 R15 标记无法归因。
7. **按原生证据更新。** 写入管道只证明字节已交给传输层。拿到能关联的原生确认才记录送达。轮次运行、工具结果、测试退出码和轮次终态各自保留，界面按证据显示。

**启动期间的例外。** [T3 Code 的 CommandGate](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/serverRuntimeStartup.ts#L107-L150) 在就绪前暂存命令，就绪后新命令可直接执行。它本身不保证跨会话全局有序。建议保留启动健康检查，对待执行操作限制排队数量和时间。出队时重新鉴权、校验租约和目标。恢复失败或用户已经撤销，返回未执行，保留草稿。

### 2.3 外部终端仍在运行时谁能写（Writer Ownership）

[本仓终端核查](Herdr与Rex终端复用核查.md)要求分开“定位、旁观、写入”。把它与 [Codex #41849](https://github.com/openai/codex/issues/41849) 对读可以看到原因。报告者在 Remote-SSH 重连后发现旧 app-server 仍占有写权限。该报告描述特定环境，不能证明所有重连都会留下两个进程。

| 步骤 | 对照源码 | 回栈动作 |
|---|---|---|
| 判断窗口现在属于谁 | [Pane 核验本次启动编号和同号歧义](https://github.com/greenfield-inc/Pane/blob/aab1ceb98a16cf4efd8c4632e0a4a528f33e37e2/main/src/services/chatTabs/switchToChat.ts#L49-L62)，[忙碌时拒绝切换，身份不确定时可能选择最近对话](https://github.com/greenfield-inc/Pane/blob/aab1ceb98a16cf4efd8c4632e0a4a528f33e37e2/main/src/services/chatTabs/switchToChat.ts#L138-L158) | 沿用启动代次检查。拒绝按最近时间猜测。窗口复用、多个候选或身份未知时只读 |
| 排除另一名写入方 | [Multica 的跨进程写锁](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/internal/daemon/execenv/codex_session_writer_lock.go#L21-L81)按会话存储位置协调，锁文件放在存储外，避免目录删除重建后锁住不同文件 | 进程内互斥锁只能协调同一后台。跨进程锁也只约束遵守它的程序。另查原生写入权、已存活实例和外部终端，不能证明独占就不写 |
| 断线后辨别原进程与新实例 | [Herdr 的信任边界](https://github.com/herdrdev/herdr-core/blob/0a7e36a674b8c9eca175cfac48331ae3c1078768/docs/security.md#L33-L56)与 [Rex 的恢复说明](https://www.superlogical.com/rex/docs/features/session-restore)显示，命名终端、可恢复规则和实际可接回进程是不同条件 | 先读原机持有的实例证据。旧实例仍活着但控制通道不通时，先修复连接，不重开、不杀旧进程 |
| 如果用户另选迁移 | [Pane 冻结后的状态核对](https://github.com/greenfield-inc/Pane/blob/aab1ceb98a16cf4efd8c4632e0a4a528f33e37e2/main/src/services/sessionMove/afterFreeze.ts#L79-L117)把不可达、已启动、已回滚和未知分开，部分迁移动作可幂等重试 | 换网络只重连原机。迁移是独立操作。目标不明时不放开源端第二个写者，不能把迁移重试套在提示投递上 |

## 三、两家官方入口怎么接（Provider Semantics）

### 3.1 Codex 的新轮次和追加（Codex Turns）

参考 [Codex App Server 官方协议](https://learn.chatgpt.com/docs/app-server)。优先由 A 通过本地 `stdio` 持有 app-server。官方文档将 TCP WebSocket 传输标为实验性，和回栈自己对外提供的加密 WS 是两条不同的连接。B 离线时只清理 B 的订阅，避免直接取消 A 的最后一个原生订阅。

| 用户动作 | A 使用的原生入口 | 核对证据与失败处理 |
|---|---|---|
| 查记录、恢复 | `thread/read`、`thread/resume` | 先只读检查原生队列。存在待发项或无法证明恢复无副作用时，留在只读视图。恢复目标不匹配时停止，不转为 `thread/start` 或分叉 |
| 发新一轮 | `turn/start` | 记录请求响应中的轮次和随后同一线程的事件。参照 [Orca 的消息回显跟踪](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/codex/structured/turns/codex-structured-dispatch-echo.ts#L26-L55)，允许回显乱序，不能简单把下一条事件配给最早请求 |
| 追加到运行中的一轮 | `turn/steer` 携带 `expectedTurnId` | [Multica 再查活跃轮次](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/pkg/agent/codex.go#L1884-L1898)，[Orca 也核验指定轮次及中断状态](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/codex/structured/turns/codex-structured-turn-steer.ts#L33-L78)。若已从 T1 换到 T2，拒绝追加。追加不会产生新的 `turn/started` |
| 停止 | `turn/interrupt` 携带线程和轮次 | 空响应只表示中断请求成功。等待 `turn/completed` 并核对 `turn.status`。若自然完成先到，按实际终态显示，不补记“已中断” |

原方案第 6.3 节引用的 `SupplementReady` 适用于确认**正在运行的一轮可以接受追加**。如果把它也用于第 6.5 节的首次 `turn/start`，没有活跃轮次时可能永远等不到就绪。新一轮检查会话能否开始，追加才要求指定轮次仍在运行。两者失败都不能互相替代。

#### 3.1.1 冷恢复可能执行旧消息（Cold Resume）

**R04 要求恢复时新增提示和旧指令执行次数都为零。仅仅不调用 `turn/start` 还不够。** [Codex #56914](https://github.com/openai/codex/issues/56914)请求公开中断后的自动调度状态。沿该问题查到同一份上游测试文件中的两种行为。

| 上游测试条件 | 断言说明什么 | 回栈验收 |
|---|---|---|
| [未载入的线程有一条排队消息](https://github.com/openai/codex/blob/970111f6cb62cc02fe36a82ea7d71b37a2889c97/codex-rs/app-server/tests/suite/v2/thread_queue.rs#L470-L556) | 查询元数据后仍为 `NotLoaded`。随后调用 `thread/resume`，收到了对应消息的 `item/started` 和轮次完成事件，队列清空 | 把“读取”和“恢复”分开测。仅查历史应无新执行。存在原生队列时不能把恢复当成无副作用的探测 |
| [执行中断后保留队列](https://github.com/openai/codex/blob/970111f6cb62cc02fe36a82ea7d71b37a2889c97/codex-rs/app-server/tests/suite/v2/thread_queue.rs#L559-L676) | 中断后新增消息，进程内恢复和重新启动 app-server 后仍保留队列。测试随后[显式启动指定项](https://github.com/openai/codex/blob/970111f6cb62cc02fe36a82ea7d71b37a2889c97/codex-rs/app-server/tests/suite/v2/thread_queue.rs#L678-L694)，后续多轮完成 | 不把“入队成功”显示成“运行中”。不能自动解除暂停，也不能假定手工启动一项只会执行一项 |

**建议先做版本准入试验。** 对目标版本使用隔离样本，分别准备空队列、已有待发项、手动中断后三种状态。先通过该版本已支持的只读接口查看队列，不能用恢复本身探测。恢复前后比较原生消息编号、启动事件、工具副作用计数。若看不到队列，或外部写入方可在检查后加入旧指令，不能承诺安全恢复。此时仅提供查看和返回原生入口，不自动删除、启动或改排用户队列。已在线实例的只读订阅仍可独立验收。

### 3.2 Claude 的消息合并与中断（Claude Messages）

- **启动前。** [TypeScript SDK](https://code.claude.com/docs/en/agent-sdk/typescript) 可指定 `pathToClaudeCodeExecutable`。记录实际二进制、配置、认证来源和版本。用 [会话接口](https://code.claude.com/docs/en/agent-sdk/sessions)核对历史，再验证该版本能否在不发送提示的情况下恢复并确认原会话。读取元数据不证明已经接回原进程。无法证明时保留原生终端。
- **发送时。** 优先验证带显式 `uuid` 的结构化用户消息。[SDK 的消息关联说明](https://code.claude.com/docs/en/agent-sdk/typescript#user_message_uuids)指出，多条输入可能合成一轮。支持的版本可返回 `user_message_uuids`，单数字段只指最后一条，列表也有容量限制。[Orca 会逐条匹配当前和超时后的消息](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/claude/structured/turns/claude-replay-turn-resolution.ts#L48-L107)。缺少目标编号时保留待核。
- **判断实际执行。** 用户提示被 Hook 拦截时，SDK 可能返回 `is_error: false`、`num_turns: 0` 并回显消息编号。此时要展示拦截信息，不能显示模型已完成工作。没有独立测试退出码时也不显示测试通过。
- **中断时。** 若 CLI 宣告 `interrupt_receipt_v1`，查看 [中断回执](https://code.claude.com/docs/en/agent-sdk/typescript#sdkcontrolinterruptresponse)中的 `still_queued`。停止当前响应后仍可能处理已排队的输入。旧版本无该回执时不能推断队列为空。按 R14 将未确认的下一轮留在 B 的草稿区。

**账号边界。** [Anthropic 的 SDK 说明](https://code.claude.com/docs/en/agent-sdk/overview)对第三方产品提供 Claude.ai 登录和额度有专门限制。能选用本机 CLI 不能证明可复用其订阅。个人原生终端、SDK 支持的认证方式和对外分发产品应分别核实。计费主体无法确认时不静默切到其他凭据。

#### 3.2.1 主轮结束后谁继续接收审批（Background Agents）

| 官方发布记录 | 需要重放的场景 | 可借鉴的处理 |
|---|---|---|
| [Claude Agent SDK v0.3.284](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.284) 修复后台 Agent 唤起后续轮次前 stdin 过早关闭的问题 | 主轮返回结果，后台任务仍活跃。此时关闭 B，再让子任务触发工具请求 | 由 A 继续持有 SDK 控制通道，分别记录主轮完成和子任务状态。不能随 B 关闭或主轮返回立即回收控制通道 |
| [v0.3.327](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.327) 修复后台 Agent 等待 `canUseTool` 达 30 秒后仍显示运行中的问题 | 子任务等待 31 秒后中断，再让另一端提交迟到的批准 | 参考 [Paseo 的取消处理](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/server/src/server/agent/providers/claude/agent.ts#L6482-L6509)，移除待决项并通知观察端。保留“已取消”的原因，不能记成人工拒绝 |

30 秒是这次历史缺陷的触发条件。工作台的审批有效期仍取决于原生请求和本地权限策略。版本说明也不能代替当前 SDK 与实际 CLI 组合的验证。

### 3.3 ACP 和终端的职责（ACP and PTY）

后续接入 ACP 时，按 [ACP v1 会话能力](https://agentclientprotocol.com/protocol/v1/session-setup)和[请求流程](https://agentclientprotocol.com/protocol/v1/prompt-turn)逐项验证恢复、取消、权限响应及可关联编号。某个适配器只验证了聊天，就只开放已验证动作。PTY 只传人机交互。程序化发送、审批、停止失败后不能转成模拟按键或读屏判断。

### 3.4 什么时候允许下一条消息发出（Queue Ownership）

[本仓的队列与账号对照](账号与协作工具深度拆解.md)列出排队、插话、停止后优先执行、取回编辑四种动作。[Mira 官方队列说明](https://mirasim.ai/docs/queue)还记录了失败或停止后暂停队列。回栈可借用明确的按钮和状态，按 R14 把未再次确认的下一轮留作草稿。

[本仓故障样本](近期体验与故障样本.md)里的两条记录会直接影响发送条件。

- [T3 Code #21705](https://github.com/pingdotgg/t3code/issues/21705)报告在同一线程换账号成功后，原账号的受限任务也被启动。原始案例涉及定时唤醒。[修复 #22425](https://github.com/pingdotgg/t3code/pull/22425)已合并。调研版本的[限制判断](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/Orchestrator.ts#L1262-L1292)按提供方实例检查，自动启动还保留未来才重置的限制。[实际调用点](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/Orchestrator.ts#L2894-L2909)区分手工与自动入口。回栈还要核对实际主体和组织。另一账号成功、换网络或额度刷新都不能触发旧草稿发送。
- [T3 Code #24885](https://github.com/pingdotgg/t3code/issues/24885)报告经代理返回的容量不足被解释成订阅耗尽。该样本有日志描述，未给出确定性复现。把明确的容量不足、已核实的额度用尽、只有 HTTP 429 三种输入分别测试。缺少原因时保持未知，不能把整周额度直接写成零。

## 四、断网后究竟谁知道结果（Reconciliation）

### 4.1 先按故障发生的位置判断（Failure Windows）

**B 没收到回执和 A 不知道 CLI 有没有执行，是两个问题。** 原方案第 6.2 节把断网与原机崩溃归在一起。实际处理应按最后一条可信证据决定。下表的“冻结”只影响该会话继续投递，不阻塞其他会话或只读查询。

| 中断位置 | A 能证明什么 | B 重连后怎么办 |
|---|---|---|
| B 发出请求，未收到 `accepted` | 可能尚未送到，也可能已受理 | 带原请求号查 `turn.status` 或 `turn.reconcile`。首次未查到仍可能有在途请求，不能立即换号重发 |
| A 已持久受理，尚未尝试写入时崩溃 | 若账本完整且严格先记录 `dispatching` 再写，可确认未投递 | 展示“已受理，未发送”。确认旧请求不会再被执行、释放原占用后，才允许用户重新确认 |
| B 断网，但 A 与 CLI 仍正常 | A 可继续收到运行事件和终态 | B 标记“回执待核”。A 正常记录进度，不能被 B 的超时覆盖成失败 |
| A 已尝试写入，未保存可关联确认就崩溃 | CLI 可能已经执行。账本和 CLI 不能一起回滚 | A 记录 `unknown`，冻结新投递。核对原生编号、仍存活实例和终态报告。证据不足时一直保留待核 |
| A 已收到终态，通知 B 失败 | 已有可关联终态 | 补交同一份报告并更新界面。迟到的“运行中”不得重新打开已结束轮次 |
| A 上设备授权已撤销 | 即使旧回执存在，当前设备也可能无查询权 | 先拒绝未授权的查询和写入。不能用旧请求号跨项目取回正文 |

可借鉴 [Orca 对已交接但没答复的请求先记未知再重读](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-wire/recovery/structured-agent-session-restart-continuation.ts#L108-L130)以及[保护已确定结果的规则](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-journal/projection/journal-dispatch-settlement.ts#L6-L36)。上游的状态名称有各自语义，回栈仍以原机受理、CLI 送达、执行终态三个层次呈现。

### 4.2 实验一 · 两次相同的“继续”（Duplicate Text）

Paseo 会在[重启后读取历史](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/server/src/server/agent/agent-messages/delivery.ts#L1312-L1332)。历史不可读时允许重新投递。只有一条普通用户候选且缺少客户端编号时，还会用末条用户文本辅助判断。为了确认这个分支的影响，用 Node.js 24.14.1 从源码截取 [projectedMessageIds](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/server/src/server/agent/agent-messages/envelope.ts#L317-L328) 和 [findSubmitted](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/server/src/server/agent/agent-messages/internal/submitted.ts#L4-L32)，用 `stripTypeScriptTypes` 去掉类型后在内存调用。

固定待核消息为 `{id: "new", text: "继续", source: null}`，仅改变历史中唯一一条 `user_message`。所有编号均为合成样本。

| 末条历史 | 上游是否把 `new` 归入已提交 | 回栈可以据此认定本次已送达吗 |
|---|---|---|
| 文本“继续”，无编号 | 是 | 不可以，可能是昨天的“继续” |
| 文本“继续”，`clientMessageId=old` | 否 | 不可以 |
| 文本“继续”，`clientMessageId=new` | 是 | 同一已核实实例内，若适配器确认该字段来自原生接收回执，可关联送达，不能证明执行成功 |
| 文本“不要继续”，无编号 | 否 | 不可以，也无法由此证明请求从未送达 |
| 文本“继续”，只有 `messageId=old` | 是 | 不可以。此分支检查的是 `clientMessageId` 是否缺失 |

**取舍。** 保留按编号查历史。文本、时间和窗口位置只帮助人排查。历史读失败时不自动重发。该实验验证了候选匹配逻辑，没有运行 Paseo 的完整重启队列。

### 4.3 终态和补交如何一起落盘（Transactional Outbox）

[Multica 的单文件发布](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/internal/daemon/terminal_report_queue.go#L264-L291)先刷写临时文件再改名，随后尝试同步目录。[Windows 分支](https://github.com/multica-ai/multica/blob/a3f5bdcfaa7a72bfa56c49a099a4be80a8a50f83/server/internal/daemon/terminal_report_queue_sync_windows.go#L1-L10)直接跳过目录同步。即使文件发布成功，若先提交 SQLite 后写文件，中途断电仍会留下“有终态、无补交项”的窗口。

回栈已有 SQLite，建议直接采用[事务发件箱模式](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)，参考 [T3 Code 的事务与发布顺序](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/EventSink.ts#L405-L413)和[事件、待办、回执的写入](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/EventSink.ts#L1161-L1205)。

1. A 在同一个 [SQLite 写事务](https://www.sqlite.org/lang_transaction.html)里更新轮次终态，写入对应事件和待补交记录。事务提交后才通知 B。不要在事务中等待网络或 CLI。
2. 补交任务只传已存在的结果。按稳定的报告标识去重。若保留独立文件，它可以从库内记录重建。A 恢复时仅重试报告交付，不重放 CLI 操作。
3. 区分 B 已读到哪一条、独立库已保存到哪一条。没有启用归档就没有归档确认义务。B 长期离线时允许通过原机查询追赶。清理发送队列时保留后续去重和核对所需的回执。

可沿用 [T3 Code 的故障测试](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/EffectWorker.test.ts#L440-L501)。模拟执行成功后结算写入失败，断言执行一次、重试零次。该测试将后台待办标成失败。回栈需另查 CLI 实际结果，不能把结算失败直接显示为任务执行失败。

## 五、两台电脑同时审批怎么办（Approval Race）

A 和 B 同时看到“是否允许修改文件”。A 先点击拒绝，B 在网络延迟下点击批准。目标是让一个决定生效，并能说明官方 CLI 是否收到。

1. **辨别请求。** 只对真实原生权限请求启用审批。Codex 的命令、文件变更、权限范围和补充问题分别处理。[Claude 的权限流程](https://code.claude.com/docs/en/agent-sdk/permissions)可能在 `canUseTool` 之前就给出决定。[AskUserQuestion](https://code.claude.com/docs/en/agent-sdk/user-input) 也可能走该回调，必须展示为问答。
2. **登记时保留原始范围。** 原机绑定实例、租约、轮次、原生请求编号、工具、范围摘要、期限。对同一请求展示机器、目录、账号和完整操作。若原生入口只能授予更长时限或更宽范围，禁用远端“仅本次”。
3. **在 A 决出唯一胜者。** 先核验当前权限、请求版本、范围和有效期，再条件更新 `pending → deciding`，记录 `decisionId` 与决定。同号同决定只查原结果。同号改决定应报冲突。另一端不能再写。只读手机连这一步都不能进入。
4. **分别记录已裁决和已交付。** [Orca 在告知提供方前保存决定](https://github.com/stablyai/orca/blob/318713812fee240faf2f8b399191bd77d3c73834/src/main/native-chat/agent-session-wire/operations/structured-agent-session-turns-prompt.ts#L191-L257)，若提交后报错则单独记录 `answerUnconfirmed`。若 A 在中间重启，保留原决定并核对，不能重新开放第二次审批。
5. **处理失效和迟到消息。** [Codex 的 `serverRequest/resolved`](https://learn.chatgpt.com/docs/app-server)也会在请求被清理时出现，只能据此关闭待办，不能直接标为“已批准”或“命令成功”。收到工具结果后另行展示。中断、实例更换、权限撤销后，旧按钮全部失效。

### 5.1 终端旁路、迟到决定与卸载（Hooks and Cleanup）

原方案第 6.4 节的 Hook 属于可选观测。直接查阅两个上游的实现后，建议先复用它们的取消、超时和配置归属规则。远程审批仍只经原机已验证的结构化请求。

| 对照入口 | 实际行为 | 对回栈的影响 |
|---|---|---|
| [Happy 公共审批处理器](https://github.com/slopus/happy/blob/7c7af4ba0d8876850e0831d69e0661dcf53fff8d/packages/happy-cli/src/utils/BasePermissionHandler.ts#L75-L93)和[中断清理](https://github.com/slopus/happy/blob/7c7af4ba0d8876850e0831d69e0661dcf53fff8d/packages/happy-cli/src/utils/BasePermissionHandler.ts#L151-L169) | 按请求号查等待项，先删除再答复。中断时清空等待，并用 `abort` 解除阻塞 | 可借鉴中断清理。内存里的待决表不能单独证明跨重启只裁决一次。迟到的允许不得用于下一次同名调用 |
| [Pitwall 的存活检查](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/bin/pitwall-approval#L21-L51)和[等待循环](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/bin/pitwall-approval#L243-L259) | 公开采集器先读取输入，用 macOS 的 `stat` 判断文件是否在 6 秒内更新。通过临时文件改名发布请求，等待中先检查撤回、存活和超时，再读取决定 | 6 秒是心跳新鲜度。公开代码不能证明回栈所写的每 2 秒刷新、HTTP 回环服务或所有平台均能立即退出。另测读入阻塞、旧心跳和后台退出 |
| [Pitwall 的 Codex 分支](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/bin/pitwall-approval#L192-L207)与[并发回归用例](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/tests/codex-approval.sh#L77-L104) | 非提问审批要求本轮 `approvals_reviewer=user`。非 Claude 分支另设 60 秒上限。旧轮停止不能撤掉新轮请求，同名同输入的两个工具调用按编号分别完成 | 只收到通知时指向原工具。超时或证据不全时不代答。相同工具名和正文不足以匹配审批 |
| [Magpie 的归属记录](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L43-L73)、[Keep](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L556-L568)和[Disconnect](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L975-L1010) | 无法解析时先备份的是自身 `applied.json`。保留与断开分开处理，原生适配器还存在独立清理路径 | 不能由此推定每份 CLI 配置都有完整备份。用户手改、无法解析、备份失败都应先停写。关闭集成只清理可确认仍属自己的条目 |

把以上行为连起来做一次双端试验。在两个项目中同时发起相同命令，保留两个请求编号。中断其中一个后让旧批准迟到，再让另一个完成。原机只允许第二个有效决定通过。关闭 Hook 后再次请求原生审批，确认原入口仍可用且用户配置未被覆盖。

## 六、断线回放如何避免漏消息（Replay and Recovery）

[Paseo 的追赶逻辑](https://github.com/getpaseo/paseo/blob/1941eca9ddc4899db6a34424cfcfbb9339a7daa5/packages/app/src/timeline/timeline-sync-plan.ts#L59-L80)从已应用的位置继续。若前一次补读已经推进游标，排在后面的请求从新位置开始。[T3 Code](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/ws.ts#L1731-L1764)固定本次要补到的序号，读取后再查期间是否发生裁剪。若旧数据已被删，改发快照。

具体到回栈，主会话和每个子 Agent 各自保存 `epoch` 与已连续应用的序号。若 B 已显示到 100，A 开始补读时最新为 110，补读期间又出现 111 和 112，则先补 101–110，再接 111、112。若缺少 106，不能拿 112 当连续进度。代际改变、游标超前或超出可补范围时，先取带边界的快照，旧记录分页读取。重建时间线后另查有效审批，不能让历史审批卡重新生效。

### 6.1 实验二 · 什么时候改发快照（Replay Budget）

用同一 Node.js 环境提取 T3 Code [ThreadStream.ts 第 33–42 行](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/ThreadStream.ts#L33-L42)和[第 130–149 行](https://github.com/pingdotgg/t3code/blob/984fa4499d8880912de717b86d865aa148d3e523/apps/server/src/orchestration-v2/ThreadStream.ts#L130-L149)的常量与纯函数。向 `decideThreadResume` 传入下表参数，另用 `isThreadReplayRawPayloadSafe` 验证读取阶段的原始字节预算。

| 已读序号 | 当前最高序号 | 补读条数 | 编码字节 | 实际返回 |
|---:|---:|---:|---:|---|
| 0 | 128 | 128 | 1,048,576 | `replay` |
| 0 | 129 | 129 | 500 | `snapshot` |
| 0 | 1 | 1 | 1,048,577 | `snapshot` |
| 12 | 11 | 0 | 0 | `snapshot` |
| 11 | 11 | 0 | 0 | `replay`，没有待补事件 |

原始负载 1,048,576 字节通过，增加 1 字节未通过。T3 Code 该提交对原始数据和编码结果分别限额。回栈第 6.3 节的 500 条、2 MiB、保留 4096 个序号及 60 ms 合并窗口属于项目候选参数。先对照上游值测试长工具输出、多子会话和慢端重连，再依据首屏时间、峰值内存和审批延迟调整。审批和终态不能等普通文本攒满一批才落库。

## 七、验证顺序与通过条件（Verification Plan）

建议先跑单机和两个本地客户端，再换成[远程主机专题](远程主机互联深挖.md)中的两种传输。以下为待验用例，沿用[开发与验证计划](../开发与验证计划.md)的编号。没有修改原定阶段或给出新增工期承诺。

| 对应验收 | 注入条件 | 需要核对的结果 |
|---|---|---|
| V04、V09 | 读旧记录、连接现有实例、恢复退出会话，另测终端已占用 | 前三种动作都不新增用户提示。原编号、实际目录、账号一致。外部占用时零写入 |
| V05 | 同号并发、同号换会话、连续两次“继续”、写入后崩溃 | 同一确认最多一次原生调用。换目标拒绝。重复文本不误判。未知不自动重投 |
| V05、V15 | 让工具在启动后立刻改文件，终态提交后切断通知 | 修改前有基线或明确标为无法归因。补交只恢复结果，不再执行工具 |
| V06 | 双端竞争，写入决定后强制退出，随后收到迟到的清理事件 | 至多一个决定进入原生入口。待核、已交付、已清理和实际执行结果分别可见 |
| V06、V14 | 追加时原轮次已结束，停止时已有排队消息 | 不把追加转为新轮。显示仍在队列中的输入。未确认草稿不会被投递 |
| V07、V08 | 授权或账号在启动等待期间改变，手机端尝试写入 | 以出队时的授权和身份为准。旧授权和只读端均无法写入，诊断不含提示正文和密钥 |
| V03、V18 | 子会话换代、回放中裁剪、空缓存设备重连 | 按会话分别恢复。缺口明确可见，旧审批不复活。原机关机只显示已验证归档范围 |

每组都应记录实际 CLI 和 SDK 版本、操作系统、请求次数、原生调用次数、原生确认和可观察副作用次数。这里的源码复核和离线函数结果只支持选型，不能替代 macOS、原生 Windows 与 WSL 上两种 CLI 的实机测试。
