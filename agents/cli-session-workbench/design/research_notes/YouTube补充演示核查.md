# 五款开发工具的 YouTube 操作核查（YouTube Workflow Evidence）

核查日期为 2026-12-08。[方案入口](../README.md) · [产品需求](../产品需求.md) · [验收计划](../开发与验证计划.md) · [Orca 与 Paseo 实现](Orca与Paseo深度拆解.md) · [T3 Code 与 Herdr 实现](开发工作台与终端深度拆解.md)

**最值得保留的是三条能查明来源的路径。** 看到待处理事项，可以回到发起它的终端。看到一处改动，可以找到当时的工作树、轮次和接收批注的对象。看到一份额度，可以分清哪台机器采到读数，哪个登录身份承担这一轮。下面用两个终端和三个应用检查这三条路径能走多远。

## 怎样复核视频（Reading Guide）

本篇另查 14 条视频，补充[用户指定的四产品横评](https://www.youtube.com/watch?v=LiF75cnpSKM)。其中 10 条核对 YouTube 字幕，1 条使用访谈官方文字稿，2 条核对章节（其中 1 条另查配套图文），另 1 条只用于说明重建画面的证据局限。视频链接中的时间可直接跳转。标为「字幕」的段落核对了 YouTube 页面公开的文字记录，标为「配套稿」的段落另读了作者稿或第三方转录，标为「章节」的段落只使用发布者的说明与目录。字幕可能错拼命令、模型或产品名，时间点按发言起点近似标注。没有从听写文本推断精确参数、按键、屏幕像素或后台协议。视频日期采用发布页面标示的日期。没有在本机安装或运行这些产品。

## 一、Paseo 让另一台设备连回开发现场（Paseo）

**字幕 · 편집자P · 2026-08-28**　[Windows、macOS、手机与远程主机入门](https://www.youtube.com/watch?v=zj0v5Czme3w)。作者在 [00:38](https://www.youtube.com/watch?v=zj0v5Czme3w&t=38s) 说，自己从 Orca 转到 Paseo，原因是前者用起来偏重，后者覆盖了自己需要的功能。这是个人体验，视频没有给两款工具相同负载下的内存和延迟数据。

| 时间 | 作者操作与结果 | 对回栈的启发 |
|---|---|---|
| [08:15–09:24](https://www.youtube.com/watch?v=zj0v5Czme3w&t=495s) | 先选项目文件夹，模型列表报错。作者已经补做 CLI 登录，重启 Paseo 后原文件夹仍在，Claude 与 Codex 可以选择。作者把现象归因于安装和登录顺序 | 启动检查分成三项。能找到 CLI、当前身份可用、能取得模型列表。允许单独重查，不清空项目或把失败解释为额度不足 |
| [12:26–14:01](https://www.youtube.com/watch?v=zj0v5Czme3w&t=746s) | Mac mini 已开机，Paseo 正在运行。作者在 Mac 生成配对链接，提醒按密码保管。在 Windows 添加主机、粘贴链接、配对，随后可以看到 Mac 项目和工作状态 | 让“当前查看设备”和“执行主机”同时可见。配对材料只在专用窗口处理。故障日志、搜索记录和会话内容排除配对链接 |
| [17:25–18:22](https://www.youtube.com/watch?v=zj0v5Czme3w&t=1045s) | 手机向已经打开的会话输入，Mac mini 端出现聊天内容。作者还提到当时尝试删除不顺利。仅凭口述无法确定删除对象或故障原因 | 单独测试未发草稿、已投递消息和已归档事件的撤回语义。首版手机只读。用户切屏或删除草稿时发送计数必须不变 |
| [21:39–22:05](https://www.youtube.com/watch?v=zj0v5Czme3w&t=1299s) | 作者按工具查看使用情况，并说明当天哪些工具没有使用 | 提供商的活动和订阅身份分开显示。缺数据、当天未使用、额度已用尽应有三个不同状态 |

**源码复核。** [主机侧 Codex 故障指引](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/supported-providers/codex.md#L11-L66)要求检查后台进程能找到的命令路径。它解释了为何重查需要在执行端做，不能确定上述录制中的具体错误。另见[时间线缓存淘汰](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/timeline-sync.md#L292-L301)与[按可见性订阅](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/timeline-sync.md#L315-L331)。视频走通了在线主机配对。验证 R03 时要换一台空缓存设备，关机前不打开目标会话，关机后仍能读出中段工具结果。

## 二、Rex 让远端程序使用本地浏览器和文件（Rex）

**字幕 · Mitchell Hashimoto · 2026-11-16**　[远程复制粘贴、拖放与端口转发](https://www.youtube.com/watch?v=pkH_WJApzH0)。这段来自产品作者，最有用的地方是他先展示失败，再演示哪一个动作改变了结果。

| 时间 | 作者操作与结果 | 对回栈的启发 |
|---|---|---|
| [00:48–02:29](https://www.youtube.com/watch?v=pkH_WJApzH0&t=48s) | 在异地 Mac Studio 启动文档服务。把远端 localhost 地址复制到本地浏览器无法访问。在 Rex 中点终端里的链接后，建立转发并打开页面。作者再从命令面板核对转发 | 服务卡同时写出远端主机和端口、本地入口、转发状态与关闭入口。两台机器同时监听 5173 时，点击前先展示目标 |
| [02:52–04:15](https://www.youtube.com/watch?v=pkH_WJApzH0&t=172s) | 改到 3000 后旧转发不覆盖新地址。作者按目标区块查询端口，先发现 3000，停服时为空，再启动后发现 5173。另提及端口变化事件及关联进程 | 终端输出中的旧链接只能作为线索。打开或停止前复查主机、区块、实例、端口所属进程。转发失效后不要自动打开刚好占用相同端口的程序 |
| [04:49–06:16](https://www.youtube.com/watch?v=pkH_WJApzH0&t=289s) | 作者向远端 Claude 拖入本机图片，模型给出描述。随后解释工具会识别远端、上传文件并提供对端可用的路径。后续提到的命令行复制在这段录像中尚未演示 | 一次拖放可能把文件送出电脑。建议插入前预览文件名、大小、实际接收主机和授权目录。拒绝后上传与发送均为零，上传成功且发送失败时可只移除受管副本 |

[官方更新记录](https://www.superlogical.com/rex/changelog)另列 macOS 端复用已有转发、查看及关闭转发的操作。这不能证明其他平台的行为完全相同。R16 只需先做好明确授权、可追踪、可停止的预览。远端文件传输属于单独的权限决策。

**章节 · HuseyinCodes · 2026-11-16**　[完整设置教程](https://www.youtube.com/watch?v=adS4pj9-cXQ)给出了复现场景的版本。作者使用 macOS Beta 0.1.0 和 11 月 14 日的 Linux 服务端构建，在 [03:44](https://www.youtube.com/watch?v=adS4pj9-cXQ&t=224s) 连接构建主机，[05:38](https://www.youtube.com/watch?v=adS4pj9-cXQ&t=338s) 介绍编码助手，[08:14](https://www.youtube.com/watch?v=adS4pj9-cXQ&t=494s) 转到手机。简介说通过侧栏和活动视图观察、批准任务。仍需检查这是打开原终端操作，还是存在可供外部系统调用的审批接口。

**字幕 · lustoykov · 2026-11-04**　[Rex 单品体验](https://www.youtube.com/watch?v=KDG_PVjlFEc)提供了另一个重要对照。[00:53–01:33](https://www.youtube.com/watch?v=KDG_PVjlFEc&t=53s) 重开客户端时原进程仍在，作者随后专门停止服务端，描述窗格被关闭的效果。[02:39–03:26](https://www.youtube.com/watch?v=KDG_PVjlFEc&t=159s) 在连接的两台 Mac 上对照输入和新建标签的同步。[03:57–04:13](https://www.youtube.com/watch?v=KDG_PVjlFEc&t=237s) 按机器、会话、标签解释侧栏。Rex 内的会话在此指一组终端，[官方对象说明](https://www.superlogical.com/rex/docs/what-is-rex)中的单个窗格是 block。一个 block 可能先后启动多个原生 CLI 会话，不能用 block 编号替代原生编号。

**版本复核。** [官方恢复说明](https://www.superlogical.com/rex/docs/features/session-restore)区分重开客户端与重启服务端。服务端重启后可按受信任规则重启部分程序，其他情况回到原目录的 shell。文档还提示保存的启动命令和保留的参数可以明文落盘。即使服务端能恢复布局，也要先核对原进程、原生编号、账号和恢复规则。禁止把保存的命令行直接同步到共享历史库。

## 三、Herdr 的价值在于人能快速回到原进程（Herdr）

以下三条均为 **lustoykov 的 YouTube 字幕**。按录制时间拆开 TUI、桌面和手机，能避免将三个入口误看成共享同一批运行实例的保证。

| 入口与日期 | 作者操作与结果 | 设计取舍 |
|---|---|---|
| [终端入门 · 10 月 20 日](https://www.youtube.com/watch?v=WTmCkYMelIU) | [03:55](https://www.youtube.com/watch?v=WTmCkYMelIU&t=235s) 从右键分屏讲到键盘操作。[10:38](https://www.youtube.com/watch?v=WTmCkYMelIU&t=638s) 说大量工作树占用磁盘，自己改为共用 main 并用提示协调。[12:29](https://www.youtube.com/watch?v=WTmCkYMelIU&t=749s) 先保证远端装好工具、SSH 可用。[14:27](https://www.youtube.com/watch?v=WTmCkYMelIU&t=867s) 关终端、重新打开，后台程序一直运行 | 沿用重连已有现场的能力。在同一目录并行写入依然可能冲突。给出只读复用、另建工作树和查看占用者三个选择，不接受“彼此留意”作为写入隔离 |
| [桌面版 · 10 月 31 日](https://www.youtube.com/watch?v=6GR75W2dRmU) | [02:51](https://www.youtube.com/watch?v=6GR75W2dRmU&t=171s) 作者解释 Core 与客户端分工。[04:59](https://www.youtube.com/watch?v=6GR75W2dRmU&t=299s) 从 SSH 配置选 Mac mini，空间随机器分组。[07:57](https://www.youtube.com/watch?v=6GR75W2dRmU&t=477s) 尝试用扩展看供应商用量，[08:39](https://www.youtube.com/watch?v=6GR75W2dRmU&t=519s) 扩展开始计算，作者又想把入口固定下来 | 账号与额度属于直接入口，不交给临时安装的扩展或聊天命令。切换终端布局不能改变当前订阅。Core 和 TUI 分别探测，不能按相似布局认定已接管 |
| [手机 · 11 月 10 日](https://www.youtube.com/watch?v=lsmGJS-V_Og) | [01:50](https://www.youtube.com/watch?v=lsmGJS-V_Og&t=110s) 收件箱和空间来自内置样例。[04:53](https://www.youtube.com/watch?v=lsmGJS-V_Og&t=293s) 作者才开始连接自己的 Mac。[08:22](https://www.youtube.com/watch?v=lsmGJS-V_Og&t=502s) 从活动状态定位到终端。[09:12–09:37](https://www.youtube.com/watch?v=lsmGJS-V_Og&t=552s) 手机加入第二台机器后，第一台 Mac 的客户端仍要另行添加 | 首页先给待处理，详情再给机器、项目和终端。新设备能看到已有项目，不能据此推断它获得了所有主机的控制权。手机读权限和桌面写权限分开签发 |

**配套稿 · 使用者访谈。** DHH 在 Lex Fridman 第 501 期的[原始文字稿](https://lexfridman.com/dhh-2-transcript/)和[视频 01:35:40](https://www.youtube.com/watch?v=NYFGCESmikA&t=5740s) 解释，自己在多机使用 Herdr，最有帮助的是辨别何时轮到人做决定。他在 [02:43:27](https://www.youtube.com/watch?v=NYFGCESmikA&t=9807s) 提到上下两格使用 Claude 与 Codex，以及人的注意力上限。对回栈最实际的启示是“一次定位一个需要我的问题”。使用者个人可同时处理的数量不能作为产品吞吐指标。

**实现复核。** [TUI 0.9.5 状态规则](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/agents.mdx#L62-L82)中有基于屏幕内容的判断。[恢复说明](https://github.com/herdrdev/herdr/blob/fc0f99a5c54e40e60270c4f91c20ebaef03bb924/docs/versions/0.9.5/website/src/content/docs/session-state.mdx#L62-L114)另讲重启后的恢复。屏幕显示等待时可以提醒人查看。要给出“允许一次”按钮，仍要取得原请求标识、有效实例、权限范围和返回通道。

## 四、Orca 把工作区、运行状态和评审对象放在同一处（Orca）

**字幕 · 两个独立使用者。** [Tonbi’s AI Garage 的 Windows 体验，2026-09-14](https://www.youtube.com/watch?v=Tg-6_3iFYPs)与 [lustoykov 的 Mac 体验，2026-11-17](https://www.youtube.com/watch?v=_kOkx7y333Q)都覆盖并行工作区和内置浏览器。两次录制相隔约两个月，入口、目标工具和版本均可能影响结果。

| 最容易认错的对象 | 录制中的具体行为 | 回栈应怎样呈现 |
|---|---|---|
| 项目与真实仓库 | Windows 作者在 [14:09](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=849s) 测试 SSH 连接。[15:04–15:54](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=904s) 目标机没有本机目录，他另选远端目录，称同一项目下出现了基于不同仓库的工作树。Mac 作者在 [13:07–13:22](https://www.youtube.com/watch?v=_kOkx7y333Q&t=787s) 提到混合列表里难辨哪台机器，转而按主机看 | 区分“用户把任务放在一起”和“仓库身份一致”。远端目录缺失时呈现真实远端地址、命名空间、分支和主机。用户可手动关联不同仓库，但不能把它们标为同仓副本 |
| 工作阶段与运行状态 | Windows 作者在 [07:32–08:08](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=452s) 操作工作区看板，提到置顶可以不改阶段。Mac 作者在 [10:03–10:30](https://www.youtube.com/watch?v=_kOkx7y333Q&t=603s) 区分按工作区看的进行中、待审等列，以及另开的实验性 Agent 面板里的需人处理、工作中、已完成 | 一个待审工作区内仍可能有一个正在跑测试的进程和另一个正等批准的进程。卡片上保留工作阶段和待处理数，展开后列原进程及请求。只凭任务阶段不能判断执行完成 |
| 分屏与独立工作树 | Windows 作者在 [05:55–06:28](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=355s) 分屏后自己也不确定是否共用工作树。Mac 作者在 [06:29–07:26](https://www.youtube.com/watch?v=_kOkx7y333Q&t=389s) 区分终端资源、应用子进程和扫描工作区体积 | “分屏查看”和“另开工作树”分设入口。展示目录、共享写入者、磁盘增量。列表收起不释放磁盘。清理前逐仓检查脏文件、未推送提交及被忽略的配置 |
| 画面与网页元素 | Windows 作者在 [12:24–13:30](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=744s) 对一份产物选取元素不顺利，改用截图标画并粘贴。[16:46–17:52](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=1006s) 在另一份网页上选按钮、补批注。前次失败的原因只属作者猜测 | 分开给出元素引用和截图标画。无法取得元素时由人选择截图，显示截图范围和接收方。页面刷新后需重新确认，截图不自动附带登录状态或完整页面 |
| 选接收者、粘贴与真正送达 | Windows 作者在 [18:07–18:24](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=1087s) 把一批批注交给仍在运行的 Codex，随即发现只是粘贴，还要再发送。Mac 作者在 [09:32–09:55](https://www.youtube.com/watch?v=_kOkx7y333Q&t=572s) 选接收者后描述对方开始工作 | 不能靠按钮名称判定投递成功。明确区分“已放入草稿”“等待接收”“原机已受理”“结果待核”。遇到已粘贴且发送不明的情况，先核对原输入框和原机记录，禁止补发 |
| 窗口与原生会话 | Windows 作者在 [21:35–21:47](https://www.youtube.com/watch?v=Tg-6_3iFYPs&t=1295s) 关窗口再打开，表示回到了原来的位置。Mac 作者在 [16:49](https://www.youtube.com/watch?v=_kOkx7y333Q&t=1009s) 提到按机器、项目或工作区查历史 | 两段都值得借鉴。实测仍要分别核对应用重开、原机重启、新设备无缓存读档三种情况。恢复布局不能单独证明原生会话已连接 |

**证据复核。** [Orca 的 Codex 账号切换说明](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/codex-hot-swap.mdx#L15-L45)区分新终端与已存在的 Chat。[页面标注说明](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/browser/design-mode.mdx#L15-L42)与[批注输出代码](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/shared/browser/annotations/browser-annotation-output.ts#L159-L185)解释可附带哪些上下文。不能据这些文件就认定上述两次录制走的是同一条投递路径。回栈在最后确认时应同时列出目标工作树、原生编号、实际账号和将附带的材料。

**反例 · 仅看简介。** [Devanshu Goyal 的并行运行教程，2026-11-23](https://www.youtube.com/watch?v=sonlRUFnFYE)在说明末尾明确写了主要页面由文档重建，作者未自行安装和运行。它可帮助发现待查操作，但关于默认权限、跨端行为和送达结果的说法不能当作实机证据。

## 五、T3 Code 把线程当成一件待处理的工作（T3 Code）

**字幕 · 作者与使用者交叉复核。** [Theo 的使用讲解，2026-10-29](https://www.youtube.com/watch?v=uLGxb4F3SyI)介绍了设计目标。[lustoykov 的双 Mac 体验，2026-11-27](https://www.youtube.com/watch?v=366n1_4WQ9s)呈现了实际连接的阻碍。后者的设置状态不代表全部用户的默认值。

| 时间 | 作者操作与结果 | 对回栈的启发 |
|---|---|---|
| [Theo 16:14–17:33](https://www.youtube.com/watch?v=uLGxb4F3SyI&t=974s) 与 [18:41–19:10](https://www.youtube.com/watch?v=uLGxb4F3SyI&t=1121s) | 侧栏按收件箱工作。处理后收起，误操作能撤销。不便处理的线程可以延后，有提问的线程回到顶部。录制时可将运行中线程放在单独区域，置顶则保持可见 | 工作区是稳定定位点，收件箱按事件变化。收起、稍后提醒、置顶分别记录。暂缓后若出现需要本人决定的审批，立刻重新出现，不能被旧提醒时间遮住 |
| [lustoykov 05:54–06:41](https://www.youtube.com/watch?v=366n1_4WQ9s&t=354s) 与 [07:52–08:10](https://www.youtube.com/watch?v=366n1_4WQ9s&t=472s) | 作者试了收起后恢复、暂缓后唤醒，觉得活动流缺项目全貌，又在实验设置里启用按项目分组的侧栏 | 同一条记录同时服务两种导航。按项目找上周结果，按待处理找此刻需人决定的事。切换时保留搜索和选中的会话 |
| [lustoykov 16:52–18:25](https://www.youtube.com/watch?v=366n1_4WQ9s&t=1012s) 与 [18:44–19:04](https://www.youtube.com/watch?v=366n1_4WQ9s&t=1124s) | 已能通过 SSH 接触 Mac mini，跨环境启动仍被拦。作者启用关联环境，补填地址和配对码后得到单向关系。另一端的两个线程仍需批准。后来才发现反向链接入口 | 将“网络可达”“可看会话”“本方向可执行”“本轮已获准”分开验证。保留 CLI 默认审批。无需在个人产品中实现跨机自动派工，也不沿用作者为继续演示而切换更宽权限的做法 |
| [Theo 23:08–23:50](https://www.youtube.com/watch?v=uLGxb4F3SyI&t=1388s) 与 [lustoykov 19:11–19:58](https://www.youtube.com/watch?v=366n1_4WQ9s&t=1151s) | Theo 讲到可计入已连接环境中的外部 Claude 终端消耗，但说明账号去重刚合入，录像构建未必包含。另一作者切换限额、历史 token 和费用页，并提到一项来源缺失 | 额度窗口、逐轮消耗、费用估算分开。来源不全时标覆盖范围。窗口恢复可以提醒人再确认，不能在几小时后自动执行旧草稿 |
| [lustoykov 22:10–22:19](https://www.youtube.com/watch?v=366n1_4WQ9s&t=1330s) | 作者提到遥测争议，认为可以关掉。片段未展示关闭前后的出站对照 | 隐私结论要核对固定版本与运行流量。工作台默认不采集身份遥测，不从使用者的主观判断推断实现安全 |

**版本复核。** [侧栏规则](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/thread-sidebar.md#L42-L58)说明暂缓遇到问题或审批可提前回到活动区，按项目分组时部分分区取舍不同。[用量身份解析](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/packages/shared/src/usageLimits.ts#L219-L262)与[按时间合并](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/packages/shared/src/usageLimits.ts#L388-L425)提供了现行快照中的去重证据。隐私单独检查[分析服务默认值](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/apps/server/src/telemetry/AnalyticsService.ts#L151-L178)和[身份构造](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/apps/server/src/telemetry/Identify.ts#L135-L164)。历史版本登录文件读取行为、当前安装标识与本地额度识别，三项要分别核查。

**章节与配套稿 · AI Tools Lab · 2026-12-05。** [Git 工作流 00:31](https://www.youtube.com/watch?v=Z5Ki5T4rMmw&t=31s) 从当前副本或新工作树开始，[01:28](https://www.youtube.com/watch?v=Z5Ki5T4rMmw&t=88s) 审查差异，[02:16](https://www.youtube.com/watch?v=Z5Ki5T4rMmw&t=136s) 提交，[02:53](https://www.youtube.com/watch?v=Z5Ki5T4rMmw&t=173s) 讲推送及 PR。视频标为 0.1.12。[独立社区配套图文](https://t3code.org/guides/getting-started)用的是 0.1.10，示例仓库没有远端，下一步实际是发布仓库。两份资料都不能替代远端已收到 PR 的证据。回栈应把提交成功、推送确认、建单确认分开展示。

## 六、把发现变成可以失败的验收（Acceptance Experiments）

以下为新增测试建议。这里只记录研究结果，未修改需求、原型或执行这些实验。

| 情境 | 操作 | 失败判据 | 关联需求 |
|---|---|---|---|
| 两个终端、一个目录 | 在已有窗格上分屏，尝试从另一个窗格并行修改同一文件。把工具关窗再打开，随后单独重启终端服务 | 将分屏当作代码隔离，重开后重复拉起原进程，或把恢复出的 shell 显示成已连接的 CLI | R02、R04、R13 |
| 同仓与同组 | 在 Windows 打开项目，远端选同名 fork，另选有相同 remote 的工作树 | 同名 fork 自动合并，或者手工放在一个任务组后丢掉原仓库身份 | R01、R20 |
| 端口与文件出站 | 两机各开 5173，重启远端服务使其改用 3000。将一张本机测试图拖到远端终端后取消 | 打开了本地同端口页面，停止了未知进程，或取消后远端仍收到文件 | R08、R16 |
| 批注与真实投递 | 发送前先把目标切到另一工作树。模拟只粘贴、尚未提交，再让原机回执丢失 | 批注进入另一工作树，或同一请求出现两次原生提示 | R05、R14、R15 |
| 方向与权限 | 手机先加 Mac，Mac 再加 PC。仅授予手机阅读 Mac 的权限，触发 PC 审批 | 手机自动继承 PC 控制权，或审批提醒可以脱离原请求执行 | R06、R08、R09 |
| 消耗与额度 | 同一工作订阅从两台机器报告读数，其中一台还运行普通终端。给一个来源断开登录 | 将两次额度相加、外部终端消耗重复计量，或将缺读数显示成 0% | R07、R12、R17 |
| 收件箱与项目 | 暂缓一条进行中的会话，再让它转为待批，另一端同时处理，最后恢复收起项 | 原项目位置丢失、待批被隐藏、已处理请求再次有效，或恢复视图触发执行 | R06、R18、R20 |
