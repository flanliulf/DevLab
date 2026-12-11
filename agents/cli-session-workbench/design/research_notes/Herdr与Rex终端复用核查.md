# Herdr 与 Rex 能复用到哪一层（Terminal Integration Review）

核查日期为 2026-12-08。范围是个人在 macOS、原生 Windows 和 WSL 中使用官方 Codex、Claude Code。本文核对固定源码快照、公开协议和第三方接入代码。未启动候选软件，未连接本人终端、账号或会话。结论供设计评审，尚无实机兼容性承诺。[返回方案](../README.md) · [既有 Herdr TUI 调研 D01–D07](开发工作台与终端深度拆解.md) · [原有技术架构](../技术选型与架构.md)

**建议保留用户正在用的终端，把“列出与定位”“旁观屏幕”“向原会话写入”拆成三项权限。** 先做现有 Herdr TUI 发现，再用独立的 herdr-core 验证新工作区的只读终端流。Rex 适合作为另一种可选接入，先验证事件列表和来源，不把它设为必装依赖。三者都不能单独证明原机断电后，新设备可读到完整对话。

## 一、先确认接入对象（Product Boundaries）

| 产品或组件 | 持有的对象 | 推荐复用方式 | 需要避开的误判 |
|---|---|---|---|
| [Herdr TUI](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/README.md) · [0.9.5](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/Cargo.toml#L1-L6)，快照 `fc0f99a5` | 独立服务、命名会话、工作区、标签、窗格 | 保留现有操作习惯，接本地 socket，读取来源和状态 | 用户已经在 TUI 打开的窗格，不能指望换成 App 后自然出现 |
| [Herdr App](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/README.md) · [0.1.20](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/Cargo.toml#L7-L16)，快照 `d36da244` | 空间、布局、焦点、窗口命令，调用 Core | 借鉴空间与终端分离。已有 App 用户可从 Core 接入 | [官方移动端说明](https://herdr.dev/mobile/)明示 TUI 使用另一套服务。[窗口控制与存储](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/docs/security.md#L12-L28)表明操控 App 窗口和接终端是两种接口 |
| [herdr-core](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/README.md) · [0.1.23](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/crates/herdr-core/Cargo.toml#L1-L7)，快照 `23bae62a` | 后台持有进程、终端、状态和事件，允许不同界面连接 | 可独立部署，把它当作新工作区的候选终端后端。回栈保留自身 UI | Core 能独立运行。已存在于其他终端的任意进程能否转入，未获证明 |
| [Superlogical Rex](https://www.superlogical.com/rex/docs/what-is-rex) · 当日在线文档 | 服务器保存 Session → Window → Block。Block 是当前的终端单元 | 沿用用户自己的 Rex，按服务器声明的接口接入 | Rex 的 session 是工作分组。原生 CLI 对话需要另外识别。文档会变化，[以目标服务声明的接口为准](https://www.superlogical.com/rex/docs/automate/server-api) |

**版本口径。** Herdr 的数字取自各仓库清单，链接均固定到核查提交。主干变动可能晚于同号安装包。Core 的 [OpenRPC 文档](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L1-L19) 标为预览，协议代际为 1。应同时记录实机版本、可用特性和运行时 schema 摘要。Rex 未取得用户实际安装版本，第三方客户端针对某个预览版的实现只证明曾经存在这一条接入路径。

**许可口径。** [TUI](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/LICENSE)、[Core](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/LICENSE)、[App](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/LICENSE) 的根许可均为 Apache-2.0。若分发修改版，需核对许可证副本、修改声明、原有归属及适用的 NOTICE，并另查终端内核、字体等依赖。[Core 工作区清单](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/Cargo.toml#L1-L8)标记不发布，优先跨进程调用公开协议。Rex 官方公开了接口和程序报告协议，本次未查到允许将其完整服务器或客户端随回栈再分发的授权。在许可确认前仅连接用户已装实例。以上区别直接影响安装包和升级策略。

## 二、同一名开发者的操作对照（Workflow Comparison）

| 真实任务 | Herdr TUI | Herdr App / Core | Rex | 回栈建议 |
|---|---|---|---|---|
| 找到工作 Claude 和个人 Codex 所在位置 | [窗格详情](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/socket-api.mdx#L708-L725)有条件给原生引用和前台目录 | [Core 的终端投影测试](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/crates/herdr-core/src/resume.rs#L357-L373)特意排除内部恢复数据 | [分组和固定 ID](https://www.superlogical.com/rex/docs/what-is-rex#sessions-windows-and-blocks)定位 Block，可改标题 | 显示终端来源与目录，账号和原生编号分别核验。标题相同不合并 |
| 从十个任务中找谁在等我 | [聚合优先级](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/src/workspace/aggregate.rs#L50-L75)把阻塞提前。[状态推断](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/agents.mdx#L62-L82)存在识别误差 | [状态上报](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L249-L255)依赖程序主动报告。没报告就没有状态 | [OSC 7501](https://www.superlogical.com/rex/docs/build/program-status#states)可区分运行、等待、完成和错误，允许多个记录 | 显示「可能需要处理」及来源。只有验证过的原生审批请求可操作 |
| 在另一块屏幕看进度 | [命名 socket 和平台传输](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/socket-api.mdx#L473-L511)可列窗格，也可读取屏幕 | [观察模式](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L65-L85)接收首帧和增量输出，不参与输入和尺寸争用 | [控制接口](https://www.superlogical.com/rex/docs/reference/api)与单 Block 数据流分开，连接数据流需额外入会 | 先取状态，点开才按授权取屏幕。默认不用滚动历史，不改焦点和尺寸 |
| 原电脑在线，合上查看端再打开 | 重新连接仍在工作的服务，见[使用指引](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/how-to-work.mdx#L10-L56) | [持有进程](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/docs/security.md#L8-L16)可让程序跨 Core 更新继续工作 | [客户端重启](https://www.superlogical.com/rex/docs/features/session-restore)时服务器仍保存终端状态 | 先查旧进程和新一代连接，活进程优先观察，不再启动第二份 |
| 原电脑断电后又开机 | [满足条件的窗格可能自动恢复](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/session-state.mdx#L84-L108) | 保留的终端可能等待新 shell，符合报告条件的程序还可能被恢复 | [恢复表](https://www.superlogical.com/rex/docs/features/session-restore#programs-that-resume)区分 Claude Code 和 Codex | 原位置、原进程、原对话逐项核对。未核对前不发送。断电期间只读独立历史库 |

## 三、接入时最容易踩的坑（Protocol Findings）

### 1. Herdr TUI 的原生引用与事件丢失（Herdr TUI）

- **分清三种目录或编号。** [`pane.get` 和 `pane.list`](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/socket-api.mdx#L677-L725)里的 `agent_session` 只有在已有原生引用时才出现，包含来源、工具、引用类型和值。`cwd` 用于窗格或工作区展示，`foreground_cwd` 来自当前占有终端的进程。二者冲突时保留差异，实际仓库身份还需独立核查。没有引用时保留一条待认领的终端记录。
- **先订阅，再取快照。** [事件文档](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/socket-api.mdx#L776-L811)规定，订阅太慢时服务会返回 `events_lost` 并关闭连接。清空实时标记，重新订阅，收到 `subscription_started` 后从另一条连接取 `session.snapshot`。同步期间又有事件就重读。事件只用于提示刷新，不能靠它重建完整历史。
- **首次附着也可能有副作用。** [会话恢复](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/session-state.mdx#L84-L113)可能在客户端提供尺寸和主题后跨标签自动启动。Claude Code、Codex 的最低 Herdr 集成版本分别为 6、5，指集成版本，不是 CLI 版本。只做发现时不启动交互客户端。先检查原机是否已经恢复。
- **输入已排队不等于模型执行。** [macOS 的输入说明](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/socket-api.mdx#L135-L141)明确区分入队与执行。发送结果不明时不补发回车，也不重放整段提示。只读接入不开放任何发送方法。

### 2. Herdr Core 的观察接口与进程代次（Herdr Core）

- **只看列表不需要终端流。** [连接说明](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L21-L46)允许使用逐行 JSON-RPC。先取 `terminal.list`，通过独立连接做 `events.subscribe`。事件订阅自带快照。只有获准看屏幕时才切换分帧模式，先在运行时确认支持 [`observe` 参数](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/released.openrpc.json#L2499-L2517)，再以观察者附着。旧端缺少观察语义就保留列表，不回退普通附着。
- **连接代次必须进入缓存键。** [事件定义](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L144-L177)把 `lost`、`restarted`、`finished` 分开。失去进程后，同一终端记录可能仍显示存活。收到 `missed` 用随附快照覆盖，收到重启后的新事件不能与上个进程的序号直接比较。[心跳与序号规则](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/schema/README.md#L202-L208)要求重连重新取快照。
- **以实现核对文档的例外。** [README](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/README.md#L58-L72)概述程序丢失后重开 shell。[0.1.23 变更记录](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/CHANGELOG.md#L3-L12)和[恢复分支](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/crates/herdr-core/src/resume.rs#L177-L200)补充了 OSC 7577 恢复命令路径。能进该分支取决于有效报告、原来持有者是否还活着等条件。文档举例为 Pi，未证明两种目标 CLI 都能原生上报。回栈应先核查恢复后的真实进程。
- **不要把旧输出认作新结果。** 恢复屏幕默认关闭。开启后，[旧内容可能进入 `hc read`](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/README.md#L66-L72)。对“上一次测试通过”和“这轮尚未执行”需显示不同来源。旧屏幕里的审批菜单永远不能充当有效待批请求。

### 3. Rex 的附着、显示和输入（Rex）

| 核查项 | 官方行为 | 接入约束 |
|---|---|---|
| 找到后台任务 | [Server API Methods](https://www.superlogical.com/rex/docs/reference/api) 的 `session.list_blocks` 包含已脱离布局的 Block。陌生的 `placement` 按脱离处理。可见位置需另查 `session.view` | 列表按设备、服务实例、session 和 block 定位。窗口重排不新建任务。离开布局不表示任务完成 |
| 跟踪变化 | 同一[方法表](https://www.superlogical.com/rex/docs/reference/api)的 `session.attach_all` 可选 `session` 或 `all`。后者额外提供 Block 和客户端事件。先开始接事件再取快照。积压超过 8 MiB 会断开 | 只对已批准整台服务范围使用全局订阅。先应用快照，再应用序号大于快照的缓冲事件。重连重取。局部授权不得用全量订阅后再掩盖数据 |
| 看单个终端 | `session.attach_all` 不加入具体 session，也不允许 `data.connect`。需 `session.attach` 或 `session.bootstrap` 指定目标，才能取得一次性票据。握手失败也消耗票据，见[数据连接说明](https://www.superlogical.com/rex/docs/reference/api) | 未指定会话时 `bootstrap` 可能自动选择。只允许显式目标，禁用自动选择。失败后只重新核对屏幕读取资格，不重放终端输入 |
| 两个客户端同时看 | [`session.own_block`](https://www.superlogical.com/rex/docs/reference/api) 协调尺寸之类的显示冲突，默认可立即接管，没列 ID 时作用于所有 Block。所有者没有额外访问权限 | 旁观不请求所有权。回栈自己分配的写入租约只能约束回栈客户端，无法排除用户仍在其他客户端打字。外部存量终端保持只读 |
| 看状态与审批 | [程序状态协议](https://www.superlogical.com/rex/docs/build/program-status#security)的报告来自可写屏幕的程序，内容未受信。脚本也可声称自己正在等权限 | 过滤控制字符、隐藏字符，限制频率。只展示「该终端报告需处理」。即使报告含 `kind=permission`，也不给「允许」按钮 |
| 服务器重启 | [恢复说明](https://www.superlogical.com/rex/docs/features/session-restore#programs-that-resume)列出 Claude Code 需 hook、受信规则及适用 shell。Codex 有内置规则，文档明确尚无相应上报。后面展示的 Codex 恢复记录示例体现数据结构，不能据此判断默认已打通 | 核对实际版本、来源和生效规则。没上报时按只恢复布局处理。禁止自动以最近的 Codex 会话替代 |
| 原身份和审批 | [Claude 恢复说明](https://www.superlogical.com/rex/docs/features/session-restore#claude-code)指出程序会得到新终端的环境，手工导出的变量会丢失。[内置规则](https://www.superlogical.com/rex/docs/customize/resume-rules)可能保留启动时已有的权限模式和跳过审批标志 | 同机双 Claude 若用临时环境区分配置，恢复后必须重新验证实际身份。任何绕过默认审批的已存策略都不满足本方案写入条件。这里说的是保留已有标志，不能推断全新会话默认跳过审批 |

**协议层的共性。** OSC 是程序写给终端的控制序列。OSC 7501 报当前状态，OSC 7577 描述可恢复程序，见 [Rex 状态](https://www.superlogical.com/rex/docs/build/program-status)和[恢复协议](https://www.superlogical.com/rex/docs/build/program-resume)。报告能帮助定位，无法证明扣费主体、审批真实性或完整历史。即使两个产品都识别某种报告，也仍需分别接它们的传输和事件接口。

## 四、已有第三方接入证明了什么（Integration Evidence）

以 Heeler 快照 `af41ff0a` 交叉检查原始协议。它提供了一个从另一台设备查看终端的实际代码样本。以下只引用设计经验，未运行或直接移植其代码。

1. **目录和屏幕分别同步。** [Rex 客户端](https://github.com/ZingerLittleBee/Heeler/blob/af41ff0ae8177972408fc467d8896ffbe9443084/plugin/helper/rex/client.js#L470-L498)先订阅，按 ID 更新已有分组，移除消失的项，再取具体状态。[数据流实现](https://github.com/ZingerLittleBee/Heeler/blob/af41ff0ae8177972408fc467d8896ffbe9443084/Packages/HeelerKit/Sources/HeelerCore/Transport/Rex/RexDataWire.swift#L1-L31)记录对预览版 0.1.0-preview.14、API revision 12 的观测，区分新票据和按流字节位置重连。这个位置属于屏幕数据，不能用作对话入库序号。
2. **手工认领也会失效。** [Herdr Core 绑定实现](https://github.com/ZingerLittleBee/Heeler/blob/af41ff0ae8177972408fc467d8896ffbe9443084/Packages/HeelerKit/Sources/HeelerDomain/Chat/Source/HerdrCoreSessionBinder+Pick.swift#L7-L52)把人工选择与进程 ID、启动时刻关联，进程变了就不能沿用。回栈应在本地保存被授权的对应关系，只读连接不向上游写标签。若多条原生记录都符合，显示「待核对」，不能默认挑最新一条。
3. **粘贴成功后仍可能没有提交。** [Rex 发送实现](https://github.com/ZingerLittleBee/Heeler/blob/af41ff0ae8177972408fc467d8896ffbe9443084/Packages/HeelerKit/Sources/HeelerDomain/Console/RexComposerSend.swift#L148-L220)分开处理粘贴、复核、提交，[超时处理](https://github.com/ZingerLittleBee/Heeler/blob/af41ff0ae8177972408fc467d8896ffbe9443084/Packages/HeelerKit/Sources/HeelerDomain/Console/RexComposerSend.swift#L430-L456)会留下未提交文本。这正是不能把终端按键回执当成原生指令受理证明的原因。

## 五、平台与信任边界（Platforms and Trust）

| 核查点 | 证据与限制 | 建议 |
|---|---|---|
| macOS | Herdr TUI 和 Core 均有本地 Unix socket。[Rex for Mac 隐私说明](https://www.superlogical.com/rex/docs/reference/privacy)宣称无使用分析、自有崩溃上报或账号检查，但启动和每日会查更新，不能关闭 | 策略要分开写「无使用遥测」与「无外连」。要求客户端完全无外连时，Rex for Mac 需单独评估 |
| 原生 Windows | [TUI 限制](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/windows-beta.mdx#L129-L150)包括单终端直接附着和实时服务交接。[Core 构建与 shell 条件](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/README.md#L10-L32)区分平台。[Rex 原生服务](https://www.superlogical.com/rex/docs/windows/running)使用按用户区分的命名管道，可自动拉起。[总览](https://www.superlogical.com/rex/docs/what-is-rex#the-server-and-the-apps)称 Windows 客户端为 alpha，[安装页](https://www.superlogical.com/rex/docs/installation#windows-server)列服务端安装 | 先验原生服务、权限和 ConPTY，再单验当前可下载客户端。客户端状态不作为 Windows 不支持服务端的依据 |
| WSL | Linux 服务和 Windows 宿主有不同用户、路径、端点与生命周期。三套文档都不足以据此承诺跨 Windows/WSL 自动发现 | 每个发行版各登记一个环境。停止 WSL 后保留最后观察时间，禁止转向 Windows 同名目录。需在实际 WSL 上单验 |
| Herdr App 隐私 | [发布版默认开启每日使用遥测](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/docs/security.md#L46-L68)，含随机安装标识、版本、系统和分类计数。文档排除终端正文和路径。[实现](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/src/telemetry.rs#L1-L29)区分正式版和源码构建。关闭后删除本地标识与未发队列，无法撤回已发报告 | 需使用 App 时在首次正式运行前核对 `telemetry: false`，再查更新策略和网络记录。本结论限定于 App。单独 Core、TUI 需各自验流量。不得把应用插件视为沙箱，[扩展可直接运行命令](https://github.com/herdrdev/herdr-app/blob/d36da244a317a93b80bcb7a2d6ed321a6a0baa07/docs/security.md#L3-L10) |
| 服务端权限 | [Core 安全模型](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/docs/security.md#L3-L56)说明能连入即可用运行账户的权限控制文件与命令，命名会话也不构成隔离。[状态未由 Core 加密](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/docs/security.md#L59-L81)。[Rex 远程访问说明](https://www.superlogical.com/rex/docs/linux/remote-access)按连接入口信任调用者，建议 SSH | 设备侧只运行固定方法的读取程序。工作台 UI 和手机只接脱敏数据，不能转发任意方法、裸 socket、命名管道、数据票据。SSH 保护传输，单独限制调用权限 |

## 六、最小只读实验与否决条件（Read-only Proof of Concept）

建议在 [M0-A](../开发与验证计划.md) 增设以下小实验。只在隔离测试用户和合成仓库中做，先验本机，不等待 NAS。按三个运行时 × 三种环境 × 两种 CLI 分开记录 18 个格子。没有对应安装包、版本或测试账号的格子标为未测。已有 App 连接 Core 的场景额外核对 App 影响，不计作第四种运行时。

| 次序 | 测试动作 | 可验收的结果与失败退路 |
|---|---|---|
| 1. 服务关闭 | 先记录进程与文件基线，打开回栈，尝试列出已配置的端点 | 新启动服务数、CLI 进程数和配置写入数均为零。Core CLI [会按需启动](https://github.com/herdrdev/herdr-core/blob/23bae62a2c6e7d8f8580b56f5f8cbe0b882e5c46/docs/security.md#L8-L11)，Rex [SSH](https://www.superlogical.com/rex/docs/linux/remote-access#ssh)和 [Windows CLI](https://www.superlogical.com/rex/docs/windows/running)均有自动启动路径。只连已运行且明确授权的本地端点，无法确认就显示「未连接」 |
| 2. 只列清单 | 用户在测试端自行打开两个同名任务，使用相同仓库两份工作树，再让同一会话同时出现在终端和原生来源中。用协议记录器核对出站方法 | 一条会话可标两种来源。不同任务不得因同名合并。缺原生证据时保留待核对项，不导入屏幕、完整命令行、环境变量或消息内容。若协议只支持服务全量读取且未获得相应授权，则停在未连接 |
| 3. 换屏与断线 | 改标题、移动窗格、分离查看端、断线后重连。用合成事件模拟 TUI 丢失、Core 重启、Rex 缓冲溢出和重排 | 断连立即标旧，重连后与最新快照逐项一致。无重复任务、错误未读或凭空出现的审批。新快照只能证明当前状态，不能补齐消失的历史 |
| 4. 按需旁观 | 另行同意后才读取固定测试屏幕。保持原桌面大小和未提交的输入，在窄屏观察端旋转和关闭。模拟程序打印仿造的权限等待状态 | 原终端尺寸、焦点、输入缓冲、指令数不变。观察端无发送、重排、审批、自动应答或窗口所有权操作。无法保证时只保留元数据列表 |
| 5. 进程替换 | 结束测试进程，在原位置启动另一会话。再分别测试服务重启、系统重启、WSL 退出。保留相同标题，改为另一账号 | 旧绑定失效，历史身份不回填。新终端即使继承 ID，也需复核进程启动时间、原生编号、真实目录和账号。重复启动、回放上次指令、误送、自动批准均为零 |
| 6. 原机断电 | 沿用 [M0-B](../开发与验证计划.md) 的双 CLI 长样本。原机断电后，空缓存设备从独立库读取 | 原生历史逐条通过才算历史线成功。终端连接失效、滚动屏幕只剩片段、恢复规则缺失，均不应破坏已保存的历史。缺失范围必须明确 |

**建议给首页加三处可见信息。** 任务行标出来源，例如「Herdr TUI · 仅观察」。右侧显示「状态由程序报告 / 屏幕推断 / 已过期」和最后核对时间。输入区缺乏可靠证据时只提供查看原位置和本地草稿。用户要继续在原终端工作时，不必先让回栈获得输入权。

**对架构的有限调整。** 将现有原生记录采集与终端观察并列接入。前者提供获准保存的历史，后者提供位置和实时状态。一个原生会话可以关联多个终端位置。观察记录至少带执行环境、运行时类型、服务实例、终端 ID、进程启动证据、状态来源与采样时间。单独保存每次连接的序号和快照，不能把它们写进历史连续位置。既有 R04–R06 的恢复、投递、审批仍由原机受管路径处理。以上均是设计建议，本轮未改变原型和产品实现。
