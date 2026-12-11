# B 站横评与操作画面核查（Bilibili Evidence）

核查于 2026-12-08，北京时间。[设计入口](../README.md) · [已有功能对比](产品能力对比与集成决策.md) · [产品需求](../产品需求.md) · [验收用例](../开发与验证计划.md)

**最值得重看的片段是 [24:05](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1445)。** 作者能找到旧对话，尝试恢复时却看到已有写入者的错误。对回栈来说，会话列表里的每一行都要分别回答「能读到哪条」「现在由谁输入」「下一轮会发给谁」。从列表打开一条历史，默认只读就够了。

## 一、证据范围（Evidence Scope）

从指定视频及其相关推荐核对了 8 个 B 站条目的发布信息、简介、章节与可见评论。对下文两个主样本及 `_Moy_` 的对比另查了公开播放器的进度条预览和画内字幕。两条主样本的公开播放器响应没有返回可用的独立字幕轨。**没有连续观看全片或听取完整音轨。** 标注到秒的画面是抽样定位，可能与播放器落点相差数秒。对话编号、账号、权限和磁盘内容无法从缩略图核实。文中不复述模糊的小字，不把作者的主观结论当作跨版本事实。

| 主样本 | 可复核的依据 | 去重和适用范围 |
|---|---|---|
| [路客OPC 的三款应用横评](https://www.bilibili.com/video/BV1aGyfzLEc8/)，2026-11-24，29:07 | [分章数据](https://api.bilibili.com/x/player/v2?bvid=BV1aGyfzLEc8&cid=43884482336) · [预览时间索引](https://api.bilibili.com/x/player/videoshot?bvid=BV1aGyfzLEc8&cid=43884482336&index=1) · [置顶及作者回复](https://www.bilibili.com/video/BV1aGyfzLEc8/#reply321197574193) · [作者评分原图](https://i0.hdslb.com/bfs/new_dyn/3790801f019701d7e65890531d4c8ed63707051135994055.png) | 9 章。比较 T3 Code、Orca、Paseo。作者置顶图、作者回复和视频都来自同一位评测者 |
| [GoldenSpiderAI 的四款工作区对比](https://www.bilibili.com/video/BV1zC15zuEMY/)，2026-11-29，17:55 | [条目简介与原片声明](https://api.bilibili.com/x/web-interface/view?bvid=BV1zC15zuEMY) · [预览时间索引](https://api.bilibili.com/x/player/videoshot?bvid=BV1zC15zuEMY&cid=44009262752&index=1) | 简介指向用户提供的 [YouTube 原片 LiF75cnpSKM](https://www.youtube.com/watch?v=LiF75cnpSKM)。按同一个样本处理。下文时间取 B 站版，画内中英文由发布者提供。Herdr 段展示图形应用，不能据此推断 Herdr TUI 的协议能力 |

## 二、把一次切换拆成三个问题（Switching and Ownership）

[03:40](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=220) 开始的同会话切换测试，在 [04:15](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=255) 给了三个检查方向。能否切换、旧信息是否保留、是否产生额外消耗。第三件事在[观众评论](https://www.bilibili.com/video/BV1aGyfzLEc8/#reply325073572208)中也被单独提及。片段不足以测出实际扣费。应用里的同一条时间线可以串起多个后端会话。

| 回看位置 | 画面或作者描述 | 回栈需要证明的结果 |
|---|---|---|
| [02:39](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=159) 至 03:40 | 测试把工具兼容性单列，画面出现 Codex、Claude Code、Cursor 等选项 | R12、R13 把 CLI 支持、执行环境、登录配置、账号主体、推理偏好分开核验。菜单里某项可见，只能证明有入口 |
| [07:21](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=441) 至 [07:47](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=467) | Orca 中已有设计文档，出现选择与启动新会话的弹窗。作者称需新建并承接前文。本段可见 Cursor 选项，不能视作 Codex 与 Claude 双向测试 | R19 的交接预览要标出源会话、接收工具、账号、选中内容、排除内容和预算。确认创建后保留原会话，发送数仍为零 |
| [08:30](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=510)、[13:22](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=802) | 作者在当时的 Paseo 使用路径中未能做到原屏切换。总结卡将 T3 的界面连续性与 Orca 的另建会话区分开 | 用一个任务容纳多条原生会话。切换后在时间线上插入交接记录，能一键回到原始问答。新的服务商和付款身份常驻输入框上方 |
| [09:27](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=567)、[10:59](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=659)、[12:45](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=765) | 设置页、配对码、手机画面、电脑与小屏显示同类会话。作者对三款工具的移动体验均给满分 | R03、R09 分两轮测。先让原机在线验证查看，再关闭原机并换到空缓存设备测试历史。配对成功不能替代第二轮 |
| [13:49](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=829)、[18:15](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1095) | 演示跨工具交接和自行拆分任务。任务包括优先级的创建、修改、展示与保存 | 只借用交接可追溯和验收清单。个人工作台把两份代码的改动与测试并排，启动、发送、批准仍由本人决定 |

### 会话归集压力测试（Import Stress Test）

视频在 [20:21](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1221) 开始讨论会话归属。建议连续复查以下四组片段，尤其留意同一会话的**发现、读取、独占写入、原端可见**是否分别成功。

1. [21:47](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1307) 至 [22:40](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1360)。先看原生应用，再在 T3 Code 添加项目。作者总结为新建的 Codex 对话能回原生客户端找到，在其测试路径里未能直接导入原有对话。需要分别验两个方向，且视频中的短对话不足以验证长历史。
2. [23:12](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1392) 至 [24:05](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1445)。Orca 侧栏出现不同查找范围，随后执行恢复，报错行能辨认出 `already has an active writer`。可确认本次遇到写入冲突。错误来源、释放时机和哪一方持有写权仍需原生日志证明。
3. [24:16](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1456) 至 [25:09](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1509)。作者谈到退出 Codex 后再操作，并在原生客户端查看变化。置顶回复称新消息可回到 Codex。不能由此推出两个界面可同时写，或应用退出后锁一定释放。
4. [25:20](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1520) 至 [27:11](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1631)。Paseo 中能看到项目历史、搜索和候选列表，作者报告索引表现不理想。失败可能来自范围、路径、索引或具体版本。单次搜索无结果不能作为记录已删除的证据。

**与上游资料互证。** 三处结论需要限制适用范围。

- [T3 欢迎页导入说明](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/welcome-page.md#L37-L44)列出另一条有限导入路径。它有时间、内容和数量限制。需要用同一批样本分别测欢迎页与已有项目入口，记录是否只是文本副本，以及原生编号有没有保留。
- [Paseo 交接实现](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/provider-switch/handoff-context.ts#L99-L174)会构造裁剪后的上下文。横评发布于 11 月 24 日。[11 月 30 日的变更](https://github.com/getpaseo/paseo/pull/11410)把时间线移进主机数据库。[12 月 3 日的 0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0)已明确支持原聊天内切换服务商。视频中的旧得分不可沿用。还要独立核对[原生会话导入](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/provider-session-import.ts#L15-L65)是否触发恢复，避免浏览历史就申请写权。
- [Orca 本机、WSL 与 SSH 入口差异](Orca与Paseo深度拆解.md)见 O06、O07。视频里的桌面体验需在 Windows 原生、WSL、macOS 分别验证。外部进程占用时保留「查看历史」「定位原窗口」「重新检查」，禁止代替用户终止现有进程。

## 三、为什么不能照搬总榜（Score Audit）

[28:36 的画面](https://www.bilibili.com/video/BV1aGyfzLEc8/?t=1716)与[作者置顶图](https://i0.hdslb.com/bfs/new_dyn/3790801f019701d7e65890531d4c8ed63707051135994055.png)均列 T3 Code 95、Orca 93、Paseo 70。图中有两套权重。上表将会话持久化与迁移写为 10%，八项合计 105%。下方图例将这一项写为 5%，八项合计 100%，按「单项分 ÷ 5 × 权重」能复算总分。

| 分数来源 | T3 Code | Orca | Paseo |
|---|---:|---:|---:|
| 同一界面切换工具，25 分 | 25 | 20 | 0 |
| 其余七项小计，75 分 | 70 | 73 | 70 |
| 按下方权重复算 | 95 | 93 | 70 |

**差距主要来自如何切换工具。** 将这一项拿掉，Paseo 和 T3 的其余七项同分。原评测还有 25 分分给跨工具协作及自动编排，两项三款均满分。对个人 ADE 而言，工作与个人账号隔离、原机关闭后无缓存阅读、保留审批和安全写入都应独立验收。任一失败都影响能否用于工作项目，不能用别项高分抵消。

## 四、两种终端和两种应用的同源视频（Terminal and App Walkthrough）

以下为 [BV1zC15zuEMY](https://www.bilibili.com/video/BV1zC15zuEMY/) 的预览帧与画内字幕。四个段落分别始于 00:25、05:15、09:14、13:25。涉及速度、稳定性和喜好的描述仅说明作者感受。

| 回看位置 | 可观察行为 | 借鉴与验证 |
|---|---|---|
| Rex [01:35](https://www.bilibili.com/video/BV1zC15zuEMY/?t=95)、[01:55](https://www.bilibili.com/video/BV1zC15zuEMY/?t=115) | 左侧项目下有多个终端，演示者解释堆叠图标随当前工具变化 | 项目概览可以压缩成一行。展开后逐个显示终端所属机器、目录、工具、正在等待的动作。图标不能证明实际账号 |
| Rex [02:25](https://www.bilibili.com/video/BV1zC15zuEMY/?t=145) → [02:38](https://www.bilibili.com/video/BV1zC15zuEMY/?t=158) | 作者用递增计数器演示退出再回到界面，后一个画面计数已推进。另有 [04:24](https://www.bilibili.com/video/BV1zC15zuEMY/?t=264) 至 [04:44](https://www.bilibili.com/video/BV1zC15zuEMY/?t=284) 的停服务与其他机器说明 | 用同一实验分开关闭客户端、停止终端服务、关闭执行机。记录进程启动时间、计数和归档位置。计数推进只支持客户端离开后工作仍在推进的判断 |
| Rex [02:53](https://www.bilibili.com/video/BV1zC15zuEMY/?t=173)、[03:03](https://www.bilibili.com/video/BV1zC15zuEMY/?t=183)、[03:13](https://www.bilibili.com/video/BV1zC15zuEMY/?t=193) | 手机滚动时桌面并排可见，作者描述鼠标返回终端的接手动作，手机出现多个窗格缩略图 | 手机先显示标题、最后活动和待处理原因，内容缩略图默认关闭。独立保存两端阅读位置。悬停最多改变焦点提示，不能授予写入权或确认审批 |
| Herdr [05:55](https://www.bilibili.com/video/BV1zC15zuEMY/?t=355)、[06:25](https://www.bilibili.com/video/BV1zC15zuEMY/?t=385)、[06:35](https://www.bilibili.com/video/BV1zC15zuEMY/?t=395) | 侧栏列出活动状态，同一项目下并列两个终端，右侧可见 Claude Code 界面 | 给经常留在终端的人保留原生输入与快捷键。总览点选任务定位到对应窗格，工具、账号、目录跟随焦点。无需把所有终端转写成工作台聊天 |
| Herdr [07:33](https://www.bilibili.com/video/BV1zC15zuEMY/?t=453) 至 [08:33](https://www.bilibili.com/video/BV1zC15zuEMY/?t=513) | 镜头转到官网及多种布局样例 | 可以预设「终端并排」「代码审阅」等布局，绑定同一个会话。官网展示的外观不足以证明终端可以嵌入第三方产品 |
| T3 Code [10:02](https://www.bilibili.com/video/BV1zC15zuEMY/?t=602)、[10:32](https://www.bilibili.com/video/BV1zC15zuEMY/?t=632)、[12:23](https://www.bilibili.com/video/BV1zC15zuEMY/?t=743) | 作者展示服务商选择与使用情况，把侧栏描述为待办清单 | 以待批、待答、失败、未读聚合任务。订阅限制与每轮实际消耗分开。展示多家服务商不等于能验证同服务商的多份订阅 |
| Orca [14:24](https://www.bilibili.com/video/BV1zC15zuEMY/?t=864)、[15:04](https://www.bilibili.com/video/BV1zC15zuEMY/?t=904)、[15:34](https://www.bilibili.com/video/BV1zC15zuEMY/?t=934) | 聊天界面设置、打开 Markdown 文件、创建新工作树的说明 | 让任务保留代码目录、临时终端与交付物。创建前展示目标路径与分支，关闭面板时保留工作树。只有显式清理才能移除目录 |

## 五、补充材料与反例（Additional Samples）

| 资料 | 实际核对内容 | 可用于什么判断 |
|---|---|---|
| [大力Thinking，09-15](https://www.bilibili.com/video/BV1xFe56uEvx/) | 作者简介将工作树、终端、浏览器和审查合在一个工作区。[观众讨论](https://www.bilibili.com/video/BV1xFe56uEvx/#reply314110076673)质疑多套一层的价值 | 回栈应测从待批到原终端、从失败到代码行各少了几步。仅增加终端标签无法证明有收益 |
| [code炀，11-01，T3 作者演示的剪辑版](https://www.bilibili.com/video/BV1wyx46EES8/?p=1&t=805) | 简介与 P1 分章分别标出 08:43 多机、13:25 收件箱、33:13 附件与上下文快照。简介披露删去赞助段并以 AI 配音 | 对照[原视频](https://www.youtube.com/watch?v=uLGxb4F3SyI)时不能照搬剪辑时间，也不能算作第二位独立评测者 |
| [工藤小天i，12-01](https://www.bilibili.com/video/BV14P1ezqEig/?t=247) | 简介、分章将 04:07 遥测、06:14 工作树、08:35 订阅分列 | 用于设计设置、并发与出站检查。作者讲解关闭方式不能证明当前版本关闭后无流量 |
| [不确定体验局，12-03](https://www.bilibili.com/video/BV1AFkrzCEH1/) | 简介明确使用 16 GB Mac、同一网页仓库、Pi 测试 Orca 与 Paseo | 复用同仓与同任务的对比方法。Pi 样本不替代 Codex 和 Claude，宣传中的隐私结论仍需独立核对 |
| [oil欧呦，12-04](https://www.bilibili.com/video/BV1PMkszAEAV/#reply322533379025) | 一位观众描述创建后台角色后，原 Codex 客户端出现不可输入的会话 | 作为占用复现线索。产品、版本、连接方式和原因尚未证实，不能当成普遍缺陷 |
| [\_Moy\_，12-07](https://www.bilibili.com/video/BV1juCVzdEik/) | 简介强调功能完整与操作复杂之间的取舍。[02:40](https://www.bilibili.com/video/BV1juCVzdEik/?t=160) 的预览谈到标签，[评论](https://www.bilibili.com/video/BV1juCVzdEik/#reply326287857712)报告切换后侧栏项消失 | 先给简单默认视图。切换任务后保持筛选条件和定位，若列表变空说明原因，提供清除筛选。不能由评论断言会话已丢失 |

## 六、对回栈最有用的三组对照实验（Product Checks）

1. **同一任务换工具。** 准备一段开头有独特标记、中间含失败输出、末尾有未发草稿的测试会话。分别执行切回原窗口、原生恢复、换 CLI 交接。记录各次原生编号、执行目录、付款身份、传入片段、已报告的缓存与输入用量。只有最后一项应产生新原生会话。所有打开和预览操作的提示投递数为零。对应 R04、R12、R17、R19。
2. **同一会话争写。** 让官方 CLI 持有原会话，在另一台已配对电脑打开同一条目。验证两边能读，外部持有时工作台不可发。原端退出后重查状态，模拟另一进程抢先获得输入权。仍有冲突就停在只读。无可靠持有人证据也按只读处理。对应 R02、R04–R06。
3. **同一终端三种离开。** 用测试项目的计数器分别测退出前端、停止终端后台、整机关机。第一组测原进程是否存活，第二组测画面回放和按编号恢复，第三组在无缓存新机上读已确认的完整记录。三组分别给出结果，不共用一个「已恢复」标签。对应 R03、R04、R09。
