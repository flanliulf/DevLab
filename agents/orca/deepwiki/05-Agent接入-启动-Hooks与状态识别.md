# 05 Agent 接入、启动、Hooks 与状态识别

基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。

**结论先行**

- Orca 的“自带 agent（BYO）”没有统一的 `Provider` 接口，而是**三张彼此独立的注册表**：TUI 启动目录（47 种 CLI 的声明式配置）、托管 Hook 安装器表（23 种）、结构化 Chat 运行时目录（Pi RPC / Codex app-server / Claude SDK 三条内建，加 22 条 ACP，共 25 条）。一个 agent 可以只出现在第一张表里（纯终端跑），接入深度逐级递增。
- 状态识别的主通道是 **“往 agent 自己的配置里装 hook → hook 脚本用 curl 向主进程的 loopback HTTP 服务 POST 事件”**。身份靠 PTY 环境变量（`ORCA_PANE_KEY` 等）回传，端口与令牌靠一个可被 shell `source` 的 endpoint 文件发布，Orca 不在线时落盘到 spool 文件。
- Hook 之外还有三层兜底：终端内带的 **OSC 7501 Program Status 协议**、**终端标题字形/关键词启发式**、以及一套可热更新的 **JSON 屏幕规则引擎**（只用于“终端是否可接受输入”的判定）。优先级是 hook 胜出，hook 静默 2 分钟后才让位给 OSC 7501。
- 对用户配置的侵入是**可识别、可回收**的：只匹配“确属 Orca 的命令”做增删，写入走临时文件 + 原子 rename + 一份滚动备份；settings.json 里的命令是一段自带降级的 shell 单行，脚本不存在或不在 Orca pane 中时只排空 stdin 并输出 `{}`。
- 多账号切换的手法是**换配置目录而不是换 HOME**：Claude 走 `CLAUDE_CONFIG_DIR` 指向 `userData/claude-profiles/<id>/home`，Codex 走 `CODEX_HOME` 指向 `userData/codex-accounts/<id>/home` 或镜像目录；共享面用符号链接/拷贝回连到用户真实目录。
- 用量有两条线：限流窗口来自 Claude statusline 推送、Claude OAuth usage 接口、Codex app-server 的 `account/rateLimits/read`；token 成本统计则是离线扫描各 agent 的 transcript/rollout 文件。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/shared/agent-launch/catalog/` | `TuiAgent` 联合类型与 `TUI_AGENT_CONFIG` 声明式启动目录 |
| `src/shared/agent-launch/startup/` | 命令行拼装、prompt 注入、resume / fork argv、composer 就绪探测 |
| `src/shared/agent-launch/permissions/` `choices/` | 权限模式与模型等“选择项”到 CLI 参数的编译与冲突裁决 |
| `src/main/agent-launch/` | 启动执行器：决定走 Chat（structured）还是终端，并创建对应 surface |
| `src/main/agent-hooks/installation/` | 托管 hook 安装器注册表、命令归属判定、hooks.json 原子写、脚本生成 |
| `src/main/agent-hooks/server/` | loopback HTTP hook 服务、状态行存储、hook 与 OSC 7501 的优先级 |
| `src/shared/agent-hook-listener/` | 各 provider 的“事件 → 状态”归一化、请求信封、endpoint / spool 传输 |
| `src/shared/agent-status/` | 状态类型、标题启发式、进程识别、生命周期转移 |
| `src/shared/program-status/` | OSC 7501 协议解析与到 agent 状态的投影 |
| `src/main/runtime/agent-state-rules/` | 屏幕/标题/文本锚点规则引擎与每 agent 的 JSON 规则 |
| `src/main/claude/` `codex/` `opencode/` `pi/` `antigravity/` 等 | 各 agent 专属的 hook 服务、Chat 传输、账号与历史处理 |
| `src/main/provider-process/`、`native/provider-exec/` | 结构化 provider 子进程的监管与 POSIX 门控 exec 小程序 |
| `src/main/ai-vault/`、`src/main/ai-vault-search/` | 会话文件扫描（History）与全文检索索引 |
| `src/main/claude-accounts/`、`src/main/codex-accounts/` | 多账号的配置目录路由与登录 |
| `src/main/rate-limits/`、`src/main/claude-usage/`、`src/main/codex-usage/`、`src/main/usage/` | 限流窗口读取与 token 用量统计 |
| `src/main/runtime/push/notifications/`、`src/main/ipc/notifications/` | 手机推送与桌面原生通知入口 |

## 1. Agent 清单与抽象

### 1.1 三张注册表

```mermaid
flowchart LR
  subgraph Catalog["启动目录 47 种"]
    TA["TuiAgent 联合类型"]
    TC["TUI_AGENT_CONFIG"]
  end
  subgraph Hooks["状态集成"]
    HR["MANAGED_AGENT_HOOK_INSTALLERS 23 种"]
    PL["插件与扩展 OpenCode Mimo Pi OMP Prime"]
    RT["hook 路由表 28 个 source"]
  end
  subgraph Structured["Chat 运行时目录 25 条"]
    PI["Pi RPC"]
    CX["Codex app-server"]
    CL["Claude SDK"]
    ACP["ACP 22 种 如 grok opencode omp antigravity"]
  end
  TA --> TC
  TC --> PTY["PTY 终端 pane"]
  HR --> HS["AgentHookServer loopback HTTP"]
  PL --> HS
  RT --> HS
  PTY -. "hook 脚本 curl POST" .-> HS
  PTY -. "OSC 7501 与标题" .-> ST["状态行存储"]
  HS --> ST
  Structured --> PP["provider-process 监管子进程"]
  PP --> ST
  ST --> UI["侧边栏 通知 编排"]
```

- **启动目录**：`TuiAgent` 是一个 47 成员的字符串联合，从 `claude`、`codex`、`opencode`、`pi`、`antigravity`、`grok` 到 `aider`、`goose`、`kiro` 等（[src/shared/agent-launch/catalog/tui-agent.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent.ts#L1)）。每个成员在 `TUI_AGENT_CONFIG_SOURCE` 里有一条声明式记录（[tui-agent-config.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config.ts#L17)），字段见下文。
- **托管 hook 目标**：`AGENT_HOOK_TARGETS` 列出 23 个可安装 hook 的 agent（[agent-hook-types.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/configuration/agent-hook-types.ts#L3)），与同文件里五张并列的元组表对应：安装（23）、脚本刷新（21，Amp / Hermes 的插件另行管理故不在内）、移除（23）、异步移除（仅 Grok 一项）、状态读取（23）（[managed-agent-hook-registry.ts:57](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L57)、[:83](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L83)、[:108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L108)、[:134](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L134)、[:138](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L138)）。OpenCode、OpenCode2、Mimo、Pi、OMP、Prime Agent 不在这张表里，它们走“插件/扩展”通道（在 PTY 环境装配时写入，见 3.2），但共享同一个 HTTP 服务：路由表里有 28 个 `/hook/<source>`，即 23 个安装器目标去掉经 `/hook/claude` 上报的 openclaude（其 hook 服务未指定 source，默认 `claude`，[claude/hooks/hook-script.ts:48](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-script.ts#L48)）、再加上这 6 个（[source-routing.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/source-routing.ts#L3)）。合计约 29 种 agent（约六成）有精确的状态集成。
- **结构化 Chat 运行时**：`STRUCTURED_AGENT_RUNTIME_CATALOG` 由 `pi`、`codex`、`claude` 三条内建项加上 `ACP_LAUNCH_SPECS.map(...)` 组成（[structured-agent-runtime-metadata.ts:169](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-runtime-metadata.ts#L169)、[:209](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-runtime-metadata.ts#L209)）。`ACP_LAUNCH_SPECS` 共 22 条：grok、opencode、opencode2、omp、antigravity、copilot、kimi、cursor、hermes、kiro、goose、auggie、kilo、mimo、gemini、droid、qwen-code、cline、devin、codebuddy、dsh、qoder-cn（[acp-launch-registry.ts:179](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L179)；前几条定义见 [:55](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L55)、[:118](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L118)、[:142](https://github.com/stablyai/orca/blob/v1.4.301/src/main/acp/launch/acp-launch-registry.ts#L142)）。

### 1.2 `TuiAgentConfig`：把“各家 CLI 的怪癖”数据化

启动目录的核心是一个纯数据类型（[tui-agent-config-types.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config-types.ts#L26)）：

```ts
export type TuiAgentConfig = {
  detectCmd: string                       // PATH 上用哪个可执行文件判定“已安装”
  launchCmd: string                       // 默认等于 detectCmd
  expectedProcess: string                 // 前台进程识别用
  promptInjectionMode: AgentPromptInjectionMode  // argv / flag-prompt / stdin-after-start ...
  argvPromptSeparator?: '--'              // 防止 prompt 被当成 flag 或子命令
  draftPromptFlag?: string                // 如 Claude 的 --prefill，只填不发
  preflightTrust?: 'claude' | 'codex' | ...      // 启动前预写“信任此目录”
  draftPasteReadySignal?: DraftPasteMarkerSignal // composer 就绪信号
  submitRetryDelayMs?: number             // Enter 被吞时的补按
  ...
}
```

几个有代表性的条目：Claude 用 `argv` 注入并带 `--` 分隔符、`--prefill` 草稿、`claude-composer-prompt` 就绪信号（[tui-agent-config.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config.ts#L18)）；Codex 同样 `argv` + `--`，就绪超时放到 20 秒并在 1.2 秒后盲补一次 Enter（[:65](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config.ts#L65)）；OpenCode 用 `flag-prompt`，粘贴与提交使用两个不同的就绪信号（[:89](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config.ts#L89)）。每个非显然字段旁都带 issue 编号的 Why 注释，这张表本质上是“与 47 个 TUI 打交道踩过的坑”的结构化沉淀。

### 1.3 新增一种 agent 要做什么

按接入深度递增，下表每一级都是可选的增量。

| 级别 | 需要动的地方 | 获得的能力 |
| --- | --- | --- |
| L0 能启动 | `TuiAgent` 加成员；`TUI_AGENT_CONFIG_SOURCE` 加一条（[tui-agent-config.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/catalog/tui-agent-config.ts#L17)） | 检测安装、在 pane 里启动、注入首条 prompt |
| L1 能恢复 | `getAgentResumeArgv` 加分支，可选 `FORK_ARGV`（[agent-resume-argv.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L9)、[:97](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L97)） | 休眠后按会话 ID 恢复、分叉 |
| L2 启发式状态 | `agent-state-rules/<agent>.json`、标题识别 `agent-status/title/providers/` | 无 hook 时的 idle / blocked 判定 |
| L3 hook 状态 | `src/main/<agent>/hook-service.ts` 实现 `install` / `remove` / `getStatus` / `refreshManagedScripts`，登记到注册表的安装 / 刷新 / 移除 / 状态元组表；`AGENT_HOOK_TARGETS`、`source-routing.ts` 路由、`agent-hook-listener/providers/<agent>/` 事件归一化 | 精确的 working / waiting / done、prompt、工具、会话 ID |
| L4 历史 | `AI_VAULT_AGENT_SOURCES` 加一条发现规则（[session-scanner-agent-sources.ts:83](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L83)）并写解析器 | History 面板与全文检索 |
| L5 Chat UI | ACP agent 加一条 `AcpLaunchSpec`；非 ACP 则实现 `StructuredAgentRuntimeAdapter` 并进 catalog（[structured-agent-runtime-registration-types.ts:37](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-session/installation/structured-agent-runtime-registration-types.ts#L37)） | 原生 Chat 界面 |
| L6 用量 | `src/main/rate-limits/providers/<agent>/` 增加 fetcher | 限流窗口展示 |

安装器的契约很薄：元组 `[agent, (options?) => AgentHookInstallStatus | Promise<...>]`，返回值描述 `installed / not_installed / partial / error / skipped` 以及配置文件路径（[managed-agent-hook-registry.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-registry.ts#L35)、[agent-hook-types.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/configuration/agent-hook-types.ts#L30)）。

## 2. 启动：命令行如何拼出来

### 2.1 命令拼装

`resolveAgentLaunchCommand` 是终端路径的统一出口（[tui-agent-launch-command.ts:77](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L77)）。它的输入有四层，后者可覆盖前者：

1. **可执行文件**：用户的 `cmdOverrides[agent]`，否则取目录里的 `launchCmd`（[:91](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L91)）。
2. **原始参数** `agentArgs`：设置里的默认 CLI 参数，按当前 shell 语法分词。
3. **会话选项** `sessionOptions`：模型、effort、权限模式等，经 `resolveAgentSessionOptionLaunch` 编译成各家 flag（[:122](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L122)）。当选项要覆盖原始参数时，先从原始参数里剔除被覆盖的 flag，再把新 flag 插到 `--` 终止符之前（[:155](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L155)、[:211](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L211)）。
4. **命令覆盖冲突检查**：如果用户的命令覆盖里已含模型/权限 flag 且与本次选择不一致，直接拒绝启动而不是静默取其一（[:130](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L130)）。

函数同时返回一份 `resumeLaunch`：只保留权限参数和幸存的原始 pin，模型等一次性选项不带入，供日后恢复时复用；唯一例外是 Antigravity，恢复时必须带回 `--model`，否则自定义模型报 “model is empty”（[:170](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L170)）。此外还有按 agent 的终端适配参数，例如非 Windows 下给 Codex 追加 `-c disable_paste_burst=true`（[:31](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/tui-agent-launch-command.ts#L31)）。

**权限模式**不是统一抽象，而是每家维护一份“权限载体 flag 清单”，用于识别和剔除用户参数中的冲突项：Claude 的 `--permission-mode`、`--dangerously-skip-permissions`，Codex 的 `-a / --ask-for-approval / -s / --sandbox / --yolo`，Grok 的 `--permission-mode / --always-approve`，Gemini 的 `--approval-mode` 等（[agent-permission-args.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/permissions/agent-permission-args.ts#L22)、[:67](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/permissions/agent-permission-args.ts#L67)）。

**Resume / Fork** 是一张纯映射表，输入是 hook 采集到的 `providerSession`：

| agent | resume argv | fork argv |
| --- | --- | --- |
| claude | `claude [--effort X] --resume <id>` | `claude --resume <id> --fork-session` |
| codex | `codex resume <id>` | `codex fork <id>` |
| opencode | `opencode --session <id>` | 经 Chat 侧 ACP `session/fork` |
| pi | `pi --session <transcriptPath>` | `pi --fork <transcriptPath>` |
| antigravity | `agy --conversation <id>` | 无 |
| grok | `grok --resume <id>` | `grok --resume <id> --fork-session` |

来源：[agent-resume-argv.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L18)、[:97](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L97)、[:107](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/startup/agent-resume-argv.ts#L107)。Fork 的注释点明了动机：让 Chat 与终端不会同时写同一个会话。`providerSession` 还带 `cwd`、`effort`、`permissionMode`，恢复时在 agent 当初运行的目录里执行，并回放 Claude 的实时 effort（[agent-session-resume.ts:46](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/agent-session-resume.ts#L46)）。

### 2.2 环境变量：pane 身份与 hook 坐标

PTY 生成时由主进程盖章，而不信任渲染进程传来的 key（[spawn-pane-env.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/spawn-pane-env.ts#L40)）：

| 变量 | 含义 |
| --- | --- |
| `ORCA_PANE_KEY` | `tabId:leafId`，状态行的主键 |
| `ORCA_TAB_ID`、`ORCA_WORKTREE_ID` | tab 与工作区归属 |
| `ORCA_AGENT_LAUNCH_TOKEN` | 本次“有配置的启动”的一次性身份，把 hook 事件绑定到具体那次启动（[agent-launch-token.ts:2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-launch/agent-launch-token.ts#L2)） |
| `ORCA_AGENT_HOOK_PORT / TOKEN / ENV / VERSION / TRANSPORT / ENDPOINT`（另有 `OPENCODE_TUI`） | hook 服务坐标，由 `buildPtyEnv` 生成（[server-runtime-env.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-runtime-env.ts#L13)） |

装配时先**删除继承来的 hook 坐标**再注入本 pane 的，避免嵌套 Orca 或 dev 实例互相偷事件（[assembly.ts:121](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L121)）。账号相关的 `CLAUDE_CONFIG_DIR` / `CODEX_HOME` 也在这一层合入，见第 5 节。

### 2.3 分叉点：Chat 还是终端

分叉发生在启动执行器里，输入是同一个 `AgentLaunchIntent`，输出二选一（[agent-launch-surface.ts:2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/contracts/agent-launch-surface.ts#L2)）：

```ts
if (settled.mode === 'structured') {
  const session = await surfaces.createStructuredSession({ worktreeId, agent, ... })
  return { outcome: { kind: 'structured', sessionId, handle } }
}
return createTerminalSurface(execution, workspace)   // -> surfaces.createTerminalAgent
```

来源：[agent-launch-executor.ts:270](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-launch/agent-launch-executor.ts#L270)、[:301](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-launch/agent-launch-executor.ts#L301)。决定 `mode` 的规则集中在 `resolveStructuredNativeChatSupport`：用户偏好是“每 agent 覆盖优先于全局默认 surface”（[structured-native-chat-launch-route.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/choices/structured-native-chat-launch-route.ts#L58)），但以下情况一律降级回终端：SSH 执行主机、复用已有终端、agent 未在宿主注册结构化会话、启动目录在工作区之外、WSL 项目运行时、宿主或客户端未声明对应 capability（[:73](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/choices/structured-native-chat-launch-route.ts#L73)）。也就是说**终端是永远可用的兜底面**，Chat 是有条件的增强。

两条路径在进程层的差异：

- 终端路径：在 PTY 的 shell 里敲出 2.1 的命令行，agent 自己画 TUI，Orca 靠 hook / OSC / 标题旁路观察。
- Chat 路径：Orca 作为父进程直接 spawn 协议化的子进程，例如 `codex ... app-server`（[codex-structured-launch-resolution.ts:231](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-launch-resolution.ts#L231)）、`pi --mode rpc`（[rpc-launch.ts:179](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/rpc/launch/rpc-launch.ts#L179)）、Claude 经 `@anthropic-ai/claude-agent-sdk`（[claude-agent-sdk-process-spawn.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/child-process/claude-agent-sdk-process-spawn.ts#L7)）。句柄里的 `transport` 字段区分 `claude-sdk` / `codex-app-server` 等 ID 命名空间（[agent-session-provider-handle.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle.ts#L34)）。这些子进程由 `src/main/provider-process/` 监管；POSIX 上经 `native/provider-exec/provider-exec.c` 这个小父进程 fork 出 leader、等到 owner 的 GO 才 exec CLI，并负责回收与上报退出状态（[provider-exec.c:1](https://github.com/stablyai/orca/blob/v1.4.301/native/provider-exec/provider-exec.c#L1)）。Chat 侧的会话协议细节见另一页。

## 3. 状态识别

### 3.1 状态模型与信号通道

对外只有四个状态（[agent-status-types.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/contracts/agent-status-types.ts#L31)）：

```ts
export const AGENT_STATUS_STATES = ['working', 'blocked', 'waiting', 'done'] as const
```

`waiting` 是“本轮内等人”（授权、提问），`blocked` 是“轮次之外卡住”（如登录），区分依据见 OSC 7501 投影：turn-scoped 的 kind 映射为 `waiting`，否则 `blocked`（[agent-status-projector.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/program-status/agent-status-projector.ts#L58)）。状态行 `AgentStatusEntry` 除状态外还携带 prompt、当前工具名与输入预览、最后一条 assistant 消息、子 agent 列表、`providerSession`、是否被中断等（[agent-status-types.ts:54](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/contracts/agent-status-types.ts#L54)）。

信号来源共五类：

| 通道 | 载体 | 能提供什么 | 定位 |
| --- | --- | --- | --- |
| 托管 hook / 插件 / 扩展 | loopback HTTP POST | 状态、prompt、工具、回复、会话 ID、模型、子 agent | 主通道 |
| OSC 7501 Program Status | PTY 输出流内的转义序列 `ESC ] 7501 ;` | 状态、blocked 的 kind、一行 msg、子记录 | hook 的兜底与并行 facet |
| OSC 9999 | PTY 输出流 | 直接携带 Orca 状态 payload | 有解析器（[agent-status-osc.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/transport/agent-status-osc.ts#L8)），仓库内除测试外未找到写入方；OSC 7501 投影后的 payload 复用这条入口，两者按字节序合并（[agent-status-projector.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/program-status/agent-status-projector.ts#L1)、[terminal-agent-status-processor.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/program-status/terminal-agent-status-processor.ts#L41)） |
| 终端标题 | OSC 标题 | `working / permission / idle` 三态 | 无 hook agent 的启发式 |
| 屏幕规则 | 终端屏幕行、文本尾、标题 | `idle / hold / blocked` | 仅供“终端等待”判定 |

仓库内 README 把前两者的关系说得很直接：hooks win，OSC 7501 在 hook 关闭、未安装、无集成、或 hook 静默 2 分钟时补位（[agent-hooks/README.md:11](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/README.md#L11)）。并且解释了为什么 agent 不能只靠 OSC 7501：协议里没有 prompt、工具输入、assistant 回复、模型和 provider 会话 ID 字段，而原生 Chat、恢复、侧边栏预览和通知文案都依赖它们（[README.md:76](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/README.md#L76)）。

### 3.2 Hook 装到哪里

| agent | 写入位置 | 形态 |
| --- | --- | --- |
| Claude | `~/.claude/settings.json` 的 `hooks` 与 `statusLine`；脚本 `~/.orca/agent-hooks/claude-hook.sh`、`claude-statusline.sh` | 每个事件追加一条 command hook（[hook-settings.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-settings.ts#L62)、[:224](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-settings.ts#L224)） |
| Claude 备用 | `userData/claude-hook-plugin/orca-status-hooks/` | 一个 Claude 插件目录，供 Orca 没装过 hook 的自定义 `CLAUDE_CONFIG_DIR` 使用（[claude-hook-plugin.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-hook-plugin.ts#L40)） |
| Codex | 脚本 `~/.orca/agent-hooks/codex-hook.sh`（Windows 为 `.cmd`，[codex-hook-identity.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-identity.ts#L39)）；条目写进“本次启动生效 home”的 `hooks.json`：真实 `~/.codex` 或 Orca 管理的 home，默认是镜像目录 `userData/codex-runtime-home/home`（[codex-hook-definition.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-definition.ts#L43)、[:161](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-definition.ts#L161)）。分两路：启动 reconcile 与 PTY 装配只在“下一个 pane 用真实 home”时改 `~/.codex`（[codex-hook-reconcile.ts:141](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/reconciliation/codex-hook-reconcile.ts#L141)、[assembly.ts:285](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L285)）；托管账号或镜像 home 则在每次启动 Codex 前经 `prepareRuntimeHomeForLaunch` 装进该 home（[codex-runtime-home-launch-preparation.ts:85](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/configuration/homes/codex-runtime-home-launch-preparation.ts#L85)、[codex-hook-service-implementation.ts:165](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/installation/codex-hook-service-implementation.ts#L165)） | 另需在同一 home 的 `config.toml` 里写 hook 信任哈希，且“先写批准再写条目，条目写失败则回滚批准”（[codex-real-home-hook-install.ts:72](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/reconciliation/codex-real-home-hook-install.ts#L72)）；哈希优先用 Codex 自己给出的，取不到时用本地计算值临时顶替（[codex-hook-definition.ts:100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-definition.ts#L100)）。Chat 路径的 app-server 则带参数关闭 Orca hook（[codex-structured-launch-resolution.ts:231](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/structured/launch/codex-structured-launch-resolution.ts#L231)） |
| OpenCode / OpenCode2 | 不进启动 reconcile，而是在 PTY 环境装配时安装（[opencode-config.ts:90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/opencode-config.ts#L90)）：默认向 `$XDG_CONFIG_HOME/opencode`（缺省 `~/.config/opencode`）的 `plugins/` 写 `orca-opencode-status.js` 及一份 TUI 副本（[opencode-config-directory.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-launch/plugins/opencode/opencode-config-directory.ts#L5)、[hook-service.ts:132](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/hook-service.ts#L132)）；若用户的 `OPENCODE_CONFIG_DIR` 指向别处，则在 `userData/opencode-config-overlays/<sha256>/` 建 overlay：配置项以链接镜像、`plugins/` 保持真实目录，再把环境变量改指 overlay（[hook-service.ts:141](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/hook-service.ts#L141)、[:229](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/hook-service.ts#L229)）。OpenCode2 用 `orca-opencode2-status.js` 与 `opencode2-config-overlays`（[:319](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/hook-service.ts#L319)） | 进程内插件：订阅 `session.idle`、`permission.asked`、`question.asked` 及对应的 replied / rejected、busy / retry 状态（[status-plugin-lifecycle-source.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/plugin-source/status-plugin-lifecycle-source.ts#L17)）；每次上报前重读 endpoint 文件，用 `fetch` 带 `X-Orca-Agent-Hook-Token` 头 POST JSON（[status-plugin-post-source.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/plugin-source/status-plugin-post-source.ts#L5)、[:30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/opencode/status-hooks/plugin-source/status-plugin-post-source.ts#L30)） |
| Pi / OMP / Prime Agent | 同样在 PTY 环境装配时写入（[assembly.ts:178](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L178)）：`<agentDir>/extensions/`，agentDir 默认 `~/.pi/agent`、`~/.omp/agent`、`~/.prime/agent`（[titlebar-extension-service.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/managed-extensions/titlebar-extension-service.ts#L41)）。Pi / OMP 写三个文件 `orca-titlebar-spinner.ts`、`orca-prefill.ts`、`orca-agent-status.ts`，Prime 只写最后一个；文件首行带 `@orca-managed-pi-extension` 标记，无标记的同名用户文件跳过（[:85](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/managed-extensions/titlebar-extension-service.ts#L85)、[:123](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/managed-extensions/titlebar-extension-service.ts#L123)）；OMP 写不进时退到 `userData/omp-managed-status-extension/` 并经 `ORCA_OMP_STATUS_EXTENSION` 指过去（[:107](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/managed-extensions/titlebar-extension-service.ts#L107)） | 扩展用 `fetch` POST 到 `/hook/pi`、`/hook/omp` 或 `/hook/prime-agent`，WSL 回环失败时改走宿主 `curl.exe`（[agent-status-extension-source.ts:266](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pi/managed-extensions/agent-status/agent-status-extension-source.ts#L266)）。事件为 Pi 自有名：`before_agent_start` / `agent_start` / `tool_*` / `message_end` 映射 `working`，`agent_end` 映射 `done`，`ui_prompt_start` 映射 `waiting`，ask 工具与 OMP 审批映射 `blocked`（[pi-family-events.ts:63](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/pi-family/pi-family-events.ts#L63)） |
| Grok | `<GROK_HOME>/hooks/orca-status.json`（[grok/hook-service.ts:49](https://github.com/stablyai/orca/blob/v1.4.301/src/main/grok/hook-service.ts#L49)） | 独立 hook 文件 |
| Antigravity | hooks.json + 共享脚本 `antigravity-hook-post.cjs`（[antigravity/hook-service.ts:82](https://github.com/stablyai/orca/blob/v1.4.301/src/main/antigravity/hook-service.ts#L82)） | command hook |

Claude 订阅的事件集：`SessionStart`、`UserPromptSubmit`、`Stop`、`StopFailure`、`SubagentStart`、`SubagentStop`、`TeammateIdle`、`PreToolUse`、`PostToolUse`、`PostToolUseFailure`、`PermissionRequest`、`PostCompact`，外加 `Elicitation` / `ElicitationResult`、`SessionEnd`、`PostToolBatch`（[claude-managed-hook-events.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-managed-hook-events.ts#L13)、[:94](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-managed-hook-events.ts#L94)）。每个事件有最低 CLI 版本表，因为旧版 Claude 遇到未知事件会拒绝整个 settings（连用户 hook 一起失效）：例如 `PreToolUse` 1.0.23、`PermissionRequest` 2.0.45、`PostCompact` 2.1.76、`PostToolBatch` 2.1.118，statusLine 自 1.0.64；版本未知时按 1.0.64 的核心集合处理（[claude-hook-event-versions.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/cli-capabilities/claude-hook-event-versions.ts#L8)、[:46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/cli-capabilities/claude-hook-event-versions.ts#L46)）。`SessionEnd` 虽然 1.0.85 就有，实际要到 2.1.261 才安装（[claude-managed-hook-events.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-managed-hook-events.ts#L71)）。Codex 订阅 `SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`、`PostToolUse`、`SubagentStart`、`SubagentStop`、`Stop`、`Interrupt`（[codex-hook-definition.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-definition.ts#L31)）。

### 3.3 如何不破坏用户配置，以及升级与卸载

**只动自己的条目。** `createManagedCommandMatcher` 以脚本文件名为锚，只认“归属确属 Orca”的命令；注释明确说用户维护的、或只是引用了 Orca hook 的复合命令都不会被删（[managed-hook-command-matching.ts:21](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/commands/managed-hook-command-matching.ts#L21)）。安装时对每个事件执行“先剔除旧的 Orca 条目，再把新条目追加到末尾”，用户的其他 hook 原样保留（[hook-settings.ts:244](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-settings.ts#L244)）。用户若把 Orca 的条目手动改成 `async`，重写时保留这个选择（[managed-hook-command-matching.ts:137](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/commands/managed-hook-command-matching.ts#L137)）。

**写入安全。** `writeHooksJson` 先写唯一命名的临时文件，保留原文件权限位（注释：agent 配置里可能有 API key），内容相同则直接返回以免把唯一的备份轮转掉，改名前写一份 `.bak` 滚动备份并两次断言文件未被并发修改（[hooks-json-write.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/configuration/hooks-json-write.ts#L26)）。settings.json 解析失败时返回 `error` 状态而不是覆盖（[claude/hook-service.ts:119](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hook-service.ts#L119)、[:198](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hook-service.ts#L198)）。

**命令自带降级。** 写进 settings.json 的不是脚本路径，而是一段 shell 单行：检查 `ORCA_PANE_KEY`（或其防清洗别名）非空且 `$HOME/.orca/agent-hooks/<name>.sh` 存在、可读、可执行才调用，否则排空 stdin，需要应答的事件再输出 `{}`（pane 检查可选，例如 `/compact` 后会被回显的那条就不带，[runtime-home-hook-command.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/commands/runtime-home-hook-command.ts#L23)、[posix-hook-command.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/commands/posix-hook-command.ts#L10)）。因此在 Orca 之外直接跑 `claude`，或 Orca 被卸载后残留条目，都不会让 agent 的 hook 失败。之所以必须输出 `{}`，脚本生成处的注释写明：权限类 hook 对空 stdout 是 fail closed（[hook-script.ts:80](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-script.ts#L80)）。

**版本门控与退役。** Claude 的安装计划按 CLI 版本生成：`install` 是该版本认识的事件，`retire` 是需要撤回的 Orca 条目；版本探测失败时 `retire` 为空，避免误删此前按已知版本装好的条目（[claude-managed-hook-events.ts:116](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-managed-hook-events.ts#L116)）。每条托管条目默认带 `timeout: 10`（`MANAGED_HOOK_TIMEOUT_SECONDS`，注释称是独立于 curl 与各家超时的宿主级兜底，[hook-config-schema.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/configuration/hook-config-schema.ts#L26)）；Claude 的 `PermissionRequest` 条目单独放宽到 130 秒（[claude-managed-event-hook.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/claude-managed-event-hook.ts#L16)），Codex 则按其各事件上限再截断（如 Interrupt 3 秒，[codex-hook-definition.ts:83](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/definitions/codex-hook-definition.ts#L83)）。协议版本常量 `ORCA_HOOK_PROTOCOL_VERSION = '1'` 只在线格式变化时才升（[agent-hook-types.ts:53](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/configuration/agent-hook-types.ts#L53)）。

**生命周期。** 启动时若总开关 `agentStatusHooksEnabled` 未关闭则执行 reconcile（[managed-agent-hook-startup.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-startup.ts#L10)、[agent-status-hooks-setting.ts:11](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/configuration/agent-status-hooks-setting.ts#L11)）：先刷新已存在的托管脚本，再探测 CLI 是否在 PATH 上，不在则 `skipped`，在则逐个安装（[managed-agent-hook-controls.ts:139](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-controls.ts#L139)）。一个值得注意的不对称：**启动时开关为关只是跳过，不做移除**，因为设置是按 profile 的而 hook 是用户全局的，启动时移除会打断另一个 Orca 实例的 pane（[:57](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-controls.ts#L57)）；用户显式关闭时才调用 `removeManagedAgentHooks`（[:257](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/managed-agent-hook-controls.ts#L257)）。

### 3.4 事件如何回传：loopback HTTP + endpoint 文件 + spool

```mermaid
sequenceDiagram
  participant A as Agent CLI
  participant S as hook 脚本
  participant E as endpoint.env
  participant H as AgentHookServer
  participant N as provider 归一化
  participant R as 状态行存储
  Note over H: 启动时监听 127.0.0.1 随机端口 生成随机 token
  H->>E: 原子写入端口与 token
  A->>S: 触发事件 stdin 传入 JSON
  S->>S: 读取 stdin 恢复 ORCA_PANE_KEY
  S->>E: source 取得最新坐标
  alt 坐标齐全
    S->>H: POST /hook/claude 带 token 与元数据头
    H->>H: 校验 token 合并头部元数据
    H->>N: ingestLocalHook
    N->>R: 事件转状态并写行
    H-->>S: 204 或决策 JSON
  else 无端口或请求失败
    S->>S: 追加到 spool 目录下的 jsonl
  end
  S-->>A: stdout 输出空对象或决策
```

**服务端。** `http.createServer` 只监听 `127.0.0.1`、端口传 0 由系统分配（[server-lifecycle.ts:210](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-lifecycle.ts#L210)、[agent-hook-startup.ts:78](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-startup.ts#L78)），每次启动生成新的 `randomUUID()` 令牌（[server-lifecycle.ts:56](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-lifecycle.ts#L56)）。非 POST 返回 404，令牌不匹配返回 403，用常数时间比较（[:70](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-lifecycle.ts#L70)、[agent-hook-token-check.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-token-check.ts#L12)）。畸形请求一律 204：注释是“Malformed hooks must not block the agent”（[server-lifecycle.ts:198](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-lifecycle.ts#L198)）。

**endpoint 文件。** 端口和令牌每次重启都会变，而 PTY 可能跨重启存活，所以 hook 每次运行都重新 `source` 一个文件而不是只信环境变量（[hook-script.ts:100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-script.ts#L100)）。文件名 POSIX 为 `endpoint.env`、Windows 为 `endpoint.cmd`，目录权限 0700、文件 0600、临时文件 + rename 原子发布，同时发布一份只含令牌头的 `endpoint.curl` 供 `curl -K` 读取，避免令牌出现在 argv（[endpoint-publication.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/endpoint-publication.ts#L9)、[:60](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/endpoint-publication.ts#L60)、[:79](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/endpoint-publication.ts#L79)）。本机 `~/Library/Application Support/orca/agent-hooks/` 下确有 `endpoint.env` 与 `endpoint.curl` 两个文件（仅列目录确认）。

**请求格式。** 新传输 `raw-json-v1` 把 agent 的原始 JSON 放 body，身份元数据打包进头部（[hook-post-command.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/scripts/hook-post-command.ts#L17)、[:117](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/scripts/hook-post-command.ts#L117)）：

```sh
printf '%s' "$payload" | curl -sS -X POST "http://127.0.0.1:${ORCA_AGENT_HOOK_PORT}/hook/claude" \
  --connect-timeout 0.5 --max-time 1.5 --noproxy "127.0.0.1" \
  -K "$orca_hook_token_cfg" -K "$orca_hook_meta_curl" \
  -H "Content-Type: application/json" \
  -H "X-Orca-Agent-Hook-Meta-Encoding: base64" \
  -H "X-Orca-Agent-Process: ${orca_agent_process:-}" \
  -H "X-Orca-Tmux-Pane: ${orca_tmux_pane:-}" \
  -H "X-Orca-Hook-Decision: ${orca_hook_decides:-}" \
  --data-binary @-
```

`X-Orca-Agent-Hook-Meta` 是 `paneKey / tabId / launchToken / worktreeId / env / version` 六个字段用 `\x1f` 连接后的 base64，服务端按此拆解（[hook-envelope.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/hook-envelope.ts#L71)）。默认连接超时 0.5 秒、总超时 1.5 秒，本机已安装的 `~/.orca/agent-hooks/claude-hook.sh` 第 181 至 191 行与生成器一致。旧传输是 form 编码，字段直接作为表单项（[hook-post-command.ts:129](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/scripts/hook-post-command.ts#L129)）。脚本还顺带采集 agent 进程的 pid 与启动时间用于“进程在场”校验，Claude 与 Codex 额外带 tmux pane 头，需要等决策的脚本带 `X-Orca-Hook-Decision` 头（[:100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/installation/scripts/hook-post-command.ts#L100)）。

**离线 spool。** 没有端口/令牌或 curl 失败时调用 `spool_hook_event`，把事件追加到 endpoint 同级 `spool/pane-<id>.jsonl`；工具类高频事件不入 spool，单文件上限约 5 MB、超过 7 天清空（本机脚本第 36 至 58 行；服务端常量为最多 1024 个文件、7 天，见 [agent-hook-spool.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-spool.ts#L16)）。回放发生在 `initializeStatusHookOwner` → `loadStatusHookOwner`：先从 `last-status` 恢复状态行，再在绑定实时 hook 之前排空 spool（注释：避免回放与实时 hook 竞争），只回放 launch token 哈希与持久化记录一致的条目并标记 `isReplay`，最后对每个被回放的 pane 做一次进程在场探测（[server-status-hook-lifecycle.ts:189](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-status-hook-lifecycle.ts#L189)、[:202](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-status-hook-lifecycle.ts#L202)、[agent-hook-spool.ts:158](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-spool.ts#L158)、[:188](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-spool.ts#L188)）。

**远端。** SSH 与 WSL 上的 agent 向各自主机上的 relay 发送，relay 归一化后转发，主进程在信任边界重新校验（[agent-hook-relay.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/transport/agent-hook-relay.ts#L3)）；WSL 因 NAT 命名空间无法访问 Windows loopback，改用 guest 内的 relay 端点（[assembly.ts:134](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L134)）。

### 3.5 事件到状态的映射

Claude 的基础映射只有十几行（[claude-tool-events.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/lifecycle/claude-tool-events.ts#L18)），Codex 类似（[codex-state.ts:178](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/codex/codex-state.ts#L178)），Qoder / CodeBuddy 等 Claude 兼容 CLI 共用一份（[compatible-lifecycle-events.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/compatible-lifecycle-events.ts#L16)）：

| 事件 | Claude | Codex | 兼容 CLI |
| --- | --- | --- | --- |
| `SessionStart` | 来源为 startup / resume / fork / clear 时 `done` 并标记会话边界，清空子 agent 与后台任务名册；compact 重启与子 agent 的 SessionStart 忽略（[claude-session-start-event.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/lifecycle/claude-session-start-event.ts#L16)） | `done` | 来源为 startup / resume / clear / new 时 `done` |
| `UserPromptSubmit` | `working` | `working` | `working` |
| `PreToolUse` | `working`；工具是 AskUserQuestion 时 `waiting` | 同左 | 同左 |
| `PostToolUse`、`PostToolUseFailure` | `working` | `working`（只订阅 PostToolUse） | `working` |
| `PermissionRequest` | `waiting` | `waiting` | `waiting` |
| `Elicitation` | `waiting` | 无 | 无 |
| `Stop`、`StopFailure` | `done`，后者带 failure | `done` | `done`（`SessionEnd` 同样 `done`） |
| `Interrupt` | 无此 hook | `done` | 无 |
| `PostCompact` | 仅 `trigger=manual` 时 `done`，记为会话边界 | 无 | 同左 |
| `Notification` | 未订阅 | 无 | permission_prompt / elicitation_dialog 为 `waiting`，idle_prompt 为 `done` |

```mermaid
stateDiagram-v2
  [*] --> done: SessionStart
  done --> working: UserPromptSubmit
  working --> working: PreToolUse 与 PostToolUse
  working --> waiting: PermissionRequest 或 AskUserQuestion 或 Elicitation
  waiting --> working: 该工具的 PostToolUse 或 ElicitationResult
  working --> done: Stop 或 StopFailure 或手动 PostCompact
  waiting --> done: Stop
  working --> blocked: OSC 7501 blocked 且 kind 为 auth
  blocked --> working: 程序重新上报 working
  done --> [*]: SessionEnd 且原因为进程退出
```

基础映射之外，`normalizeClaudeEvent` 的近三百行（第 52 至 333 行；`providers/claude/` 目录非测试代码合计约 4300 行）几乎都在处理**反例**（[claude-events.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L52)），这是这块代码真正的价值所在：

- **子 agent 不改主状态**：带 `agent_id` 的工具事件只更新子 agent 名册，主行沿用缓存的 lead 状态，除非该子 agent 自己引发了等待（[:189](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L189)）。
- **等待要记住“等待前的状态”**：授权通过后恢复到被打断的状态，而不是臆造一个 `working`（[:219](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L219)）。
- **并行工具**：提问等待期间，另一个并行工具的 `PostToolUse` 不得清掉提问卡片，靠 `tool_use_id` 区分（[:177](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L177)）。
- **Stop 之后的插件工具调用**不得重新打开一个已结束的轮次（[:119](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L119)）。
- **`done` 可被后台工作“撑开”**：Stop 时若还有后台任务、cron 或运行中的子 agent，pane 状态由 `resolveClaudePaneStatus` 重新折叠（[:278](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L278)）。
- **取消与失败分开**：`is_interrupt` 标为 cancellation，`StopFailure` 标为 failure 并带上错误类别（[:85](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/providers/claude/claude-events.ts#L85)）。
- **`SessionEnd` 只在原因属于进程退出类时才证明会话死亡**，`/clear`、`/resume` 不算（[hook-envelope.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/hook-envelope.ts#L13)）。

### 3.6 Hook 与 OSC 7501 的仲裁

`programStatusHookYieldEndsAt` 返回“hook 优先权何时结束”，`undefined` 表示立即让位，`Infinity` 表示静默也不让位（[hook-precedence.ts:74](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/program-status/hook-precedence.ts#L74)）。默认是上一条 hook 之后 2 分钟（[:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/program-status/hook-precedence.ts#L8)、[:162](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/program-status/hook-precedence.ts#L162)），理由是长工具调用期间 hook 本来就是静默的。几条特例：两边状态一致时永不让位；OpenCode 的 hook 行只会被 OSC 7501 的 `done` 推翻，其余一律不让位（[:84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/program-status/hook-precedence.ts#L84)）；hook 已 `done` 时只有在其之后才开始的程序工作才能接管；Antigravity 没有 PermissionRequest hook，所以它从 `working` 到 `waiting` 的 OSC 上报立即生效（[:153](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/program-status/hook-precedence.ts#L153)）。此外 Orca 作为终端会应答协议的 `?` 探测（[protocol.ts:19](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/program-status/protocol.ts#L19)）；README 记录了一个副作用：Claude Code 在收到应答后不再往标题里写状态字形，于是所有读标题字形的地方都要改读程序活动（[README.md:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/README.md#L67)）。

### 3.7 无 hook 时的启发式

- **标题**：`AgentStatus = 'working' | 'permission' | 'idle'`，由关键词（ready / idle / done，working / thinking / running，action required / permission / waiting）和各家字形判定（[agent-title-core.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/title/agent-title-core.ts#L25)、[:33](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/title/agent-title-core.ts#L33)）。通知侧据此得出无 hook agent 的阶段（[agent-transitions.ts:163](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/lifecycle/agent-transitions.ts#L163)）。
- **身份**：tab 上显示哪个 agent 的优先序是 live hook > 进程 > 标题 > 已完成 > 休眠 > 启动记录 > 兄弟 pane（[tab-agent-from-signals.ts:54](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/identity/tab-agent-from-signals.ts#L54)）。
- **屏幕规则引擎**：`agent-state-rules/*.json` 为每个 agent 描述“什么样的屏幕算空闲/被拦”。规则在三个 region 上匹配：`screen`（底部若干行的逐行匹配）、`title`、`text`（输出尾部的文本锚点），回答 `idle`（分 strong / weak，是否要求输出静默）或 `hold`（[agent-state-rules-schema.ts:63](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-schema.ts#L63)、[:97](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-schema.ts#L97)）；锚点还能回答 `blocked` 并给出原因，如 `agent-trust-workspace`、`agent-update-prompt`、`agent-approval-prompt`（[:135](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-schema.ts#L135)）。以 [claude.json](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/claude.json) 为例，它识别首次运行的主题选择器和登录方式菜单为 blocked。引擎按优先级取首个命中（[agent-state-rules-engine.ts:174](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-engine.ts#L174)）。它的消费者是 `runtime/terminal/wait/`，即“往终端粘贴 prompt 之前先等它就绪”这类编排动作，而不是侧边栏状态点。
- **规则与 hook 的关系**也是数据化的：每个规则文件声明 `hooks` 权威级别 `authoritative / turn-end / identity-only`，默认 `identity-only`，即 hook 只用于认身份，就绪与否仍由规则判定，因为 Claude 的拒绝或 Esc 可能不触发任何 hook（[agent-state-rules-schema.ts:210](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-schema.ts#L210)、[engine:136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-engine.ts#L136)）。
- **热更新**：规则包可从 GitHub Release 的固定 URL 下载，每 4 小时刷新，按 engine 版本和 stable / next 通道分发（[agent-state-rules-live-update.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-live-update.ts#L25)、[:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/agent-state-rules/agent-state-rules-live-update.ts#L41)）。上游 TUI 改版时不必发应用新版本。

### 3.8 statusline 的作用

statusline 与状态识别无关，是**用量数据的被动采集口**。Claude 2.1.80 起会把 `rate_limits` 通过 statusLine 的 stdin 传给脚本，Orca 借此避免轮询会被 429 的 usage 接口（[claude-statusline-rate-limits.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-usage/rate-limits/claude-statusline-rate-limits.ts#L1)）。本机脚本 `~/.orca/agent-hooks/claude-statusline.sh` 的行为：payload 不含 `rate_limits` 直接退出（第 14 至 17 行），按 pane 做 15 秒节流（第 63 行），然后 POST 到 `/statusline/claude` 并带上 `CLAUDE_CONFIG_DIR` 以便归属到具体账号（第 80 至 89 行）。服务端解析出 `five_hour` / `seven_day` 窗口交给 RateLimitService，同时顺带读取模型名（[server-lifecycle.ts:130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-lifecycle.ts#L130)、[claude-statusline-rate-limits.ts:83](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-usage/rate-limits/claude-statusline-rate-limits.ts#L83)）。

statusLine 槽位只有一个，所以让路规则很保守：用户已有自己的 statusline 则不动（[hook-settings.ts:285](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/hook-settings.ts#L285)）；用一个 `claude-statusline.installed` 标记文件区分“首次安装的空槽”与“用户删掉了 Orca 的 statusline”，后者不再重装（[statusline-install.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude/hooks/statusline-install.ts#L15)）。脚本本身不输出任何状态栏文字（推断：本机脚本全程无 stdout 输出）。

### 3.9 反向通道：hook 不只是观察

Claude 的 POSIX 脚本对两类事件会**等待 Orca 的回答并原样打印**：`PreToolUse` 等最多 8 秒，可返回 deny 或 `updatedInput`；`PermissionRequest` 等最多 126 秒，可返回 allow / deny（本机脚本第 23、24、289 至 292 行）。服务端为授权请求保持连接 122 秒，注释解释了三个数字的嵌套关系：超过 Claude 自己 2 分钟的自动拦截，短于脚本 126 秒的 curl 和 hook 条目 130 秒的超时（[claude-permission-hook-hold.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/claude-permission-hook-hold.ts#L7)）。超时、挂断、Orca 退出都回 `{}`，等价于 Orca 不存在。这是“在手机上批准一次工具调用”的技术基础（推断：消费方在 runtime 的 approvals 目录，未展开阅读）。README 说明其他 agent 的脚本都丢弃回复，只能观察不能拦截（[README.md:93](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/README.md#L93)）。

## 4. 会话发现与历史

**会话 ID 与 tab 的关联是 hook 顺带完成的。** 每个 hook 事件的 payload 里有 agent 自己的 `session_id`（或 `conversation_id`）和 transcript 路径，服务端提取为 `providerSession` 挂在该 `paneKey` 的状态行上（[pane-provider-session.ts:89](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/pane-provider-session.ts#L89)、[listener-event.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/listener-event.ts#L58)）。子 agent 的事件不得改写 pane 的会话身份（Codex 带 `agent_id` 时直接忽略，[:103](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-hook-listener/pane-provider-session.ts#L103)）。于是链路是：`ORCA_PANE_KEY`（环境变量）→ hook 头部元数据 → 状态行 → `providerSession.id`。pane 休眠时落成 `SleepingAgentSessionRecord`（paneKey、worktreeId、agent、providerSession、prompt、state），唤醒时再经 2.1 的 resume 表拼命令（[agent-session-resume.ts:61](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-session/lifecycle/agent-session-resume.ts#L61)、[sleeping-agent-records.ts:45](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/identity/sleeping-agent-records.ts#L45)）。状态行本身持久化在 endpoint 目录旁：代码里配置的 `last-status.json`（[server-runtime-env.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-runtime-env.ts#L62)）现在只是旧版路径，`LastStatusStore` 由它派生出同目录的 SQLite `last-status.db`，每个 pane 一行、只重写变化的行，旧 JSON 在启动时导入（[last-status-store.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/last-status-store.ts#L9)、[:14](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/last-status-store.ts#L14)）。本机该目录下确为 `last-status.db` 及其 `-wal` / `-shm`（仅列目录）。

**History 面板（代码内名为 AI Vault）是直接扫各 agent 自己的会话文件。** `AI_VAULT_AGENT_SOURCES` 是又一张声明式表，每项给出根目录、扩展名、文件与目录过滤谓词（[session-scanner-agent-sources.ts:60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L60)）：

| agent | 根目录 | 说明 |
| --- | --- | --- |
| claude | `~/.claude/projects` 及各账号 profile 的 projects | `.jsonl`；子 agent transcript 归到父会话下；账号目录是指向共享目录的链接，按 realpath 去重（[:84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L84)） |
| codex | `<CODEX_HOME>/sessions`，含 WSL 与额外 home | `.jsonl` 与 `rollout-*.jsonl.zst` 归档（[:116](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L116)） |
| gemini | `~/.gemini/tmp/<project>/chats` | 只认 chats 目录（[:129](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L129)） |
| pi | `PI_CODING_AGENT_DIR` 或 `~/.pi/agent/sessions` | [:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L47) |
| opencode、antigravity | 专用发现逻辑 | SQLite 与 brain 目录布局不同（[:82](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/discovery/session-scanner-agent-sources.ts#L82)） |

`scanAiVaultSessions` 的流程是：发现源 → 生成候选 → 按“近期上限的 2 倍”解析 → 去重排序，再对当前工作区范围做一次补扫以找回被近期上限挤掉的会话（[session-scanner.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/session-scanner.ts#L43)、[:113](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault/session-scanner.ts#L113)）。`scanners/` 下每个 agent 一个解析目录，另有 `orca-journal` 读取 Orca 自己的 Chat 日志库。

**全文检索**是独立的 SQLite：`<dataRoot>/ai-vault/session-search.sqlite`，表 `sessions / files / messages` 加 FTS5 虚表 `messages_fts`，由扫描子进程独占写入（[session-search-database-path.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault-search/session-search-database-path.ts#L3)、[session-search-schema.ts:72](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ai-vault-search/storage/session-search-schema.ts#L72)）。

**Codex rollout 历史**是这块最重的部分（`src/main/codex/history/` 下有 backfill、bridges、cleanup、import、index 等子目录）。根因是多账号让 Codex 运行在不同的 `CODEX_HOME` 下，而会话文件跟着 home 走。开启“跨账号共享历史”时，启动路径会在后台把系统 home 的 session 文件桥接进托管 home（[runtime-home-service-launch.ts:82](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex-accounts/runtime-home/routing/runtime-home-service-launch.ts#L82)、[codex-session-bridge.ts:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/history/bridges/codex-session-bridge.ts#L47)），桥接手段是文件链接：优先硬链接，因为 Codex resume 会忽略符号链接形式的 JSONL；跨卷硬链接失败时才退到符号链接（[codex-session-link.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/history/rollouts/codex-session-link.ts#L20)、[:39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/history/rollouts/codex-session-link.ts#L39)）。

**关于 `src/main/external-conversations`**：读类型定义可知它处理的是外部连接器（如 Slack）上的对话与 Orca pane 的绑定（`ConversationKey = { source, externalId }`，[external-conversation-types.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-types.ts#L14)），不是各 agent 本地会话文件的发现机制，不属于本节范围。

## 5. 账号与用量

### 5.1 多账号：换配置目录，不换 HOME

**Claude。** 每个托管账号是一个 profile，home 位于 `<dataRoot>/claude-profiles/<accountId>/home`（[claude-profile-paths.ts:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/profiles/claude-profile-paths.ts#L67)）。启动时用 `applyClaudeEnvPatch` 设置 `CLAUDE_CONFIG_DIR`，并可选择剥离 `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`CLAUDE_CODE_OAUTH_TOKEN` 等鉴权环境变量，防止它们盖过账号登录（[runtime-auth/environment.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/runtime-auth/environment.ts#L8)、[:38](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/runtime-auth/environment.ts#L38)、[:64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/runtime-auth/environment.ts#L64)）。profile home 的内容分三类处理：

- **运行态私有**：`.claude.json`、`.credentials.json`、`history.jsonl`、`sessions`、`todos` 等 64 项不共享（[claude-profile-provisioning.ts:28](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/profiles/setup/claude-profile-provisioning.ts#L28)）。
- **目录用符号链接**回连到默认 home（Windows 上是 junction），已有用户内容则判为 user-owned 不动（[claude-profile-sharing.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/profiles/setup/claude-profile-sharing.ts#L17)）。
- **文件用拷贝**，因为“rename 替换式保存会打断链接”（[:60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/profiles/setup/claude-profile-sharing.ts#L60)）；`CLAUDE.md` 被改写成一行 `@~/.claude/CLAUDE.md` 的导入（[claude-profile-provisioning.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/profiles/setup/claude-profile-provisioning.ts#L25)）。

macOS 上凭据在 Keychain 里按配置目录分服务名：`Claude Code-credentials-<sha256(configDir) 前 8 位>`，Orca 复刻了这一命名以读取对应账号的凭据（[keychain.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-accounts/runtime-auth/keychain.ts#L38)）。pane 的 shell 里还注入了一个 `claude` 函数，使用户手敲 `claude` 时也走账号路由与 hook 插件目录（[claude-shell-function.ts:28](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/shell/launch/agents/claude-shell-function.ts#L28)）。

**Codex。** `prepareForCodexLaunch` 返回本次启动应使用的 `CODEX_HOME`，有三种结果（[runtime-home-service-launch.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex-accounts/runtime-home/routing/runtime-home-service-launch.ts#L40)）：

1. 选中了自包含的托管账号：返回 `userData/codex-accounts/<id>/home`，目录内写有 `.orca-managed-home` 所有权标记（[codex-managed-home-path.ts:114](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex-accounts/managed-homes/codex-managed-home-path.ts#L114)）。
2. 选中系统默认且使用真实 home：返回 `null`，**不注入 `CODEX_HOME`**，agent 直接用 `~/.codex`（[:65](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex-accounts/runtime-home/routing/runtime-home-service-launch.ts#L65)）。
3. 其余情况：返回镜像目录 `userData/codex-runtime-home/home`，并把 `~/.codex` 的 skills、hooks、plugins、prompts、`AGENTS.md` 等资源与 config 同步进去（[codex-home-paths.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/configuration/homes/codex-home-paths.ts#L29)、[:46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/configuration/homes/codex-home-paths.ts#L46)）。

这直接影响 hook 安装：Codex 的 reconcile 必须跟着“下一个 pane 的 CODEX_HOME”走，分为 real / managed / unknown 三种（[codex-hook-reconcile.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/reconciliation/codex-hook-reconcile.ts#L12)、[:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/reconciliation/codex-hook-reconcile.ts#L105)），后台对账只改真实 home，托管 home 在启动前单独安装（见 3.2）；真实 home 启动前的等待上限为 3 秒，不让 hook 对账阻塞启动（[:92](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/hooks/reconciliation/codex-hook-reconcile.ts#L92)、[codex-hook-hash-lookup.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/trust/hooks/codex-hook-hash-lookup.ts#L30)）。选定的 home 由 PTY 装配写入 `CODEX_HOME`，并备份到 `ORCA_CODEX_HOME`，防止 shell 启动文件改写后跑错账号（[assembly.ts:259](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L259)）。本机 userData 下可见 `codex-accounts`、`codex-runtime-home`、`codex-session-backfill` 三个目录（仅列目录）。

**Antigravity** 的做法类似：非 Google 账号方式的 Chat 让 `agy` 运行在 Orca 自有的目录里（`--gemini-dir`），用户自己的 `~/.gemini` 登录与设置保持不动（[antigravity-agy-orca-home.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/antigravity/antigravity-agy-orca-home.ts#L1)）。

结论：**没有修改 `HOME`**，全部通过各 CLI 官方支持的配置目录变量或参数实现；真实目录只在装 hook、同步配置时被读写。

### 5.2 限流窗口与用量

| 数据 | 来源 | 实现 |
| --- | --- | --- |
| Claude 5 小时 / 7 天窗口 | statusline 推送 | 见 3.8，被动、零额外请求 |
| Claude 窗口（主动） | `https://api.anthropic.com/api/oauth/usage` | 读取该账号的 OAuth 凭据后请求，带 `anthropic-beta: oauth-2025-04-20`（[claude-oauth-usage-request.ts:24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/rate-limits/providers/claude/claude-oauth-usage-request.ts#L24)、[:91](https://github.com/stablyai/orca/blob/v1.4.301/src/main/rate-limits/providers/claude/claude-oauth-usage-request.ts#L91)）。注释强调只观察不刷新：只有用户自己启动的 Claude 进程可以刷新登录（[claude-active-usage-fetch.ts:21](https://github.com/stablyai/orca/blob/v1.4.301/src/main/rate-limits/providers/claude/claude-active-usage-fetch.ts#L21)） |
| Codex 窗口 | 短命的 `codex app-server` 子进程 | JSON-RPC 握手后发 `account/rateLimits/read`（[codex-rpc-rate-limit-probe.ts:209](https://github.com/stablyai/orca/blob/v1.4.301/src/main/rate-limits/providers/codex/codex-rpc-rate-limit-probe.ts#L209)） |
| Codex 窗口（后备） | `https://chatgpt.com/backend-api/wham/usage` | [codex-backend-usage-client.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/rate-limits/providers/codex/codex-backend-usage-client.ts#L23) |
| 其他 | `rate-limits/providers/` 下还有 antigravity、copilot、cursor、gemini、grok、kimi、minimax、muse、opencode-go、zcode、deepseek | 各自的 fetcher，未逐一阅读 |
| token 用量与成本 | 离线扫描 transcript | Claude 扫 `~/.claude/projects` 与 `~/.claude/transcripts` 及各 profile 历史目录（[transcript-file-discovery.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/claude-usage/transcript-file-discovery.ts#L7)）；Codex 扫系统 home、托管 home、各账号 home 的 session 目录（[codex-session-file-discovery.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex-usage/codex-session-file-discovery.ts#L4)）；目录内另有 `claude-model-pricing.ts`、`codex-model-pricing.ts` 做成本估算 |

非活跃账号的用量读取有专门路径（`rate-limits/inactive-codex-accounts.ts`、`service/service-inactive-accounts.ts`），用于在切换账号前展示各账号余量（推断，未阅读实现）。

## 6. 通知：只点到入口

- **转移检测**：`agent-transition-detector.ts` 订阅 hook 服务的状态行变更，把每个 pane 归入 `needs-you / done / working / rest` 四个阶段，并产出 `prompt-submitted / turn-finished / errored / needs-input` 四种转移（[agent-transition-detector.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/observations/agent-transition-detector.ts#L30)、[agent-transitions.ts:145](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/lifecycle/agent-transitions.ts#L145)）。几条降噪规则：用户主动停止的轮次归为 `rest` 不算新闻；会话边界（SessionStart、手动 compact）到 `done` 不产生通知；授权后恢复工作不算新的 prompt（[:150](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/lifecycle/agent-transitions.ts#L150)、[:193](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/lifecycle/agent-transitions.ts#L193)、[:200](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/lifecycle/agent-transitions.ts#L200)）。
- **手机**：`src/main/runtime/push/notifications/terminal-agent-phone-push.ts` 在无窗口的执行主机上按桌面同样的规则推送完成/需输入提醒（[:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/notifications/terminal-agent-phone-push.ts#L1)）；无 hook 的 agent 由 `terminal-hookless-news.ts` 依据空闲标题与响铃补发（[:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/notifications/terminal-hookless-news.ts#L1)）。
- **桌面**：Electron `Notification` 的创建在 `src/main/ipc/notifications/native-notification-delivery.ts`（[:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/notifications/native-notification-delivery.ts#L40)）。

## 设计取舍与可借鉴点

1. **分层接入而不是统一接口。** 47 个 agent 里约 29 个有 hook / 插件 / 扩展形式的状态集成，25 个有 Chat（3 个内建 + 22 个 ACP），两类集合互有交叉；两者都没有的（如 aider）只能在终端里靠标题与屏幕规则观察。把“能启动”“能恢复”“能感知状态”“能结构化对话”拆成互不依赖的表，新 agent 一行配置就能用，深度集成按需追加。自己做工作台时不必一开始就设计大而全的 Provider 抽象。
2. **声明式配置 + Why 注释承载领域知识。** `TuiAgentConfig` 的字段几乎每个都对应一个真实踩过的坑。这类知识放在数据里比散落在 if 分支里更容易审计和测试。
3. **Hook 传输选了最朴素的 loopback HTTP + curl。** 好处是任何能执行 shell 命令的 agent 都能接入，不需要给每家写原生客户端。代价是每个事件一次进程启动，所以脚本里做了大量微优化（元数据缓存文件、`curl -K` 配置复用、工具事件不入 spool）。若只支持少数 agent，Unix socket 会更干净，但 Windows 与 WSL 的兼容成本会上升。
4. **身份走环境变量，坐标走文件。** 环境变量在 PTY 生命周期内不变，适合放 pane 身份；端口与令牌会随应用重启变化，所以放在每次读取的文件里。这个拆分让“终端跨应用重启存活”成为可能，值得照搬。
5. **Fail open 是硬约束。** 脚本缺失、Orca 不在、请求超时、body 畸形，全部退化为输出 `{}` 并放行。集成层绝不能成为 agent 的单点故障。连带的设计是所有超时都很短（0.5 秒连接、1.5 秒总计），只有明确要等决策的两类事件才放宽。
6. **对用户配置的修改要能“自证归属”。** 以脚本文件名为锚做归属判定、原子写、单份备份、内容相同不写、解析失败不写、保留用户对自己条目的微调。statusLine 这种独占槽位用标记文件记住“用户拒绝过”。
7. **多信号仲裁要写成显式规则。** hook、OSC 7501、标题、屏幕四路信号会互相矛盾，Orca 把“谁在什么条件下让位给谁、让多久”写成了一个纯函数和一份带理由的规则表。这比隐式的“后到者覆盖”可靠得多，也是这块代码量大的原因。
8. **屏幕规则数据化并可远程更新。** 上游 TUI 的界面文字随时会变，把识别规则做成带 schema 校验、带正则安全检查的 JSON 并独立于应用版本发布，是应对“寄生在别人 UI 上”这一固有脆弱性的务实办法。
9. **账号隔离用官方配置目录变量，共享面逐项决定链接还是拷贝。** 不改 `HOME` 避免了波及 git、ssh 等无关工具。代价是要维护一份“哪些是运行态、哪些可共享”的清单，并随上游目录结构演进。
10. **状态模型很小，复杂度在归一化层。** 对外只有四个状态，但 Claude 一家的归一化就有上千行处理子 agent、并行工具、后台任务、插件调用等反例。规划工期时应把“事件映射表”视为 10% 的工作，剩下 90% 是这些边角。

## 未核实与待深入

- **OSC 9999 的外部发送方**：仓库内除测试外无写入方，只确认 OSC 7501 投影复用其入口；是否有外部 agent 或旧版脚本仍在发送未确认。
- **`src/main/providers/`**：只列了目录（pty、local-pty、filesystem、git、shell-launch 等），从命名看是执行主机抽象而非 agent 抽象，未阅读实现，正文未展开。
- **`provider-process` 与 `provider-exec` 的完整协议**：只读了 C 文件头注释和 `managed-provider-process.ts` 的 import，fd 3 至 7 的握手细节未核实。
- **spool 回放的去重**：时机已核实（见 3.4），但同一事件既在 spool 又被实时 hook 送达时如何去重未逐行阅读。
- **Codex hook 信任机制的 Codex 侧**：Orca 本地哈希是对 `{event_name, matcher, hooks:[{type, command, timeout, async, statusMessage}]}` 规范化 JSON 取 `sha256:`，键为 `<hooks.json 路径>:<事件>:<组序号>:<handler 序号>`（[codex-trust-identity.ts:55](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/trust/identity/codex-trust-identity.ts#L55)、[:77](https://github.com/stablyai/orca/blob/v1.4.301/src/main/codex/trust/identity/codex-trust-identity.ts#L77)）；Orca 如何从 Codex 取回“官方答案”（`codex-hook-hash-lookup.ts`）及 Codex 的校验流程未读。
- **Windows 路径**：原生 `orca-agent-hook.exe`、PowerShell 编码命令、`.cmd` 脚本等分支只扫过，未验证行为。
- **SSH relay 与 WSL relay** 的部署与信任边界只读了头注释。
- **OpenCode 插件**如何关联 OpenCode 会话与 Orca pane（`src/main/opencode/session-correlation/` 的 binder 与 client sweep），以及 OpenCode 共享 server 模式下多 pane 的归属，未展开。
- **权限决策回写的上游消费者**：服务端 hold 机制已读，但是谁调用 `answer`（桌面 UI、手机、编排器的自动批准）未追踪。
- **rate-limits 的轮询策略、缓存与多账号调度**（`rate-limits/service/` 四十余个文件）未读，仅确认了数据来源。
