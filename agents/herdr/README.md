# Herdr 源码研究（Herdr Source Study）

Herdr 可以让使用者关掉查看窗口，再回来接手仍在运行的终端。要判断究竟是哪一层保住了程序，需要先看使用的是哪个客户端。TUI 稳定版由自己的后台服务持有终端；桌面 App 连接独立的 `herdr-core`，Core 也允许其他客户端附着到同一终端。两条路径需要分别核对。[TUI 的终端与持久性](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/README.md#L29-L38) · [Core 的职责](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/README.md#L1-L6) · [桌面 App 与 Core 的边界](https://github.com/herdrdev/herdr-app/blob/97a21d50a1d0a2aaab85bc3d80c6612352cf8e45/README.md#L60-L75)

## 本机源码仓库（Local Source Repositories）

2026-12-17 从 GitHub 分别克隆以下三个仓库，初始检出分支均为 `master`。按使用场景查功能，见[产品功能清单](产品功能清单.md)。与其他产品横向比较，见[功能对比矩阵](../产品功能对比矩阵.md)。

| 组件 | 本机源码仓库 | 克隆时的提交 |
| --- | --- | --- |
| 终端界面和 TUI 后台服务 | `/Users/fancyliu/ai_sourcecode_space/herdr` | [`fc0f99a5`](https://github.com/herdrdev/herdr/commit/fc0f99a5c54e40e60270c4f91c20ebaef03bb924) |
| 桌面 App | `/Users/fancyliu/ai_sourcecode_space/herdr-app` | [`11ca88ff`](https://github.com/herdrdev/herdr-app/commit/11ca88ff7f968cf7bb6503b9707893ebb7b53bef) |
| App 和移动端使用的 Core 服务 | `/Users/fancyliu/ai_sourcecode_space/herdr-core` | [`0a7e36a6`](https://github.com/herdrdev/herdr-core/commit/0a7e36a674b8c9eca175cfac48331ae3c1078768) |

App 和 Core 各自的 `vendor/ghostty` 子模块已按父仓库指定的提交检出。复核下方专题的源码行号时，使用对应篇目的历史版本。

## 源码基线（Source Baselines）

2026-12-11 核对时使用的三个研究克隆位于 `/Users/fancyliu/Repos/herdr-research/` 下。TUI 主体使用上游稳定发布 `v0.9.5`。Core 与 App 使用当时的 `master` 提交。后两者均有 Git 版本标签，研究选用的提交是开发快照。

| 本地目录 | 使用的版本 | 如何解读 |
| --- | --- | --- |
| `herdr/` | [`v0.9.5 · 2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01`](https://github.com/herdrdev/herdr/releases/tag/v0.9.5) | 第 01–07 篇的 TUI 稳定基线 |
| `herdr/` 中的 `origin/master` | [`fc0f99a5c54e40e60270c4f91c20ebaef03bb924`](https://github.com/herdrdev/herdr/commit/fc0f99a5c54e40e60270c4f91c20ebaef03bb924) | 同一仓库仍有 TUI 开发代码。第 01、07 篇单列与稳定版的差异 |
| `herdr-core/` | [`aa3714387d2acdc988d4a55feaebe51f4a582644`](https://github.com/herdrdev/herdr-core/commit/aa3714387d2acdc988d4a55feaebe51f4a582644) | 第 08 篇的持久终端、协议和恢复 |
| `herdr-app/` | [`97a21d50a1d0a2aaab85bc3d80c6612352cf8e45`](https://github.com/herdrdev/herdr-app/commit/97a21d50a1d0a2aaab85bc3d80c6612352cf8e45) | 第 09 篇的桌面布局、机器连接和 Core 客户端 |

## 按问题查阅（Reading Guide）

| 你遇到的问题 | 源码专题 |
| --- | --- |
| 普通启动最终连接哪里？谁拥有工作区、窗格和终端？ | [01．架构与仓库边界](deepwiki/01-架构与仓库边界.md) |
| 关闭界面后，进程为何还活着？升级时谁接管 PTY？ | [02．终端保活与热交接](deepwiki/02-终端保活与热交接.md) |
| 机器重启后，布局、屏幕历史、Agent 原生会话各能恢复什么？ | [03．快照与原生会话恢复](deepwiki/03-快照与原生会话恢复.md) |
| 列表为什么显示 Working 或 Blocked？给窗格发输入前校验什么？ | [04．Agent 识别与输入](deepwiki/04-Agent识别与输入.md) |
| 创建或删除 Git 工作树只成功一半时，磁盘和侧栏分别是什么状态？ | [05．Git 工作树与工作区](deepwiki/05-Git工作树与工作区.md) |
| 远端连接如何重试？订阅客户端漏过事件时得到什么信号？ | [06．远程连接与事件订阅](deepwiki/06-远程连接与事件订阅.md) |
| 开发分支上的功能怎样进入稳定版？此次运行了哪些检查？ | [07．版本发布与验证范围](deepwiki/07-版本发布与验证范围.md) |
| 在 Core 上，服务重启后如何区分原进程存活、替代 shell 和旧画面？ | [08．Core 协议与终端恢复](deepwiki/08-Core协议与终端恢复.md) |
| 桌面 App 与 Core 怎样握手？终端输出、布局和本机设置分别存在哪里？ | [09．桌面端接入与数据流](deepwiki/09-桌面端接入与数据流.md) |

## 如何解释观察结果（Interpreting Results）

- **重新打开仍有画面。** 只断开客户端时，TUI 后台可继续持有同一个 PTY。机器重启后，快照可以重新显示旧的历史和工作目录。要证明任务仍在执行，应观察对应进程或新产生的输出。[PTY 持有方式](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/pty/backend/unix.rs#L17-L41) · [快照与历史对象](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/persist/snapshot.rs#L14-L43)
- **工作区没有打开。** Git 可能已经成功创建工作树。服务专门用 `worktree_open_failed` 表示工作树已生成、后续打开失败。诊断从磁盘上的检出路径开始。[两阶段完成结果](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/worktrees/deferred.rs#L447-L470)
- **订阅暂时没有状态。** TUI 的请求通道与事件通道有各自语义。历史超过保留窗口时，订阅会报告 `events_lost`。此时查询当前 Agent 或工作区状态，比从遗漏的事件推测进程退出更可靠。[保留窗口](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/api/event_hub.rs#L18-L31) · [订阅丢失错误](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/api/subscriptions.rs#L328-L342)
- **桌面布局和终端寿命不同。** App 将机器布局写到 Core 文档；窗口位置、快捷键等属于本机 App。Core 的终端持有逻辑决定程序是否还能被另一台机器重新接入。[状态归属](https://github.com/herdrdev/herdr-app/blob/97a21d50a1d0a2aaab85bc3d80c6612352cf8e45/docs/security.md#L12-L28) · [Core 恢复用例](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/keep.rs#L71-L93)

## 验证范围（Verification Scope）

TUI 稳定版执行了 13 项 Agent 检测清单测试和 10 项发布校验测试，均通过。App 执行 `bun test scripts/tabs.test.ts scripts/agents.test.ts`，41 项模拟界面测试全部通过。另将 App 要求的 9 个 Core 方法逐名对照本次 Core 的 OpenRPC 清单，9 个均存在。Rust 的 PTY、SSH、热交接、重启和跨设备通信路径通过固定提交的实现及上游测试断言核对，本次没有进行端到端运行。具体证据见[版本发布与验证范围](deepwiki/07-版本发布与验证范围.md)和[桌面端接入与数据流](deepwiki/09-桌面端接入与数据流.md)。

已有的安装和使用资料见[完整实施手册](herdr-完整实施手册-最终版.md)。
