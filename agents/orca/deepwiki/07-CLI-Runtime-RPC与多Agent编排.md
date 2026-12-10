# 07 CLI、Runtime RPC 与多 Agent 编排

> 基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。行号均为该 tag 下实际读到的位置；标注“（推断）”的句子没有直接源码证据。

**结论先行**

- `orca` CLI 是一个**薄客户端**：命令用声明式 `CommandSpec` 描述、按 handler group 懒加载分发，几乎所有命令最终都变成一次对桌面进程 runtime 的 RPC 调用（`client.call('orchestration.workerStart', …)`）。CLI 自身不持有业务状态。
- CLI 发现 runtime 靠 userData 目录下的 `orca-runtime.json`（内含 unix socket / named pipe 端点 + 每次启动随机生成的 `authToken`），本地传输是 **unix socket 上的 NDJSON 单请求单响应**；远端（配对的 Orca server）走 WebSocket + E2EE 设备凭据。
- “我是谁”完全靠 **Orca 在启动终端/会话时注入的环境变量**（`ORCA_TERMINAL_HANDLE`、`ORCA_PANE_KEY`、`ORCA_WORKTREE_ID`、`ORCA_AGENT_SESSION_ID`、`ORCA_RUNTIME_SOURCE_*`、`ORCA_CLI_COMMAND`）回传给 runtime，runtime 再用 pane key / 进程 incarnation 复核，而不是信任 CLI 传来的字符串。
- 编排的本体是 **runtime 内的一个 SQLite 邮箱 + 状态机**（`orchestration.db`，核心表 runs / tasks / dispatch_contexts / worker_dispatches / messages / deliveries / mutation_receipts；全库连同联邦、bot、worker dock 等共约 77 张表，schema 版本 55）。Coordinator 与 worker 都只是“会跑 `orca orchestration …` 命令的普通 agent”，协议靠下发的 **preamble 文本 + skill 指南**教会 agent。
- 消息送达有两条物理通道：**终端 worker 写 PTY**（任务 preamble 包成一个 bracketed paste 帧一次写入，等粘贴落定后再单独写 `\r` 提交；原生 Windows 改为写一行 `orca orchestration brief --dispatch <id>` 指针；后续邮件只裸写一行“你有 N 条消息，运行 `orca orchestration check …`”的 pointer，默认 500 ms 后补 `\r`），**chat（structured session）worker 走结构化会话 host 的 send**（preamble / 邮件作为一条 user 消息提交，忙时排队）。回报统一是 worker 执行 `orca orchestration send --type worker_done`。
- 旧的“runtime 内自动 coordinator 循环”（`coordinator-start`）在 CLI 层已退役，现在的模型是“**agent 自己当 coordinator，Orca 负责唤醒**”；并发与嵌套由 skill 文案（约 4 个并行）和 `nestedWorkerMaxDepth`（默认 4）约束，而不是调度器。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| [resources/darwin/bin/orca](https://github.com/stablyai/orca/blob/v1.4.301/resources/darwin/bin/orca) | bash 启动脚本：`ORCA_CLI_COMMAND` handoff、选择 Node 宿主、转入 `out/cli/index.js` |
| [src/cli/index.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/index.ts) / [src/cli/cli-main.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts) | CLI 入口与主流程：解析、help、校验、远端选择、分发、错误输出 |
| [src/cli/specs/](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/index.ts) | 全部命令的 `CommandSpec` 声明（usage / flags / notes） |
| [src/cli/dispatch/](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/handler-group-manifest.ts) | handler group 清单与按 key 懒加载分发 |
| [src/cli/runtime/client.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts) | `RuntimeClient`：本地 / 远端路由、超时、幂等 request id、恢复信息 |
| [src/cli/runtime/connection/](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts) | unix socket NDJSON 传输、restart 等待、runtime source fence、WebSocket 传输 |
| [src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts) | `orca-runtime.json` 的数据结构与路径 |
| [src/main/runtime/rpc/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/dispatcher.ts) | runtime 侧 RPC：transport、鉴权、admission、dispatcher、懒加载 method 组（目录约 1048 个文件） |
| [src/shared/rpc-contract/](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/rpc-contract/orchestration/orchestration-worker-start-params.ts) | 各 RPC method 的 zod 参数 schema（CLI 与 runtime 共用） |
| [src/main/runtime/rpc/methods/orchestration/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts) | `orchestration.*` RPC method 实现（worker-start / send / check / ask / reply…） |
| [src/main/runtime/orchestration/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/orchestration-db.ts) | 编排内核：SQLite schema 与迁移、邮箱投递、worker 生命周期、联邦（跨机）等（约 780 个文件） |
| [src/shared/orchestration/](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-rpc-contract.ts) | mutation 判定、契约版本、超时预算、嵌套深度等共享常量 |
| [skills/](https://github.com/stablyai/orca/blob/v1.4.301/skills/orchestration/SKILL.md) / [skill-stubs/](https://github.com/stablyai/orca/blob/v1.4.301/skill-stubs/orchestration.md) / [skill-guides/](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md) | 安装进 agent 的 discovery stub、stub 模板、随 CLI 版本分发的完整指南 |
| [src/main/skills/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-installation.ts) | skill 安装计划、摘要分类、按 provider 落盘 |
| [src/main/automations/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts) / [src/shared/automations/](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automations/automation-definition.ts) | 定时 / 事件触发自动化的数据模型与调度服务 |
| [src/main/mcp-servers/](https://github.com/stablyai/orca/blob/v1.4.301/src/main/mcp-servers/mcp-host-list.ts) / [src/cli/mcp/](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/mcp/mcp-stdio-bridge.ts) | 宿主级 MCP server 清单、向各 agent 配置文件同步、stdio 桥 |

## 1. 整体组件关系

```mermaid
flowchart LR
  subgraph AgentTerminal["Agent 所在终端或 chat 会话"]
    AG["agent 进程 claude / codex 等"]
    SK["已安装的 skill stub"]
    ENV["注入的环境变量 ORCA_*"]
  end
  subgraph CLI["orca CLI 进程 短生命周期"]
    BIN["bin/orca 启动脚本"]
    MAIN["cli-main 解析与校验"]
    DISP["dispatch 懒加载 handler"]
    RC["RuntimeClient"]
  end
  subgraph Runtime["Orca 桌面主进程 runtime"]
    TR["UnixSocketTransport / WebSocketTransport"]
    ADM["parseAndAuth 与 admission"]
    RD["RpcDispatcher 懒加载 method 组"]
    ORCH["orchestration methods"]
    DB[("orchestration.db SQLite WAL")]
    MAIL["mailbox notification coordinator"]
    PTY["PTY 写入 pointer / preamble"]
    CHAT["structured session host"]
  end
  META[("userData/orca-runtime.json")]

  SK -. "教 agent 用哪些命令" .-> AG
  AG -- "shell 执行 orca ..." --> BIN --> MAIN --> DISP --> RC
  ENV -. "身份证据" .-> RC
  RC -- "读端点与 authToken" --> META
  Runtime -- "启动时写入" --> META
  RC -- "NDJSON 请求" --> TR --> ADM --> RD --> ORCH
  ORCH <--> DB
  ORCH --> MAIL
  ORCH -- "worker-start 下发 preamble" --> PTY
  ORCH -- "worker-start 下发 preamble" --> CHAT
  MAIL --> PTY --> AG
  MAIL --> CHAT --> AG
```

## 2. CLI 架构：声明、解析与分发

### 2.1 启动链

1. `bin/orca`（bash）先做 **session handoff**：如果环境里有绝对路径的 `ORCA_CLI_COMMAND`、它可执行、且不是自己，就 `exec` 过去，并用 `ORCA_CLI_HANDOFF` 标记这一跳防止回环。注释写明了动机——login shell 可能把另一个安装的 launcher 排在 PATH 前面，而会话应该用“启动它的那个 Orca”的 CLI（[resources/darwin/bin/orca:4](https://github.com/stablyai/orca/blob/v1.4.301/resources/darwin/bin/orca#L4)、[:15-22](https://github.com/stablyai/orca/blob/v1.4.301/resources/darwin/bin/orca#L15)）。
2. 之后选择 JS 宿主：`open | serve | profile` 与以 `-` 开头的参数走 `ELECTRON_RUN_AS_NODE=1 Orca`；其余命令优先用打包的 `Helpers/Orca Agents.app` 这个独立 Node 宿主，系统版本不够才回落到 Electron-as-Node（[resources/darwin/bin/orca:51](https://github.com/stablyai/orca/blob/v1.4.301/resources/darwin/bin/orca#L51)、[:95-103](https://github.com/stablyai/orca/blob/v1.4.301/resources/darwin/bin/orca#L95)）。
3. `src/cli/index.ts` 只做一件事：给 `mcp stdio-bridge` 留一条不加载任何命令表的快速路径，其余 `import('./cli-main.js')`（[src/cli/index.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/index.ts#L15)）。`ORCA_CLI_CWD` 可覆盖调用目录，供 SSH 桥把远端调用者目录带过来（[src/cli/index.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/index.ts#L4)）。

### 2.2 命令声明：CommandSpec

每条命令是一个纯数据对象，help、参数校验、`agent-context` 机读 schema 都从它派生：

```ts
// src/cli/discovery/command-spec.ts
export type CommandSpec = {
  path: string[]                 // ['orchestration', 'worker-start']
  aliases?: string[][]
  argumentMode?: 'parsed' | 'passthrough'
  destructive?: boolean          // 拼写纠错不会推荐破坏性命令
  hidden?: boolean
  summary: string
  usage: string
  allowedFlags: string[]
  repeatableFlags?: string[]
  positionalArgs?: string[]
  examples?: string[]
  notes?: string[]
  // caller 类 flag 必须与当前 agent 会话一致；target 类可以指向别的会话
  identityFlagRoles?: Partial<Record<'from' | 'terminal', 'caller' | 'target'>>
}
```

（[src/cli/discovery/command-spec.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/discovery/command-spec.ts#L1)）。所有 spec 在 [src/cli/specs/index.ts:53](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/index.ts#L53) 汇成 `COMMAND_SPECS`。值得注意的是 `notes` 字段被大量当作**写给 agent 的操作须知**使用（例如 `worker-start` 有二十多条 note，[src/cli/specs/orchestration-worker-specs.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration-worker-specs.ts#L40)），`orca agent-context` 会把非 hidden 的 spec 输出成机读 JSON（[src/cli/discovery/agent-context.ts:27](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/discovery/agent-context.ts#L27)）。

### 2.3 主流程与分发

`runCliMain` 的顺序是刻意安排的（[src/cli/cli-main.ts:50](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L50)）：

1. `--version`、`agent-teams-tmux`、`claude-teams` 等特例；单个 `http(s)://` 参数改写为 `open-url`，使 `orca` 可作为 `BROWSER`（[:79-81](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L79)）。
2. `parseArgs` → help 判定 → `validateCommandAndFlags`。**校验先于任何 runtime 连接**，避免“未知命令”被“连不上”掩盖（[:113-114](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L113)）。
3. 身份整理：共享工具进程用 session tool token 向本机 runtime 换回会话身份（[:124-129](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L124)）；丢弃“别的 Orca 实例发的 `ORCA_TERMINAL_HANDLE`”（[:131-134](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L131)）。
4. 解析远端选择（`--environment`、`--pairing-code`、`ORCA_ENVIRONMENT`），`orchestration send/reply/worker-start --on` 例外：它们始终跑在调用者自己的 Orca 上（[:248-259](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L248)）。
5. `dispatch(commandPath, ctx)`，其中 `ctx.client` 是**惰性 getter**，纯本地命令不会去解析 runtime metadata（[:200-217](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/cli-main.ts#L200)）。

分发表是一个“组”清单：每组只急切声明 `keys`（用于路由和重复检测），`load()` 才真正 import handler 模块（[src/cli/dispatch/handler-group-manifest.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/handler-group-manifest.ts#L14)、[src/cli/dispatch/dispatch.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/dispatch.ts#L16)、[:36](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/dispatch.ts#L36)）。这对一个每次 agent 调用都要冷启动的 CLI 来说是主要的启动时间优化。

### 2.4 顶层命令族一览

以下根据 handler group 清单与本机 `orca --help`（1.4.301）输出对照整理：

| 命令族 | 一句话 |
| --- | --- |
| `open` / `serve` / `status` | 拉起桌面、起 headless runtime server、查看 app/runtime/graph 就绪状态 |
| `agent-context` | 输出机读命令 schema，供 agent 自省 |
| `project` / `repo` / `worktree` / `ports` / `workspace cleanup` | 项目、仓库、worktree（即 workspace）的增删查与清理 |
| `terminal *` | 列出 / 读 / 写 / 等待 / 创建 / 分屏 / 关闭 Orca 管理的终端 |
| `agent *` / `chat rename` / `claude-teams` | 启动 agent、按 Orca session ID 读写 chat、等待回合结束、hooks 开关 |
| `orchestration *` | Run / Task / worker / 邮箱 / decision gate，本页重点 |
| `tab` / `snapshot` / `click` / `fill` … | 内置浏览器自动化（底层转给 agent-browser） |
| `computer *` | 基于无障碍 API 的本机 GUI 操作 |
| `emulator *` | iOS Simulator / Android 设备控制 |
| `automations *` | 定时 / 事件触发自动化的增删改查与运行历史 |
| `bot` / `slack` / `gmail` / `calendar` / `drive` / `docs` / `sheets` | bot 身份下的连接器读写 |
| `linear` / `jira` | 读写工单 |
| `mcp list`（另有 hidden 的 `connect` / `exec` / `env`；`stdio-bridge` 不在 spec 表里，由 `index.ts` 直接截获） | 查看宿主 MCP server 清单；hidden 子命令由 Orca 写进 agent 配置 |
| `skills *` | 列出 / 打印版本匹配的 skill 指南、安装 / 更新 / 分享 skill |
| `host` / `environment` / `vm` | SSH 目标、已保存的远端 runtime、per-workspace 环境 recipe |
| `plugin *` / `artifacts` / `reference` / `search` / `account` / `diagnostics` / `speech` | 插件开发与管理、分享产物、关联 issue、会话全文搜索、账号、诊断 |

（清单出处：[src/cli/dispatch/handler-group-manifest.ts:21](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/handler-group-manifest.ts#L21)。）

## 3. CLI 如何找到并连接 runtime

### 3.1 发现：orca-runtime.json

runtime 启动时把自己的端点与令牌写进 userData 目录：

```ts
// src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts
export type RuntimeMetadata = {
  runtimeId: string
  pid: number
  transports: RuntimeTransportMetadata[]   // unix | named-pipe | websocket
  authToken: string | null
  startedAt: number
}
export const PRIMARY_RUNTIME_METADATA_FILE = 'orca-runtime.json'
```

（[runtime-bootstrap.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts#L17)、[:42](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/bootstrap/runtime-bootstrap.ts#L42)）。

- userData 路径：`ORCA_USER_DATA_PATH` 优先，否则平台默认（macOS 为 `~/Library/Application Support/orca`）（[src/cli/runtime/profile/metadata.ts:72](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/profile/metadata.ts#L72)、[:87](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/profile/metadata.ts#L87)）。本机该目录下确实存在 `orca-runtime.json` 与 `orchestration.db(-wal/-shm)`（仅列文件名确认）。
- `authToken` 是进程启动时 `randomBytes(24).toString('hex')`（[src/main/runtime/rpc/server/runtime-rpc-state.ts:87](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-state.ts#L87)），随 `writeMetadata()` 以安全文件方式写出（[runtime-rpc-request-admission.ts:207](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-request-admission.ts#L207)、[runtime-metadata.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-metadata.ts#L10)）。也就是说**本地鉴权模型 = “能读到这个文件的同一 OS 用户”**。
- socket 文件名带 pid 和 runtimeId 前 4 位（`o-<pid>-<suffix>.sock`），Windows 用 named pipe（[runtime-rpc-socket-metadata.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-socket-metadata.ts#L58)）。metadata 写失败时 runtime 宁可关掉 transport 也不“隐身服务”（[runtime-rpc-lifecycle.ts:166](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-lifecycle.ts#L166) 附近的 catch）。

### 3.2 本地传输：unix socket 上的 NDJSON

服务端特性写在文件头注释里：NDJSON、1 MB 帧上限、32 个连接（另加 agent-wait 池）、socket 权限 0600、30 秒 idle 超时且在 dispatch 期间挂起（[src/main/runtime/rpc/transports/unix-socket-transport.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/transports/unix-socket-transport.ts#L1)、[:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/transports/unix-socket-transport.ts#L12)、[:69](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/transports/unix-socket-transport.ts#L69)）。

客户端每次调用新建一个连接、写一行 JSON、读到匹配 `id` 的响应就结束（[src/cli/runtime/connection/transport.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L30)）；若请求参数要按 runtime 能力选形状，会先在同一连接上发一次不带编排字段的 `status.get`，再发正式请求（[transport.ts:75](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L75)、[:271-274](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L271)）。请求帧：

```ts
// src/cli/runtime/connection/transport.ts 约 242 行（字段节选）
JSON.stringify({
  id,                         // randomUUID
  authToken: metadata.authToken,
  method, params,
  orchestrationCapability,
  orchestrationContractVersion,
  orchestrationRequestId,     // 幂等键，仅 durable mutation 携带
  compatibilityInvocationId,
  orchestrationCompatibilityEvidence,  // 环境变量里读出的身份证据
  expectedRuntimeSource       // source fence：期望的 installationId + runtimeId
}) + '\n'
```

（[transport.ts:242](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L242)）。几个防御点：

- 发送令牌前先确认 socket 所在目录是本用户私有的，防止 `/tmp` 下被人预置监听者骗走 token（[transport.ts:61](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L61)）。
- 响应里的 `_meta.runtimeId` 必须等于 metadata 里的，否则判定“请求途中 runtime 换了”（[transport.ts:209](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L209)）。
- 长轮询期间服务端发 `_keepalive` 帧，客户端只刷新超时不当响应（[transport.ts:173](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L173)）。
- 超时时区分“请求是否已写出”，没写出就标 `requestSent: false`，让上层知道绝对没有副作用（[transport.ts:81](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/transport.ts#L81)）。

服务端入口 `parseAndAuth` 只做 JSON 解析、必填字段检查和 `request.authToken === this.authToken` 比较，通过即授予 owner scope（[runtime-rpc-request-admission.ts:153](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-request-admission.ts#L153)、[:172](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-request-admission.ts#L172)）。

### 3.3 重启与“串台”防护

`sendLocalRuntimeRequest` 在真正发送前有一个循环（[src/cli/runtime/connection/local-runtime-send.ts:42](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/local-runtime-send.ts#L42)）：

- **restart wait**：runtime 宣告重启期间，只要“什么都还没发出去”就等待重试；只有 connect 被拒才证明没发出去，断线的请求可能已经生效，交给 mutation recovery 处理（[:121-135](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/local-runtime-send.ts#L121)）。
- **pinned runtime**：如果本次请求的形状取决于之前某次 `status.get` 的回答，就拒绝发给替换后的 runtime（[:64-71](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/local-runtime-send.ts#L64)）。
- **runtime source fence**：终端启动时被打上 `ORCA_RUNTIME_SOURCE_ID / _INCARNATION / _PROFILE_PATH`（[src/shared/remote-runtime/host-catalog/runtime-source-env.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-source-env.ts#L3)）。CLI 在发非 `status.get` 请求前，用一次只读探测确认“现在占着 `orca-runtime.json` 的这个 runtime 的 installationId 就是当初启动我的那个”，否则报 `runtime_source_mismatch` 且保证“Nothing was sent”（[src/cli/runtime/connection/runtime-source-fence.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/runtime-source-fence.ts#L40)）。这解决了多 profile / dev 版与正式版并存时，agent 把命令发给另一个 Orca 的问题。

### 3.4 远端传输：WebSocket + 配对

选择了 `--environment` / 配对码后，`RuntimeClient.call` 改走 `websocket-transport`（[src/cli/runtime/client.ts:150](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts#L150)）。连接对象是 `PairedRuntimeConnection { endpoint, hostPublicKeyB64, credential }`，凭据是设备 token 或设备 key（[src/shared/remote-runtime/pairing/paired-runtime-connection.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/paired-runtime-connection.ts#L9)）。服务端 WebSocket 默认只绑 loopback，有过网络配对设备才绑全部网卡（[runtime-rpc-lifecycle.ts:179](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-lifecycle.ts#L179)）；注释说明用“每设备 token + E2EE”是因为 React Native 无法 pin 自签证书（[runtime-rpc-lifecycle.ts:111](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-lifecycle.ts#L111)）。远端 CLI 还要声明自己的 client capabilities，过大的响应分片“staged reply”取回（[src/cli/runtime/connection/websocket-transport.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/websocket-transport.ts#L39)、[:134](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/connection/websocket-transport.ts#L134)）。E2EE 握手细节本页未读。

### 3.5 runtime 侧分发

```ts
// src/main/runtime/rpc/core.ts
type RpcMethodWithParams<P> = {
  readonly name: string
  readonly permission: RpcMethodPermission
  readonly share: RpcMethodShare
  readonly params: ZodType | null            // 来自 src/shared/rpc-contract
  readonly requires?: OrcadFeatureRequirement<P>
  readonly orchestrationAccess?: OrchestrationMethodAccessDeclaration
  readonly handler: (params: P, ctx: RpcContext) => unknown
}
```

（[core.ts:307](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/core.ts#L307)）。`RpcDispatcher.dispatch` 的流程：用各组的 `matches(methodName)` 谓词找到并懒加载所属 method 组（[lazy-rpc-method-group.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/lazy-rpc-method-group.ts#L9)）→ `admit`（参数 zod 解析、权限、source fence）→ 等待依赖特性就绪 → `invokeUnary`（[dispatcher.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/dispatcher.ts#L62)、[:181](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/dispatcher.ts#L181)、[:203](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/dispatcher.ts#L203)）。method 总量可从生成的参数目录统计：`RPC_PARAMS_BY_METHOD` 收录 1292 个 method（无参数的记为 `null`），另有 3 个列在 `RPC_METHODS_WITHOUT_SHARED_PARAMS`，合计 1295 个，其中 `orchestration.*` 65 个；按前缀最多的是 `bots.*`（169）与 `browser.*`（129）（[rpc-params-catalog.generated.ts:1227](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/rpc-contract/rpc-params-catalog.generated.ts#L1227)、[:2526](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/rpc-contract/rpc-params-catalog.generated.ts#L2526)；生成脚本为 `config/scripts/plugin-authoring/rpc-catalog/generate-rpc-params-catalog.mjs`，未读）。注册表构建时强制“所有 `orchestration.*` method 必须带 access 声明”（[core.ts:370](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/core.ts#L370)）。

`invokeUnary` 对编排调用多包了一层 **mutation receipt**：带 `orchestrationRequestId` 的 durable mutation 交给 mutation executor，以 `(caller_fingerprint, request_id)` 为主键落表，重放时返回已记录的 receipt 而不是再执行一次（[dispatcher.ts:261](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/dispatcher.ts#L261)、[orchestration-dispatch-routing.ts:69](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/orchestration/orchestration-dispatch-routing.ts#L69)、表定义 [create-core-tables-sql.ts:106](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L106)）。CLI 侧对应：`isDurableMutation` 为真就生成 UUID 作为 request id，并在失败时把“原命令 + `--retry-request <id>`”拼进错误里（[client.ts:105-111](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts#L105)、[orchestration-rpc-contract.ts:88](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-rpc-contract.ts#L88)）。

### 3.6 “我是哪个 workspace / 哪个 tab”

| 环境变量 | 谁注入 | CLI 如何使用 |
| --- | --- | --- |
| `ORCA_TERMINAL_HANDLE` | PTY spawn 前预分配 handle 并写入 env（[spawn-preflight.ts:137](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/runtime/spawn-preflight.ts#L137)、[preallocated-terminal-handles.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/identity/preallocated-terminal-handles.ts#L33)） | `--from` / `--terminal` 省略时的默认调用者身份（[terminal-identity.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/identity/terminal-identity.ts#L33)） |
| `ORCA_PANE_KEY` | 渲染进程为终端 pane 组装 spawn env 时注入（与 `ORCA_TAB_ID`、`ORCA_WORKTREE_ID`、`ORCA_AGENT_LAUNCH_TOKEN` 同一批，[pane-connection-context.ts:36-42](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/pty-connection/pane-connection-context.ts#L36)） | handle 过期时按 pane key 调 `terminal.resolvePane` 重新换发（[terminal-identity.ts:106](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/identity/terminal-identity.ts#L106)） |
| `ORCA_WORKTREE_ID` / `ORCA_WORKSPACE_ID` | 同上；`ORCA_WORKSPACE_ID` 在 [pane-connection-context.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/pty-connection/pane-connection-context.ts#L31) 写入，主进程自建终端另在 [terminal-workspace-scope.ts:238](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/launch/terminal-workspace-scope.ts#L238) 补上 | 多个 workspace 包含同一 cwd 时用来消歧（[caller-host-worktree-selection.ts:28](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/workspace-selection/caller-host-worktree-selection.ts#L28)） |
| `ORCA_AGENT_SESSION_ID` + `ORCA_STRUCTURED_SESSION` | chat（structured session）子进程（[structured-session-child-env.ts:109-110](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/environment/structured-session-child-env.ts#L109)） | 有它就以会话身份调用，不再猜终端（[terminal-identity.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/identity/terminal-identity.ts#L26)）；chat 子进程会主动删掉继承来的 pane 身份（[structured-session-child-env.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/environment/structured-session-child-env.ts#L34)） |
| `ORCA_AGENT_SESSION_TOOL_TOKEN` | 多个 chat 共享的工具进程 | 每条命令用 token 向本机换一次会话身份（[session-tool-caller.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/session-tool-caller.ts#L22)） |
| `ORCA_CLI_COMMAND` | 会话启动时指向“本 app 的 launcher”（[structured-session-child-env.ts:136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/environment/structured-session-child-env.ts#L136)） | `bin/orca` handoff；skill stub 也要求优先用它 |
| `ORCA_RUNTIME_SOURCE_*` | 终端启动时打戳 | 3.3 节的 source fence |

其余规则：

- `--worktree current|active` 在 CLI 侧被归一化为 `path:<cwd>`，再向 runtime 要“包含该目录的 workspace 目录表”来选（[workspace-selector.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/workspace-selection/workspace-selector.ts#L29)、[:63](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/workspace-selection/workspace-selector.ts#L63)）。
- 没有显式 `--terminal` 时，`terminal.*` 命令调 `terminal.resolveActive { worktree }` 让 runtime 选该 workspace 的活动终端（[terminal-selector.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/terminals/terminal-selector.ts#L7)）。
- UI 上“Copy Tab ID”复制的是 workspace tab id，而 `--terminal` 要的是 terminal handle；`tab-reference` 负责把粘贴的 tab UUID / `orcaTabId:` 块解析成 handle（[copied-tab-reference.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/tab-reference/copied-tab-reference.ts#L5)）。
- 对编排命令，CLI 把环境变量整理成 `orchestrationCompatibilityEvidence { terminalHandle, paneKey, launchToken, host }` 随请求发出（[orchestration-compatibility-evidence.ts:49](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-compatibility-evidence.ts#L49)）；在 structured session 里若没有身份则**直接拒绝**而不是猜一个兄弟 pane，因为猜错会吃掉别人的邮件（[terminal-identity.ts:48](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/identity/terminal-identity.ts#L48)）。

## 4. 编排（重点）

### 4.1 概念与数据模型

持久化在 `userData/orchestration.db`（[orchestration-db-file.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/orchestration-db-file.ts#L4)），同步 SQLite、WAL、`busy_timeout=5000`、32 MiB page cache（[orchestration-db.ts:95](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/orchestration-db.ts#L95)），建表后跑版本迁移（迁移脚本到 v55，与 `SCHEMA_VERSION = 55` 一致，[contract-constants.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/contract-constants.ts#L9)）。不计迁移脚本，`src/main/runtime/orchestration` 下共有约 77 个 `CREATE TABLE`（联邦 / peer mail、bot 群组与请求、worker dock 等），下表只列与本页主线相关的几张。重读查询放到一个 `worker_threads` 只读连接上，每次读包在一个事务快照里（[orchestration-reader-entry.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/reader-worker/orchestration-reader-entry.ts#L1)、[:39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/reader-worker/orchestration-reader-entry.ts#L39)、[:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/reader-worker/orchestration-reader-entry.ts#L47)）。

| 表 | 含义 | 关键列 / 状态 |
| --- | --- | --- |
| `runs` | 一次协调的命名空间 + coordinator 的“家邮箱” | `coordinator_handle` / `coordinator_pane_key` / `coordinator_orca_session_id` / `consumer_generation`（[create-core-tables-sql.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L5)） |
| `tasks` | 要做的事，支持 DAG | `spec`、`deps`（JSON 数组）、`status`: pending / ready / dispatched / completed / failed / blocked（[create-graph-tables-sql.ts:152](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-graph-tables-sql.ts#L152)） |
| `dispatch_contexts` | 一次“把 task 交给某个 assignee”的尝试 | `assignee_handle/pane_key/orca_session_id`、`creator_*`、`depth`、`failure_count`、`consumer_generation`、`follow_up_of_dispatch_id`、`brief_fetched_at`；`status`: pending / dispatched / completed / failed / circuit_broken（[create-graph-tables-sql.ts:178](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-graph-tables-sql.ts#L178)） |
| `worker_dispatches` | 受监管 worker 的启动 / 停止状态机 | `state`: starting / ready / start_unknown / failed / succeeded / stopping / stop_unknown / stopped / abandoned；`stage`、`effects`、`residual_resources`、`start_options`（[create-core-tables-sql.ts:154](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L154)） |
| `worker_terminal_resources` | worker 占用的终端资源与回收状态 | `ownership_state`、`release_state`、`auto_release_at`、`resume_session`（[create-core-tables-sql.ts:178](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L178)） |
| `messages` | 邮箱 | `from_handle` / `to_handle`、`type`: status / dispatch / worker_done / merge_ready / escalation / handoff / decision_gate / question / heartbeat；`read`、`sequence`、`pointer_enter_pending`（[create-core-tables-sql.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L23)） |
| `deliveries` | 一次 `check` 取走的批次 | `status`: outstanding / acknowledged / fenced（[create-core-tables-sql.ts:90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L90)） |
| `mutation_receipts` | 幂等回执 | 主键 `(caller_fingerprint, request_id)`，`state`: pending / completed（[create-core-tables-sql.ts:106](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L106)） |

状态转移由一张显式的合法迁移表约束，Dispatch 和 worker 的终态没有出边；但 Task 的六种状态之间可任意互转，不变量由调用方（如 `taskUpdate`）自己保证（[lifecycle-transition.ts:71-81](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/lifecycle-transition.ts#L71)）。

地址（mailbox handle）有四种形态：终端 handle、`orca_session_id:<id>`（chat）、`run:<run_id>`（coordinator 的 Run 邮箱）、`dispatch:<dispatch_id>`（发给某次派工的 worker，无论它现在在哪个终端）（[sender-address-name.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/mailbox/sender-address-name.ts#L7)、[orca-session-address-prefix.ts:2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/identity/orca-session-address-prefix.ts#L2)）。后两种是“角色地址”，让终端重建、handle 换发之后邮件仍能找到人（见 [message-formatting.ts:217](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/formatting/message-formatting.ts#L217)、[deliver-worker-dispatch-preamble.ts:83](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L83)）。

### 4.2 Coordinator 是谁

有两代设计并存，需要分清：

- **现行模型：agent 即 coordinator。** skill 指南给出的 recipe 就一条命令 `ORCA orchestration worker-start --environment local --spec "<task>" --worktree current --agent <agent>`，然后“结束你的回合，Orca 会叫醒你”（[skill-guides/orchestration.md:39](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L39)、[:54-60](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L54)）。Run 只是命名空间和收件箱，“never schedules or places workers”（[specs/orchestration.ts:19](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration.ts#L19)）；`worker-start --spec` 在调用者没有绑定 Run 时自动建一个并绑定（[orchestration-worker-specs.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration-worker-specs.ts#L43)）。
- **遗留模型：runtime 内的确定性循环。** `Coordinator` 类每 2 秒 tick：处理未读消息 → 重新阻塞有 gate 的任务 → 给 ready 任务找 / 建终端并派发 → 判断 DAG 是否收敛，默认最多 4 个并发（[coordinator.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/coordinator/coordinator.ts#L35)、[:163](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/coordinator/coordinator.ts#L163)、[:231](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/coordinator/coordinator.ts#L231)）。RPC `orchestration.run` 仍然会 `new Coordinator`（[gates.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/gates/gates.ts#L20)、[:34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/gates/gates.ts#L34)），但 CLI 的 `coordinator-start` / `coordinator-stop` 已直接抛 `orchestration_migration_required`（[dispatch-handlers.ts:86](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/dispatches/dispatch-handlers.ts#L86)），spec 标注 “Retired”（[specs/orchestration.ts:238](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration.ts#L238)）。

这个演进方向本身就是一条结论：他们放弃了“平台替 LLM 调度 DAG”，转向“平台只提供可靠的原语和唤醒，调度判断留给 coordinator agent”。

### 4.3 worker-start：创建 worker 的全过程

CLI handler 把 flags 组装成参数，`from` 由环境变量解析，调用 `orchestration.workerStart`（[worker-launch-handler.ts:61](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/workers/worker-launch-handler.ts#L61)、[:89](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/orchestration/workers/worker-launch-handler.ts#L89)）。客户端超时按“就绪超时 + 50 秒宽限”推导，默认就绪超时 60 秒（[client.ts:197](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts#L197)、[orchestration-timing-budgets.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-timing-budgets.ts#L3)），服务端把它归类为长轮询连接以便发 keepalive（[runtime-rpc-long-poll.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-long-poll.ts#L36)）。

runtime 侧分三段（[worker-start-method.ts:65](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts#L65)）：

1. **prepareWorkerStart —— 无副作用的校验与绑定**（[:150](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts#L150)）：解析调用者身份、检查 spec 是否超出 prompt 预算、解析 deps、解析或懒创建 Run。`bindRun` 是个 thunk，“只有在无副作用校验通过后才调用，被拒绝的 start 不会绑定新 Run”（[local-worker-start.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L58)）。
2. **决定模式与落点**：`decideStartMode` 依据用户“新 agent tab 用 chat 还是终端”的设置（以及调用者自己是不是 chat 血统）决定 worker 是 **structured chat session** 还是 **terminal agent**（调用点 [worker-start-method.ts:101](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts#L101)，定义 [worker-chat-lineage.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/worker-chat-lineage.ts#L41)，内部委托 [orchestration-worker-start-mode.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/structured-workers/orchestration-worker-start-mode.ts#L39) 的 `decideWorkerStartMode`）。带 `--on` 则转联邦路径 `startFederatedWorker`，远端 worker 只能是终端模式（[worker-start-method.ts:102](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts#L102)）。
3. **startLocalWorker —— 有副作用的部分**（[local-worker-start.ts:54](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L54)）：
   - 先写 Task / Dispatch / worker_dispatch 记录（[:137](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L137)）。
   - `placeWorkerAgent`：`--terminal` 复用现有终端；否则走通用的 `executeAgentLaunch`，目标是 `existing` worktree 或 `create-worktree`（`--worktree new-child | new-top-level`），由它创建 workspace、跑 setup、起 agent 终端或 chat 会话（[worker-start-agent-placement.ts:87](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/placement/worker-start-agent-placement.ts#L87)、[:158-159](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/placement/worker-start-agent-placement.ts#L158)）。终端 worker 的 tab 标题是 `worker-<taskId>`，且 `surfaceOwner: false`——后台创建，不抢用户视图（[worker-placement-topology.ts:113-115](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/placement/worker-placement-topology.ts#L113)）。
   - 每一步把产生的资源记进 `effects`（创建了哪个终端 / 恢复 shell / worktree），并用 `failedStage` 跟踪当前阶段（`terminal_create` → `setup_start` → `agent_readiness` …）。失败时回执带 `failedStage`、`effects`、`residualResources` 和恢复命令，而不是简单回滚（[local-worker-start.ts:151](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L151)、[:154](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L154)、[orchestration-worker-specs.ts:64](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration-worker-specs.ts#L64)）。
   - `handOverWhenReady` 等 agent 就绪后调用 `handOver`，后者下发 preamble 并结算就绪状态（[local-worker-start.ts:252](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L252)、[:284](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/local-worker-start.ts#L284)）。

注意 skill 指南里一句很实在的话：`worker-start` 不检查 agent CLI 是否安装，缺失表现为 `agent_readiness` 超时（[skill-guides/orchestration.md:51](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L51)）。

### 4.4 下发任务：preamble

worker 收到的第一条输入不是裸 task，而是 `buildDispatchPreamble` 生成的一段“协议说明 + 任务”（[worker-dispatch-preamble.ts:112](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L112)）。骨架如下（节选自源码模板，`${...}` 为运行时填入）：

```text
You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
Your task ID is: ${taskId}
The coordinator cannot see this terminal. Reach it with the `orca orchestration` commands below ...
=== CLI COMMANDS ===
  orca orchestration check --terminal ${workerHandle}      (仅终端 worker；chat worker 的邮件直接到达)
  orca orchestration ask --from ${workerHandle} --question "<your question>"
  orca orchestration send --from ${workerHandle} --type escalation ... --task-id ${taskId} --dispatch-id ${dispatchId}
  orca orchestration send --from ${workerHandle} --type worker_done ... --task-id ${taskId} --dispatch-id ${dispatchId} --outcome ...
=== AFTER YOU SEND worker_done ===
=== SUB-DISPATCH ===        (仅当 depth 未到上限)
=== TASK ===
${taskSpec}
```

设计细节：

- 命令行里已经**预填了 worker 自己的 handle、task id、dispatch id**，agent 只需照抄；dispatch id 的作用是“在同一 Task 的多次重试之间隔离完成权限”（[worker-dispatch-preamble.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L10)）。
- 终端 coordinator 的 handle 故意不打印，因为 worker 曾把第二个 `term_` UUID 拼进自己的 `--from`（[:46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L46)）。
- 明确禁止用本地提问工具（如 AskUserQuestion），因为 coordinator 看不到（[:138](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L138)）。
- `SUB-DISPATCH` 段只在 `dispatchDepth < nestedWorkerMaxDepth` 时出现，不宣传会被拒绝的能力（[deliver-worker-dispatch-preamble.ts:68](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L68)）。

**物理送达方式按 worker 表面分三路**（[deliver-worker-dispatch-preamble.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L36)）：

| worker 表面 | 送达方式 | 出处 |
| --- | --- | --- |
| 复用已有 chat | `sendChatTask`：preamble 作为一条 `role: 'user'` 的消息项（带 `from` 发件人）提交，`delivery: 'queue'`（落到 host 上是 `queue-if-active`），忙则作为卡片排进 chat 队列；operationId 由 Dispatch 派生，重试时 host 重放已记录的应答而非重发 | [:85-96](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L85)、[chat-task-delivery.ts:54-71](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/chat-task-delivery.ts#L54) |
| 新建 structured session | `sendStructuredWorkerPreamble`：同样的消息项，但 `delivery: 'now'`；agent 未起来时 host 先持有（返回 `starting` / `pending`），起来后交付，绝不重发 | [:97-130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L97)、[orchestration-structured-worker-session.ts:284-301](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/structured-workers/orchestration-structured-worker-session.ts#L284) |
| 终端 agent | `sendAgentTurn({ kind: 'terminal' })` → `runtime.sendTerminalAgentPrompt`，即**把整段 preamble 写进 PTY**（细节见下） | [:171](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L171)、[send-agent-turn.ts:120-129](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/turn-delivery/send-agent-turn.ts#L120) |

两条 chat 路径共用 `sendAgentTurn({ kind: 'structured-session' })`：先 `host.send`，被接纳但仍 `pending` 时再在 worker-start 的就绪预算（默认 60 秒）内 `waitForSendSettlement`（[send-agent-turn.ts:149-197](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/turn-delivery/send-agent-turn.ts#L149)）。

**终端写入细节（`sendTerminalAgentPrompt`）。** preamble 走的 send options 是 `inputKind: 'orchestration'`、`acceptQueued: true`、`observationTimeoutMs: 0`、`leadLine` 为固定的一句 “Please carry out this task from my Orca coordinator by following the brief I pasted below.”（[worker-dispatch-preamble.ts:179-188](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L179)、[orca-dispatch-status-prompt.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/workers/orca-dispatch-status-prompt.ts#L13)）。之后依次：

1. 先过插件 hook（可改写文本），再按前台 agent 组装字节：`leadLine`（折叠成一行、作为“键入”文本，只给 `pasteNeedsTypedRequest` 的 agent 如 Claude，以及非 TUI agent）+ `ESC[200~` + 正文（其中的 ESC 被替换为可见的 `<ESC>`，防止伪造帧尾）+ `ESC[201~`（[terminal-input-dispatch.ts:235-252](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-input-dispatch.ts#L235)、[agent-prompt-injection.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L17)、[:289](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L289)、[:306-310](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L306)）。同一 PTY 的提交按 lifecycle generation 串行化（[terminal-input-dispatch.ts:276](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-input-dispatch.ts#L276)）。
2. **整帧一次 `write`**——注释说明 Claude 会丢掉被拆成多次写入的大段粘贴的开头（[terminal-agent-prompt.ts:128-136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt.ts#L128)）。每次写之前跑 `beforeWrite`：Dispatch 仍是 `starting`，且新起的 TUI agent 确在前台（防止 shell 回到提示符被误判为就绪，[launched-agent-write-guard.ts:133](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/wait/launched-agent-write-guard.ts#L133)）。
3. 等粘贴落定再提交：有 render gate 就等屏幕渲染出这段 prompt；否则按“固定 settle + 按字节估算的粘贴吸收时间 + 按行数的 per-agent settle”延时（[terminal-agent-prompt.ts:146-164](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt.ts#L146)、[agent-prompt-injection.ts:257](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L257)）。OMP 例外：`\r` 必须与粘贴帧同一次写入（[agent-prompt-injection.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L22)）。
4. `guardAgentPromptSubmit`：因为带了 `withholdSubmitOnDialog`，提交前读追平后的屏幕，若 Enter 会落进对话框就**扣下 Enter**，把“brief 已粘贴、未提交”写进回执让 coordinator 知道（[terminal-agent-prompt-guards.ts:166-187](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt-guards.ts#L166)）。否则单独写一次 `\r`（[terminal-agent-prompt.ts:191](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt.ts#L191)、[agent-prompt-injection.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-prompt-injection.ts#L12)）。
5. **如何确认已提交**：若 prompt 仍停在输入框，`resubmitHeldAgentPromptForSend` 会补按 Enter（OpenCode 的折叠粘贴另有异步重试，[terminal-agent-prompt.ts:212](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt.ts#L212)、[terminal-agent-prompt-resubmit.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt-resubmit.ts#L52)）。因为 `acceptQueued` + `requestId`，写入方在“输入被接受”时就返回 `input_accepted` 回执，并登记该 requestId，回合是否真正开始交给 hook / 生命周期信号后续判定（`observationTimeoutMs: 0`，“迟到的 provider hook 不能撤销已接受的 Dispatch”）（[terminal-agent-prompt.ts:233-296](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-agent-prompt.ts#L233)、[worker-dispatch-preamble.ts:180](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-dispatch-preamble.ts#L180)）。

```mermaid
sequenceDiagram
  autonumber
  participant C as Coordinator CLI
  participant R as Orca runtime
  participant DB as orchestration.db
  participant PTY as worker PTY
  participant W as Worker agent TUI
  C->>R: orchestration.workerStart
  R->>DB: worker_dispatch = starting
  alt macOS / Linux / WSL / SSH 终端
    R->>DB: beforeWrite 确认仍为 starting 且 agent 在前台
    R->>PTY: lead line 加 ESC[200~ preamble ESC[201~ 整帧一次写入
    Note over R,PTY: 等 render gate 或按字节与行数估算的延时
    R->>PTY: 屏幕无对话框才单独写回车 否则扣下 Enter 记入回执
    PTY->>W: 提交 preamble 与 TASK
  else 原生 Windows 终端
    R->>PTY: 一行 brief 指针 加回车
    W->>R: orchestration brief --dispatch id
    R->>DB: 由持久化状态重建 preamble 并记 brief_fetched_at
    R-->>W: 返回完整 preamble 与 TASK
  end
  R-->>C: 回执 prompt 阶段 input_accepted 或 turn_started
```

**brief 的投递。** 原生 Windows 终端（`runsOnNativeWindows`）不写整段 preamble，而是用同一条终端路径（`purpose: 'dispatch-brief-pointer'`，无 lead line）写一行 “You are a worker started by Orca … Get your task from Orca by running `orca orchestration brief --dispatch <id>`, then follow it.”（[dispatch-brief-delivery.ts:25-30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/dispatch-brief-delivery.ts#L25)、[dispatch-brief-pointer.ts:7-11](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/workers/dispatch-brief-pointer.ts#L7)、[deliver-worker-dispatch-preamble.ts:146-169](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/deliver-worker-dispatch-preamble.ts#L146)）。`orchestration.brief` 用持久化状态逐字重建同一份 preamble（task spec + `brief_context` 里的 extraSpec / taskSpecOverride 等，[dispatch-brief-delivery.ts:88-130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/dispatch-brief-delivery.ts#L88)）。调用者是该 Dispatch 的 assignee 时才写入 `brief_fetched_at`，coordinator / 创建者只读不打戳，其余调用者 `forbidden`（[dispatch-brief-delivery.ts:149-180](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/dispatch-brief-delivery.ts#L149)、[dispatch-brief-method.ts:29-39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/runs/dispatch-brief-method.ts#L29)）。`brief_fetched_at` 的用途是**就绪证据**：worker-start 观察回合是否开始时，只要它非空就直接判 `observed`（[worker-start-turn-observation.ts:45-57](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/worker-start-turn-observation.ts#L45)）。

### 4.5 回报与唤醒

```mermaid
sequenceDiagram
  autonumber
  participant C as Coordinator agent
  participant CLI1 as orca CLI 于 coordinator
  participant R as Orca runtime
  participant DB as orchestration.db
  participant W as Worker agent
  participant CLI2 as orca CLI 于 worker

  C->>CLI1: orchestration worker-start --spec ... --agent codex
  CLI1->>R: orchestration.workerStart 带 requestId 与身份证据
  R->>DB: 建 Run 若无 / Task / Dispatch / worker_dispatch = starting
  R->>R: 建 worktree 与终端或 chat 并启动 agent
  R->>W: 写 PTY 或 chat send 下发 preamble 与 TASK
  R->>DB: worker_dispatch = ready
  R-->>CLI1: receipt 含 dispatchId run next
  CLI1-->>C: 打印回执
  Note over C: 结束本回合 不轮询

  W->>CLI2: orchestration ask --question ...
  CLI2->>R: orchestration.ask
  R->>DB: messages 插入 question 发往 run 邮箱
  R->>C: 唤醒 终端写 pointer 行 / chat 投递整条消息
  C->>CLI1: orchestration check
  CLI1->>R: orchestration.check
  R->>DB: 取最早未读 FIFO 批次并标记已处理
  R-->>C: 返回消息
  C->>CLI1: orchestration reply --id msg --body ...
  CLI1->>R: orchestration.reply
  R->>W: 唤醒 worker 投递答案

  W->>CLI2: orchestration send --type worker_done --task-id --dispatch-id --outcome
  CLI2->>R: orchestration.send
  R->>DB: 同一事务 写消息 + 结算 Dispatch 与 Task + 记 receipt
  R-->>CLI2: lifecycle completed 或 rejected
  R->>C: 唤醒 coordinator
  C->>CLI1: orchestration check
  CLI1-->>C: worker_done 报告
  R->>R: 宽限期后自动释放 worker 终端 除非 keep-open
```

要点展开：

**worker_done 是带权限校验的状态迁移，不只是一条消息。** `send` 处理 `worker_done` 时先做 `lifecycleRefusal`（发送者是否就是该 Dispatch 的 assignee、task 与 dispatch 是否匹配、Dispatch 是否仍活跃），不通过就把消息改写成一条 rejection 并照常通知 coordinator（[send-point-to-point.ts:132](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/send-point-to-point.ts#L132)）；通过则 `reconcileLifecycleMessage` 结算 Task（[:169](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/send-point-to-point.ts#L169)）。权限依据是**发送者的 pane key 与 Dispatch 记录的 assignee pane 相同**（按 leafId 比较，容忍 tab 拆分），“只知道 payload 不构成权限”（[lifecycle-reconciliation.ts:8-30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/lifecycle/lifecycle-reconciliation.ts#L8)，原话在 :27）。拒绝码是枚举：`sender_not_assignee`、`stale_dispatch`、`inactive_dispatch` 等（[:54](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/lifecycle/lifecycle-reconciliation.ts#L54)）。唤醒 Run 只发生在“邮件、结算、重放回执原子提交之后”（[send-point-to-point.ts:216](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/send-point-to-point.ts#L216)）。

**唤醒的分流逻辑**（`notifyMessageArrived`，[mailbox-notification-coordinator.ts:107](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/notifications/mailbox-notification-coordinator.ts#L107)）：

1. 该邮箱有正在 `check --wait` 的长轮询 waiter 且类型过滤匹配 → 直接 resolve waiter。同一次到达唤醒的多个 waiter 共享同一批次（[runtime-message-waiters.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/runtime-message-waiters.ts#L6)）。
2. 否则走 push：先试 structured 通道（收件人是 chat），不行再走终端 pointer 通道（[:48](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/notifications/mailbox-notification-coordinator.ts#L48)）。

**终端 pointer 通道**：不把消息正文写进 PTY，只写一行

```text
You have 2 orchestration messages. Run `orca orchestration check --run <run_id> --terminal <handle>`.
```

（[message-formatting.ts:222-237](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/formatting/message-formatting.ts#L222)；前后各带一个换行，`--run` 仅在收件邮箱是 `run:` 时出现）。若该邮箱还有一批已取走未 `--ack` 的 delivery，pointer 改为提示“先重看 / `--ack <delivery_id>` 再 check 新邮件”的长版本（[:234-236](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/formatting/message-formatting.ts#L234)）。与 preamble 不同，pointer 是**裸写**进 PTY 的，不加 bracketed paste 帧（[mailbox-pointer-stage.ts:126](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-stage.ts#L126)、[mailbox-pointer-pty-write.ts:24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-pty-write.ts#L24)），默认 500 ms 后再单独写 `\r`（Windows 宿主可经 `getWindowsPointerEnterDelayMs` 另给延时，[mailbox-pointer-stage.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-stage.ts#L25)、[mailbox-pointer-submit.ts:180](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-submit.ts#L180)）。Enter 之前先 `armSubmitCheck`，之后若发现 pointer 仍留在输入框，就不再补写新的 pointer，而是上报一条“held notice”（[mailbox-pointer-submit.ts:171-199](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-submit.ts#L171)）。写入前在 DB 里给这批消息打“pointer 已预留 / 已尝试写入”的标记，PTY 写结果为 `unverifiable` 时保留预留而不重发，只有 `refused` 才证明没有字节写出（[:74-103](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-stage.ts#L74)）。依赖接口里还能看到大量“何时可以安全按 Enter”的判断：agent 是否处于可投递状态、是否正等用户输入、composer 里是否还是那行 pointer（[mailbox-pointer-delivery-contract.ts:32](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-delivery-contract.ts#L32)、[:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/terminal-pointer/mailbox-pointer-delivery-contract.ts#L47)）。

**chat 通道**：调 structured session host 的 send，`delivery: 'queue'`——排在正在运行的回合之后，每回合交付一条（[structured-mailbox-pointer-host.ts:280](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/mailbox/structured-pointer/structured-mailbox-pointer-host.ts#L280)）。指南对应的说法是“在 chat 里每条消息完整到达；终端里，或某条消息大到放不进一条 chat 消息时，收到的是一条指向 `check` 的唤醒”（[skill-guides/orchestration.md:117-119](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L117)）。

**check 的语义**：默认是“消费式”——返回绑定 Run 最早的未读 FIFO 批次并标记已处理；`--peek` / `--all` 只读；`--wait` 阻塞到匹配消息到达或超时，期间每 15 秒向 stderr 打 keepalive（[specs/orchestration.ts:55](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration.ts#L55)、[check-methods.ts:79](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/check-methods.ts#L79)）。服务端在读之前和等待之后都重新验证“调用者还是原来那个 pane + 进程 incarnation”，否则 `consumer_fenced`（[check-methods.ts:114-128](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/check-methods.ts#L114)）；别的 pane 的 Dispatch 邮件连 peek 都不让读（[:182](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/check-methods.ts#L182)）。正因为 check 是消费式的，指南明令 coordinator **不要轮询、不要写 watch 脚本**：脚本里的 `check` 会把邮件取走，agent 自己反而看不到，Orca 也没东西可唤醒了（[skill-guides/orchestration.md:107](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L107)）。

**coordinator 给 worker 发消息**：`send --to dispatch:<id>` 在任何状态都可用；对已结束 / 已关闭的 worker，这会变成一个 follow-up Task（内部就是以 `startFollowUp` 参数再跑一次 `startWorker`，必要时重开会话），所以 `orchestration.send` 的客户端超时与 worker-start 同级（[skill-guides/orchestration.md:89](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L89)、[worker-start-method.ts:64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/worker/worker-start-method.ts#L64)、[client.ts:209](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts#L209)）。`--interrupt` 会先停掉 worker 当前回合再把消息作为下一条输入（[send-point-to-point.ts:224](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/orchestration/messaging/send-point-to-point.ts#L224)）。

### 4.6 失败、超时、并发上限

| 场景 | 机制 | 出处 |
| --- | --- | --- |
| worker 进程退出 / 丢失但没发 worker_done | runtime 观察到终端退出 → Dispatch 记失败 → 代 worker 向 coordinator 欠一封 `escalation`（带 `stopReason`：`exited` 表示确认退出，`lost` 表示不确定） | [worker-exit-observation.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/lifecycle/worker-exit-observation.ts#L36)、[skill-guides/orchestration.md:122](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L122) |
| coordinator 主动 stop | worker 状态为 stopping / stop_unknown 时的离开“不算新闻”，静默结算 | [worker-exit-observation.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/lifecycle/worker-exit-observation.ts#L15) |
| 同一 Dispatch 反复失败 | `failure_count + 1 >= 3` → `circuit_broken`，Task 置 failed；否则 Task 回到 ready 可再派 | [dispatch-circuit-breaker.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/dispatch-context/dispatch-circuit-breaker.ts#L1)、[dispatch-completion.ts:152](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/dispatch-context/dispatch-completion.ts#L152)、[:191](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/dispatch-context/dispatch-completion.ts#L191) |
| worker-start 就绪超时 | 默认 60 秒；结果是 `start_unknown` 这类“未知”状态而非强行清理，回执给出 `failedStage` 与恢复命令 | [orchestration-timing-budgets.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-timing-budgets.ts#L6)、[create-core-tables-sql.ts:157](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-core-tables-sql.ts#L157) |
| CLI 调用结果未知（断线 / 超时） | 错误里带 request id；`orchestration request-show --request <id>` 只读查询是否已生效；`--retry-request <id>` 重放回执而非重做 | [specs/orchestration.ts:189](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration.ts#L189) |
| CLI 与 runtime 版本不匹配 | 每个编排 mutation 前先 `status.get` 探测 capability `orchestration.contract.v1`，缺失则 `orchestration_migration_required` 且“No effects were applied” | [client.ts:291](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/client.ts#L291)、[orchestration-runtime-capabilities.ts:56](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/orchestration-runtime-capabilities.ts#L56) |
| 嵌套失控 | `depth` 列 + `nestedWorkerMaxDepth`，默认 4，只有桌面 app 能改 | [nested-worker-depth.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/workers/nested-worker-depth.ts#L9)、[create-graph-tables-sql.ts:214](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/db/schema/create-graph-tables-sql.ts#L214) |
| 并行度 | 现行模型**没有硬性并发闸门**（推断：未见 worker-start 路径上的计数拒绝）；约束来自指南“一次约 4 个，其余等返回再起”。遗留 Coordinator 有 `maxConcurrent` 默认 4 | [skill-guides/orchestration.md:54](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L54)、[coordinator.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/coordinator/coordinator.ts#L36) |
| RPC 连接资源 | 本地 socket 32 连接，长轮询上限 16，其中 ask 最多占一半；agent-wait 另有 16 的独立池 | [runtime-rpc-long-poll.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-long-poll.ts#L7) |
| worker 结束后的资源 | 默认自动关闭（宽限 2 分钟），`--keep-open` / 新 workspace 默认保留；输出归档后仍可 `worker-read` | [worker-auto-close.ts:56](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orchestration/workers/worker-auto-close.ts#L56)、[orchestration-worker-specs.ts:50](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration-worker-specs.ts#L50)、[:86](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/orchestration-worker-specs.ts#L86) |

贯穿这些的一条安全原则写在指南里：沉默、超时或“无法验证的存活状态”本身从不证明进程已退出，也不授权自动恢复（[skill-guides/orchestration.md:172](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L172)）。代码里对应的就是那一组 `*_unknown` 状态和“fence 而不是 kill”的 `worker-abandon`。

## 5. Skills 分发

### 5.1 三层结构

| 层 | 位置 | 内容 | 何时到达 agent |
| --- | --- | --- | --- |
| discovery stub | `skills/<name>/SKILL.md` | frontmatter（name + 触发描述）+ “如何选定 CLI 可执行文件” + “运行 `ORCA skills get <name>`” | 安装进各 agent 的 skills 目录，常驻 |
| stub 模板 | `skill-stubs/<name>.md` + `skill-stubs/_shared/cli-resolution.md` | 带 `<!-- shared: resolver -->` 占位的源文件 | 仅构建期（推断：由 `config/scripts/skills/` 下的生成脚本展开为上一层，未读脚本） |
| 版本匹配指南 | `skill-guides/<name>.md` 及 `references/*.md` | 真正的操作手册 | 编译进 CLI，运行 `skills get` 时打印 |

stub 的正文明确说自己只是“加载与本会话所用 Orca 可执行文件版本匹配的指南”（[skills/orchestration/SKILL.md:22](https://github.com/stablyai/orca/blob/v1.4.301/skills/orchestration/SKILL.md#L22)）。指南被生成为 TS 常量打进 CLI（[bundled-skill-guides.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/skills/bundled-skill-guides.ts#L1)），`skills list / get` 是纯本地命令（[skills.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/skills/skills.ts#L7)）；`skills get` 还会按宿主已启用的 capability 过滤指南里的条件块，只有文本里确实有这种块时才去问一次 runtime（[skill-guide-get.ts:19](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/skills/skill-guide-get.ts#L19)）。

这个拆分解决的是**skill 文档与 CLI 版本漂移**：装在 `~/.claude/skills` 里的文件可能很旧，但它只负责“触发 + 找到正确的二进制”，协议细节永远从将要执行命令的那个二进制里取。指南再用 `references/` 做按需加载（DAG、远端放置、恢复清理等各一个文件，[skill-guides/orchestration.md:181](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orchestration.md#L181)），控制常驻上下文。

### 5.2 安装到各 agent

- 落点规则：规范根目录是 `<scope>/.agents/skills`；`SKILL_INSTALL_PROVIDERS` 表里 `globalSegments` 为 null 的 agent（Codex、Gemini CLI、Muse 等）直接读规范根，其余有自己的目录，例如 Claude Code 是 `.claude/skills`（可被 `CLAUDE_CONFIG_DIR` 重定位）、Cursor 全局是 `.cursor/skills`（[skill-install-providers.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/skills/installation/skill-install-providers.ts#L13)、[skill-provider-destinations.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/providers/skill-provider-destinations.ts#L34)）。只给检测到的 provider 安装；`--agent universal` 表示只写共享目录（[bundled-skill-install-command.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/skills/bundled-skill-install-command.ts#L36)）。
- 流程是 **plan → 按 plan 摘要执行**：`previewBundledSkillInstall` 产出计划，`installBundledSkills(input, planDigest)` “按预览摘要执行，绝不按客户端提供的操作执行”（[bundled-skill-installation.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-installation.ts#L25)）。计划里的操作种类是 keep / write / update / link / copy / restore / leave / replace（[bundled-skill-plan.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/skills/bundled/bundled-skill-plan.ts#L9)）。

### 5.3 摘要校验

每个内置 skill 只发一个 `SKILL.md`。构建期生成两份清单（本机 `Resources/skills/` 与仓库 `resources/skills/` 同名）：

- `current-manifest.json`（schemaVersion 3）：每个 skill 的 `packageDigest` 与逐文件 `exactSha256` / `textNormalizedSha256` / `identitySha256`。
- `released-digests.json`（schemaVersion 1）：每个 skill **历史上所有发布过的版本**的摘要列表。

运行期用的是编译进代码的 `BUNDLED_SKILL_SOURCES`（含当前文本与 `releasedDigests`，[bundled-skill-sources.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-sources.ts#L3)）。分类函数对目标目录里的 `SKILL.md` 做 **LF 归一化后的 sha256**（兼容 CRLF 克隆，[bundled-skill-classification.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-classification.ts#L35)），得出：

| 分类 | 判定 | 处理 |
| --- | --- | --- |
| `absent` | 不存在 | 写入 |
| `current` | 目录里只有 SKILL.md 且摘要等于当前版 | 保持 |
| `released` | 只有 SKILL.md 且摘要命中历史发布列表 | 可安全替换 / 删除 |
| `edited` | frontmatter 的 name 是本 skill，但摘要不认识 | 视为用户改过，留着（leave reason `edited`） |
| `other` | 其它内容、符号链接、不可读 | 不碰 |

（[bundled-skill-classification.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-classification.ts#L12)、[:122-136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-classification.ts#L122)；规划阶段另有一个 `other-build` 分类，把“另一个 Orca 构建装的副本”与用户改动区分开，[:15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-classification.ts#L15)）。静默自动更新路径只更新“摘要验证过是 Orca 自己副本”的那些（[bundled-skill-installation.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/skills/bundled-skill-install/bundled-skill-installation.ts#L39)、[runtime-bundled-skill-install.ts:69](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/integrations/skill/runtime-bundled-skill-install.ts#L69)）。“历史摘要白名单”是一个很省事的办法：不需要在用户磁盘上留安装记录，就能区分“旧版原样”与“用户改过”。

## 6. Automations

**数据模型**（[automation-definition.ts:45](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automations/automation-definition.ts#L45)，下列为字段节选，另有 `runContext`、`bot`、`projectId`、`executionTargetId` 等）：

```ts
export type Automation = {
  id: string
  creationKey?: string                 // 创建幂等键
  name: string
  prompt: string                       // 每次运行发给 agent 的提示
  precheck: { command: string; timeoutSeconds: number } | null
  agentId: TuiAgent
  surface?: 'chat' | 'terminal'
  on?: AutomationEventTrigger[]        // 事件触发：connector / webhook / google
  once?: AutomationOnce                // 一次性等待：首个事件或到期后删除
  executionTargetType: 'local' | 'ssh'
  schedulerOwner: 'local_host_service' | 'ssh_bridge' | 'remote_host_service'
  workspaceMode: 'existing' | 'new_per_run'
  workspaceId: string | null
  baseBranch: string | null
  reuseSession: boolean
  timezone: string
  rrule: string                        // 日程用 RRULE 表达
  dtstart: number
  enabled: boolean
  nextRunAt: number
  missedRunPolicy: 'run_once_within_grace'
  missedRunGraceMinutes: number
}
```

- 触发来源三类：定时（RRULE）、手动（`automations run`）、事件（Slack / GitHub / Linear 连接器规则、webhook、Gmail / Calendar 等 Google 事件；类型注释写明 `on` 是“启动 bot automation 的事件”，[automation-definition.ts:69-70](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automations/automation-definition.ts#L69)）。运行记录的 `trigger` 对应 `scheduled | manual | event`（[automation-run.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automations/history/automation-run.ts#L18)、[automation-event-triggers.ts:90](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automation-event-triggers.ts#L90)）。
- `AutomationRun.status`：pending → dispatching → dispatched → completed，另有 `skipped_precheck` / `skipped_missed` / `skipped_unavailable` / `skipped_needs_interactive_auth` / `dispatch_failed`（[automation-run.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/automations/history/automation-run.ts#L7)）。`precheck` 是一条 shell 命令，用来在唤起 agent 之前廉价地判断“这次有没有必要跑”。

**执行入口**：`AutomationService`（主进程内）。`start()` 起一个 60 秒的 `setInterval`，每 tick 调 `evaluateDueRuns()`；启动时做一次“重启补跑”对账（[automation-service.ts:51](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts#L51)、[:113](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts#L113)）。`runNow()` 先落一条 pending 的 run 记录作为确认，再把实际启动丢进该 automation 的串行 lane（[:141](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts#L141)、[:157](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts#L157)）。服务持有三种 launcher：terminal、chat、bot（[:63-69](https://github.com/stablyai/orca/blob/v1.4.301/src/main/automations/automation-service.ts#L63)）。CLI 侧是标准的 CRUD + `run` / `runs` / `cancel-run` / `watch-pr` / `trigger-options`（[handler-group-manifest.ts:60](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/dispatch/handler-group-manifest.ts#L60)）。

Automations 与编排是两套独立机制：automation 的一次 run 只是“按日程起一个 agent 会话并发 prompt”，不经过 Run / Task / Dispatch（推断：automations 目录下未见对 orchestration db 的写入，未做穷尽检索）。

## 7. MCP：管理配置，而不是自己当 MCP server

- 仓库根的 `.mcp.json` 只登记了一个开发用的 `orca-component-fixtures`（stdio，跑 `config/scripts/component-fixtures/fixtures-mcp-server.mjs`），与产品功能无关（[.mcp.json](https://github.com/stablyai/orca/blob/v1.4.301/.mcp.json)）。
- 产品里 Orca 维护一份**宿主级 MCP server 清单**（host list），与 bot 的工具文件同构，保存每个 server 的 id、适用 agent、适用 workspace、是否共享进程等（[mcp-host-list.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/mcp-servers/mcp-host-list.ts#L1)）。`orca mcp list` 只读展示它（[specs/mcp.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/mcp.ts#L7)）。
- 把清单交给 agent 的两种方式：
  1. **会话启动时注入**：带保存的 header 或由 Orca 托管登录的 server，不把密钥放进 CLI 的 argv / env / 配置，而是换成 “Orca 本地 relay 地址 + token”（`ORCA_MCP_TOKEN` / `ORCA_BOT_TOOLS_TOKEN`）（[session-mcp-tools.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/mcp-servers/session-mcp-tools.ts#L1)）。
  2. **写进 agent 自己的 MCP 配置文件**：Grok、Cursor、Droid、Antigravity 的终端 CLI 只读自己的文件，用户逐个 agent 同意后，Orca 在其中为每个 server 维护一条 `orca mcp connect <id> --agent <agent>` 条目，server 删除 / 关闭 / 撤回同意时再移除，不碰用户或其它 Orca 的条目（[mcp-agent-file-sync.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/mcp-servers/agent-files/mcp-agent-file-sync.ts#L1)、[mcp-servers.ts:75](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/mcp-servers/mcp-servers.ts#L75)）。
- 因此 hidden 的 `mcp connect` / `mcp exec` / `mcp env` / `mcp stdio-bridge` 都是“被写进配置、没人手敲”的桥接命令：`orca` CLI 在这里充当一个 stdio MCP 代理进程（[specs/mcp.ts:16-45](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/mcp.ts#L16)、[mcp-stdio-bridge.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/mcp/mcp-stdio-bridge.ts#L1)）。

结论：Orca **管理并中转第三方 MCP server**；它自身的能力（workspace、终端、编排、浏览器…）是通过 **CLI + skill** 暴露给 agent 的，没有把这些做成 MCP tool。

## 设计取舍与可借鉴点

1. **用 CLI + skill 而不是 MCP / 进程内工具当 agent 接口。** 好处：任何能跑 shell 的 agent 都能接入，不依赖各家的 tool 协议；`--help`、`notes`、`agent-context` 天然可自描述。代价：每次调用冷启动一个进程（所以有 handler 懒加载、独立 Node 宿主）、身份只能靠环境变量传递（所以有一整套 fence）。自己做工作台时，如果目标是“多家 agent 混用”，这条路线比给每家写 adapter 省事得多。
2. **stub 常驻、指南随二进制。** 把“何时触发”和“怎么做”拆开，彻底规避了已安装 skill 与 CLI 版本不一致的问题，还顺带实现了按 capability 裁剪文档。
3. **编排 = 持久化邮箱 + 角色地址 + 显式状态机。** 所有跨 agent 通信先落 SQLite 再通知，`run:` / `dispatch:` 这类角色地址把“谁”与“在哪个终端”解耦，重启、handle 换发、会话重开都不丢信。相比直接往对方终端里敲字，这是可靠性的根本来源。
4. **推模型：结束回合，等平台唤醒。** 明确禁止 coordinator 轮询，把“等待”的成本从 LLM token 转移到平台。前提是平台能可靠地唤醒一个空闲 agent——对终端 agent 这意味着要处理“什么时候往 PTY 里写字和按 Enter 是安全的”，源码里这部分复杂度很高，值得提前评估。
5. **正文不进 PTY，只进 pointer。** 终端里只写一行“去 check”，正文由 agent 主动拉取。这样不怕长文本被 TUI 截断或转义，也让“是否已读”有了确定的落点（`check` 的 Delivery）。
6. **完成权限绑定到 pane + 进程 incarnation。** `worker_done` 不是谁都能替别人发，重试后的旧 worker 发来的完成会被判 `stale_dispatch`。多 agent 系统里“谁有权宣布任务完成”很容易被忽略。
7. **所有 mutation 幂等可查询。** 客户端生成 request id，服务端落 receipt，失败信息里直接给出“原样重试该用的命令”。面向 LLM 调用方时尤其重要，因为它们遇到超时的本能反应是换个参数再来一次。
8. **诚实的“未知”状态。** `start_unknown`、`stop_unknown`、`unverifiable` 存活、`abandon`（只 fence 不宣称已停止）——宁可把不确定暴露给 coordinator，也不做可能误杀的自动清理。回执里的 `effects` / `residualResources` 让“半成功”的启动可恢复。
9. **从自动调度器退回原语。** 确定性 Coordinator 循环被退役，说明在他们的场景里，LLM coordinator + 好的原语比平台内置 DAG 调度更实用。做 MVP 时可以直接跳过调度器。
10. **本地鉴权很轻。** 一个随机 token 放在用户私有文件里 + 0600 socket，够用且无配置；但安全边界就是“同一 OS 用户”，任何本用户进程都是 owner。需要更细粒度（例如限制某个 worker 只能动自己的 workspace）时，得像 Orca 那样在 method 层再做 access 声明。

## 未核实与待深入

- **readiness 判定**：`handOverWhenReady` / `worker-start-waits` 如何判断终端里的 agent TUI “已就绪可接收 prompt”（hook、标题、屏幕内容？）没有读，只看到调用点。
- **终端 prompt 写入的边角**：4.4 已核实 bracketed paste 整帧写入、Enter 时机与 `acceptQueued` 语义；render gate 的判定、per-agent 延时常数、Windows Antigravity 的暂存文件路径、插件 hook 如何改写文本未展开。
- **联邦 / 跨机编排**（`--on <server>`、`federation/`、`legacy-remote*/`、`peer_mail_*` 表）完全未展开，只知道远端 worker 限终端模式、回执留在拥有 worker 的那台 server 上。
- **WebSocket E2EE 握手、配对码格式、设备注册**未读。
- **decision gate、ask 的阻塞语义、bot 之间的 item / 邮件规则**只从 spec 与指南文字了解，未读实现。
- **mutation executor 内部**（payload_hash 比对、pending receipt 在重启后的处理）未读，只读了外层包装与表结构。
- **并发上限**：“现行模型无硬性并发闸门”是基于未在 worker-start 路径看到计数拒绝得出的推断，没有做穷尽检索；RPC 连接池上限是确定的。
- **skill stub 的生成脚本**（`config/scripts/skills/bundle-generation/`）未读，`skill-stubs` → `skills` 的展开关系是根据占位注释与内容一致性推断的。应用启动时何时触发 skill 自动更新也未追到调用点。
- **Automations**：due-run 计算、事件触发与 Orca Cloud 的配合、`ssh_bridge` 调度、run 完成判定（completion watcher）都只看了类型与入口；其持久化所在的 `Store` 未读。
- 本机运行的只读命令仅有 `orca --version`、`orca --help` 与 `orca orchestration brief --help`（与 spec 一致），未对其余子命令逐个核对 help 与源码的一致性。
