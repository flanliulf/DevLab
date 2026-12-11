# 五款工具的真实使用分歧（X Field Notes）

2026-12-08。 [五款工具专题](五款工具专题对比.md) · [首轮社区调研](近期体验与故障样本.md) · [终端接口核查](Herdr与Rex终端复用核查.md)

最有用的一组反馈来自同一个人。先期待 Rex 能改善多机会话协作，两天后回到 Herdr。已有工具已经覆盖两台设备，换工具带来的收益不够大。这是一个可以复现的选型问题。**当用户保留已有终端，只多开一个总面板时，能否更快地找到待处理任务、确认账号和看到结果？**

## 一、同一需求下的相反体验（Contrasting Experiences）

下表依据 X 检索返回的公开帖文摘录归纳，不引用截断后的内容。原帖链接用于回查。少量帖文含第三方产品自荐、预测和未经核实的因果推测，只取可明确归属的部分。没有把作者提到的星数、下载量、限额和主观流畅度当作测量结果。

| 证据 | 反馈与适用范围 | 回栈可以怎么验证 |
|---|---|---|
| [12-05 @victor_wu](https://x.com/victor_wu/status/2129217382233342311) · [12-07 @victor_wu](https://x.com/victor_wu/status/2129821442930036766) | 同一位使用者先因看重会话通信准备迁往 Rex，两天后又回到 Herdr。两台机器和既有网络、手机工具已能覆盖实际需要。前帖是意向，后帖才是试用判断 | 不要强制迁移。原终端保持不变，分别测只查列表、回到原窗格和查看异机结果需要几步 |
| [12-07 @keitheis](https://x.com/keitheis/status/2129760259875189126) · [12-07 @rainbend01](https://x.com/rainbend01/status/2129946090258788842) | 一位用户觉得 Rex 的平铺标签难看出十多个相关任务之间的来历，偏好 Herdr。另一位回复者已投入很多自定义配置。这两条在同一讨论中 | 主界面保留项目与来源关系，给手工交接标父会话。布局可随时还原。不能因没有亲缘证据就推断派工关系 |
| [12-03 @bylixing](https://x.com/bylixing/status/2128424982283698580) | Herdr 重度使用者仍向新手推荐应用形态。他自己要维护工作树、通知和设备接入，认可 Orca 的工作树处理 | 终端接入优先补齐项目、工作树、通知和查证。首日试用不要求用户写插件，一条新任务可以开独立分支 |
| [12-05 @ValchanovIliya](https://x.com/ValchanovIliya/status/2129012673270743227) | 同时运行约十个 Claude Code 会话的人为 Rex 写了会话状态清单，点击回到不同标签里的目标窗格。属于个人扩展自述 | 造十条同名 CLI 任务，改变标签顺序和焦点。对一条待批和一条已结束记录，分别测试准确跳转及失效说明 |
| [12-07 @zujingpgg](https://x.com/zujingpgg/status/2129864164244103645) | 一位使用者在 Rex 连接 Ubuntu 时额外引入终端浏览器，在另一窗格看远端页面。这是组合用法 | 保留页面运行主机和网络来源。预览远端 5173 前查到服务所属任务，不能把 Mac 的同名端口当成 PC 上的站点 |
| [12-07 @mitchellh](https://x.com/mitchellh/status/2130050786050908635) · [12-07 @mitchellh](https://x.com/mitchellh/status/2130075599268134983) | Rex 作者预告 Lua 执行和管理员策略。第一帖解释将自动操作放进可见的最小化区块，第二帖明确写的是后续版本 | 把扩展触发者、目标和操作留痕。实际连接先检测已装版本能力，不能靠预告承诺策略可用 |
| [12-08 @LukaRadisic](https://x.com/LukaRadisic/status/2130179709317349482) | T3 用户报告服务升级重启使多条长线程重新准备上下文，消耗了 Gemini 额度。这是个人报告，无法从该帖推断 Codex 或 Claude 的扣费结果 | 升级前后对照七条长会话。将恢复界面、恢复日志、启动模型请求分别计数。未经确认，最后一项为零 |
| [12-08 @whereisanshul](https://x.com/whereisanshul/status/2130179891555602923) | T3 手机通知同时覆盖问题、审批、失败和完成。作者只想优先接收前两类，且反馈电脑处理后手机还显示提醒 | 按事件种类静音。电脑作出决定后让另一端同一请求退场。读过、已处理、已过期分别保存 |
| [12-05 @I_am_oil_oil](https://x.com/I_am_oil_oil/status/2129080153192169779) · [12-02 @awefar_ai](https://x.com/awefar_ai/status/2128104819244290443) | Orca 用户认同独立工作树和子话题进度，另一位试用者却觉得 Orca 太重，也不习惯 T3 的交互。两条都是主观体验 | 测试首页只保留订阅、任务、待处理、选中任务详情。工作树隔离可以默认提供，更多工具按选择出现 |
| [12-07 @AI_jacksaku](https://x.com/AI_jacksaku/status/2129891236995895424) | Orca 插件推荐者特别提到一键跳转审查队列和侧栏标题整理。只证明有此需求与推荐，未验插件安全性 | 把审查队列做成本地基础能力。先按仓库、任务和上次动作自动标注，再允许用户改标题，不用标题定位进程 |
| [12-02 @qizong007](https://x.com/qizong007/status/2128112814934122740)（旧样本） · [12-03 @Yonah_x](https://x.com/Yonah_x/status/2128297881111232924) | 一位比较四款产品后重视两台电脑、两台服务器、跨手机系统和统一入口，另一位认可 Paseo 跨端界面的一致性。两者都未检验原机关机后的完整阅读 | 手机沿用项目名、会话标题、机器与执行状态。分别做在线配对和关机后空缓存读取，移动端看起来一致不能替代后者 |
| [12-05 @tlittlefan](https://x.com/tlittlefan/status/2129093674625868021) | Better Paseo 作者表示因日常不便开发扩展，也向上游反馈 SDK 问题。属于作者自述 | 先提供可保存的视图与快捷键，后续再评估第三方扩展。扩展默认拿不到终端输入和登录配置 |

## 二、哪些反馈能与实现相互核对（Cross-checks）

- **移动提醒。** [T3 的手机通知说明](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/mobile-notifications.md#L3-L20)区分连接与后台推送。另一设备查看并不会静音手机。文档能解释部分现象，不能证明处理后的每条重复提醒都有同一个原因。回栈首版手机只读建议先验证应用内状态同步，单独评估系统推送的出站依赖。
- **回到窗格。** [Rex 方法表](https://www.superlogical.com/rex/docs/reference/api)的区块枚举和视图是不同数据。跳转前重查最新位置。更多证据见[接口核查](Herdr与Rex终端复用核查.md)。Herdr 与 Rex 的状态报告均不能作为授权凭证。
- **工作树与负担。** [Orca 15:25](https://www.youtube.com/watch?v=LiF75cnpSKM&t=925s)的创建路径和 [16:59](https://www.youtube.com/watch?v=LiF75cnpSKM&t=1019s)的资源入口说明了从创建到清理要管理的对象。重度用户可以展开资源，普通列表只在磁盘紧张时提示。
- **终端之外的跨端能力。** [Paseo 配对演示](https://www.youtube.com/watch?v=zj0v5Czme3w&t=792s)表明要区分手机已配对、电脑可访问和目标会话可输入。对手机端的主观好评不构成额外权限的授权。

## 三、查询、筛选与去重（Method）

用 x-arc-research 2.0.0 调用 last30days 4.1.0 的 X 检索。范围按引擎返回为 2026-11-08 至 2026-12-08。每行分别计返回量和引擎筛选后的数量。引号代表额外的精确词检索。前四组混合检索后，又逐个使用了产品名，避免长主题让有用记录漏掉。

| 查询组 | 实际查询词 | 返回 | 初筛 |
|---|---|---:|---:|
| Herdr Rex 终端和多端连接 | Herdr Rex、Rex terminal superlogical、Herdr Core TUI、Rex 终端 Herdr | 27 | 8 |
| 三款开发环境实测 | Orca Paseo T3、T3 Code worktree、Orca terminal Codex、Paseo daemon | 20 | 0 |
| 两种终端连接 | Rex terminal、Herdr TUI、Herdr desktop、Rex SSH | 28 | 0 |
| 三款应用与终端 | Herdr Orca、Rex T3 Code、Paseo terminal、Orca T3 Code | 25 | 0 |
| Paseo | Paseo Claude Code、Paseo Codex、Paseo 远程、"Paseo" | 25 | 13 |
| T3 Code | T3 Code 账号、T3 Code 会话、T3 Code 切换、"T3 Code" | 31 | 19 |
| Orca | Orca 终端、Orca 会话、Orca Claude Code、"Orca" | 14 | 13 |
| Herdr | Herdr 新版、Herdr SSH、Herdr 会话、"Herdr" | 35 | 19 |
| Rex terminal | Rex 终端、Rex Herdr、Rex terminal SSH、"Rex terminal" | 27 | 15 |

合计 232 条返回，87 条通过引擎初筛，按帖子 ID 去重后为 79 条，来自 59 个账号。其中 7 条与上一轮的 22 条重叠，72 条为本轮新检得的候选。另有 3 条字面线索未计入。79 条中包含无关的同名消费品、其他语言中的普通词、转帖和营销，不能把它们都算成产品评价。

人工选入上表的有 **17 条帖子、15 个账号**，以可辨认的使用动作、受阻情境或明确标记的作者预告为准。与上轮有交集的条目标为旧样本。帖子日期按检索回传。依据公开摘录核对，未逐一重放所有原帖和附件，不能用这组样本推算市场份额、偏好比例或版本稳定性。
