# Core 协议与终端恢复（Core Protocol and Terminal Recovery）

手机或电脑断线后，能否继续原任务，要看执行程序的进程是否还在。Herdr Core 把伪终端（PTY，由操作系统提供的终端通道）交给独立的 holder 进程持有。Core 启动时扫描这一会话的 holder，并尝试接管。只关掉查看窗口、重启 Core、整机重启，三者的结果不同。[holder 保存的对象](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/holder.rs#L1-L35) · [启动与接管](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/runtime/holders.rs#L11-L49)

## 哪一层还活着（Process Lifetime）

| 情形 | 能恢复什么 | 如何分辨 |
|---|---|---|
| 查看端断开，执行机器在线 | 进程和 PTY 可继续工作，再次附着时得到当前画面 | 附着返回首屏，随后才进入实时字节流 |
| Core 进程退出，holder 和子进程还在 | 新 Core 接回仍存活的进程 | 上游测试在 Core 崩溃前后比较 PID，期望两者相等 |
| holder 也丢失，普通任务使用了 `--keep` | 保留终端记录，可启动替代 shell | 测试断言终端地址相同、PID 已变；原查看通道先收到关闭原因，客户端需重新附着 |
| 程序正常退出或用户明确终止 | 该运行进入终态 | 普通 keep 恢复逻辑将此情形与意外丢失区分 |

holder 为每个终端保留最近约 1 MiB 的输出。接管时若只能从有限的残留输出重建，Core 可将画面标为 `inexact`。如果启用了 `restore_screen`，替代 shell 上方还能带有上一次保存的屏幕文字。因此，“仍看见测试通过”只证明屏幕包含这行字，判断本轮任务是否执行需要另看当前进程或新输出。[画面精度标记](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/runtime/holders.rs#L275-L299) · [进程存活与更换的断言](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/keep.rs#L71-L93) · [记录地址和关闭原因](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/keep.rs#L35-L59) · [旧屏幕与正常退出](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/README.md#L58-L72)

本提交还有独立的 `OSC 7577` 程序恢复路径。程序上报恢复记录后，Core 在准备恢复时会核对运行用户和原进程身份；原进程仍在就结束这条恢复分支。确认“某个 Agent 能续跑”需要核实它是否提供了可用记录及对应平台的行为。通用的 `--keep` 行为本身只承诺保留终端并恢复 shell。[记录初始化](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/resume.rs#L15-L32) · [恢复前的检查](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/resume.rs#L177-L199) · [Linux 存活进程测试](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/resume.rs#L230-L250)

## 先看列表，再打开终端（Events and Attach）

1. 客户端调用 `events.subscribe` 获取终端列表和 `seq`。若收到 `missed`，按新快照替换列表，丢弃不高于快照序号的旧事件。Core 进程重启后序号重新开始，客户端要重新订阅。[事件协议](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/schema/README.md#L157-L175) · [快照与重连](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/schema/README.md#L212-L221)
2. 用户打开终端时，客户端通过 `hello` 协商分帧模式，再调用 `terminal.attach`。通道 0 处理 JSON-RPC，专用通道承载首屏、随后输出以及输入和尺寸变化。只读 observer 不可输入或改变网格大小，服务端也会检查这一角色。[帧格式](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/wire.rs#L1-L28) · [附着协议](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/schema/README.md#L65-L81) · [服务端检查](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/src/viewers.rs#L347-L361)
3. 单个查看端初始有 256 KiB 的可发送额度，消费后再补充。落后超过 4 MiB 时，该查看端获取重新绘制的画面。它可以追上当前屏幕，期间的每一字节不一定能逐条回放。这条路径适合交互式显示，不能据此证明保存了完整操作历史。[流量控制](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/schema/README.md#L135-L147)

## 复核范围（Verification Scope）

本页以 `herdr-core` 的固定提交为基线，逐项比对协议、holder 实现和上游恢复测试。没有在用户机器上主动结束 Core 或终端进程。[上游丢失与重连测试](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/reconnect.rs#L116-L132) · [keep 恢复测试](https://github.com/herdrdev/herdr-core/blob/aa3714387d2acdc988d4a55feaebe51f4a582644/crates/herdr-core/tests/keep.rs#L71-L93)
