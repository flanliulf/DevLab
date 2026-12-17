# 回栈 · 远程主机互联与 Agent 指令通信方案（Remote Host Networking and Agent Dispatch）

> 设计日期：2026-12-17（已纳入 7 产品跨仓库源码评审的 10 项修订） · 适用项目：[回栈（cli-session-workbench）](README.md)  
> 关联文档：[产品需求 R01–R20](产品需求.md) · [技术选型与架构](技术选型与架构.md) · [Orca 09 远程运行](../../orca/deepwiki/09-远程运行-SSH-orcad-与移动端.md) · [Herdr Core 协议](../../herdr/deepwiki/08-Core协议与终端恢复.md) · [Paseo 远程配对](../../paseo/deepwiki/06-远程连接与设备配对.md) · [T3 Code 多环境协议](../../t3code/deepwiki/06-多环境与跨机交接.md)

本文针对 **“将一台已安装回栈的机器 A 设为远程主机 → 让另一台已安装回栈的机器 B 安全发现并接入 → 跨机通信与发送 Agent 指令”** 给出可落地的内在架构与协议设计。方案综合了 Orca、Herdr、Paseo、T3 Code、Multica、Pitwall 与 Magpie 7 个参考产品的源码实证，同时严格对齐回栈的 **Rust / Tauri / SQLite 单人技术栈** 与 **R04–R10 安全不变量**（默认不开端口、无静默重发、无模拟注入 PTY、无猜审批、账号不漂移、手机原机强制只读）。

---

## 一、设计目标与取舍边界（Goals and Trade-offs）

### 1.1 目标场景与双一等传输模型

默认安装启动后，机器 A **严守不监听任何网络端口**（仅本机 IPC）。跨机互联采用 **“双一等传输模型（Dual First-Class Transports）”**，两条路线共享同一套 9 字节通用分帧协议、同一套 `RpcDispatcher` 与同一套授权红线：

1. **路线 1 · SSH 受限子系统 stdio 桥（零开放端口一等路线）**：机器 B 通过固定主机密钥的系统 OpenSSH 执行受限子系统 `ssh <host> huizhan connect`（`SshStdioBridge`），**机器 A 零网络端口暴露**即可直接承载分帧 RPC 与二进制终端流；适合默认高安全场景、跳板机与禁开端口内网。
2. **路线 2 · 桌面显式共享直连（LAN / Tailscale / 自定义反代一等路线）**：机器 A 显式开启「共享此电脑」，按选定地址（局域网 / Tailscale / 本机回环 / 自定义反代）签发**短时一次性配对码**链接（`huizhan://pair#offer=...`）；机器 B 粘贴链接完成首次 `Noise_NK` 握手并登记设备 Ed25519 公钥。撤销最后一个非回环设备后，机器 A 自动收回网络端口监听。
3. **跨机指令下发与会话韧性**：程序化指令发送（`turn.submit`）与原生审批严格收敛在已验收的**结构化会话通道**；官方原版 TUI 通过**纯人机交互 PTY 通道**呈现，禁止自动注入或读屏猜审批。机器 B 断网、合盖或重启不中断机器 A 上正在运行的 Agent，重连后按游标或快照无缝续接。

### 1.2 跨产品借鉴、裁剪与安全强化

| 维度 | 跨产品源码实证借鉴 | 针对个人工作台的裁剪 | 按回栈 R04–R10 强化的红线 |
| --- | --- | --- | --- |
| **服务与传输** | **Orca** 同构 `RpcDispatcher`；**Herdr** `ssh box hc connect` 零端口 stdio 桥；**T3 Code** 同一主机有序多路线表 | 去掉 Electron/Node 多平台模板分发与云中继，统一编译为单个 Rust 二进制 `huizhand` | 升级为**双一等传输**（默认不开端口）；WS 强制 **DNS Rebinding `Host` 白名单**与**数据目录密钥文件 API 硬黑名单**（Paseo 实证） |
| **配对与加密** | **Paseo** `Noise_NK_25519_ChaChaPoly_SHA256`（1-RTT 标准握手）+ `#offer=` fragment + 公钥变更指纹强告警；**Orca** 短时邀请限次 | 弃用手写自定义 E2EE 握手与双主机密钥；仅对非回环且 ≥ 1024 B 帧做条件压缩 | 链接仅放**一次性短时配对码（10 分钟、16 次、首次兑换即销毁）**换取客户端 Ed25519 公钥，杜绝长期静态 token 进 URL |
| **分帧与保活** | **Herdr Core** 9B 通用帧头 + `256 KiB / 4 MiB / 64 MiB` 流控 + `SIZE_CONTROL` + Holder 独立线程与 `inexact` 标记 | 去掉多桌面安装锁、多版本激活回滚事务与旧 `relay.js` 桥 | 增设 `bootId` 与 `CommandGate` 启动指令门；1 MiB 尾缓冲重建屏幕强制标 `inexact: true`，绝不把失联当已退出 |
| **指令与状态** | **T3 Code** `CommandGate` 与字节预算降级快照；**Multica** `SupplementReady` 与原子终态队列；**Pitwall** 6s 心跳退让；**Magpie** `applied.json` 归属记录 | 首版去掉多 Agent 自动派工；**彻底移除向 PTY 模拟注入 Prompt 与读屏扣留回车** | 每次发送强验硬 `bindingHash`（`headOid` 拆为基线参考）+ 原机幂等账本，`unknown` 冻结不重发；终端纯人机交互 |
| **路由与额度** | **Orca** 操作归属表与 `pairingRevision` 栅栏；**T3 Code / Magpie** 跨机额度分组与 `sampledAt` 锚定 | 去掉嵌套主机 `nested:<env>/<target>`，首版仅一跳直达 | 归属表独立 `archive` 维与原机 `mobile-readonly` 入站强制只读；过期额度返回 `known=false` 绝不填零 |

---

## 二、总体架构与进程分层（Architecture and Process Isolation）

### 2.1 四层进程解耦模型

断网不丢会话、UI 崩溃不杀 Agent，靠的不是“聪明的重连算法”，而是**进程所有权分层**：

1. **第 1 层 · `huizhan-pty-host`（极薄 PTY/CLI Holder 进程，Rust）**
   - 独立脱离式进程，仅负责持有 OS 级 PTY（macOS/Linux `openpty`、Windows `ConPTY`）或托管结构化 CLI 子进程句柄；逻辑极简、不随 UI 升级而重启。
   - **线程隔离与防死锁（Herdr Core 实证）**：每个 PTY 拥有独立 input 写入线程，面向 `huizhand` 的上行通道使用独立 writer 线程，确保慢读端绝不阻塞持锁状态机。
   - **尾缓冲与 `inexact` 精度标记**：为每个 PTY 维护约 **1 MiB 环形尾缓冲**，以便 `huizhand` 崩溃重启后重建屏幕；凡由尾缓冲重建出的屏幕状态必须强制打 **`inexact: true`** 标记并在 UI 显著提示，防止用户将残缺回放误判为“测试已通过”（对齐 R02/R15）。
2. **第 2 层 · `huizhand`（核心常驻后台，Rust + Tokio + SQLite WAL）**
   - 持有本机状态库、请求幂等账本、`CommandGate` 启动指令门、独立持久终态报告队列、账号核验、Git 工作区控制器、`StructuredSessionHost`、服务端 Headless VT 快照以及可选本机回环 Hook 接收器。
   - 默认仅暴露**本地 IPC**（Unix socket `0600` / Windows 当前用户 SID Named Pipe）与受限 SSH 子系统入口 `huizhan connect`；仅在用户显式开启「共享此电脑」且存在有效非回环授权设备时，才按网段策略开启 **WebSocket + `Noise_NK`** 服务（默认端口 `6768`）。三条入口最终进入**同一个 `RpcDispatcher`**。
3. **第 3 层 · 独立加密历史库（可选常在线服务，Axum + SQLite/PG）**
   - 与在线控制面彻底解耦。仅存放端侧 `XChaCha20-Poly1305` 加密的会话归档与签名清单，无 CLI 凭据、无命令执行权，确保机器 A 关机后机器 B 仍满足 R03 完整阅读。
4. **第 4 层 · 客户端壳（Tauri 2 + React/TS 桌面端 / P1 只读手机端）**
   - 纯视图与本地草稿层，不包含业务真相；通过 `ExecutionHostId` 将同一套 RPC 经本地 IPC、SSH stdio 桥或 Noise 加密 WebSocket 发往目标环境。

```mermaid
flowchart LR
  subgraph B["机器 B（控制端 · 回栈桌面）"]
    BUI["React UI · 总览 / 专注 / 交互终端"]
    BRoute["HostRouter + RouteResolver<br/>归属表 + 有序多路线 + 公钥指纹守卫"]
    BSSH["路线 1：OpenSSH 受限子系统<br/>ssh host huizhan connect (stdio 桥)"]
    BWS["路线 2：RemoteRuntimeClient<br/>WS + Noise_NK + 9B 通用分帧"]
  end

  subgraph A["机器 A（被控端 · 执行环境）"]
    AIn["统一入站层（默认不开端口）<br/>SSH stdio 桥 / 显式 WS(Host 校验)"]
    AGate["CommandGate 启动指令门<br/>恢复对账完成前排队"]
    ADisp["RpcDispatcher<br/>serde 校验 + Scope 鉴权 + 密钥黑名单"]
    ALedger[("SQLite WAL + 原子终态队列<br/>请求账本 / 子会话游标 / 租约")]
    AHook["Loopback Hook Server<br/>6s 心跳门禁 + applied.json"]
    AStruct["StructuredSessionHost<br/>唯一 turn.submit 与审批通道"]
    APty["huizhan-pty-host<br/>独立收发线程 + 1MiB 尾缓冲(inexact)"]
    ACLI["官方 claude / codex 进程"]
  end

  subgraph ARCH["独立加密历史库（仅密文存储）"]
    AV["Archive API"]
  end

  BUI --> BRoute
  BRoute -- "路线 1（零开放端口）" --> BSSH
  BRoute -- "路线 2（显式共享直连）" --> BWS
  BSSH == "SSH 加密 + 9B 通用分帧" ==> AIn
  BWS == "Noise_NK 密文 + 9B 通用分帧" ==> AIn
  AIn --> AGate --> ADisp
  ADisp <--> ALedger
  ADisp -- "结构化通道: turn.submit / approval" --> AStruct <--> ACLI
  ADisp -- "纯交互 PTY: 人手输入与输出流" --> APty <--> ACLI
  ACLI -. "原生记录 & 可选 hook" .-> AHook --> ADisp
  ADisp -. "XChaCha20 加密异步归档" .-> AV
  BUI -. "机器 A 关机时只读历史" .-> AV
```

### 2.2 执行主机标识、多路线聚合与公钥变更防护（Host Identity and Multi-Route Aggregation）

客户端统一使用 `ExecutionHostId` 寻址，同一台远程主机允许挂载多条有序路线（T3 Code 实证），避免把 `direct-ws` 与 `ssh` 建成互斥联合体：

```ts
export type ExecutionHostId =
  | 'local'                     // 本机当前操作系统后台（走本地 IPC）
  | `wsl:${string}`             // 本机指定 WSL 发行版（走受限 wsl.exe stdio 桥）
  | `runtime:${string}`         // 已配对的远程回栈主机（按 environmentId 唯一标识）

export type RuntimeRoute =
  | { id: string; kind: 'lan-ws'; endpoint: string; priority: number }
  | { id: string; kind: 'tailscale-ws'; endpoint: string; priority: number }
  | { id: string; kind: 'custom-ws'; endpoint: string; priority: number }
  | { id: string; kind: 'ssh-stdio'; sshTargetId: string; subsystemCmd: string; priority: number }
  | { id: string; kind: 'ssh-forward-ws'; sshTargetId: string; remoteLoopbackPort: number; priority: number }

export interface PairedRuntimeRecord {
  environmentId: string
  runtimeId: string
  pinnedHostStaticPubKeyB64: string   // 钉定的机器 A X25519 静态公钥
  pairedDeviceId: string
  routes: RuntimeRoute[]              // 同一台机器的有优先级路线列表（如 LAN → Tailscale → SSH）
  lastVerifiedRouteId?: string
}
```

- **同一主机多路线无缝切换**：例如办公室 PC 同时配置了 `lan-ws`（优先级 1）、`tailscale-ws`（优先级 2）和 `ssh-stdio`（优先级 3）。在公司走局域网、回家自动切 Tailscale、网络受限时兜底 SSH，**始终聚合为同一个 `runtime:<environmentId>` 与单行主机视图**，不产生重复条目。
- **物理机与运行环境分离**：同一台 Windows PC 的原生环境与 WSL Ubuntu 拥有不同的 `runtimeId`、`bootId` 和主机静态公钥，绝不混用会话与账号身份（对齐 R09）。
- **接入身份与协议版本强校验（T3 Code 实证）**：任一路线接通后必须核验对端声明的 `runtimeId` 与协议版本范围；若协议主版本不兼容，服务端直接返回 `426 Upgrade Required`（或在分帧握手层返回 `PROTOCOL_INCOMPATIBLE`）拒绝进入常规 RPC，**仅保留极窄的 `runtime.prepareForUpdate` 通道**用于版本诊断与升级引导。
- **主机公钥变更强告警（Paseo 实证）**：当已保存主机返回了与 `pinnedHostStaticPubKeyB64` 不一致的公钥时，客户端必须立即中止握手，弹窗**并列展示新旧公钥短指纹**要求用户人工核对；**在用户明确确认前绝不发送任何已保存的设备签名或凭据**；用户确认更换后，彻底清除该主机的旧连接与旧凭据，按新主机重新配对。

---

## 三、主机共享与配对接入机制（Host Sharing and Pairing）

### 3.1 机器 A 开启「共享此电脑」的内部机制

默认安装并启动后，机器 A 的 `huizhand` **仅监听本地 IPC**，不开放任何网络端口（状态显示为 `未共享 / Not shared`）。当用户在设置页点击「共享此电脑」并创建配对链接时：

1. **主机长期密钥与启动代际初始化（首次）**
   - 在机器 A 系统密钥库（macOS Keychain / Windows Credential Manager / Linux Secret Service）保护下生成 **1 对长期静态 X25519 密钥对**（`hostStaticPubKey` / `hostStaticPrivKey`），同时承担 `Noise_NK` 协议中的主机身份认证与密钥协商（不再维护双套自研主机密钥）。
   - 每次进程启动生成新的随机 `bootId`（UUIDv7），重启即自动作废所有旧控制会话与短期目标绑定。

2. **三种共享地址模式与服务端安全红线**

| UI 模式 | 典型场景 | `huizhand` 绑定地址 | 来源 IP 策略 | 写入链接的 `endpoint` |
| --- | --- | --- | --- | --- |
| **其他设备** | 局域网 / Tailscale 互联 | 监听选定网卡或 `0.0.0.0:6768`（仅在存在有效非回环设备时开启） | 仅放行回环 + RFC1918 私网 + Tailscale（`100.64.0.0/10`、`fd7a:115c:a1e0::/48`） | `ws://<选定 LAN 或 Tailscale IP>:6768` |
| **此电脑** | 本机多客户端 / 本机 SSH 端口转发目标 | 仅绑定 `127.0.0.1:6768` | 仅放行 `127.0.0.1` / `::1` | `ws://127.0.0.1:6768` |
| **自定义地址** | 自建 SSH 隧道、Nginx / Caddy / Cloudflare Tunnel 反代 | 默认绑定 `127.0.0.1:6768`（反代在本机）或按需绑内网 | 按本机或显式配置的信任代理规则校验 | 用户输入的 `wss://host/path` 或 `ws://host:port` |

   只要开启了任何 WebSocket 监听（含回环），服务端必须强制执行以下两条安全红线（Paseo 实证）：
   - **DNS Rebinding 防护**：每个 HTTP/WS Upgrade 请求必须严格校验 `Host` 请求头白名单——仅允许 `localhost`、字面 IP（与当前监听地址匹配）或用户在「自定义地址」中显式登记的域名，其余一律返回 **`403 Forbidden`**，阻断恶意网页通过 DNS 重绑定攻击本机或局域网端口。
   - **数据目录密钥文件 API 硬黑名单**：所有文件读取、浏览、Diff 预览与搜索 API 在完成路径规范化（解析 `..`、符号链接 `symlink` 与 Windows `junction`）后，必须硬性拒绝访问回栈数据目录内的密钥、配对表、凭据缓存与恢复材料路径——**即使调用方持有最高 `owner / desktop-control` 权限也不放行**。

3. **签发一次性短时配对链接（URL Fragment，禁止长期 Token 进 URL）**
   点击「创建链接」时，机器 A 绝不生成可无限复用的长期 `deviceToken` 放进 URL query，而是签发**短时一次性配对邀约**：
   - 生成 32 字节随机一次性 `pairingSecret` 与 `offerId`，写入本机 `pending_pairing_offers` 表（仅存 **`SHA-256(pairingSecret)`**、权限作用域 `scope`、可选 `allowedRootIds`、创建时间、过期时间 **`expiresAt = now + 10 min`** 与剩余尝试次数 **`remainingAttempts = 16`**）。
   - 将邀约 JSON 做 base64url 编码，放入 **URL fragment** 拼成 **`huizhan://pair#offer=<base64url>`**（置于 `#` 之后，避免被反代访问日志、浏览器历史或 Referer 记录；若在受限环境粘贴纯文本也仅在本地解析，不经过 HTTP query string）。

```ts
export interface PairingOfferV1 {
  v: 1
  endpoint: string                  // 例如 ws://192.168.1.226:6768 或 wss://dev.example.com/huizhan
  offerId: string                   // 一次性邀约 ID
  pairingSecret: string             // 32B 随机一次性配对码（10 分钟过期、最多 16 次尝试、首次兑换即销毁）
  hostStaticPubKeyB64: string       // 钉定的机器 A 静态 X25519 公钥（Noise_NK 信任根）
  scope: 'desktop-control' | 'mobile-readonly'
  allowedRootIds?: string[]         // 可选：限制该设备只能访问指定项目根
  expiresAt: number                 // 必填：硬过期时间戳（默认 ≤ 10 分钟）
  hostDescriptor: {
    runtimeId: string
    displayName: string             // 例如 "MacBook Pro (4)"
    os: 'macos' | 'windows' | 'linux' | 'wsl'
    distroName?: string
  }
}
```

   - **首次兑换与凭证升级**：机器 B 在完成 `Noise_NK` 加密握手后，于密文通道内提交 `{ offerId, pairingSecret, clientDevicePub }`（`clientDevicePub` 为机器 B 本地生成并存于系统密钥库的 **Ed25519 设备公钥**）。机器 A 校验通过后：
     1. 原子删除该 `offerId`（**一次性配对码立即作废**，聊天记录里残留的旧链接再也无法接入）；
     2. 在 `paired_devices` 表持久化 `(pairedDeviceId, clientDevicePub, scope, allowedRootIds, createdAt)`，递增 `pairingRevision`；
     3. 后续所有重连一律由机器 B 用 Ed25519 私钥签名当前 Noise 握手的 `handshakeHash` 完成认证。

4. **撤销机制**
   在「已配对设备」列表点击撤销某台设备时，机器 A：
   - 从 `paired_devices` 删除对应 `pairedDeviceId` 及其 `clientDevicePub`，递增 `pairingRevision`；
   - 立即关闭该设备当前所有活跃 WebSocket 与 SSH 控制通道；
   - 若已无任何非回环有效设备且无未过期非回环邀约，自动关闭对外网络端口监听，恢复默认零端口状态。

### 3.2 机器 B 的两条一等接入路线与统一收口

#### 路线 1：SSH 受限子系统 stdio 桥（默认推荐，零开放端口）
1. 机器 B 优先调用**系统 OpenSSH**（复用 `~/.ssh/config`、`ProxyJump`、`ProxyCommand`、FIDO2 硬件密钥），强制启用**固定主机密钥校验（`StrictHostKeyChecking=yes`）**与按路由哈希隔离的 `ControlMaster`。
2. 直接执行受限子系统命令 `ssh -T <target> huizhan connect --client-device-pub <b64>`：
   - `huizhan connect` 在机器 A 本地连接本机 `huizhand` IPC，把 stdin/stdout 直接桥接为 **9 字节通用分帧流**（`SshStdioBridge`，借鉴 Herdr `hc connect`），**无需机器 A 监听任何 TCP/WebSocket 端口**。
   - 若机器 A 的 `authorized_keys` 仅配置了端口转发受限模式而未开放子系统，可按显式策略退回 `-L 127.0.0.1:<localPort>:127.0.0.1:6768` 回环转发 + 回环 `Noise_NK` 握手。
3. 接入后将此路线写入目标 `runtime:<environmentId>` 的 `routes` 列表，并与同机已有路线合并。
4. **明确降级态**：若机器 A 无法运行 `huizhand`（如受限跳板机），机器 B 不伪造远程管理能力，仅提供显式标注的「纯 SSH 临时终端」（本机 PTY 直接运行 `ssh`，明确提示“断线即断、不归档、不支持远程审批”）。

#### 路线 2：粘贴访问链接（LAN / Tailscale / 自定义反代直连）
1. 机器 B 解析 `huizhan://pair#offer=<...>`，**严格校验 scheme 精确等于 `huizhan`、host 精确等于 `pair`、且仅从 fragment 提取 `offer`**（拒绝伪造前缀或 query 携带）。
2. 弹窗向用户展示对端主机指纹（`SHA-256(hostStaticPubKey)` 前 8 组短码）、显示名、OS、连接地址、权限级别（控制 / 只读）与剩余有效期；若该 `runtimeId` 已存在且公钥一致，提示“为已有主机追加直连路线”；若公钥不一致，触发 §2.2 公钥变更强告警。
3. 用户确认后，机器 B 在本机系统密钥库准备 Ed25519 设备密钥对，发起 `Noise_NK` 握手并兑换一次性 `pairingSecret`，登记成功后即落入 `runtime:<environmentId>`。

---

## 四、标准 Noise 加密传输与通用 9 字节分帧复用（Noise E2EE and Universal Framing）

由于局域网 IP 和 Tailscale 地址难以维护受信任的 HTTPS 证书，WebSocket 路线采用 **业界标准 `Noise_NK` 应用层端到端加密**（Paseo 实证），弃用自研握手协议；在其之上与 SSH stdio / 本地 IPC 统一承载 **9 字节通用分帧协议**（Herdr Core 实证）。

### 4.1 标准 `Noise_NK_25519_ChaChaPoly_SHA256` 握手与设备鉴权

Rust 侧直接使用成熟密码学库 **`snow`** 实现 `Noise_NK_25519_ChaChaPoly_SHA256`（其中 `N` 表示发起方无 Noise 静态密钥、`K` 表示响应方静态 X25519 公钥已由发起方在配对链接中预先钉定），**1-RTT** 完成加密通道建立，再在密文通道内绑定设备 Ed25519 认证：

```mermaid
sequenceDiagram
  autonumber
  participant B as 机器 B（客户端）
  participant A as 机器 A（huizhand :6768）

  Note over B: 已知钉定的机器 A 静态 X25519 公钥 (rs)<br/>本机密钥库持有客户端 Ed25519 设备私钥
  B->>A: HTTP/WS Upgrade（服务端强校验 Host 白名单防 DNS Rebinding + 来源网段）
  B->>A: Noise Msg 1 (-> e, es): clientEphPub + 加密载荷 { protocolRange, capabilities }
  A->>A: snow 完成 es 密钥协商，派生握手状态
  A-->>B: Noise Msg 2 (<- e, ee): serverEphPub + 加密载荷 { selectedProtocol, runtimeId, bootId, capabilities }

  Note over B,A: 1-RTT 完成：双方独立得出同一 handshakeHash 与双向 ChaCha20-Poly1305 密钥及 counter nonce
  B->>B: 核验 runtimeId 与版本兼容（不兼容则仅走 prepareForUpdate）
  B->>A: [Noise 密文] auth_req { 首次: (offerId, pairingSecret, clientDevicePub) | 重连: (pairedDeviceId, Ed25519_Sign(devicePriv, handshakeHash)) }
  A->>A: 校验一次性配对码（成功即销毁并入库）或用已登记 clientDevicePub 验签 handshakeHash
  A->>A: 校验设备未撤销、绑定会话 scope 与 allowedRootIds
  A-->>B: [Noise 密文] auth_ok { pairedDeviceId, scope, pairingRevision, serverTime }
```

**安全与性能属性**：
- **零自造密码学**：服务端认证、前向安全（`e, ee`）、防重放单调 counter nonce 与 transcript 绑定全部由标准 Noise 规范与 `snow` 保证；设备认证签名覆盖 `handshakeHash`，彻底防中继与跨会话重放。
- **防降级闩锁**：客户端持久化“已建立 Noise 加密通道”状态，永不接受降级为明文或旧版协议。
- **非回环条件压缩（Paseo 实证）**：仅在**非 loopback 链路**且单帧明文载荷 **≥ 1024 B** 时启用无状态单帧压缩（如 zstd），解压设置 **100 MiB 硬上限** 防压缩炸弹；回环链路（`127.0.0.1` / `::1`）直接禁用压缩以降低 CPU 延迟。
- **与历史归档加密的分层**：传输层使用标准 `Noise_NK`（`ChaCha20-Poly1305`），独立加密历史库仍沿用《技术选型与架构.md》的 `XChaCha20-Poly1305` + 设备签名，两层密钥与生命周期完全隔离。

### 4.2 9 字节通用分帧协议与流控背压（Universal 9B Framing and Flow Control）

无论是跑在 WebSocket（Noise 密文载荷内）、SSH stdio 桥（`huizhan connect`），还是本机 Unix socket / Named Pipe 上，全部统一使用 **9 字节通用帧头**（Herdr Core Rust 实证），不再依赖 WebSocket 自身的消息边界：

```text
+--------------------+------------+--------------------+-------------------------+
| channel (u32 LE)   | kind (u8)  | len (u32 LE)       | payload (len bytes)     |
+--------------------+------------+--------------------+-------------------------+
```

- **单帧硬上限**：`len <= 16 MiB`（`16 * 1024 * 1024`），超限立即断开连接防内存耗尽。
- **通道分配**：
  - **`channel = 0`（控制面 JSON/CBOR RPC）**：承载请求、响应、流式事件、审批与心跳，出站队列硬顶 **`64 MiB`**，任何数据面流绝不能拖死或阻塞 Channel 0。
  - **`channel >= 1`（二进制数据面）**：每个打开的交互 PTY 终端或大块 Diff/附件传输分配独立通道号。
- **核心帧类型 `kind` 与 Herdr 级流控**：

| `kind` | 名称 | 通道与流控语义 |
| --- | --- | --- |
| `1` | `RPC_DATA` | Channel 0 控制面 RPC 载荷 |
| `2` | `STREAM_DATA` | Channel ≥ 1 终端输出或二进制块；单流初始信用 **`256 KiB`**，发送方扣减信用，消费端回发 `CREDIT` 补充 |
| `3` | `CREDIT` | 携带增量字节信用，驱动背压 |
| `4` | `REPAINT` | 当慢查看端落后积压超过 **`4 MiB`** 时，服务端放弃旧增量积压，改发一次完整屏幕重绘（`REPAINT`）让慢端即时追齐 |
| `5` | `RESIZE` | 终端行列尺寸变更，**仅允许当前交互 `leader` 发送**，只读 `observer` 发送一律忽略 |
| `6` | `AUTOMATIC_INPUT` | 终端仿真器自动产生的查询应答（如 DA / OSC 颜色回报），与人工键盘输入隔离，**不触发焦点抢占、不重置人工空闲计时** |
| `7` | `SIZE_CONTROL` | 显式协商或交接某 PTY 的唯一尺寸控制权 `leader`（手机只读端与副屏观察者恒为 `observer`） |
| `8` | `CLOSE` | 优雅关闭指定通道（携带关闭原因） |
| `9` | `HEARTBEAT` | 应用层加密 ping/pong，用于半开断线检测 |

### 4.3 协议演进、启动指令门与断线收敛参数

- **版本兼容与 `426` 隔离（T3 Code 实证）**：握手携带 `[minProtocol, maxProtocol]` 与细粒度 `capabilities` 位图（如 `structured.codex.v1`、`pty.vtSnapshot.v1`、`approval.native.v1`）。若主版本不兼容，返回 `426` 拒绝进入常规 RPC，仅留 `runtime.prepareForUpdate` 通道供用户查看版本差并安全退出旧连接。
- **启动指令门（`CommandGate`，T3 Code 实证）**：`huizhand` 启动后即使已开始接受 IPC / SSH / WS 连接，在完成本机 SQLite 账本恢复、存活 PTY Holder 接回与外部进程普查前，所有入站 RPC 请求在 `CommandGate` 中有序排队挂起；恢复就绪后调用 `signalCommandReady` 统一放行；若启动恢复失败则调用 `failCommandReady` 向所有等待者广播同一启动错误，彻底消除半初始化竞态。
- **半开连接探测与退避参数**：
  - 客户端每 **10 秒**发送加密 `HEARTBEAT` ping，**25 秒**内无任何入站帧即判连接死亡并进入重连；
  - 监听 OS 休眠唤醒（`NSWorkspaceDidWakeNotification` / Windows 电源广播）与网络接口变化事件，唤醒瞬间立即探测所有活跃远端连接；
  - SSH 路线重连退避表：`[1s, 2s, 5s, 5s, 10s, 10s, 10s, 30s, 30s]`，握手超时 30s，连接稳定超过 **60 秒**后重置退避计数，且仅握手失败计入放弃次数。

---

## 五、透明 RPC 路由与权限安全模型（Transparent RPC Routing and Security）

### 5.1 统一 RPC 信封

所有方法在 Rust 侧使用统一宏声明（方法名、所需权限 `scope`、强类型入参/出参结构体、是否幂等变更），本地 IPC、SSH stdio 桥与 Noise WebSocket 共享同一 `RpcDispatcher`：

```ts
type RpcRequest = {
  id: string                     // 单次调用唯一 ID
  method: string                 // 例如 "turn.submit" / "workspace.plan"
  params: unknown
  requestId?: string             // 变更类方法必填：跨重连幂等键（UUIDv7）
  expectedPairingRevision?: number
}

type RpcResponse =
  | { id: string; ok: true; result: unknown; streaming?: true; _meta: RpcMeta }
  | { id: string; ok: false; error: { code: string; message: string; details?: unknown }; _meta: RpcMeta }

type RpcMeta = {
  runtimeId: string
  bootId: string                 // 机器 A 重启即变化，客户端立即可察觉
  pairingRevision: number
  observedAt: number
}
```

### 5.2 操作归属表（Namespace Ownership）

客户端 `HostRouter` 按命名空间做强制路由裁决，**未在表内登记的方法一律 fail-closed 拒绝调用**，并在调用前后通过 `pairingRevision` 栅栏核验目标归属未漂移：

| 归属类别 | 路由去向 | 涵盖方法族 | 说明 |
| --- | --- | --- | --- |
| `host` | 目标 `ExecutionHostId`（机器 A 或本机） | `dashboard.*`、`workspace.*`、`session.*`、`turn.*`、`approval.*`、`pty.*`、`changes.*`、`profile.*`、`quota.*`、`service.*` | 所有代码、Git、CLI、账号核验与进程控制均在执行机就地完成 |
| `client` | 仅限当前本机（永不发往远端） | `ui.openExternal`、`ui.revealInFinder`、`draft.saveLocal`、`clipboard.*`、`layout.*` | 界面副作用与未确认草稿绝不越界 |
| `archive` | 独立加密历史库（若已启用） | `archive.read`、`archive.commit` | 关机读历史走独立服务，不经过在线控制通道 |
| `stream` | 订阅资源所在的 `ExecutionHostId` | `*.watch`、`*.subscribe`、`runtime.observe` | 断线后按游标自动重订 |

### 5.3 原机强制权限矩阵（对齐 R08 / R09）

权限绝不依赖前端隐藏按钮，而是在机器 A 的 `RpcDispatcher` 入站层强制裁决；同时所有文件类方法均受 §3.1 的**数据目录密钥文件硬黑名单**约束：

| 调用方身份 | 只读查询与订阅 | 草稿同步（仅元数据） | 新建/恢复/发送指令/审批/停止 | 修改本机账号/共享配置/撤销设备 |
| --- | :---: | :---: | :---: | :---: |
| **本机 IPC（桌面壳）** | 允许 | 允许 | 允许 | 允许 |
| **远端 `desktop-control`** | 允许（受 `allowedRootIds` 约束） | 允许 | 允许（受 `allowedRootIds` 与 R04/R05 门禁约束） | **拒绝**（管理操作仅限机器 A 本机） |
| **远端 `mobile-readonly`** | 允许（受 `allowedRootIds` 约束） | **拒绝** | **一律拒绝（返回 `READONLY_SCOPE`）** | **拒绝** |

---

## 六、远端 Agent 指令发送与状态回传全链路（Remote Agent Dispatch and Observation）

这是两台电脑协同最容易出事故的环节（错发到别的分支、切号扣错订阅、断网重发执行两次、多端抢批、向终端误注入）。回栈的远端指令发送严格拆分为 **“先核验绑定 → 再落账本占坑 → 再走严格隔离通道 → 最后多源回传对账”** 四个阶段。

### 6.1 阶段 A：发送前硬核验与目标绑定（`session.prepare`）

在机器 B 点击发送前（以及打开旧会话恢复时），先向机器 A 发起 `session.prepare` / `session.attach` / `session.resume`。为避免同一分支上正常 `git commit` 造成误阻断，将目标绑定拆分为**硬身份哈希 `bindingHash`** 与 **轮次基线参考值 `baselineRef`**：

```ts
// 1. 硬身份哈希：任一项变化即视为目标/环境/账号漂移，机器 A 立即阻断投递
bindingHash = SHA256(
  runtimeId + bootId + copyId + realRoot + branch
  + cliKind + nativeSessionId + profileId + profileRevision + observedPrincipal
)

// 2. 轮次基线参考值：不纳入强阻断键；同一分支提交前进时仅在 UI 提示并刷新本轮 Diff 起点
baselineRef = {
  headOid: string      // 当前分支 HEAD 提交哈希
  beforeRef: string    // 本轮前工作树快照锚点
}
```

- **阻断条件**：目标目录移动/软链换向、分支切换、存在未受管外部写者（如外部终端或 `herdr` 正占用同一会话）、账号发生登录漂移或硬额度窗口已耗尽（如 5h 有余但周额度归零）时，直接返回具体阻断码（`PATH_CHANGED` / `BRANCH_CHANGED` / `EXTERNAL_WRITER_ACTIVE` / `IDENTITY_DRIFT` / `QUOTA_EXHAUSTED`），保持只读，绝不自动新建、自动 fork 或静默切号。
- **恢复与发送分离**：`session.resume` 只负责恢复并核对原生会话编号，**绝不顺带发送新提示**；核对通过后再由用户显式触发 `turn.submit`。

### 6.2 阶段 B：幂等请求账本、严格状态机与终态补交（`turn.submit`）

用户确认草稿发送时，机器 B 生成全局唯一 `requestId`（UUIDv7），携带 `{ requestId, bindingHash, expectedTurn, payloadHash, promptPayload }` 调用机器 A 的 `turn.submit`：

1. **原机单写临界区**：机器 A 在该会话的本地互斥锁内再次校验 `leaseEpoch`、`bindingHash` 与 `expectedTurn`。
2. **先落盘占坑**：在 SQLite `turn_requests` 表插入 `(requestId, sessionKey, bindingHash, payloadHash, expectedTurn, state='accepted')` 并原子占用该轮次槽位。
   - 若同一 `requestId` + 相同 `payloadHash` 重试到达：**直接返回已记录的状态，绝不二次写入 CLI**。
   - 若同一 `requestId` + 不同 `payloadHash`：返回 `REQUEST_ID_CONFLICT` 拒绝。
   - 若当前轮已被其他请求占用或 `expectedTurn` 已过期：返回 `TURN_STALE` 要求人工重审。
3. **单次物理投递与 `unknown` 冻结语义**：
   ```text
   prepared → accepted → dispatching → delivered → running ⇄ waiting_approval / waiting_answer
                             ↓                         ↓
                          unknown              completed / failed / interrupted
                             ↓
                 机器 B 调 turn.reconcile(heldRequestIds) 核对原机账本、终态队列与原生事件
   ```
   - 写入结构化通道成功仅代表进入 `dispatching`；只有观察到官方通道可关联的轮次/事件确认后才推进到 `delivered`。
   - 若在 `dispatching` 期间断网或机器 A 崩溃，状态进入 `unknown` 并**冻结本会话新投递**，机器 B 只能调用只读 `turn.status` / `turn.reconcile` 核对原机状态，**绝不自动重发**。
4. **进程恢复与终态补交分离（Multica 实证）**：
   - 机器 A 严格区分“仍在运行的进程恢复”与“已结束但未送达对端/归档的终态报告补交”。
   - 任一轮次到达终态（`completed / failed / interrupted`）时，除了更新 SQLite，还将不可变终态报告写入独立的**持久终态报告队列**，采用严格原子写序列：**`temp file → fsync → rename → dir fsync`**；仅在确认被归档与客户端对账后清理。
   - 机器 B 重连并存在 `unknown` 或响应丢失的未决请求时，发送只读 `turn.reconcile({ heldRequestIds })`，机器 A 合并检索 `turn_requests`、存活进程表与持久终态报告队列，即时收敛“已提交/已结束但回执丢失”的请求，避免死等超时或误重发。

### 6.3 阶段 C：严格分离的两条物理通道

落账本后，机器 A 严格区分 **程序化结构化通道** 与 **纯人机交互 PTY 通道**，绝不混用：

#### 通道 1：结构化会话通道（唯一允许程序化 `turn.submit` 与远程审批的通道）
适用于已通过版本验收的结构化协议入口（如 Codex `app-server` JSON-RPC、验证行为等价的 Claude Agent SDK / `stream-json`，后续按能力表扩展 ACP）：
- **驱动、独占租约与就绪谓词**：`StructuredSessionHost` 持有 `leaseEpoch` 租约下发轮次。若适配器支持执行中追加指令（如 Codex `turn/steer`），必须先通过适配器显式实现的 **`supplementReady()` 就绪谓词**检查（Multica 实证），启动空档或未就绪态一律拒绝写入。
- **子会话独立游标、安全分块与字节预算降级（Paseo + T3 Code 实证）**：
  - SQLite `journal_events` 按 **`(sessionKey, subagentId)`** 维护独立的 `(epoch, next_seq)` 游标（主会话与子 Agent 互不干扰），保留最近 4096 序号，按 **60 ms 窗口合并**成幂等批次经 Channel 0 推送。
  - 流式文本分块传输时强制处理/剥离 NUL 字节，且切分边界严格对齐 Unicode 标量值，避免在 UTF-16 代理对中间切断导致乱码。
  - 机器 B 断线重连携带游标调用 `runtime.observe` 时：即使 `afterSeq` 仍在 4096 保留窗内，只要待补发事件的**条数（默认上限 500 条）或编码字节数（默认上限 2 MiB）超过预算**，也自动降级为**有界快照 + 向前翻页游标（`prevCursor`）**，防止重连风暴拖垮界面。
- **一次性原生审批（R06）**：
  - 当官方结构化协议发出真实的权限请求（工具名、命令/路径范围、`nativeRequestRef`），机器 A 登记 `{ approvalId, instanceId, leaseEpoch, turnId, scopeDigest, expiresAt, state='pending' }` 并广播。
  - 机器 B 提交 `approval.decide({ approvalId, decisionId, allowOnce })` 时，机器 A 做 SQLite 条件更新（`WHERE state='pending'` → `deciding`）：**只有首位答复者能提交给官方 CLI**，其他端或迟到请求收到 `ALREADY_DECIDED` / `EXPIRED`。手机端写请求在入站层直接 `READONLY_SCOPE` 拒绝。

#### 通道 2：受管终端 PTY 通道（纯粹人机交互 PTY，禁止自动 Prompt 注入与读屏猜审批）
适用于用户偏好官方原版 TUI、或某 CLI 版本尚未通过结构化审批验收的场景：
- **严格安全边界（对齐《技术选型与架构.md》禁令）**：
  - **禁止向 PTY 模拟注入程序化 Prompt（不走 `turn.submit` 自动粘贴回车）**；
  - **禁止通过解析屏幕文本/正则来检测交互对话框、扣留回车或伪造远端“批准”按钮**；
  - 官方 TUI 的输入与原生审批必须由用户在交互式终端视图中亲自键入确认。
- **高可靠交互终端传输（Herdr Core 实证）**：
  - 机器 B 通过 9B 帧协议的二进制通道（`channel >= 1`）连接 `huizhan-pty-host`：初始信用 `256 KiB`，慢端落后超 `4 MiB` 切全量 `REPAINT`。
  - 通过 `SIZE_CONTROL` 保证同一 PTY 仅有一个交互 `leader` 控制行列尺寸，只读 `observer`（含手机端或副屏观察者）永不发送 `RESIZE`；终端自动查询应答走 `AUTOMATIC_INPUT` 隔离。
  - 若 `huizhand` 重启后经 `huizhan-pty-host` 的 1 MiB 尾缓冲重建屏幕，回放帧必须携带 **`inexact: true`**，前端以明确角标提示“尾缓冲重建视图，非完整执行证据”。

### 6.4 阶段 D：机器 A 状态采集、防卡死 Hook 与跨机额度锚定

1. **原生记录尾部监听（默认，按授权目录）**：持续解析授权目录下的原生会话文件，产出稳定的事件流、退出码、改动前/后 `git diff` 归因快照（`beforeRef` vs `afterRef`）以及用量明细。
2. **可选 Loopback Hook Server（显式开启，Pitwall + Magpie 实证）**：
   - **6 秒心跳防卡死门禁（Pitwall 实证）**：启用后，`huizhand` 每 2 秒刷新本机状态目录内的心跳文件时间戳；同步 hook 包装脚本第一条逻辑即检查心跳文件 **`mtime <= 6s`**——只要后台异常退出或停用，脚本毫秒级直接 `exit 0` 交回官方原生 CLI，**绝不卡死用户终端**。脚本全程使用绝对路径调用系统命令，并对 Codex 额外校验 `approvals_reviewer == user`。
   - **`applied.json` 逐字段归属与可逆管理（Magpie 实证）**：修改任何 CLI 配置文件前先备份无法解析的原文件；在回栈数据目录持久化 `applied.json`，逐字段记录写入键、值与归属，提供 **`Apply / Reapply / Keep / Disconnect`** 四种动作——若检测到用户外部手改了相关字段，允许选择 `Keep` 保留用户修改而不粗暴覆盖，卸载/停用时精确移除自有条目（对齐 R02/R08）。
3. **跨机额度合并与重置时刻锚定（T3 Code + Magpie 实证）**：
   - `quota.*` 跨机汇总严格以 **`driver + 归一化邮箱/已证实主体指纹 + workspace/org + 额度桶`** 为合并键，证据不足绝不合并。
   - 窗口过期或缺失新采样时一律返回 **`known: false`**，绝不填零或假定已恢复满额。
   - 厂商返回相对倒计时秒数时，原机必须在采样瞬间换算并持久化绝对重置时刻 **`resetsAt = sampledAt + seconds`**，消除跨机时钟差与缓存延迟导致的倒计时漂移。

### 6.5 端到端指令发送完整时序（结构化通道）

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户（机器 B）
  participant B as 机器 B 前端 + HostRouter
  participant TR as 加密分帧传输（SSH stdio / Noise WS）
  participant A as 机器 A huizhand (CommandGate)
  participant DB as 机器 A SQLite + 原子终态队列
  participant S as StructuredSessionHost + 官方 CLI

  U->>B: 选中机器 A 的工作区与结构化会话，点击发送
  B->>TR: session.prepare (带 pairingRevision 栅栏)
  TR->>A: 经 CommandGate 放行 + 校验 desktop-control 权限
  A->>A: 核验目录/分支/无外部写者/账号与额度有效
  A-->>TR: 返回硬 bindingHash + baselineRef(headOid) + expectedTurn
  TR-->>B: 校验 pairingRevision 与 bootId 未变化（HEAD 前进仅提示并刷新基线）

  B->>TR: turn.submit { requestId, bindingHash, expectedTurn, payloadHash, prompt }
  TR->>A: 路由至 RpcDispatcher
  A->>DB: 加会话单写锁 → 复验硬 bindingHash → 写账本 state=accepted 并占坑
  A-->>TR: 回执 { state: "accepted", requestId }

  A->>DB: 更新 state=dispatching
  A->>S: 检查就绪谓词后下发结构化 turn/start（绝不注入 PTY）
  S-->>A: 官方通道确认轮次启动（nativeTurnId）
  A->>DB: 更新 state=delivered → running，记 beforeRef

  loop 实时流式推送（按 sessionKey + subagentId 独立游标）
    S-->>A: 增量输出 / 工具调用 / 原生审批请求
    A->>DB: 写入 journal_items + journal_events（规范化 NUL/UTF-16）
    A-->>TR: 60ms 合并推送（超条数/字节预算自动降级为有界快照）
    TR-->>B: 渲染更新 & 弹出原生待审批提示
  end

  opt 收到原生结构化审批请求
    U->>B: 点击「批准本次」
    B->>TR: approval.decide { approvalId, decisionId, allowOnce: true }
    TR->>A: 原机 SQLite CAS（pending → deciding）
    A->>S: 下发一次性允许
    S-->>A: 继续执行直至终态
  end

  S-->>A: 轮次结束（completed / failed）
  A->>A: 采集 afterRef、本轮 Diff 归因、测试退出码、用量与锚定重置时刻
  A->>DB: 更新账本 + 原子写持久终态队列（temp→fsync→rename→dir fsync）+ 异步归档
  A-->>TR: 推送终态与验收证据
  TR-->>B: 刷新任务状态，可随时离线从历史库复查
```

---

## 七、故障矩阵与分阶段落地计划（Failure Matrix and Implementation Roadmap）

### 7.1 典型故障与确定性处置

| 故障场景 | 系统可观测证据 | 确定性行为（严禁违背） |
| --- | --- | --- |
| **发送后断网 / 回执丢失** | `turn.submit` 超时，未收到 `accepted` 或卡在 `dispatching` | 机器 B 标记「回执待核」并冻结本会话发送；重连后先调只读 `turn.reconcile(heldRequestIds)` 核对原机账本、原子终态队列与原生事件，**永不自动重发** |
| **机器 A 意外重启** | 握手返回新的 `bootId`，`CommandGate` 启动对账中 | 旧 `bindingHash` 全部失效；重启恢复未完成前入站 RPC 在 `CommandGate` 排队；PTY 尾缓冲重建画面强制标 `inexact: true`，未证实任务标「待核」 |
| **机器 A 关机 / 完全离线** | `HEARTBEAT` 25s 无入站判死 + 多路线均不可达 | 机器 B 横幅显示「原机已离线」；**自动无缝切到独立加密历史库**继续阅读已归档历史与附件，控制按钮禁用 |
| **主机公钥发生变更** | 握手前/中检测到静态 X25519 公钥与已钉定值不符 | 立即中止连接并弹窗**并列展示新旧指纹**；用户确认前**绝不发送任何已保存凭据**；确认更换后彻底清除旧连接与旧凭据 |
| **协议版本不兼容** | 握手返回 `426` / `PROTOCOL_INCOMPATIBLE` | 拒绝进入常规 RPC，仅开放极窄的 `runtime.prepareForUpdate` 诊断通道并引导升级 |
| **双端同时点审批（竞争）** | 两个 `approval.decide` 到达机器 A | SQLite 原子 CAS 只放行首位，后者返回 `ALREADY_DECIDED` 并同步最终裁决结果 |
| **同一分支有新提交（HEAD 前进）** | `headOid` 变化但 `branch` 与硬 `bindingHash` 一致 | 不误阻断续聊；UI 提示「分支 HEAD 已前进」并自动刷新本轮 Diff 归因基线 |
| **慢连接遭遇终端日志风暴** | 单流消耗完 `256 KiB` 信用且落后积压超 `4 MiB` | Channel 0（硬顶 `64 MiB`）保持畅通；服务端丢弃该 PTY 积压增量，改发一次全量 `REPAINT` 追齐 |
| **后台崩溃时触发同步 Hook** | 心跳文件 `mtime > 6s` | Hook 脚本毫秒级 `exit 0` 退让交回官方原生 CLI，绝不卡死用户终端 |
| **一次性配对链接泄露或重放** | 超过 10 分钟、失败满 16 次或已被首次兑换 | `pending_pairing_offers` 记录已销毁，二次兑换直接拒绝；已配对设备可在列表一键撤销并踢断连接 |

### 7.2 分阶段实施与验证路线

建议拆成 3 个增量里程碑，直接对齐 [开发与验证计划](开发与验证计划.md) 中的 `V01–V20`：

1. **Phase 1：同构后台 + 双一等传输与标准加密（2–3 周）**
   - 落地 `huizhand` 统一 `RpcDispatcher`、`CommandGate` 启动指令门与 **9 字节通用分帧协议**（`16 MiB` 单帧上限）。
   - 落地路线 1 **SSH 受限子系统 stdio 桥**（`huizhan connect`，固定主机密钥）与路线 2 **显式 WS 共享**（「其他设备 / 此电脑 / 自定义地址」、`DNS Rebinding Host` 白名单、数据目录密钥文件硬黑名单）。
   - 落地 **`huizhan://pair#offer=...` 短时一次性配对码（10 分钟 / 16 次 / 首次即毁）**、`Noise_NK_25519_ChaChaPoly_SHA256`（`snow`）1-RTT 握手 + 客户端 Ed25519 设备认证 + 非回环 ≥1024B 条件压缩。
   - **验收**：抓包确认 WS 无明文；篡改 `Host` 头返回 `403`；读数据目录密钥文件被硬拒；重复使用已兑换链接失败；撤销最后非回环设备 1 秒内踢断并关闭端口。

2. **Phase 2：结构化安全投递 + 纯交互 PTY Holder + 可逆观测（3–4 周）**
   - 落地 `huizhan-pty-host`（每 PTY 独立 input 线程、Core 独立 writer 线程、1 MiB 尾缓冲重建与 `inexact` 标记）及 `256 KiB / 4 MiB / 64 MiB` 流控、`SIZE_CONTROL`、`AUTOMATIC_INPUT`（**明确不包含 PTY 自动 Prompt 注入**）。
   - 落地硬 `bindingHash` + 基线 `baselineRef`、`turn_requests` 幂等账本、独立原子终态报告队列（`temp → fsync → rename → dir fsync`）与 `turn.reconcile(heldRequestIds)`。
   - 接入 Codex `app-server` 与验收通过的 Claude 结构化适配器（含 `supplementReady`、一次性原生审批 CAS、子会话独立游标与字节预算降级快照）；可选接入带 **6 秒心跳门禁**与 **`applied.json`** 归属记录的 Loopback Hook Server。
   - **验收**：注入“发送中拔网线”“机器 A 强杀重启”“日志风暴刷屏”“后台停机触发 Hook”“同一分支补提交续聊”“双端并发审批”六类故障，验证零重复执行、零卡死终端、零误阻断与零失真状态。

3. **Phase 3：多路线自动切换 + 公钥换钥防护 + 手机只读接入（2 周）**
   - 落地同一 `runtime:<environmentId>` 下的有序多路线表与 `RouteResolver`（LAN → Tailscale → SSH 自动收敛）、协议 `426` 隔离以及主机公钥变更并列指纹告警。
   - 补齐跨机额度按主体/组织合并与 `sampledAt + seconds` 重置时刻锚定。
   - 开放 `scope: 'mobile-readonly'` 配对链接（结合独立加密历史库与只读 `observer` PTY 镜像），在机器 A `RpcDispatcher` 层完成越权写操作渗透测试。
