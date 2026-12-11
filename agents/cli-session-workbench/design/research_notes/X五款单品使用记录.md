# 五款单品的 X 使用记录（Product Field Notes）

2026-12-08 · [资料筛选](单品资料索引.html) · [本轮结论](单品调研增补.md) · [上轮 X 体验](X五款工具使用反馈.md)

本篇从产品官方、作者、贡献者、重度使用者和第三方扩展开发者的帖子中提取具体操作。每条只归入最能说明问题的一款产品。涉及多个工具的帖子只取与该产品有关的使用片段，单独的疑问、转述和推广不作为性能结论。下列简短主题是中文索引名，正文为转述，右侧是给回栈的建议。

共选入 **52 条未纳入前两轮候选集的新帖，来自 43 个账号**。入选帖文日期从 2026-11-02 到 2026-12-08。检索方法与缺口见文末。

## 一、Herdr 的状态、布局与手机入口（Herdr）

| 原帖与日期 | 材料与主题 | 帖文中的具体情境 | 对回栈的建议 |
|---|---|---|---|
| [11-09 @herdrdev](https://x.com/herdrdev/status/2119921157801652245) | 官方说明 · 先查手机连的是哪套服务 | Herdr 发布移动端时说明可定位待处理终端，首发支持 Core，当时未接入 TUI。 | 配对前显示服务类型，不允许同名空间自动串接。 |
| [11-06 @herdrdev](https://x.com/herdrdev/status/2118730335303164238) | 官方说明 · 保留已有终端习惯 | 项目方说明桌面版使用真实终端，讨论如何保留快捷键和自定布局。 | 接入前后比对中文输入、组合键、复制和鼠标选择。 |
| [11-06 @aliez_ren](https://x.com/aliez_ren/status/2118674452049457490) | 使用反馈 · 升级 Core 与重启整机 | 用户重视更新 Core 时保留运行和 App 的自由布局。该帖未演示断电。 | 分别停查看器、更新服务、重启系统，核对进程启动时间。 |
| [11-15 @tahasdx](https://x.com/tahasdx/status/2121881153686687955) | 用户改造 · 侧栏合并空间和工作树 | 作者改装 Herdr App 侧栏，在一个视图看空间与工作树内的会话，另加快捷查找。 | 按工作树折叠，同名分支常显仓库和机器。 |
| [11-10 @suversal](https://x.com/suversal/status/2120118914751627460) | 使用反馈 · 多个项目共用工作台 | 作者从频繁切 Ghostty 窗口改为集中看运行与等待，并保留自己的 shell 工具。 | 先发现已有环境，接入不改 shell 初始化文件。 |
| [11-10 @victor_wu](https://x.com/victor_wu/status/2120119142846001583) | 使用反馈 · 谁在做哪部分工作 | 用户维护任务分工表以减少重复转述，尤其在多个工作进程共存时。 | 只展示可证实的来源、职责与阻塞，不增加自动派工。 |
| [11-15 @kevinzhow](https://x.com/kevinzhow/status/2121843844077736356) | 使用反馈 · 从另一入口发起后回终端观察 | 用户把编程交给 Herdr 中的 CLI，以便直接观察实际进度。帖中的模型表现归因未经对照。 | 清楚标记外部发起和当前输入者，允许定位，不自动占用。 |
| [11-07 @thejingtao](https://x.com/thejingtao/status/2118902833416393107) | 第三方扩展 · 移动键盘遮挡上文 | Herdr Anywhere 发布者列出后台提醒、键盘展开保留上一条回答、附件等改动。 | 手机窄屏要单验长输出和键盘遮挡，通知隐藏命令与项目名。 |
| [11-07 @xiaomovps](https://x.com/xiaomovps/status/2118944876658335775) | 第三方扩展 · 辨认社区手机客户端 | 用户介绍另一个 iPhone、iPad 客户端 HerdrChat，容易与官方同类应用混淆。 | 配对记录写明客户端、版本和范围，撤销时能分开。 |
| [11-17 @meow2149](https://x.com/meow2149/status/2122611508396069052) | 社区转述 · 何时不值得替换已有终端 | 作者整理社区讨论，认为成熟的 tmux 配置迁移成本高，新用户看重状态和通知开箱可用。 | 初次试用允许只登记目录，避免先要求迁移所有会话。 |

**交叉核查。** [官方移动端说明](https://herdr.dev/mobile/)和[终端协议核查](Herdr与Rex终端复用核查.md)可用于区分官方移动端、第三方移动端与 TUI。测试时记录客户端实际连接的服务端，再比较用户报告的空间和窗格数量。桌面布局相似不构成相同后端的证据。

## 二、Rex 的程序报告、渲染和客户端（Rex）

| 原帖与日期 | 材料与主题 | 帖文中的具体情境 | 对回栈的建议 |
|---|---|---|---|
| [11-17 @thrawn01](https://x.com/thrawn01/status/2122689273514098828) | 用户改造 · 早期恢复依赖自写脚本 | 11 月 17 日的用户用 CLI 和 Lua 补恢复能力。此例早于后来的协议发布。 | 保存版本与启用规则，不能把用户脚本算成默认能力。 |
| [11-25 @mitchellh](https://x.com/mitchellh/status/2125713695233970521) | 作者说明 · 服务器重启后的恢复报告 | Mitchell 介绍与 Herdr 协作的 OSC 7577。程序可以上报恢复信息，具体 CLI 仍需逐一支持。 | 无报告时只呈现可证实的终端状态。 |
| [11-14 @marquisehurtt](https://x.com/marquisehurtt/status/2121547331342373002) | 第三方扩展 · 程序主动报告状态 | o8 作者描述应用上报工作、待审、失败状态，终端据此发通知。 | 上报内容只作提示，审批必须回查原始请求。 |
| [12-08 @dani_avila7](https://x.com/dani_avila7/status/2130104174029193491) | 使用反馈 · 命名与跨窗格操作分开 | 用户说明两个集成开关分别允许工具学习操作其他窗格、按任务改标题。 | 改名能力不应附送查看其他终端或运行命令的许可。 |
| [12-04 @oppili](https://x.com/oppili/status/2128821570776760384) | 用户改造 · 替代客户端与协议维护 | 作者自述用 Rust 和 GPUI 制作画布客户端，依赖自行推测的通信细节。 | 先查官方接口版本，失配回退只读，不能承诺非公开协议兼容。 |
| [11-24 @almonk](https://x.com/almonk/status/2125294789298188324) | 使用反馈 · 选网页元素送入目标窗格 | 用户描述 terminal-browser 选取元素后向 Rex 窗格提供上下文。 | 预览要带页面来源、接收会话和脱敏内容，发送前重验。 |
| [11-24 @mitchellh](https://x.com/mitchellh/status/2125290821394276589) | 作者说明 · 浏览器插件也是图形压力测试 | Rex 作者指出第三方终端浏览器帮助发现部分图形渲染性能问题。 | 测大量输出与图像共存时输入延迟，允许停用预览。 |
| [12-08 @aup](https://x.com/aup/status/2130180761684942983) | 使用反馈 · 字体体验影响去留 | 一位用户因字体呈现不满意，在调整后仍回到原终端。 | 用中英混排、全角字符、符号和多行粘贴做回归样本。 |
| [11-17 @mitchellh](https://x.com/mitchellh/status/2122731286175580550) | 作者说明 · 区分 Windows 预览客户端 | 11 月 17 日作者宣布 Windows 客户端进入 Alpha。 | 兼容性记录按客户端、服务端和系统分别填写。 |
| [12-03 @mitchellh](https://x.com/mitchellh/status/2128542537535365125) | 作者说明 · 服务端可运行不等于桌面端可用 | 12 月 3 日发布帖区分正式客户端、仍在测试的客户端与支持的服务端。 | Windows 原生、WSL 发行版、Mac 三种执行位置独立验证。 |

**交叉核查。** 先有个人恢复脚本，再有协议发布，两类材料不能混在一起。[程序恢复协议](https://www.superlogical.com/rex/docs/build/program-resume)要求程序提供恢复信息。[实际支持表](https://www.superlogical.com/rex/docs/features/session-restore)另列适配情况。[程序状态协议](https://www.superlogical.com/rex/docs/build/program-status#security)提示屏幕输出不可信。不要把“可恢复”“在工作”“需要批准”合成一个可信状态。

## 三、T3 Code 的线程、工单与多机记录（T3 Code）

| 原帖与日期 | 材料与主题 | 帖文中的具体情境 | 对回栈的建议 |
|---|---|---|---|
| [11-09 @vista8](https://x.com/vista8/status/2119664801546916266) | 使用反馈 · 首次导入的完整性错觉 | 用户感觉初始化把 Claude 和 Codex 线程都带进来了。帖子没有比较中间工具和附件。 | 导入结果显示范围与省略项，另用长会话核对。 |
| [11-03 @indie_maker_fox](https://x.com/indie_maker_fox/status/2117558071887368587) | 使用反馈 · 从工作台回到官方客户端 | 用户称新建会话也能在 Codex 找到，外出时更喜欢手机界面。 | 分开测原生导入与反向可见，两边各查原生编号。 |
| [11-10 @CyanCloud77](https://x.com/CyanCloud77/status/2120094414966267993) | 使用反馈 · 把新工作放在家中主机 | 用户从 Mac 将新工作交给家中主机，减轻本机负载。 | 展示建议执行位置，新任务由人选机，旧会话不能改目标。 |
| [11-06 @mr_easonyang](https://x.com/mr_easonyang/status/2118657737987080249) | 使用反馈 · 工具调用怎样折叠 | 一位迁入用户把侧栏组织、工具调用和下级任务展开方式列为重要差异。 | 保留失败摘要和退出码，原始输出按需展开。 |
| [11-05 @yihui_indie](https://x.com/yihui_indie/status/2118223142514770005) | 用户疑问 · 订阅使用是否加快 | 用户感觉 Claude 额度消耗较快并提问，没有提供同输入的对照数据。 | 按同一提示与历史长度复测，分开记录工具、缓存和额外请求。 |
| [11-10 @jullerino](https://x.com/jullerino/status/2120263836746060195) | 发布说明 · 语音可以落到不同设备 | 移动版介绍列出本机听写、发到配对电脑转写和主动选择云端三条路径。 | 转写前写明处理位置，离线不自动转向云端。 |
| [11-17 @bil0090](https://x.com/bil0090/status/2122724977367748855) | 发布说明 · 工单和开发线程互链 | 发布者介绍 nightly 中的工单页和关联线程，手机功能仍以预告口径出现。 | 记录远端工单来源，检验取消关联不会删除线程。 |
| [11-25 @jullerino](https://x.com/jullerino/status/2125495369291477159) | 发布说明 · 多仓项目来自多种入口 | 发布介绍列出仓库集合、工作区文件和子模块，强调一轮可跨多个仓库。 | 逐仓展示基线、写入和测试范围，部分失败时保留其他成果。 |
| [11-26 @VeknQAQ](https://x.com/VeknQAQ/status/2125847408009760861) | 社区转述 · 第三方额度接口会消失 | 用户追踪了两个与 Antigravity 相关的修订。发帖当时的合入状态后来发生变化。 | 接口撤销显示不可用，不猜零值，不借用其他客户端身份。 |
| [11-17 @vista8](https://x.com/vista8/status/2122598270920966380) | 使用反馈 · 官方订阅与其他计费方式并存 | 用户在工作台之外另配工具区分 Claude 的其他来源和官方订阅。 | 账号、CLI、计费来源分栏，禁止只按模型名归账。 |
| [11-17 @paukraft](https://x.com/paukraft/status/2122772866655560087) | 第三方扩展 · 空闲机器会休眠 | 第三方项目作者把云机器加入 T3 Code，空闲时让其休眠以减少开销。 | 显示最后在线时间与唤醒成本，打开历史不得触发开机。 |

**交叉核查。** [欢迎页导入限制](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/welcome-page.md#L37-L44)能解释“列表看似全了，工具和附件却没跟来”。另核对了 [#43026](https://github.com/pingdotgg/t3code/pull/43026) 和 [#43087](https://github.com/pingdotgg/t3code/pull/43087)，核查时均已合并。前者移除一条服务商内部额度读取路径，后者调整客户端标识和版本限制。这两处特指 Antigravity，不外推到 Codex 或 Claude。

## 四、Orca 的代码副本、消息和清理（Orca）

| 原帖与日期 | 材料与主题 | 帖文中的具体情境 | 对回栈的建议 |
|---|---|---|---|
| [11-21 @knoxtwts](https://x.com/knoxtwts/status/2124065031998591179) | 使用反馈 · 实现与审查隔离 | 用户将 Claude Code 开发和 Codex 复核放在各自代码副本中。 | 审查页注明看到的提交和未提交差异，确认不是另一份旧代码。 |
| [11-02 @orca_build](https://x.com/orca_build/status/2117356388762677739) | 官方说明 · 排队、插话与改顺序 | 产品账号介绍在运行中排下后续内容、调整顺序或即时引导。 | 保留可编辑草稿。明确插话是否立刻交给原进程。 |
| [12-06 @tanglele0318](https://x.com/tanglele0318/status/2129554456295719011) | 使用反馈 · Mac 与 Windows 同时接入 | 用户称经私网连通 Mac 与 Windows，也尝试手机连接。没有单列 WSL。 | 可达性、设备授权与 CLI 运行能力逐层显示。 |
| [11-14 @t20000622yy](https://x.com/t20000622yy/status/2121434257126244732) | 故障反馈 · 卸载后仍看到全局钩子 | 用户反馈删除应用后，部分工具的配置仍引用状态脚本。平台、版本和卸载方式需复核。 | 登记前后对照配置，撤销只清理本工具拥有的片段。 |
| [11-17 @aehyok](https://x.com/aehyok/status/2122651411846717607) | 故障反馈 · 长期并行后遗留进程 | 用户报告长时间并行后偶尔需手动清理进程。未给出可复现环境和归属证据。 | 按启动时间和进程所有者核验，不能按名字批量结束。 |
| [12-08 @bozhou_ai](https://x.com/bozhou_ai/status/2130143099049652261) | 使用反馈 · 浏览器与开发服务没有收尾 | 用户描述跨多项工作后服务、浏览器及工作树积累，部分操作还会争抢焦点。 | 展示工作区仍持有的资源，收起与停止分别确认。 |
| [12-06 @noahlisk](https://x.com/noahlisk/status/2129723567327805638) | 使用反馈 · 两台服务器上的交付物 | 用户把分开运行的会话结果集中查看，并在合并后处理工作树。 | 验收页展示每个产物的来源机器与仓库，不引入自动清理。 |
| [11-02 @chunxiangai](https://x.com/chunxiangai/status/2117173216892387429) | 现场转述 · 多订阅自动切换演示 | 作者转述现场见到的多 Claude 账号切换。未核对真实扣费主体、组织或原生编号。 | 仅提示窗口风险，固定已运行账号，不把自动切换作为默认。 |
| [11-24 @orca_build](https://x.com/orca_build/status/2125118794100322565) | 官方说明 · 同一工具的聊天和终端入口 | 官方以 Antigravity 为例展示聊天或终端入口，不能据此推出两种 CLI 都能原地切换。 | 区分视图变化、另建会话和重新加载。 |
| [12-08 @corndogjpn2](https://x.com/corndogjpn2/status/2130135022535668219) | 使用建议 · 多客户多项目的学习成本 | 使用者认为多订阅且需要隔离的人更能受益，也指出初次接触时学习负担较大。 | 首屏只放账号、任务和待处理，复杂设置留在对应对象旁。 |

**交叉核查。** 对卸载残留的反馈需分平台验证。[受管钩子说明](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/hooks-memory.mdx#L22-L28)说明关闭开关会移除受管项。[Windows 卸载前处理](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/startup/uninstall/agent-hooks-uninstall-preflight.ts#L27-L61)有错误及超时路径。两者都无法证明手动删除应用、全部版本和 WSL 都能清干净。用隔离测试目录做安装前、关闭后、卸载后、再次启动原 CLI 四次对照。

## 五、Paseo 的主机、移动访问与订阅插件（Paseo）

| 原帖与日期 | 材料与主题 | 帖文中的具体情境 | 对回栈的建议 |
|---|---|---|---|
| [11-12 @paseo_sh](https://x.com/paseo_sh/status/2120798754253279403) | 官方介绍插件 · 按任务选订阅与限额切换 | Paseo 账号介绍 ZeroSub 可并列多份 Claude 与 Codex 订阅，给不同任务选账号。 | 插件默认行为另核，回栈只借鉴显式选择和读数。 |
| [11-17 @paseo_sh](https://x.com/paseo_sh/status/2122604402464936198) | 官方介绍插件 · 按工作树查长任务进度 | Progress 插件让任务记录步骤、阻塞、提问和完成项。 | 助手自报的进度与实际测试结果分开。 |
| [11-15 @paseo_sh](https://x.com/paseo_sh/status/2121886924587544749) | 官方介绍插件 · 人工审批放在哪一层 | Playbooks 介绍提到在多步流程安排人工确认点。 | 验收清单的同意不能替代 CLI 自身的审批。 |
| [12-08 @TC_Floyd](https://x.com/TC_Floyd/status/2130176239516426453) | 使用反馈 · 合上笔记本任务仍继续 | 用户把后台放在常在线 Mac mini，手机和笔记本退出后任务仍在跑。 | 关闭查看器与关闭执行主机分别测，历史库要有独立可用性。 |
| [12-06 @9hills](https://x.com/9hills/status/2129447963865034812) | 故障反馈 · 中继与目标网络环境 | 用户报告同一中继在两个宿主中可用性不同，将失败归因于连接限制，未附抓包。 | 单测网络、认证、长连接和转发，不把断连归到账号。 |
| [12-06 @Lessnoise365](https://x.com/Lessnoise365/status/2129448911106646500) | 使用反馈 · 本地资料独立于模型 | 用户把工作流和文档留在本地，切换不同工具时继续使用同一份资料。 | 给资料保留原路径与版本，按范围引用，禁止自动整库上传。 |
| [12-03 @tlittlefan](https://x.com/tlittlefan/status/2128449988539871582) | 贡献者说明 · 长回复与断线时资源释放 | 贡献者描述减少重复解析和重绘、断连后释放麦克风，以及失败队列相关修订。 | 压力测试长输出、退后台、断网重连和未发消息数量。 |
| [12-04 @Yonah_x](https://x.com/Yonah_x/status/2128716818034696637) | 使用反馈 · 手机上同时跟踪五项工作 | 使用者反馈外出时能同时关注多个任务，也提到频繁关注带来的负担。 | 允许只提醒需人处理事件，完成状态合并展示。 |
| [11-06 @jiezhengj](https://x.com/jiezhengj/status/2118600792919941263) | 使用反馈 · 原生接入与插件增强 | 用户偏好特定工具的直接接入、跨设备访问和额外插件。体验不能外推到所有服务商。 | 为每个连接展示实际接入模式和依赖。 |
| [12-03 @qizong007](https://x.com/qizong007/status/2128322973459505245) | 使用反馈 · 输出呈现可以替换 | 用户介绍用插件改善交互组件和内容呈现。 | 渲染失败可回到原始文本，插件不拥有历史的唯一副本。 |
| [11-15 @javiolmo](https://x.com/javiolmo/status/2122080390013665513) | 使用反馈 · 一台客户端连接本机与远端 | 西语用户描述同时把 Paseo 用在本机和 VPS，并用少量插件补齐缺口。 | 明确每个功能依赖哪台主机，避免在错误端安装或启动。 |

**交叉核查。** [ZeroSub](https://paseo.sh/plugins/kapybara-org/zerosub)和[Progress](https://paseo.sh/plugins/stevecastaneda/progress)都是插件。ZeroSub 的多订阅与默认触限切换行为需独立评估，不能把插件能力直接写成 Paseo 核心默认。[0.19.0 发布说明](https://github.com/getpaseo/paseo/releases/tag/v0.19.0)另列持久排队和同屏换服务商。这三种动作对是否自动发送、谁来付费有不同影响。

## 六、检索和筛选记录（Search Log）

调用 x-arc-research 2.0.0 与 last30days 4.1.0 的 X 检索。为了避免新品发布和单日争议占据所有结果，按不同截止日期回查，时间窗相互重叠。下表的返回与初筛按每组引擎报告计数。精确词带引号。带语言条件的组仍可能返回其他语言的摘录，未单凭过滤器断定帖文语言。

| 查询主题 | 日期范围 | 关键词组合 | 返回 / 初筛 | 状态 |
|---|---|---|---:|---|
| Herdr | 10-09 至 12-08 | Herdr mod、Herdr plugin、Herdr desktop、Herdr TUI terminal | 29 / 13 | 正常 |
| Rex | 10-09 至 12-08 | from:mitchellh Rex、Rex @superlogical ssh、Rex terminal plugin、Rex terminal pane | 29 / 16 | 正常 |
| T3 Code | 10-09 至 12-08 | "T3 Code" from:theo、"T3 Code" sidebar、"T3 Code" mobile、"T3 Code" session | 27 / 16 | 正常 |
| Paseo | 10-09 至 12-08 | from:moboudra Paseo、Paseo @getpaseo、Paseo Claude mobile、Paseo daemon Codex | 29 / 13 | 正常 |
| Orca | 10-09 至 12-08 | Orca worktree claude、Orca @stablyai、Orca codex account、Orca 额度 插件 | 14 / 14 | 正常 |
| Herdr | 10-21 至 11-25 | Herdr TUI、Herdr 移动端、Herdr mod、Herdr 插件 | 17 / 12 | 部分返回 |
| Paseo | 10-21 至 11-25 | Paseo Claude、Paseo 手机、Paseo Codex、Paseo agent | 13 / 12 | 正常 |
| T3 Code | 10-21 至 11-25 | "T3 Code" tools、"T3 Code" remote、"T3 Code" notification、"T3 Code" setup | 12 / 12 | 正常 |
| Rex terminal | 10-21 至 11-25 | Rex terminal、Rex terminal iOS、Rex terminal split、Rex macos terminal | 24 / 14 | 正常 |
| Orca | 10-21 至 11-25 | Orca worktrees、Orca 编程、Orca Claude、Orca Codex | 12 / 12 | 正常 |
| Paseo | 09-10 至 12-08 | from:moboudra lang:en、paseo "coding agents" lang:en、"paseo" mobile codex lang:en、"paseo" agent worktree lang:en | 29 / 13 | 正常 |
| Herdr | 09-10 至 12-08 | from:herdrdev lang:en、Herdr worktrees lang:en、Herdr app mods lang:en、Herdr Claude lang:en | 28 / 13 | 正常 |
| Orca | 未返回 | from:orca_build lang:en、Orca "worktrees" lang:en、Orca "Claude Code" ssh lang:en、Orca "Codex" review lang:en | 0 / 0 | 引擎错误 |
| T3 Code | 10-17 至 11-10 | T3 Code workspace、T3 Code dashboard、T3 Code iOS、"T3 Code" | 17 / 15 | 正常 |
| Orca | 10-17 至 11-10 | Orca worktree、Orca 编程、Orca agent、"Orca" | 13 / 13 | 正常 |
| Paseo | 10-17 至 11-10 | Paseo claude code、Paseo AI 开发、Paseo 移动端、"Paseo" | 15 / 12 | 正常 |
| Herdr | 10-17 至 11-10 | Herdr app、Herdr Codex、Herdr terminal、"Herdr" | 18 / 18 | 正常 |
| Paseo Claude | 10-29 至 11-18 | Paseo Claude Code、Paseo Codex、Paseo agent、paseo.sh | 19 / 18 | 正常 |
| Paseo | 11-14 至 12-04 | Paseo 手机、Paseo 插件、Paseo 移动端、Paseo 服务器 | 19 / 13 | 正常 |
| Orca | 10-28 至 11-17 | Orca 插件、Orca 多账号、Orca 工作树、Orca 开发 | 15 / 12 | 正常 |
| T3 Code | 10-28 至 11-17 | T3 Code remote、T3 Code plugins、T3 Code side chat、T3 Code review | 12 / 12 | 正常 |

21 组中 19 组正常，1 组 Herdr 部分返回，1 组 Orca 报引擎错误。另有成功的分时检索，不把错误计作零讨论。合计返回 391 条记录，273 条通过引擎初筛，按原帖 ID 去重为 224 条。与上两轮检索候选及旧文档引用对照后保留 194 条新候选，人工选入 52 条。剔除普通词义的 Paseo、同名软硬件、重复转述、空泛排名、纯外链和与目标工具关系不明的帖文。

检索结果是带账号、日期、原帖地址的可见摘录。没有逐一播放附件、展开整条回复链或验证所有作者身份。没有根据截断后的内容补结论。案例数量服务于逐条回查，不能据此估计市场份额、故障率、效率或订阅成本。
