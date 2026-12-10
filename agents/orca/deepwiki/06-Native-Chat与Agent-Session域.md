# 06 Native Chat 与 Agent Session 域（Chat or Terminal）

基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。

结论先行：

- **“Chat”在 Orca 里其实是两套实现**。A 型是“终端会话的 Chat 视图”：agent 仍然跑在 PTY 里，Chat UI 只是读 agent 自己的 transcript 文件并把输入回注 PTY，切换只是 tab 的 view mode。B 型是“结构化会话（structured agent session）”：agent 以无头方式运行，由 SDK / app-server / ACP / RPC 驱动，所有内容进入 Orca 自己的 journal。`agentSession.*` 这一整套域模型服务的是 B 型。
- **驱动器抽象是“声明 + 适配器”两件套**：`StructuredAgentDefinition` 声明能力（rewind / fork / steering / 审批归属等），`StructuredAgentSessionAdapter` 实现 `acquire / open / dispatch / answerPrompt / setOption / copyConversation …`。实现共四类：Claude（`@anthropic-ai/claude-agent-sdk` 的 `query()`，但执行的是用户自己的 `claude` CLI）、Codex（`codex app-server` 的 thread/turn JSON-RPC）、Pi（jsonl-rpc）、以及 22 个走 ACP 的 agent。
- **域模型不是纯事件溯源**，而是“带 revision 的当前态行 `journal_items` + 只记身份的有界变更日志 `journal_events`”。变更日志只为断线续传服务，超出预算就让客户端整页重置。全部落在单个 SQLite `agent-session-domain.db`（WAL）。
- **authority / lease / fence 解决“谁有权写这个会话”**：每条 session record 带一份 lease（单调 `runtimeFence`、`reservedSpawnToken`、owner 进程身份）；`agent-session-authority.key` 是 HMAC 密钥，用来给“某 agent 的某个 provider session 在某 worktree”签出可比对的 claim。
- **Chat ↔ Terminal 迁移不搬运上下文，而是复用 agent 原生会话文件**，且两个方向不对称：CLI→Chat 是 **adoption（接管同一个 native session id；renderer 关终端后，由 host 在 create 与 acquire 时扫描并确认没有被证实仍在运行的 CLI 写者，再 resume）**；Chat→CLI 是 **fork（生成新 conversation id，让 chat 与终端永不写同一份会话）**。`claude-conversation-fork-worker` 服务的是 chat 内部的 fork / rewind 物化与 transcript 追赶，不在 Chat→CLI 路径上。
- **流式链路**：provider 增量 → 60 ms 合并成“全文快照” → journal → `agentSession.subscribe` 推送“当前态批次”（幂等）→ 可选 `textAppend` 线上增量 → desktop 与 mobile 共用的 reducer → `@tanstack/react-virtual` 虚拟列表。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/main/native-chat/agent-session-wire/providers/` | 驱动器抽象：`structured-agent-definition.ts`、`structured-agent-session-adapter.ts`、`structured-agent-registry.ts`、router |
| `src/main/native-chat/agent-session-wire/host/` | `StructuredAgentSessionHost`：会话宿主，统管订阅、变更、lease 续租、恢复 |
| `src/main/native-chat/agent-session-wire/{acquisition,operations,publication,recovery}/` | 取得写权并起进程、各类 mutation、向订阅者发布、重启恢复 |
| `src/main/native-chat/agent-session-journal/` | journal 的 SQL 实现（schema、写入、事件尾、text tail、历史导入、legacy 迁移） |
| `src/main/native-chat/transcript-*`、`transcript-reader.ts` | A 型 Chat：解析各 agent 的原生 transcript 文件 |
| `src/main/native-chat/conversation-adoption/` | CLI 会话被 chat 接管（adoption）的证据采集与冲突判定 |
| `src/main/native-chat/agent-model-catalog/` | 模型目录缓存，持久化到 `agent-model-catalog.db` |
| `src/main/runtime/agent-session/` | 运行时装配：注册表、record store、ownership（claim / lease / 对账）、recovery capsule、runtime 记录 |
| `src/main/claude/`、`src/main/codex/`、`src/main/pi/`、`src/main/acp/` | 四类适配器的具体实现；`acp/acp-dialects/` 为各 agent 的方言 |
| `src/shared/agent-session/` | 跨进程 / 跨端共享的域类型：`journal/`、`lifecycle/`、`requests/`、`view/`（含 reducer）、wire 协议 |
| `src/shared/native-chat/` | Chat 渲染模型（block、tool 摘要、transcript 行） |
| `src/main/runtime/rpc/methods/structured-sessions/` | `agentSession.*` RPC 方法定义 |
| `src/renderer/src/components/native-chat/` | Chat UI；`session/structured` 与 `session/terminal` 分别对应 B 型与 A 型 |
| `src/renderer/src/components/tab-bar/session-actions/` | “Continue in chat / Continue in terminal”两个方向的编排 |
| `mobile/src/session/native-chat/` | 移动端 Chat，直接 import `src/shared/agent-session` 的类型与 reducer |
| `Resources/native-chat-visuals/` | 随应用分发的 skill 插件，让 agent 在 chat 里内嵌 HTML 可视化 |

## 1. 两种 Chat：先分清在说哪一个

### A 型：终端会话上的 Chat 视图（transcript 驱动）

终端面板上可以把某个 leaf 切到 chat 视图，切换动作只是改 tab 的 view mode（[src/renderer/src/components/terminal-pane/chat/use-terminal-pane-chat-state.ts:196](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/chat/use-terminal-pane-chat-state.ts#L196)，`toggleTabViewMode` 见 [src/renderer/src/store/slices/tabs/tabs-label-actions.ts:63](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/store/slices/tabs/tabs-label-actions.ts#L63)）。agent 进程不动，仍在 PTY 中。

- 读：主进程按 agent 类型解析其原生 transcript（[src/main/native-chat/transcript-reader.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/transcript-reader.ts#L38)），通过 `nativeChat.*` RPC（`readSession` / `subscribe` / `unsubscribe`）推给客户端（[src/main/runtime/rpc/methods/native-chat/native-chat.ts:119](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/native-chat/native-chat.ts#L119)）。
- 支持范围是一张白名单：claude / openclaude / codex / grok / omp / opencode / opencode2 / zcode（[src/shared/native-chat/native-chat-agent-support.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/native-chat/native-chat-agent-support.ts#L6)）。
- 写：回答 agent 的选择题时，对 Claude / Codex / OpenCode 是向 TUI “按键步进”而不是粘贴选项文本（[src/shared/native-chat/native-chat-agent-support.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/native-chat/native-chat-agent-support.ts#L38)）。

这是成本最低的“Chat or Terminal”：同一个进程、同一份会话、两种看法，天然不丢上下文，但交互能力受限于“能否可靠地往 TUI 里塞键”。

### B 型：结构化会话（本页重点）

agent 无 TUI，Orca 拿到的是结构化事件（消息、工具调用、权限请求），并把它们写进自己的 journal。下文除特别说明外，均指 B 型。

## 2. 整体架构

```mermaid
flowchart TB
  subgraph Clients["客户端"]
    R["Desktop renderer<br/>components/native-chat"]
    M["Mobile app<br/>mobile/src/session/native-chat"]
  end
  subgraph Shared["src/shared/agent-session"]
    W["wire 协议与 reducer"]
  end
  subgraph Main["Electron main 或 orcad"]
    RPC["agentSession RPC 方法"]
    H["StructuredAgentSessionHost"]
    RT["AdapterRouter 与 AgentRegistry"]
    J["SQL journal 写线程与读连接池"]
    ST["record store 与 lease"]
  end
  subgraph Adapters["适配器"]
    C["Claude adapter<br/>claude-agent-sdk query"]
    X["Codex adapter<br/>app-server JSON-RPC"]
    P["Pi adapter<br/>jsonl-rpc"]
    A["ACP adapter<br/>22 个 launch spec"]
  end
  DB[("agent-session-domain.db")]
  R --> W
  M --> W
  W --> RPC
  RPC --> H
  H --> RT
  H --> J
  H --> ST
  RT --> C
  RT --> X
  RT --> P
  RT --> A
  J --> DB
  ST --> DB
  C --> CLI1["用户的 claude CLI 进程"]
  X --> CLI2["codex app-server 进程"]
  A --> CLI3["各 agent 的 acp 子命令进程"]
```

装配发生在首次安装 host 时，而不是应用启动时（文件头注释明确把 host、router、全部 adapter 挡在 startup 之外）：`STRUCTURED_AGENT_RUNTIME_REGISTRATIONS` 逐项 `createAdapter(context)`，组成 `StructuredAgentRegistry`，再包一层 `StructuredAgentSessionAdapterRouter`，最后构造 `StructuredAgentSessionHost`（[src/main/runtime/agent-session/installation/structured-agent-session-host-assembly.ts:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-session-host-assembly.ts#L67)）。注册项按 `kind` 分四支：`pi` / `codex` / `claude` / `acp`（[src/main/runtime/agent-session/installation/structured-agent-runtime-registrations.ts:271](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-runtime-registrations.ts#L271)）。名册 `STRUCTURED_AGENT_RUNTIME_CATALOG` 逐项是 1 个 Pi、1 个 Codex、1 个 Claude，再展开 `ACP_LAUNCH_SPECS` 的每一项，共 25 个结构化 agent（[src/main/runtime/agent-session/installation/structured-agent-runtime-metadata.ts:169](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-runtime-metadata.ts#L169)）。

### 2.1 驱动器抽象

声明侧（[src/main/native-chat/agent-session-wire/providers/structured-agent-definition.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-definition.ts#L13)）与能力表（[src/shared/agent-session/capabilities/agent-session-capabilities.ts:2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/capabilities/agent-session-capabilities.ts#L2)）：

```ts
export type AgentSessionCapabilities = {
  rewind: boolean
  portableRewind?: true
  fork?: 'checkpoint' | 'tip' | 'portable'
  compact: boolean
  mcpServers?: boolean
  threadGoal: boolean
  contextUsage: boolean
  imagePrompts: boolean
  steering: 'inject' | 'queue'
  approvalEnforcement: 'provider' | 'orca'
}
```

实现侧的核心方法（节选自 [src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts:191](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L191)）：

```ts
export type StructuredAgentSessionAdapter = AdapterControls & {
  open: StructuredAgentSessionProviderOpen
  /** Spawn once per reservation; use its token/fence ... */
  acquire(input: StructuredAgentSessionAcquireInput): Promise<AgentSessionAcquisition>
  dispatch(input: StructuredAgentSessionDispatchInput): Promise<AgentSessionDispatchOutcome>
  answerPrompt(input: { sessionId; itemId; kind: 'approval' | 'question';
    response; fence; commit: () => Promise<void> }): Promise<void>
  setOption(input: StructuredAgentSessionSetOptionInput): Promise<...>
  rewind?(...); forkForRewind?(...); compact?(...); changeThreadGoal?(...)
  copyConversation?(input): Promise<AiVaultConversationCopy & { resumeCursor?; coverage? }>
  generateText?(input): Promise<string | null>
  closeSession?(...): Promise<boolean>
}
```

三个值得注意的设计点：

1. **声明必须可兑现**。`StructuredAgentRegistry` 构造时校验“声明了能力就必须有对应方法”，否则直接抛错，例如 `fork` 非 `portable` 就必须实现 `copyConversation`（[src/main/native-chat/agent-session-wire/providers/structured-agent-registry.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-registry.ts#L15)）。上层按能力分支而不是按 agent 名分支。
2. **投递结果是四态而非布尔**：`accepted / admitted / rejected / unknown`，其中 `unknown` 明确“不授权自动重发”（[src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts:101](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L101)）。
3. **权责切分**：文件头一句话——host 拥有 journal 与 lease 的 authority，adapter 只上报投递不确定性，不许猜（同文件 [L20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L20)）。

### 2.2 四类适配器

| 适配器 | 传输与协议 | 关键事实 | handle transport |
| --- | --- | --- | --- |
| Claude | `claude-agent-sdk` 的 `query()`，流式输入队列 + stream-json | SDK 懒加载；`pathToClaudeCodeExecutable` 指向 Orca 解析出的**用户 CLI**，并自带 `spawnClaudeCodeProcess`；权限走 `canUseTool` 回调（[src/main/claude/claude-stream-json-connection.ts:108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/claude-stream-json-connection.ts#L108)）。基础选项含 `includePartialMessages: true`、`systemPrompt` 预设 `claude_code`、`replay-user-messages`（[src/main/claude/structured/launch/claude-structured-launch-resolution.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/launch/claude-structured-launch-resolution.ts#L62)） | `claude-sdk` |
| Codex | 启动 `codex … app-server`（[src/main/codex/structured/launch/codex-structured-launch-resolution.ts:231](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-launch-resolution.ts#L231)），JSON-RPC 的 `thread/start`、`thread/resume`、`turn/start`、`turn/steer`、`turn/interrupt`、`thread/fork` | 多个 thread 可共享池化的 app-server（同文件 [L65](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-launch-resolution.ts#L65)）；审批与 sandbox 策略挂在 thread 上由 app-server 执行（[src/main/codex/structured/launch/codex-structured-agent-definition.ts:24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-agent-definition.ts#L24)） | `codex-app-server` |
| Pi | jsonl-rpc | `fork: 'portable'`、`portableRewind`：由 Orca 把保留的历史交给一个全新 agent 会话（[src/main/pi/rpc-agent-definition.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/rpc-agent-definition.ts#L3)） | `jsonl-rpc` |
| ACP | `session/new`、`session/load`、`session/resume`、`session/prompt`、`session/request_permission`、`session/fork` 等 | 每个 agent 一份 `AcpLaunchSpec`（命令、args、env、dialect、认证、模型发现、transcript 导入）；通用适配器 `AcpStructuredSessionAdapter` | 各 agent 自有命名空间 |

ACP 覆盖的 22 个 launch spec：grok、opencode、opencode2、omp、antigravity、copilot、kimi、cursor、hermes、kiro、goose、auggie、kilo、mimo、gemini、droid、qwen-code、cline、devin、codebuddy、dsh、qoder-cn（[src/main/acp/launch/acp-launch-registry.ts:179](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L179)）。协议差异不靠 if-else，而是每家一个 dialect 文件（`src/main/acp/acp-dialects/*-dialect.ts`），例如 OpenCode 1.x 无法回答 ACP 问题，于是 spec 里直接用环境变量关掉 question tool（同文件 [L100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L100)）。

Claude 与 Codex 的定义对照（[src/main/claude/structured/claude-structured-agent-definition.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/claude-structured-agent-definition.ts#L7)、[src/main/codex/structured/launch/codex-structured-agent-definition.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-agent-definition.ts#L6)）：两者都是 `fork: 'checkpoint'`、`steering: 'inject'`、`approvalEnforcement: 'provider'`；差别在 `threadGoal`（Codex 有、Claude 无）与账号目录变量（`CLAUDE_CONFIG_DIR` / `CODEX_HOME`）。

**关键推论**：因为 Claude 的 Chat 模式跑的就是用户机器上同一个 `claude` 可执行文件，只是换成 stream-json 输入输出，它读写的仍是 Claude 自己的会话文件。这正是第 6 节迁移能成立的物理基础（推断：由 `pathToClaudeCodeExecutable` 与 `resume` 选项的用法得出）。

## 3. Agent Session 域模型

### 3.1 实体

| 概念 | 类型与位置 | 要点 |
| --- | --- | --- |
| session record | `AgentSessionRecord`（[src/shared/agent-session/lifecycle/agent-session-record.ts:125](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/agent-session-record.ts#L125)） | Orca 自己的 `sessionId`、执行位置、`provider`、`providerHandleChain`、账号目录、options、`lease` |
| provider handle 链 | `AgentSessionProviderHandleLink[]`（[src/shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle.ts#L1)） | 每个 link 记 transport / agent / nativeId / resumeCursor，来源为 `created / adopted / resumed / forked`；resume 延长链，fork 换根 |
| journal item | `AgentJournalRenderItem`（[src/shared/agent-session/journal/agent-session-journal-types.ts:328](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L328)） | `itemId + revision + sequence`，body 是八种之一 |
| item body | `AgentJournalItemBody`（同文件 [L287](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L287)） | `message / tool-call / diff / approval / question / status / turn / orca card` |
| submission | `AgentJournalSubmission`（同文件 [L368](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L368)） | 用户发送的预写行，`dispatchState` 为 `pending / accepted / rejected / unknown` |
| cursor | `AgentJournalCursor = { epoch, sequence }`（[src/shared/agent-session/journal/agent-session-journal-identity.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-identity.ts#L5)） | 断线续传的位置；epoch 变了就必须重载 |

几个建模细节：

- **turn 是一等公民且只修订不墓碑**：`running` 的 turn 行被修订到终态，`unverifiable` 表示 host 丢了子进程却没观察到退出（[src/shared/agent-session/journal/agent-session-journal-types.ts:278](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L278)）。
- **工具输出有界**：`AgentJournalBoundedPayload` 存 `head + byteLength + digest + truncated`，客户端拿到的是截断头，全量用 `agentSession.item` 另取（同文件 [L44](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L44)）。
- **item 身份按 provider 定制**：Codex 在 resume 时会重编号，所以身份是 `threadId + turnId + ordinal`；Claude fork 时保留 uuid，所以用 `sessionId + uuid`；Orca 自铸的提交用 `clientMessageId`（[src/shared/agent-session/journal/agent-session-journal-identity.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-identity.ts#L31)）。
- **subagent 共用父会话的 journal**：每行都重复携带 producer 身份，缺省即会话根 agent（[src/shared/agent-session/journal/agent-session-journal-types.ts:301](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L301)）。
- **附件**：schema 里有 `agent_session_attachment_claims` 与 `agent_session_attachment_sweeps` 两张表，本机也有 `agent-session-attachments/` 目录；claim 的具体生命周期未细读。

### 3.2 事件溯源还是快照

答案是**以当前态为准的修订存储，外加一条只为“续传”存在的变更日志**。

- `journal_items` 主键 `(session_id, epoch, item_id)`，带 `revision / sequence / sequence_index / owner_fence`，正文在 `payload_json`，另有大量为查询而拆出的列（kind、turn_id、lifecycle_state、prompt 等）（[src/main/native-chat/agent-session-journal/database/journal-domain-schema-001.ts:93](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-domain-schema-001.ts#L93)）。
- `journal_events` 每个 sequence 一行，`changes_json` **只存身份不存正文**，读者要正文就去读当前行（[src/main/native-chat/agent-session-journal/journal-domain-schema.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/journal-domain-schema.ts#L6)）：

```ts
export type JournalDomainEventChanges = {
  items: { itemId: string; revision: number; sequence: number; sequenceIndex: number }[]
  submissions: string[]
  cards: string[]
  removedItemIds?: string[]
}
```

- 这条日志是有界的：保留最近 4096 个 sequence、24 小时，单条超过 16 KB 就写空并把 `retained_sequence` 推到当前位置（[src/main/native-chat/agent-session-journal/journal-sql-event-tail.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/journal-sql-event-tail.ts#L6)）。游标落在保留范围之外的客户端收到 `cursor_compacted` 之类的 reset，整页重载（[src/shared/agent-session/journal/agent-session-journal-types.ts:446](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L446)）。

所以它既不能靠重放事件重建历史，也不是整会话快照；更准确的说法是“CRDT 风格的收敛式状态发布”：线上批次携带的是带游标的**当前归约态而非 delta**，重复批次也会收敛（[src/shared/agent-session/agent-session-wire.ts:147](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/agent-session-wire.ts#L147)）。

### 3.3 `agent-session-domain.db` 的 schema 与写入路径

文件名来自 [src/main/native-chat/agent-session-journal/database/journal-host-database.ts:24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-host-database.ts#L24)。一个库里放了两类数据：

| 表 | 用途 |
| --- | --- |
| `agent_session_records` | session record 整体存 `record_json`；生成列 `adopted_native_id` 取 handle 链末端的 nativeId 并建索引，用于“这个 CLI 会话是否已被某个 chat 接管” |
| `agent_session_operations`、`agent_session_command_receipts` | 操作账本与命令回执，主键 `(operation_id, caller_key)` 加 fingerprint，支撑客户端重试的幂等 |
| `agent_session_retired_claim_keys` | 退役的 claim key（见 4.1） |
| `agent_session_tabs` | chat tab 与 session 的对应及位置 |
| `journal_chat_state` | 每会话的 epoch、`last_sequence`、`retained_sequence`、`highest_fence`、队列修订号 |
| `journal_items`、`journal_item_tombstones`、`journal_removed_turns`、`journal_item_aliases` | 条目当前态、删除墓碑、被 rewind 移除的 turn、provider item id 到 journal item 的别名 |
| `journal_submission_attempts`、`journal_send_receipts` | 发送的预写行（含 `dispatch_state`、`dispatch_fence`）与“我的发送落地了吗”的持久回执 |
| `journal_events` | 续传用变更日志 |
| `journal_queue_cards`、`journal_edit_leases` | 排队消息卡片与多端编辑租约 |
| `journal_text_tail` | 流式文本的追加尾（不在 001 schema 内，单独建表） |

以上均见 [src/main/native-chat/agent-session-journal/database/journal-domain-schema-001.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-domain-schema-001.ts#L5)。

写入路径上已核实的几环：

1. 适配器的 translator 不直接碰数据库，而是写 `StructuredAgentSessionEventSink`；sink 的接纳结果带背压语义 `accepted` 或 `backpressure / failed / closed`（[src/main/native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/journal-ingress/structured-agent-session-event-sink.ts#L41)）。
2. 数据库只有一个写者且在 worker 上：运行时“拥有 worker，从不持有可写连接或保留的会话投影”（[src/main/native-chat/agent-session-journal/database/journal-sql-database.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-sql-database.ts#L22)）；读走独立的 reader pool。
3. 打开时的 pragma：WAL、`synchronous = NORMAL`、`checkpoint_fullfsync = ON`、增量 auto-vacuum；若库的 `user_version` 比本构建新，则降级为只读打开而不是报错（[src/main/native-chat/agent-session-journal/database/journal-domain-database.ts:131](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-domain-database.ts#L131)）。
4. WAL checkpoint 由另一个 worker 线程做 PASSIVE，写线程只负责测量与截断超大 WAL（[src/main/native-chat/agent-session-journal/database/journal-checkpoint-owner.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-checkpoint-owner.ts#L15)）。
5. 首次创建时从旧库 `agent-session-journal.db` 导入：先在临时目录建 `snapshot.db`，导完后用 `linkSync` 原子发布，EEXIST 说明别的初始化者先到，直接认它的结果（同 [journal-domain-database.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-domain-database.ts#L31)）。

`journal_text_tail` 是对“流式文本反复整行重写”的优化：把增长文本按段追加，并用两个触发器保证任何构建一旦重写或删除 `journal_items` 的对应行，tail 就被清掉，不会出现陈旧 tail 重新拼接（[src/main/native-chat/agent-session-journal/database/journal-text-tail-schema.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-journal/database/journal-text-tail-schema.ts#L6)）。

## 4. authority、runtime、recovery 三个概念

### 4.1 authority：谁有权写

**lease** 是 record 上的一段（[src/shared/agent-session/lifecycle/agent-session-record.ts:97](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/agent-session-record.ts#L97)）：

```ts
export type AgentSessionLease = {
  runtimeFence: number              // 持久单调整数，只有 acquisition CAS 与已证实的驱逐能推进
  ownerProcess: AgentSessionProcessIdentity | null   // hostId / pid / 启动时间 / spawnToken / runtime
  reservedSpawnToken: string | null // 进程出现之前就预留，之后与子进程环境比对
  leaseDeadlineAt: number
  lastRenewedAt: number
  claimKeyId: string
  claimStatus: 'reserved' | 'live' | 'conflicted' | 'released'
  unreconciled: boolean             // 载入后到 host 裁决前为 true，期间不授予任何写者
  deathEvidence: AgentSessionDeathEvidence | null
  // 其余字段略
}
```

取得写权的顺序是“先预留，后起进程，再证明”：读出预留的 fence 与 spawnToken → 断言没有终端写者 → `adapter.acquire` → `onSpawned` 回调里**在握手之前**就把进程身份提交入库（进程起到一半崩了也留得下可恢复的 owner）→ `proveOwner`（[src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition.ts:37](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition.ts#L37)）。此后每个发往 adapter 的操作都带 fence，journal 行也记 `owner_fence`，旧 owner 的迟到写入可以被识别。

**`agent-session-authority.key`** 是 32 字节随机数，以 `wx` 模式、权限 `0600` 创建；文件损坏时宁可拒绝授权也不替换，因为换钥会让仍存活的归属无法比对（[src/main/runtime/agent-session/ownership/agent-session-claim-identity.ts:143](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/agent-session-claim-identity.ts#L143)）。它用于给执行 claim 做 HMAC-SHA256（同文件 [L101](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/agent-session-claim-identity.ts#L101)）：

- `identityDigest` = HMAC(域 id、执行命名空间的 machine / principal / container / providerRoot、agent、provider session 的 key 与 id)
- `worktreeScopeDigest` = HMAC(域 id、命名空间、规范化 worktree id)
- `keyId` = 密钥 sha256 的前 22 个 base64url 字符

claim 在为“可 resume 的 TUI agent 会话”确保唯一归属时签出（[src/main/runtime/session-construction/agent-session/get-agent-session-execution-namespace.ts:157](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-construction/agent-session/get-agent-session-execution-namespace.ts#L157)），对应的 owner binding 上带 `ptyId` 与 surface（[src/shared/agent-session/lifecycle/operations/agent-session-host-authority.ts:79](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/operations/agent-session-host-authority.ts#L79)）。退役的 key 保留 30 天可验证，避免轮换把还在跑的 agent 搁浅（[src/main/runtime/agent-session/ownership/agent-session-claim-key-retention.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/agent-session-claim-key-retention.ts#L6)）。用 HMAC 而不是明文比较，是为了让不同进程或宿主之间能比对“是不是同一个会话”而不必交换原始会话标识（推断）。

### 4.2 runtime：一次 Orca 进程的生命

`agent-session-runtimes/<runtime>.json` 每个运行时一个文件，记录 `startedAt` 与可选的 `end { trigger: quit | update, at }`；最多保留 16 份。规则写在文件头：**只有“有开始没有结束”才推定为崩溃**，记录缺失或不可读则原因未知；紧挨着系统开机之前的 quit 被视为操作系统重启所致（[src/main/runtime/agent-session/records/agent-session-runtime-end-record.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/records/agent-session-runtime-end-record.ts#L1)）。owner 进程身份里带 `runtime` 字段，于是下次启动能回答“这个 agent 是哪次运行起的、那次运行是怎么结束的”。

### 4.3 recovery：重启后的续跑提议

`agent-session-recovery.json` 是 `AgentSessionRecoveryCapsule`：按会话持久化的“重启提议”，列出不会消耗提议（[src/main/runtime/agent-session/records/agent-session-recovery-capsule.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/records/agent-session-recovery-capsule.ts#L36)）。每个提议是一枚 `AgentSessionResumeMarker`（[src/shared/agent-session/lifecycle/resume/agent-session-resume-marker.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/resume/agent-session-resume-marker.ts#L38)）：teardown 时正在进行的工作（一个 turn 或一条尚未成为 turn 的发送）、触发原因（teardown 时记录的 `quit / update`，或下次启动从 journal 读回的 `crash`，[同文件 L19](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/resume/agent-session-resume-marker.ts#L19)）、provider handle 的根、`teardownId`、当时的 journal 游标。

为什么不直接看 journal 里的 running 行？文件头的解释是：持久化的 running 行可能“复活并不存在的工作”，所以要在 teardown 时对活动状态做一次性捕获（同文件 [L1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/resume/agent-session-resume-marker.ts#L1)）。`exitUnproven` 的崩溃切口只能由人来续，Orca 不会自动续。另一个文件 `agent-session-recovery-automatic.json` 是自动续跑的台账（[src/main/runtime/agent-session/records/agent-session-recovery-automatic-ledger.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/records/agent-session-recovery-automatic-ledger.ts#L14)），其判定规则未细读。

与之并行的还有“让 agent 活过应用重启”的机制：Claude 的连接参数里有 `relayChatKey`，注释是让 agent 尽可能跑在 terminal daemon 之下以便熬过重启，退出时连接可被标记为 `handedOff`（[src/main/claude/claude-stream-json-connection.ts:54](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/claude-stream-json-connection.ts#L54)）。`src/main/provider-relay/` 整个目录属于这条线，本页未展开。

## 5. 流式渲染与交互建模

### 5.1 从协议事件到屏幕

```mermaid
sequenceDiagram
  participant U as Chat UI
  participant RPC as agentSession RPC
  participant H as Session Host
  participant J as SQL journal
  participant AD as Adapter
  participant P as Provider 进程
  U->>RPC: agentSession.send 带 clientMessageId
  RPC->>H: 变更入队
  H->>J: 预写 submission 行 dispatchState 为 pending
  H->>AD: dispatch 带 fence
  AD->>P: 写入用户消息
  P-->>AD: 流式增量与工具事件
  AD->>AD: 60ms 合并为全文快照
  AD->>J: 经 event sink 追加或修订 item
  J-->>H: 已提交的行
  H-->>RPC: batch 帧 携带当前态 item 与 cursor
  RPC-->>U: 批次 若协商 textAppend 则回复只发新增文本
  U->>U: reducer 合并后进虚拟列表
```

逐环说明：

- **通道**。renderer 不为 chat 另开专用 IPC，而是复用“runtime RPC”：本机目标走 `window.api.runtime.subscribe`，底层是 `ipcRenderer.invoke('runtime:subscribe', …)`；远端目标走环境订阅（[src/renderer/src/runtime/rpc/subscriptions/runtime-rpc-subscribe.ts:28](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/runtime/rpc/subscriptions/runtime-rpc-subscribe.ts#L28)、[src/preload/api/runtime/runtime-bridge.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/preload/api/runtime/runtime-bridge.ts#L39)）。同一个方法名同一套参数，本机、SSH 远端、手机都一样。
- **token 合并**。`AGENT_SESSION_DELTA_COALESCE_MS = 60`：把 token delta 合并成文本**快照**再落库与下发，并在任何生命周期事件之前先 flush，保证完成行或审批行不会越过它前面的文本；单流上限 16 MiB、总量 32 MiB、最多 256 条流（[src/main/native-chat/agent-session-wire/publication/subscribers/agent-session-delta-coalescer.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/publication/subscribers/agent-session-delta-coalescer.ts#L4)）。
- **订阅帧**。`AgentSessionSubscribeEvent` 四种：`snapshot`（开场页）、`batch`（增量批）、`reset`（游标失效，附带一页有界尾部）、`end`（[src/shared/agent-session/agent-session-wire.ts:155](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/agent-session-wire.ts#L155)）。短暂状态（turn activity、context usage、prompt suggestion）搭在 batch 上但不产生 journal 行。
- **线上再压一层**。快照式发布对长回复很浪费，于是有 `textAppend` 能力协商：增长中的回复（协商了 `toolOutputAppend` 时还包括运行中工具的输出头）只发 `{ from, text }`，接收端用自己持有的 base 还原（[src/shared/agent-session/view/live-read/agent-session-text-append.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/live-read/agent-session-text-append.ts#L20)）。base 按 item 记，每个订阅同时最多保留 8 个（只协商了回复追加，与已发布的旧读端淘汰阈值一致）或 16 个（含工具输出追加），超出淘汰最旧的（同文件 [L72](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/live-read/agent-session-text-append.ts#L72)、[L162](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/live-read/agent-session-text-append.ts#L162)）。订阅方法据 `capabilities.textAppend` 决定是否包这一层（[src/main/runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-subscribe-method.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-subscribe-method.ts#L31)）。
- **订阅只读**。注释写明“流只读，不会让 agent 保活，也不会启动 agent”（同文件 [L36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-subscribe-method.ts#L36)）。
- **客户端归约**。`reduceStructuredAgentSession` 位于 shared（[src/shared/agent-session/view/live-read/structured-agent-session-reducer.ts:152](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/live-read/structured-agent-session-reducer.ts#L152)），desktop 与 mobile 共用。
- **长对话**。分页：桌面首开 75 行、默认页 40 行、上限 200 行，方向为 `tail / before / after`（[src/shared/agent-session/agent-session-wire.ts:59](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/agent-session-wire.ts#L59)）；内存保留有上限（`trimStructuredAgentSessionHistory`，[src/shared/agent-session/view/live-read/structured-agent-session-history-retention.ts:11](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/live-read/structured-agent-session-history-retention.ts#L11)）；渲染用 `@tanstack/react-virtual`，按行 overscan 6，内容增长时保留已测量的偏移以守住底部锚点（[src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/native-chat/viewport/virtualization/use-native-chat-transcript-window.ts#L33)）。
- **移动端帧有界**：`clientKind === 'mobile'` 时强制 `boundedFrames`（订阅方法 [L102](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/structured-sessions/subscriptions/structured-agent-session-subscribe-method.ts#L102)）。

### 5.2 权限、提问与 plan 模式

审批与提问都是 journal 里的普通 item，带一份 `resolution`（[src/shared/agent-session/journal/agent-session-journal-types.ts:129](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L129)）：

```ts
export type AgentJournalResolution = {
  state: 'pending' | 'resolved' | 'cancelled'
  selectedOptionId: string | null
  answers?: AgentSessionQuestionAnswer[]
  feedback?: string            // 拒绝时附带的话，作为理由送达 agent
  resolvedBy: string | null    // 应答者的客户端身份，用于“在某设备上已回答”
  resolvedAt: number | null
}
```

- **选项语义归一**：各家的按钮被映射到 `allow_once / allow_always / reject_once / reject_always` 四种 intent，由了解自家选项的 adapter 设定（同文件 [L145](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L145)）。
- **多端竞答靠 CAS**：注释明确用 compare-and-set 保证竞争的客户端不会两次触发 provider 回调（同文件 [L128](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-types.ts#L128)）。adapter 的契约是“认领活回调 → 构造应答 → 提交 journal CAS → 再回答 provider；构造不出的应答在提交前拒绝”（[src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts:295](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L295)）。请求带 `expectedRevision`；丢了回包的重试若与已落定的选择一致，则直接当作成功返回（[src/main/native-chat/agent-session-wire/operations/structured-agent-session-turns-prompt.ts:130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/operations/structured-agent-session-turns-prompt.ts#L130)）。
- **Claude 的映射**：SDK 的 `canUseTool` 回调进入 `ClaudePromptRegistry`；工具名是 `AskUserQuestion` 且带 questions 的归为 `question`，其余为 `approval`（[src/main/claude/structured/permissions/claude-prompt-registry.ts:84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/permissions/claude-prompt-registry.ts#L84)）。回调归属是会话本地内存态，不从 transcript 重建。
- **plan 模式**：审批 item 可带 `subject`，其中 `kind: 'plan'` 携带计划全文与文件路径（[src/shared/agent-session/journal/agent-session-journal-approval-subject.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/journal/agent-session-journal-approval-subject.ts#L8)）。Claude 在 `ExitPlanMode` 被批准后自己仍停在 plan，需要 Orca 主动 `setPermissionMode` 把它带出来，而且这个请求写在 allow 之前且不等待，失败也不拖住批准（[src/main/claude/structured/permissions/claude-plan-approval-mode.ts:66](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/permissions/claude-plan-approval-mode.ts#L66)）。`ExitPlanMode` 到 plan subject 的具体转换位于 `claude-permission-presentation.ts`，只看到入口判断，属推断。
- **审批由谁执行**：能力位 `approvalEnforcement` 区分 `provider`（agent 按启动时的权限设置自行执行）与 `orca`（Orca 按会话设置回答发出的请求）；注释特意提醒这不是沙箱（[src/shared/agent-session/capabilities/agent-session-capabilities.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/capabilities/agent-session-capabilities.ts#L29)）。

**与 mobile 共用**：桌面与手机调用的是同两个方法 `agentSession.respondToApproval` 与 `agentSession.respondToQuestion`（[src/main/runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-prompt-response.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/structured-sessions/conversation/structured-agent-session-prompt-response.ts#L17)）；手机端的应答 hook 直接 import shared 的 journal 类型、答案编解码与 reducer 状态（[mobile/src/session/native-chat/input/prompts/use-mobile-structured-prompt-responses.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/session/native-chat/input/prompts/use-mobile-structured-prompt-responses.ts#L3)）。差异只在协商：旧 host 要求把问题答案打包进 `optionId`，新 host 接受结构化 `answers`。

## 6. Chat ↔ Terminal 迁移（重点）

入口是 tab 右键菜单的同一个组件：当前是 chat tab 就给“Continue in terminal”，是终端 tab 就给“Continue in chat”（[src/renderer/src/components/tab-bar/session-actions/TabSessionSurfaceSwitchMenuItems.tsx:12](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/TabSessionSurfaceSwitchMenuItems.tsx#L12)，文案见 [src/renderer/src/components/right-sidebar/ai-vault/session-list/AiVaultSessionSurfaceSwitchMenuItems.tsx:43](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/right-sidebar/ai-vault/session-list/AiVaultSessionSurfaceSwitchMenuItems.tsx#L43)）。两个方向的语义不同：

| 方向 | 语义 | 会话标识 | 源端命运 | 支持的 agent |
| --- | --- | --- | --- | --- |
| Terminal → Chat | adoption 接管 | **沿用**同一个 native session id | 默认关闭终端；宿主必须查不到“被证实仍在运行”的 CLI 写者才放行 | 13 个：antigravity、claude、codex、copilot、droid、dsh、grok、hermes、kimi、omp、opencode、opencode2、pi（opencode2 chat 也可接管 opencode 行） |
| Chat → Terminal | fork 复制 | **新的** conversation id | 源 chat 保留 | 7 个：claude、codex、grok、pi 用自家 fork 参数；opencode、opencode2、omp 通过 chat 侧 ACP fork |

Chat 侧除了 tab 右键菜单，pane 工具栏上还有一个“Resume in New CLI”按钮，同样调用 `runNativeChatCliFork`（[src/renderer/src/components/native-chat/pane/actions/NativeChatResumeInCliButton.tsx:103](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/native-chat/pane/actions/NativeChatResumeInCliButton.tsx#L103)）。

支持列表分别见 [src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts#L8) 与 [src/shared/agent-launch/startup/agent-resume-argv.ts:96](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L96)。不对称的原因写在后者的注释里：CLI fork 产生新的 conversation id，于是 chat 与终端不可能写同一个会话。

### 6.1 Terminal → Chat：接管

```mermaid
sequenceDiagram
  participant U as 用户
  participant R as Renderer 编排
  participant T as 终端 tab 与 PTY
  participant H as Session Host
  participant AD as Adapter
  U->>R: Continue in chat
  R->>R: 探测 pane 判定 keep close ask
  R->>R: 先开占位 chat tab 放在终端 tab 之后
  R->>T: 关闭终端 并对每个 pane 发 terminal.wait exit
  T-->>R: 等待落定 退出或超时都放行
  R->>H: agentSession.create 带 resumeFrom.providerSessionId
  H->>H: 检查该 native 会话未被别的 chat 持有
  H->>H: 扫描 CLI 写者 被证实仍在运行则拒绝
  H->>H: 定位原 transcript 并钉住其账号目录
  H->>H: handle 链以 adopted 起头并预留 lease
  H->>AD: acquire 前再查一次终端写者
  AD->>AD: 用 resume 或 session load 打开原会话
  AD-->>H: 进程身份与已证明的 handle
  H-->>R: chat 就绪 历史来自 agent 自己的 transcript
```

要点：

1. **关还是留**由探测决定：只有 host 证明该 pane 的 shell 已经什么都没在跑才是 `keep`；前台跑着别的东西（编辑器、dev server、不共享会话的另一个 agent）则先 `ask`；其余情况一律 `close`，包括跑着本会话的 agent，以及拿不到证明的情况（注释说明 CLI 在首个 hook 之前没有状态行）（[src/shared/agent-session/view/cli-chat-resume-close-verdict.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/cli-chat-resume-close-verdict.ts#L12)）。
2. **宿主能力门槛**：host 必须声明“resume history”能力，copilot 还要额外的 copilot resume 能力（[src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/view/structured-agent-cli-conversation-adoption.ts#L34)）。
3. **顺序是“先亮 chat，后关终端，再真正 create”**：chat tab 先以占位形式出现在终端 tab 之后（`afterTabId`），create 被 `createAfter` promise 闸住，终端关闭落定后才放行；期间用户关掉占位 chat 就等于取消（[src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts:195](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L195)、[L240](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L240)、[L272](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L272)）。30 秒超时只覆盖“host 对每个 pane 给出答复”之前的准备阶段；之后用户确认与退出等待各有自己的上限（同文件 [L124](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L124)、[L245](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L245)）。若该会话已被另一个 chat 持有，renderer 直接把那个 chat 亮出来，不再新建（同文件 [L229](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L229)）。
4. **renderer 的“等退出”不是证明**：关闭前先用 `terminal.resolvePane` 核对每个 pane 的 ptyId 与 incarnationId 没变；关闭时对每个 pane 发 `terminal.wait { for: 'exit', timeoutMs: 30_000 }`，用 `Promise.allSettled` 汇总，注释明说“任何落定的等待都放行，仍占着会话的终端由 create 自己的写者检查拒绝”（[src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-close-terminal.ts:135](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-close-terminal.ts#L135)）。所以“先证明终端写者已退出”的证明点在 host，不在 renderer。
5. **不关终端的分支**（agent 已自行退出）会把 `cliSource { workspaceId, paneKey }` 一并交给 host 作为证据（[cli-chat-resume-run.ts:176](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/cli-chat-resume-run.ts#L176)）；host 只对本机非 SSH、非 WSL 的 pane 判为 `native-local`，其余为 `unsupported`（[src/main/runtime/session-tabs/chat/structured-session-cli-writer-host.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-cli-writer-host.ts#L16)）。
6. **host 侧 create 的闸门顺序**（`resolveStructuredAgentSessionCreateIntent`，[src/main/runtime/session-tabs/chat/structured-session-create-support.ts:87](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L87)）：
   - 单持有者：一个 native 会话最多被一个 chat 持有（[src/main/runtime/agent-session/ownership/structured-agent-session-create-adoption.ts:99](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/structured-agent-session-create-adoption.ts#L99)）。冲突时也先跑一遍终端写者检查再抛冲突，注释理由是防止 chat 的首次发送变成第二个写者（[structured-session-create-support.ts:100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L100)）。
   - 能力：没有注册 transcript importer 的 agent 直接 `hostUnsupported`（同文件 [L159](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L159)）。
   - 幂等：同一 `callerKey + clientOperationId` 已提交过的接管直接重放结果（同文件 [L179](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L179)）。
   - 写者检查：`assertStructuredAdoptionTerminalWritersExited`（同文件 [L190](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L190)）。它扫描 agent 状态行里指向同一会话的 CLI，最多 8 路并发探测，只有**被证实仍在运行**的进程才拒绝（`conversationHeldElsewhere`），已退出与无法验证的都放行；调用方即将关闭的、归 pane 所有的进程不算别的写者，但 tmux 之类寿命长于 pane 的拓扑，关 pane 不算释放（[src/main/runtime/agent-session/lifecycle/structured-agent-cli-writers.ts:19](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/lifecycle/structured-agent-cli-writers.ts#L19)）。
   - 定位原会话：`resolveStructuredAgentSessionAdoptionForCreate` 找到 transcript，账号目录钉为 transcript 实际所在的那个而非当前选中账号；Codex 额外做 adoption 准备；标题从 Session History 取（2 秒超时，失败不阻塞）；保存在 workspace 子目录的会话在该子目录启动。找不到或读不了 transcript 即拒绝，原因 `transcriptUnreadable`（钉账号目录见 [structured-session-create-support.ts:200](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-create-support.ts#L200)，其余见 [structured-agent-session-create-adoption.ts:116](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/structured-agent-session-create-adoption.ts#L116)）。
7. **起进程前再查一次**：`acquireOwner` 在预留 fence 之后、spawn 之前调用 `assertNoTerminalWriter`，失败原因是 `conversationOpenInTerminal`（[src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition.ts:59](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition.ts#L59)）。对可接管 agent 的 chat，这一检查不限于首次接管，以后每次 acquire 都会按 handle 链头的会话 id 重查（[structured-session-cli-writer-host.ts:79](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/session-tabs/chat/structured-session-cli-writer-host.ts#L79)）。
8. **接管的落点是 handle 链**：`adopt.providerHandle` 的 `nativeId` 取 CLI 的 session id（Pi 这类以文件为身份的取 transcript 路径）（[structured-agent-session-create-adoption.ts:183](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/ownership/structured-agent-session-create-adoption.ts#L183)）。
9. **真正续上上下文的是 agent 自己**：Claude 若 transcript 存在就传 `resume: providerSessionId`，否则传 `sessionId`，注释直说 `--resume` 没有 transcript 会失败、`--session-id` 遇到已存在的会冲突（[src/main/claude/structured/launch/claude-structured-launch-resolution.ts:185](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/launch/claude-structured-launch-resolution.ts#L185)、[L273](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/launch/claude-structured-launch-resolution.ts#L273)）。Codex 对应 `thread/resume`，ACP 按 agent 能力选 `session/load` 或 `session/resume`（[src/main/acp/protocol/acp-session-setup.ts:161](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/protocol/acp-session-setup.ts#L161)）。
10. **历史怎么进 chat**：每个可接管的 agent 都必须注册 transcript importer（`src/main/native-chat/agent-session-journal/history-import/` 下按 agent 分文件），把原生 transcript 转成 journal item。导入的触发时机与增量策略未细读，属推断。

### 6.2 Chat → Terminal：fork

**请求怎么到 main**。renderer 发出的是 `{ sourceChat: { sessionId, workspaceId }, executionHostId, fork: true }`：本机走 IPC `aiVault:prepareSessionResume`，配对的远端走 RPC `aiVault.prepareSessionResume`，超时 90 秒；不声明 chat fork 能力的旧版对端退回旧的“先列会话再 fork”路径（[src/renderer/src/lib/agent-session/resume/cli-fork/native-chat-cli-fork-preparation.ts:85](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/agent-session/resume/cli-fork/native-chat-cli-fork-preparation.ts#L85)、[L107](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/agent-session/resume/cli-fork/native-chat-cli-fork-preparation.ts#L107)）。

**main 侧 handler**。IPC 版 `prepareAiVaultSessionResume` 先按执行宿主分流：`runtime` 宿主整体转发给该运行时；参数里带 `sourceChat` 时重新做 schema 校验，SSH 宿主直接拒绝（“This chat cannot be copied on this host.”），然后确保结构化会话 host 已安装，再调 `prepareStructuredChatCliFork`（[src/main/ipc/ai-vault/ai-vault-resume.ts:55](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/ai-vault/ai-vault-resume.ts#L55)）。RPC 版在 `sourceChat` 分支做同样的事（[src/main/runtime/rpc/methods/history/ai-vault.ts:158](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/history/ai-vault.ts#L158)）。两者传入的 `prepare` 回调是 AI Vault 的 resume 准备函数，实际只对 Codex 起作用：处理账号目录，并为 fork 预先准备启动 home（[src/main/codex/history/resume/codex-ai-vault-session-resume.ts:60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/history/resume/codex-ai-vault-session-resume.ts#L60)）。

**`prepareStructuredChatCliFork` 的步骤**（[src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts:51](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L51)）：

1. 前置检查（同文件 [L62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L62)）：host 上能写到这条 record，且 workspace 与请求一致；chat 在本机、不在 WSL；agent 属于 AI Vault 且支持 fork；Codex 必须有路径型账号目录，否则 fork 会悄悄用默认账号。
2. **刚 rewind 过且还没发新消息的 chat 被拒绝**：终端 resume 没法在 rewind 的切口处截断，会把撤销的 turn 带回来（同文件 [L77](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L77)）。
3. cwd 取 record 钉住的启动目录，否则取 workspace 路径，必须是本机绝对路径（同文件 [L97](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L97)）。provider session id 由 handle 链头算出，然后确认 journal 里确有已保存的内容；`savedContent` 为 `uncertain` 时提示等 agent 回复后再试（同文件 [L104](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L104)、[L27](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L27)）。
4. 任何异步步骤之后、复制或准备之前都调用 `requireCurrent()`：record 的位置与 handle 链头 `linkId` 都没变才继续，防止准备期间 chat 被移走或已经 fork 到别的会话（同文件 [L84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L84)）。
5. 分两条路：
   - **经 chat 复制**（opencode / opencode2 / omp）：调 adapter 的 `copyConversation`（ACP `session/fork`）造出副本，终端再 resume 这个副本（同文件 [L109](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L109)）。副本必须有新 id，且这个 id 不能已归属任何 chat，否则拒绝；omp 还必须返回文件路径（[src/main/ai-vault/structured-sessions/structured-chat-conversation-copy.ts:59](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-conversation-copy.ts#L59)）。
   - **agent 自家 fork 参数**：定位原 transcript 文件（经 importer 的 `findTranscript`；Pi 直接用 handle 里的路径，并校验文件头的会话 id），校验它是非空普通文件，再以 `fork: true` 调 `prepare`；若 Codex 被换到另一账号 home，按 rollout 相对路径重新定位文件并再校验一次。最后把 `cliForkSource`（agent、会话 id、文件路径、cwd、codexHome、平台）交回 renderer（同文件 [L130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L130)、[L171](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/structured-sessions/structured-chat-cli-fork.ts#L171)）。
6. renderer 用 fork argv 开新终端 tab：

```ts
const FORK_ARGV = {
  claude: ({ id }) => ['claude', '--resume', id, '--fork-session'],
  codex: ({ id }) => ['codex', 'fork', id],
  grok: ({ id }) => ['grok', '--resume', id, '--fork-session'],
  pi: ({ transcriptPath }) => (transcriptPath ? ['pi', '--fork', transcriptPath] : null)
}
```

7. renderer 记住“这个终端 fork 自哪个 chat”：等新 pane 第一次上报 provider session id 时把它与源 chat 绑定（[src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts#L52)）。这样在 fork 还没被保存成独立会话之前，用户再点“Continue in chat”会回到**原来那个 chat**，并把占位 chat 里已敲的草稿搬过去（同文件 [L78](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts#L78)）。

这个方向没有“先证明对方已退出”的前置条件，因为终端拿到的是新 id，不会与 chat 写同一份会话。`runNativeChatCliFork` 全程没有关闭源 chat tab 的动作，注释还特意说明终端接手后再关源 chat 也不会取消它（同文件 [L122](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts#L122)、[L213](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/tab-bar/session-actions/native-chat-cli-fork-run.ts#L213)），因此 Chat→CLI 之后两边各自演进，是分叉而非搬家（推断）。

### 6.3 `claude-conversation-fork-worker` 的真实角色

它是一个独立的 worker thread 入口（构建清单注明“阻塞工作不上 Electron main”，[config/main-blocking-worker-entries.json:3](https://github.com/stablyai/orca/blob/v1.4.301/config/main-blocking-worker-entries.json#L3)），按 `workerData.kind` 分两种模式（[src/main/claude/transcripts/claude-conversation-fork-worker-entry.ts:127](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-conversation-fork-worker-entry.ts#L127)）。

**fork 模式**由 `materializeClaudeConversationTranscript` 拉起（[src/main/claude/transcripts/claude-rewind-transcript.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-rewind-transcript.ts#L23)），做的事（[claude-conversation-fork-worker-entry.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-conversation-fork-worker-entry.ts#L31)）：

1. 流式读入源 `.jsonl`，容忍崩溃撕裂的半行。
2. 截断点：给了 `checkpoint` 就用 `claudeConversationForkBoundary` 在条目里算出，否则用调用方给的 `throughEntryId`。
3. 调 SDK 的 `forkSession(sourceSessionId, { upToMessageId, title?, sessionStore })`，其中 `sessionStore` 是**内存实现**：`load` 返回刚读入的条目，`append` 拦截 SDK 要写出的条目。
4. 在 `append` 里算出 `resumeCursor`（最后一条 assistant 或 user 的 uuid）与 `coverage`（已覆盖的对话条目 uuid，加上 compact 边界的新 uuid，供后续追赶时不重复绘制）。没有 `resumeCursor` 就不发布、返回 null。
5. 发布为目标目录下的 `<新 sessionId>.jsonl`：临时文件以 `wx`、`0600` 打开，逐条写入后 fsync，再 `renameDurable` 改名；失败则删除临时文件（[src/main/claude/transcripts/claude-conversation-transcript-publication.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-conversation-transcript-publication.ts#L5)）。

**recover 模式**服务于 Claude transcript 追赶：worker 只读主链（排除 sidechain 与子 agent 行），每 128 行发一批，等主线程确认后再发下一批（[claude-conversation-fork-worker-entry.ts:96](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-conversation-fork-worker-entry.ts#L96)，调用方 [src/main/claude/transcripts/claude-transcript-recovery.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-transcript-recovery.ts#L12)）。

fork 模式的调用方有两个：

- `copyClaudeConversation`，即 Claude adapter 的 `copyConversation`（[src/main/claude/structured/claude-structured-session-adapter.ts:171](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/structured/claude-structured-session-adapter.ts#L171)），服务于 chat 内“从某条回复处 fork 出新 chat”。它从 checkpoint 取源会话 id，在目标账号、所有已知账号与系统默认 home 里依次找源文件，副本写进目标账号 `projects/` 下的同名项目目录，整体 60 秒超时（[src/main/claude/transcripts/claude-conversation-copy.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-conversation-copy.ts#L9)）。
- rewind：`materializeClaudeRewindTranscript` 在有 `throughEntryId` 时才起 worker，物化截断后的新会话；没有就直接标记已物化（[src/main/claude/transcripts/claude-rewind-transcript.ts:103](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-rewind-transcript.ts#L103)，调用方 [src/main/claude/transcripts/claude-rewind-fork.ts:120](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/transcripts/claude-rewind-fork.ts#L120)）。

Claude 不在 `FORKS_THROUGH_CHAT` 里，所以它的 Chat→CLI 走 6.2 的“自家 fork 参数”分支，即 `claude --resume <id> --fork-session`，不经过这个 worker（[src/shared/agent-launch/startup/agent-resume-argv.ts:107](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L107)）。

## 7. 模型目录、文本生成、语音、内嵌可视化

- **模型目录**：`agent-model-catalog.db` 由 `KeyedJsonRowCache` 承载，一条目录项一行，只写有变化的项，保存合并窗口 500 ms，schema 版本 3，旧的整文件 JSON 只导入一次（[src/main/native-chat/agent-model-catalog/agent-model-catalog-persistence.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-model-catalog/agent-model-catalog-persistence.ts#L17)）。写失败时内存为准。发现方式因 agent 而异：ACP spec 的 `modelDiscovery` 有 `initialize`（从握手结果读）、`command`（跑 CLI 列表命令）、`session`（开一次性会话）三种（[src/main/acp/launch/acp-launch-registry.ts:78](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L78)、[L123](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L123)、[L165](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L165)）；Pi 用 RPC 探针（[src/main/pi/rpc-runtime-metadata.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/rpc-runtime-metadata.ts#L30)）；Claude 有内置兜底列表，Codex 没有。客户端经 `agentSession.modelCatalog` 与 `agentSession.options` 读取，模型与 effort 的选择通过 `agentSession.setOption` 落到 record 的 `options`。
- **文本生成**：adapter 可选的 `generateText` 是“一次全新的独立文本任务，绝不 acquire 也不在 chat 里写 turn”（[src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts:327](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L327)），用于会话命名一类用途；`src/main/text-generation/` 另有面向 commit message 等的生成管线。
- **语音**：`src/main/speech/` 下有 `stt-worker*`、VAD、模型下载等文件，仅看了文件名，未读实现。
- **内嵌可视化**：`Resources/native-chat-visuals` 是一个带 `orca-chat-visuals` skill 的插件，约定 agent 把自包含 HTML 写进 `ORCA_CHAT_SCRATCH_DIR`，由 Orca 在回复里内嵌展示，并限制页面大小与可用 CDN（[Resources/native-chat-visuals/skills/orca-chat-visuals/SKILL.md:1](https://github.com/stablyai/orca/blob/v1.4.301/Resources/native-chat-visuals/skills/orca-chat-visuals/SKILL.md#L1)）。对应 RPC 为 `agentSession.readVisual`。

## 设计取舍与可借鉴点

1. **先做 A 型，再做 B 型**。transcript 视图几乎零风险地给出“同一会话两种看法”，B 型才需要 journal、lease、恢复这一整套重资产。自己做工作台时可以用 A 型验证需求，再决定是否投入 B 型。
2. **不要自己保存“上下文”，让 agent 的会话文件做唯一事实源**。Orca 的迁移从不序列化对话再喂回去（Pi 的 portable 模式除外），而是用 native session id 加 `resume / fork`。Orca 自己的 journal 只是渲染与协作用的投影。代价是每家 agent 都要写 transcript importer 和 resume argv。
3. **“同一会话只能有一个写者”要当作硬约束来设计**。方向不对称（接管要证明对方已死，反向则 fork 出新 id）是这条约束的直接后果，比“允许两边同时开着再想办法合并”稳得多。
4. **适配器只报告事实，不做裁决**。投递结果四态、`unknown` 不自动重发、进程退出区分“只看到根进程退出”“清理已证明退出（Windows 上含 taskkill 的进程树终止报告）”“未能证明”几种结果（[src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition-errors.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/native-chat/agent-session-wire/acquisition/structured-agent-session-acquisition-errors.ts#L12)），这些都把“不确定”显式化了。多 agent 场景里最难排查的问题正是“消息到底发没发出去”。
5. **能力声明启动即校验**。注册表在构造时拒绝“声明了却没实现”的能力，上层 UI 完全按能力位渲染，新增 agent 不需要改 UI 分支。
6. **状态发布用“当前态批次”而非事件流**。重复、乱序、断线都能收敛；续传日志有界，超界就整页重置。文本流的带宽问题另用 `textAppend` 在线上层解决，不污染存储模型。
7. **桌面本机也走 RPC**。renderer 到 main 用的就是给远端与手机用的那套方法，所以“手机上批准一个工具调用”不需要额外协议，只需要 CAS 防双答。
8. **代价也很明显**：`src/main/native-chat` 1377 个文件、`src/shared/agent-session` 432 个文件，其中相当一部分在处理 legacy 迁移、混合版本兼容、崩溃对账。这套严谨性对单机个人工具是否值得，需要按自己的可靠性目标权衡。

## 未核实与待深入

- journal 写线程内部的命令模型（`journal-sql-*` 约几十个文件）、`journal_events` 与 `journal_items` 是否严格同事务提交，未读。
- transcript importer 在接管时的触发时机、是否增量、与 live 事件如何去重（`coverage`、`journal_item_aliases` 应与此相关），未读。
- lease 续租周期、deadline 取值、重启对账（`agent-session-restart-reconciliation.ts`）的裁决表，只看了类型没看逻辑。
- `agent-session-recovery-automatic.json` 台账的自动续跑判定条件未读。
- provider relay（agent 挂在 terminal daemon 下熬过应用重启、重启后 reattach 并重放输出）是一条独立的大线索，本页只引用了一处注释。
- Codex 适配器的事件翻译、共享 app-server 池的租约、`turn/steer` 的语义细节未读；ACP 通用适配器 `AcpStructuredSessionAdapter` 本体未读，只看了 spec 与 dialect 的类型头。
- A 型 chat 的发送路径（`session/terminal/send/`）只确认了存在与“按键步进”策略，未读具体实现。
- 远端执行宿主下的迁移：已确认 Chat→CLI 时 SSH 宿主被 IPC handler 直接拒绝，`runtime` 宿主整体转发给该运行时，再由该运行时按“本机非 WSL”自检（6.2）；Terminal→Chat 只确认了 `cliSource` 证据对 SSH / WSL pane 判为 `unsupported`，远端运行时上的完整接管路径未核实。
- renderer 端 1300 多个 chat 组件基本未读，虚拟化之外的性能手段（markdown 增量解析、mermaid 行高缓存等）只看到文件名。
- 语音与 `src/main/text-generation` 均未读实现。
- 本机用户数据目录只核对了文件名与源码常量一致（`agent-session-domain.db`、`agent-session-authority.key`、`agent-session-recovery.json`、`agent-session-recovery-automatic.json`、`agent-session-runtimes/`、`agent-session-attachments/`、`agent-model-catalog.db`），未读取任何内容。
