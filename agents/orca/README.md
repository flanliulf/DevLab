# Orca 源码研究（Orca Source Study）

> 调研日期：2026-12-10
> 研究对象：[stablyai/orca](https://github.com/stablyai/orca) `v1.4.301`（commit `0d58262`，2026-12-09 发布），MIT 协议
> 本机对照：`/Applications/Orca.app` 1.4.301（arm64）。编译产物记录的 commit 与上游标签一致，源码行号可以直接对应本机行为。

> **本机源码仓库**　`/Users/fancyliu/ai_sourcecode_space/orca`，克隆时检出 `main`。复核本文请使用标签 `v1.4.301`。

Orca 是一个“agent IDE + bot 舰队”：它自己不提供模型，而是把用户已有的 Claude Code、Codex、OpenCode、Pi 等 CLI agent 当作工人，围绕它们补上工作区隔离、终端托管、Chat UI、评审、多 agent 编排、远程运行和手机端。本专题用类似 DeepWiki 的方式，按子系统逐页拆解它的实现。

## 核心结论

1. **内核是 runtime RPC，不是 Electron 窗口。** `src/main/runtime`（3,800 多个文件）是一套带 zod schema 和调用方权限声明的 RPC。桌面 UI 经 IPC 隧道、`orca` CLI 经 unix socket、手机和远程客户端经 WebSocket，进入的是同一个 dispatcher。同一份 React 应用还能跑在 `orca serve` 提供的网页里。见 [02](deepwiki/02-进程架构与启动流程.md)、[07](deepwiki/07-CLI-Runtime-RPC与多Agent编排.md)。
2. **会话保活靠分层的进程所有权。** 链路是 renderer xterm → Electron main → 独立的 JS daemon → Rust `orca-terminal-host`，PTY 句柄由最底层持有。应用退出只断开、不杀会话。协议号写进 socket 文件名（`daemon-v73.sock`），新旧 daemon 可以并存，同协议的 daemon 之间还能热交接。重连时用 headless xterm 的序列化快照回放画面。见 [03](deepwiki/03-终端与PTY守护进程.md)。
3. **BYO agent 靠三张注册表，不靠统一接口。** 第一张是 47 种 CLI 的 TUI 启动目录，第二张是 23 种 hook 安装器，第三张是 25 种结构化 Chat 运行时（Claude SDK、Codex app-server、Pi RPC 各 1 种，ACP 22 种）。状态识别的主通道是：往 agent 自己的配置里装 hook，hook 再用 curl 回报给本机 loopback HTTP。OSC 7501 序列、终端标题启发式、屏幕规则引擎依次兜底。见 [05](deepwiki/05-Agent接入-启动-Hooks与状态识别.md)。
4. **编排是“SQLite 邮箱 + agent 自己当 coordinator”。** `orchestration.db` 存 run、task、消息和投递记录。coordinator 和 worker 都是会调用 `orca orchestration …` 的普通 agent，协议靠下发的 preamble 文本约定。消息送达分两种：终端 worker 往 PTY 写一行提示，chat worker 走结构化会话的 send。并发上限主要靠 skill 文案约束。见 [07](deepwiki/07-CLI-Runtime-RPC与多Agent编排.md)。
5. **“Chat or Terminal”的迁移复用 agent 原生会话文件，不搬运上下文。** CLI 转 Chat 是 adoption：先证明终端里的写者已经退出，再 resume 同一个会话。Chat 转 CLI 是 fork：生成新的会话 id，保证两边永不写同一份文件。会话域存在 `agent-session-domain.db`，用 lease 和 fence 决定谁有权写。见 [06](deepwiki/06-Native-Chat与Agent-Session域.md)。
6. **远程统一成三种 host：`local`、`ssh:`、`runtime:`。** SSH 模式的做法是把无头服务端 orcad 装到远端，再当成 Remote Orca Server 使用。WSL 和每 workspace 一台的 VM 也都落到 `runtime:` 这一类。传输统一用 WebSocket、应用层端到端加密和 JSON RPC 信封。手机可以走云中继，中继只看得到密文。见 [09](deepwiki/09-远程运行-SSH-orcad-与移动端.md)。
7. **Bots 是本机常驻的 native chat，云端只负责送达事件。** 外部事件由 Orca 托管的 connector 服务接收，本机用出站长轮询拉取。处理 Slack、Linear、GitHub 事件的服务端**不在开源仓库里**，所以 Bots 的外部集成事实上无法自托管。见 [08](deepwiki/08-Bots与云端服务.md)。
8. **工程治理本身值得借鉴。** 39 个 `*-baseline.txt` 棘轮文件，加上自定义 oxlint 和 ast-grep 规则，约束着大量由 agent 写出的代码：新增违规会失败，修好了却不缩小基线也会失败。`AGENTS.md` 规定“测试是例外”，要求用实际运行来验证。升级不杀会话靠的不是单一机制，而是六层约束：daemon 协议号只增不减、可接管全部旧协议、更新器拦截协议降级、跨版本 CI 检查等。见 [12](deepwiki/12-构建-发布与工程治理.md)。
9. **本机安装包里的 `commit` 字段有偏差，属于元数据缺陷。** `orca-local-build.json` 记录的 commit 是 `30041257`，这是 CI 环境变量取值造成的，实际运行的代码仍是 `v1.4.301`（`0d58262`）。见 [12](deepwiki/12-构建-发布与工程治理.md)、[13](deepwiki/13-本机安装对照.md)。

## 页面目录

| # | 页面 | 主题 |
|---|---|---|
| 01 | [总览与仓库地图](deepwiki/01-总览与仓库地图.md) | 产品能力、目录规模、技术栈、构建入口、架构鸟瞰 |
| 02 | [进程架构与启动流程](deepwiki/02-进程架构与启动流程.md) | 进程树、启动阶段与 barrier、IPC 与 runtime RPC、主线程阻塞治理 |
| 03 | [终端与 PTY 守护进程](deepwiki/03-终端与PTY守护进程.md) | xterm 到 PTY 的四进程链路、daemon 版本并存与热交接、背压、shell 集成 |
| 04 | [工作区、Worktree 与 Git 集成](deepwiki/04-工作区-Worktree-与Git集成.md) | 领域模型、worktree 创建流水线、Git 子进程调度、评审回灌、端口归因 |
| 05 | [Agent 接入、启动、Hooks 与状态识别](deepwiki/05-Agent接入-启动-Hooks与状态识别.md) | 三张注册表、hook 安装与回报、状态机、多账号、用量 |
| 06 | [Native Chat 与 Agent Session 域](deepwiki/06-Native-Chat与Agent-Session域.md) | 两种 Chat、驱动器适配器、journal 模型、authority 与 lease、Chat 与 Terminal 迁移 |
| 07 | [CLI、Runtime RPC 与多 Agent 编排](deepwiki/07-CLI-Runtime-RPC与多Agent编排.md) | CLI 分发、runtime 发现与身份、编排邮箱与状态机、skills 分发、automations、MCP |
| 08 | [Bots 与云端服务](deepwiki/08-Bots与云端服务.md) | bot 模型、事件送达链路、`cloud/` 各服务、安全边界、评测 |
| 09 | [远程运行、SSH、orcad 与移动端](deepwiki/09-远程运行-SSH-orcad-与移动端.md) | host 抽象、orcad 远端引导、配对与中继、手机端、VM 与 WSL |
| 10 | [内置浏览器、Computer Use 与插件系统](deepwiki/10-内置浏览器-ComputerUse-与插件系统.md) | webview 与 CDP 代理、TCC 权限归属、模拟器、四档插件执行画像 |
| 11 | [持久化、状态管理与渲染层](deepwiki/11-持久化-状态管理与渲染层.md) | profile SQLite、worker 写入、密钥存储、zustand store、UI 骨架 |
| 12 | [构建、发布与工程治理](deepwiki/12-构建-发布与工程治理.md) | electron-vite 与打包、更新与 daemon 兼容、棘轮与质量门禁、agent 协作规范 |
| 13 | [本机安装对照](deepwiki/13-本机安装对照.md) | 应用包、进程树、数据目录与源码的逐项映射 |

建议阅读顺序：01 → 02 → 03 → 07 → 05 → 06。如果关心跨电脑工作台，接着读 09；关心外部触发，读 08；其余各页按需查阅。

## 与 DevLab 其他专题的关系

- [跨电脑 CLI 会话工作台](../cli-session-workbench/README.md)：Orca 的 host 抽象（09 页）和 daemon 保活（03 页），是“会话跑在哪台机器、断线后如何接回”这个问题的一份完整工程答案，可以直接作为选型参考。
- [基于 pi 的多 agent 工作台](../pi-workbench/README.md)：Orca 内置了 Pi 的 RPC 运行时（05、06 页），编排协议（07 页）可以对照 pi 工作台的设计。
- [交付项目云端运维 Agent 化](../delivery-ops-agent/README.md)：Bots 的“出站长轮询 + 本机执行 + 以 owner 身份运行”（08 页）是一种可借鉴的触发与权限模型。

## 研究方法与可信度

- 每页由一个独立的研究任务只读阅读源码后写成，正文中的论断都带 `v1.4.301` 标签下的源码链接和行号。
- 二次核对：04–11 页由另一个独立任务把要点、具体数字和引用行逐条回到源码复核，每页约 70–120 条，共改正 50 多处错误（数量、机制描述、时序顺序和行号偏移），并补完了原来列为待核实的条目。第 12 页由核对任务直接写成。02、03 页在初稿阶段已完成自检。
- 机器校验：13 页共 2,282 条源码链接，逐条检查了文件存在性和行号范围，全部有效。
- 人工抽样：每页随机抽 2 条引用，比对链接行内容与正文论断，全部相符。
- 各页末尾的“未核实与待深入”列出了推断内容和没有读到的部分，复用结论前请先看这一节。
- 本机数据目录**只看了文件名**，没有读取任何数据库、密钥、token 或日志内容。

## 后续可深挖的专题

各页研究中提出、值得单独展开的方向：

- daemon 端点所有权协议、热交接状态机和流背压的完整实现（03 页）
- 向 TUI agent 投递 prompt 并确认提交，以及 `terminal.wait` 的空闲判定（03、07 页）
- runtime RPC 的权限分级、配对和端到端加密，以及手机端的方法白名单（02、09 页）
- provider relay：让 chat agent 也能活过应用重启（03 页，涉及 daemon 协议 v63 到 v73）
- 在本机实际跑一次 orchestration：一个 coordinator 带两个 worker，同时观察 `orchestration.db` 的变化（07 页）

## 更新本研究

上游几乎每天发版。本机 Orca 升级后，按下面的步骤把源码对齐到新版本：

```bash
plutil -p /Applications/Orca.app/Contents/Info.plist | grep CFBundleShortVersionString
```

```bash
git -C /Users/fancyliu/ai_sourcecode_space/orca fetch --tags origin
```

```bash
git -C /Users/fancyliu/ai_sourcecode_space/orca switch -c research/v<新版本号> v<新版本号>
```

然后用 `git diff v1.4.301..v<新版本号> --stat -- <关心的目录>` 查看相关子系统的变化，再更新对应页面。
