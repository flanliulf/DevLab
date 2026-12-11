# 09 远程运行：SSH、orcad、Remote Orca Server 与移动端（Run Anywhere）

> 基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。链接均指向该 tag 的源码；行号为实际阅读到的行。

**结论先行（Key Takeaways）**

- **host 只有三种 kind**：`local` / `ssh:<targetId>` / `runtime:<environmentId>`。WSL 发行版、每 workspace 一台的云 VM、SSH 主机上被托管的 orcad，最终都落到 `runtime:` 这一种（一个“已配对的 Orca server”），差别只在“谁部署、经什么隧道到达”。见 [src/shared/execution-host/execution-host.ts:8-9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host.ts#L8-L9)。
- **SSH 模式不是“远程执行命令”，而是“把一个无头 Orca 服务端（orcad）装到远端，再把它当 Remote Orca Server 用”**。从 1.4.225 起所有 SSH 主机都跑在 orcad 上，旧的 `relay.js` 只剩兼容桥（[src/main/ssh/legacy-relay/README.md:5-8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/legacy-relay/README.md#L5-L8)）；部署不上 orcad 的“迁移受阻”主机只提供一个本机 PTY 里跑系统 `ssh` 的临时纯终端，不持久、不续命（见 2.8）。
- **orcad 模板不含 Node 运行时**：桌面包里的 `orcad-template` 是“公共 JS + 按目标平台拆分的原生件”，每个文件带 sha256；Node 是另一条按 sha256 内容寻址、跨版本共享的 `runtimes/node-<sha>` 通道，桌面下载后上传，失败则让远端主机自己下载（哈希仍然强制校验）。
- **统一协议是“WebSocket + 应用层 E2EE + 自定义 JSON RPC 信封”**：桌面↔server、手机↔桌面、CLI↔server 用同一套 `{id, method, params}` 信封与同一套配对 offer（`orca://pair?code=`），协议版本用“范围兼容”而非“版本相等”。
- **NAT 穿透分两类**：桌面↔server 只走直连（LAN / Tailscale / SSH 转发 / 反向代理），不支持云中继；手机↔桌面可选云中继（director + cell 拼接两条出站 WebSocket，内容端到端加密，中继只见密文），且需桌面登录 Orca 账号。
- **断线不丢会话靠四层解耦**：Rust `orca-terminal-host`（持有 PTY 句柄）← TS terminal daemon（VT 状态、快照）← runtime server（orcad / Electron main）← 客户端。任何上层重启或断线，下层都继续活着。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/shared/execution-host/` | host id 解析、host 注册表、SSH 与托管 server 的行合并、操作归属表 |
| `src/renderer/src/runtime/rpc/` | 渲染进程按 host 选择传输（本机 IPC 或远端 WebSocket）并发起 RPC |
| `src/main/ssh/` | SSH 连接（ssh2 与系统 ssh 双传输）、认证、ControlMaster、重连阶梯、legacy relay 兼容桥 |
| `src/main/managed-server/` | 托管 orcad 的安装、激活、隧道、唤醒、升级回滚、退役 |
| `src/main/orcad/` | orcad 进程本体：launcher 自校验、启动预检、模板物化 |
| `src/shared/remote-runtime/` | 远端运行时契约：配对、E2EE、控制连接、协议版本、环境存储、VM 配方、orcad 分发清单 |
| `src/shared/orcad-migration/` | 把旧 SSH relay 主机或本机 WSL 项目的状态迁入 orcad 的清单与割接日志 |
| `src/cli/specs/serve.ts`、`src/cli/server/` | `orca serve` / `orca pair` 命令面 |
| `src/main/runtime/rpc/` | RPC 服务端：Unix socket、WebSocket、relay 三种传输与手机方法白名单 |
| `src/main/runtime/mobile-cloud-relay/` | 桌面作为 host 接入云中继的客户端 |
| `src/main/runtime/mobile-desktop-relay/` | 桌面替手机转发到它已配对的其他 server |
| `cloud/apps/relay`、`cloud/packages/relay-contract` | 云中继服务端与线上契约 |
| `cloud/apps/push`、`src/main/runtime/push/` | 推送网关与桌面侧推送发送 |
| `mobile/` | Expo / React Native 伴侣应用，含原生壳与 web 页面两套形态 |
| `src/main/ephemeral-vm/`、`skill-guides/orca-per-workspace-env.md` | 每 workspace 环境的生命周期与配方约定 |
| `src/main/wsl/`、`src/wsl-guest/` | WSL 发行版作为 host，以及发行版内的钩子转发进程 |
| `src/main/daemon/`、`native/orca-terminal-host/` | 终端 daemon 与 Rust PTY 宿主（断线续命的根基） |

## 1. 执行主机抽象（Execution Host）

### 1.1 三种 kind 与一个“位置”补丁

```ts
// src/shared/execution-host/execution-host.ts
export type ExecutionHostKind = 'local' | 'ssh' | 'runtime'
export type ExecutionHostId = 'local' | `ssh:${string}` | `runtime:${string}`

export type ParsedExecutionHost =
  | { kind: 'local'; id: 'local' }
  | { kind: 'ssh'; id: `ssh:${string}`; targetId: string }
  | { kind: 'runtime'; id: `runtime:${string}`; environmentId: string }
```

来源：[execution-host.ts:5-24](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host.ts#L5-L24)。几个值得注意的细节：

- id 中的 target / environment 用 `encodeURIComponent` 编码，解析时拒绝未编码的 `|`，因为 worktree 的 host 身份串以 `|` 作分隔，漏进去会把别名绑到另一台主机（[execution-host.ts:108-111](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host.ts#L108-L111)）。
- “插件/配方拥有的 SSH target”用确定性前缀隐藏：`runtime-ssh-`（配方 VM，每次 provision 地址和文件系统都会换）与 `machine-`（持久机器），渲染进程拿不到 owner 字段，只能靠 id 前缀识别“这是管道，不该出现在可选运行目标里”（[execution-host.ts:76-93](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host.ts#L76-L93)）。
- 冲突时用哨兵 `runtime:unresolved-owner`：拼写成 runtime 以防被当作本机处理，但永不拨号（[execution-host.ts:187-200](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host.ts#L187-L200)）。

`ExecutionHostId` 表达不了“server E 背后的 SSH 主机 t”，因为 `ssh:t` 的语义是“本客户端可直接拨号”。于是另有 `HostAuthority = { endpoint, at }`：endpoint 是“谁在服务”（self 或某个 environment），at 是“相对它在哪执行”（它自己或它的某个 SSH target），嵌套情形序列化为 `nested:<env>/<target>`，且故意让它无法被解析成 `ExecutionHostId`，以免泄漏后被折叠成 `runtime:E`（[host-authority.ts:1-27](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-authority.ts#L1-L27)）。

### 1.2 host 注册表：把多个来源揉成“一台机器一行”

`buildExecutionHostRegistry` 的装配顺序（[execution-host-registry.ts:110-247](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L110-L247)）：

1. 固定放入 `local`（[L127-L134](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L127-L134)）。
2. 已配置的 runtime environment，以及只在状态表里出现的 environment（共享 agent 的宿主除外）（[L136-L161](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L136-L161)）。
3. repo 上记录的 host 引用与 SSH target 列表；被拥有的 SSH target 一律过滤掉（[L188-L199](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L188-L199)）。
4. 已配对机器自己的 WSL 主机（经对端转述）（[L222-L226](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L222-L226)）。
5. 三个后处理：SSH 行与其托管 server 行合并、VM 生命周期覆盖传输健康度、用户重命名覆盖（[L227-L246](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L227-L246)）。

合并规则是本页最有借鉴价值的一处：一台 SSH 主机在数据层有两个归属 id（`ssh:t` 与 `runtime:E`），选择器里只显示一行，另一行标 `mergedIntoHostId`，被显示的行带 `aliasHostIds`；用户的选择会被展开成两个 id，旧版本保存的单 id 选择也会被“加宽”（[managed-orcad-execution-host.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/managed-orcad-execution-host.ts#L1)、[L36-L70](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/managed-orcad-execution-host.ts#L36-L70)、[L115-L125](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/managed-orcad-execution-host.ts#L115-L125)）。标签沿用 SSH 行，因为“那是用户配置的身份”。

VM 主机的健康度有单独裁决：休眠中的 VM 其 server 必然不可达，传输层会报 disconnected 或 error，此时用 VM 记录的状态解释原因；但只要 server 还在应答（哪怕是拒绝），就以 server 为准，因为可能是用户在 Orca 之外把它唤醒了（[execution-host-vm-lifecycle.ts:12-37](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-vm-lifecycle.ts#L12-L37)）。

### 1.3 上层如何对 host 透明

透明性来自两张表加一个路由函数，而不是给每个子系统写三套实现。

**操作归属表**：按 RPC 命名空间声明“谁决定在哪跑”（[host-operation-ownership.ts:1-10](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-operation-ownership.ts#L1-L10)）。

| 归属 | 含义 | 例子 |
| --- | --- | --- |
| `host` | 拥有资源的 host 执行 | `terminal`、`git`、`files`、`worktree`、`agent`、`session` |
| `credential` | 走 forge 凭据所在处：runtime 仓库去它的 runtime，本机或 SSH 仓库用本桌面凭据 | `github`、`gitlab`、`hostedReview` |
| `client` | 只在本客户端生效，从不发往 host | `shell`（在访达中显示、用编辑器打开） |
| `stream` | 订阅活在被订阅资源所在的 host | 叶子方法名匹配 `subscribe` / `watch` 的自动归入 |
| `scope-picked` | 没有资源行可依附，由显式选择器决定 | `jira`、`linear`、`settings`、`usage` |

表项见 [host-operation-ownership.ts:13-86](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-operation-ownership.ts#L13-L86)；未分类的命名空间返回 null，调用方必须失败关闭（[L105-L115](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-operation-ownership.ts#L105-L115)）。

**传输目标**：整个系统只有两种传输目标，`{kind:'local'}`（本应用，含本机与直连 SSH）或 `{kind:'environment', environmentId}`（某个已配对 server）（[src/shared/remote-runtime/host-catalog/runtime-client-target.ts:1-2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-client-target.ts#L1-L2)）。host id 到传输目标的映射只有几行：`runtime:` 去 environment，其余去 local（[src/renderer/src/runtime/rpc/targets/runtime-client-target.ts:39-49](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/runtime/rpc/targets/runtime-client-target.ts#L39-L49)）。但 `ssh:` 落到 local 后，主进程并不在本地替它执行 host 归属的工作：git / 文件系统分派对 `ssh:` 与 `runtime:` 一律抛错，“`ssh:` 标识本进程无法服务的 target，托管 server 走 `runtime:`”（[src/main/providers/ssh-host-not-served-error.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/providers/ssh-host-not-served-error.ts#L1)、[execution-host-provider-dispatch.ts:76](https://github.com/stablyai/orca/blob/v1.4.301/src/main/providers/execution-host-provider-dispatch.ts#L76)、[runtime-git-command-target.ts:60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/integrations/git/runtime-git-command-target.ts#L60)）。也就是说 SSH 仓库的实际执行要靠 1.2 的合并规则落到 `runtime:E`。

**路由调用**：`callHostRoute(route, method, params)` 先查归属表，拒绝未分类（null）与 `client` 归属的方法，再抓取“host 身份栅栏”（配对修订号），调用返回后若栅栏已变，抛 `HostRouteUnverifiableError`，既不应用结果也不重试（[host-route-call.ts:28-47](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/runtime/rpc/calls/host-route-call.ts#L28-L47)）。

因果链因此很短：终端、git、文件、agent 启动都只是“同一个方法名发给不同传输目标”，远端 server 上跑的是与桌面主进程同一份 runtime 代码，所以方法语义天然一致。参数保持“相对端点”，由领域适配层从同一个资源引用同时推出参数与路由（[host-route-call.ts:23-27](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/runtime/rpc/calls/host-route-call.ts#L23-L27)）。

### 1.4 几种运行形态的拓扑

```mermaid
flowchart LR
  subgraph Client["客户端"]
    D["桌面 Electron"]
    P["手机 App"]
    C["orca CLI"]
  end
  subgraph Local["形态A 本机"]
    LRT["桌面内置 runtime"]
    LD["terminal daemon"]
  end
  subgraph SSH["形态B SSH 主机"]
    SO["托管 orcad 监听 127.0.0.1"]
    SD["terminal daemon"]
  end
  subgraph Srv["形态C Remote Orca Server"]
    RO["orca serve 监听 6768"]
    RD["terminal daemon"]
  end
  subgraph VM["形态D 每 workspace VM"]
    VO["orca serve 或仅 sshd"]
  end
  subgraph WSL["形态E WSL 发行版"]
    WO["托管 orcad"]
  end
  Cloud["云中继 director 与 cell"]
  D -- "IPC" --> LRT --> LD
  C -- "Unix socket" --> LRT
  D -- "SSH 本地转发或 stdio 桥 再跑 ws 加 E2EE" --> SO --> SD
  D -- "ws 加 E2EE 直连 LAN 或 Tailscale" --> RO --> RD
  D -- "配方脚本 create 后按配对码或 SSH 连入" --> VO
  D -- "wsl.exe stdio 桥" --> WO
  P -- "ws 加 E2EE 直连 LAN" --> LRT
  P -- "出站 wss" --> Cloud
  LRT -- "出站 wss" --> Cloud
  LRT -. 桌面替手机转发 .-> RO
  D -. 迁移受阻时 纯 ssh 终端 不经 orcad .-> SSH
```

## 2. SSH 模式

### 2.1 双传输：ssh2 为主，系统 ssh 兜特殊场景

依赖里同时有 `ssh2` 库（[package.json:258](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L258)）和对系统 OpenSSH 二进制的调用。选择逻辑在连接尝试里（[ssh-connection.ts:444-496](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L444-L496)）：

1. 先用 `ssh -G` 解析用户的 ssh config，得到最终生效的配置。
2. 命中下列任一条件走**系统 ssh**：目标或解析结果含 `ProxyCommand` / `ProxyJump` / `ProxyUseFdpass`，或环境变量强制（[ssh-transport-selection.ts:32-52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/system-transport/ssh-transport-selection.ts#L32-L52)）；身份文件是 FIDO2 安全密钥且本机有系统 ssh（[L54-L71](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/system-transport/ssh-transport-selection.ts#L54-L71)）。
3. 配置了 GSSAPI 的主机先用系统 ssh 试 Kerberos 单点登录，失败再回落，因为 ssh2 不支持 GSSAPI（[ssh-connection.ts:459](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L459)）。
4. 其余走 **ssh2**；若有代理命令，则把代理进程的流作为 `config.sock` 喂给 ssh2（[ssh-connection.ts:480-487](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L480-L487)）。

这样做的原因（推断）：ssh2 能在进程内拿到通道与主机密钥指纹，便于做交互式认证与提示；而 OpenSSH 的代理、硬件密钥、Kerberos 生态无法在库里重造，只能委托。

### 2.2 连接复用与认证

- **系统 ssh 路径**用 `ControlMaster=auto` + `ControlPath` + `ControlPersist=300`，配 `ServerAliveInterval=15` / `ServerAliveCountMax=3`（[system-ssh-args.ts:55-62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/system-transport/system-ssh-args.ts#L55-L62)）。控制套接字路径是 target 字段加解析后配置的 sha256 前 16 位，目的是“改了路由配置就不会复用到一个仍活着的旧 master”，Kerberos-only 也单独成键（[ssh-control-socket.ts:47-66](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/system-transport/ssh-control-socket.ts#L47-L66)）。master 卡死时会禁用复用重试一次（[ssh-connection.ts:623](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L623)）。
- **ssh2 路径**单连接多通道，`keepaliveInterval: 15_000`（[ssh-connect-config.ts:38-39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connect-config.ts#L38-L39)）。
- **认证顺序**：agent 优先，加密私钥延后到 agent 失败后的口令路径，因为 ssh2 会在 agent 认证之前解析 privateKey（[ssh-connect-config.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connect-config.ts#L26)）；支持 keyboard-interactive 含 MFA（[L40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connect-config.ts#L40)）；为避免触发 `MaxAuthTries`，只延后尝试一把可用的未加密密钥（[L67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connect-config.ts#L67)）。
- **凭据缓存只在内存**，且只有被主机接受过的才会交给替代连接；被拒的缓存密码下一轮必须重新问用户（[ssh-connection.ts:123-127](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L123-L127)）。
- **代际栅栏**：每次连接尝试有 generation，过期尝试的回调、提示、错误都不得影响当前尝试（[ssh-connection.ts:361-362](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L361-L362)）。

### 2.3 orcad 是什么、模板里有什么

orcad 是“无 Electron 的 Orca server”：一个 Node 进程加载与桌面主进程同源的 runtime 代码，入口 `orcad.js`（launcher）与 `orcad-server.js`（[orcad-artifacts.ts:116-118](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L116-L118)）。launcher 内嵌了构建期算好的 `ORCAD_SERVER_SHA256`，启动时重算 server 文件的 sha256，不一致直接以配置错误码退出（[launcher.ts:16-27](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/launcher.ts#L16-L27)）。

本机安装包里的 `Contents/Resources/orcad-template/` 实测结构（只读查看）：

| 项 | 实测 | 含义 |
| --- | --- | --- |
| `orcad-template.json` 的 `schemaVersion` | 5 | 清单格式版本；v5 引入 `packagedCommonPaths` |
| `commonSha256` | 305 项 | 所有目标共享的文件及其 sha256，如 `orcad.js`、`orcad-server.js`、`daemon-entry.js`、各 worker 入口 |
| `targets` | 9 个 | `darwin-arm64`、`darwin-x64`、`linux-{x64,arm64}-{glibc,musl}`、`linux-x64-glibc217`、`win32-{x64,arm64}` |
| `packagedCommonPaths` | 259 项 | 公共文件到 `Resources/` 下已有路径的映射，避免在包内重复存放 |
| 每个 target 目录 | 0.6 到 5.6 MB（整个模板约 59 MB） | 仅原生件与标记：node-pty（`pty.node`、`journal-file-lock`，darwin 另有 `spawn-helper`，Windows 为 conpty/winpty 一组）、`@parcel/watcher/watcher.node`、`bin/orca-provider-exec`（Windows 为 `bin/orca.exe`）、Windows 另有 `windows-process-tree.node` 与 `windows-security.node`，以及 `.server-target`、`.runtime-node`；**9 个目录均无 `node` / `node.exe`** |
| ripgrep | 清单内有、目录内无 | 清单的 target 文件表列出 `ripgrep/<os-arch>/rg` 及其 sha256，但该 target 标 `packagedRipgrep: true`，实物复用安装包内已有的 ripgrep，不在 `targets/` 下重复存放 |

对应代码：公共文件清单由 `ORCAD_ARTIFACTS` 去掉目标专属项得到，目标专属文件放 `targets/<target>/`（[orcad-artifacts.ts:375-392](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L375-L392)）；`packagedCommonPaths` 只允许落在三个前缀内并拒绝 `..`、反斜杠等（[L318-L348](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L318-L348)）。清单的文件顺序决定版本哈希，所以该文件被要求保持“可被 Node 类型剥离直接导入”的纯 TS（[L1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L1-L2)）。

**所以问题“是不是把一份 Node 运行时加 daemon 模板推到远端”的答案是：分两条通道推。**

- 模板 slot 不含 Node，只含一个 `.runtime-node` 标记文件，内容是所钉定的 Node 可执行文件的 sha256，该值进入版本哈希（[orcad-artifacts.ts:35-37](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L35-L37)）。实测 `targets/linux-x64-glibc/.runtime-node` 就是一串 64 位十六进制。
- Node 本体放在 slot 目录旁、跨 Orca 版本共享的 `runtimes/node-<sha256>/bin/node`（[L38-L41](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L38-L41)）。钉定版本为 24.22.3（[node-runtime-pin.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/node-runtime/node-runtime-pin.ts#L58)）。
- 获取顺序：桌面先取得并校验归档再上传；桌面取不到（代理拦截页也会表现为哈希失败）时，非 Windows 主机改为在远端自己下载，“主机可能有桌面没有的路由或代理，但归档与可执行文件哈希仍然强制钉定”（[remote-node-runtime-host-download.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-node-runtime-host-download.ts#L1)、[L215-L229](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-node-runtime-host-download.ts#L215-L229)）。
- 代码注释明确“orcad 从不依赖主机自带的运行时或主机安装的原生模块”（[orcad-artifacts.ts:300](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L300)）。
- 代码里还保留了“零 Node 的独立编译版 `orcad` 可执行文件”槽位形态（[orcad-standalone-executable.ts:1-3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-standalone-executable.ts#L1-L3)）：安装时若本地 slot 里存在该文件就改用 standalone 安装模型、跳过 Node 通道（[orcad-remote-install.ts:72-77](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L72-L77)、[L108-L112](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L108-L112)）。本机 v1.4.301 模板的 9 个 target 下都没有 `orcad` / `orcad.exe`，所以实际走的是 Node 槽位。

远端落盘位置在用户家目录的 `.orca-remote/`（[remote-install-root.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-install-root.ts#L1)），版本目录名为 `orcad-<fullVersion>`（[remote-install-model.ts:42-50](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-install-model.ts#L42-L50)、[L75-L78](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-install-model.ts#L75-L78)），多版本并存以支持回滚与 GC。

### 2.4 引导时序

```mermaid
sequenceDiagram
  participant U as 用户
  participant D as 桌面主进程
  participant S as 远端 sshd
  participant F as 远端文件系统 .orca-remote
  participant O as 远端 orcad
  U->>D: 连接 SSH 主机
  D->>S: ssh2 或系统 ssh 握手与认证
  D->>S: echo 探测并识别 OS 架构 libc
  D->>D: 物化模板 校验 sha256 得到本地 slot
  D->>F: 读激活记录与激活栅栏
  D->>F: 探测 runtimes 下钉定 Node 是否就绪
  alt Node 缺失
    D->>F: 上传归档 或让主机自行下载
    D->>F: 持 store 锁复查并原子提升
  end
  D->>F: 抢安装锁 写入 owner token 并复查是否已装完
  D->>F: SFTP 上传 slot 目录 chmod 可执行位
  D->>F: 写 .version 最后写 .install-complete
  D->>F: 持激活锁 写日志 复查存活终端 停旧版本
  D->>S: nohup 启动候选 orcad 绑定 127.0.0.1
  O-->>F: stdout 重定向为 readiness 文件 含配对 offer
  D->>F: 轮询 readiness 与 pid
  D->>F: 候选就绪后写激活记录 切换 active
  D->>S: 建本地端口转发 被拒则 stdio 桥
  D->>O: ws 握手 e2ee_hello ready auth
  O-->>D: e2ee_authenticated
  D->>D: 登记 runtime environment 并标记 orcadDeployment
```

各步对应的实现要点：

- **入口决策**：连接后由 `ssh-host-server-on-connect` 判断是“空主机部署 / 迁移旧状态 / 连接或升级已托管主机”，拒绝时发布明确的未服务原因，sshd 禁转发时改用 stdio（[ssh-host-server-on-connect.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/host-server/ssh-host-server-on-connect.ts#L1)、[L128-L189](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/host-server/ssh-host-server-on-connect.ts#L128-L189)）。
- **首次部署主流程**：连接、解析远端上下文、恢复被中断的激活、物化模板、收养已在运行的同版本、部署、读实际绑定端口、起隧道、登记 environment，失败时关隧道（[orcad-runtime-deployment.ts:100-170](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-runtime-deployment.ts#L100-L170)）。
- **安装**：`installOrcadBundle` 先确保 Node（SSH 路径下在抢安装锁之前，Node store 有自己的锁）、若远端已完整则直接 `reused`、否则抢锁后再查一遍（兄弟窗口可能已装完）、SFTP 上传、chmod、写 `.version`、`finalizeInstall`（[orcad-remote-install.ts:108-127](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L108-L127)、[L165](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L165)、[L191-L239](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L191-L239)）。`.install-complete` 最后写，缺失即判为撕裂安装（[orcad-artifacts.ts:350-351](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L350-L351)）。SFTP 子系统被拒（如群晖、chroot）时回落到 exec stdin 传输，但只在“明确拒绝”时回落（[remote-install-transfers.ts:75-92](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-install-transfers.ts#L75-L92)）。
- **激活**：`deployOrcad` 在上传前先读激活记录并检查栅栏，上传后在激活锁内调用 `activateInstalledOrcad`；“候选就绪后才在持久栅栏与日志保护下激活，只有 profile 状态安全时才恢复旧版本”（[orcad-remote-deploy.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-deploy.ts#L1)、[L135-L161](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-deploy.ts#L135-L161)）。激活事务内部的顺序是：先落日志再做任何变更（[orcad-installed-activation.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-installed-activation.ts#L1)），停旧版本前重新统计终端（[L166](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-installed-activation.ts#L166)），启动候选并判定就绪（[L237](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-installed-activation.ts#L237)），就绪后才写激活记录切换 active（[L267-L269](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/activation/orcad-installed-activation.ts#L267-L269)）。
- **启动命令**：一条 POSIX shell 命令完成记录启动机器身份、`umask 077`、清旧 pid、截断 readiness 文件并 chmod 600、`exec nohup "$orcad_runtime" ... --json --bind <ip> --port <n>`，stdout 重定向到 readiness 文件、stderr 追加到日志、stdin 接 `/dev/null`，最后原子写 pid（[orcad-remote-launch.ts:83-156](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L83-L156)）。把 stdout 落到版本目录是为了“就绪判断不必一直占着 SSH 会话”（[L1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L1)）。无 systemd 的 WSL 下 nohup 子进程会被杀，改用 `setsid`（[L74-L75](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L74-L75)）。
- **stdout 即就绪 API**：orcad 启动时把 stdout 保留给 readiness，杂项诊断全部走 stderr（[src/main/orcad/main.ts:139-140](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/main.ts#L139-L140)）。readiness 载荷含 `runtimeId`、绑定端点、对外通告端点、配对信息与健康信息（[src/main/server/serve-readiness.ts:25-33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/server/serve-readiness.ts#L25-L33)）。
- **只绑回环**：托管 orcad 绑定 `127.0.0.1`，“SSH 转发只需要回环，网络暴露必须是运维者的显式选择”（[orcad-bind-address.ts:1-4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-bind-address.ts#L1-L4)）；默认远端端口 6768（[orcad-managed-runtime.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-managed-runtime.ts#L9)）。
- **隧道与回落**：优先 SSH 本地端口转发；sshd 拒绝转发或独立转发登录失败时，回落到 exec stdio 桥（[orcad-managed-tunnel-transport.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-managed-tunnel-transport.ts#L1)）。桥优先用 bash 的 `/dev/tcp` 中继，约 5 MB RSS，对比 Node 桥约 50 MB，bash 太旧或不支持时才回落 Node（[orcad-stdio-bridge-script.ts:86-90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-stdio-bridge-script.ts#L86-L90)）。
- **隧道内配对**：从 readiness 取出 server 自己打印的配对 offer，校验其端点必须是回环，然后把主机名与端口改写成 `127.0.0.1:<本地转发端口>` 再编码回配对码（[orcad-tunneled-pairing.ts:9-35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-tunneled-pairing.ts#L9-L35)）。也就是说，**SSH 主机在数据模型里就是一个带 `orcadDeployment` 链接的普通 runtime environment**，该链接记录 `sshTargetId`、target 代际、本地与远端端口，并“授予生命周期所有权”（[runtime-environment-schemas.ts:35-52](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L35-L52)）。

### 2.5 并发与安全栅栏

多窗口、多桌面可能同时对一台主机操作，代码里有三把锁：安装锁（按版本目录，带 owner token，持久化 token 以便重启后证明所有权，[orcad-remote-install.ts:128-131](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L128-L131)）、Node store 锁、激活栅栏。贯穿始终的原则是 **“失联不能证明进程已死”**：终端普查的 null 表示“无法验证”，绝不当成零（[orcad-terminal-census.ts:1-2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-terminal-census.ts#L1-L2)）；进程存活探测给出 LIVE / DEAD / UNKNOWN / NEVER_LAUNCHED 四态，只有 DEAD 与 NEVER_LAUNCHED 允许做生命周期变更（[orcad-remote-launch.ts:214-215](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L214-L215)、[L264](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L264)）。升级前会统计存活终端，有运行中终端时默认推迟，需用户“仍然更新”才越过（[orcad-managed-runtime.ts:30-42](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-managed-runtime.ts#L30-L42)）。

### 2.6 断线重连后终端与 agent 如何继续

关键事实是进程树的归属：

1. **PTY 不属于 SSH 会话**。orcad 以 nohup 脱离 SSH；`daemon-entry.js` 被单独 fork，“使 PTY 比 runtime 进程活得久，缺了它每次重启都是破坏性的”（[orcad-artifacts.ts:257-258](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L257-L258)）。再往下，Rust 的 `orca-terminal-host` 只持有 PTY 句柄，会话身份、VT 仿真、回滚快照留在 TS daemon，并支持 daemon 升级时的在线交接（[native/orca-terminal-host/README.md:3](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L3)、[L9-L12](https://github.com/stablyai/orca/blob/v1.4.301/native/orca-terminal-host/README.md#L9-L12)）。
2. **结构化 agent 会话（原生聊天）同理**：在 POSIX 无头主机上它们运行在终端 daemon 之下，“因此能挺过主机的重启或更新”（[host-daemon-provider-relay-route.ts:28-31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/provider-relay/host-daemon-provider-relay-route.ts#L28-L31)）。`src/main/provider-relay` 做的就是把 daemon 托管的 provider 进程的 JSON 行流带 ack 游标地“中继”回 server（[provider-relay-channel.ts:60-67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/provider-relay/provider-relay-channel.ts#L60-L67)）。
3. **SSH 重连阶梯**：退避表 `[1s,2s,5s,5s,10s,10s,10s,30s,30s]`，握手超时 30s（[ssh-connection-timing.ts:3-4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection-timing.ts#L3-L4)）；连接稳定超过 60s 后下一次掉线从头开始退避；只有握手失败才计入放弃次数，抖动式的“连上又掉”不会耗尽重试（[ssh-reconnect-ladder.ts:4-5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/reconnect/ssh-reconnect-ladder.ts#L4-L5)、[L21-L46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/reconnect/ssh-reconnect-ladder.ts#L21-L46)）。
4. **隧道与 ws 层**：半开隧道不会发 close 事件，所以客户端每 10s 发一次 WebSocket ping，25s 内无任何入站即判死（略短于服务端两个 15s 心跳周期，与服务端回收对齐），走既有重连路径；系统唤醒或网络变化时立即探测所有活套接字（[remote-runtime-socket-liveness.ts:1-6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/remote-runtime-socket-liveness.ts#L1-L6)、[L32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/remote-runtime-socket-liveness.ts#L32)）。重连后重新 `terminal.subscribe`，服务端先给快照再续流（手机 README 的排障脚本印证了“订阅返回快照”这一形态，[mobile/README.md:146](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L146)）。
5. **空闲回收与唤醒**：托管 SSH orcad 空闲 15 分钟自行退出，下次连接再拉起；WSL 为 5 分钟，因为空闲 orcad 会撑住整个发行版 VM 约 1.2 GB（[orcad-idle-exit.ts:1-7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-idle-exit.ts#L1-L7)、[L20-L21](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-lifecycle/orcad-idle-exit.ts#L20-L21)）。唤醒逻辑强调“orcad 退出不证明终端退出，终端 daemon 可以比 server 活得久”，只拉起被证明已停止的 active slot（[orcad-managed-wake.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-managed-wake.ts#L1)、[L39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/lifecycle/orcad-managed-wake.ts#L39)）。

### 2.7 orcad-migration：旧形态到新形态的状态搬迁

`src/shared/orcad-migration` 处理“源头”有两类：旧 SSH relay 主机（线上不带 `kind` 字段以保持已签名字节不变）与本机 WSL 项目（`local-wsl`，目的端需通告对应能力）（[orcad-migration-source-kind.ts:1-18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orcad-migration/orcad-migration-source-kind.ts#L1-L18)）。割接日志放在 profile store 之外，“以免旧版本保存时把它剥掉”，并保留源行以便降级后的旧版本仍能看到该主机的项目（[orcad-migration-source-cutover.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orcad-migration/orcad-migration-source-cutover.ts#L1)、[L49](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orcad-migration/orcad-migration-source-cutover.ts#L49)）。从目录文件名看，清单覆盖目录状态、客户端状态、休眠会话、自动化运行历史、回滚缓冲与终端历史。

### 2.8 不经 orcad 的直连路径（plain SSH terminal 与其他例外）

“所有 SSH 主机都跑在 orcad 上”指的是**被 Orca 管理的工作**。SSH 连接上的主机状态除 `managed` 外还有 `setting-up` 与 `relay`，后者原因包括 `orcad_unavailable`、`relay_terminals_live`、`refused`、`failed` 等（[ssh-types.ts:293-301](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ssh/ssh-types.ts#L293-L301)），并可带 `bridged` 标记表示连接保持在线、由兼容桥服务旧终端（[L342-L343](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ssh/ssh-types.ts#L342-L343)）。`relay` 且未 `bridged` 即“迁移受阻”：不允许开新的 Orca 终端（[ssh-host-move-blocked.ts:3-6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ssh/ssh-host-move-blocked.ts#L3-L6)）。

`plain-ssh-terminal` 就是给这种主机的兜底，性质很明确：

- **只对迁移受阻的主机开放**，每台主机一个临时、不受管理的会话：不持久化 workspace，不做 agent 状态，不计入已连接主机；SSH 退出、窗口关闭或重载、应用退出即结束（[plain-ssh-terminal-sessions.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-sessions.ts#L1)、[L117-L118](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-sessions.ts#L117-L118)）。判定由 IPC 层接到 `isSshHostMoveBlocked`（[plain-ssh-terminal-handlers.ts:44](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/ssh/plain-ssh-terminal-handlers.ts#L44)）。另一窗口已持有时返回 `already-open`（[plain-ssh-terminal.ts:14-15](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/terminal/runtime/plain-ssh-terminal.ts#L14-L15)）。
- **实现是本机 node-pty 里直接跑系统 `ssh`**（[plain-ssh-terminal-sessions.ts:135](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-sessions.ts#L135)、[L153](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-sessions.ts#L153)），参数刻意不带 `-T`、`BatchMode` 与 Orca 的 ControlMaster，让别名走用户自己的 ssh_config 与终端内提示（[plain-ssh-terminal-args.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/plain-ssh-terminal/plain-ssh-terminal-args.ts#L1)）。PTY 在桌面这一侧，所以**断网即断会话，没有 2.6 的续命能力**。
- `SshConnection.shell()`（ssh2 会话通道加 pty-req 的交互式登录 shell）仍存在（[ssh-connection.ts:230-233](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L230-L233)），但在 `src/` 非测试代码中未检索到调用方（依据：`rg "\.shell\("` 只命中其实现）。

其余仍直接走 SSH 连接、不经 orcad 的，都是“部署前”或“客户端侧”动作：加仓库前用原始 exec 浏览远端目录（因为 relay 的读目录需要 workspace 根权限，[ssh-remote-directory-browse.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/filesystem/ssh-remote-directory-browse.ts#L38)），orcad 自身的安装、锁、GC 等生命周期命令，以及 `src/main/ssh/port-forwarding`（用户保存的端口转发）与 `src/main/ssh/external-editors`（VS Code / Zed 的 SSH 打开方式）（后两者依据目录与文件名，未细读）。

## 3. Remote Orca Server

### 3.1 `orca serve` 的形态

`orca serve` 是“不开桌面窗口启动一个 Orca runtime server”（[src/cli/specs/serve.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L7)）。要点全部来自其命令说明：

- 默认端口 6768，被占用时换端口；显式 `--port` 被占则报错（[serve.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L30)）。
- `--bind` 决定监听接口，`--pairing-address` 只改“通告给客户端的地址”，可以是 LAN、Tailscale、SSH 转发或反向代理端点（[serve.ts:31-32](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L31-L32)）。
- 来源地址策略：默认只接受回环、私网段与 Tailscale 段（100.64/10 与 fd7a:115c:a1e0::/48）；公网来源需 `--allow-public` 等显式条件（[serve.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L33)）。策略在启动时一次性决定（[serve-network-source-policy.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/serve-network-source-policy.ts#L1)）。
- 运行时二选一：打包的 macOS 应用上 serve 跑 Electron，需要桌面登录会话；经 SSH 且无人登录时设 `ORCA_SERVE_RUNTIME=orcad` 改跑 Node server（[serve.ts:37](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L37)）。同一说明的 `--supervise` 段落称 orcad 为默认运行时（[serve.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L43)）。实际选择顺序：打包的 macOS 为了保留应用内更新，除非显式 `ORCA_SERVE_RUNTIME=orcad` 否则留在 Electron（[serve-orcad-launch.ts:43-45](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/runtime/serve/startup/serve-orcad-launch.ts#L43-L45)）；显式 `electron` 走 Electron；**profile 里存有 SSH target 时默认也走 Electron，理由是“orcad 还不能服务 SSH target”**（[orcad-local-serve-selection.ts:71-75](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/serve-startup/orcad-local-serve-selection.ts#L71-L75)、[L132-L141](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/serve-startup/orcad-local-serve-selection.ts#L132-L141)）；其余情况物化 slot、准备 Node、做原生预检，任一步失败都带诊断回落 Electron（[L1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orcad/serve-startup/orcad-local-serve-selection.ts#L1-L2)）。
- 服务化：`orca serve service install` 在 macOS 写 LaunchAgent、Linux 写 systemd 用户单元，运行 `orca serve --supervise --no-pairing`；服务日志从不打印配对链接，之后用 `orca pair` 配对；Linux 需开启 linger 才能在登出后存活（[serve.ts:97-99](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L97-L99)）。
- 身份克隆问题：机器镜像的副本会共享配对身份，用 `ORCA_INSTANCE_ID` 或 `orca serve reset-identity` 轮换（[serve.ts:44](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L44)、[L75-L77](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/serve.ts#L75-L77)）。

托管 orcad 与手动 `orca serve` 是**同一种 server 的两种部署方式**：前者由桌面经 SSH 装、绑回环、桌面拥有生命周期；后者由用户自己起、自己决定暴露面。桌面侧区分二者只看 environment 上有没有 `orcadDeployment`（[runtime-environments.ts:129-131](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environments.ts#L129-L131)）。

### 3.2 配对 offer

```ts
// src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts（节选）
z.object({
  v: z.literal(2),                 // PAIRING_OFFER_VERSION
  endpoint: z.string(),            // ws:// 或 wss:// 地址
  deviceToken: z.string(),         // 本次配对签发的设备令牌
  publicKeyB64: z.string(),        // 钉定的 server Curve25519 公钥
  pairedDeviceId: z.string().optional(),
  scope: z.enum(['mobile', 'runtime']).optional(),
  relay: relaySchema.optional(),   // 仅 mobile 作用域可带
  hostDescriptor: RuntimeHostDescriptorSchema.optional()
})
```

来源：[mobile-relay-pairing-offer.ts:11-12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts#L11-L12)、[L76-L88](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts#L76-L88)。offer 被 JSON 序列化后 base64url 编码成 `orca://pair?code=<...>`；用查询参数而非片段，是因为安卓相机 intent 与 Expo Router 对自定义 scheme 的查询参数保留更可靠（[pairing.ts:8-20](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/pairing.ts#L8-L20)）。解析时要求 host 精确等于 `pair`，防止 `orca://pairing` 这类前缀匹配携带凭据（[pairing.ts:40-43](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/pairing.ts#L40-L43)）。

**一个重要约束**：`relay` 与 `scope: 'runtime'` 互斥，“Relay v1 只支持 mobile，runtime offer 带 relay 等于承诺了不支持的路由”（[mobile-relay-pairing-offer.ts:89-97](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts#L89-L97)）。所以桌面连 Remote Orca Server 必须自己解决可达性。

配对结果在桌面侧存成 runtime environment：一个或多个 endpoint，每个含 `endpoint`、`deviceToken`、`publicKeyB64`，另有 `preferredEndpointId`（[runtime-environment-schemas.ts:10-19](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L10-L19)、[L95-L99](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L95-L99)）。来源只有 `manual` 与 `ephemeral-vm` 两种（[L30-L32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L30-L32)）。

### 3.3 线上协议：ws + 应用层 E2EE + JSON RPC 信封

**握手**（客户端视角，[paired-e2ee-client-handshake.ts:130-168](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts#L130-L168)）：`e2ee_hello` → `e2ee_ready` → `e2ee_auth` → `e2ee_authenticated`。客户端状态机为 `awaiting_ready → awaiting_authenticated → ready`（[remote-runtime-client-handshake.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/remote-runtime-client-handshake.ts#L6)）。

**v2 密钥调度**（[paired-e2ee-v2-key-schedule.ts:6-28](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-v2-key-schedule.ts#L6-L28)）：以 32 字节共享密钥为输入，`salt = sha256(label ‖ clientNonce ‖ desktopNonce)`，`info = label ‖ sha256(transcript)`，HKDF-SHA256 展开 96 字节，切成上行密钥、下行密钥与 sessionId 各 32 字节。认证帧必须回显本会话的 transcript 哈希（[paired-e2ee-client-handshake.ts:297-305](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts#L297-L305)）。凭据有两种：设备令牌，或基于设备密钥对 transcript 的签名证明（[L276-L294](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts#L276-L294)）。帧加密可协商为硬件加速的 AES-256-GCM（[device-key-capability.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/device-key-capability.ts#L18)）。客户端还有“曾见过 v2 的主机不得降级到旧帧格式”的闩锁（[paired-e2ee-client-handshake.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts#L52)、[L67](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/paired-e2ee-client-handshake.ts#L67)）。

这解释了为什么端点可以是明文 `ws://`：保密性与对端身份由应用层保证，公钥在配对时钉定。

**RPC 信封**（[src/main/runtime/rpc/core.ts:91-135](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/core.ts#L91-L135)）：

```ts
type RpcRequest  = { id: string; authToken: string; method: string; params?: unknown
                     executionHost?: unknown; binaryChannel?: unknown /* 其余为可选证据字段 */ }
type RpcSuccess  = { id: string; ok: true;  result: unknown; streaming?: true; _meta: { runtimeId: string } }
type RpcFailure  = { id: string; ok: false; error: { code: string; message: string; data?: unknown }
                     _meta: { runtimeId: string } }
```

它不是标准 JSON-RPC 2.0，而是自定义的 `ok` 判别信封，每个响应带 `runtimeId` 以便客户端发现“对面换了一个 runtime 实例”。方法用 zod schema 声明，分普通与 streaming 两类（[core.ts:264-301](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/core.ts#L264-L301)）。

**传输**：传输层只管连接生命周期，RPC 把消息绑定到 Unix socket、WebSocket 与命名管道之上（[transport.ts:1-2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/transport.ts#L1-L2)）。`runtime-rpc.ts` 自称是“随包 CLI 的唯一安全边界：令牌校验、元数据发布、传输编排”（[runtime-rpc.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc.ts#L1)）。

**二进制与单连接复用**：终端多路复用、投屏、下载等二进制流可以在同一条连接上各占一个“binary channel”，每帧前加一个小头标明通道号，内部帧格式不变；仅当双方都通告该能力时启用（[runtime-binary-channel.ts:7-13](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/protocol/runtime-binary-channel.ts#L7-L13)）。对支持的主机，客户端把所有调用、流与二进制都压到一条连接上（[remote-runtime-one-link.ts:18-19](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/control/remote-runtime-one-link.ts#L18-L19)）。

**版本兼容**：`RUNTIME_PROTOCOL_VERSION = 3`，最低兼容客户端与服务端版本均为 2；规则是“删方法、改必填参数、改字段含义、改帧或认证才升版本；可选字段与新方法靠能力通告追加；永远不要求应用版本相等”（[protocol-version.ts:52-58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/protocol/protocol-version.ts#L52-L58)）。

### 3.4 状态归属

| 状态 | 所在 | 依据 |
| --- | --- | --- |
| PTY、终端回滚、结构化 agent 进程 | 服务端的 terminal daemon | [orcad-artifacts.ts:257-258](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L257-L258)、[host-daemon-provider-relay-route.ts:28-31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/provider-relay/host-daemon-provider-relay-route.ts#L28-L31) |
| 项目、worktree、会话图、自动化、agent 账号与历史 | 服务端 profile 目录（`ORCA_USER_DATA`） | 启动命令注入 `ORCA_USER_DATA`，[orcad-remote-launch.ts:111-115](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-launch.ts#L111-L115)；迁移清单把这些从桌面搬入 server |
| server 的配对密钥对、已配对设备表 | 服务端 | 配方指南点名 `orca-devices.json` 与 `orca-e2ee-keypair.json`，[orca-per-workspace-env.md:110-117](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L110-L117) |
| environment 目录（端点、设备令牌、钉定公钥、SSH 隧道链接） | 客户端 | [runtime-environment-schemas.ts:10-19](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L10-L19)、[L130-L138](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/runtime-environment-schemas.ts#L130-L138) |
| SSH 凭据、口令缓存 | 客户端内存 | [ssh-connection.ts:88](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ssh/connection/ssh-connection.ts#L88) |
| forge 凭据（GitHub / GitLab） | 随仓库归属：runtime 仓库在其 server，其余在本桌面 | [host-operation-ownership.ts:4-5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-operation-ownership.ts#L4-L5) |
| 窗口布局、选择器焦点、在访达中显示等 | 客户端 | 归属 `client`，[host-operation-ownership.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/host-operation-ownership.ts#L6) |

CLI 侧有对应的管理面：`orca host list|name|rm`、`orca environment add|list|show|rm`（[src/cli/specs/environment.ts:7-74](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/environment.ts#L7-L74)），以及托管 server 的 `orca environment status|update|rollback|recover|stop|forget|cancel-stop`（[src/cli/specs/managed-server.ts:11-87](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/managed-server.ts#L11-L87)）。

## 4. 中继与网络可达性

### 4.1 两种“relay”不要混淆

| 名称 | 位置 | 作用 |
| --- | --- | --- |
| 云中继 | `cloud/apps/relay`，桌面侧客户端在 `src/main/runtime/mobile-cloud-relay` | 手机与桌面各开一条出站 WebSocket，由 cell 拼接 |
| 桌面转发 | `src/main/runtime/mobile-desktop-relay` | 手机已连上桌面后，由桌面替它连到桌面已配对的其他 server |
| legacy SSH relay | `src/main/ssh/legacy-relay` | 1.4.224 及更早的远端 `relay.js`，仅为存量终端保留的兼容桥 |
| provider relay | `src/main/provider-relay` | 进程内概念：daemon 托管的 agent 进程与 server 之间的流转接 |

桌面转发的设计是：每个（手机连接，目标 server）一条套接字，用仅存内存的“委托手机授权”认证，只转发 host 归属的方法，回复除流 id 重编号外保持不透明（[mobile-desktop-relay.ts:37-39](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/mobile-desktop-relay/mobile-desktop-relay.ts#L37-L39)）。这让手机只需与一台桌面配对，就能看到桌面名下的 SSH 主机与 Remote Server。

### 4.2 云中继的工作方式

总体描述：“手机与桌面从不直接通话；各自向 relay cell 开一条出站 WebSocket，relay 配对两个会话并在其间拼接帧。director 把 host 分配给 cell 并协调迁移，cell 承载用户连接”（[cloud/README.md:3-7](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L3-L7)）。同一镜像按 `ORCA_RELAY_ROLE` 跑成 director 或 cell（[cloud/README.md:22-23](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L22-L23)）。运行时代码与线上契约开源，生产部署配置在私有仓库（[cloud/README.md:68-71](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L68-L71)）。

契约层面可见的机制：

- **host 身份证明**：transcript 绑定 relay origin、relay 临时公钥、挑战 nonce、时间窗、userId / profileId / organizationId、relayHostId、host 公钥、分配纪元等字段（[host-proof-transcript.ts:60-85](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/host-proof-transcript.ts#L60-L85)）；挑战明文里附带一个加密的随机 secret，使得仅凭公开 transcript 无法伪造应答（[L92](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/host-proof-transcript.ts#L92)）。
- **控制通道**：hello-ack 返回 `generation`、`controlResumeSecret`、租约到期时间以及活跃与待接连接列表，各自上限 8（[control-messages.ts:142-151](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/control-messages.ts#L142-L151)）。
- **数据连接**：手机到达后 cell 给 host 发 `conn-open`，含 `connId`、`connTicket`、`relayDeviceId`、`attachDeadlineMs`，可顺带手机的早期 `e2eeHello`（[L153-L162](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/control-messages.ts#L153-L162)）；host 用 ticket 与 generation 另开一条数据套接字接上（[L164-L170](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/control-messages.ts#L164-L170)）。
- **邀请**：host 请求为某设备创建邀请，cell 返回 `inviteToken`、到期时间与最大尝试次数（上限 16）（[L172-L183](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/control-messages.ts#L172-L183)）；offer 侧要求邀请有效期不超过 10 分钟，另留 30 秒时钟偏差（[mobile-relay-pairing-offer.ts:15-17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts#L15-L17)）。
- **拼接状态机**：`pre-auth-admitted → credential-lease-reserved → host-notified → attach-pending → host-attached → client-acknowledged → spliced → e2ee-confirmable`，任一状态可到 `teardown`；且只有两个方向的转发处理器都装好后才允许向客户端确认，否则会把客户端困在假拼接上（[splice-state-machine.ts:1-33](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/splice-state-machine.ts#L1-L33)）。
- **保活**：固定字节的 `{"type":"keepalive"}` 帧，边缘层可不唤醒 host 对象直接应答（[control-messages.ts:107-109](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/relay-contract/src/control-messages.ts#L107-L109)）。

relay offer 中 `e2eeFraming` 被固定为 2（[mobile-relay-pairing-offer.ts:58](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-relay-pairing-offer.ts#L58)），即中继路径强制走 v2 端到端加密；中继看到的是密文帧（推断：从“拼接帧”与 E2EE 握手在手机与 host 之间完成推得，未读 cell 的转发实现）。

### 4.3 直连、Tailscale 与模式选择

- 手机配对连接模式只有 `automatic`（可走中继，界面称 Anywhere）与 `local-only`；**未登录的桌面默认 LAN**，因为中继登录会关联账号，需要显式选择；未登录时不能在中继标签下悄悄签发一个仅 LAN 的二维码（[mobile-pairing-connection-mode.ts:1-10](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-pairing-connection-mode.ts#L1-L10)、[L40-L46](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/pairing/mobile-pairing-connection-mode.ts#L40-L46)）。
- 手机侧对“直连候选”与“中继候选”赛跑，同时成功时直连确定性获胜（[pairing-candidate-race.ts:65-66](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/pairing/pairing-candidate-race.ts#L65-L66)）。
- Tailscale 没有集成 SDK，只是被当作一类可直连地址：识别 100.64.0.0/10 与 fd7a:115c:a1e0::/48，在不可达错误上附加 `tailscale ping` 之类的提示（[remote-runtime-tailscale-hint.ts:5-15](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/remote-runtime-tailscale-hint.ts#L5-L15)、[L35](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/remote-runtime-tailscale-hint.ts#L35)）。`src/main/network` 里另有 macOS 上 Tailscale DNS 的诊断（文件 `macos-tailscale-dns-diagnostic.ts`，未细读）。
- `src/main/network` 目录的主体是代理策略、系统代理环境变量传递、公网 IP 探测等通用网络设施，不含 NAT 打洞实现（依据：目录文件名，未逐个阅读）。

### 4.4 手机配对时序

```mermaid
sequenceDiagram
  participant P as 手机 App
  participant D as 桌面 runtime
  participant Dir as 中继 director
  participant Cell as 中继 cell
  Note over D: 设置页选择 LAN 或 Anywhere
  opt Anywhere 且桌面已登录
    D->>Dir: 取得 cell 分配
    D->>Cell: 控制 ws host-hello 与挑战应答
    Cell-->>D: hello-ack 含 generation 与租约
    D->>Cell: invite-create
    Cell-->>D: inviteToken 与到期时间
  end
  D->>D: 生成 offer 含 endpoint deviceToken 公钥 可选 relay
  D-->>P: 二维码 orca pair code
  P->>P: 扫码解析并校验 offer
  par 直连候选
    P->>D: ws 连接 LAN 端点 6768
  and 中继候选
    P->>Cell: wss 连接并出示邀请
    Cell->>D: conn-open 含 connTicket
    D->>Cell: 数据 ws 用 ticket 接入
    Cell-->>P: 拼接完成
  end
  P->>D: e2ee_hello 临时公钥与 nonce
  D-->>P: e2ee_ready
  P->>D: e2ee_auth 设备令牌或设备密钥证明
  D-->>P: e2ee_authenticated
  P->>D: 注册设备密钥与推送 token
  P->>D: mobileWeb.bundle.manifest 拉取页面包
```

## 5. 移动端

### 5.1 架构概览

- **技术栈**：Expo 58 + React Native 0.88 + expo-router，相机用 expo-camera，凭据用 expo-secure-store，推送用 expo-notifications（[mobile/package.json:38-56](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L38-L56)、[L71](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L71)）。定位是“监控 worktree、看终端输出、从手机发命令的伴侣应用”（[mobile/README.md:3](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L3)）。
- **开发拓扑**：桌面 Electron 在 6768 端口托管手机用的 WebSocket RPC 服务，Expo Metro 在 8081（[mobile/README.md:7-8](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L7-L8)）。配对步骤是桌面设置页的 Mobile 页出二维码、手机扫码，端点形如 `ws://<desktop-ip>:6768`（[mobile/README.md:74-79](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L74-L79)）。
- **路由**：`mobile/app/` 下是原生壳页面（`pair-scan.tsx`、`pair-confirm.tsx`、设置类页面等），`h/` 是按 host 的路由树。扫码页用 `CameraView`，也接受粘贴的配对码（[mobile/app/pair-scan.tsx:15-25](https://github.com/stablyai/orca/blob/v1.4.301/mobile/app/pair-scan.tsx#L15-L25)）。

### 5.2 `out/mobile-web` 是什么

不是“给浏览器用的手机网页版”，而是**由 host 随版本分发、在手机原生壳内运行的页面包**：

- 构建脚本用 esbuild 把 `mobile/web-entry/index.tsx` 打成包，入口注释写明它是“手机 `h/[hostId]` 路由树的 web 壳入口，由 build:mobile-web 打包”（[mobile/web-entry/index.tsx:1](https://github.com/stablyai/orca/blob/v1.4.301/mobile/web-entry/index.tsx#L1)、[package.json:176](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L176)）；依赖里有 react-native-web（[mobile/package.json:78](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L78)）。
- 该目录是 orcad slot 的必需件：“手机经 `mobileWeb.bundle.*` 加载此页面”，缺失会抑制对应能力，“让已配对手机没有页面可用”（[orcad-artifacts.ts:195-197](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L195-L197)、[L309-L310](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts#L309-L310)）。
- 手机通过已配对的加密 RPC 通道分窗口读取资源（`manifest` / `range` / `brotliRange` / `chunk` / `localeCatalog` 五个方法，见 [runtime-rpc-mobile-paired-desktop-methods.ts:13-17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-mobile-paired-desktop-methods.ts#L13-L17)），逐个校验哈希后才返回，并复用内容哈希与长度都匹配的旧代际资源（[mobile-web-bundle-fetch.ts:72-81](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/transport/web-bundle/mobile-web-bundle-fetch.ts#L72-L81)）。host 每条连接只允许四个并发窗口读（[L25](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/transport/web-bundle/mobile-web-bundle-fetch.ts#L25)）。
- 原生壳用自研原生模块 `OrcaMobileWebShellView` 承载页面，并通过 bridge 向页面提供 RPC、存储、触感反馈等原生能力（[MobileWebShellScreen.tsx:5](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/mobile-web-shell/MobileWebShellScreen.tsx#L5)、[L21-L33](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/mobile-web-shell/MobileWebShellScreen.tsx#L21-L33)）。

这样设计的收益（推断）：host 相关界面的版本跟着 host 走，手机商店版本滞后也不会与新 host 的 RPC 语义错位；套接字与密钥留在原生层，页面拿不到凭据。

### 5.3 RPC 契约共享

- 契约源头是 `src/shared/rpc-contract/`：按领域分目录（`terminal`、`workspaces`、`source-control`、`filesystem`、`host-management` 等）的参数 schema，桌面、server、CLI、手机共同引用。
- 手机可调用的方法由服务端路由表决定，“路由表是手机方法的唯一清单，把方法加入白名单即意味着为它路由”（[runtime-rpc-mobile-method-allowlist.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/server/runtime-rpc-mobile-method-allowlist.ts#L3)）。
- `mobile/rpc-foundation/` 不是运行时代码，而是契约回归资产：`goldens/` 下是按场景录制的 RPC 交互 JSON，配合 `pnpm rpc:record` 与 `pnpm rpc:diff` 使用（[mobile/package.json:16-17](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L16-L17)；README 说明这两个命令直接以源码条件运行桌面侧的 process-host 包，[mobile/README.md:12](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L12)）。

### 5.4 终端在手机上如何渲染

手机依赖里直接有 `@xterm/xterm`、WebGL 与 unicode11 插件，以及 react-native-webview（[mobile/package.json:32-34](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L32-L34)、[L79](https://github.com/stablyai/orca/blob/v1.4.301/mobile/package.json#L79)）。渲染方式是 **WebView 里跑 xterm.js**：

- 数据经 `terminal.subscribe` 流到达；README 的排障指引把问题切成两段：订阅脚本失败查桌面 runtime 与 PTY，通过但手机空白则查会话页或 `TerminalWebView` 的就绪与排队路径（[mobile/README.md:116](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L116)、[L134](https://github.com/stablyai/orca/blob/v1.4.301/mobile/README.md#L134)）。
- WebView 没有资源服务器，字体随首个需要它的命令一次性送入文档；iOS 可能保留原生视图却丢弃其 JS 状态，内容进程恢复后必须丢弃发给旧文档的命令并重新证明就绪再重放（[TerminalWebView.tsx:32](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/terminal/webview/TerminalWebView.tsx#L32)、[L59](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/terminal/webview/TerminalWebView.tsx#L59)、[L88](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/terminal/webview/TerminalWebView.tsx#L88)）。
- 安卓把 textZoom 固定为 100，防止系统字体缩放超出 xterm 按 canvas 量出的网格（[TerminalWebView.tsx:106](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/terminal/webview/TerminalWebView.tsx#L106)）。

### 5.5 推送通知链路

`cloud/apps/push` 是独立于中继的服务（[cloud/README.md:38](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L38)）。链路：

1. **手机不持有推送网关的任何凭据**。桌面 host 用与中继相同的 X25519 密钥应答一个加密挑战，换取 24 小时会话（[cloud/README.md:38-41](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L38-L41)；桌面侧实现见 [push-host-proof.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/push-host-proof.ts#L1)）。推送认证独立于云账号登录，无账号的 host 也保留注册与清理（[desktop-push-service.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/desktop-push-service.ts#L1)）。
2. 桌面替每台已配对手机登记其原生推送 token，并请求网关推送；网关经 APNs 与 FCM 下发，按 host 限额，厂商报告 token 失效即退役注册（[cloud/README.md:41-44](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L41-L44)）。
3. 桌面侧在套接字扇出之后再发后台推送，不让套接字等待或因网关结果失败（[push-dispatcher.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/push-dispatcher.ts#L1)）。
4. 隐私模式下推送载荷被“脱敏”：不带路径与输出，生产者 id 换成确定性的不透明摘要，以便后续的撤销推送仍能匹配到手机上的那条提醒（[mobile-push-delivery-policy.ts:25-26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/mobile-push-delivery-policy.ts#L25-L26)、[L43](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/mobile-push-delivery-policy.ts#L43)）。
5. 角标：每个 host 把自己的“需要你处理”计数同步给网关，网关对所有 host 求和成手机图标角标（[push-badge-sync.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/push-badge-sync.ts#L1)）。
6. 厂商推送是唯一的系统横幅路径；通知套接字只用于在线时的撤销与重连后的托盘对账，从不创建横幅（[cloud/README.md:45-48](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L45-L48)）。网关日志只记聚合计数，token、标题、正文与完整 host 指纹不进日志（[cloud/README.md:63-64](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L63-L64)）。

## 6. 每 workspace 环境与临时 VM

### 6.1 模型：配方是四条 shell 命令

Orca 自己不对接任何云厂商 API，而是把“创建一台机器”外包给仓库里的脚本。在 `orca.yaml` 的 `environmentRecipes` 中声明 `create` / `suspend` / `resume` / `destroy`（[orca-per-workspace-env.md:278-286](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L278-L286)）。`create` 必填，在本地仓库根目录执行，向 stdout 打印恰好一个 JSON 对象；`resume` 必须重新打印配方 JSON，因为配对可能已变（[L288-L291](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L288-L291)）。

决定一切的分支是连接模式（[orca-per-workspace-env.md:32-36](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L32-L36)）：

| 模式 | `create` 做什么 | 返回 | 之后落到哪种 host |
| --- | --- | --- | --- |
| Orca-server | 在环境里跑 `orca serve`（`--recipe-json` 直接打印结果） | `pairingCode` + `projectRoot`（[L326-L335](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L326-L335)） | `runtime:<env>`，来源 `ephemeral-vm` |
| SSH | 不跑 server | `connection.type: "ssh"` 块（[L340-L341](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L340-L341)） | 隐藏的 `runtime-ssh-` target，再走第 2 节的 orcad 引导：`connectRuntimeOwnedSshTarget` 写入受管 target 后连接，要求主机状态为 `managed`，否则抛 `SshHostNotServedError` 并删掉该 target，成功则返回托管 server 的 environmentId（[runtime-ssh.ts:30-55](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ephemeral-vm/runtime-ssh.ts#L30-L55)） |

运行记录的状态机与字段（[ephemeral-vm-runtimes.ts:10-22](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-runtimes.ts#L10-L22)、[L32-L34](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-runtimes.ts#L32-L34)）：

```ts
status: 'provisioning' | 'running' | 'suspended' | 'suspend_failed' | 'resume_failed'
      | 'failed' | 'cleanup_pending' | 'cleanup_failed' | 'cleaned'
connectionMode: 'orca-server' | 'ssh'
// 记录同时保存 recipe 快照、repoPath、workspaceId、runtimeEnvironmentId、sshTargetId
```

记录里**快照了配方的生命周期命令**，这样之后配方包更新、禁用或移除都不会改变已存在 VM 的清理方式；还存了 `repoPath`，以便 `repoId` 失效后仍能执行 destroy（[ephemeral-vm-runtimes.ts:56-60](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/ephemeral-vm-store/ephemeral-vm-runtimes.ts#L56-L60)）。Orca 在 `create` 运行前就先落一条记录，`create` 启动后没返回结果的 VM 仍会留在设置里供用户清理（[orca-per-workspace-env.md:318-322](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L318-L322)）。

### 6.2 休眠与唤醒

- 唤醒入口 `workspace-resume`：VM 记录为运行中但 host 久不可达时，可能已被厂商回收，此时执行配方的 resume 把它带回来；失败则保持记录原样（[workspace-resume.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ephemeral-vm/workspace-resume.ts#L41)、[L52-L54](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ephemeral-vm/workspace-resume.ts#L52-L54)）。
- resume 后的配对修复：把 environment 指向新端点；主机密钥未变且 server 仍接受时保留原设备令牌，否则用 resume 输出的新配对码重配（[runtime-resume-pairing.ts:20-22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ephemeral-vm/runtime-resume-pairing.ts#L20-L22)）。
- 镜像陷阱：**绝不能对已运行过 Orca runtime 的机器做快照**，否则配对密钥对与设备表会被烤进镜像，由此启动的两台 VM 会发出相同的 `deviceToken` 与 `pairedDeviceId`（[orca-per-workspace-env.md:110-117](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L110-L117)）。这与 3.1 的 `ORCA_INSTANCE_ID` 是同一问题的两处对策。
- 配方脚本默认继承 Orca 的整个环境变量，可用 `passEnv` 收窄到白名单（[orca-per-workspace-env.md:304-309](https://github.com/stablyai/orca/blob/v1.4.301/skill-guides/orca-per-workspace-env.md#L304-L309)）。

### 6.3 内置插件 `stablyai.orca-multipass-recipes`

插件清单只贡献一项 `vmRecipes`（[orca-plugin.json:11-13](https://github.com/stablyai/orca/blob/v1.4.301/resources/plugins/launch/stablyai.orca-multipass-recipes/orca-plugin.json#L11-L13)），配方文件内容极简：

```json
{
  "schemaVersion": 1,
  "id": "multipass-ubuntu-lts",
  "name": "Multipass Ubuntu LTS",
  "create":  "multipass launch 24.04 --name \"$ORCA_VM_NAME\" --cpus 4 --memory 8G --disk 40G",
  "suspend": "multipass suspend \"$ORCA_VM_NAME\"",
  "resume":  "multipass start \"$ORCA_VM_NAME\"",
  "destroy": "multipass delete \"$ORCA_VM_NAME\" --purge"
}
```

来源：[recipes/ubuntu-lts.json](https://github.com/stablyai/orca/blob/v1.4.301/resources/plugins/launch/stablyai.orca-multipass-recipes/recipes/ubuntu-lts.json)（节选，省略 description）。它证明“配方”这个扩展点可以由插件贡献，且插件配方经过审批后才生效：注册表在读取后校验，使内存中展示与激活的命令绑定到用户审阅过的那棵文件树的身份（[plugin-vm-recipe-registry.ts:75-76](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/contributions/plugin-vm-recipe-registry.ts#L75-L76)）。注意这份 `create` 只是 `multipass launch`，并不打印 6.1 所述的结果 JSON，它与 `orca.yaml` 配方契约之间如何衔接没有读到，见文末。

CLI 提供 `orca vm recipe doctor` 与 `orca vm env doctor` 做静态与实机自检（[src/cli/specs/vm.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/vm.ts#L6)、[src/cli/specs/vm-env.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/specs/vm-env.ts#L6)）。

## 7. WSL（架构要点）

- **WSL 发行版被当成一台“装了托管 orcad 的 host”**，与 SSH 主机同构：部署链接 `kind: 'wsl'`，记录发行版名、可选的注册 GUID（同名发行版重新注册即视为另一台）、桌面回环端口与发行版内 orcad 端口，经 `wsl.exe` stdio 桥到达（[wsl-host-deployment-link.ts:12-30](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/host-catalog/wsl-host-deployment-link.ts#L12-L30)）。安装流程复用 `installOrcadBundle`，只是多了几个 WSL 专属开关（[orcad-remote-install.ts:59-64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-install.ts#L59-L64)）。
- **项目级运行时选择**（仅 Windows 有意义）：非 Windows 一律解析为 `local-host`；Windows 上解析为 `windows-host` 或 `wsl`（带发行版），来源是项目覆盖或全局默认；发行版缺失时返回“需要修复”而非静默回落（[project-execution-runtime.ts:15-55](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/project-execution-runtime.ts#L15-L55)）。
- **`src/wsl-guest` 是发行版内的小型转发进程**，构建产物即安装包里的 `Resources/relay/wsl/`（实测含 `wsl-agent-hook-relay.js`、`wsl-browser-network-relay.js` 及若干 `.cjs` 辅助脚本与 `.version`）。它把发行版内回环上的 agent 钩子经带帧的 stdio 转发出来，并随 stdin 关闭而退出，否则残留监听会让 WSL 端口转发抢占释放出来的 Windows 端口、把钩子引入黑洞（[wsl-agent-hook-relay.ts:2-3](https://github.com/stablyai/orca/blob/v1.4.301/src/wsl-guest/wsl-agent-hook-relay.ts#L2-L3)）。构建入口见 [package.json:139](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L139)。
- 已配对机器自己的 WSL 主机也会经转述出现在本机的 host 列表里（[execution-host-registry.ts:222-226](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/execution-host-registry.ts#L222-L226)）。

## 设计取舍与可借鉴点

站在“自己做跨电脑 CLI 会话工作台”的角度：

1. **远端不要做“瘦 agent”，要做“同构 server”**。Orca 从 relay（转发 PTY 的瘦进程）演进到 orcad（完整 runtime）后，远端与本机共用一套方法实现，host 透明性几乎免费得到，手机与 CLI 也能直接连远端。代价是分发物从单个 `relay.js` 涨到数十 MB（推断：本机模板 9 个平台合计约 59 MB，单平台 slot 另需一份 Node 运行时；旧 relay 体积未实测），并引入整套安装、激活、回滚机制。个人项目可以取其形（同构 server + 单一 RPC 信封），略其重（多版本并存、跨桌面栅栏）。
2. **“host 只是传输目标”这个切分很干净**。两种传输目标加一张命名空间归属表，就把“在哪执行”从业务代码里抽走了。尤其值得抄的是 `credential` 与 `client` 两类例外：凭据跟着仓库归属走，界面副作用永不出本机。
3. **运行时与代码分开寻址**。Node 按 sha256 放共享 store，代码 slot 只存一个指向它的标记。升级应用时通常不必重传运行时，回滚也只是切目录。
4. **stdout 作为就绪 API**。启动命令把 stdout 重定向到文件，server 启动后只往 stdout 写一份 JSON（端点、配对 offer、健康信息）。部署端不需要长连接，轮询文件即可，且天然适配 nohup、systemd、云厂商 exec 等各种启动方式。`--recipe-json` 是同一思路的再利用。
5. **只绑回环加 SSH 转发，回落 stdio 桥**。不开新端口、不动防火墙、不要 root；sshd 禁转发时用 `bash /dev/tcp` 把 TCP 套进 exec 通道。对“连公司跳板机后面的开发机”这类场景几乎是唯一可行解。
6. **会话存活靠进程树分层，而不是靠重连协议聪明**。PTY 持有者、VT 状态机、业务 server、客户端四层各自可独立重启。自建时至少要做到“PTY 持有进程与业务进程分离”，这一步收益最大。
7. **“失联不等于已死”写进类型**。普查结果的 null、存活探测的 UNKNOWN、路由调用的 unverifiable 都是独立取值，任何破坏性操作只在“已证明”时进行。远程系统里把“不知道”折叠成“没有”是数据丢失的常见来源。
8. **协议版本用范围加能力位**。允许桌面、server、CLI、手机版本漂移，是多端产品能持续发版的前提；能力位用于可选特性，版本号只在破坏性变更时动。
9. **配对即信任根**。一个 offer 同时携带端点、一次性凭据与钉定公钥，之后一切加密与认证都从它派生；中继只是不可信管道。自建时可直接照搬“二维码内放公钥 + 应用层握手”的做法，不必依赖 TLS 证书体系。
10. **手机界面随 host 分发**。若打算做手机端，这个做法能显著降低“商店版本落后于桌面”带来的兼容负担，但需要一个可靠的原生 bridge 与包完整性校验。
11. **云资源外包给脚本**。四条 shell 命令加一份 JSON 结果契约，就覆盖了任意云厂商，Orca 自己零厂商依赖。对个人工作台，这比集成某家 SDK 更耐久。
12. **把“部署不上”做成一等状态，并给出明确降级**。Orca 对迁移受阻的主机不悄悄退回旧路径，而是标成 `relay` 状态并只开放一个标注清楚的纯 `ssh` 终端（本机 PTY、每主机一个、不持久，见 2.8）。工作台可照此设计：远端 daemon 装不上时，退化为 `ssh -t` 直连并在 UI 上明示“断线即丢、不可从其他电脑接管”，而不是假装会话可恢复。
13. **server 进程与会话进程分开计时**。托管 orcad 空闲 15 分钟（WSL 5 分钟）自行退出、下次连接再拉起，但终端 daemon 不随之退出，唤醒时只拉起被证明已停的 slot（2.6 第 5 点）。工作台可以让“控制面 server”按需启停省资源，“PTY 宿主”常驻；从另一台电脑接入时只需唤醒控制面，会话本身从未中断。
14. **断线检测参数可以直接借用**。WebSocket 每 10s ping、25s 无入站判死，系统唤醒或网络变化立即探测；SSH 重连退避 `1/2/5/5/10/10/10/30/30s`，连接稳定满 60s 后重置退避，只有握手失败才计入放弃次数（2.6 第 3、4 点）。笔记本合盖、切 Wi-Fi 这类跨电脑场景最常见的“半开连接”靠这套参数就能较快收敛。
15. **不建议照搬的部分**：多桌面并发操作同一主机的锁与栅栏、旧 relay 兼容桥、状态迁移清单，这些是存量用户与多人场景逼出来的复杂度，单人工具可以用“同一时刻只允许一个控制端”直接规避。

## 未核实与待深入

- **云中继 cell 的转发实现未读**。“中继只见密文”是由 offer 强制 `e2eeFraming: 2` 与握手在手机与 host 间完成推断出来的；`cloud/apps/relay/src/cell`、`relay-edge`（看目录是 Cloudflare Workers 形态）、`relay-ingress`、`relay-fence-broker` 的职责划分只读了 README。
- **中继登录凭据**。契约里有 `relayJwt` 刷新消息，推断来自 Orca 账号登录，但签发方与 `src/main/runtime/mobile-cloud-relay/authentication` 的细节未读。
- **SSH 模式下 VM 配方的后续路径**（已部分核实）。`runtime-ssh.ts` 确认要求主机进入 `managed` 状态（即托管 orcad）才算连上，见 6.1 表格。注意配方指南 `references/ssh-host.md` 第 7 行仍写“经 SSH relay 连接”，是旧措辞，与代码不符。`provisioned-root` 检出模式只看到了名字。
- **Multipass 插件配方与 `orca.yaml` 配方契约的差异**。插件的 `create` 不输出结果 JSON，插件配方由谁补齐连接信息（是否由 Orca 自己对 `$ORCA_VM_NAME` 做后续引导）没有读到。
- **激活事务细节**。`src/main/managed-server/activation`（约 35 个文件）只读了入口与注释，回滚时 profile 状态快照的比较规则、跨协议版本的 daemon 交接没有展开。
- **`terminal.subscribe` 的快照与增量格式**、终端多路复用的二进制帧格式未读；“重连后先快照再续流”的依据是手机 README 的排障描述，不是服务端实现。
- **Electron 形态与 orcad 形态的 `orca serve` 选择逻辑**（已核实主干，见 3.1）。未展开的是 AppImage 内置 Node 的复用、原生预检的具体检查项，以及“orcad 不能服务 SSH target”这一限制与 `HostAuthority` 嵌套 SSH（`nested:<env>/<target>`）之间的关系（推断：嵌套 SSH 目前只在 Electron 形态的 server 上可用）。
- **`src/main/network`** 只按文件名归类，未验证其中是否有与远端运行时直接相关的逻辑。
- **legacy relay 的 `managedServer.kind === 'relay'` 分支**在 host 合并规则里仍被读取（[managed-orcad-execution-host.ts:54](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/execution-host/managed-orcad-execution-host.ts#L54)）。已确认该状态的原因枚举与 `bridged` 标记（见 2.8），但各原因的具体触发点（如 `source_changed`、`deferred`）未逐一追踪。
- **Windows 作为 SSH 远端**的路径（PowerShell 方言、`node.exe` 布局、breakaway 启动）存在大量专门代码，本页未覆盖。
- **直连 SSH 的 `ssh:` host 是否还有不经 orcad 的执行路径**（已核实，见 2.8）：主进程的 git 与文件系统分派对 `ssh:` 一律不服务（终端分派未单独核对）；唯一面向用户的例外是迁移受阻主机上的 `plain-ssh-terminal`。仍未读的是其渲染层入口（`OpenPlainSshTerminalButton.tsx`）的展示条件，以及端口转发、外部编辑器两类客户端侧 SSH 功能。
