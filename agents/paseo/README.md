# Paseo 源码研究（Paseo Source Study）

调研日期为 2026-12-11。研究基线为 `getpaseo/paseo` 的发布标签 `v0.20.3`，提交 `8fab148489763598fcc7fbf32ec7c0b035861592`。Paseo 自有代码采用 Apache-2.0，随附第三方组件沿用各自许可。[上游许可证](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/LICENSE#L1-L8)

> **本机源码仓库**　`/Users/fancyliu/ai_sourcecode_space/paseo`，克隆时检出 `main`。复核本文请使用标签 `v0.20.3`。

Paseo 把运行位置和操作界面分开。Agent 运行在装有 daemon 的电脑上。人在另一台电脑或手机上发消息、看进度、恢复对话时，客户端连接回执行主机。桌面和终端入口也使用这套主机服务。[产品入口](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/README.md#L81-L116) · [代码包分工](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/README.md#L195-L204)

## 核心发现（Key Findings）

- **断开客户端、关掉 daemon、切换提供方分别会发生什么？** 断线后客户端按游标从主机补历史。daemon 停机时能选择保留终端，重启时发送恢复提示还需满足设置与记录状态。切换提供方时，目标会收到经过筛选和裁剪的历史附件。[客户端重连](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/app/src/timeline/timeline-sync-plan.ts#L40-L65) · [终端保留分支](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/bootstrap.ts#L2259-L2266) · [启动恢复筛选](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/restart-recovery/index.ts#L23-L44) · [交接附件](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L148-L174)
- **同一仓库可以跨主机归组，具体操作仍有执行位置。** 远端仓库与子目录决定归组键，项目和工作区注册表位于每台主机的数据目录。两个工作区甚至可以共用一个实际目录，因此归档记录后还要再判定是否清理工作树。[项目键](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/project-key.ts#L5-L33) · [主机注册表](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/bootstrap.ts#L993-L1001) · [最后引用检查](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-service.ts#L617-L647)
- **可以读回的内容比跨提供方交接的内容多。** SQLite 保存分段时间线，客户端可向前翻页；切换时最多考虑末尾 80 行，另有默认 100,000 字符的交接预算。外部工具输入被排除，截断原因单独记录。[时间线存储](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/timeline/internal/sqlite-backend.ts#L43-L72) · [交接行数](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L15-L24) · [字符预算](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/activity-curator.ts#L9-L15) · [筛选](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L99-L119)
- **恢复已有对话和恢复待办操作用不同的依据。** 客户端读取时间线游标；消息队列用已投递历史判定要不要重发；定时任务会把重启时仍标记为运行中的一轮记为失败。[队列恢复测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/agent-messages/durability.test.ts#L213-L235) · [定时运行恢复](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/schedule/service.ts#L695-L725)

## 按问题阅读（Reading Guide）

| 页面 | 能回答的问题 |
|---|---|
| [01 架构与数据归属](deepwiki/01-架构与数据归属.md) | 手机、桌面、CLI、主机、提供方各管哪些对象？ |
| [02 主机启动与恢复](deepwiki/02-主机启动与恢复.md) | 什么时候服务才算就绪？主机重启时，终端和 Agent 怎样恢复？ |
| [03 时间线与断线重连](deepwiki/03-时间线与断线重连.md) | 手机掉线、翻旧消息或回退对话后，界面如何恢复一致？ |
| [04 Agent 接入、导入与切换](deepwiki/04-Agent接入导入与切换.md) | 从原生 CLI 导入与在聊天里换提供方，各会带来哪些历史？ |
| [05 项目、工作区与 Git](deepwiki/05-项目工作区与Git.md) | 两台主机如何认出同一项目？归档工作区会不会删掉另一工作区共用的目录？ |
| [06 远程连接与设备配对](deepwiki/06-远程连接与设备配对.md) | 怎样连接执行主机？中继和主机分别验证什么？ |
| [07 消息队列与定时任务](deepwiki/07-消息队列与定时任务.md) | 已排队提示和到期计划在中断后分别如何处理？ |
| [08 构建与发布](deepwiki/08-构建与发布.md) | 哪些入口和产物随版本交付，发布流程验证什么？ |
| [09 语音听写与断线恢复](deepwiki/09-语音听写与断线恢复.md) | 正在听写时连接中断，音频和转录怎样恢复？ |

关心 DevLab 的[跨电脑 CLI 会话工作台](../cli-session-workbench/README.md)，可先读 05、02、03，分别核对项目身份、执行进程和历史连续性。关心 Claude 与 Codex 之间交接时，读 04、07，区分已保存的历史、实际发送的上下文和待执行的提示。

## 证据与复核（Evidence and Verification）

正文引用固定到上述完整提交及行号。第 01 至 07 篇按真实入口、落盘位置和失败分支阅读源码，并对照上游测试的输入或断言。第 08 篇另在本机运行一项上游 daemon 入口静态契约测试。未使用真实账号、读取会话数据、启动产品或进行手机配对。本研究描述此版本的实现；实际网络条件、提供方登录状态和后续版本的行为需另行核对。

可在本机源码目录运行以下只读命令，确认当前检出与本文一致。

```bash
git rev-parse HEAD
git describe --tags --exact-match
```

## 版本复查（Version Review）

本专题 10 个 Markdown 文件共引用 163 处源码行号，已逐条对照固定提交检查文件和行号范围，并检查 README 的章节链接。研究克隆保留了上游 `main` 历史和标签。上游更新后，可在源码目录用以下命令查看相关子系统的变动；比较发布版时，将 `origin/main` 换成目标标签。

```bash
git fetch origin --tags
git diff --stat v0.20.3..origin/main -- packages/server packages/app packages/relay
```
