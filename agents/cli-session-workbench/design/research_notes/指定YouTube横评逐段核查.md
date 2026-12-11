# 一段对话究竟跟着什么走（YouTube Comparison Review）

2026-12-08 核查。 [五款工具结论](五款工具专题对比.md) · [同作者单品与其他实测](YouTube补充演示核查.md) · [B 站横评](B站视频核查.md) · [终端接口](Herdr与Rex终端复用核查.md)

来源为 lustoykov 的 [四款工作区对比](https://www.youtube.com/watch?v=LiF75cnpSKM)，YouTube 标注 2026-11-28，长 17:54。作者称自己试用了约一个月。读到了原页简介、六个章节和从 00:00 到 17:47 开始的末段在内的 138 段英文自动字幕。下表是对口述操作的归纳，时间点指相应字幕附近。自动字幕会误写产品名，已按原页章节和上下文校正。没有据此判断帧率、真实延迟、模型版本或后端协议。

[同源 B 站版](https://www.bilibili.com/video/BV1zC15zuEMY/)的部分画面可交叉定位，见[B 站视频核查](B站视频核查.md)。同一位作者的总评和分评只算一个体验来源。**本片没有评 Paseo。** Paseo 采用另一条横评与上游集成测试核对。

## 一、Rex 在三次切换中分别保留了什么（Rex）

| 位置 | 作者做了什么，结果如何 | 回栈需要保留的区别 |
|---|---|---|
| [00:32](https://www.youtube.com/watch?v=LiF75cnpSKM&t=32s) · [01:34](https://www.youtube.com/watch?v=LiF75cnpSKM&t=94s) | 在同一窗口分出两个终端。窗口边上叠放工具图标，鼠标移到不同窗格时上层图标改变 | 叠放图标可提示窗格构成。发送框仍写出具体机器、目录、CLI 和账号，避免同种 CLI 的两个工作身份看起来一样 |
| [00:51](https://www.youtube.com/watch?v=LiF75cnpSKM&t=51s) · [01:50](https://www.youtube.com/watch?v=LiF75cnpSKM&t=110s) | MacBook Pro 和 Mac mini 并列。可按项目、窗口、窗格寻找，也能切到按工作状态排列的活动视图 | 两个导航入口指向同一条会话。项目树适合找旧工作，活动视图用来找下一件需要人处理的事 |
| [02:11–02:43](https://www.youtube.com/watch?v=LiF75cnpSKM&t=131s) | 计数脚本运行时退出应用，后台服务继续运行，重开后数字已经变大 | 证明示例中客户端可分离。若进程仍活，回到现场只需重连。再启动 CLI 会制造第二个进程 |
| [02:44–03:17](https://www.youtube.com/watch?v=LiF75cnpSKM&t=164s) | 手机滚动同一终端，桌面画面跟随。作者描述鼠标移回桌面后能再次操作，还可在手机上从缩略图定位窗格 | 将手机默认做成独立滚动的历史阅读器。共享画面、改变终端尺寸、输入权限分别显示。鼠标经过只给焦点提示 |
| [03:22–03:58](https://www.youtube.com/watch?v=LiF75cnpSKM&t=202s) | 作者安装扩展能力后，要求一个助手在分屏中打开另一个。移动光标时有位置提示 | 采纳焦点追踪，保留手动开并排窗格。用户没有要求自动派工 |
| [04:15–04:43](https://www.youtube.com/watch?v=LiF75cnpSKM&t=255s) | 停止本机 Rex Server，本机相关终端消失。剩下的终端来自仍运行的 Mac mini | 对照 02:11。关客户端、停本机服务、停另一台电脑是三项实验。能看另一台的终端不能证明停机那台的记录已保存 |

## 二、Herdr 用界面补足终端（Herdr Desktop）

| 位置 | 作者描述的操作 | 对本机总面板的影响 |
|---|---|---|
| [05:16–06:04](https://www.youtube.com/watch?v=LiF75cnpSKM&t=316s) | 桌面 App 左边列 Space 和文件树，下方列助手状态，中间保留真实终端 | 让会话列表与终端各自承担查找和输入。Space 的目录名可以是标签，仓库身份仍由 remote 和命名空间决定 |
| [06:13–06:45](https://www.youtube.com/watch?v=LiF75cnpSKM&t=373s) | 在同一标签下再分一格，手动启动另一 CLI。可改标题，也能切到 Mac mini | 单个标签可能承载两个进程。标题和标签都不能做去重键。双窗各自显示账号，只有选中的输入目标允许提交 |
| [07:15–08:41](https://www.youtube.com/watch?v=LiF75cnpSKM&t=435s) | 作者希望并排用浏览器，转到官网展示布局改造、还原默认和社区扩展 | “希望有浏览器”是作者当时的体验。布局预设先限于项目、终端、审阅区的显隐与排列，提供一键复原，不让主题或布局触碰账号 |
| [08:41–09:12](https://www.youtube.com/watch?v=LiF75cnpSKM&t=521s) | 作者明确这一段没有安装手机 App，指向[独立手机演示](https://www.youtube.com/watch?v=lsmGJS-V_Og) | 不能用本片推断 Herdr 手机能力，更不能把桌面 App 的画面当成 Herdr TUI 的接口 |

## 三、T3 Code 怎样让人处理很多个线程（T3 Code）

| 位置 | 作者描述的操作 | 适合借鉴和必须约束的部分 |
|---|---|---|
| [09:20–10:11](https://www.youtube.com/watch?v=LiF75cnpSKM&t=560s) | 线程行标机器，右边切浏览器、终端、文件与模拟器。新建时选项目和服务商 | 线程行直接标机器。查看端换到 Mac 时，Windows、WSL、Mac 的执行位置仍各自可见。选择模型后还要看清订阅 |
| [10:11–10:40](https://www.youtube.com/watch?v=LiF75cnpSKM&t=611s) | 收起已处理的线程，另看 PR、Issue、额度、不同时间范围的 token 与费用 | “我处理过了”只改变个人列表。对话未删除，工作树未清，额度窗口、用量与估算价格分账 |
| [10:48–11:17](https://www.youtube.com/watch?v=LiF75cnpSKM&t=648s) | 两台环境之间可关联，介绍按资源自动选择机器 | [环境说明](https://github.com/pingdotgg/t3code/blob/4a68c84103da3859d8b363a009216590b1b795ed/docs/user/remote-access.md#L55-L61)限定了共享项目中新线程的自动选机。回栈只显示建议与原因，原会话固定原机 |
| [11:18–11:51](https://www.youtube.com/watch?v=LiF75cnpSKM&t=678s) | 从手机定位线程，再打开桌面的内置浏览器并操作。作者主观觉得有延迟 | 跨端跳到同一轮、同一份预览有价值。手机首期只读，不能连带获得浏览器操作权限和登录态 |
| [11:58–12:38](https://www.youtube.com/watch?v=LiF75cnpSKM&t=718s) | 关闭实验设置中的传统侧栏后，线程按活动出现，逐个处理、收起，聊天中可嵌入预览 | 在项目树旁提供待处理流。默认先排需要决定的事项，普通完成进入未读；高频输出不挤走审批。批量收起不可代替一次次批准 |

## 四、Orca 从聊天到验收的工作区（Orca）

| 位置 | 作者描述的操作 | 对产品的影响 |
|---|---|---|
| [13:28–14:06](https://www.youtube.com/watch?v=LiF75cnpSKM&t=808s) | 看板、主机、项目和工作树都可导航。作者明确尚未实际使用 Bots | 看板适合按任务状态聚合。把已知的主从关系作为来源展示，不提供派工控制 |
| [14:06–14:45](https://www.youtube.com/watch?v=LiF75cnpSKM&t=846s) | 在设置里选择新助手的结构化聊天或终端外观，再从项目展开工作树和助手 | 切布局、启动新进程和接回旧会话用不同动词。[Orca 的适用平台](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L14-L23)还区分原生 Windows、WSL 和 SSH |
| [14:54–15:25](https://www.youtube.com/watch?v=LiF75cnpSKM&t=894s) | 打开浏览器，提到可以导入浏览数据，演示 Markdown 富文本编辑和工作区看板 | 用工作区附带说明、复现步骤和验收清单。浏览器默认隔离，禁止默默导入工作账号的 Cookie |
| [15:25–15:58](https://www.youtube.com/watch?v=LiF75cnpSKM&t=925s) | 在所示创建路径中选机器、项目、助手，建出另一份工作树。不同分支同时可见 | 采纳启动前预览和分支常显。该入口的行为不代表所有新聊天都会开新树 |
| [15:58–16:06](https://www.youtube.com/watch?v=LiF75cnpSKM&t=958s) | 从聊天选择 Continue in terminal，看上去可以顺着原话题继续 | [上游说明](https://github.com/stablyai/orca/blob/cf077eb45db1cdda2d699c8f4fb1c8c8b6fd9caa/docs/site/content/docs/agents/native-chat.mdx#L72-L89)区分两种同名菜单。结构化聊天会复制到新会话，已有终端的聊天视图只切换显示。片中未展示原生编号，不能仅凭按钮判定走了哪条路径 |
| [16:22–17:23](https://www.youtube.com/watch?v=LiF75cnpSKM&t=982s) | 部分讲解转到官网。作者展示扩展、CPU、内存、磁盘和清理入口，也提到操作负担 | 资源详情按需展开。清理前列出未提交、未推送、仍运行和未同步项。收起任务不触发删除 |

## 五、回到两条产品主线（Takeaways）

[17:30 起](https://www.youtube.com/watch?v=LiF75cnpSKM&t=1050s)作者回到个人工作方式，没有给出适用于所有人的统一冠军。对回栈，最值得连起来的是三组镜头。

1. Rex 02:11 和 04:15 分别验证前端退出与服务停止。再加一台从未看过这段历史的设备，才能验证本项目真正关心的关机阅读。
2. Herdr 05:47、T3 12:06、Orca 15:41 分别解决“谁在等我”“处理完放哪里”“这次动了哪份代码”。三种入口共享任务记录，切视图不能复制会话。
3. Orca 15:58 和 B 站横评的切换测试都要求把“看起来连续”拆开验证。查看当前输入者、原生编号、账号和带走的历史范围，再决定是否继续。
