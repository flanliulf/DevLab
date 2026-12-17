# Multica 源码研究（Multica Source Study）

调研日期为 2026-12-11。研究基线为 [multica-ai/multica 的 v0.14.3](https://github.com/multica-ai/multica/releases/tag/v0.14.3)，对应提交 `5258ad93a0001852ce81596c5bafcce2adaec56f`（2026-12-09）。正文链接固定到该提交。

> **本机源码仓库**　`/Users/fancyliu/ai_sourcecode_space/multica`，克隆时检出 `main`。复核本文请使用标签 `v0.14.3`。

Multica 把团队看板和执行机器连在一起。人给工单指定 Agent，服务器把这次运行写进队列，执行机器上的 daemon 领取任务并调用对应 CLI。理解它时，先分清工单、一次执行和 CLI 原生会话：工单能继续跟进，一次执行会结束，原生会话能否恢复取决于当时的执行环境。[指派入口](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/handler/issue_trigger.go#L207-L226) · [任务完成记录](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/db/queries/agent.sql#L1239-L1249) · [会话恢复条件](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/handler/daemon.go#L3881-L3899)

## 源码里的关键结论（Key Findings）

- **任务在哪运行由 runtime 绑定和在线状态共同决定。** 领取 SQL 确认 Agent 当前绑定关系、runtime 新鲜度，以及同一工单或聊天是否已有这个 Agent 在工作。服务端记录「已派发」之后，daemon 还需要准备目录并报告「已开始」。[领取条件](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/db/queries/agent.sql#L851-L905) · [开始与结束入口](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/cmd/server/router.go#L1853-L1861)
- **跨电脑排查要同时看机器、目录和会话。** daemon 有可持久化的机器标识；本机目录有原地和独立工作树两种模式；Codex 即使有旧会话 ID，也要能找到对应的 rollout 才能续聊。[机器标识](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/identity.go#L20-L39) · [目录模式](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/local_directory.go#L21-L58) · [会话落盘检查](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/daemon.go#L7649-L7666)
- **终态结果与过程日志的可靠性不同。** 完成报告会先尝试进入本机重放队列。过程日志以 SQL 批量写入，数据库崩溃可能丢失最近已确认的批次。要证明曾经执行过某个工具，需识别手中的证据属于哪一层。[终态报告](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/daemon.go#L6889-L6918) · [过程日志的故障窗口](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/db/queries/task_message.sql#L6-L26)
- **团队协作有两套同步机制。** 工作区事件断线后，客户端通过重新获取数据追上；文档编辑另有票据、修订号和冲突合并，默认自托管 Compose 将其列为可选服务。[重连刷新](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/packages/core/realtime/use-realtime-sync.ts#L2275-L2289) · [文档冲突](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/apps/collab/src/documents.ts#L452-L475) · [协作服务](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/docker-compose.selfhost.yml#L283-L300)
- **自托管要看服务边界和许可范围。** 源仓提供前端、后端、数据库与可选协作服务的部署定义，并用构建标签接入 EE 扩展。根许可有附加条件，两个 EE 目录另有许可。[自托管组件](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/docker-compose.selfhost.yml#L38-L74) · [EE 入口](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/cmd/server/ee.go#L1-L7) · [许可范围](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/LICENSE#L1-L13)

## 专题导航（Reading Guide）

| 页 | 从哪个问题读起 |
|---|---|
| [01 总览与仓库地图](deepwiki/01-总览与仓库地图.md) | 从用户操作到执行机器，中间经过哪些进程和组件？ |
| [02 任务派发与状态机](deepwiki/02-任务派发与状态机.md) | 领取响应丢失后如何重投？怎样避免两个执行端重复领到工作？ |
| [03 运行端与工作目录](deepwiki/03-运行端与工作目录.md) | 同一机器上，哪些任务需要排队，哪些任务能隔离运行？ |
| [04 Agent 适配与会话恢复](deepwiki/04-Agent适配与会话恢复.md) | Claude 与 Codex 如何接入？工单继续时，原生会话在哪些条件下能接上？ |
| [05 实时订阅与协作文档](deepwiki/05-实时订阅与协作文档.md) | 看板状态怎样同步？两人同时改文字时怎样处理冲突？ |
| [06 运行记录与数据持久化](deepwiki/06-运行记录与数据持久化.md) | 哪些数据会重放，哪些可能丢失，清理运行日志后还会留下什么？ |
| [07 自托管与云端边界](deepwiki/07-自托管与云端边界.md) | 自托管有哪些服务？出站云请求、企业扩展和许可边界在哪里？ |
| [08 构建与发布](deepwiki/08-构建与发布.md) | 发布标签与分发产物之间如何对应？ |
| [09 定时任务与漏跑恢复](deepwiki/09-定时任务与漏跑恢复.md) | 调度器恢复后怎样选择应补发的定时任务？ |

关注跨电脑 CLI 工作台，可按 **03 → 04 → 06** 阅读。关注团队派单、重复执行和状态同步，可按 **01 → 02 → 05** 阅读。

## 证据与复核（Evidence and Reproduction）

第 01 至 07 篇依据固定版本的源码、SQL、Compose 文件和上游测试编写。这七篇引用的测试用例用于核对输入与断言。第 08 篇另在本机运行上游迁移编号检查，6 项通过，命令与环境记录见该页。此次没有启动 Multica 产品或读取用户会话。复核某条结论时，可以先在源码目录执行 `git rev-parse HEAD`，再对照文中源码位置。版本升级后应优先复核队列条件、原生会话恢复、消息落盘和部署文件。

## 版本复查（Version Review）

本专题 10 个 Markdown 文件共引用 157 处源码行号，已逐条对照固定提交检查文件和行号范围，并检查 README 的章节链接。研究克隆保留了上游 `main` 历史和标签。上游更新后，可在源码目录用以下命令查看相关子系统的变动；比较发布版时，将 `origin/main` 换成目标标签。

```bash
git fetch origin --tags
git diff --stat v0.14.3..origin/main -- server/internal server/pkg/db apps
```
