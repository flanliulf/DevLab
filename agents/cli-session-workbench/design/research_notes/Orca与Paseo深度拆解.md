# Orca 与 Paseo 本机开发深度拆解（Local ADE Workflows）

调研日期为 2026-12-08。 [返回专题入口](../README.md) · [跨机历史与原机续聊对照](参考项目分析.md)

**两者都能让开发者用已有的 CLI 登录，在本机从读代码一直做到审查变更。区别在于它们各自替开发者管理了什么。** Orca 把同一任务涉及的多个仓库、终端、浏览器批注和 PR 放在一起，尤其适合观察多仓交付。Paseo 把工作区里的会话、开发服务、端口和浏览器操作连在一起，尤其适合观察如何并排运行和验证两个应用版本。

例如，一次登录故障同时涉及前端和 API。用 Orca，重点看两个仓库能否从各自正确的分支出发，改完后分别提交、追踪两条 CI。用 Paseo，重点看两份实现能否同时启动，浏览器打开的前端是否真的连到了同一份工作区的 API。本篇仅拆解已公开行为和边界，不定义自研功能、优先级或实施方案。

## 一、证据和版本（Scope and Versions）

| 对象 | 静态取样 | 另行核对的发布记录 |
|---|---|---|
| Orca | [stablyai/orca 的 cf077eb4](https://github.com/stablyai/orca/tree/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa)，取样于 12 月 7 日。[根许可证](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/LICENSE) 为 MIT | [v1.4.295](https://github.com/stablyai/orca/releases/tag/v1.4.295) 回顾多仓版本控制、WSL 和账号切换更新。[v1.4.296](https://github.com/stablyai/orca/releases/tag/v1.4.296) 提到默认启用 Rust 终端宿主、侧栏与 Pi 重启恢复 |
| Paseo | [getpaseo/paseo 的 7e2cee44](https://github.com/getpaseo/paseo/tree/7e2cee446213d22bdfc8458b2900d22df28ba7b8)，取样于 12 月 7 日。[根许可证](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/LICENSE) 为 Apache-2.0，第三方组件另计 | [0.20.0 更新记录](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/CHANGELOG.md#L3-L30) 涉及工作区切换、插件、浏览器边界和 MCP 版本要求。[0.20.1](https://github.com/getpaseo/paseo/releases/tag/v0.20.1) 单列 Docker 安装后 MCP 工具枚举修复 |

版本号对应发布说明，正文固定链接对应所列源码快照。两者不假定完全一致。“文档”描述产品承诺，“源码”说明某条路径的处理，“用户报告”指公开 issue 中的一次观察。没有安装或启动上游，未连接真实账号、运行开发服务、抓包或验证计费账单。文中的例子用于解释操作顺序。

## 二、订阅账号进入本机开发的四个环节（Subscription Workflow）

| 环节 | Orca | Paseo |
|---|---|---|
| 已订阅，首次打开 | 可沿用系统 Codex 登录，也能通过浏览器分别添加托管账号。[账号入口](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/codex-hot-swap.mdx#L15-L29) | 后台程序在本机找到已登录的 CLI。官方分别说明 [Claude 计入原套餐](https://paseo.sh/docs/supported-providers/claude-code) 和 [Codex 可用 ChatGPT 订阅或 API key](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/supported-providers/codex.md#L11-L39) |
| 选好工具和模型 | 可以为每种 Agent 单独选 Chat 或 CLI。Chat 还分结构化会话与终端驱动会话。[入口与平台](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L14-L23) | Agent Profile 是模型、模式、思考强度等设置的组合。另有 Provider 别名和认证环境。[预设](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/agent-profiles.md#L16-L35) · [服务商别名](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/custom-providers.md#L118-L139) |
| 工作时切账号 | Codex 已开终端继续用旧账号，结构化聊天在下一次发送前转用选中账号。本轮生成先结束。[切换语义](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/codex-hot-swap.mdx#L23-L29) | 官方 Claude 文档说明，CLI 重新登录后，已有会话保留启动时的认证，新会话才用新的认证。[登录过期说明](https://paseo.sh/docs/supported-providers/claude-code) |
| 查看额度 | 状态栏显示窗口、重置、告警和部分余额。Claude 主动轮询与状态栏实时读数可分开。[读取机制](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/usage-tracking.mdx#L10-L43) | 有独立使用量插件，也接收运行中的限流事件。界面按报告 ID 和获取时间协调新旧值。[界面合并](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/app/src/usage/model.ts#L86-L115) |

一个容易误判的例子是“界面里出现两个 Claude”。两个名称可能分别指两套模型预设、两个 API 凭据环境、两份 CLI 登录，也可能只是用于测试网页的两个浏览器身份。只有最后实际发起模型请求的执行环境，才能解释这轮调用可能向谁计费。下文把这些入口分开列出。

## 三、Orca 的本机工作流（Orca Walkthrough）

### O01 从本机目录建立可对比的工作区（Workspace Launch）

在侧栏选 **Add Repo**，指向已有 Git 目录。Orca 读取默认分支作为基线。点击仓库旁的加号，命名任务并选起点，起点可用分支或提交。随后选择默认 Agent 或空终端。官方演示把同一个问题分到三份工作树，各自独立改文件，再逐份看差异。[首次操作](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/first-session.mdx#L15-L58)

Git worktree 是同一仓库的另一个检出目录，有自己的文件和分支。每份工作区保存窗格布局，切回时能同时找回讨论和终端。三个窗格若都在同一个工作树里，仍会写同一份文件。并行比较的隔离来自 Git 目录，单开三个聊天标签没有这种效果。

### O02 一次任务横跨多个仓库（Task Folders）

从 **Add project** 选择包含 `api/` 和 `web/` 的普通父目录，或在 **Project Settings → Repositories & folders** 补入成员。创建工作区前分别指定起点，例如 API 用 `upstream/develop`、Web 用 `origin/main`。Orca 为每个 Git 成员建立同名任务分支的独立工作树，Agent 和终端从共同的 Task Folder 根目录开始操作。[成员与目录布局](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/multi-repo-projects.mdx#L8-L29)

本机 **Source Control** 可看全部仓库或只看一个、排除个别仓库、分别提交，也能按成员汇总 PR 与 CI。底层 [collectMultiRepoWorkspaceStatus](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/runtime/workspaces/source-control/multi-repo-status-aggregator.ts#L157-L218) 结合已登记成员和嵌套仓库，按真实路径去重、分批查询，再汇总变动文件数。界面的“2/3 PRs”表示三份仓库中两份已有关联 PR，不能推断三仓提交具有事务性。[汇总视图](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/multi-repo-projects.mdx#L31-L37)

### O03 初始化脚本、共享目录和私有副本（Workspace Setup）

同一项目下，新工作树的 `orca.yaml` 决定初始化脚本和默认标签，主检出目录提供共享规则、复制源与归档脚本。归档脚本实际从待归档目录运行。因此修改功能分支中的共享清单，并不会立刻改变下一份工作树所用的主目录规则。[配置读取位置](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/orca-yaml.mdx#L61-L79)

三种路径的写入后果不同。[共享规则](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/orca-yaml.mdx#L117-L127) 规定，个人设置在可用的 APFS 上可克隆复制，其他情况可链接。YAML 里的共享目录总是链接，Windows 优先尝试目录联接。由 `.worktreeinclude` 复制的忽略文件则是私有副本。若两个分支共用的是链接目录，一边修改文件会改变另一边可见的内容。

### O04 同一台电脑并排使用两个订阅账号（Account Switching）

在 **Settings → AI Provider Accounts → Codex** 添加两次登录。先选工作账号开终端 A，再切到个人账号开终端 B。两个进程各用启动时的账号。既有 Chat 则跟随下次发送前的选择。系统默认登录仍可单独选用。[官方操作与计费边界](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/codex-hot-swap.mdx#L15-L45)

[账号选择代码](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/codex-accounts/account-management/codex-account-selection.ts#L155-L203) 在写入前检查运行环境和指定的 WSL 发行版，带 `beforeCommit` 回调时还检查订阅身份。原生 Windows 与 WSL 即使显示在一台物理电脑下，也不能随意共用选择。[Claude 文档](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/claude-code.mdx#L18-L25) 说明支持多账号并保护并发切换。[配置准备函数](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/claude-accounts/profiles/routing/claude-profile-launch-preparation.ts#L7-L24) 首次准备失败会报错，已存在的配置只限时等待刷新。不能据此推断每次发送都重新核验了账单归属。

### O05 读数、额度耗尽和自动续作是三件事（Usage and Recovery）

- **看读数。** 状态栏展示不同周期、重置时间和余额。Claude 的 OAuth 轮询默认开启。展开账号列表、切换账号、移动端刷新等均可能触发请求。关闭轮询后，合适的 Claude 状态栏仍可提供 5 小时和周窗口。已存在的自定义状态栏可能令该来源不可用。仅隐藏图标并不停止轮询。[额度来源](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/usage-tracking.mdx#L10-L43)
- **等额度恢复。** 对已知重置时间的 Claude、Codex Chat，文档写明自动续作默认开启，可对本条取消。关闭的聊天或睡眠工作区要等重新打开，过期超过 24 小时需人工继续。[行为开关](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L77-L81) · [扫描逻辑](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-continue.ts#L244-L282) 会保留无法读取的尝试记录，跳过未确认的发送，并对重试退避。
- **改用另一个账号。** 这是单独的 [Beta 开关](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/renderer/src/components/settings/accounts/providers/AutomaticAccountSwitchingSetting.tsx#L125-L150)。[switchAccountAfterLimit](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/providers/accounts/automatic-account-switch.ts#L131-L189) 过滤已暂停账号、过期限制和已处理事件，检测到 Claude 的非订阅环境时退出。[提交切换](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/providers/accounts/automatic-account-switch.ts#L226-L274) 再检查任务是否空闲和限制是否依然生效。能自动续作并不代表一定发生切号。

### O06 原生终端、结构化聊天与分叉（Chat and Terminal）

首次引导可选 Chat 或 Terminal。支持的本机 macOS、Linux 和原生 Windows 会话可用结构化 Chat，快照文档中的 WSL 和 SSH 路径仍以终端驱动。聊天可沿用登录 shell 导出的环境，也可限制变量。Plan 控制下一轮工作方式，权限选项另行设置。[入口与平台差异](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L14-L23) · [环境与权限](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L37-L46)

在已经完成的 Claude 或 Codex 回复上选 **Fork from this response** 可建立旁支，输入 `/btw` 可在原任务运行时开旁支提问。旁支共享工作区。**Continue in terminal** 会复制上下文到新的 CLI 会话，旧聊天保留。原终端仍占用时，历史入口可能要求先退出。若目标是沿用同一个原生编号，要区分这项复制操作与历史中的普通终端恢复。[分叉和跨界面继续](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L54-L81) · [终端恢复命令](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/session-history.mdx#L42-L60)

另一个边界是权限。全局设置快照中的 [agentPermissionDefault](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/shared/settings/default-global-settings.ts#L280-L286) 为全权，经[权限映射](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/shared/agent-launch/permissions/tui-agent-permission-choice.ts#L45-L52) 对应两种 CLI 的[跳过确认参数](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/shared/agent-launch/permissions/tui-agent-permissions.ts#L16-L22)。应用允许覆盖默认值，已有 Chat 还保留原模式。看到 Plan 标签不能证明本轮会逐项询问。

### O07 终端、编辑器与外部写入冲突（Editing and Conflicts）

测试日志中的 URL 或文件路径可打开快捷操作面板。用户可选内置浏览器、系统浏览器或已打开的文件标签。终端异常退出后若鼠标或键盘模式残留，**Reset Terminal** 重置输入方式，shell 不需重启。**Copy Context** 只复制有上限的回滚内容。[终端交互](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/terminal.mdx#L43-L65)

Monaco 编辑器失焦或空闲后自动保存。如果 Agent 已改动磁盘文件，编辑器先暂停，允许对比、重新加载、保留编辑或明确覆盖。格式化程序失败时仍保存原文。同路径跨主机隔离 Undo 栈，同一本地文件的多个页签共享模型。[保存与冲突](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/editing/monaco.mdx#L8-L30) 这解释了用户为何能在同一窗口里人工修正 Agent 的代码，同时仍需处理写入竞争。

### O08 把浏览器上的问题交给 Agent（Design Mode）

页面上点击 **Annotate**，可标记元素、抓取元素或在截图上绘制。抓取会附带局部 HTML、计算后的 CSS 和裁剪截图。有开发环境源映射时还可追到源文件行。多条备注先留在托盘里，默认发送摘要，可选附完整页面信息。已发送的批注才会移除，投递中又编辑过的内容仍留在页面。[操作与投递](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/browser/design-mode.mdx#L15-L42)

[输出函数](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/shared/browser/annotations/browser-annotation-output.ts#L159-L185) 以清理过的 URL 分组，区分单页与跨页面反馈。[批注状态](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/renderer/src/store/slices/browser/annotations/browser-annotation-actions.ts#L20-L35) 满额时拒绝新增，避免挤掉旧备注。未发送的文字可跨重启保留，文档还说明本机 Agent 可以通过专用命令读取未发送备注。浏览器 Profile 分隔 Cookie、缓存和本地存储，与模型服务商账号属于不同数据。[浏览器身份](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/browser/profiles.mdx#L32-L40)

### O09 从逐行归因到成批复审（Review Notes）

打开 Diff，工具写入且被记录的行有 AI 标识，人工修改后可转为人工归因。该元数据留在本机，不随 Git 提交传播。它只反映 Orca 能观察到的写入。[归因范围](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/review/attribution.mdx#L6-L20)

在同一个差异块内拖选多行，逐条保存批注。点 **Send to agent** 后选本工作树里的接收者，把批注合成一次反馈。修订后原评论留在行旁供复核，未解决的评论会进入下一批。这批反馈直接给 Agent，不能把它当作已发布到 GitHub 的 review。[批注、投递与复审](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/review/annotate-ai-diff.mdx#L15-L38)

### O10 从提交失败走到多层 PR（Git Delivery）

暂存后可让 Agent 根据暂存内容起草提交信息。若 Git hook 拦截，界面展示失败输出。**Fix with AI** 把输出、拟提交信息及暂存文件列表交给当前工作树的默认 Agent，指令范围限于修复。普通 Push 遇到远程领先不自动强推，改写历史后的带租约强推是另一个明确操作。[本地提交与推送](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/review/commit-push.mdx#L8-L24)

GitHub 的失败检查可通过 **Fix broken checks** 把名称与链接交回 Agent。若基线分支已有打开的 PR，还可将新 PR 堆叠在其上，查看各层冲突、检查与审查状态。GitLab 分支则能查看桥接任务、子流水线和可用日志。不同平台的功能范围并不对称。[托管平台能力](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/review/github.mdx#L21-L48)

### O11 运行结束、未读、休眠与恢复（Attention and Hibernation）

普通 Agent 从运行转为空闲，可以触发系统通知、声音和工作树标识。结构化 Chat 成功结束一轮主要标记未读，失败和取消不产生该成功标识。通知铃可定位到窗格，工作区静音后仍保留未读点，还可以按主机过滤。[通知差异](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/notifications.mdx#L8-L36)

实验性的 Agent 休眠默认关闭。开启后，完成、不可见、无人继续输入、支持恢复、没有移动端控制和未结束子任务等条件必须同时满足。默认闲置 30 分钟，按窗格暂停。回来时按原编号重新启动，若记录失效可能进入全新提示符。[休眠条件与恢复失败](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/hibernation.mdx#L10-L28) · [恢复行为](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/hibernation.mdx#L42-L56)

关闭应用窗口后仍运行依赖后台进程持有终端。主机重启或后台进程崩溃后，布局、回滚文字和正在运行的进程有不同的恢复结果。[退出与重启](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/model/session-restore.mdx#L15-L34)

### O12 自动任务何时跳过、何时沿用旧终端（Automation）

自动任务可面向仓库，也可面向现有工作区。定时运行前的 `precheck` 返回零才继续，其他退出码、错误或超时会跳过，并写入运行历史。该预检仅用于定时触发。针对既有工作树的任务还可选择复用前次存活的自动化终端，或每次开启新终端。[运行目标与预检](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/cli/automations.mdx#L26-L46) · [会话复用](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/cli/automations.mdx#L87-L108)

同一句“每小时检查 PR”在这两种方式下有不同成本。新终端反复初始化，复用终端则继承前次对话和运行环境。两者都依赖执行主机可用。

## 四、Paseo 的本机工作流（Paseo Walkthrough）

### P01 从已有 CLI 登录开始（Local Sign-in）

桌面应用管理本地 daemon，即负责运行和连接会话的后台进程。已装好 CLI 并在同一台主机完成登录后可以直接进入项目。也可以单独运行后台程序，让多个客户端接入。[运行分工](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/product.md#L17-L35)

Codex Chat 通过官方 CLI 的 app-server 工作，使用 ChatGPT 登录或 API key 取决于 Codex 登录方式。只安装 ChatGPT 桌面应用不会提供 `codex` 命令。检测失败时文档先检查后台进程的 PATH，也可指定程序路径。若需要完整终端体验，可在工作区终端直接运行 CLI。[Codex 路径、费用与排障](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/supported-providers/codex.md#L11-L66)

Claude 的 [官方接入说明](https://paseo.sh/docs/supported-providers/claude-code) 称调用计入已有 Claude 套餐。后台[解析本机可执行文件并配置 SDK](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/providers/claude/agent.ts#L4276-L4337)，传入目录、权限、原编号或新编号，并连接审批回调。代码保留动态切换到绕过模式的能力，实际模式由运行配置决定，不能仅凭一个允许切换的布尔值判定默认跳过。另有版本约束，[0.20.0](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/CHANGELOG.md#L15-L23) 要求使用 MCP 服务的 Claude 会话至少配备 Claude Code 2.1.326。

### P02 预设、登录环境与浏览器身份（Profiles and Credentials）

**Settings → Host → Agent profiles** 可把服务商、模型、权限模式、思考强度和系统提示保存为一组。新会话从模型选择器套用后仍能改动。修改预设不会改动已运行的 Agent。用途说明还可供编排工具选择预设。[配置文档](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/agent-profiles.md#L13-L35)

自定义 Provider 的 `extends` 允许同一服务商出现多次，分别配置环境变量。[文档示例](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/custom-providers.md#L118-L139) 使用不同 API key，不能当作两份个人订阅已验证的证据。仓库另有 [CLAUDE_CONFIG_DIR 测试](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/daemon-e2e/claude-provider-config-dir-history.e2e.test.ts#L83-L139)，覆盖配置目录、重启后时间线和导入列表。这说明团队在测记录定位，未证明两个真实订阅的实际扣费归属。另有[浏览器彩色配置](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/CHANGELOG.md#L190-L198) 用于在一个网站登录两种身份，和 CLI 登录互不等同。

### P03 一张额度卡背后的两条数据路径（Usage Sources）

| 数据来自哪里 | 可复查行为 | 失败或解释边界 |
|---|---|---|
| 正在运行的 Claude 与 Codex | Claude [读取限额事件](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/providers/claude/rate-limit-usage.ts#L36-L77)，将利用率换算为百分比和重置时间。Codex [读取快照](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/providers/codex/rate-limit-usage.ts#L129-L151)，区分默认桶、特定限制、个人限制和余额 | 无效数据可返回空或缺失。额度百分比与本次会话的 token 数量不能相加 |
| Claude 额度插件 | [本地凭据选择](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/claude-usage-source/server/usage.ts#L465-L522) 涉及配置目录及 macOS 钥匙串。[查询](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/claude-usage-source/server/usage.ts#L701-L743) 会报告凭据缺失或过期，[遇限流后等待](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/claude-usage-source/server/usage.ts#L785-L807) | 已有 CLI 登录还可能被用于独立的用量查询。零产品分析的声明不能解释全部网络请求 |
| Codex 额度插件 | [按运行环境找凭据](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/codex-usage-source/server/usage.ts#L120-L177)，[某些自定义认证方式会抑制读取默认登录](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/codex-usage-source/server/usage.ts#L199-L225)，另有[网络查询路径](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/codex-usage-source/server/usage.ts#L327-L361) | [身份函数](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/plugins/codex-usage-source/server/usage.ts#L444-L460) 优先取账号 ID，缺失时可按凭据路径信息生成标识。相同账号分处两个不同目录，不能仅靠该回退值可靠合并 |
| 前端报告 | [applyPushedReport](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/app/src/usage/model.ts#L86-L115) 仅替换已列出的同 ID 报告，优先保留更新采样。刷新失败和服务端要求等待影响下次轮询 | 这里解决报告先后顺序。上下文窗口、订阅额度和已计费用量各走各的数据路径 |

### P04 工作区可借用已经存在的工作树（Workspace Ownership）

从 **New workspace → Isolation** 选择原项目目录、新工作树或已有工作树。已有列表包括 Paseo 之外创建的工作树。工作区内能同时放多个 Agent、文件、差异页、终端和浏览器。用户也可以将 GitHub PR 单独打开为工作区。[工作区定义与三个入口](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/workspaces.md#L15-L48)

多个工作区可以共用一个工作树，因此侧栏有两行并不证明文件已隔离。Paseo 创建的工作树要等最后一个使用它的工作区归档后才进入清理，外部创建的工作树不由 Paseo 删除。这一层所有权决定了归档后的磁盘结果。

### P05 初始化和归档的失败结果可分离（Setup and Teardown）

项目的 `.worktreeinclude` 先复制匹配的 Git 忽略文件，然后才进入初始化、终端和首个 Agent。这个顺序让本地配置能参与启动，也会增加本地敏感文件副本。更新记录还专门写到已阻止向来自 fork 的 PR 工作树复制此类文件。[复制规则](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/worktreeinclude.md#L9-L22) · [修复记录](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/CHANGELOG.md#L205-L209)

`paseo.json` 的 `setup` 在创建后执行一次，`teardown` 在删除目录前执行。清理脚本默认共享一分钟上限，可修改。失败或超时后，工作区仍会归档，工作树留在磁盘。于是“侧栏已消失”和“磁盘已清理”可能同时给出不同结果。[脚本顺序与失败处理](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/index.md#L125-L159)

### P06 让两套前后端同时跑起来（Service Isolation）

假设要同时比较两个登录页版本。每个工作区各有 `web` 和 `api`。把命令声明成 service，服务监听本次分配的 `PASEO_PORT`，前端从 `PASEO_SERVICE_API_URL` 读取同工作区的 API 地址。没有固定端口时能向操作系统申请临时端口，也可按范围或外部程序分配。[服务定义和端口优先级](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/index.md#L175-L236) · [服务间互访](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/index.md#L238-L255)

[端口分配器](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/workspace-service-port-allocator.ts#L24-L105) 对输出格式、保留端口和范围耗尽分别报错。外部程序返回已有进程占用的端口仍有可能，进程还必须真正读取环境变量。服务启动后可通过 Scripts 菜单另开隧道。[工作区脚本服务](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/session/workspace-scripts/workspace-scripts-service.ts#L185-L246) 会单独判断脚本、终端和隧道是否可用。命令停止、浏览器能否访问、隧道是否可用是不同的状态。

### P07 主机持有队列，发送、改写和插话各有后果（Message Queue）

会话输入框上方显示主机维护的一份队列，包含用户排队的提示、Agent 消息、完成通知和 PR 更新。附件先上传。关闭查看端后，主机仍能继续投递。再次打开时按游标补回队列变化。[队列所有者和同步](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/agent-lifecycle.md#L440-L452)

**Edit** 会先撤回自己尚未投递的消息，再将文字和附件放回输入框。投递已经开始时不能编辑。**Send now** 在中断模式下打断当前轮，在其他模式下作为补充方向。停止操作或启动被拒绝都可能暂停队列。运行中若已暂选另一服务商，消息会排队，并标明目标。旧主机若不支持队列，排队偏好会退为插话。[操作语义](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/agent-lifecycle.md#L454-L473)

### P08 换服务商延续任务时传过去多少内容（Provider Handoff）

例如先由 Claude 讨论方案，再让 Codex 跟进。Paseo 在[项目说明](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/README.md#L186-L194) 中给出交接工作流。对内置 Provider 切换路径，[数量上限](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/provider-switch/handoff-context.ts#L11-L25) 和 [buildProviderSwitchHandoff](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/agent/provider-switch/handoff-context.ts#L99-L174) 显示，最多先取最近 80 条投影记录，再筛选类型、排除外部工具输入、按字符预算裁剪。

结果是带 `chat_history` 标记的文本附件，并带有截断标记和原因。80 条指界面时间线记录，不能理解成 80 轮完整问答。它解释了不同模型如何看到前文，也解释了早期调试结果为何可能没传过去。这个限制只针对该交接路径，不适用于整个历史库。

### P09 终端指示灯和通知如何找到对应对象（Terminal Activity）

从 **Command Center → New terminal** 在当前工作区运行测试或手动使用 CLI。项目还可配置新工作树自动打开日志终端。[工作区操作](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/parallel-development.md#L26-L40) · [终端配置](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/worktrees/index.md#L257-L286)

Paseo 的终端状态初始为未知，活动由 hook 上报。终端列表按工作区 ID 区分，但同目录的其他工作区也可能收到状态汇总。于是另一工作区看到完成标识，却不会多出一个可以直接输入的终端。[状态分发](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/terminal-activity.md#L7-L37)

终端 Agent hook 默认关闭。打开 **Host → Terminals** 的相关开关会改写实际的 Claude、Codex 配置，关闭时按标记移除。外部终端缺少 Paseo 终端标识时这些 hook 不生效。[安装边界](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/terminal-activity.md#L89-L105) 点击 Agent 通知时会重新按主机和 Agent 找当前工作区，终端通知按工作区跳转。[通知路由](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/notifications.md#L3-L26)

### P10 内置浏览器可由人和 Agent 共同操作（Browser Tools）

先从工作区 **New browser** 访问本地服务。人可直接验证表单，也可按主机开启 **Tools & prompts → Browser** 并重新加载 Agent。默认关闭的工具启用后，Agent 能访问浏览器已登录状态。只有后台程序运行、桌面应用未连接时，浏览器工具会返回错误。[入口、授权与宿主](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/browser.md#L15-L50)

Agent 获取包含控件和状态的可访问性树，按快照中的引用点击或填写。页面变化后引用会过期，需要重新获取。也能查看截图、控制台消息和网络耗时。浏览器按工作区约束，上传限制在工作区目录内。对话框有预设处理，例如确认框默认被取消，可能改变自动测试路径。[操作与边界](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/browser.md#L52-L83)

若一台后台程序同时连了多个可开页的桌面端，[BrowserToolsBroker](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/server/src/server/browser-tools/broker.ts#L305-L327) 会报 `browser_host_ambiguous`，要求指定目标。这与单纯选择“当前工作区的网页”有明显区别，后台还必须确定由哪一个桌面实例执行。

### P11 从本地差异进入 PR 与失败检查（Review and Delivery）

在 **Changes** 打开差异，用 **Files** 编辑源码，分屏保留会话。在同一工作区再开启一个审查 Agent 时，二者会看到同一批未提交修改。[工作流](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/parallel-development.md#L26-L46) 还可从 Diff 面板直接[发送反馈](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/CHANGELOG.md#L1244-L1248)。

托管代码审查中，可把 PR 评论或整条讨论加入聊天。单条空评论会被过滤，[失败检查才提供日志附加入口](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/app/src/git/pull-request-panel/context-attachment.ts#L39-L72)。[整条讨论](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/packages/app/src/git/pull-request-panel/context-attachment.ts#L89-L134) 带 PR 链接、文件位置、解决状态和过期提示，避免把一条针对旧代码的意见当成最新问题。GitLab 手工任务的状态还要结合 `allow_failure`，GitHub 查询受账号级预算约束。[平台差异](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/docs/forge-providers.md#L246-L260)

### P12 自动命名、提交文案和主聊天可能使用不同模型（Metadata Generation）

工作区标题、分支名、提交信息和 PR 正文可以由单独的后台调用生成。默认 Automatic 会按候选顺序尝试可用模型，当前选择可能排在最后。选 Manual 后只尝试显式配置的模型，全部失败时标题或分支名不生成，提交与 PR 使用占位文字。[模型顺序和失败结果](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/metadata-generation.md#L9-L47)

这意味着看见聊天使用一个订阅账号，仍不足以断定生成分支名或读取差异起草 PR 时使用了同一服务商。对于使用外部服务的项目，审计范围还包括这些后台调用。

### P13 定时新任务与原会话心跳（Schedules and Heartbeats）

**Schedules** 里设置仓库、模型、周期和提示，每次新开 Agent。**Heartbeat** 向同一条会话周期性追加指令，可用于反复查看尚未结束的 CI。两者共用 cron 调度，但可执行的修改、暂停和归档动作不同。[两种运行方式](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/schedules.md#L11-L37)

定时任务默认结束后归档，采用工作树隔离时还可能触发工作树清理。关闭 **Archive on finish** 可保留独立工作区。心跳复用会话，没有该选项。[运行后行为](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/schedules.md#L39-L45) 此处的心跳会产生新的 Agent 输入，与设备在线探测完全不同。

### P14 语音输入可以留在本机，但语言和推理另算（Voice）

听写默认开启，持续语音模式需主动打开。语音识别与合成能用本地模型，也能选 OpenAI 服务。涉及推理时复用已安装、已登录的 Agent。缺少本地语音模型时会下载，设置页可查看体积、语言并删除。[语音路径](https://github.com/getpaseo/paseo/blob/7e2cee446213d22bdfc8458b2900d22df28ba7b8/public-docs/voice.md#L11-L36)

默认本地识别模型仅支持英文，中文使用者即使改了语言字段，也不能让只有英文能力的模型直接识别中文。文档提供多语言候选，但本次没有实测中文识别质量。“本机识别语音”也不能推导出后续推理完全离线。

## 五、真实报告揭示的边界（Reported Failure Cases）

这些问题在本次查询的 GitHub 列表中为 open。用户报告未在本机复现。后续快照可能已加入修复，不能把单个版本的问题扩展成全部版本的缺陷。

| 对象和报告日期 | 当事人观察 | 为什么值得单独核对 |
|---|---|---|
| Orca [#56577](https://github.com/stablyai/orca/issues/56577)，12 月 4 日 | macOS、Orca 1.4.284 和 Claude Code 2.1.335。将 Chat 分叉至终端时，报告称新进程没有带上原 `CLAUDE_CONFIG_DIR`，即使只配一个账号也恢复失败 | 标签上的账号数量与进程实际读取哪个配置目录是两件事 |
| Orca [#57530](https://github.com/stablyai/orca/issues/57530)，12 月 5 日 | 使用 Orca 1.4.288 的用户希望统一处理多份旧账号终端。选中账号变化后，多个工作树里的运行中终端仍提示需要重启 | 这是改进请求。它与官方 Codex 切换文档一致，可解释为何状态栏新账号与当前终端不同 |
| Orca [#56795](https://github.com/stablyai/orca/issues/56795)，12 月 4 日 | 有用户报告单个 Bot 的约 152 个暂停会话在 15 分钟内陆续恢复，产生内存压力 | 此例属于大批量自动续作，不能推断个人一两条聊天也会复现。取样源码已有[每轮派发数量限制](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/src/main/native-chat/agent-session-wire/recovery/structured-agent-session-usage-limit-continue.ts#L22-L32)，它与全机同时运行数仍是不同指标 |
| Paseo [#11063](https://github.com/getpaseo/paseo/issues/11063)，11 月 27 日 | 用户没有预设分支名，Agent 先记录占位分支，后台命名随后修改分支，按旧名称 push 失败 | 能解释自动命名和终端脚本并发执行时的时序问题，不能据此认定所有分支都会改名 |
| Paseo [#10617](https://github.com/getpaseo/paseo/issues/10617)，11 月 23 日 | 先选择 Terminal 后再次新建工作区，输入区延续上次模式。用户以为在发聊天，实际启动了 shell | 相似外观会隐藏执行对象差异。该报告描述误启动 shell，未证明任意聊天文字都被当作命令执行 |
| Paseo [#12414](https://github.com/getpaseo/paseo/issues/12414)，12 月 7 日 UTC | 用户报告打开旧会话时较晚返回的历史快照覆盖较新的上下文用量、费用和会话指标 | 该问题属于会话指标，与 P03 中订阅报告的时间比较处于两条不同路径 |

## 六、沿同一任务回看差异（Comparative Findings）

| 开发者在本机要弄清的事情 | Orca 可观察的答案 | Paseo 可观察的答案 |
|---|---|---|
| 一个任务到底改了哪几份代码 | O02 的成员仓库、各自基线、变更和 PR 比例 | P04 的工作区与实际工作树关系。此次未取得等价多仓 Task Folder 的证据 |
| 两份实现能否同时验证 | O03 解释哪些本地文件共享，O08 解释怎样圈出视觉问题 | P06 为多份运行服务分配端口，P10 让 Agent 操作和观察当前页面 |
| 账号发生改变后谁继续扣额度 | O04 区分终端与 Chat，O05 区分换号与重置后续作 | P01–P03 区分登录、预设、用量插件，P12 说明文案生成另有调用 |
| 继续工作是否沿用同一对话 | O06 区分普通恢复和跨界面复制，O11 区分进程与历史 | P07 区分排队与插话，P08 明确跨服务商只带有限上下文 |
| 代码改完如何把问题准确送回 | O08–O10 可从页面、代码行、提交 hook 或失败 CI 发起修订 | P10–P11 可从网页验证、Diff、完整 PR 讨论和失败检查带入上下文 |
| 离开屏幕后还会发生什么 | O05、O11、O12 涉及自动续作、休眠与复用终端 | P05、P07、P13 涉及归档清理、后台队列和周期性新输入 |

最能体现两款产品差异的是两个具体动作。Orca 在同一个任务里把多个 Git 仓库的变更与审查结果摆到一起。Paseo 则在同一台机器上让多组前后端服务按工作区互相找到，再让浏览器直接验证。账号选项、终端归属、历史内容、运行状态和可操作权限各有独立边界。
