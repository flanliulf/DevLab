# 三款应用的 YouTube 单品实测与介绍（Single-product Field Notes）

核查日期为 2026-12-08。[专题入口](五款工具专题对比.md) · [上轮视频](YouTube补充演示核查.md) · [产品需求](../产品需求.md) · [实机验收](../开发与验证计划.md)

**想在一台电脑上管好多份订阅，先看 T3 Code 的身份和额度排障、Orca 的常驻读数、Paseo 的审批列表。** 想让同一任务在多台机器上继续，先观察谁持有进程、谁能输入、谁只得到一份摘要。这些问题在演示顺利时很容易被跳过。

## 取样与证据（Method）

本篇新增 26 条单品视频，T3 Code 8 条、Orca 9 条、Paseo 9 条，共 22 个发布频道。与[指定横评](指定YouTube横评逐段核查.md)和[上一批补充视频](YouTube补充演示核查.md)按视频编号排重。以 YouTube 公开检索和创作者频道页发现样本，组合产品名与 Claude Code、Codex、worktree、remote、手机、实测、입문、실 사용기 等词。正文只收以一个应用为操作对象的视频。开场偶尔提及旧工具、发布后追加的计时更正，不作跨产品排名。

所有条目均查阅 YouTube 公开字幕中的所引时段，并对照视频说明。日期取发布页标注，链接可跳至发言起点。下表的“操作”“复测”“实测”是作者在录制中自述的动作和结果。“介绍”“讲解”只表示作者提出了该机制。“反例”用于识别不宜据此验收的说法。没有把字幕当作对隐藏 UI、服务端执行或真实扣费的独立观察。没有运行这些产品，也没有把原始字幕存入项目。

## 一、T3 Code 如何解释账号、投递与跨端权限（T3 Code）

先看一次登录失败，再看一次消息排队。它们分别说明“有这个 CLI”和“有权用这个账号”，“输入框里看得见”和“原生 CLI 已经收到”需要各自的证据。

| 视频与作者 | 主题和材料 | 可以复查的动作与结果 | 能说明什么、还缺什么 |
|---|---|---|---|
| [dxTdFiE-dQI](https://www.youtube.com/watch?v=dxTdFiE-dQI) · Fazt Code · 2026-11-11 | **登录后刷新额度** · 操作 · 西语 | [12:04](https://www.youtube.com/watch?v=dxTdFiE-dQI&t=724s) Fazt 先看到 Claude 的读数，从终端完成 Codex 登录，刷新后才出现 Codex 限额。回看 [6:38](https://www.youtube.com/watch?v=dxTdFiE-dQI&t=398s) 的多条行批注和 [7:23](https://www.youtube.com/watch?v=dxTdFiE-dQI&t=443s) 的排队提示，作者区分稍后处理与立即补充。 | 录制主体是 T3 Code 单品，结尾有个人评价。同一频道另有下文 Orca 片。登录后可见额度，仍未证明某个旧线程实际扣了哪份订阅。 |
| [HtDKmjQ_uxE](https://www.youtube.com/watch?v=HtDKmjQ_uxE) · NeuralNine · 2026-11-23 | **识别成功后仍可能认证失败** · 排障 · 英语 | [7:16](https://www.youtube.com/watch?v=HtDKmjQ_uxE&t=436s) NeuralNine 测试另一个运行时时收到密钥过期错误，定位到该工具已有的本机配置。[9:29](https://www.youtube.com/watch?v=HtDKmjQ_uxE&t=569s) 他仅在 T3 中限制模型来源，保留其他应用原有配置。[12:28](https://www.youtube.com/watch?v=HtDKmjQ_uxE&t=748s) 他观察浏览器再接回手动操作。 | 错误发生在 OpenCode。模型上限数是作者回忆，不写成常数。可用于设计 Codex 和 Claude 的分步检查，不能跨 CLI 直接认定原因。 |
| [2KP_kolv7SQ](https://www.youtube.com/watch?v=2KP_kolv7SQ) · Hal Shin · 2026-12-04 | **额度受限后的跨服务商交接** · 操作 · 英语 | [8:23](https://www.youtube.com/watch?v=2KP_kolv7SQ&t=503s) Hal Shin 切换服务商时指出界面先提示上下文等待交接。[9:23](https://www.youtube.com/watch?v=2KP_kolv7SQ&t=563s) 他提醒新服务商不能直接沿用旧缓存。[13:34](https://www.youtube.com/watch?v=2KP_kolv7SQ&t=814s) 运行中的线程被移到底部的 Working 区。 | 交接预览应列目标账号、传递范围与可能新增消耗。未见相同上下文的账单对照，不能估算节省比例。 |
| [PMoS6QIZem4](https://www.youtube.com/watch?v=PMoS6QIZem4) · Nimrod · 2026-11-06 | **旧记录可见与新上下文** · 个人设置 · 英语 | [15:58](https://www.youtube.com/watch?v=PMoS6QIZem4&t=958s) Nimrod 介绍清空上下文后仍可向上查阅旧记录，另行分叉再合回时只回传摘要。[11:20](https://www.youtube.com/watch?v=PMoS6QIZem4&t=680s) 他还用自己的 Git 项目和脚本保持机器设置一致。 | 回栈标明当前轮从何处开始、旧记录是否随本轮发送。作者自己的同步脚本不属于开箱能力。 |
| [YCVthfHjxd0](https://www.youtube.com/watch?v=YCVthfHjxd0) · 畅的科技工坊 · 2026-11-10 | **客户端配对与执行授权** · 操作 · 中文 | [13:29](https://www.youtube.com/watch?v=YCVthfHjxd0&t=809s) 作者先为客户端逐项选权限，生成链接后到手机添加环境。[15:44](https://www.youtube.com/watch?v=YCVthfHjxd0&t=944s) 再配置环境之间的权限和机器选择，[16:00](https://www.youtube.com/watch?v=YCVthfHjxd0&t=960s) 展示按负载选择主机以及限制 PR 访问。 | 手机连接和环境间授权应分开。保留固定执行主机，不能让负载均衡改变原机续聊目标。作者选择的宽权限不作为默认值。 |
| [aoOg28r6ORI](https://www.youtube.com/watch?v=aoOg28r6ORI) · 01Coder · 2026-11-24 | **请求受理后怎样查完成证据** · 架构讲解 · 中文 | [5:20](https://www.youtube.com/watch?v=aoOg28r6ORI&t=320s) 01Coder 把命令受理与后续执行分开讲，随后展示修复前失败、修复后通过的两次测试。[6:04](https://www.youtube.com/watch?v=aoOg28r6ORI&t=364s) 再从工作记录进入本轮差异。 | 作者对事务顺序的讲解不构成崩溃恢复证明。可复用操作顺序，投递次数要另做断电和断线验证。 |
| [ePrQG_H_N4E](https://www.youtube.com/watch?v=ePrQG_H_N4E) · Professor LoulouLon · 2026-11-12 | **收起草稿与按消息定位** · 动画讲解 · 英语 | [2:39](https://www.youtube.com/watch?v=ePrQG_H_N4E&t=159s) 作者讲解把带附件的草稿暂存，再从空输入框恢复。[4:17](https://www.youtube.com/watch?v=ePrQG_H_N4E&t=257s) 介绍按提示位置预览并跳转，[4:30](https://www.youtube.com/watch?v=ePrQG_H_N4E&t=270s) 用关键词直接定位到消息。 | 简介声明使用程序绘制动画和合成配音，依据文档及自用经验。只作交互建议，不能从动画确认实际快捷键或附件持久性。 |
| [zTQ3ChkfFI8](https://www.youtube.com/watch?v=zTQ3ChkfFI8) · Your Average Tech Bro · 2026-11-30 | **外部客户端能触及哪些机器** · 回访 · 英语 | [0:32](https://www.youtube.com/watch?v=zTQ3ChkfFI8&t=32s) 作者把一台 Mac mini 的 MCP 入口交给外部工具并完成授权，随后说明它能向已关联环境发起工作。[4:34](https://www.youtube.com/watch?v=zTQ3ChkfFI8&t=274s) 他修正了自己对设计产物可否继续编辑的旧判断。 | 同一作者的早期短评不另计。标题与开头口述的使用时长不一致，不据此计算稳定性。应单独提示外部工具可触达的设备与操作。 |

**与对应实现核对。** [Claude 实例与目录](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/providers-claude.md#L14-L27)、[额度合并](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/packages/shared/src/usageLimits.ts#L388-L425)和[输入框语义](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/composer.md#L38-L56)可分别核查目录、读数和排队。对 R07、R12、R14，建议账号详情并排显示“本机登录”“新建默认”“运行实例已核实的账号”“额度采样时间”。出现不一致时先核对身份。仅刷新一份额度不允许改写任一运行实例。

## 二、Orca 怎样把并行工作的代价显出来（Orca）

前四条来自同一频道 [Orca @Orca-SI](https://www.youtube.com/@Orca-SI)，说明栏互相链接到同系列或产品站。按一个发布方看待。前两条是同一教学任务的概念片与后续操作，不能算两次独立复现。后五条来自其他频道。

| 视频与作者 | 主题和材料 | 可以复查的动作与结果 | 能说明什么、还缺什么 |
|---|---|---|---|
| [rVAaE7Ox75U](https://www.youtube.com/watch?v=rVAaE7Ox75U) · Orca · 2026-10-23 | **独立目录外还要隔离什么** · 系列一 · 讲解 | [2:31](https://www.youtube.com/watch?v=rVAaE7Ox75U&t=151s) 作者把依赖和数据库列为每份工作树都要准备的对象，随后说明两个实例不能占用相同监听地址和端口。[3:19](https://www.youtube.com/watch?v=rVAaE7Ox75U&t=199s) 讨论共用数据库服务并分别建库，[4:03](https://www.youtube.com/watch?v=rVAaE7Ox75U&t=243s) 把准备和清理放进可重复执行的脚本。 | 本片讲设计，具体结果见下一条。工作树隔离了检出目录，环境变量、端口和外部服务须分别处理。 |
| [4pf1z1tsW_k](https://www.youtube.com/watch?v=4pf1z1tsW_k) · Orca · 2026-10-25 | **两份工作树合并后再清理** · 系列二 · 操作 | [1:23](https://www.youtube.com/watch?v=4pf1z1tsW_k&t=83s) 作者给示例站点另开标志设计工作树并触发初始化，和文案任务并行。[5:11](https://www.youtube.com/watch?v=4pf1z1tsW_k&t=311s) 开始合回主分支，[5:29](https://www.youtube.com/watch?v=4pf1z1tsW_k&t=329s) 归档和清理，[5:49](https://www.youtube.com/watch?v=4pf1z1tsW_k&t=349s) 再查看标志与新文案。 | 与上一条同一系列。两个改动落在不同位置，不能外推到同一组件发生冲突或数据库迁移失败的情况。 |
| [3LHz-zoR6Vg](https://www.youtube.com/watch?v=3LHz-zoR6Vg) · Orca · 2026-10-27 | **浏览器登录态与页面反馈** · 系列三 · 操作 | [0:57](https://www.youtube.com/watch?v=3LHz-zoR6Vg&t=57s) 作者说明浏览器已导入 Cookie，因此能进入已有登录态的网站。[3:44](https://www.youtube.com/watch?v=3LHz-zoR6Vg&t=224s) 将页面反馈区分为问题和修改要求。[5:01](https://www.youtube.com/watch?v=3LHz-zoR6Vg&t=301s) 先编辑、丢弃或复制，再选择已运行的接收者。 | 网页登录态和 Claude、Codex 订阅要分离。默认不导入浏览器凭据，截图和页面原文需先预览。 |
| [MHKEYxE_4L4](https://www.youtube.com/watch?v=MHKEYxE_4L4) · Orca · 2026-11-04 | **手机接手与桌面收回** · 系列四 · 操作 | [0:21](https://www.youtube.com/watch?v=MHKEYxE_4L4&t=21s) 作者在手机打开原会话并输入，说明桌面能看到同一轮响应。[0:39](https://www.youtube.com/watch?v=MHKEYxE_4L4&t=39s) 继续远端浏览器操作，[0:48](https://www.youtube.com/watch?v=MHKEYxE_4L4&t=48s) 明确提到电脑暂停自身输入，[0:52](https://www.youtube.com/watch?v=MHKEYxE_4L4&t=52s) 再取回。 | 暂停输入的口述紧接浏览器演示，勿直接外推到所有终端都有互斥锁。首版手机仍只读，双电脑写入另验。 |
| [8QgBcI40VC8](https://www.youtube.com/watch?v=8QgBcI40VC8) · Better Stack · 2026-10-23 | **同树分屏与新建分支** · 操作 · 英语 | [1:37](https://www.youtube.com/watch?v=8QgBcI40VC8&t=97s) Better Stack 先有两个 CLI 共用 main，再选新分支创建工作树，并在其中继续分屏。[2:06](https://www.youtube.com/watch?v=8QgBcI40VC8&t=126s) 在同一底栏查多种工具用量。[2:22](https://www.youtube.com/watch?v=8QgBcI40VC8&t=142s) 删除时说明 Git 工作树也会移除。[6:34](https://www.youtube.com/watch?v=8QgBcI40VC8&t=394s) 另有只在任务运行时保持唤醒的选项。 | “再开一个窗格”应明确显示是否仍在原目录。收起视图不等于删除工作树。机器唤醒无法保证断电时可读。 |
| [tzDDNWU21uQ](https://www.youtube.com/watch?v=tzDDNWU21uQ) · Christian Lempa · 2026-07-21 | **只看订阅、不从此处启动** · 自用设置 · 英语 | [6:35](https://www.youtube.com/watch?v=tzDDNWU21uQ&t=395s) Christian Lempa 表示自己开启部分工具集成，为了观察底栏的订阅消耗，并不从这里启动这些 CLI。[7:14](https://www.youtube.com/watch?v=tzDDNWU21uQ&t=434s) 说明账号配置和底栏统计。[19:15](https://www.youtube.com/watch?v=tzDDNWU21uQ&t=1155s) 连续添加页面批注，[19:39](https://www.youtube.com/watch?v=tzDDNWU21uQ&t=1179s) 选正在运行的接收者。 | 把“显示额度”和“允许执行”拆成独立能力。录制含商业赞助，不能据此推断读数准确率或账户覆盖范围。 |
| [ze7AgvWfRwM](https://www.youtube.com/watch?v=ze7AgvWfRwM) · Fazt Code · 2026-07-26 | **按项目分组后核对端口** · 操作 · 西语 | [4:21](https://www.youtube.com/watch?v=ze7AgvWfRwM&t=261s) Fazt 展示同一项目内的多个终端和会话，随后查看运行进程及开发端口。[7:16](https://www.youtube.com/watch?v=ze7AgvWfRwM&t=436s) 他从进程卡定位到 3003，[7:32](https://www.youtube.com/watch?v=ze7AgvWfRwM&t=452s) 切去另一个项目。 | 与同作者 T3 Code 视频不重复计为两名使用者。简介章节混入 VPS 教程，本条只依据实际字幕。界面显示端口不证明进程归属。 |
| [ArIlSal-jFI](https://www.youtube.com/watch?v=ArIlSal-jFI) · Eric Tech · 2026-07-22 | **手机在两个执行主机间切换** · 操作 · 英语 | [6:58](https://www.youtube.com/watch?v=ArIlSal-jFI&t=418s) Eric Tech 在手机发出一条提示，回看对应终端输出和斜杠命令。[8:18](https://www.youtube.com/watch?v=ArIlSal-jFI&t=498s) 他核对另一台 Mac 的任务，然后 [8:34](https://www.youtube.com/watch?v=ArIlSal-jFI&t=514s) 切换到另一主机，[8:42](https://www.youtube.com/watch?v=ArIlSal-jFI&t=522s) 提出删除文件并提交的请求。 | 能看到请求被提交，不证明文件已删除或提交成功。涉及文件和 Git 时，应在动作前固定主机与目录，完成后显示独立结果。 |
| [a243jmjxp7M](https://www.youtube.com/watch?v=a243jmjxp7M) · CLI Stack · 2026-08-13 | **工作树未就绪时如何反馈** · 流程讲解 · 英语 | [3:54](https://www.youtube.com/watch?v=a243jmjxp7M&t=234s) CLI Stack 介绍后台获取分支和检出期间先显示进度，失败时提供错误信息与重试。[7:56](https://www.youtube.com/watch?v=a243jmjxp7M&t=476s) 从初始基线对比差异再逐行反馈。 | 讲解中没有可复核的完整失败注入。值得仿照的是明确展示准备进度，重试前须查已有目录、分支与设置脚本的副作用。 |

**与对应实现核对。** [工作区创建入口](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/first-session.mdx#L15-L58)和[共享目录规则](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/orca-yaml.mdx#L117-L127)表明，还要核对链接到同一路径的文件。终端与 Chat 对账号切换的[生效时机](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/codex-hot-swap.mdx#L15-L45)不同。对 R12、R13、R16、R20，建议新建弹窗显示目录、分支、初始化脚本、共享资源和所用订阅，已启动任务继续显示当时绑定的身份。停止、合并、归档、删除应分开确认。

## 三、Paseo 的常在线主机与权限边界（Paseo）

先核对谁在执行。开发者的双屏演示、真实用户的桌面或 WSL、云主机上的容器都能让手机“接着用”，但各自保留的现场和故障条件不同。

| 视频与作者 | 主题和材料 | 可以复查的动作与结果 | 能说明什么、还缺什么 |
|---|---|---|---|
| [l7WOYqOazj8](https://www.youtube.com/watch?v=l7WOYqOazj8) · Mohamed · 2026-06-01 | **作者的双端配对演示** · 作者操作 · 英语 | [0:11](https://www.youtube.com/watch?v=l7WOYqOazj8&t=11s) Mohamed 在 Mac 展示配对码，用 Android 扫码，随后在手机创建任务，在 Mac 看到并回复。[1:13](https://www.youtube.com/watch?v=l7WOYqOazj8&t=73s) 在手机开终端，[1:22](https://www.youtube.com/watch?v=l7WOYqOazj8&t=82s) 列目录后回桌面查看，[1:34](https://www.youtube.com/watch?v=l7WOYqOazj8&t=94s) 展开变更。[0:26](https://www.youtube.com/watch?v=l7WOYqOazj8&t=26s) 作者说明中继是可选路径。 | 视频来自 @moboudra，简介指向 getpaseo/paseo。演示时 Mac 始终在线，未证明关机后新手机可读旧会话。 |
| [_8G8ohPMq6A](https://www.youtube.com/watch?v=_8G8ohPMq6A) · 제카의 AI · 2026-09-20 | **合上查看端电脑还能工作** · 自用设置 · 韩语 | [1:33](https://www.youtube.com/watch?v=_8G8ohPMq6A&t=93s) 作者把执行与查看分开，办公室以 Linux 台式机运行，在家使用 Windows 内的 WSL。[10:13](https://www.youtube.com/watch?v=_8G8ohPMq6A&t=613s) 他建议为先前 CLI 会话写一份交接文档，再放进新工作区继续。 | 简介特别提醒执行机需开机。关闭的是查看设备，交接的是一份文档，不能据此宣称原生会话已恢复。 |
| [dxnqJrJ86c0](https://www.youtube.com/watch?v=dxnqJrJ86c0) · Guilherme Lazarotto - Tecnologia & Automação · 2026-10-05 | **个人电脑关闭时谁仍在线** · 部署操作 · 葡语 | [3:33](https://www.youtube.com/watch?v=dxnqJrJ86c0&t=213s) 作者把执行环境部署到 VPS，在容器工作目录创建项目，再将手机连接到该主机。[19:05](https://www.youtube.com/watch?v=dxnqJrJ86c0&t=1145s) 指定容器内父目录。[21:15](https://www.youtube.com/watch?v=dxnqJrJ86c0&t=1275s) 手机列出两个主机，[21:24](https://www.youtube.com/watch?v=dxnqJrJ86c0&t=1284s) 可见先前从电脑客户端发起的会话。 | 视频含主机推广。远端执行主机持续在线。不能用这条路径替代办公室 PC 关机后读取它此前产生的本地原生会话。 |
| [BifSnucXJYg](https://www.youtube.com/watch?v=BifSnucXJYg) · Solostack · 2026-11-08 | **谁按下了批准按钮** · 项目实测 · 英文字幕 | [2:21](https://www.youtube.com/watch?v=BifSnucXJYg&t=141s) Solostack 称首轮 Codex 对写入、检查、提交分别询问，自己逐次批准。[3:13](https://www.youtube.com/watch?v=BifSnucXJYg&t=193s) 转为 Claude 把计划交给新工作区，[3:22](https://www.youtube.com/watch?v=BifSnucXJYg&t=202s) 作者称 Claude 又代答了 Codex 的编辑授权。[4:45](https://www.youtube.com/watch?v=BifSnucXJYg&t=285s) 手机收到的是 Mac 生成的截图。 | 同一演示中决策者变了。作者描述不能证明所有权限模式都如此。回栈禁止模型替人确认，审批记录必须能区分人、CLI 配置和其他程序。 |
| [Ntkp3FjfMoQ](https://www.youtube.com/watch?v=Ntkp3FjfMoQ) · LLM Master · 2026-11-10 | **运行列表漏掉等待审批** · 计时实测与更正 · 韩语 | [2:17](https://www.youtube.com/watch?v=Ntkp3FjfMoQ&t=137s) LLM Master 报告三项任务重复四轮，12 次都另问权限。普通列表仍显示运行中，单独的审批列表才能看到请求。[2:26](https://www.youtube.com/watch?v=Ntkp3FjfMoQ&t=146s) 讲解如何发现请求。说明栏给出 Paseo 0.15.3，注明脚本自动响应，计时含批准过程。 | 作者在 11 月 12 日更正旧脚本造成的速度误判。舍弃跨产品快慢结论。此例可转成状态冲突测试，不能代表一般用户的手动审批耗时。 |
| [y7SgV6A7tDs](https://www.youtube.com/watch?v=y7SgV6A7tDs) · 코드팩토리 · 2026-11-24 | **工作区汇总掩盖单个完成** · 操作 · 韩语 | [3:39](https://www.youtube.com/watch?v=y7SgV6A7tDs&t=219s) 코드팩토리 提到一个工作区的多个标签并行时，一项已完成、另一项仍在跑，工作区仍显示忙碌。[2:04](https://www.youtube.com/watch?v=y7SgV6A7tDs&t=124s) 从新终端启动 CLI。[10:40](https://www.youtube.com/watch?v=y7SgV6A7tDs&t=640s) 请求添加侧栏入口，[10:56](https://www.youtube.com/watch?v=y7SgV6A7tDs&t=656s) 新按钮打开内置浏览器。 | 汇总保留“运行 1、待验收 1”，按实例下钻。自定义侧栏属于扩展示例，不能把任意代码执行当作普通布局偏好。 |
| [CPgD3i5Bqsg](https://www.youtube.com/watch?v=CPgD3i5Bqsg) · The TomaMango Terminal · 2026-10-01 | **端口、合并冲突和清理** · 项目实测 · 英语 | [5:54](https://www.youtube.com/watch?v=CPgD3i5Bqsg&t=354s) 作者确认 Docker 已占用 3000，为新页面分配其他端口，两个工作树分别开发。[7:51](https://www.youtube.com/watch?v=CPgD3i5Bqsg&t=471s) 第二份改动遇到组件冲突。[8:35](https://www.youtube.com/watch?v=CPgD3i5Bqsg&t=515s) 归档后工作树消失，[8:39](https://www.youtube.com/watch?v=CPgD3i5Bqsg&t=519s) 分支仍在。 | 演示用 OpenCode。可迁移的是 Git 和服务的操作边界，不能用于证明 Codex 或 Claude 的身份和审批行为。 |
| [9Pcjj4wL2BM](https://www.youtube.com/watch?v=9Pcjj4wL2BM) · First Principles AI · 2026-11-28 | **四种查看端共用后台** · 架构介绍 · 中文 | [1:10](https://www.youtube.com/watch?v=9Pcjj4wL2BM&t=70s) First Principles AI 用桌面、手机、浏览器和 CLI 解释为什么多个入口能看到同一任务。[6:15](https://www.youtube.com/watch?v=9Pcjj4wL2BM&t=375s) 提醒主机可用性，[6:31](https://www.youtube.com/watch?v=9Pcjj4wL2BM&t=391s) 提到扩展的信任成本。 | 属于结构讲解，没有做进程断网测试。失去连接后界面应标为状态未知，不能据此把原机进程判为已停。 |
| [PAHOECbEQiI](https://www.youtube.com/watch?v=PAHOECbEQiI) · TechWealth Hub · 2026-05-01 | **标题里的手机控制是否已验证** · 证据反例 · 英语 | [1:20](https://www.youtube.com/watch?v=PAHOECbEQiI&t=80s) TechWealth Hub 讲解了希望验证的手机派发路径，明确可核查的实际动作是克隆项目并检查仓库。[1:39](https://www.youtube.com/watch?v=PAHOECbEQiI&t=99s) 以条件描述成功结果，[2:32](https://www.youtube.com/watch?v=PAHOECbEQiI&t=152s) 再说明真实终端证据来自克隆。 | 只作为资料质量反例。不可计为成功手机配对、原机接收、断线恢复或运行测试。 |

**与对应实现核对。** Paseo 的[审批查询](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/cli.md#L362-L373)另有入口。[额度报告](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/cli.md#L32-L48)说明按 Agent 选择的是关联账号的额度，与此进程的用量不同。[工作树服务](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/index.md#L175-L236)单独说明端口分配。对 R06、R07、R11、R18，建议分开维护执行状态、待处理请求、订阅窗口和本轮用量。即使运行信号仍在，只要有未裁决的真实请求，就应显示待批。

## 四、建议加入的复测步骤（Follow-up Checks）

以下是由视频提出的试验，尚未运行。它们可补充[原验收计划](../开发与验证计划.md)，不改变产品范围。

| 测试 | 设置和操作 | 必须保留的证据 |
|---|---|---|
| 同机只看不用 | Codex 工作账号仅登记额度，个人账号用于新建。打开旧 Claude 任务后刷新 Codex 额度 | 刷新未启动新轮次。默认账号、已绑定账号和只读额度来源各自保持。用户能直接看到最后采样时间 |
| 人工审批与进程状态冲突 | 在两个窗格并行测试。A 正在运行，B 请求审批。让 B 的进程状态仍为运行，随后从原 CLI 处理 | 总面板同时呈现运行与待批。打开的是 B 的真实请求，旧按钮失效，A 从未接收其他输入。保留决定主体和时间 |
| 端口与工作树隔离 | 两个目录复用相同环境配置和端口，主动制造一次初始化失败，随后重试，合并时制造组件冲突 | 重试前展示已产生的目录和服务。清理不会波及主目录、共享数据库或原分支。将冲突与测试结果分别列出 |
| 手机可读与控制权 | 先用内置样例，再接一台真实主机，只发阅读权限。另用两台获授权电脑争夺输入 | 样例任务不会混入真实列表。手机不能输入。旧电脑失去写入权后不再能发送键盘输入、审批或停止 |
| 关机后的历史 | 将执行电脑、查看设备、独立历史库分别断开，每次只变一个条件。最后用从未接入的空缓存设备读取已归档会话 | 能分清“查看端关闭但进程仍在”“执行端关闭但历史已保存”“历史库暂时不可达”。只在第一种情况下允许继续向在线原机申请控制 |
| 摘要交接与恢复 | 一条会话先有失败输出，再产生修复结果。另开线程接收摘要，原窗口继续查询旧明细 | 新线程标出来源、交接范围和新编号。不能把新线程的摘要当作历史已完整，或把原窗口可见的旧消息全部当作本轮上下文 |

**局限。** 这里按用途选片，样本不代表市场占比。一个频道的系列、同一操作者录制的多个工具、基于同一上游文档制作的教程都可能相关。发布日期不能代替产品版本号。没有明确标出的版本均待复现，不从字幕拼写推断命令参数、默认权限、加密强度或订阅费用。
