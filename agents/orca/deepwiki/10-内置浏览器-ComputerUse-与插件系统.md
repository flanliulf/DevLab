# 内置浏览器、Computer Use 与插件系统

> 基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。源码引用均指向该 tag；标注“（推断）”的内容没有直接源码证据。

**结论先行（Key Takeaways）**

1. **内置浏览器的 tab 是 `<webview>` guest，不是 WebContentsView。** 主窗口开启 `webviewTag`，所有 guest 的挂载都要经过主进程 `will-attach-webview` 的白名单（partition + 主进程签发的一次性 marker），渲染进程拿不到 preload / Node 权限。无窗口的 `orca serve` 则换成隐藏的 offscreen `BrowserWindow`，两种后端共用同一个 `BrowserManager`。
2. **agent 驱动浏览器 = `orca browser` CLI → runtime RPC → 主进程 `AgentBrowserBridge` → 每条命令 spawn 一次上游 `agent-browser` 二进制 → 每个 tab 一个带 token 的本地 CDP WebSocket 代理 → `webContents.debugger`。** Orca 没有自己实现 snapshot / ref，而是把 Electron guest 伪装成一个“可被 agent-browser 连接的 Chrome”，并在代理层改写十来个在 guest 里会出问题的 CDP 方法。
3. **Computer Use 是三层进程：主进程 → fork 出的 `computer-sidecar.js`（Node）→ 平台 provider。** macOS 的 provider 是独立签名的 `Orca Computer Use.app`（bundle id `com.stablyai.orca.computer-use`），通过 `responsibility_spawnattrs_setdisclaim` 重新 exec 自己，让 TCC 把辅助功能 / 屏幕录制权限记在 helper 自己名下，而不是记在 Orca.app 或启动它的终端上。Linux / Windows 则是桌面脚本 provider：Linux 每次调用一次性运行 Python（AT-SPI）脚本，Windows 常驻一个 PowerShell（UIAutomation）进程。
4. **模拟器是“后端接口 + 外部 helper”：** iOS 借 `serve-sim`（MJPEG 流 + WebSocket 触控帧 + `/ax` 无障碍树），Android 借 adb + scrcpy server（H.264 + 控制通道）+ uiautomator dump，由 `EmulatorBridge` 统一成 `orca emulator` 的一套命令。
5. **插件系统按“权限从低到高”分四档执行画像：`data` → `declarative` → `sandboxed-ui` → `trusted-worker`。** 前两档不跑代码；UI 跑在“每插件一个 partition 的 `<webview>` guest”里并在 session 层断网（桌面端默认开启；web 客户端与关闭开关时退回 srcdoc iframe + CSP）；worker 是一个 `ELECTRON_RUN_AS_NODE` 的独立 Node 进程，**并非沙箱**，约束它的是环境变量白名单 + host API 能力闸门 + 用户对“确切字节”的同意。
6. **三个子系统共用同一种“给 agent 的接口形态”：CLI 命令 + 随版本分发的 skill 指南。** skill 文件本身只是“发现桩”，真正的用法由 `orca skills get <name>` / `agent-browser skills get core` 从当前二进制里取，避免 skill 文档与二进制版本漂移。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/main/window/security/main-window-webview-security.ts` | 主窗口 `will-attach-webview` 白名单：浏览器页、文档预览、扩展页、插件 frame 的统一准入 |
| `src/main/browser/guest-lifecycle/` | guest 生命周期：挂载 marker、内存回收（idle discard）、弹窗、DevTools dock |
| `src/main/browser/backends/offscreen-browser-backend.ts` | 无窗口后端：隐藏 offscreen BrowserWindow 承载页面 |
| `src/main/browser/sessions/`、`src/main/browser/routing/partitions/` | 浏览器 profile → Electron partition 的映射与策略安装 |
| `src/main/browser/agent-browser/` | `AgentBrowserBridge`：命令队列、会话生命周期、spawn `agent-browser`、结果翻译 |
| `src/main/browser/cdp/transport/cdp-ws-proxy.ts` | 每 tab 一个的本地 CDP WebSocket 代理（token + loopback 校验 + 方法改写） |
| `src/main/browser/extensions/` | Chrome 扩展支持：安装（CRX / Web Store）、`chrome.*` API 宿主、native messaging |
| `src/main/browser-passwords/` | 密码库与从 Chromium `Login Data` 导入 |
| `src/cli/browser/`、`src/main/runtime/rpc/methods/browser/` | `orca browser ...` CLI 处理器与对应 runtime RPC 方法 |
| `src/main/computer/` | Computer Use：sidecar 客户端、provider 选择、macOS helper 传输、桌面脚本宿主 |
| `native/computer-use-macos/` | Swift helper：AX 树、窗口截图（默认 CGWindowList，可选 ScreenCaptureKit）、CGEvent 输入、TCC 归属处理 |
| `config/scripts/native-build/macos/build-computer-macos.mjs` | 构建并签名 `Orca Computer Use.app`（写 Info.plist、bundle id） |
| `native/computer-use-linux/runtime.py`、`native/computer-use-windows/runtime.ps1` | Linux（AT-SPI）/ Windows（UIAutomation）provider 脚本 |
| `src/main/emulator/` | `EmulatorBridge` + iOS / Android 后端、serve-sim 与 scrcpy 适配 |
| `src/shared/plugins/` | 插件 manifest schema、执行画像、能力、同意指纹、线协议（Electron 无关） |
| `src/main/plugins/` | 发现、安装、marketplace、worker 监管、frame 隔离、hooks |
| `src/preload/plugin-frame-guest.ts` | 插件 guest 的 preload：一次性 transport + 用户手势标记 |
| `docs/reference/plugin-*.md` | 10 篇插件参考（manifest / host API / catalog 为 schema 生成） |
| `skills/orca-cli`、`skills/orca-computer-use`、`skills/orca-emulator*` | 分发给 agent 的 skill 发现桩 |

---

## A. 给 agent 的“眼和手”

### 1. 内置浏览器

#### 1.1 页面用什么承载

主窗口的 `webPreferences` 同时开了 `sandbox: true` 和 `webviewTag: true`（[src/main/window/createMainWindow.ts:168](https://github.com/stablyai/orca/blob/v1.4.301/src/main/window/createMainWindow.ts#L168)），浏览器 tab 就是渲染进程里的 `<webview>`。`WebContentsView` 只出现在外围：DevTools dock 与弹窗的 origin bar（[src/main/browser/guest-lifecycle/devtools/browser-guest-devtools-dock.ts:252](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/guest-lifecycle/devtools/browser-guest-devtools-dock.ts#L252)、[src/main/browser/guest-lifecycle/popups/presentation/popup-origin-bar-window.ts:141](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/guest-lifecycle/popups/presentation/popup-origin-bar-window.ts#L141)）；扩展 popup 则是一个以主窗口为 parent 的独立 `BrowserWindow`（[src/main/browser/extensions/actions/browser-extension-popup-host.ts:116](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/actions/browser-extension-popup-host.ts#L116)）。

后端抽象很薄，注释直接说明了两种形态（[src/main/browser/browser-backend.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/browser-backend.ts#L1)）：

```ts
// Renderer webviews and headless offscreen pages share BrowserManager; creation and teardown differ.
export type BrowserBackend = {
  createTab(params: BrowserBackendCreateTab): Promise<{ browserPageId: string }>
  closeTab(browserPageId: string): Promise<void>
  setTabProfile(browserPageId: string, profileId: string): Promise<void>
  ownsTab(browserPageId: string): boolean
  pageIdsInProfile?(profileId: string): string[]
  destroyAll?(): void | Promise<void>
}
```

`orca serve` 没有渲染进程，`OffscreenBrowserBackend` 为每个页面开一个 `show: false, offscreen: true` 的 `BrowserWindow`，复用桌面端 profile 的 partition，并立刻 `stopPainting()`——截图与 screencast 直接从 compositor 取，不需要把每帧都送回主进程（[src/main/browser/backends/offscreen-browser-backend.ts:93](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/backends/offscreen-browser-backend.ts#L93)、[L112-L114](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/backends/offscreen-browser-backend.ts#L112-L114)）。无头 Linux 需要 Xvfb，因为 Electron `--headless` 会崩（[L32-L33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/backends/offscreen-browser-backend.ts#L32-L33)）。

#### 1.2 挂载准入：渲染进程不可信

`<webview>` 的经典风险是渲染进程被攻破后可以自己造一个带 preload 的 guest。Orca 的做法是把所有决定权收回主进程：

- 渲染进程先向主进程申请挂载，主进程登记 `pageId / rendererId / partition`，返回一个 `data:text/html,orca-browser-attach-<uuid>` 形式的 marker 作为 `src`（[src/main/browser/guest-lifecycle/browser-page-attach.ts:32](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/guest-lifecycle/browser-page-attach.ts#L32)、[L35-L90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/guest-lifecycle/browser-page-attach.ts#L35-L90)）。
- `will-attach-webview` 时校验 marker 对应的 renderer、partition、token 全部一致且未被消费过，否则 `preventDefault`（[browser-page-attach.ts:92-L122](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/guest-lifecycle/browser-page-attach.ts#L92-L122)）。
- 统一白名单：`src` 与 partition 必须同时落在允许集合里（profile partition、route partition、本地 SSH partition、文档预览、扩展页、侧边栏面板），并且删掉渲染进程传来的 `preload`，换成主进程钉死的 `browser-guest-preload.js`（文档预览用专用 preload），同时清掉 `preloadURL` 与 `additionalArguments`（[src/main/window/security/main-window-webview-security.ts:132](https://github.com/stablyai/orca/blob/v1.4.301/src/main/window/security/main-window-webview-security.ts#L132)、[L186-L205](https://github.com/stablyai/orca/blob/v1.4.301/src/main/window/security/main-window-webview-security.ts#L186-L205)）。

真实 URL 并不出现在 `src` 里，而是主进程在 guest 创建后自己发起导航——这样主进程一定“先于页面”认识这个 guest，才能在任何脚本运行前装好策略。

#### 1.3 会话与 Cookie 隔离（Partitions）

隔离单位是 **浏览器 profile**，每个 profile 对应一个持久化 Electron partition：

| 概念 | 取值 | 来源 |
| --- | --- | --- |
| 默认 partition | `persist:orca-browser` | [src/shared/browser/browser-session-partition.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/browser/browser-session-partition.ts#L1) |
| 非默认 Orca profile 的默认 partition | `persist:orca-profile-<seg>-browser-default` | [src/shared/orca-profiles/orca-profiles.ts:335-L340](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orca-profiles/orca-profiles.ts#L335-L340) |
| profile 的 scope | `'default' \| 'isolated' \| 'imported'` | [src/shared/browser/workspaces/browser-workspace-types.ts:141](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/browser/workspaces/browser-workspace-types.ts#L141) |
| 新 tab 用哪个 profile | `'shared' \| 'repo' \| 'worktree'`，后两者由 Orca 托管，随 owner 删除 | [src/shared/browser/profiles/browser-profile-scope.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/browser/profiles/browser-profile-scope.ts#L6) |
| 兜底 | `persist:orca-browser-unminted-<id>`：主进程永不放行的 partition，profile 被删后 tab “无处可加载” | [browser-profile-scope.ts:35-L38](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/browser/profiles/browser-profile-scope.ts#L35-L38) |

`BrowserSessionRegistry` 既是 profile 表，也是 `will-attach-webview` 的 partition 白名单来源（[src/main/browser/sessions/profiles/browser-session-registry.ts:53](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/sessions/profiles/browser-session-registry.ts#L53)）。每个 partition 首次使用时统一安装 UA、代理、下载、权限、证书策略（[src/main/browser/sessions/partition-policies/browser-session-partition-policies.ts:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/sessions/partition-policies/browser-session-partition-policies.ts#L67)）。

对多 agent 工作台的意义：**“每个 worktree 一个 cookie jar”是一等配置**（`scope: 'worktree'`），并行 agent 各自登录不同账号互不污染；而 `imported` profile 允许把用户真实浏览器的登录态搬进来。

#### 1.4 浏览器扩展与密码

- **扩展**：整体是一个可热切换的开关，关闭时连启动依赖图都不加载（[src/main/browser/extensions/browser-extension-support.ts:3-L13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/browser-extension-support.ts#L3-L13)、[L25-L36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/browser-extension-support.ts#L25-L36)）。加载走 Electron 的 `session.extensions.loadExtension`（[src/main/browser/extensions/profile-sessions/browser-extension-session-load.ts:64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/profile-sessions/browser-extension-session-load.ts#L64)），按 profile 懒启动：profile 有页面时才挂扩展（[browser-session-registry.ts:121-L136](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/sessions/profiles/browser-session-registry.ts#L121-L136)）。Electron 原生只实现了很少的 `chrome.*`，Orca 在 `src/main/browser/extensions/api/` 下自己补了 `tabs / windows / scripting / storage.sync / declarativeNetRequest / sidePanel / nativeMessaging / webRequest` 等命名空间（主进程共 21 个 `register*Namespace` 调用，[src/main/browser/extensions/register-browser-extension-namespaces.ts:24-L46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/register-browser-extension-namespaces.ts#L24-L46)），经 `ipcMain` 通道由主进程应答（[src/main/browser/extensions/api-runtime/browser-extension-api-host.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/extensions/api-runtime/browser-extension-api-host.ts#L1)）。`installation/` 与 `web-store/` 两个目录分别处理 CRX 解包与 Chrome Web Store 下载 / 更新（按文件名判断，细节未读）。
- **密码**：导入直接读 Chromium 的 `Login Data` / `Login Data For Account` SQLite（`node:sqlite`），复用 cookie 导入的解密密钥逻辑（[src/main/browser-passwords/browser-password-chromium-import.ts:19-L20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser-passwords/browser-password-chromium-import.ts#L19-L20)）。本地库的设计是“索引整体密封、每条密码单独密封”，填充或查看一次只解封一条，密封交给宿主的 SecretStore（[src/main/browser-passwords/browser-password-vault-file.ts:5-L8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser-passwords/browser-password-vault-file.ts#L5-L8)）。另外，CDP 通道对 `Accessibility.getFullAXTree / getPartialAXTree / queryAXTree` 等 5 个方法的返回值做后处理，把密码输入框的值替换成 8 个 `•`，agent 拿到的无障碍树里看不到明文密码（[src/main/browser/cdp/snapshots/password-ax-mask.ts:4-L12](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/snapshots/password-ax-mask.ts#L4-L12)、[src/main/browser/cdp/debugger/cdp-debugger-channel.ts:142](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/debugger/cdp-debugger-channel.ts#L142)）。

#### 1.5 agent 如何驱动：完整链路

```mermaid
flowchart LR
  A["agent 进程<br/>Claude Code / Codex 等"] -->|"shell: orca browser click"| B["orca CLI<br/>src/cli/browser"]
  B -->|"runtime RPC<br/>browser.click"| C["主进程 RPC 方法<br/>rpc/methods/browser"]
  C --> D["AgentBrowserBridge<br/>按 tab 排队"]
  D -->|"execFile 每命令一次<br/>env AGENT_BROWSER_CDP"| E["agent-browser 二进制<br/>上游 Rust CLI + 其 daemon"]
  E -->|"ws://127.0.0.1:port/token"| F["CdpWsProxy<br/>每 tab 一个"]
  F -->|"webContents.debugger<br/>sendCommand"| G["webview guest<br/>或 offscreen 窗口"]
  F -. "改写 Input / Screenshot / Navigate 等" .-> G
  D -. "少数命令绕过二进制<br/>直接发 CDP" .-> G
```

逐层说明：

**(1) CLI 层。** `orca browser` 按功能分 10 个懒加载的 handler 组（nav / interact / tab / profile / cookie / capture / env / storage / identity / extension，[src/cli/browser/browser-handler-groups.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/browser/browser-handler-groups.ts#L4)）。每个处理器只做三件事：解析 flag、解析目标、`client.call('browser.xxx')`（[src/cli/browser/browser-interact.ts:78-L82](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/browser/browser-interact.ts#L78-L82)）。目标解析有两处值得注意的防呆：

- `--expect-url` 是乐观锁：先查 runtime 是否具备该 capability，旧 runtime 会丢弃未知参数从而“无保护地执行”，所以 CLI 宁可拒发（[src/cli/browser/browser-command-target.ts:39-L60](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/browser/browser-command-target.ts#L39-L60)）。
- 没有 workspace 上下文的 chat agent 不允许发“无目标”命令，否则会落到用户正在看的 tab 上（[browser-command-target.ts:62-L80](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/browser/browser-command-target.ts#L62-L80)）。

**(2) Bridge 层。** RPC 方法（[src/main/runtime/rpc/methods/browser/browser-core.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/browser/browser-core.ts#L43)）转给 `AgentBrowserBridge`。它为每个 tab 维护一个 agent-browser session（名字 `orca-tab-<browserPageId>`，[agent-browser-session-name.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/session-lifecycle/agent-browser-session-name.ts#L1)），状态如下（[agent-browser-session-state.ts:4-L22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/session-lifecycle/agent-browser-session-state.ts#L4-L22)）：

```ts
export type SessionState = {
  proxy: CdpWsProxy
  cdpEndpoint: string
  initialized: boolean
  consecutiveTimeouts: number
  activeInterceptPatterns: string[]   // 会话重启后要恢复的网络拦截
  activeCapture: boolean
  lastCommandAt: number               // 用于判断 daemon 是否已空闲退出
  webContentsId: number               // 排队后重新校验 tab 是否还在
  activeProcess: ChildProcess | null
  hasDeltaBaseline?: boolean          // snapshot --delta 的基线在 daemon 里
  scopedToChildFrame?: boolean
}
```

命令先进队列（tab 切换也排在针对当前 tab 的命令之后，[agent-browser-bridge-queue.ts:26-L33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/command-queue/agent-browser-bridge-queue.ts#L26-L33)），出队时再做一轮准入：是否正在关停、是否 agent 调用且团队策略禁用浏览器（[agent-browser-bridge-execution.ts:76-L83](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-bridge-execution.ts#L76-L83)）。

**(3) agent-browser 二进制。** 它是 npm 依赖 `agent-browser ~0.43.0`（[package.json:326](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L326)），打包时把平台二进制拷成 `Resources/agent-browser-<platform>-<arch>`，并把它的 `skills/agent-browser` 与 `skill-data` 一起拷进 Resources（[config/electron-builder.config.cjs:175-L178](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L175-L178)、[L944-L945](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L944-L945)）；运行时按“Resources → node_modules → PATH”顺序查找（[agent-browser-binary.ts:12-L34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-binary.ts#L12-L34)）。每条命令都是一次 `execFile(agent-browser, ...)`（该 CLI 再连到按 session 常驻的上游 daemon），单次超时 90 秒（高于上游导航 30 秒 / 等待 25 秒），连续 3 次超时即回收该 session 的 daemon（[agent-browser-bridge-raw-process.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-bridge-raw-process.ts#L23)、[L117-L120](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-bridge-raw-process.ts#L117-L120)）。

调用方式有三个细节（[agent-browser-bridge-execution.ts:164-L190](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-bridge-execution.ts#L164-L190)）：

- **每次调用都通过环境变量 `AGENT_BROWSER_CDP` 钉死 CDP 端点。** 否则 daemon 重启后可能自己去启动一个 Chrome；放 env 而不放 argv 是因为端点里带 token，而 argv 对同机其他用户可见。
- **默认走 `batch --json` + stdin。** agent-browser 会在 argv 任意位置解析全局选项且没有 `--`，用户值放 argv 会被当成选项；`batch` 从 stdin 读命令则不做这种扫描（[agent-browser-batch-command.ts:2-L4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/protocol/agent-browser-batch-command.ts#L2-L4)）。
- 额外环境：`AGENT_BROWSER_NO_AUTO_DIALOG=1`（对话框由 Orca 处理）、`AGENT_BROWSER_NO_VERSION_CHECK=1`、daemon 空闲超时 10 分钟、`0700` 的独立 socket 目录（[agent-browser-process-environment.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-process-environment.ts#L10)、[L45](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-process-environment.ts#L45)）。

**(4) CDP 代理。** 这是整条链路的核心适配层。Orca 不开 `--remote-debugging-port`，而是为每个 tab 起一个只监听 `127.0.0.1:0` 的 HTTP + WebSocket 服务（[cdp-ws-proxy.ts:147](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L147)），端点形如 `ws://127.0.0.1:<port>/<64 hex token>`（[L29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L29)、[L182-L184](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L182-L184)）。准入规则：带 `Origin` 头的一律 403（挡网页）、`Host` 必须是 loopback（挡 DNS rebinding）、路径首段用 `timingSafeEqual` 比对 token（挡同机其他进程）（[cdp-loopback-request-guard.ts:4-L11](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-loopback-request-guard.ts#L4-L11)、[L17-L30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-loopback-request-guard.ts#L17-L30)）。

代理的后端是 `webContents.debugger.attach('1.3')`，并开启 `Target.setAutoAttach { flatten: true }` 以覆盖跨进程 iframe（[cdp-debugger-lifecycle.ts:35-L65](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/debugger/cdp-debugger-lifecycle.ts#L35-L65)）。大部分方法原样转发，但下列方法被改写（[cdp-ws-proxy.ts:206-L322](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L206-L322)）：

| CDP 方法 | 代理的处理 | 原因（源码注释） |
| --- | --- | --- |
| `Page.bringToFront` / `Target.activateTarget` | 直接回成功，不执行 | 不抢用户键盘焦点（[L240-L244](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L240-L244)） |
| `Page.captureScreenshot` | 走专用截图路径 | guest 上原生 CDP 截图可能挂住（[L264-L268](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L264-L268)） |
| `Page.printToPDF` | 换成 Electron 原生 printToPDF | guest 不支持 CDP 打印（[L269-L273](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L269-L273)） |
| `Input.*`（根 session） | 走 guest 输入路由 + 焦点保护 + agent 光标 | 根 session 的输入需要 guest 路由（[L292-L298](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L292-L298)） |
| `Page.navigate` / `Page.reload` | 原生导航并补发生命周期事件 | 进程切换会丢订阅，agent-browser 靠它判断 network idle（[L299-L308](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L299-L308)） |
| `Target.setAutoAttach` | 强制 `waitForDebuggerOnStart: false` | debugger 比客户端活得久，没人来恢复被暂停的 worker（[L309-L314](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L309-L314)） |
| `Accessibility.*`（5 个取树方法） | 原样转发，但回包里的密码字段值替换为掩码 | 不让 agent 读到明文密码（[cdp-debugger-channel.ts:142](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/debugger/cdp-debugger-channel.ts#L142)） |

此外 `DOM.focus`（焦点重放）、`DOM.resolveNode`（驱动 agent 光标指向）、`IO.read / IO.close`（PDF 等流句柄）也有专门分支；并且每条消息进入前都先调用 `assertRemoteCliPageAccess`，已被撤销的远端 helper 连读操作也会被拒（[cdp-ws-proxy.ts:223-L233](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/cdp/transport/cdp-ws-proxy.ts#L223-L233)）。

**(5) snapshot / ref 交互模型。** 模型来自 agent-browser：`snapshot` 返回无障碍树文本，可交互节点带 `@eN` 紧凑引用，后续 `click @e3` / `fill @e5` 用 ref 定位（上游 skill 的自述，见本机 `/Applications/Orca.app/Contents/Resources/skills/agent-browser/SKILL.md`）。Orca 在其上加了三件事（[agent-browser-bridge-core-commands.ts:34-L89](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/commands/agent-browser-bridge-core-commands.ts#L34-L89)）：

1. 快照期间监听 `did-navigate`，若文档已换则跳过后续增强，避免把旧树的 ref 贴到新页面上；
2. 用 DOM 兜底脚本补上 AX 树里漏掉的可交互元素（`enrichSnapshotWithDomInteractiveFallback`）；
3. 结果里附带 `browserPageId / url / title / passkeyRequest`，并记录“哪个页面刚铸造过 ref”（[agent-browser-bridge-execution.ts:135-L140](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/helper-process/agent-browser-bridge-execution.ts#L135-L140)）。

并非所有命令都经过二进制：`cookieDelete`、`setViewport` 等直接发 CDP，因为 agent-browser 的对应命令语义不合适（例如 `cookies clear` 会无视过滤条件清空整个 jar，[agent-browser-bridge.ts:65-L74](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/agent-browser-bridge.ts#L65-L74)；没有 mobile viewport 标志，[L95-L108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/agent-browser-bridge.ts#L95-L108)）。另有 `browser.exec` 作为透传逃生口（[browser-core.ts:248](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/browser/browser-core.ts#L248)），其参数要过“不得离开当前页”的检查（`assertAgentBrowserPassthroughStaysOnPage`，[agent-browser-bridge.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/browser/agent-browser/agent-browser-bridge.ts#L17)）。

**(6) 捆绑 skill 与二进制的关系。** `Resources/skills/agent-browser/SKILL.md` 是上游包自带的发现桩，声明“用法请运行 `agent-browser skills get core`”；二进制通过向上查找最近的 `skills/` 目录定位版本匹配的 `skill-data`（[electron-builder.config.cjs:175](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L175)）。但 **Orca 让 agent 用的入口是 `orca browser`，不是裸 `agent-browser`**：`skills/orca-cli/SKILL.md` 把内置浏览器归到 orca CLI 名下（[skills/orca-cli/SKILL.md:5](https://github.com/stablyai/orca/blob/v1.4.301/skills/orca-cli/SKILL.md#L5)）。捆绑上游 skill 的直接用途推断是为 `browser exec` 透传与二进制自身的 `skills get` 提供数据（推断）。

### 2. Computer Use

#### 2.1 进程结构

```mermaid
flowchart TB
  subgraph APP["Orca.app 主进程"]
    RPC["runtime RPC<br/>computer.click 等"] --> SC["sidecar-client<br/>团队策略 + 参数校验"]
  end
  SC -->|"child_process.fork + IPC<br/>60s 超时"| SIDE["computer-sidecar.js<br/>Node 进程<br/>provider 选择 + 树 diff 基线"]
  SIDE -->|darwin| MAC["MacOSNativeProviderClient"]
  SIDE -->|"linux / win32"| DS["DesktopScriptProviderClient"]
  MAC -->|"spawn detached<br/>--agent sock --token-file"| HELPER["Orca Computer Use.app<br/>com.stablyai.orca.computer-use"]
  MAC <-->|"unix socket<br/>换行分隔 JSON + token"| HELPER
  HELPER -->|"re-exec + disclaim"| HELPER
  HELPER --> AX["AXUIElement 读树 / 执行动作"]
  HELPER --> CAP["按窗口截图<br/>默认 CGWindowList，可选 SCK"]
  HELPER --> EV["CGEvent.postToPid 后台输入"]
  DS -->|"每次调用一次性 spawn"| PY["runtime.py<br/>AT-SPI + xdotool"]
  DS -->|"常驻子进程"| PS["runtime.ps1<br/>UIAutomation + SendInput"]
```

- **第一跳：fork sidecar。** 主进程用 `fork` 起 `computer-sidecar.js`，stdio 带 IPC，请求超时 60 秒，超时后整个 sidecar 被关停、下次调用重新 fork（[src/main/computer/sidecar-transport/sidecar-client.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L26)、[L60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L60)、[L171-L176](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L171-L176)、[L222-L232](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L222-L232)）。sidecar 是一个纯消息循环：`process.on('message')` → `dispatch(method)` → provider（[src/main/computer/computer-sidecar.ts:28-L44](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/computer-sidecar.ts#L28-L44)、[L46-L110](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/computer-sidecar.ts#L46-L110)）。该文件也被打包到 `orcad`（远端守护进程）旁边，所以同一套代码能在服务器上跑（[sidecar-client.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L25)）。
- **provider 选择：** darwin 优先原生 helper，否则退到桌面脚本 provider（[src/main/computer/computer-provider-lifecycle.ts:30-L49](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/computer-provider-lifecycle.ts#L30-L49)）。
- **`getAppState` 与所有动作都经过 `treeBaselines.apply`**，即结果里返回的是相对上次快照的树 diff，而不是每次整棵树（[computer-sidecar.ts:68-L103](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/computer-sidecar.ts#L68-L103)、[L112-L120](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/computer-sidecar.ts#L112-L120)）。

#### 2.2 macOS 为什么要独立 .app

macOS 的辅助功能（Accessibility）与屏幕录制权限由 TCC 按“责任进程”的代码签名身份记账。如果 helper 只是 Orca.app 的子进程，权限会记到 Orca.app；如果 Orca 是从终端或另一个 app 启动的，还可能记到更上游的进程上。仓库里 `docs/agents-md-refs/macos-daemon-tcc-attribution.md` 记录了终端 daemon 在同类问题上的教训：TCC 按 designated requirement 记授权，更新替换 app 路径期间首次访问受保护资源的子进程会被拒，且拒绝会持续（[docs/agents-md-refs/macos-daemon-tcc-attribution.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/agents-md-refs/macos-daemon-tcc-attribution.md)）。

两处的解法方向相反，值得对比：

| | 终端 daemon（`Orca Agents.app`） | Computer Use helper（`Orca Computer Use.app`） |
| --- | --- | --- |
| bundle id | 与 Orca.app 相同（`com.stablyai.orca`），**继承**已有授权（含 Full Disk Access） | 独立（`com.stablyai.orca.computer-use`），成为**单独的** TCC 客户端 |
| 目的 | 不让用户重新授权 | 让系统设置里出现一个名字明确的条目，授权范围只限 computer use |
| 证据 | 上述文档 “Why the helper is `com.stablyai.orca`” 一节 | 构建脚本默认 bundle id（[config/scripts/native-build/macos/build-computer-macos.mjs:18](https://github.com/stablyai/orca/blob/v1.4.301/config/scripts/native-build/macos/build-computer-macos.mjs#L18)），打包时作为 `Orca Computer Use.app` 拷进 Resources（[config/electron-builder.config.cjs:948](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L948)）；本机 Info.plist 另有 `LSUIElement` 与两条 UsageDescription |

helper 的实现要点：

- **直接 spawn 可执行文件，不走 LaunchServices。** 注释写明是为了不让 TCC 把 LaunchServices 的活动记到 Orca.app 上（[src/main/computer/macos-native/macos-native-provider-transport.ts:107-L108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/macos-native/macos-native-provider-transport.ts#L107-L108)）。socket 放在 `0700` 的临时目录里，token 写进 `0600` 文件、连接成功后立即删除（[L101-L119](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/macos-native/macos-native-provider-transport.ts#L101-L119)）。
- **responsibility disclaim。** helper 用 `dlsym` 找到私有符号 `responsibility_spawnattrs_setdisclaim`，以 `POSIX_SPAWN_SETEXEC` 原地重新 exec 自己，使自己成为“自我负责”的进程，同时 PID 不变，Orca 仍然持有它（[native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift:5695-L5721](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L5695-L5721)）。是否 disclaim 有条件：dev 构建总是（sidecar 会追加 `--self-responsible`，[macos-native-provider-transport.ts:148-L151](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/macos-native/macos-native-provider-transport.ts#L148-L151)）；打包构建只在“屏幕未锁且父进程名下尚无辅助功能授权”时；`--permission-status` 模式则强制 disclaim（[main.swift:5679-L5692](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L5679-L5692)、[L5884-L5886](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L5884-L5886)）。

```swift
setenv(selfResponsibleMarker, "1", 1)
var attributes: posix_spawnattr_t?
posix_spawnattr_init(&attributes)
// SETEXEC replaces this image in place, so the PID Orca owns stays the helper's PID.
posix_spawnattr_setflags(&attributes, Int16(POSIX_SPAWN_SETEXEC))
_ = api.setDisclaim(&attributes, true)
let executable = Bundle.main.executablePath ?? CommandLine.arguments[0]
let status = posix_spawn(nil, executable, nil, &attributes, CommandLine.unsafeArgv, environ)
```

- **反向认证：helper 也验证来连它的是谁。** 对端命令行必须包含 `computer-sidecar.js` 路径；release 签名（hardened runtime）下还要用 `LOCAL_PEERTOKEN` 取 audit token 做 SecCode 校验，要求同一 Team ID；dev 构建退化为 bundle id 匹配（[main.swift:5537-L5558](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L5537-L5558)、[TrustedOrcaApplication.swift:14-L30](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOSCore/TrustedOrcaApplication.swift#L14-L30)）。否则任何本地进程都能借这个已获辅助功能权限的 helper 控制桌面。
- **入口模式**只有 `--agent`、`--permissions`、`--permission <kind>`、`--permission-status`；裸启动直接报错退出（[main.swift:5856-L5889](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L5856-L5889)）。

#### 2.3 截图与输入注入

| 能力 | macOS | Linux | Windows |
| --- | --- | --- | --- |
| 读界面树 | `AXUIElement*`（[main.swift:481](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L481)） | AT-SPI via `gi.repository.Atspi`（[runtime.py:30](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-linux/runtime.py#L30)） | `UIAutomationClient`（[runtime.ps1:16-L17](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-windows/runtime.ps1#L16-L17)） |
| 截图 | 按窗口截：默认 `CGWindowListCreateImage`；仅当环境变量 `ORCA_COMPUTER_USE_SCK_SCREENSHOTS=1` 且 macOS 14+ 时改走 ScreenCaptureKit（[main.swift:3821-L3833](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L3821-L3833)） | X11 / Wayland 分支（grim、KWin、portal，见 [runtime.py:41-L49](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-linux/runtime.py#L41-L49)） | `PrintWindow`，失败退到 `CopyFromScreen`（[runtime.ps1:190](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-windows/runtime.ps1#L190)、[L1658](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-windows/runtime.ps1#L1658)） |
| 输入 | 按元素点击时优先 AX 动作（`AXUIElementPerformAction`，[main.swift:1210](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L1210)），否则 `CGEvent.postToPid` 投递给目标进程而非全局事件流（[BackgroundInputTransport.swift:97](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOSCore/BackgroundInputTransport.swift#L97)） | AT-SPI 合成事件（`Atspi.generate_mouse_event / generate_keyboard_event`，[runtime.py:2189](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-linux/runtime.py#L2189)）与元素动作；xdotool 只用于 X11 下的组合键和带修饰键点击（[L1815-L1818](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-linux/runtime.py#L1815-L1818)）；Wayland 下坐标类合成输入直接拒绝，只保留按元素的 click / set-value / type-text（[L373-L377](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-linux/runtime.py#L373-L377)） | `SendInput`（[runtime.ps1:187](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-windows/runtime.ps1#L187)） |
| 权限检查 | `AXIsProcessTrusted` / `CGPreflightScreenCaptureAccess`（[main.swift:1934](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L1934)、[L1943](https://github.com/stablyai/orca/blob/v1.4.301/native/computer-use-macos/Sources/OrcaComputerUseMacOS/main.swift#L1943)） | — | — |

macOS 的 `postToPid` 是“后台操作、不抢前台”的基础：skill 描述里承诺的就是“不把窗口带到前台、不占用用户键鼠（在平台允许时）”（[skills/orca-computer-use/SKILL.md:1](https://github.com/stablyai/orca/blob/v1.4.301/skills/orca-computer-use/SKILL.md#L1)）。Windows provider 常驻一个 PowerShell 进程，理由是避免重复 `Add-Type` 编译和触发 EDR 的进程风暴（[src/main/computer/desktop-script/runtime-host/desktop-script-runtime-host.ts:47-L48](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/desktop-script/runtime-host/desktop-script-runtime-host.ts#L47-L48)）；Linux 没有常驻模式，每次调用一次性运行 `runtime.py`（[src/main/computer/desktop-script/desktop-script-provider-client.ts:293-L298](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/desktop-script/desktop-script-provider-client.ts#L293-L298)）。

#### 2.4 给 agent 的接口

helper 协议是换行分隔 JSON，方法集即能力面（[src/main/computer/macos-native/macos-native-provider-contract.ts:4-L19](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/macos-native/macos-native-provider-contract.ts#L4-L19)）：

```ts
export type NativeMethod =
  | 'handshake' | 'listApps' | 'launchApp' | 'listWindows' | 'getAppState'
  | 'click' | 'performSecondaryAction' | 'scroll' | 'drag'
  | 'typeText' | 'pressKey' | 'hotkey' | 'pasteText' | 'setValue' | 'terminate'
```

对 agent 暴露为 `orca computer list-apps / launch-app / list-windows / get-app-state / click / perform-secondary-action / scroll / drag / type-text / press-key / hotkey / paste-text / set-value / wait / permissions / capabilities`（[src/cli/computer/computer.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/computer/computer.ts)，RPC 侧见 [src/main/runtime/rpc/methods/computer/computer.ts:93](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/computer/computer.ts#L93)）。交互模型与浏览器同构：`get-app-state` 取“无障碍树 + 截图”，动作用树里的元素索引定位，动作返回树 diff。

护栏有两类：危险快捷键黑名单（macOS 上 Cmd+Q、Cmd+Ctrl+Q 锁屏、Cmd+Shift+Q 注销、Cmd+Opt+Esc、Cmd+Shift+Delete 清空废纸篓，设计移植自 vercel-labs/agent-desktop，[src/main/computer/action-contracts/computer-blocked-key-combos.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/action-contracts/computer-blocked-key-combos.ts#L4)、[L38-L44](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/action-contracts/computer-blocked-key-combos.ts#L38-L44)）；以及团队策略开关（`assertTeamAllowsComputerUse`，[sidecar-client.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/computer/sidecar-transport/sidecar-client.ts#L20)）。

### 3. 模拟器

`EmulatorBridge` 持有“每个 worktree 当前激活的设备会话”，具体设备操作全部下放给后端（[src/main/emulator/emulator-bridge.ts:24-L41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/emulator-bridge.ts#L24-L41)；分工注释见 [src/main/emulator/backends/emulator-backend.ts:45](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/backends/emulator-backend.ts#L45)）。后端接口包含设备发现、会话启停、`tap / gesture / type` 等输入，以及一张能力表：

| | iOS 后端 | Android 后端 |
| --- | --- | --- |
| 视频流 | `mjpeg`（[ios-emulator-backend.ts:42](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/backends/ios-emulator-backend.ts#L42)） | `h264`（[android-emulator-backend.ts:64](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/backends/android-emulator-backend.ts#L64)） |
| helper | npm 依赖 `serve-sim 0.1.47`（[package.json:256](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L256)） | adb + scrcpy server（钉死 v2.4，[scrcpy-server-deploy.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/android/scrcpy-server-deploy.ts#L3)；首次从 Genymobile 的 GitHub release 下载到 userData，[scrcpy-server-download.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/android/scrcpy-server-download.ts#L13)） |
| 触控 | 向 serve-sim 的 WebSocket 发编码后的触控帧（[emulator-gesture-sender.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/emulator-gesture-sender.ts#L13)） | scrcpy 控制通道（`scrcpy-control-protocol.ts`，未读） |
| 无障碍树 | HTTP GET `<stream>/ax`，像素坐标归一化到 0..1（[serve-sim-accessibility-tree.ts:8-L36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/serve-sim-accessibility-tree.ts#L8-L36)、[serve-sim-detached-session.ts:15-L20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/serve-sim-detached-session.ts#L15-L20)） | `uiautomator dump` 后解析 XML（[uiautomator-tree.ts:37](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/android/uiautomator-tree.ts#L37)） |
| install / launch / permissions / logcat | 均为 `false`（[ios-emulator-backend.ts:43-L49](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/backends/ios-emulator-backend.ts#L43-L49)） | 均为 `true`（[android-emulator-backend.ts:65-L70](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/backends/android-emulator-backend.ts#L65-L70)） |

iOS 侧一个有代表性的细节：serve-sim 会调用 `open -a Simulator` 把 Simulator.app 拉到前台，Orca 在 PATH 前面塞了一个 `open` shim，把这类调用改成 `open -gj`（后台、隐藏）（[src/main/emulator/serve-sim-execution.ts:12-L26](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/serve-sim-execution.ts#L12-L26)、[L58](https://github.com/stablyai/orca/blob/v1.4.301/src/main/emulator/serve-sim-execution.ts#L58)）。这与浏览器吞掉 `Page.bringToFront`、Computer Use 用 `postToPid` 是同一条原则：**agent 的操作不能打断正在用电脑的人**。

agent 接口是 `orca emulator list / devices / attach / tap / gesture / type / button / rotate / ax / exec / install / launch / permissions / logcat / kill / shutdown`（[src/cli/emulator/emulator.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/emulator/emulator.ts)），同样配 `skills/orca-emulator` 与 `skills/orca-emulator-android` 两个发现桩。同一路视频流也喂给 UI 里的模拟器面板，所以人和 agent 看到的是同一块屏幕（推断，依据 `emulator-pane-input-check.ts`、`paired-emulator-video-url.ts` 的命名）。

---

## B. 插件系统

### 4. Manifest 与执行画像

插件是一个根目录带 `orca-plugin.json` 的文件夹（通常是一个 Git 仓库），当前 `manifestVersion: 2`。安装身份是 `<publisher>.<id>`，publisher **不由作者声明**，而是像 Go module path 一样从来源推导：catalog 条目的 id、Git URL 的 owner，或本地目录的 `local`（[docs/reference/plugin-authoring.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-authoring.md)）。这直接消灭了“冒名 publisher”这类攻击面。

manifest 里最重要的字段是 `execution`，四档由低到高、高档包含低档（[src/shared/plugins/contributions/plugin-execution-profile.ts:10-L16](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/contributions/plugin-execution-profile.ts#L10-L16)、[L31-L36](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/contributions/plugin-execution-profile.ts#L31-L36)）。每个贡献点在一张策略表里标明“至少需要哪一档”和“是否把内容字节绑进同意”（[src/shared/plugins/contributions/plugin-contribution-points.ts:269-L299](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/contributions/plugin-contribution-points.ts#L269-L299)）：

| 执行画像 | 贡献点 | 是否跑插件代码 | 用户体验 |
| --- | --- | --- | --- |
| `data` | `themes`、`terminalThemes`、`iconThemes`、`fonts`、`syntaxes`、`languagePacks`、`newFiles` | 否 | 一键安装 |
| `declarative` | `commands`（映射到 Orca 内置 action）、`keybindings`、`vmRecipes`、`statusBarItems`、`mcpServers` | 否，但内容会在之后以用户或 agent 的权限被执行 | 启用前需审阅；`keybindings / vmRecipes / mcpServers` 的字节绑定进同意 |
| `sandboxed-ui` | `panels`、`customEditors`、`settings` | 是，在隔离 guest 里 | 审阅 + 能力授权 |
| `trusted-worker` | `main`、`events`、`hooks` | 是，独立 Node 进程 | 每个插件安装时单独批准，无全局开关（[docs/reference/plugin-authoring.md:58-L61](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-authoring.md#L58-L61)） |

预留但必须为空的贡献点：`agentHarnesses`、`skills`、`taskSources`、`connections`、`sidebarCards`，文档明确它们将来都是“声明式数据，由 Orca 渲染和强制”，而不是任意插件 UI（[docs/reference/plugin-manifest.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-manifest.md) 的 “Planned contribution points” 一节）。

版本策略是“严格 + 单一闸门”：manifest 出现任何未知 key 即拒绝加载；`engines.orca` 必须不低于所用每个字段 / 枚举值的 `Since`，由校验工具与 catalog CI 强制（同上文档 “Versions and compatibility”）。

### 5. 三种 UI 形态与一个 worker

| 形态 | manifest | 代码跑在哪 | UI 由谁画 |
| --- | --- | --- | --- |
| HTML 面板 / 自定义编辑器（isolated frame） | `panels[].ui: "html"`（默认）、`customEditors` | 每插件一个 partition 的 `<webview>` guest | 插件自己的 HTML / CSS |
| Components 面板（declarative UI） | `panels[].ui: "components"`，entry 是 `.tsx` 等模块 | **隐藏的** 同 partition guest，无可见 DOM | Orca 用自己的控件按组件树绘制 |
| srcdoc iframe（降级形态） | 同上 | 主窗口 session 内的 opaque-origin iframe | 仅用于浏览器客户端（`orca serve` 的 web 端）或关闭隔离开关时（开关默认开，`ORCA_PLUGIN_ISOLATED_FRAMES=0` 可关，[plugin-frame-isolation.ts:8-L24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/panels/guest-isolation/plugin-frame-isolation.ts#L8-L24)） |
| worker | `main` | `ELECTRON_RUN_AS_NODE` 子进程 | 无 UI，通过 `orca.panels.post` 与面板通信 |

Components 面板的写法类似 React 但没有 hooks，状态放在 `atom` 里，可声明 `persist: 'memory' | 'plugin' | 'workspace' | 'storage'`（最后一种与 worker 共享插件 storage，需要 `storage:own`）；props 只能是纯 JSON 或事件处理函数（[docs/reference/plugin-declarative-ui.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-declarative-ui.md)）。`.ts / .tsx` 入口不需要构建步骤：主进程在一个共享 worker 线程里用 sucrase 转译并按源码 sha256 缓存（[docs/reference/plugin-isolated-frames.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-isolated-frames.md) 的 “Source modules”）。

### 6. 运行时隔离结构

```mermaid
flowchart TB
  subgraph MAIN["Orca 主进程"]
    SVC["PluginService<br/>发现 / 安装 / 同意 / kill list"]
    GATE["能力闸门 gatePluginHostCall<br/>surface + capability + consent"]
    HOST["host API 绑定<br/>workspace / terminal / agent / storage"]
    PROTO["orca-plugin-frame 协议处理器<br/>内容哈希校验 + TSX 转译"]
    SVC --> GATE --> HOST
  end
  subgraph RENDER["主窗口渲染进程 sandbox"]
    FH["frame host<br/>信封校验 / 预算 / 手势复核"]
    DRAW["Components 渲染器<br/>用 Orca 控件画组件树"]
  end
  subgraph GUEST["每插件一个 partition: persist:orca-plugin-KEY"]
    G1["html 面板 guest<br/>webview sandbox 无 Node"]
    G2["components 隐藏 guest<br/>只产出组件树"]
    PRE["guest preload<br/>一次性 transport + 手势标记"]
  end
  subgraph WORKER["每插件一个 worker 进程"]
    W["plugin-host-entry.js<br/>ELECTRON_RUN_AS_NODE<br/>env 白名单 / execArgv 清空"]
  end
  NET["外部网络"]
  G1 -->|"sendToHost 信封 orca:1"| FH
  G2 -->|"ui 事件"| DRAW
  FH -->|IPC| GATE
  G1 -. "自有文件" .-> PROTO
  G1 -. "webRequest 取消 + 拒绝型代理" .-x NET
  W <-->|"fork IPC advanced 序列化<br/>req / res / event"| GATE
  W -->|"Node 能力不受限"| NET
```

#### 6.1 Frame guest：把“断网”做在 session 层

- **partition 与 origin。** key = `sha256("<publisher>.<id>")` 前 16 个 hex，partition 为 `persist:orca-plugin-<key>`，origin 为 `orca-plugin-frame://<key>/`（[src/shared/plugins/frames/plugin-frame-guest.ts:10-L11](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/frames/plugin-frame-guest.ts#L10-L11)、[L28-L39](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/frames/plugin-frame-guest.ts#L28-L39)）。一个插件 = 一个 session、一个渲染进程、一份存储。
- **准入。** 复用浏览器那套 `will-attach-webview`：plugin partition 走单独分支，`admitPluginFrameAttach` 不过就拒绝；通过后对 `webPreferences` 做**白名单式**清洗（先删除所有未列入继承名单的 key，再强制 `sandbox / contextIsolation / nodeIntegration:false / webviewTag:false / disablePopups`），并删掉渲染进程传来的 `preload` 与 `allowpopups`（[main-window-webview-security.ts:138-L147](https://github.com/stablyai/orca/blob/v1.4.301/src/main/window/security/main-window-webview-security.ts#L138-L147)、[L284-L321](https://github.com/stablyai/orca/blob/v1.4.301/src/main/window/security/main-window-webview-security.ts#L284-L321)）。
- **断网的两道闸。** `webRequest.onBeforeRequest` 取消一切非自有 origin 的请求；再 `setProxy` 钉一个“来一个连接就 destroy 一个”的本地代理，并用 `<-loopback>` 让回环地址也走代理——这样 webRequest 看不到的流量（preconnect、WebRTC TURN-over-TCP）也无处可去（[plugin-frame-session-policies.ts:10-L36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/panels/guest-isolation/plugin-frame-session-policies.ts#L10-L36)、[plugin-frame-guest-sessions.ts:121-L130](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/panels/guest-isolation/plugin-frame-guest-sessions.ts#L121-L130)）。权限请求全拒、设备选择器全取消、下载取消、拼写检查关闭（它会走网络下词典）。`<link rel="dns-prefetch">` 走系统解析器、绕过 webRequest 与代理，因此还通过 blink 设置关掉 guest 的 DNS 预取（[docs/reference/plugin-isolated-frames.md:35-L38](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-isolated-frames.md#L35-L38)）。
- **guest 级围栏。** `setWebRTCIPHandlingPolicy('disable_non_proxied_udp')`、禁止开窗、禁止导航出自有 origin、禁止嵌套 webview（[plugin-frame-guest-policies.ts:16-L29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/panels/guest-isolation/plugin-frame-guest-policies.ts#L16-L29)）。
- **桥。** guest preload 只交出一个一次性的 transport，消息经 `ipcRenderer.sendToHost` 发往宿主渲染进程，并在 **isolated world** 里读取 `navigator.userActivation` 一并带上，页面脚本无法伪造手势（[src/preload/plugin-frame-guest.ts:77-L86](https://github.com/stablyai/orca/blob/v1.4.301/src/preload/plugin-frame-guest.ts#L77-L86)）。`orca.shell.openExternal` 与 `orca.files.saveAs` 这两个“数据可以离开机器”的出口都要求真实手势，且首次打开某 host 时由 Orca 弹窗确认（文档 “Host APIs added for frames” 一节）。

文档对“为什么不用 srcdoc iframe + CSP”说得很直白：iframe 与主窗口共用 session，CSP 是唯一的网络屏障，DNS prefetch 和 WebRTC 仍能出网；而且 opaque origin 逼着作者内联所有资源。

#### 6.2 Worker：可信但受约束的 Node 进程

worker 由 `fork` 启动（[src/main/plugins/workers/parent-process/plugin-host-process.ts:53-L62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/workers/parent-process/plugin-host-process.ts#L53-L62)）：

```ts
const child: ChildProcess = fork(entryPath, [], {
  cwd: dirname(process.execPath),
  // Scrub shell-exported secrets; ELECTRON_RUN_AS_NODE runs the Electron binary as Node.
  env: pluginWorkerEnv(),
  // Parent inspector/loader flags must not execute inside third-party workers.
  execArgv: [],
  // Default JSON serialization rejects supported structured-clone payloads (BigInt, cycles, maps).
  serialization: 'advanced',
  stdio: ['ignore', 'pipe', 'pipe', 'ipc']
})
```

要点：

- **它不是沙箱。** 没有 Node permission model、没有容器；插件代码拥有完整 Node 能力（文件、网络、子进程）。名字 `trusted-worker` 是诚实的。真正的约束是：环境变量走白名单（只留 PATH / HOME / 区域 / 临时目录 / TLS 信任路径 / `SSH_AUTH_SOCK` 等“指针而非凭据”，shell 与 CI 里的 token 不会漏进去，[plugin-worker-env.ts:8-L52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/workers/parent-process/plugin-worker-env.ts#L8-L52)），以及访问 Orca 自身状态必须过 host API。
- **线协议**与 frame 共用同一个信封（`PLUGIN_PROTOCOL_VERSION = 1`，surface 为 `worker | panel | editor`，[src/shared/plugins/frames/plugin-protocol.ts:12-L15](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/frames/plugin-protocol.ts#L12-L15)）。host → worker 的请求有四种：`command.invoke`、`event.deliver`、`panel.request`、`hook.run`（[src/shared/plugins/workers/plugin-host-protocol.ts:32-L40](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/workers/plugin-host-protocol.ts#L32-L40)）。`init` 里下发的 `grantedCapabilities` 只用于 worker 侧提前拒绝，**主进程每次调用都会重新检查**（[L48](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/workers/plugin-host-protocol.ts#L48)）。
- **监管**：有容量上限的 worker 槽位池，按 FIFO 发放（[plugin-worker-slot-pool.ts:18-L19](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/workers/worker-supervision/plugin-worker-slot-pool.ts#L18-L19)）；spawn spec 包含 manifest 修订、已审阅内容哈希与授予的能力集，任何一项变化都会换掉旧进程（[plugin-worker-spawn-spec.ts:13-L24](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/workers/worker-admission/plugin-worker-spawn-spec.ts#L13-L24)）。默认参数：最多 5 个活跃 worker，超出的激活排队；空闲 5 分钟回收（每 60 秒扫一次）；启动就绪超时 10 秒、单次调用超时 30 秒；hooks / 状态栏这类常驻 worker 另有 16 个的软上限，不占活跃槽位（[src/shared/plugins/workers/plugin-host-protocol.ts:114-L125](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/workers/plugin-host-protocol.ts#L114-L125)、[plugin-worker-slot-pool.ts:108-L124](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/workers/worker-supervision/plugin-worker-slot-pool.ts#L108-L124)）。
- **hooks** 是插件介入 agent 行为的通道：`terminal.send`、`workspace.create.before/after`、`agent.launch.before`、`agent.prompt.before`、`agent.tool.before/after`、`editor.save.before`，每个 hook 可声明 `onError: 'pass' | 'deny'` 以决定故障时放行还是失败关闭（[docs/reference/plugin-manifest.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-manifest.md) 的 HookContribution）。

#### 6.3 能力闸门与同意

能力是一个封闭枚举，共 15 种（[src/shared/plugins/capabilities/plugin-capabilities.ts:16-L32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/capabilities/plugin-capabilities.ts#L16-L32)）：`workspace:read|write|create`、`agent:read|launch`、`terminal:send|read`、`notifications:show`、`storage:own`、`secrets:own`、`settings:own`、`appearance:write`、`automation:read|write`、`history:read`。同意弹窗里展示的文案与之一一对应，且注释要求“只描述宿主真正强制的东西”（[L77-L100](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/capabilities/plugin-capabilities.ts#L77-L100)）。

闸门是一个纯函数，桌面主进程、headless serve 和 relay 三条路径共用，避免安全决策在某条路径上漂移（[src/shared/plugins/capabilities/plugin-capability-gate.ts:9-L18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/capabilities/plugin-capability-gate.ts#L9-L18)）。判定顺序（[L39-L74](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/capabilities/plugin-capability-gate.ts#L39-L74)）：

1. 方法是否存在 → `unknown_method`
2. 是否为 proposed 方法且非开发插件 → `not_permitted`
3. 方法是否对当前 surface 开放（frame 能调的方法比 worker 少）→ `not_permitted`
4. 插件是否已启用且同意未过期（`grantedCapabilities === null`）→ `consent_required`
5. 是否具备方法要求的能力 → `capability_denied`

同意绑定的不只是能力列表。`canonicalizePluginConsent` 把能力集、执行画像、是否有 Node worker、可执行内容的哈希、声明式内容的哈希，以及“接管了哪些内置 action”（`commands[].replaces`）拼成指纹（[src/shared/plugins/approval/plugin-consent-fingerprint.ts:49-L70](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/approval/plugin-consent-fingerprint.ts#L49-L70)、[L72-L74](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/approval/plugin-consent-fingerprint.ts#L72-L74)）。后果是：凡是 `sandboxed-ui` 及以上，或带 `keybindings / vmRecipes / mcpServers` 的插件，**任何一个字节变化都需要重新审阅**（[L39-L42](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/approval/plugin-consent-fingerprint.ts#L39-L42)）；而纯 `data` 插件更新不打扰用户。

### 7. 宿主 API 与作者工具

安装包里的 `Resources/plugins/types/` 与 `plugins/declarative/` 是给作者的纯类型声明，对应五个模块：

| 声明文件 | 模块 | 面向 |
| --- | --- | --- |
| `orca-host.d.ts` | `orca/host` | 共享类型：host 方法表、事件、错误码、storage / settings / secrets |
| `orca-frame.d.ts` | `orca/frame` | `sandboxed-ui` 的 `window.orca`（含自定义编辑器的 document API） |
| `orca-worker.d.ts` | `orca/worker` | `trusted-worker` 的 `activate(orca)` 参数 |
| `orca-services.d.ts` | `orca`（合并声明） | components 面板可用的 `shell`、`files`、事件、面板 ↔ worker 契约 |
| `orca-testing.d.ts` | `orca/testing` | components 面板测试工具，供 `orca plugin test` 在纯 Node 里跑 `*.test.ts(x)` |
| `declarative/orca*.d.ts` | `orca` | components 目录（`Stack / Text / Button` 等）与 `atom` |

这些声明由 `orca plugin types` 输出（[src/cli/plugins/authoring/plugin-type-files.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/plugins/authoring/plugin-type-files.ts)），并有测试保证与运行时实现同步（声明文件头部注释）。host API 当前为 1.10，参考文档（由 spec 表生成）的方法表共列 42 个方法：24 个仅 worker 可调（`terminal.*`、`workspace.list/open/rename/create`、`agent.launch/resume/listSessions`、`automation.*`、`commands.run`、`statusBar.update`、`appearance.*` 等），4 个仅 frame 可调（`shell.openExternal`、`files.saveAs`、`plugin.request`、`events.subscribe`），其余 14 个三种 surface 都可调（`storage.* / secrets.* / settings.*`、`workspace.readContext`、`notifications.show` 等）（[docs/reference/plugin-host-api.md:13-L56](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-host-api.md#L13-L56)；spec 表本体见 [src/shared/plugins/workers/plugin-host-api.ts:121-L292](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/workers/plugin-host-api.ts#L121-L292)）。

CLI 侧 `orca plugin` 提供完整的作者闭环：`create / validate / check / test / types / dev load|unload|reload|watch|inspect|emit|hook|request / shot / release-entry`，以及用户侧的 `install / update / enable / disable / uninstall / restart / open / list / logs / inspect / catalog add|rm|list / system on|off`（[src/cli/plugins/plugin-handler-groups.ts](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/plugins/plugin-handler-groups.ts)，命令路径定义见 `src/cli/specs/plugin*.ts`）。也就是说 **agent 自己就能写、校验、热加载并截图验证一个插件**，仓库还附带了 `skills/orca-plugin-authoring`。

### 8. Marketplace、上架策略与内置插件

- **catalog 即 Git 仓库。** 官方 marketplace 是 `github.com/stablyai/orca-plugins`（[src/shared/plugins/catalog/plugin-marketplace.ts:22-L25](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/catalog/plugin-marketplace.ts#L22-L25)、[L227-L231](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/catalog/plugin-marketplace.ts#L227-L231)），条目指向 Git URL + ref；用户可用 `orca plugin catalog add` 添加其他 catalog（含私有仓库，SSH 拉取有专门的 shim：[src/main/plugins/catalog/plugin-private-marketplace-ssh-shim.cjs](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/catalog/plugin-private-marketplace-ssh-shim.cjs)）。`stablyai` publisher 与 `orca-` id 前缀保留给官方（[plugin-marketplace.ts:22-L23](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/catalog/plugin-marketplace.ts#L22-L23)）。
- **上架策略**（[docs/reference/plugin-listing-policy.md](https://github.com/stablyai/orca/blob/v1.4.301/docs/reference/plugin-listing-policy.md)）：必须免费（可连接用户已有的付费服务）、publisher 必须是仓库 owner、不得冒名、不得混淆代码（打包产物可以，但源码须在仓库中）、不得追踪用户、不得含露骨内容。
- **kill list：远程吊销已安装副本。** schema 特意用 strip 而非 strict，且逐条容错——旧客户端读不懂新字段时宁可“多杀”也不能漏杀（[src/shared/plugins/catalog/plugin-kill-list.ts:17-L27](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/plugins/catalog/plugin-kill-list.ts#L17-L27)）。frame 的每次副作用调用（写文件、开 tab、发终端输入）前都会复核插件仍然“已安装、已启用、已同意、未被吊销”（isolated-frames 文档 “Revocation reaches the side effect”）。
- **内置插件。** 打包时只把 `resources/plugins/launch` 拷入 `Resources/plugins/launch`，示例插件不随包分发，因为其中包含对抗性的 hostile-panel 测试夹具（[config/electron-builder.config.cjs:192-L193](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L192-L193)、[L365](https://github.com/stablyai/orca/blob/v1.4.301/config/electron-builder.config.cjs#L365)）。启动时按 `bundled-plugins.json` 安装，每项带 sha256 内容哈希，且 pluginKey 必须是官方 publisher（[src/main/plugins/bootstrap/plugin-bundled-bootstrap.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/bootstrap/plugin-bundled-bootstrap.ts#L16)、[L27-L35](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/bootstrap/plugin-bundled-bootstrap.ts#L27-L35)）。

本机安装包（同版本）中的实际情况：

| 目录 | manifest | 内容 | 是否在 `bundled-plugins.json` |
| --- | --- | --- | --- |
| `stablyai.orca-github-vscode-theme` | v2，`data` | 5 个应用主题 + 5 个终端主题 | 是 |
| `stablyai.orca-vscode-default-themes` | v2，`data` | 4 个应用主题 | 是 |
| `stablyai.orca-multipass-recipes` | **v1**，无 `execution` | 1 个 `vmRecipes`（Multipass 一次性 VM） | **否**；它出现在同目录的 `orca-marketplace.json` 里，来源是 Git `v1.0.0` |

即只有两个纯数据主题包被自动安装。Multipass recipe 的呈现路径经源码确认如下：`src/` 里没有任何代码读取 `Resources/plugins/launch/orca-marketplace.json` 或该 recipe 目录——bootstrap 只遍历 `bundled-plugins.json` 的条目（[plugin-bundled-bootstrap.ts:151](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/bootstrap/plugin-bundled-bootstrap.ts#L151)），这份 `orca-marketplace.json` 只在打包校验脚本里被解析一次（[config/scripts/desktop-distribution/runtime-verification/verify-packaged-plugin-resources.cjs:77](https://github.com/stablyai/orca/blob/v1.4.301/config/scripts/desktop-distribution/runtime-verification/verify-packaged-plugin-resources.cjs#L77)）。运行时用户看到的官方条目来自主进程从 Git 拉取的 `stablyai/orca-plugins` catalog（`performOfficialSeed`，[src/main/plugins/catalog/plugin-marketplace-service.ts:282-L299](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/catalog/plugin-marketplace-service.ts#L282-L299)）；`plugin-community-marketplace-seed.ts` 则只负责默认添加一次社区 catalog，与此 recipe 无关（[plugin-community-marketplace-seed.ts:11-L15](https://github.com/stablyai/orca/blob/v1.4.301/src/main/plugins/catalog/plugin-community-marketplace-seed.ts#L11-L15)）。因此随包携带的 Multipass recipe 副本在运行时未见用途，用户只能经官方 catalog 安装它并按 `declarative` 档走审阅（推断：它已在远端 `orca-plugins` 上架，远端仓库未核实）。

---

## 设计取舍与可借鉴点

1. **“适配上游工具”优于“重写工具”。** Orca 没有自研浏览器自动化语义，而是把 Electron guest 伪装成 agent-browser 可连接的 CDP 端点，适配成本集中在一个约 320 行的代理 + 若干命令改写里。代价是要持续追上游行为（源码里到处是 “agent-browser 0.31+ 会……” 之类的注释）。自己做工作台时，值得先问“能否给现成的 agent 工具造一个兼容端点”。
2. **本地调试端口的三件套：随机端口 + 路径 token + Origin/Host 校验。** 任何给 agent 开的本地控制面都应照此办理；token 走 env 不走 argv 这一条尤其容易被忽略。
3. **“不打断用户”是贯穿三套工具的硬约束。** 浏览器吞掉 `bringToFront`、Computer Use 用 `postToPid` 与 AX 动作、模拟器 shim 掉 `open`。多 agent 并行时，一旦某个 agent 能抢焦点，整个工作台就不可用了。
4. **目标必须显式。** CLI 在 agent 没有 workspace 上下文时拒绝发送无目标的浏览器命令；`--expect-url` 在旧 runtime 上拒发而不是降级。原则是：**宁可失败，不可作用在错误的对象上**。
5. **macOS helper 的身份要按目的设计。** 想继承授权就复用主 app 的 bundle id（终端 daemon）；想让授权独立可见、可单独撤销就用独立 id + disclaim（Computer Use）。同时 helper 必须反向验证调用方的代码签名，否则它就是一个提权后门。
6. **插件权限分档的关键不在“沙箱多强”，而在“诚实”。** Orca 承认 Node worker 无法沙箱化，于是把它命名为 `trusted-worker`、逐个批准、绑定确切字节；把能真正隔离的 UI 做到 session 级断网；把不跑代码的贡献做成一键安装。大多数生态需求（主题、语法、快捷键、recipe、MCP server）落在不跑代码的两档里。
7. **同意指纹绑定内容哈希，更新即重审。** 这是防供应链投毒最直接的手段，并用“纯数据包更新不打扰”来平衡体验。
8. **安全闸门写成 Electron 无关的纯函数并跨路径共用。** 桌面、headless、relay 三条路径共用一个 `gatePluginHostCall`，并用一致性测试约束，避免“桌面修了、远端没修”。
9. **skill 只做发现桩，正文随二进制分发。** `orca skills get <name>` 让 agent 拿到的指南永远与当前可执行文件匹配，解决了 skill 文件装在用户目录里会过期的问题。
10. **预留贡献点但强制为空。** `taskSources / connections / agentHarnesses` 等先占名、后定义，且承诺是“声明式数据”，避免早期插件用任意 UI 把这些位置占成既成事实。

## 未核实与待深入

- **`src/main/runtime/browser`、`runtime/browser-host`（leases、reconciliation、profiles）未读。** 本文对“远端 CLI 驱动桌面浏览器”（`desktop-browser-bridge`、`remote-cli-page-admission`）只从符号名知道存在准入与撤销机制，具体的租约模型与多客户端仲裁没有核实。
- **snapshot / ref 的内部格式**来自上游 agent-browser 的 skill 自述，未读其 Rust 源码；Orca 侧 `cdp-ref-resolution.ts`、`snapshot-ax-tree-walk.ts` 的作用（是否有独立于二进制的 ref 解析路径）未读。
- **扩展的 Web Store 下载与自动更新流程、native messaging 宿主的监管**，均只看了文件名或开头（`password-ax-mask.ts` 的遮蔽行为已在 1.4 节核实）。
- **cookie 导入**（`src/main/browser/cookies/`，支持的浏览器家族、Keychain 解密）不在本页展开，只在密码导入处侧面提到。
- **Computer Use helper 的握手细节**（`handshake` 返回的 capabilities 结构、协议版本协商）与 `ComputerTreeBaselines` 的 diff 算法未读；`main.swift` 近 5900 行，本文只读了入口、TCC、认证与按 API 名 grep 到的位置。
- **Computer Use helper 独立 bundle id 的设计动机**：bundle id 已在构建脚本中确认（2.2 节），但“独立 id 是为了让授权独立可见”仍是结合 TCC 文档与代码注释的推断，文档本身讲的是终端 daemon。
- **模拟器**：scrcpy 控制协议、Android AVD 启动与 `EmulatorStartLeaseRegistry` 的租约语义、UI 面板如何消费同一路流，均未读。
- **插件 worker 的重启退避**未读（并发槽位、空闲回收、超时已在 6.2 节补上）；hook 链的超时与多插件排序（`plugin-hook-chain.ts`）未读。
- **marketplace 的拉取与缓存**（`plugin-marketplace-service.ts`、自动更新、`required-team-plugin-installation.ts` 的团队强制安装）、kill list 的下发地址与刷新周期未读。
