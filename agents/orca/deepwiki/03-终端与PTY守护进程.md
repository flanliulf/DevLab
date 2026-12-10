# 终端与 PTY 守护进程（Terminal, PTY & Daemon）

> 基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10

**结论先行**

- 终端是一条**四进程链路**：renderer 的 xterm.js → Electron main（投递闸门 + 自己的一份 headless 模型）→ 独立的 JS daemon（会话身份、headless xterm 仿真、快照、历史）→ 独立的 Rust `orca-terminal-host`（只持有 PTY fd 与子进程）。每一层都可以单独死掉或被替换，而下一层继续持有状态。
- “应用退出后 agent 还活着”靠的是 daemon 与应用解耦：退出时 main 只 `disconnectOnly()`，不杀会话；重新 attach 时 daemon 用 `@xterm/headless` + `SerializeAddon` 产出 ANSI 快照回放，而不是重放原始字节日志。
- 协议版本号（当前 `PROTOCOL_VERSION = 73`）直接编码进 socket 文件名 `daemon-v73.sock`，所以**新旧 daemon 天然并存**；新版应用为每个仍存活的旧代 daemon 建一个 legacy adapter，用 `DaemonPtyRouter` 按会话路由。“attachable” 指的就是“新构建能否连上某个旧协议号的 daemon”。
- v69 起把 PTY 所有权下沉到 Rust host，JS daemon 自身可以**热交接**（export/import handover state），旧 daemon 的会话被搬到新 daemon 而 PTY fd 原地不动。
- 背压是**逐跳、逐会话**的：renderer ACK → main 高低水位 → daemon 每会话 256 KiB 水位 → Rust host 暂停 PTY reader；隐藏 pane 的字节在 main/daemon 侧直接丢弃，只保留模型，reveal 时用快照恢复。
- shell 集成靠 Orca 生成的 shell wrapper（OSC 133 / OSC 777 / OSC 7）加一组 `ORCA_*` 环境变量；agent 状态有三条来源：agent hook 回调、OSC 9999 状态序列、前台进程识别。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/renderer/src/components/terminal-pane/pty-connection/` | pane 与 PTY 的连接、reattach 载荷应用、输出写入 xterm、隐藏恢复 |
| `src/renderer/src/lib/pane-manager/terminal-rendering/` | WebGL addon 生命周期、隐藏 pane 的 GPU 资源回收、渲染暂停释放 |
| `src/preload/api/terminal/` | `window.api.pty.*` 桥接（`pty:spawn`、`pty:data`、`pty:ackData` 等） |
| `src/main/ipc/pty/` | main 侧 IPC：spawn、环境组装（`host-env/`）、向 renderer 的投递与流控（`delivery/`） |
| `src/main/daemon/providers/` | main 侧的 daemon 客户端适配器、跨代路由、降级回退、checkpoint 调度 |
| `src/main/daemon/launch/` | daemon 的发现、收养（adopt）、替换预检、热交接、崩溃循环节流 |
| `src/main/daemon/protocol/` | daemon RPC 契约、hello 握手、协议版本号与能力门控 |
| `src/main/daemon/server/`、`sessions/`、`terminal-host/` | daemon 进程内部：连接管理、`Session`、输出平面、生产者暂停 |
| `src/main/daemon/emulation/` | `HeadlessEmulator`：`@xterm/headless` 封装与快照生成 |
| `src/main/daemon/history/` | 磁盘 checkpoint 与日志，用于 daemon 也死掉后的冷恢复 |
| `src/main/daemon/transport/` | 控制/流两条 socket、NDJSON 与 `binary-v1` 分帧、批处理与背压 |
| `src/main/pty/rust-pty-host/` | Rust host 的 TS 客户端、后端选择（Rust 或 node-pty） |
| `src/main/pty/shell-startup/` | zsh/bash/fish/PowerShell 启动 wrapper 与标记序列 |
| `native/orca-terminal-host/` | Rust PTY host：`portable-pty` / ConPTY、`pty-bridge-v1` 协议 |
| `src/main/runtime/terminal/` | runtime 层：main 自有的终端模型、读、写、等待、agent 提示投递 |
| `src/main/runtime/rpc/methods/terminal/` | `terminal.*` RPC 方法，CLI 与移动端的入口 |
| `src/shared/terminal/`、`src/shared/process-observation/` | 跨进程共享的协议、流帧格式、进程表读取 |

## 一、分层与数据通路（Architecture）

```mermaid
flowchart LR
  subgraph R["Renderer 进程"]
    X["xterm.js 加 WebGL addon"]
  end
  subgraph M["Electron main 进程"]
    D["pty 投递闸门与流控"]
    H["runtime 自有 headless 模型"]
    A["DaemonPtyAdapter 与 Router"]
    RPC["runtime RPC terminal 方法"]
  end
  subgraph J["JS daemon 进程 daemon-entry.js"]
    S["Session 与输出平面"]
    E["HeadlessEmulator"]
    B["流批处理与背压"]
  end
  subgraph N["Rust orca-terminal-host"]
    P["PTY master 与子进程"]
  end
  DISK["terminal-history 磁盘 checkpoint"]
  CLI["orca CLI 与移动端"]

  X -- "pty:write 与 pty:ackData" --> D
  D -- "pty:data" --> X
  D --> A
  A -- "control socket RPC" --> S
  B -- "stream socket 事件" --> A
  A --> H
  S --> E
  S --> B
  S -- "pty-bridge-v1 帧" --> P
  A -- "周期 checkpoint" --> DISK
  CLI --> RPC
  RPC --> H
  RPC --> A
```

### 1.1 各层只做一件事

Rust host 的 README 把边界写得很死：它只拥有 OS PTY 句柄、子进程 I/O 和进程树检查，会话身份、VT 仿真、scrollback/快照、shell 启动规划都留在 TypeScript 的 `DaemonServer` 里（[native/orca-terminal-host/README.md:3](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L3)），并明确禁止在 crate 里做 VT 仿真、引入领域概念或做 `SCM_RIGHTS` fd 传递（[README.md:28-30](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L28-L30)）。

JS daemon 一侧，`Session` 把子进程输出接入 shell-ready barrier，再进入输出平面（[src/main/daemon/sessions/session.ts:84-90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session.ts#L84-L90)）。输出平面的 `emit` 是整条链路的核心汇合点，同一块数据依次做三件事：

```ts
// src/main/daemon/sessions/session-output-plane.ts:261-283（节选）
emit(emission: PtyIngressEmission): void {
  let { data } = emission
  const rawLength = emission.rawEndSeq - emission.rawStartSeq
  if (this.streamOpened) {
    this._outputSequence += rawLength      // 1. 推进输出序号
  }
  if (data.length > 0) {
    this.emulatorSlot.write(data)          // 2. 喂给 headless 仿真器
    data = this.deviceAttributesQueryFilter?.accept(data) ?? data
  }
  if (data.length > 0) {
    this.record({ kind: 'output', data })  // 3. 记入待 checkpoint 的增量
  }
  for (const client of this.attachedClients) {
    client.onData(data /* … */)            // 4. 扇出给已 attach 的客户端
  }
}
```

来源：[session-output-plane.ts:261-283](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session-output-plane.ts#L261-L283)。`outputSequence` 是后面“快照与实时流去重”的锚点：即使字节被稀疏化丢弃，序号仍按原始长度前进（同文件 264 行注释）。

main 进程**又维护了一份**自己的 headless 模型：`onPtyData` 对每个 chunk 推进自己的序号、扫 OSC 7 cwd、处理 agent 状态 OSC、预扫标题（[src/main/runtime/terminal/output/pty-output-ingestion.ts:100-118](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/output/pty-output-ingestion.ts#L100-L118)）。这样 CLI、orchestration 读终端时不必跨进程问 daemon，renderer 的 pane 隐藏或未挂载时也仍有模型可读。

### 1.2 PTY 后端选择

`spawnUnifiedPty` 优先走 Rust host，只有在 `ORCA_USE_RUST_PTY_HOST=0` 或二进制缺失时才回落到 `node-pty`；独立 Bun 构建的 `orcad` 不带 node-pty，缺二进制直接报错（[src/main/pty/rust-pty-host/pty-backend.ts:225-257](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/rust-pty-host/pty-backend.ts#L225-L257)）。daemon 启动时把 Rust host 配置为 detached 模式，与 daemon 端点放在同一目录（[src/main/daemon/daemon-entry.ts:60-61](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/daemon-entry.ts#L60-L61)）；host 以 `detached: true` + `unref()` 方式拉起，监听 `pty-host-v1.sock` 并用 token 文件鉴权（[src/main/pty/rust-pty-host/rust-pty-host-endpoint.ts:131-167](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/rust-pty-host/rust-pty-host-endpoint.ts#L131-L167)）。

`pty-bridge-v1` 的帧格式是 `[u32 BE 长度][u8 kind][payload]`，上限 16 MiB（[README.md:36-44](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L36-L44)）：

| Kind | 方向 | 载荷 |
| --- | --- | --- |
| `0x01 CMD_JSON` | daemon → host | `{ id, op }` 命令信封 |
| `0x02 CMD_WRITE` | daemon → host | `[pty_id][原始字节]` |
| `0x03 CMD_FENCED_WRITE` | daemon → host | `[pty_id][期望的前台 pgid][原始字节]` |
| `0x81 EVT_JSON` | host → daemon | 命令应答与事件 |
| `0x82 EVT_DATA` | host → daemon | `[pty_id][前台 pgid][原始字节]` |

值得注意的是 `EVT_DATA` 每帧都带前台进程组 id，`CMD_FENCED_WRITE` 则带“期望的前台 pgid”——写入只在前台进程仍是预期那个时才落地（推断：用于避免把发给 agent 的输入误写进已经换了前台程序的终端，依据是帧字段命名与 v55 注释“在物理 PTY owner 处观测前台组”，[daemon-protocol-version.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-protocol-version.ts#L20)）。

### 1.3 daemon 协议

客户端对同一个 daemon 开**两条** socket，hello 里用 `role: 'control' | 'stream'` 区分，并携带版本号与 token（[src/main/daemon/protocol/daemon-hello-protocol.ts:1-13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-hello-protocol.ts#L1-L13)、[transport/client/daemon-client.ts:154](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/client/daemon-client.ts#L154)）。流 socket 可协商为 `binary-v1` 分帧，老 daemon 忽略该字段继续用 NDJSON（[daemon-hello-protocol.ts:9-10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-hello-protocol.ts#L9-L10)、[daemon-stream-binary-framing.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/framing/daemon-stream-binary-framing.ts#L12)）。

主要请求类型（[src/main/daemon/protocol/daemon-rpc-contract.ts:255-292](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L255-L292)）：

| 请求 | 作用 |
| --- | --- |
| `createOrAttach` | 幂等的“创建或附着”，带 cwd/env/shell/启动命令/历史种子（[39-79 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L39-L79)） |
| `write` / `resize` / `signal` / `kill` | 基本控制；`kill` 可带 `expectedIncarnationId`、`requireIdle` 等围栏条件（[133-145 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L133-L145)） |
| `pausePty` / `resumePty` | 生产者流控通知，不走 RPC 应答（[106-121 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L106-L121)） |
| `setSessionBackground` | 标记会话为后台，允许 daemon 稀疏化其流（[123-131 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L123-L131)） |
| `getSnapshot` / `takePendingOutput` | 读快照；取增量 checkpoint 记录（[211-253 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L211-L253)） |
| `detach` / `listSessions` / `shutdownIfIdle` | 生命周期；空闲才退出的原子判定 |
| `exportHandoverState` 等 | daemon 热交接（见第三节） |

以 `notify_` 为前缀的请求 id 表示 fire-and-forget，daemon 不回应（[daemon-rpc-contract.ts:342-343](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L342-L343)）。

流上的事件除了 `data` / `exit`，还有 `dataGap`（监控流丢了字节，但 daemon 仿真器保有完整模型）、`sessionBackgroundMarker`（扫描权在流的某个位置移交）、`transientFact`（bell、命令结束、PR 链接、前台变化）（[src/main/daemon/protocol/daemon-stream-events.ts:36-71](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-stream-events.ts#L36-L71)）。

## 二、会话存活与恢复（Survival & Replay）

### 2.1 为什么需要独立 daemon

应用退出时 main 调 `disconnectDaemon()`，只断开连接、保留热会话与“未干净结束”的历史（[src/main/daemon/providers/lifecycle/daemon-provider-state.ts:126-131](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/lifecycle/daemon-provider-state.ts#L126-L131)）；`disconnectOnly` 的注释说明它故意**不**把历史标记为已结束，这样“应用关闭期间 daemon 又崩了”仍然可恢复（[daemon-pty-event-subscriptions.ts:249-250](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/adapter/daemon-pty-event-subscriptions.ts#L249-L250)）。

为了让 daemon 真正活过“应用升级”，各平台都要把它从应用的生命周期里摘出来：

| 平台 | 手段 | 出处 |
| --- | --- | --- |
| macOS | 通过 launchd 启动签名的 helper bundle，副本放在更新器不会替换的路径 | [macos-daemon-launchd.ts:131](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/executable-host/macos/macos-daemon-launchd.ts#L131)、[macos-daemon-bundle.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/executable-host/macos/macos-daemon-bundle.ts#L22) |
| Linux | 放进独立的 systemd user scope；AppImage 给 daemon 单独的 FUSE 挂载 | [daemon-cgroup-scope.ts:264](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/process-scopes/daemon-cgroup-scope.ts#L264)、[daemon-appimage-launch.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/executable-host/linux/daemon-appimage-launch.ts#L1) |
| Windows | 把 Electron runtime 拷到 NSIS 安装目录“击杀区”之外再启动 | [daemon-host-relocation.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/executable-host/windows/daemon-host-relocation.ts#L38) |

daemon 内部还把 native PTY 回调里的异常吞掉以保住其它会话，其余异常才致命（[daemon-entry.ts:84-97](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/daemon-entry.ts#L84-L97)）。

本机对照：`~/Library/Application Support/orca/daemon/` 下可见 `daemon-v73.sock`、`daemon-v73.pid`、`daemon-v73.token`、`pty-host-v1.token`（仅列文件名，未读内容），与源码中的命名规则一致。

### 2.2 三种恢复路径

```mermaid
sequenceDiagram
  participant R as Renderer xterm
  participant M as Main adapter
  participant D as JS daemon
  participant E as HeadlessEmulator
  participant F as 磁盘 history

  R->>M: pty:spawn 带 sessionId
  M->>D: createOrAttach
  alt 会话仍在 daemon 中 热恢复
    D->>E: getSnapshot
    E-->>D: scrollbackAnsi 加 rehydrate 加 snapshotAnsi
    D-->>M: isNew false 加 snapshot 加 outputSequence
    M-->>R: snapshot 与 snapshotCols Rows
    R->>R: reset 后按快照尺寸回放
    D-)M: 后续 data 事件 带 seq
    M-)R: pty:data 丢弃序号已被快照覆盖的部分
  else daemon 已无此会话 冷恢复
    M->>F: 读 checkpoint 与日志
    M->>D: createOrAttach 带 historySeed
    D->>E: 用种子灌入仿真器 再启动新 shell
    D-->>M: isNew true 加 historySeeded
    M-->>R: coldRestore 载荷
    R->>M: pty:ackColdRestore
  end
```

**热恢复（warm reattach）**。`TerminalSnapshot` 不是一份屏幕截图，而是一组可拼接的 ANSI 片段（[src/main/daemon/protocol/terminal-snapshot.ts:11-33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/terminal-snapshot.ts#L11-L33)）：

| 字段 | 含义 |
| --- | --- |
| `scrollbackAnsi` | 主缓冲区历史；当 `snapshotAnsi` 是 alt screen 时单独保存 |
| `rehydrateSequences` | 恢复终端模式（鼠标、bracketed paste 等）所需的序列 |
| `snapshotAnsi` | 当前屏幕帧 |
| `frameRestoreAnsi` | alt screen 帧之外可单独恢复的模式与光标 |
| `pendingEscapeTailAnsi` | 被 chunk 边界切断的半截转义序列，必须最后恢复 |
| `outputSequence` | 快照对应的流位置，用于和实时字节去重 |
| `cols` / `rows` / `cwd` / `modes` / `lastTitle` | 尺寸与元数据 |

main 把它拼成 `snapshotPrefix + snapshotFrame` 交给 renderer，alt screen 的情况下三段分开传，标题和半截转义也分别携带（[src/main/daemon/providers/adapter/daemon-pty-spawn-result.ts:276-315](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/adapter/daemon-pty-spawn-result.ts#L276-L315)）。`SerializeAddon` 不保存解析器状态，所以仿真器要自己记住未完成的转义尾巴（[src/main/daemon/emulation/headless-emulator.ts:83-84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L83-L84)）。

仿真器本身是 `@xterm/headless` 的 `Terminal` 加 `SerializeAddon`、`Unicode11Addon`，并刻意与 renderer 对齐 kitty 键盘标志解析和字符宽度，避免快照行错位（[headless-emulator.ts:95-113](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L95-L113)）。回放、种子、水合这些写入**绝不**允许产生查询应答，只有显式标记的实时 chunk 才能回复，防止重放出的 DA/颜色查询被当成输入写回 shell（[headless-emulator.ts:58-60、81-82](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L58-L82)）。

**空闲仿真器挂起**。常驻一个 xterm 实例很占内存，所以会话空闲 60 秒（已退出的 5 秒）后仿真器被序列化成 LZ4 压缩的 checkpoint 并释放，需要时再重建（[src/main/daemon/sessions/suspended-emulator-checkpoint.ts:10-11、29-39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/suspended-emulator-checkpoint.ts#L10-L39)）；挂起被错峰（±15% 抖动、每次让出 25 ms），避免批量恢复或睡眠唤醒时卡住事件循环（[idle-emulator-suspend-pacer.ts:1-21](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/idle-emulator-suspend-pacer.ts#L1-L21)）。

**冷恢复（cold restore）**。daemon 也没了的时候靠磁盘。历史目录是 `userData/terminal-history`（[src/main/daemon/launch/daemon-launch-paths.ts:26-27](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-launch-paths.ts#L26-L27)），由 **main 侧的 adapter** 而不是 daemon 写入：adapter 每 5 秒对“脏”会话做一次 checkpoint（[daemon-pty-runtime-state.ts:164](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/adapter/daemon-pty-runtime-state.ts#L164)、[daemon-pty-checkpoint-scheduler.ts:19-51](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/checkpointing/daemon-pty-checkpoint-scheduler.ts#L19-L51)），通过 `takePendingOutput` 取增量记录（output / resize / clear），避免每次都序列化整个仿真器（[daemon-rpc-contract.ts:226-230](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L226-L230)）。daemon 侧的待取增量上限 2 MiB，溢出则要求做一次全量快照（[session-pending-output.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session-pending-output.ts#L4)、[daemon-rpc-contract.ts:250-251](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-rpc-contract.ts#L250-L251)）。恢复时历史被当作种子灌进新会话的仿真器，再启动一个**新的 shell**；adapter 据 `isNew` / `historySeeded` 决定返回 `coldRestore` 载荷（[daemon-pty-spawn-result.ts:179-221](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/adapter/daemon-pty-spawn-result.ts#L179-L221)）。冷恢复只还原画面，进程已经没了；对应地 renderer 在冷恢复后要清掉崩溃 TUI 遗留的模式字节（[apply-reattach-payload.ts:299](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/pty-connection/reattach/apply-reattach-payload.ts#L299)）。

macOS 登录会话死亡时 daemon 会直接 `process.exit(1)` 而跳过 PTY 清理，目的正是让替换它的 daemon 能从“未干净结束”的元数据冷恢复 scrollback（[daemon-entry.ts:177-183](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/daemon-entry.ts#L177-L183)）。

## 三、版本协商与新旧 daemon 并存（Versioning & Upgrade）

### 3.1 版本号即命名空间

```ts
// src/main/daemon/launch/daemon-spawner.ts:172-190（节选）
export function getDaemonSocketPath(runtimeDir, protocolVersion = PROTOCOL_VERSION) {
  if (process.platform === 'win32') {
    const suffix = createHash('sha256').update(runtimeDir).digest('hex').slice(0, 12)
    return `\\\\?\\pipe\\orca-terminal-host-v${protocolVersion}-${suffix}`
  }
  return resolveDaemonUnixSocketPath(runtimeDir, `daemon-v${protocolVersion}.sock`)
}
// token 与 pid 同理：daemon-v${protocolVersion}.token / .pid
```

来源：[daemon-spawner.ts:172-190](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-spawner.ts#L172-L190)。daemon 对 hello 做**严格相等**校验，版本不同直接拒绝（[src/main/daemon/server/daemon-client-connections.ts:134-139](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/server/daemon-client-connections.ts#L134-L139)）。所以兼容性不是靠 daemon 同时说多种方言，而是靠**新客户端保留对旧方言的说法**：

- `PROTOCOL_VERSION = 73`，`PREVIOUS_DAEMON_PROTOCOL_VERSIONS` 列出 1 到 72（[daemon-protocol-version.ts:34、72-76](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-protocol-version.ts#L34-L76)）。
- 每个功能有自己的门控常量，例如 `REPAINT_REQUEST_PROTOCOL_VERSION = 60`、`GET_SIZE_PROTOCOL_VERSION = 18`，客户端对低版本 daemon 不发它不认识的请求（[daemon-protocol-version.ts:35-60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-protocol-version.ts#L35-L60)）。
- 文件头注释逐版本记录了 bump 的原因，第一行点明动机：daemon 会活过应用更新，所以线上行为必须按版本门控（[daemon-protocol-version.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-protocol-version.ts#L1)）。很多 bump 并不改线协议，只是为了“让新终端落到新 daemon 上”以获得新的 shell wrapper 或环境语义（如 v40、v52、v53 的注释）。

**“attachable” 的含义**：一个构建能 attach 某 daemon，当且仅当该 daemon 的协议号等于构建的当前号，或在其 previous 列表里（[src/main/managed-server/activation/orcad-daemon-protocol-crossing.ts:18-26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-daemon-protocol-crossing.ts#L18-L26)）。更新前会做一次“crossing”评估，结果为 `no-live-terminals` / `attachable` / `strands-live-terminals` / `unverifiable`（[同文件 28-32 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-daemon-protocol-crossing.ts#L28-L32)）；会搁浅活终端的更新被拒绝并提示先关终端（[src/main/orcad/updates/orcad-terminal-restart-safety.ts:49-52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/updates/orcad-terminal-restart-safety.ts#L49-L52)）。更新清单在 `vendor.daemonProtocolVersion` 里带目标协议号，目标号小于当前号即视为降级（[src/shared/updater/daemon-protocol-downgrade.ts:4-30](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/updater/daemon-protocol-downgrade.ts#L4-L30)）。

### 3.2 启动时的收养与路由

`initDaemonPtyProvider` 的流程（[src/main/daemon/providers/lifecycle/daemon-provider-init.ts:63-198](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/lifecycle/daemon-provider-init.ts#L63-L198)）：

1. `DaemonSpawner.ensureRunning()` 得到当前协议的 daemon（收养已有的或新起一个），受崩溃循环节流保护（[daemon-spawner.ts:94-98](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-spawner.ts#L94-L98)）。
2. 遍历 `PREVIOUS_DAEMON_PROTOCOL_VERSIONS`，探测每一代的 socket，活着的建 legacy adapter（[daemon-legacy-adapters.ts:65-101](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-legacy-adapters.ts#L65-L101)）；v69 及以上的旧 daemon 先尝试跨协议热交接，成功就不再需要 adapter（[同文件 111-119 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-legacy-adapters.ts#L111-L119)）。
3. 同时发现**更新**协议的 daemon（降级场景），这类只“hold”住它们的 tab，不去用它们的 RPC（[daemon-provider-init.ts:138-146](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/lifecycle/daemon-provider-init.ts#L138-L146)、[daemon-newer-protocol-hold.ts:111-114](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-newer-protocol-hold.ts#L111-L114)）。
4. 有 legacy 或 hold 时装 `DaemonPtyRouter`，否则直接用当前 adapter；降级模式装 `DegradedDaemonPtyProvider`（[daemon-provider-init.ts:148-165](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/lifecycle/daemon-provider-init.ts#L148-L165)）。

路由规则很简单：已知会话走它的 owner，新会话一律去当前 daemon（[src/main/daemon/providers/routing/daemon-pty-router.ts:89-114、149-151](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-pty-router.ts#L89-L151)）。旧代 daemon 不会被强行迁移——注释写明是为了“保留旧协议会话，不把它们重启进新的代码与环境语义”（[daemon-legacy-adapters.ts:121-122](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-legacy-adapters.ts#L121-L122)）；它们排空后通过服务端原子判定的 `shutdownIfIdle` 自行退役（[daemon-legacy-idle-retirement.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/routing/daemon-legacy-idle-retirement.ts#L18)）。

### 3.3 同协议但代码过期：替换预检

应用小版本更新往往不 bump 协议号，此时 socket 上坐着的是**旧代码的同协议 daemon**。`prepareDaemonReplacement` 的决策原则是“代码新鲜度不能以活 PTY 为代价”（[src/main/daemon/launch/daemon-replacement-preflight.ts:162-163](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L162-L163)）：

| 现任 daemon 状态 | 处置 | 出处 |
| --- | --- | --- |
| 健康，且与当前 bundle 一致 | 收养 | [220 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L220) |
| 健康，但来自旧 bundle 或不同安装路径，且空闲 | `idleOnly` 清理后替换 | [161-175 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L161-L175) |
| 同上，但不空闲 | 先尝试热交接，失败则保留旧 daemon | [176-184 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L176-L184) |
| 健康检查失败，但有活会话 | 保留；若是 PTY spawn 不健康则进降级模式 | [246-257 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L246-L257) |
| 健康检查失败，无活会话 | 按 pid 围栏杀掉再启动新 daemon | [271-273 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-replacement-preflight.ts#L271-L273) |

**降级模式**（`degraded-new-pty-fallback`）：旧 daemon 的会话继续可用，新终端改由 main 进程内的本地 provider 承载、**不具备持久性**，直到用户手动重启 daemon（[daemon-out-of-process-launcher.ts:301-306](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-out-of-process-launcher.ts#L301-L306)）。被保留的过期 daemon 排空后会被回收（[daemon-provider-init.ts:135-136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/providers/lifecycle/daemon-provider-init.ts#L135-L136)）。

### 3.4 热交接（v69+）

因为 PTY fd 在 Rust host 手里，JS daemon 换代只需要换“控制者”。同协议交接步骤（[src/main/daemon/launch/daemon-live-handover.ts:82-170](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-live-handover.ts#L82-L170)）：

1. 在 staging socket 上启动一个来自新 bundle 的 daemon。
2. 对现任发 `exportHandoverState`，得到一个状态 bundle 文件路径和 Rust host 端点。
3. 对新 daemon 发 `importHandoverState`。
4. 现任 `completeHandoverRetirement` 退役。
5. 新 daemon `rebindEndpoint` 到规范 socket 路径。

Rust host 侧配合：`prepareHandover` 在一个确定的因果边界冻结流并缓冲输出与退出事件（每 PTY 上限 4 MiB，绝不丢 `exit` / `inputClosed`），新 daemon 用 `hello { claimController: true, startBuffered: true }` 原子地驱逐旧控制者，再 `resumeStream` 排空缓冲（[native/orca-terminal-host/README.md:12](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L12)、[src/server.rs:11](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/src/server.rs#L11)）。任一步失败则 `abortHandoverState` 并保留现任；“import 已发出但应答不明”的情况有专门的恢复分支，避免 PTY 滞留在 staging socket 上（[daemon-live-handover.ts:171-207](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/launch/daemon-live-handover.ts#L171-L207)）。

### 3.5 端点所有权

多个 daemon 争同一个 socket 路径是这个子系统踩坑最多的地方。`src/main/daemon/AGENTS.md` 记录了两条不变量：只有正在把自己发布到规范端点的 daemon 才可以改这个目录项，且只能替换它刚证明已死的项；任何角色都不删除不是自己创建的名字（[AGENTS.md:8-11](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/AGENTS.md#L8-L11)）。实现上是“私有名 bind → 独占 `link` → `EEXIST` 时连接探活 → 复核 → 一次 `rename`”（[AGENTS.md:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/AGENTS.md#L20)），并明确“判断不了”不等于“已死”、退出时不删端点（[AGENTS.md:26、45](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/AGENTS.md#L26-L45)）。

## 四、背压、批处理与渲染性能（Flow Control & Rendering）

### 4.1 逐跳背压

| 跳 | 机制 | 关键数值 | 出处 |
| --- | --- | --- | --- |
| renderer → main | xterm 解析完成后 `pty:ackData` 归还字符额度 | 每 PTY 在途 512 KiB，全局 8 MiB | [terminal-pty-ack-gate.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/pty-transport/delivery/terminal-pty-ack-gate.ts#L29)、[delivery/constants.ts:5-6](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/constants.ts#L5-L6) |
| main → daemon | 待投递超过高水位则 `pausePty`，低于低水位 `resumePty` | 高 256 KiB，低 32 KiB，5 秒重申 | [pty-producer-flow-control.ts:5-8、39-62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/pty-producer-flow-control.ts#L5-L62) |
| daemon 流 socket | 每会话独立水位；总量过高时收紧 | 会话 256/128 KiB，总量 4 MiB/1 MiB，受压时 64/32 KiB | [daemon-stream-backpressure.ts:7-15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-backpressure.ts#L7-L15) |
| daemon → Rust host | `pause` / `resume` 命令暂停 PTY reader | 写队列每会话 16 MiB | [README.md:20-22](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L20-L22) |

水位按**会话**计，注释给了原因：刷屏的兄弟会话不能排在交互会话前面（[daemon-stream-backpressure.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-backpressure.ts#L7)）。

暂停是危险操作，所以有三道保险（[src/main/daemon/sessions/session-producer-pause.ts:17-23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session-producer-pause.ts#L17-L23)）：

- 5 秒 failsafe：丢失的 resume 通知不能把 shell 卡死（main 侧的 5 秒重申正是为了在 failsafe 自动恢复后续上背压）。
- 60 秒流停滞看门狗：半开的消费者到期后先丢积压再恢复生产者。
- 用户在暂停的流后面打字，2 秒内要求恢复。

此外没有任何 viewer 时立即释放暂停（[session.ts:198-205](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session.ts#L198-L205)）。

### 4.2 批处理与交互优先

daemon 与 main 各自以 2 ms 为间隔合批，注释说明选这么短是因为两层都在合批，要限制叠加的回显延迟（[daemon-stream-data-batcher.ts:34-35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-data-batcher.ts#L34-L35)、[delivery/constants.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/constants.ts#L1)）。daemon 把合并后的洪流切成 64 KiB 片写 socket，并让小于 4 KiB 的小会话绕过被 hold 的洪流（[daemon-stream-data-batcher.ts:37-46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-data-batcher.ts#L37-L46)）。main 向 renderer 每次 flush 最多 2 次写、每次 16 KiB，并给“交互输出”留专门额度：按键后 100 ms 内、不超过 1024 字符的输出走快车道（[delivery/constants.ts:3-4、12-15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/constants.ts#L3-L15)）；切片之间让出事件循环，避免后台洪流拖慢按键写入（[delivery/flush.ts:212](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/flush.ts#L212)）。同步输出帧（DEC 2026）不被切开（[flush.ts:143](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/flush.ts#L143)）。renderer 侧同样有滚动窗口预算：500 ms 窗口内前台 pane 立即写 128 KiB，非活动 pane 32 KiB（[foreground-output-budgets.ts:1-9](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/terminal-pane/pty-connection/output/foreground-output-budgets.ts#L1-L9)）。

### 4.3 隐藏 pane：丢流保模型

这是整个设计里最省资源的一招。两层都会丢：

- **main → renderer**：隐藏 pane 的字节在模型摄入后直接丢弃投递，reveal 时从快照恢复；有 sidecar 消费者感兴趣时才保持原始字节流（[src/main/ipc/pty/delivery/pty-hidden-delivery-gate.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/pty-hidden-delivery-gate.ts#L1)、[flush.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/flush.ts#L105)）。
- **daemon → main**：main 调 `setPtyBackgrounded`（[producer-sync.ts:51](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/delivery/producer-sync.ts#L51)），daemon 对后台会话只保留尾部：每会话 512 KiB、最少 64 KiB、全局预算 2 MiB，足够一次完整 TUI 重绘（[daemon-stream-keep-tail-drop.ts:1、11-15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-keep-tail-drop.ts#L1-L15)）。被丢的部分以 `dataGap` 事件告知下游。

丢字节的代价是“副作用事实”可能跟着丢，所以 daemon 在稀疏化**之前**先扫原始字节，把 bell、命令结束、PR 链接等以 `transientFact` 事件单独送出（[daemon-background-transient-facts.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-background-transient-facts.ts#L1)）；被丢段落里的终端查询（需要应答的那种）会被“打捞”出来，上限 4096 字符（[daemon-stream-keep-tail-drop.ts:30-31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/transport/stream/daemon-stream-keep-tail-drop.ts#L30-L31)）。

### 4.4 WebGL 资源管理

依赖是 beta 通道的 xterm 6.1 全家桶，含 `addon-webgl`、`addon-serialize`、`headless`（[package.json:316-325](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L316-L325)）。WebGL 默认开启（[pane-webgl-renderer.ts:39](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/pane-manager/terminal-rendering/pane-webgl-renderer.ts#L39)），围绕它的策略：

- 隐藏 pane 30 秒后释放约 15 MiB 的 drawing buffer，但保留 WebGL2 上下文与字形 atlas（约 3.5 MiB），切回时在 `ResizeObserver` 里同步恢复；最多保留 12 个隐藏上下文，LRU 淘汰（[terminal-webgl-hidden-retention.ts:4-6](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/pane-manager/terminal-rendering/terminal-webgl-hidden-retention.ts#L4-L6)、[hidden-worktree-webgl-budget.ts:1-4](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/pane-manager/terminal-rendering/hidden-worktree-webgl-budget.ts#L1-L4)）。
- 当前活动、鼠标悬停预热、键盘相邻预热的 worktree 不参与回收，保证 0 ms 切换（同上 3 行）。
- 上下文丢失 60 秒内最多重试 3 次，之后不再重试（[pane-webgl-context-loss-policy.ts:3-5](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/pane-manager/terminal-rendering/pane-webgl-context-loss-policy.ts#L3-L5)）；attach 失败按 pane 记忆而不是全局，避免一个 pane 的失败把其它 pane 困在 DOM 渲染器上（[pane-webgl-renderer.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/lib/pane-manager/terminal-rendering/pane-webgl-renderer.ts#L41)）。

## 五、Shell 集成与进程观测（Shell Integration）

### 5.1 环境注入

环境在 main 侧 `src/main/ipc/pty/host-env/` 组装后随 `createOrAttach.env` 下发。与“终端知道自己是谁”相关的变量：

| 变量 | 含义 | 出处 |
| --- | --- | --- |
| `ORCA_PANE_KEY` / `ORCA_TAB_ID` / `ORCA_WORKTREE_ID` | 该 shell 所属的 pane、tab、工作区；pane 身份无法证明时会被**删除**而非沿用继承值 | [spawn-pane-env.ts:47-68](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/spawn-pane-env.ts#L47-L68) |
| `ORCA_CLI_COMMAND` / `ORCA_CLI_BIN_DIR` / `ORCA_USER_DATA_PATH` | CLI 启动器的绝对路径，其目录被前插到 `PATH` | [orca-cli-child-path.ts:27-39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/cli/launchers/orca-cli-child-path.ts#L27-L39) |
| `ORCA_AGENT_HOOK_PORT` / `_TOKEN` / `_ENV` / `_VERSION` / `_TRANSPORT` / `_ENDPOINT` | agent hook 回调 main 的坐标 | [server-runtime-env.ts:13-30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/agent-hooks/server/server-runtime-env.ts#L13-L30) |
| `ORCA_AGENT_LAUNCH_TOKEN` | 由 Orca 发起的 agent 启动的凭据 | [spawn-env-keys.ts:21-29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/spawn-env-keys.ts#L21-L29) |
| `ORCA_CODEX_HOME` 等 agent 专属变量 | 按 pane 选定的 agent 配置根 | [assembly.ts:254-262](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L254-L262) |

一个反复出现的纪律是**先清继承再注入**：嵌套在 Orca 终端里启动的终端不能继承父 pane 的 hook 坐标、会话 id 或 agent 配置覆盖（[assembly.ts:121-127](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L121-L127)、[spawn-env-keys.ts:31-35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/spawn-env-keys.ts#L31-L35)）。

### 5.2 Shell wrapper 与标记序列

Orca 不改用户的 rc 文件，而是生成 wrapper 目录（zsh 通过临时接管 `ZDOTDIR`，执行前把原值交还，并拒绝把自己的 wrapper 目录当成用户目录，[shell-templates.ts:27-40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/shell-templates.ts#L27-L40)）。wrapper 发出的标记：

| 序列 | 用途 | 出处 |
| --- | --- | --- |
| `OSC 777;orca-shell-start:<pid>` | shell 启动身份 | [shell-templates.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/shell-templates.ts#L25)、[shell-startup-identity-scanner.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/shell-startup-identity-scanner.ts#L1) |
| shell-ready 标记（首个 prompt 发一次） | 解除启动命令的排队 | [shell-templates.ts:55-64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/shell-templates.ts#L55-L64) |
| `OSC 133;A / C / D;<exit>` | prompt 开始、命令开始、命令结束与退出码 | [zsh-startup-wrapper-builder.ts:62-68](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/zsh-startup-wrapper-builder.ts#L62-L68) |
| `OSC 7` | cwd 上报，daemon 仿真器与 main 各扫一遍 | [headless-emulator.ts:26、89-94](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L26-L94)、[pty-output-ingestion.ts:110](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/output/pty-output-ingestion.ts#L110) |

shell-ready barrier 解决的是“启动命令打得太早被 rc 文件吞掉”：Orca 自己的启动命令被 barrier 压住直到 shell 能读（[session.ts:155-160](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session.ts#L155-L160)），而人的键入不受此限（[session.ts:132-133](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/sessions/session.ts#L132-L133)）。daemon 用正则扫 OSC 133 追踪 shell 生命周期（[terminal-shell-lifecycle-scanner.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/shell-readiness/terminal-shell-lifecycle-scanner.ts#L18)）。PowerShell 有对应的 OSC 133 bootstrap（[powershell-osc133-bootstrap.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/pty/shell-startup/powershell-osc133-bootstrap.ts#L7)）。

### 5.3 进程观测、端口与 agent 识别

- **前台进程**：daemon 侧 `createPtyForegroundProcessTracker` 带 1 秒的 agent 前台缓存，以及 shell 前台 5 秒重试、输出后 10 秒热窗口等节奏（[src/main/daemon/pty-subprocess/foreground-process-tracker.ts:39-52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/pty-subprocess/foreground-process-tracker.ts#L39-L52)）；前台变化以 `foreground-changed` 事实上报（[daemon-stream-events.ts:63-64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-stream-events.ts#L63-L64)）。
- **进程表**：macOS 上通过打过补丁的 node-pty addon 在进程内读 `kinfo_proc`，不再每次轮询 fork setuid 的 `ps`；不可用时回落到 ps/lsof（[src/shared/process-observation/darwin/libproc-addon.ts:9、70](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/process-observation/darwin/libproc-addon.ts#L9-L70)、v54 注释 [daemon-protocol-version.ts:21](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-protocol-version.ts#L21)）；并发与近期的抓取被合并（[process-snapshot-cache.ts:24](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/process-observation/tables/process-snapshot-cache.ts#L24)）。
- **端口**：`scanWorkspacePorts` 扫监听端口并归属到 worktree，上限 200（[src/main/ports/local-workspace-port-scanner.ts:25-32](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ports/local-workspace-port-scanner.ts#L25-L32)）；另有按 PTY 缓冲的 `advertisedUrlWatcher` 从终端输出里抓 dev server 打印的 URL，用“打印出来的 origin”补充内核 bind 地址（[advertised-url-watcher.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ports/advertised-url-watcher.ts#L1)）。
- **agent 状态**：三路来源。其一是 hook——agent 的 hook 脚本用上表的 `ORCA_AGENT_HOOK_*` 回调 main，凭 `ORCA_PANE_KEY` 定位 pane；其二是带内 `OSC 9999;{json}` 状态序列，在 main 的 `onPtyData` 中解析并从送往 renderer 的数据里剥离（[src/shared/agent-status/transport/agent-status-osc.ts:8、52](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/agent-status/transport/agent-status-osc.ts#L8-L52)、[pty-output-ingestion.ts:113-116](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/output/pty-output-ingestion.ts#L113-L116)）；其三是前台进程识别加标题追踪。hook 的处理细节不在本页范围。

## 六、其他子系统如何读写终端（Programmatic Access）

所有外部访问都经 runtime RPC 的 `terminal.*` 方法，不直接碰 daemon。

- **读**：CLI 调 `terminal.read`（[src/cli/terminals/terminal.ts:111](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/terminals/terminal.ts#L111)），落到 `runtime.readTerminal`（[terminal-query-methods.ts:141-153](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/terminal/terminal-query-methods.ts#L141-L153)）。读有两种形态：基于行缓冲的流式 tail（带 `cursor` 可续读），和 `screen: true` 的渲染后屏幕；后者优先用 main 的可见状态，取不到再向 provider 要投影（[src/main/runtime/terminal/recovery/resolve-terminal-pane.ts:154-234](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/recovery/resolve-terminal-pane.ts#L154-L234)）。结果带 `source` 标签，调用方能知道拿到的是 stream 还是 screen。
- **等**：`terminal.wait`（[terminal.ts:130](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/terminals/terminal.ts#L130)），实现在 `src/main/runtime/terminal/wait/`，综合 TUI 空闲证据、hook、阻塞对话框检测来判定“agent 停下来了”。
- **写**：`terminal.send`（[terminal-send-method.ts:47-53](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/terminal/terminal-send-method.ts#L47-L53)）。它远不是“把字符串写进 PTY”：先唤醒休眠的 agent、拒绝过期 handle、检查 driver 与锁（[同文件 100-106 行](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/terminal/terminal-send-method.ts#L100-L106)）。
- **orchestration 给 agent 发消息**：`send-agent-turn` 调 `runtime.sendTerminalAgentPrompt(handle, body, …)`（[src/main/runtime/orchestration/turn-delivery/send-agent-turn.ts:122](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/turn-delivery/send-agent-turn.ts#L122)、[terminal-plugin-hooked-input.ts:49](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/terminal/input/terminal-plugin-hooked-input.ts#L49)）。`src/main/runtime/terminal/input/` 下有一整套围绕它的文件：composer 草稿读取、提交验证、重新提交、权限对话框 hold 等——把提示“打进 TUI 并确认它真的被提交”是独立的难题（推断：依据目录下的文件命名，未逐一阅读实现）。
- **移动端 / 远程查看**：走 `terminal.subscribe` 与多路复用流，帧格式在 `src/shared/terminal/stream/terminal-stream-protocol.ts`：16 字节头，opcode 含 `Output`、`SnapshotStart/Chunk/End`、`Input`、`Resize`、`Ack`、`SetOutputPaused`、`InputAck` 等，新 opcode 需按流协商后才发送（[12-40 行](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/terminal/stream/terminal-stream-protocol.ts#L12-L40)）。远程流有自己的信用窗口（512 KiB 码元，注释按 8 Mbit/s 中继估算）和约 20 fps 的输出合批（[terminal-output-credit.ts:15-16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/terminal/terminal-output-credit.ts#L15-L16)、[terminal-output-batcher.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/terminal/terminal-output-batcher.ts#L10)）。输入带累积序号与 `applied` / `delivery-unknown` / `resend` 三态 ACK，弱网下既不丢键也不重复（[42-63 行](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/terminal/stream/terminal-stream-protocol.ts#L42-L63)）。

## 七、跨平台差异（Platform Notes）

- **Windows ConPTY**：Rust host 直接调 `CreatePseudoConsole`，`dwFlags = 0`；子进程挂起启动、放进 kill-on-close 的 Job Object 后再恢复（[README.md:51](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L51)）。ConPTY 1.22+ 会在 spawn 时阻塞等待 DA1 应答，所以仿真器要装一个专门的应答器（[headless-emulator.ts:122-133](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L122-L133)）；ConPTY resize 后自己重绘网格，仿真器的 resize 语义因此不同（[headless-emulator.ts:45](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/emulation/headless-emulator.ts#L45)），握手里的 `resizeModel` 字段用来告知对端（[daemon-hello-protocol.ts:50-51](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-hello-protocol.ts#L50-L51)）。daemon 端点用按协议号命名的 Named Pipe（见 3.1）。
- **Unix**：`portable-pty`，master 设 `O_NONBLOCK` 并限定写停滞，避免 `Ctrl-S` 或被 `SIGSTOP` 的子进程卡死 host；dispose 时 `SIGHUP`，300 ms 后对幸存者 `SIGKILL`（[README.md:22、50](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L22-L50)）。
- **WSL**：Windows 的 loopback 不在 WSL 的 NAT 命名空间里，hook 回调要走 guest 内的中继端点（[assembly.ts:131-144](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L131-L144)）；CLI 用受管的 WSL 版本并通过 `ORCA_WSL_CLI_DIR` 暴露（[assembly.ts:291-299](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/pty/host-env/assembly.ts#L291-L299)）；`createOrAttach` 的应答里带 `wslDistro`，`null` 表示原生会话、`undefined` 表示老 daemon（[daemon-create-or-attach-result.ts:19-20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/protocol/daemon-create-or-attach-result.ts#L19-L20)）。
- **`native/windows-*`**：仓库里有 `windows-agent-hook`、`windows-cli-launcher`（Rust）与 `windows-security`、`windows-registry`、`windows-notifications`（node-gyp addon）。本页未读其源码，职责仅能从名字推断。

## 设计取舍与可借鉴点

1. **把“持有 fd 的进程”做到最薄。** Rust host 不懂 VT、不懂会话，于是几乎不需要升级；真正频繁变更的 JS daemon 可以在它上面热交接。自己做的话，哪怕不上 Rust，也值得把“PTY 持有者”和“会话逻辑”拆成两个进程。
2. **用仿真器快照而不是字节日志做回放。** 重放原始字节会重跑所有查询、响铃和副作用，体积也无界；headless xterm + serialize 得到的是有界、幂等的“当前状态”。代价是必须处理序列化器不保存的东西（解析器尾巴、模式、标题、kitty 标志），Orca 的 `TerminalSnapshot` 字段表基本就是这份清单。
3. **协议号进文件名，新客户端向下兼容。** daemon 侧严格相等校验使 daemon 永远只说一种方言，复杂度全部压在“会被升级”的那一侧。并存而非迁移，避免把活会话重启进新环境语义。
4. **“不能判断”绝不等于“已死”。** 替换预检的每个分支都偏向保留活会话，宁可进入有明确提示的降级模式。端点所有权的两条不变量值得照抄。
5. **隐藏即丢流，但要保模型、保事实、保查询。** 多 agent 场景下大多数终端是不可见的，这一条直接决定能开多少个 agent。配套的 `dataGap` 标记与 reveal 时的快照恢复缺一不可。
6. **背压必须有超时与兜底。** 每一处 pause 都配了 failsafe、看门狗和“无 viewer 即释放”，因为暂停一个 agent 的 PTY 等于让 agent 卡死。
7. **main 留一份自己的模型。** 让 CLI、orchestration、移动端读终端不依赖 renderer 是否挂载，也不必每次跨进程。代价是两份仿真器的内存与一致性维护（序号对齐、水合）。
8. **复杂度的真实成本。** `src/main/daemon` 约 5.9 万行、`src/main/runtime/terminal` 约 5.8 万行（非测试文件 `wc -l` 统计），大量代码在处理升级交叉、竞态与平台怪癖。小团队起步时可以只做“单代 daemon + 快照回放 + 隐藏丢流”，把跨代并存和热交接留到真的需要不停机升级时。

## 未核实与待深入

- **用户任务描述里的 “daemonProtocolVersion=73” 的具体出处未定位**。源码里确认了 `PROTOCOL_VERSION = 73` 与更新清单字段 `vendor.daemonProtocolVersion`；本机 `orcad-template.json` 中未搜到同名键。它可能来自某个诊断/census 输出（`OrcadTerminalCensus.daemonProtocolVersion`），未追到展示位置。
- **daemon 进程用什么 runtime 跑**（Electron-as-Node、独立 Node、还是 Bun）在各平台各不相同，本页只确认了 macOS 有“plain Node helper”bundle 与 launchd 路径、Windows 有 Electron runtime 拷贝、`orcad` 有独立 Bun 形态，未梳理完整矩阵。
- **`CMD_FENCED_WRITE` 的用途**是根据帧字段推断的，未读 `pty_session.rs` 中的实现与调用方。
- **热交接的 Rust 侧实现**（`server.rs` 的 epoch、`exited_unacked`、空闲回收）只读了 README 与常量，未读状态机。
- **history 的磁盘格式**（checkpoint 与日志文件布局、GC、隔离区）未读，只确认了目录位置、5 MiB 日志上限等常量（[terminal-history-file-limits.ts:1-5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/daemon/history/storage/terminal-history-file-limits.ts#L1-L5)）。
- **renderer 的 reattach 细节**（`apply-reattach-payload.ts` 的完整顺序、隐藏恢复的调度器）只读了注释行，序列图中“丢弃序号已被快照覆盖的部分”依据的是该文件 192 行注释与 `renderer-ordered-sequence.ts`，未逐行验证。
- **`terminal.wait` 的空闲判定**与 **agent 提示提交验证**只看了文件清单，值得单独成页。
- **SSH / 远程 host 上的终端**（`orcad`、provider relay、tool relay front，即 v63 到 v73 的大部分 bump）不在本页范围，但它们与 daemon 共用进程与协议。
- **`LocalPtyProvider`**（降级模式与无 daemon 时的进程内 provider，[local-pty-provider.ts:55](https://github.com/stablyai/orca/blob/v1.4.301/src/main/providers/local-pty/local-pty-provider.ts#L55)）未读。
- **`native/windows-*`** 各 crate / addon 未读。
- 第四节的数值全部来自常量定义，未验证它们在运行时是否被配置覆盖。
