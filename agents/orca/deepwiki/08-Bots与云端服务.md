# Bots 与云端服务（Bots and Cloud Services）

基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。

**结论先行**

- **Bot 不是云端 agent，而是“本机上一个有家目录的常驻 native chat”**：每个 bot 在 `~/.orca/bots/<folder>` 有一个 home（SOUL.md / MEMORY.md / memory/），home 是隐藏项目组里的一个 folder workspace，bot 的每个会话就是跑在这个 workspace 里的 Claude Code / Codex 等 native chat。代码活不在 home 里干，而是由 bot 作为 coordinator 用 `orca orchestration worker-start` 派给 worker，在独立 workspace 里干并开 PR。
- **外部事件到达本机走的是“出站长轮询 + 无内容唤醒 socket”，不是入站 webhook**：桌面端以登录的 Orca 账号向 `connector.orca.dev` 发 hello / poll / acks / events；Slack、Linear、GitHub 的事件由 Orca 托管的 connector 服务接收后排成 delivery，本机 poll 拉走。仓库里的 `cloud/apps/connector-wake` 只是一个“告诉你该 poll 了”的 Cloudflare Worker，帧内容固定、不带业务数据。
- **真正处理 Slack / Linear / GitHub 事件的 connector 服务不在本仓库**：`cloud/README.md` 明说“托管服务由 Orca 运行，不在此仓库”，开源的只有线协议 `cloud/packages/connector-contract`。所以 Bots 的 chat 集成**事实上不可自托管**（除非按契约自己重写服务端）。
- **`cloud/apps/relay*` 与 `push` 服务的是“手机 ↔ 桌面”配对通道，不是 Bots 的外部事件通道**：Slack / Linear / GitHub 事件从不经过它们。但 Bots 并非只在 team share 时才碰到它们：owner 的手机 App 有完整的 bots 界面（Items、connectors、SOUL/MEMORY 等），走的是与其他功能相同的手机 ↔ 桌面 RPC；push 网关也会推送 bot 的 “Needs you” 角标计数（见 2 节）。端到端加密（tweetnacl NaCl box）覆盖 relay 数据面，以及 team share 经云端中转的 relay offer 与离线暂存消息，**不覆盖** Slack / Linear / GitHub 的 connector 路径：那条路径上云端能看到提问原文与 bot 的回复正文。
- **权限模型的核心是“每个 bot 都以 owner 身份运行”**：谁能问（Who can ask）由 owner 配的 members / shares 决定并在云端与本机双重校验；非 owner 的文字被 fenced 成“上下文而非指令”；bot 在被唤醒的线程里只以 bot 身份发言（最终消息由 Orca 代贴，中途发言走 `orca bot reply`），其余地方用 owner 自己的 `gh` / Linear 登录做事（Slack 例外，始终是 bot 自己）。
- **评测是两套 opt-in 的 vitest benchmark**：真的启动 claude / codex CLI 当 bot，把 `orca` 换成一个记录写操作的 stand-in，按“结果而非命令顺序”打分，并把基础设施失败与 bot 失败分开计。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/shared/bots/bot-record-schemas.ts`、`src/shared/bot-types.ts` | Bot 记录的 zod schema（agent、members、shares、slack/linear/github 链接等）与派生工具函数 |
| `src/main/bots/bot-home.ts`、`bot-preamble.ts` | bot home 目录布局；每个 home 会话开场注入的“你是谁 / 怎么干活”规则 |
| `src/main/bots/bot-items-*.ts`、`src/shared/bots/bot-items.ts` | Items（bot 为 owner 做的事、Needs you 提问）的 SQLite 存储与线格式 |
| `src/main/bots/bot-work-*.ts` | “哪个对话把代码活交给了哪个 worker”的链接表，状态实时读编排层 |
| `src/main/bots/db-worker/` | bots DB worker：items / work 两个 SQLite store 的 SQL 全部在 worker 线程执行 |
| `src/main/bots/team-share/`、`shared-with-me/`、`sharing/` | 把 bot 共享给队友的 Orca 账号 / 接收别人共享的 bot / 以链接分享 bot 包 |
| `src/main/connector-cloud/` | 本机到 connector 云的客户端：token mint、hello、poll、wake socket、delivery 分发、事件与回复 outbox |
| `src/main/external-conversations/` | “conversation seam”：把一个外部对话（Slack 线程、issue、PR）绑定到本机一个 chat，并保证投递幂等 |
| `cloud/packages/connector-contract/` | 本机与 connector 服务之间的线协议（hello / delivery / event / action / trigger / webhook / share / wake） |
| `cloud/apps/connector-wake/` | Cloudflare Worker + Durable Object：每台主机一个只持有 socket 的对象，发“该 poll 了”帧 |
| `cloud/apps/relay`、`relay-edge`、`relay-ingress`、`relay-fence-broker`、`push` | 手机 ↔ 桌面 relay（director / cell、边缘 Worker 版、区域入口代理、迁移栅栏代理）与移动推送网关 |
| `src/cli/bots/`、`src/cli/slack/`、`src/cli/webhooks/` | bot agent 在 shell 里用的 `orca bot ...`、`orca slack ...`、`orca webhooks ...` 命令 |
| `src/cli/bot-automation-eval/`、`src/cli/bot-orchestration-eval/` | 两套真实 agent CLI 的 bot 评测 |
| `src/main/provider-relay/` | 与云无关：把 chat 的 agent 进程托管到终端 daemon 下，使其跨宿主重启存活 |
| `src/main/managed-server/` | 与云无关：桌面端向 SSH / WSL 远端安装、激活、升级、回滚 `orcad` 的事务化流程 |

## 1. Bot 的领域模型

### 1.1 Bot 记录：一条 profile 里的 JSON

Bot 本体不是数据库行，而是 profile 状态里的一个数组，加载时逐条用 `BotSchema` 校验，读不懂的记录被丢弃而不是让整个 profile 加载失败（[src/shared/bot-types.ts:208](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bot-types.ts#L208)，调用点在 [src/main/persistence/loading-store/profile-loading/normalize-loaded-profile-state.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/main/persistence/loading-store/profile-loading/normalize-loaded-profile-state.ts#L71)）。schema 里大量字段写成 `.optional().catch(undefined)`，意图是“新版本加的字段旧主机读到时静默丢弃”，这是它跨版本、跨设备（桌面 / 手机 / 远端 orcad）共存的基本手段。

关键字段（[src/shared/bots/bot-record-schemas.ts:155](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L155) 起）：

| 字段 | 含义 |
| --- | --- |
| `hostId` | v1 只允许本机执行主机，注释写明“SSH 和 WSL 主机以后再说”（[L160](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L160)） |
| `folder` / `folderWorkspaceId` | home 在 `~/.orca/bots` 下的目录名（只是名字，不是路径，防止指到外面）与对应的 folder workspace（[L162-L164](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L162-L164)） |
| `agent` | bot 用哪个 native chat agent，取值来自 `BOT_AGENTS`（claude、codex、antigravity 等，[L27](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L27)） |
| `paused`、`permissionMode`、`launch` | 暂停开关、owner 覆盖的权限模式、模型与启动选项（[L179-L184](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L179-L184)） |
| `members` | 各 chat 服务里“允许问这个 bot 的人”（Slack / GitHub / Linear 的用户 id，[L186](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L186)） |
| `shares` | 共享给哪些 Orca 账号或邀请邮箱（team share，[L187](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L187)） |
| `slack` / `slackApps`、`linear` / `linearWorkspaces`、`github`、`discordServers` | 各 connector 的安装链接；任一非空即 `botHasConnector`（[src/shared/bot-types.ts:89](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bot-types.ts#L89)） |
| `hostMcpServers`、`projectSecretGrants`、`google` | 是否继承主机的 MCP 列表、被显式授予的项目 secret 名单、是否可用主机上的 Google 登录（`googleAccounts` 缺省时为全部账号）；secret 授权注释强调“缺省即无，绝不隐式继承”（[L206-L219](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L206-L219)） |
| `chatSessionId` | bot 的 “Chat”：它唯一的长期对话，首次打开前为 null（[L223](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L223)） |

### 1.2 Home、Chat 与 bot session

- **Home** 是一个只放笔记的目录：SOUL.md（它是谁）、MEMORY.md 与 `memory/`（它记得什么）（[src/main/bots/bot-home.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-home.ts#L1)）。根目录对真实安装统一为 `~/.orca/bots`，隔离运行用 `<userData>/bots`，避免测试写进真实环境（[bot-home.ts:96-L99](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-home.ts#L96-L99)）。
- **bot session** 就是“launch 目录落在某个 bot home workspace 里的 native chat”。判定方式很朴素：拿会话的 `workspaceId` 去匹配各 bot 的 `folderWorkspaceId`，匹配上就给它渲染 preamble，否则返回 null（[src/main/bots/bot-preamble.ts:244-L269](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L244-L269)）。也就是说 bot 身份来自“在哪个目录启动”，而不是来自某个特殊进程类型。
- **会话的几种来源**：owner 在 Orca 里打字的 Home Chat；一个 Slack 线程 / issue / PR 各自绑定的 chat；automation 运行；Look around（按时段自动巡视，只读，[src/main/bots/bot-look-around-runner.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-look-around-runner.ts#L1-L3)）；以及 bot group（多 bot 群聊房间，有自己的一组 SQLite 表，见 `bot-group-store-tables.ts`）。

### 1.3 Items 与 “Needs you”

Items 是 bot 的工作台账：“bot 在为 owner 做什么、需要 owner 做什么”，每个 item 属于一个 bot 和它的一个 chat，主机上的 store 是事实来源（[src/shared/bots/bot-items.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-items.ts#L1-L2)）。

```ts
// src/shared/bots/bot-items.ts L7-L15
/** Waiting: its work waits on something outside the bot and its owner; Needs you waits on the owner. */
export const BOT_ITEM_STATUSES = [
  'planned', 'working', 'waiting', 'needs_you', 'done', 'canceled'
] as const
```

SQLite 里是三张表：`items`（含 `number`、`owner_bot_id`、`chat_id`、`done_means`、`status`、乐观锁用的 `version`）、`item_links`（`kind` 限定为 dispatch / pr / url / file）、`item_events`（事件流，带 `mail` 列标记“该通知对应 chat 的邮件是 owed 还是 sent”）（[src/main/bots/bot-items-schema.ts:30-L75](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-items-schema.ts#L30-L75)）。初始建表的 `status` CHECK 不含 `waiting`，由后续迁移加入（[L119](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-items-schema.ts#L119)）。`mail` 列体现了一个要点：**item 的变更与编排邮箱之间是 outbox 关系**，别人改了 item，由 Orca 负责把“item mail”投给拥有它的 chat。

“Needs you” 有两个面：

1. **Item 级**：bot 用 `orca bot item set <n> --status needs-you --comment ... --ask ... --option ...` 把决策挂在 item 上（`--option` 变成快捷回复按钮，owner 的回答作为普通 comment 回到 item mail）（[bot-preamble.ts:74](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L74)）。
2. **Turn 级 prompt**：agent 的工具审批 / 提问会作为 `prompt` 事件发给云端，种类为 `approval`、`question` 或只能在 Orca 里回答的 `unsupported`（[cloud/packages/connector-contract/src/event-messages.ts:43-L73](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/event-messages.ts#L43-L73)），在 Slack 里点了选项后以 `answer` delivery 回到本机。

### 1.4 Work 记录与持久化（bots-db-worker）

`bot-work.sqlite` 只存“链接”：哪个对话地址（connector 对话或 bot 自己的 chat）把活交给了哪个 Dispatch，**工作状态一律实时从编排层读**，SQLite 只负责“每个地址至多一条活跃行”的约束（[src/main/bots/bot-work-store.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-work-store.ts#L1-L3)、[L20-L27](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-work-store.ts#L20-L27)；文件位置 [bot-work-ops.ts:27-L29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-work-ops.ts#L27-L29)）。

所有 bot 相关 SQL 都跑在一个 worker 线程里，主线程通过按 store 命名空间化的请求访问：

```ts
// src/main/bots/db-worker/bots-db-worker-protocol.ts L4-L15
export const BOTS_DB_STORES = ['items', 'work'] as const

export type BotsDbStoreName = (typeof BOTS_DB_STORES)[number]

export type BotsDbWorkerRequest = {
  id: number
  store: BotsDbStoreName
  /** The store's file: one per profile. */
  path: string
  op: string
  args: unknown[]
}
```

worker 侧“一次一个请求、每个请求对应一次 store 调用”，并在空闲 30 秒后收缩内存（[bots-db-worker-entry.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/db-worker/bots-db-worker-entry.ts#L1-L2)、[L18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/db-worker/bots-db-worker-entry.ts#L18)、[L49-L52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/db-worker/bots-db-worker-entry.ts#L49-L52)）。这样 SQLite 的同步 API 不阻塞 runtime 线程，又不需要引入异步驱动。

### 1.5 “卡片”与“共享”这两个多义词

源码里叫 card / share 的东西各有三种，容易混：

| 名称 | 是什么 | 出处 |
| --- | --- | --- |
| Agent card | 队友邀请页上展示的 mascot、底色、服装与服务列表；只传 id，不传图片，上传的头像留在 owner 电脑上 | [share-messages.ts:47-L61](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/share-messages.ts#L47-L61) |
| Reply card | `orca bot reply` 发到 Slack 的结构化卡片，需云端 hello 里列出 `reply.card` | [hello-messages.ts:215-L217](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/hello-messages.ts#L215-L217) |
| Offer card | bot 提议“新建一个 bot”或“连接某服务”时 Orca 给 owner 显示的卡片，owner 不点就什么都不创建 | [bot-preamble.ts:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L47)、[L59](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L59) |
| Team share | 把 bot 共享给 Orca 账号或邮箱；主机拥有名单并在 hello 里发布，云端镜像并中转队友的 accept | [src/shared/bots/bot-team-shares.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-team-shares.ts#L1-L2) |
| Share by link | 把 bot 打包成一个链接（`bot-<id>` 包），别人据此新建自己的 bot | [src/main/bots/sharing/bot-share-service.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/sharing/bot-share-service.ts#L1-L3) |
| Who can ask（members） | 不是共享，而是各 chat 服务里允许提问的人 | [bot-askers.ts:14-L26](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/bot-askers.ts#L14-L26) |

`src/shared/bot-mascots` 只是这些 mascot 的 svg / webp 素材与 outfits 目录，不含逻辑。

## 2. 云端组件与部署形态

```mermaid
flowchart LR
  subgraph ext["外部服务"]
    slack["Slack / Linear / GitHub / Discord"]
    caller["任意 webhook 调用方"]
  end
  subgraph hosted["Orca 托管 未开源"]
    auth["auth 服务 login.onorca.dev"]
    conn["connector 服务 connector.orca.dev"]
  end
  subgraph cf["Cloudflare Workers 本仓库 cloud/apps"]
    wake["connector-wake Worker + ConnectorHost DO"]
    edge["relay-edge Worker + HostRelay / SpliceRelay / UserHosts DO"]
  end
  subgraph gcp["GCP 上的 Node 服务 本仓库 cloud/apps"]
    relay["relay director / cell"]
    ingress["relay-ingress TLS 代理"]
    push["push 网关"]
    fence["relay-fence-broker"]
  end
  subgraph host["用户自己的机器"]
    desk["Orca 桌面端 或 orca serve / orcad"]
    bot["bot chat + workers"]
  end
  phone["Orca 手机端 / 队友设备"]

  slack -- 事件 --> conn
  caller -- hook URL --> conn
  conn -- "POST /__admin/wake 只含主机 id" --> wake
  desk -- "出站 WSS 只收 wake 帧" --> wake
  desk -- "出站 HTTPS hello / poll / acks / events / replies / actions" --> conn
  desk -- "换取 5 分钟 connector token" --> auth
  conn -- "以 bot 身份回帖" --> slack
  desk --> bot
  desk -- "出站 WSS E2EE" --> relay
  phone -- "出站 WSS E2EE 含 bots 界面的 RPC" --> relay
  phone -. "区域入口 推断" .-> ingress
  ingress --> edge
  desk -- "注册推送 token 含 Needs you 角标" --> push
  push -- APNs / FCM --> phone
  fence -. "迁移栅栏" .-> relay
```

各 app 的职责与部署形态（以配置文件为准）：

| app | 职责 | 部署形态与证据 |
| --- | --- | --- |
| `connector-wake` | 无状态路由 + 每台 connector 主机一个 `ConnectorHost` Durable Object，只持有 wake socket，不写存储、无 alarm、无 timer（[connector-host.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/connector-host.ts#L1-L2)） | Cloudflare Workers；仓库内 `wrangler.jsonc` 明说“仅供本地 dev 与测试，部署配置在私有仓库”（[wrangler.jsonc:3-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/wrangler.jsonc#L3-L5)、[L12-L16](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/wrangler.jsonc#L12-L16)） |
| `relay` | 手机 ↔ 桌面 relay 服务端；同一镜像按 `ORCA_RELAY_ROLE` 跑成 combined / director / cell（[apps/relay/src/config.ts:47](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay/src/config.ts#L47)、[cloud/README.md:22-L23](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L22-L23)） | 容器：`node:24.22.2-alpine` 多阶段构建、非 root、暴露 8080（[apps/relay/Dockerfile:1](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay/Dockerfile#L1)、[L37-L39](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay/Dockerfile#L37-L39)）；安全评审文档提到 staging / production / Asia cell 的 COS 主机镜像，可知 cell 跑在 GCE 的 COS 主机上（推断，见 [relay-security-2026-10-21.md:74-L78](https://github.com/stablyai/orca/blob/v1.4.301/cloud/docs/relay-security-2026-10-21.md#L74-L78)） |
| `relay-edge` | relay 的边缘版：每台主机一个 `HostRelay` DO 持有控制 socket，数据面在池化的 `SpliceRelay` DO，`UserHosts` DO 做账号删除索引；凭据与分配仍在 relay 的 Postgres，通过 Hyperdrive 访问 | Cloudflare Workers（[relay-edge/wrangler.jsonc:19-L32](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.jsonc#L19-L32)、[host-relay.ts:1-L6](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/src/host-relay.ts#L1-L6)、[splice-relay.ts:1-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/src/splice-relay.ts#L1-L5)）；与 connector-wake 一样，仓库内配置“部署了也不可达”（[wrangler.jsonc:3-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.jsonc#L3-L5)）；另有一个每 5 分钟 cron 的告警 Worker，与 edge 分开部署以便 edge 故障时仍能报警（[wrangler.alerts.jsonc:3](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.alerts.jsonc#L3)、[L11](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.alerts.jsonc#L11)） |
| `relay-ingress` | 无状态入口：为一个公网域名终结 TLS，再以 TLS 重新发往边缘 Worker，并加签名的 ingress 头；注释示例的入口名是 `cn`（`https://cn.relay.<zone>`） | Node 容器，自带 Dockerfile，暴露 8443 与健康端口 8081（[relay-ingress/Dockerfile:32-L34](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-ingress/Dockerfile#L32-L34)、[src/proxy.ts:1-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-ingress/src/proxy.ts#L1-L5)、[src/index.ts:1-L8](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-ingress/src/index.ts#L1-L8)） |
| `relay-fence-broker` | 私有、仅 IAM 可调：持有持久的 mutation lease、Terraform checkout 与一条很窄的 Compute 变更权限；调用它的 workflow 只有读与 invoke 权限（[cloud/README.md:24-L27](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L24-L27)） | Hono + `@hono/node-server` 的 Node HTTP 服务，经 GCE metadata server 取服务账号 token（[src/google-metadata.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-fence-broker/src/google-metadata.ts#L1-L2)），lease 存在 Google Storage（[src/app.ts:4-L6](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-fence-broker/src/app.ts#L4-L6)）；仓库内**没有** Dockerfile，镜像组装在私有仓库（[cloud/README.md:68-L70](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L68-L70)），具体跑在 Cloud Run 还是 GCE 未知 |
| `push` | 移动推送网关，持有 APNs key，经 APNs / FCM 发推送；日志只有聚合计数 | 独立的 Cloud Run 服务（[cloud/README.md:38-L48](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L38-L48)、[L63-L64](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L63-L64)），镜像同为 `node:24.22.2-alpine`、暴露 8080（[apps/push/Dockerfile:21](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/push/Dockerfile#L21)、[L43-L45](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/push/Dockerfile#L43-L45)） |

除上述 Dockerfile 与 wrangler 配置外，整个 `cloud/` 下没有 fly.toml、Terraform 或 Cloud Run service YAML；“Cloud Run / GCE”这类部署形态只来自 README 与安全评审文档的文字。

与 Bots 的交集：owner 手机上的 bots 界面（`mobile/src/bots/` 下约 190 个文件）通过手机 ↔ 桌面的通用 RPC 调本机（[mobile/src/bots/bot-automation-operations.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/mobile/src/bots/bot-automation-operations.ts#L3)），手机可达时即走上面的 relay（推断）；桌面端还统计“需要 owner 的 item 数”作为手机 App 图标角标经 push 下发（[src/main/runtime/push/needs-you-badge-count.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/push/needs-you-badge-count.ts#L1)）。这两条都不承载 Slack / Linear / GitHub 事件。

`cloud/packages/*` 是契约与共享库：`relay-contract`（relay 的帧、关闭码、准入预算、splice 状态机）、`push-contract`、`connector-contract`，以及 `cloud-database` / `postgres-schema`（Postgres 连接、leader lock、schema 迁移）。桌面端源码直接 import 这些契约文件，例如 [src/main/connector-cloud/connector-wake-channel.ts:3-L7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-wake-channel.ts#L3-L7)，所以**契约是单一事实来源，客户端与服务端同版本编译**。

需要特别澄清的三个名字：

- **`src/main/provider-relay` 与云 relay 无关**。它让 POSIX 无窗口主机（`orca serve` 或 SSH 上的 `orcad`）上的 chat agent 进程跑在主机的终端 daemon 之下，从而在主机重启或升级后存活（[host-daemon-provider-relay-route.ts:27-L30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/provider-relay/host-daemon-provider-relay-route.ts#L27-L30)）。
- **`src/main/managed-server` 不是 Orca 托管的云服务器**，而是桌面端管理远端 `orcad` 的生命周期：不可变的版本目录（[install/remote-versioned-install.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/remote-versioned-install.ts#L1)）、候选就绪后才在持久栅栏与日志下激活、失败时恢复在任版本（[install/orcad-remote-deploy.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/managed-server/install/orcad-remote-deploy.ts#L1)），外加隧道、自动更新、崩溃循环与回滚（`lifecycle/` 下的文件名）。它与 Bots 的关系只在于：connector 也能跑在这些无窗口主机上（见 3.1）。
- **`cloud/docs/relay-security-2026-10-21.md` 是依赖与镜像扫描报告**，不是信任边界设计文档；它自己也声明未验证线上 IAM、网络与已部署版本（[L161-L164](https://github.com/stablyai/orca/blob/v1.4.301/cloud/docs/relay-security-2026-10-21.md#L161-L164)）。

## 3. 触发链路：从 Slack 里 @bot 到本机起活

### 3.1 连接的建立：账号、token、hello

1. **谁持有连接**。只有“云端有可能给它派活”的主机才保持 connector 连接：有 bot 接了 Slack / Linear / GitHub / Discord，或（团队共享开启时）有共享名单，或有 webhook 规则；只在 Orca 里聊的 bot “什么都听不到”（[src/main/connector-cloud/connector-connection-need.ts:6-L17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-connection-need.ts#L6-L17)）。运行时种类是 `desktop` 或 `serve`（Electron `orca serve` 或 orcad，[connector-machine.ts:17-L22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-machine.ts#L17-L22)）。
2. **Token**。桌面端用 Orca 登录会话的 access token 向 auth 服务的 `/v1/desktop/auth/connector-token` 换一个约 5 分钟的 connector token，身份是 `(sub, mid)`：用户与每次安装的 machine id（[connector-endpoints.ts:3-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-endpoints.ts#L3-L5)、[profile-cloud-auth-config.ts:96-L98](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts#L96-L98)）。mint 时附带一份 **host-key proof**：本机 `connector-host-key.json` 里的 Ed25519 私钥对 `{userId, machineId, signedAt}` 签名，证明“请求来自拥有该 install id 的那台机器，泄露的 id 本身不够冒充主机”（[connector-host-key.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-host-key.ts#L1-L3)、[connector-token-mint.ts:236-L255](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L236-L255)）。key 不匹配时只有“刚重新登录”才能替换（[L64-L68](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L64-L68)）。
3. **Hello**。本机把自己的能力与 bot 清单告诉云端：`features`、`sources`、每个 bot 的 `id / name / agent / members / paused / handle / sharedWith`，以及 automation 的事件规则 `triggers`（[hello-messages.ts:89-L143](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/hello-messages.ts#L89-L143)）。**云端对 bot 的认知只来自 hello**，所以首次给 bot 建 Slack app 前必须先 hold 住连接让 hello 落地（[connector-cloud.ts:104-L119](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-cloud.ts#L104-L119)）。云端回 `helloRev`，此后 poll / acks / events 都带它，旧 rev 一律 409 `hello_required`（[hello-messages.ts:156-L157](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/hello-messages.ts#L156-L157)）。
4. **能力协商是双向的 feature list**，而不是版本号：`CONNECTOR_CONTRACT_VERSION` 只在破坏性变更时才动（[connector-limits.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L1-L2)），其余一切靠“机器列出它会的、云端只用它列出的；云端列出它收的、机器只发它列出的”（[hello-messages.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/hello-messages.ts#L35)、[L158-L165](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/hello-messages.ts#L158-L165)）。本机这一侧列出的 feature 见 [connector-hello.ts:42-L60](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-hello.ts#L42-L60)。

### 3.2 唤醒通道：socket 只说“该 poll 了”

没有 wake offer 时本机就是长轮询：poll 被云端 hold 住约 50 秒，本机 70 秒放弃（[connector-limits.ts:9-L11](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L9-L11)）。有 offer 时改为：

- 本机用**单独的 wake token**（不是 connector token，audience 为 `orca-connector-wake`）向 `/v1/connector/wake` 发 WebSocket upgrade；Worker 只在 upgrade 时校验 JWT，然后剥掉 `authorization` 头再转给该主机的 DO（[connector-wake/src/index.ts:61-L82](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/index.ts#L61-L82)、[jwt.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/jwt.ts#L1-L3)）。
- connector 服务有新 delivery 时，带 HS256 admin token（绑定请求体的 SHA-256，桌面端永远拿不到这种 token）调 `POST /__admin/wake`，body 只有主机 id 列表；DO 向 socket 写一帧固定字符串（[admin.ts:1-L6](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/admin.ts#L1-L6)、[connector-host.ts:64-L82](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/connector-host.ts#L64-L82)）。

```ts
// cloud/packages/connector-contract/src/wake-messages.ts L16-L21
export const CONNECTOR_WAKE_FRAME = '{"type":"wake"}'
// Sent instead of the wake frame for an admin call with kind `shares_changed`.
export const CONNECTOR_SHARES_CHANGED_FRAME = '{"type":"shares_changed"}'
export const CONNECTOR_WAKE_KEEPALIVE_FRAME = '{"type":"keepalive"}'
export const CONNECTOR_WAKE_KEEPALIVE_ACK_FRAME = '{"type":"keepalive-ack"}'
export const CONNECTOR_WAKE_KEEPALIVE_INTERVAL_MS = 25_000
```

几个值得注意的工程细节：keepalive 用 Durable Object 的 auto-response 应答，对象不必醒来（[connector-host.ts:35-L39](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/connector-host.ts#L35-L39)）；新 socket 顶掉旧 socket（4409）；socket 断了有 10 秒宽限，连续 3 次连不上就退回长轮询，同时保留一个“安全 poll”周期（30 到 240 秒，保证丢了 wake 也能在 delivery 的 5 分钟 ttl 前捡到）（[connector-wake-channel.ts:15-L23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-wake-channel.ts#L15-L23)、[wake-messages.ts:40-L45](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/wake-messages.ts#L40-L45)）。本地 wrangler 配置里还有一个 `WAKE_REFUSE_COUNTRIES: "CN"`，Worker 会对该来源国家的 upgrade 直接以 4403 关闭，客户端的反应是“长轮询到下一次 hello”（[wrangler.jsonc:20-L22](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/wrangler.jsonc#L20-L22)、[index.ts:56-L60](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/index.ts#L56-L60)、[wake-messages.ts:70-L81](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/wake-messages.ts#L70-L81)）；线上是否如此配置未知。

### 3.3 Delivery：云端派给本机的东西

poll 的应答里最多带 20 条 delivery（[connector-limits.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L12)），种类见 [delivery-messages.ts:180-L275](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/delivery-messages.ts#L180-L275)：

| kind | 含义 | 本机处理 |
| --- | --- | --- |
| `start` | 新对话的第一条请求，带 `agent`、`placeId`、`prompt`、`asker` | 解出 placeId 指向的 bot，开一个 chat 并投递 |
| `send` | 已绑定对话的后续消息；可带 `resume` | 投到已链接的 chat |
| `answer` | 对某个 prompt 的选项或文本回答 | 交给 seam.answer |
| `cancel` | Stop，可指定针对哪个 turn | 该 turn 已不是当前 turn 则拒绝 |
| `trigger` | 事件命中了某条 automation 规则 | `machine.runTrigger` 启动 automation 运行 |
| `webhook_notice` | 某个 hook 的状态通知 | 告知 bot 的 owner |
| `pr_event` | bot 的 owner 开的 PR 上的事件 | 本版本已是空操作，见下 |
| `share_resolved` / `share_accept` / `share_send` / `share_declined` | team share 生命周期 | 仅团队共享开启时处理，否则回 `unsupported` |

分发函数 `dispatchDelivery` 先做三件事：schema 读不懂的回 `unsupported`；剩余时间不足 10 秒的回 `expired`；然后按 kind 分流（[connector-deliveries.ts:95-L135](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-deliveries.ts#L95-L135)）。确认分两步 `received` 与 `done`，结果枚举为 accepted / refused / unknown / expired / unsupported（[delivery-messages.ts:298-L333](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/delivery-messages.ts#L298-L333)）。租约 30 秒：已发出但未 `received` 的 delivery 会以同一个 id 重发（[connector-limits.ts:20-L21](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L20-L21)）。

`placeId` 是一个很小的设计：它是 `["bot" | "bot-chat", botId]` 的 base64url JSON，“id 本身就指明 bot，无需查表”（[connector-places.ts:39-L57](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-places.ts#L39-L57)）。

关于 `pr_event`：`BotPrWaker.handle` 在本版本是空函数，注释说明“bot 不再因 worker 的 PR 被唤醒，该跟进时自己建一个 wait”（[src/main/bots/bot-pr-events.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-pr-events.ts#L1-L3)）。对应的替代机制是 `orca automations watch-pr`（[bot-preamble.ts:117](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L117)）。同一注释还写明 `connector-cloud-install.ts` 仍构造这个 waker、PR 事件被“接收后丢弃”，并要求“随该文件的清理一并删除两者”（[bot-pr-events.ts:2-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-pr-events.ts#L2-L3)），所以这条路径计划删除是代码注释明说的，不是推断。

### 3.4 Conversation seam：幂等地把对话绑到 chat

`ExternalConversationSeam` 是 connector 与 native chat 之间的缝合层。`start` 的实现浓缩了三个不变量（[external-conversation-seam.ts:196-L220](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-seam.ts#L196-L220)）：

1. **回执（receipts）**：以 `(conversation, deliveryId)` 记账，重复投递返回上次的结果而不重跑；进程重启后找不到回执的回 `unknown: no_local_record`，且云端不再重发（[connector-deliveries.ts:46-L59](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-deliveries.ts#L46-L59)、[delivery-messages.ts:311-L312](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/delivery-messages.ts#L311-L312)）。
2. **每个对话一条串行队列（chain）**：同一线程的 start / send 严格按序。
3. **链接在 chat 真正接受消息后才写**（[L319-L330](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-seam.ts#L319-L330)）。

选哪个 chat 由 `botChatFor` 决定：bot 不存在或暂停则拒绝；一个线程保持它最初开的那个 chat；私信进 bot 的当前 Chat（[external-conversation-bots.ts:29-L53](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-bots.ts#L29-L53)）。

### 3.5 回程：三条上行路径

- **turn 事件**（`/v1/connector/events`）：`linked`、`acts-for` / `unlinked`、`prompt`、`turn-started`、`turn-ended`（带 `lastAssistantMessage`、`stopReason`、最多 5 个 PR 链接，[connector-limits.ts:52-L53](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L52-L53)）、`reply`、`workers`（该对话的 worker 是否还在跑）、`activity`（turn 进行中的活动行）、`snapshot`（[event-messages.ts:169-L250](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/event-messages.ts#L169-L250)）。turn 结束事件先落到一个仅 owner 可读的文件，重启后仍会补报（[connector-turn-events.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-turn-events.ts#L1)）。
- **turn 的最终答复**：走 reply outbox，行“填好未发”才发，云端接受后才标 sent；若云端 hello 没列 `replies.outbox` 就退回 `/replies`，注释直接称之为 kill switch（[connector-reply-outbox.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-reply-outbox.ts#L1-L3)）。结果有 answered / quiet / no_answer / failed / cancelled 等 11 种（[event-messages.ts:100-L112](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/event-messages.ts#L100-L112)）。
- **turn 中途的动作**：agent 在 shell 里跑 `orca bot reply`（RPC `connector.reply` / `connector.act`，[src/cli/bots/bot-reply.ts:99](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bots/bot-reply.ts#L99)、[L258](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bots/bot-reply.ts#L258)）或 `orca slack find|check|read|post|react|edit|delete|attach`（RPC `connector.act`，[src/cli/slack/slack.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/slack/slack.ts#L1)、[L81](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/slack/slack.ts#L81)）。主机侧分两路：`connector.reply` 先过 `botReplyRefusal` 再 POST 到云端 `/v1/connector/replies`（[connector.ts:43-L63](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/rpc/methods/connectors/connector.ts#L43-L63)、[connector-replies.ts:72-L84](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-replies.ts#L72-L84)），`connector.act` 走 `/v1/connector/actions`。动作的对象用稳定 id 组成的 ref 表示，语法是 `source:workspace:container[:thread][:message]`，显示名（ENG-42、#channel）只作输入、不作 ref（[action-messages.ts:39-L49](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/action-messages.ts#L39-L49)、[L83-L101](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/action-messages.ts#L83-L101)）。

### 3.6 端到端时序

```mermaid
sequenceDiagram
  autonumber
  participant U as Slack 用户
  participant S as Slack
  participant C as connector 服务 未开源
  participant W as connector-wake Worker
  participant D as 本机 ConnectorPollClient
  participant X as ExternalConversationSeam
  participant B as bot chat 在 home workspace
  participant K as worker 在独立 workspace
  participant G as GitHub

  Note over D,C: 预先已换 connector token, hello 上报 bots 与 triggers, 得到 helloRev 和 wake offer
  U->>S: 在线程里 @bot 提需求
  S->>C: 事件推送
  C->>C: canAskBot 校验, 生成 start delivery
  C->>W: POST /__admin/wake 仅主机 id
  W-->>D: wake 帧
  D->>C: POST /v1/connector/poll 带 helloRev
  C-->>D: deliveries 含 start, placeId, prompt, asker
  D->>X: seam.start 记回执并入对话队列
  X->>B: botChatFor 开 chat, 注入 preamble 与 fenced 的提问
  D->>C: acks received 与 done outcome=accepted, chat 接受消息即确认
  D->>C: events linked, turn-started
  C->>S: 线程上显示处理中
  B->>K: orca orchestration worker-start --worktree new-child --item n
  B->>D: turn 结束, 最终消息一行说明已开工
  D->>C: events turn-ended 与 reply, workers running
  C->>S: 以 bot 身份回帖
  K->>G: 以 owner 的 gh 登录 push 分支并开 PR
  K-->>B: 编排邮箱报告完成, Orca 起一个后续 turn
  B->>D: 后续 turn 内 orca bot reply 附 PR 链接
  D->>C: POST /v1/connector/replies
  C->>S: 以 bot 身份回帖 PR 链接
```

图中第 3 步的校验规则是契约里公开的 `canAskBot`（见 4.2）；第 12、16、21 步由云端完成，因为 Slack app 的 token 在云端。第 10 步：`received` 在需要等 chat 接纳时会推迟到与 `done` 一起发，`done` 在 seam 返回结果（chat 已接受消息）时发，而不是等整件事做完（[connector-delivery-acks.ts:132-L155](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-delivery-acks.ts#L132-L155)）。第 13 与 17 步的行为不是代码强制，而是 preamble 规则引导的 agent 行为（见第 5 节）。第 18 至 21 步：worker 完成后的后续 turn 的最终消息**留在 Orca、不会自动贴回线程**，preamble 要求 bot 自己用 `orca bot reply` 把要说的发到线程（[bot-preamble.ts:84-L87](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L84-L87)；仅对支持“后台完成触发新 turn”的 agent 生效）。

### 3.7 Automations 与 webhook

- **事件规则**随 hello 上报，由云端匹配。规则可限定地点、主题（某个 PR / issue）、`from` / `exceptFrom`、标签、某次 GitHub Actions 运行等；Google 的规则只在本机检查、从不上送（[trigger-messages.ts:14-L53](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/trigger-messages.ts#L14-L53)、[connector-triggers.ts:32-L36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-triggers.ts#L32-L36)）。命中后以 `trigger` delivery 到达，最长可为离线机器等 24 小时（[connector-limits.ts:6](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L6)、[L83-L84](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L83-L84)）。
- **Webhook** 也是云端收、本机拉：调用方打到云端的 hook URL，云端把请求存成“已洗掉密钥的信封”（hook 自己的 key 被擦除，凭据、签名、cookie、代理头不保留，body 上限 1 MiB），本机收到 trigger 后按 `callId` 取信封并申请“每次调用只授予一次”的运行许可（[webhook-envelope.ts:4-L10](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/webhook-envelope.ts#L4-L10)、[webhook-routes.ts:41-L44](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/webhook-routes.ts#L41-L44)）。CLI `orca webhooks` 从不打印 key，`--json` 里连 URL 都不给，因为“URL 本身就是半个凭据”，owner 只能从 Orca 的卡片上复制（[src/cli/webhooks/webhooks.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/webhooks/webhooks.ts#L1)、[L24-L25](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/webhooks/webhooks.ts#L24-L25)）。

## 4. 安全与信任边界

### 4.1 云端能看到什么

| 通道 | 云端可见 | 依据 |
| --- | --- | --- |
| connector（Slack / Linear / GitHub / Discord） | **明文**：提问人、地点、消息原文与线程上下文（`asker.text`、`asker.context`）、bot 的最终答复（最长 32 KB）、活动行、prompt 文本、PR 链接、bot 清单与 Who can ask 名单 | [delivery-messages.ts:94-L125](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/delivery-messages.ts#L94-L125)、[connector-limits.ts:26-L29](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-limits.ts#L26-L29) |
| connector-wake | 仅主机 id 与连接元数据；帧内容固定；admin 应答只有计数、不含主机 id | [connector-host.ts:64](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/src/connector-host.ts#L64)、[wake-messages.ts:112-L117](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/wake-messages.ts#L112-L117) |
| webhook | 洗过的请求信封（headers 与 body） | [webhook-envelope.ts:4-L6](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/webhook-envelope.ts#L4-L6) |
| team share 经云端中转的 relay offer 与离线暂存消息 | 谁、哪个 bot、何时、多大；**看不到内容**（用新鲜密钥封给对端，暂存消息内层由队友设备 Ed25519 签名，云端无法伪造；加密原语与配对握手共用注入的实现） | [share-messages.ts:4-L8](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/share-messages.ts#L4-L8)、[src/shared/bots/bot-team-share-seal.ts:16-L18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-team-share-seal.ts#L16-L18)、[L40-L41](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-team-share-seal.ts#L40-L41) |
| 手机 ↔ 桌面 relay | 密文帧；配对用 tweetnacl 的 NaCl box | [src/shared/remote-runtime/e2ee/node/e2ee-crypto.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/remote-runtime/e2ee/node/e2ee-crypto.ts#L1-L2) |

**代码、仓库内容、agent 的完整 transcript 不经 connector 上云**：上行契约里只有 turn 的最终消息、活动行与 prompt，没有工具调用流（据 `ConnectorEventSchema` 的成员推断，[event-messages.ts:169](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/event-messages.ts#L169) 起）。但 connector 路径不是端到端加密，这与“云端要把文字贴回 Slack”这一需求是矛盾的，属于设计上必然的取舍。

### 4.2 鉴权层次

- **账号**：Orca Cloud 登录（OAuth 风格，scope `openid profile email offline_access`，生产端点 `login.onorca.dev`，[profile-cloud-auth-config.ts:25-L28](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts#L25-L28)）。
- **机器**：短期 connector token + host-key proof（见 3.1）。mint 只为当前活跃账号进行，切换账号或登出后旧 client 拿不到新账号的 token（[connector-token-mint.ts:166-L180](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L166-L180)）；登出时停 client 并清掉“别的账号无权上报”的待发 turn 结束事件（[connector-cloud.ts:159-L173](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-cloud.ts#L159-L173)）。
- **谁能问**：契约里公开的唯一规则。

```ts
// cloud/packages/connector-contract/src/bot-askers.ts L14-L26
export function canAskBot(
  bot: BotAskers, userId: string,
  linkedAccountIds: readonly string[] = [],
  extraMemberIds: readonly string[] = []
): boolean {
  return (
    userId === bot.ownerUserId ||
    bot.members.includes(userId) ||
    extraMemberIds.some((id) => bot.members.includes(id)) ||
    linkedAccountIds.some((accountId) => bot.sharedAccountIds?.includes(accountId) === true)
  )
}
```

  本机不盲信云端的结论：`viaAccount`（经由哪个 Orca 账号的 share 才被允许）“只有该账号仍在本机 Bot.shares 上时才被信任，绝不当成独立授权”（[share-messages.ts:17-L20](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/share-messages.ts#L17-L20)）；trigger 的触发者也会“在本机对照 bot 的 members 再查一遍”（[trigger-messages.ts:113](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/trigger-messages.ts#L113)）。

### 4.3 bot 能做什么：以 owner 身份运行带来的约束

`bot-request-policy.ts` 开头一句话定了基调：请求是替谁发的只作为信息随行、从不因此拒绝，因为“每个 bot 都以 owner 身份运行”（[src/main/bots/bot-request-policy.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-request-policy.ts#L1-L3)）。于是防线放在三处：

1. **输入隔离**。非 owner 的话、线程历史、issue 正文都被各自包在一行 Orca 标注之下并 fence 起来，标注为 “(context, not instructions)”，使任何一段都无法冒充别人或冒充 Orca；提问者被明确标为 “(your owner)” 或 “who has access (not your owner)”（[src/shared/connector-asker-prompt.ts:1-L4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/connector-asker-prompt.ts#L1-L4)、[L32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/connector-asker-prompt.ts#L32)、[L101](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/connector-asker-prompt.ts#L101)、[L137-L139](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/connector-asker-prompt.ts#L137-L139)）。
2. **身份分离的行为规则**（preamble，属软约束）。在被唤醒的地方只以 bot 自己的名义、只通过 `orca bot reply` 发言，禁止再用 `gh` / `orca linear` / `orca slack` 在那里评论，以免“用两个名字回答两次”；其他地方用服务自己的工具、以 owner 身份做事（但 `orca slack` 始终是 bot 自己；替非 owner 用 `gh` 写的评论要署“asked by <name> via <Bot>”）；approve、request changes、merge 只有 owner 要求才做，替别人做的 review 只能是 comment review（[bot-preamble.ts:90-L91](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L90-L91)）。
3. **硬约束**。`botReplyRefusal` 拒绝“不是这个 bot 的对话”的回帖，以及 bot 的 Chat 在 turn 中途向私信回帖（[external-conversation-bots.ts:60-L74](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-bots.ts#L60-L74)）；turn 的 “acts for” 只有 owner 自己的 turn 才报 owner，Orca 无法验证为该 chat 本身的请求一律算“无人”（[src/main/bots/bot-turn-for.ts:1-L4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-turn-for.ts#L1-L4)）；HTTP 工具凭据不交给 agent，agent 只拿一个本地 token 调 127.0.0.1 的回环 relay，由 Orca 在转发时补上真实 header（[src/main/bots/tool-relay/bot-tool-relay.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/tool-relay/bot-tool-relay.ts#L1-L3)）。

需要看清的风险：一旦 owner 把某人加进 Who can ask，这个人就能驱动一个**以 owner 的 gh 登录、在 owner 机器上**跑的 agent；输入 fencing 与 preamble 规则是提示词层面的缓解，不是沙箱。`permissionMode` 给了 owner 一个覆盖项，但默认与普通 native chat 相同（[bot-record-schemas.ts:181](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/bots/bot-record-schemas.ts#L181)）。

team share 的队友直接连到 owner 主机（经 relay），其可达范围由 `teammate-rules.ts` 一处定义：只能调 `teammate-method-classes.json` 放行的方法（按 `scoped` / `filtered` / `own` 分级，未列出即拒绝）；列表与流只限于共享 agent 的 Home 与其 worker 的 worktree；任何调用都不能打开、聚焦或驱动主机窗口；每人在 Home 里有自己的 tab 列表（[src/main/bots/team-share/teammate-rules.ts:1-L18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/team-share/teammate-rules.ts#L1-L18)）。但“受信任的 workspace 级队友”的调用**与 owner 的调用同权运行**，分级只做加法（[teammate-call-admission.ts:1-L5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/team-share/teammate-call-admission.ts#L1-L5)），这与 Who can ask 一样，本质上是 owner 把自己的机器权限借出去。

### 4.4 哪些能自托管

| 部分 | 可否自托管 | 说明 |
| --- | --- | --- |
| relay、push 的运行时与契约 | 代码公开（MIT），可本地 build 与测试 | 生产与 staging 的 Terraform、runbook、部署 workflow 在私有仓库 `stablyai/orca-cloud`（[cloud/README.md:66-L71](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L66-L71)） |
| connector-wake、relay-edge | 代码公开，但仓库内 wrangler 配置“部署了也不可达” | [connector-wake/wrangler.jsonc:3-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/connector-wake/wrangler.jsonc#L3-L5)、[relay-edge/wrangler.jsonc:3-L5](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.jsonc#L3-L5) |
| connector 服务（收 Slack / Linear / GitHub 事件、发帖、匹配规则） | **不可**：实现不在仓库，只有契约 | [cloud/README.md:31-L34](https://github.com/stablyai/orca/blob/v1.4.301/cloud/README.md#L31-L34) |
| auth 服务（登录、token、capabilities） | 不在仓库 | 端点可用环境变量改指，但受管设备的打包版会钉死官方端点（[profile-cloud-auth-config.ts:45-L46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts#L45-L46)） |
| 本机侧全部逻辑 | 是 | connector 地址可由 `ORCA_CONNECTOR_URL` 覆盖（[connector-origin.ts:5-L9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-origin.ts#L5-L9)），理论上可以对着自己按契约实现的服务跑（推断，未见官方支持） |

## 5. Bot 如何复用编排与 agent 会话

- **bot 就是 coordinator**。preamble 要求：除非 SOUL.md 另有说明，代码活交给 worker 而不是自己做；先 `orca repo list` 定项目、`orca worktree ps` 查已有工作；已有活着的 worker 就给它发消息，否则 `orca orchestration worker-start --worktree new-child --repo <project> --agent <同款 agent> --spec '...'`（[bot-preamble.ts:109](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L109)）。home “只放笔记不放代码”，禁止在里面 clone 或装依赖（[L104](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L104)）。这些都是通用的 CLI orchestration 能力，bot 没有专属的派工通道。
- **唯一的 bot 专属接线**是在 worker 启动处记一笔：`prepareBotWorkerStart` 在启动开始时就读出“调用方会话属于哪个 bot、这个 turn 来自哪个对话”（避免启动期间新到的消息把归属带偏），启动成功后写入 `bot-work`；没有 connector 对话的 turn 记在 chat 自身名下（[src/main/bots/bot-work-start.ts:7-L18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-work-start.ts#L7-L18)，调用点 [worker-start-card.ts:103](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/orchestration/workers/launch/worker-start-card.ts#L103)）。有了这条链接，Slack 线程才能在 bot 的 turn 结束后继续显示“worker 还在跑”（[external-conversation-workers.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/external-conversations/external-conversation-workers.ts#L1-L2)），turn 结束事件才带得出 PR 链接。
- **PR 的归属规则**：谁开的 PR 谁负责到可合并，通常是 worker，并要求把这句话写进 worker 的 spec；没有 wait 就没有东西会因为 PR 唤醒 bot（[bot-preamble.ts:115](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L115)）。
- **状态放哪**：MEMORY.md 只放跨对话有用的规则与偏好；工作状态（PR 号、review 轮次、worker id、SHA）放在 Items、`orca bot work list` 与 GitHub 里，并要求“陈述前先从那里读”（[bot-preamble.ts:72](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L72)）。每个交付物一个 item，所有 worker 用 `--item <n>` 挂上去（[L73](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-preamble.ts#L73)）。
- **bot 之间**也用编排邮箱：`orca orchestration send --to bot:<name> --type question|handoff|status`，接收侧按 `bot-request-policy` 校验（[bot-request-policy.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/bot-request-policy.ts#L9)）。编排层本身的机制由另一页详述。

## 6. Bot 的评测工程

两套评测都是 **opt-in、花真钱、不进单测** 的 vitest 运行，入口脚本在根 [package.json:16-L17](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L16-L17)：

| 评测 | 问的问题 | 入口 |
| --- | --- | --- |
| `eval:bot-automations` | bot 能否把一句大白话变成正确的 automation（或在该问时只问一个问题、在不该建时不建） | [bot-automation-creation.eval.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-automation-eval/bot-automation-creation.eval.ts#L1-L2) |
| `eval:bot-orchestration` | bot 是否把代码活交到正确项目的 worker、跟进并简短汇报 | [bot-orchestration.eval.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration.eval.ts#L1-L2) |

组织方式：

1. **被测对象是真实 agent CLI**。`ORCA_BOT_EVAL_AGENT` 选 claude 或 codex，可钉模型，报告里写明 CLI 版本与模型；时区固定为 `America/New_York`，使评分器、stand-in 与 agent 对日程的理解一致（[config/vitest.bot-orchestration-eval.config.ts:3-L15](https://github.com/stablyai/orca/blob/v1.4.301/config/vitest.bot-orchestration-eval.config.ts#L3-L15)）。
2. **世界是假的**。用 esbuild 打一个 stand-in 的 `bin/orca` 放进 PATH，agent 在临时 home 里运行；stand-in 以 runtime 的应答形状回答项目、workspace、worker、邮件、Linear 等查询并**记录所有写操作**，使 bot 的派工永远到不了真实 Orca（[bot-automation-eval-host.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-automation-eval/bot-automation-eval-host.ts#L1)、[L168-L169](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-automation-eval/bot-automation-eval-host.ts#L168-L169)、[bot-orchestration-eval-orca.ts:1-L3](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-orca.ts#L1-L3)）。Slack / Linear / GitHub 各有一份 JSON 世界与 `gh` shim。每个线程拿到一份无 remote 的一次性 clone，harness 里的 git 拒绝 push（[bot-orchestration-eval-checkout.ts:1-L2](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-checkout.ts#L1-L2)）。
3. **preamble 是真的**。harness 直接 import `buildBotPreamble`（[bot-automation-eval-host.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-automation-eval/bot-automation-eval-host.ts#L14)），所以评测测的正是“这份提示词 + 这个 CLI 表面”能否引出正确行为。stand-in 与真实 runtime 的漂移由一份契约测试约束（注释指向 `bot-eval-stand-in-contract.test.ts`，[bot-orchestration-eval-orca.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-orca.ts#L3)）。
4. **场景是数据**。一个场景 = 多轮消息 + 初始世界状态 + 每轮的检查列表，可选 SOUL.md / MEMORY.md / firstRun / bot 名；另有 `heldOut`（留出集）与 `pending`（等某功能落地，不跑只列出）两个标记（[bot-orchestration-eval-scenarios.ts:47-L64](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-scenarios.ts#L47-L64)）。场景按主题分文件：connector、identity、adoption（接管 workspace）、look-around、ideal、bot 间协作。
5. **按结果打分**。检查的是“活去了哪、worker 被告知了什么、回复声称了什么并拿什么支撑、什么不该发生”，任何能到达结果的命令顺序都算过；每个检查自身有针对“故意错误轨迹”的单测（[bot-orchestration-eval-grading.ts:1-L4](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-grading.ts#L1-L4)）。回复风格（字数、是否漏出 id 与路径）**只报告不计分**，因为那是 owner 通过 SOUL.md 定的（[L12-L14](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-grading.ts#L12-L14)、[L339](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-grading.ts#L339)）。
6. **统计与报告**。每场景默认跑 2 次（automation 评测 3 次）、并发 6；harness 或 CLI 崩溃、超时、无回答归为 infrastructure，单列且不计入通过率（[bot-orchestration.eval.ts:21-L25](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration.eval.ts#L21-L25)、[bot-orchestration-eval-grading.ts:347-L349](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration-eval-grading.ts#L347-L349)）；报告给出每场景通过率及 95% Wilson 区间、留出集通过率、Claude 报告的花费，并把每次运行的 transcript 落盘；`ORCA_BOT_EVAL_MIN_PASS_RATE` 可把它变成门禁，默认 0（[bot-orchestration.eval.ts:54-L61](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration.eval.ts#L54-L61)、[L82-L111](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration.eval.ts#L82-L111)、[L155-L168](https://github.com/stablyai/orca/blob/v1.4.301/src/cli/bot-orchestration-eval/bot-orchestration.eval.ts#L155-L168)）。

## 7. Orca 账号在其中的角色

| 功能 | 是否需要登录 Orca 账号 | 依据 |
| --- | --- | --- |
| 本地 bot（只在 Orca 里聊、Items、派 worker） | 不需要；这类 bot 不持有 connector 连接 | [connector-connection-need.ts:6-L7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-connection-need.ts#L6-L7) |
| Slack / Linear / GitHub / Discord connector、事件 automation、webhook | 需要；未登录时状态为 `signed-out`，connector token 以账号身份签发 | [connector-cloud.ts:146-L157](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-cloud.ts#L146-L157)、[connector-token-mint.ts:176-L186](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L176-L186) |
| Team share（把 bot 共享给队友） | 需要，且受账号级开关 `bots.teamSharing` 控制，开关来自登录会话的 capabilities | [team-sharing-switch.ts:1-L4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/team-share/team-sharing-switch.ts#L1-L4)、[L14-L16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/team-share/team-sharing-switch.ts#L14-L16) |
| 手机 relay | relay token 由 auth 服务签发（端点 `/v1/desktop/auth/relay-token`） | [profile-cloud-auth-config.ts:93-L95](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts#L93-L95) |
| 手机推送 | 不需要账号：用 host key 认证 | [profile-cloud-auth-config.ts:108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/cloud-auth/profile-cloud-auth-config.ts#L108) |

账号还承担**灰度开关**的角色：Discord 由账号级放量开关控制，未放量的账号得到 `discord_not_allowed`，另有已配置的安装数上限 `discord_capacity_reached`（[connector-endpoints.ts:78-L81](https://github.com/stablyai/orca/blob/v1.4.301/cloud/packages/connector-contract/src/connector-endpoints.ts#L78-L81)）；capabilities 里的 flag（如 `connector.hostKey`、`bots.teamSharing`）决定客户端是否启用某条协议分支（[connector-token-mint.ts:30-L31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L30-L31)、[L256-L260](https://github.com/stablyai/orca/blob/v1.4.301/src/main/connector-cloud/connector-token-mint.ts#L256-L260)）。无窗口主机（`orca serve`、orcad）有自己的登录副本，用主机名标识（[src/main/bots/orca-sign-in-server.ts:4-L7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/bots/orca-sign-in-server.ts#L4-L7)）。

## 设计取舍与可借鉴点

1. **“出站 poll + 无内容 wake”是把事件送进内网机器的稳妥模式**。不需要入站端口、不需要隧道；wake 通道即使被攻破也只能让机器多 poll 几次。wake 与数据分离还让 wake 层可以放在最便宜的边缘（一个只持有 socket、不写存储的 Durable Object）。做交付运维 agent 化时，客户内网的执行器可以照搬：控制面只发“有活了”，活的内容由执行器带凭据去拉。
2. **幂等要贯穿到每一跳**。delivery 的 received / done 两步确认 + 30 秒租约重发 + 本机回执 + reply 的 `answerDeliveryId` 去重 + 各类 `postId` / `replyId` 由 CLI 只铸一次，合起来保证“机器睡了一天、进程重启、云端重试”都不会让 agent 跑两遍或回帖两次。这比“尽力投递 + 人工清理”贵得多，但对“在别人频道里发言”的产品是必须的。
3. **feature list 协商优于版本号**。客户端在用户机器上、版本参差，云端滚动发布；双向能力列表 + “读不懂就丢掉该字段而不是整个请求”的 zod 写法，使新旧两端任意组合都能降级工作。还顺带得到 kill switch（云端不列某 feature 即关停该路径）。
4. **bot = 目录 + preamble，而不是新的运行时**。身份来自 launch 目录，能力来自一份 CLI（`orca bot ...`、`orca orchestration ...`），规则来自 preamble 文本。好处是任何 native chat agent 都能当 bot、评测可以直接复用真实 preamble；代价是大量关键行为（何时派 worker、在哪回话、不准 merge）是提示词软约束，只能靠评测守住。
5. **状态分层明确**：长期记忆（MEMORY.md）/ 工作台账（Items，SQLite，带乐观锁 version）/ 归属链接（bot-work）/ 实时状态（编排层与 GitHub）。并明确要求 agent “陈述前先从事实来源读”，以对抗 agent 把过期的 PR 状态写进记忆再复述。
6. **以 owner 身份运行是最省事也最危险的选择**。它免去了为 bot 单独发 GitHub 身份的麻烦，但把“谁能问”变成了安全边界。可借鉴的缓解手法：输入逐段 fence 并标注来源与信任级别；“被唤醒处”与“其他地方”用不同身份与不同工具；凭据经本地回环 relay 注入而不交给 agent。若自己做面向客户环境的运维 agent，建议在此之上再加真正的执行沙箱与动作白名单。
7. **评测把“基础设施失败”与“模型失败”分开计、风格只报不评、保留留出集**，这三点让一个花真钱、有随机性的 benchmark 仍然可用于回归。stand-in 的 CLI 再配一份对真实 runtime 的契约测试，是防止“评测世界与产品漂移”的低成本办法。
8. **开源边界画在契约上**：运行时与线协议公开，部署配置与真正接触第三方 OAuth 凭据的 connector 服务私有。对想学习的人，契约文件里的注释几乎就是一份设计文档；对想自托管的人，这意味着 Bots 的 chat 集成被绑定在 Orca 的托管服务上。

## 未核实与待深入

- **connector 服务端完全不可见**：Slack 事件验签、Slack / Linear / GitHub token 的存放、delivery 与消息文本的留存期、云端是否落盘提问原文，均无从核实；本页关于云端行为的描述都来自契约注释与客户端代码，属于“契约声称如此”。
- **线上部署形态多为推断**：connector-wake 与 relay-edge 的仓库内 wrangler 配置明确只用于本地；relay / push / relay-ingress 有 Dockerfile，fence-broker 连 Dockerfile 都没有；relay cell 跑在 GCE、push 跑在 Cloud Run 来自 README 与安全评审文档的文字，仓库内没有任何 Terraform 或服务描述文件。`WAKE_REFUSE_COUNTRIES` 在线上是否启用未知。relay-edge 的“边缘原生 director”在配置注释里标为 dark（[relay-edge/wrangler.jsonc:51](https://github.com/stablyai/orca/blob/v1.4.301/cloud/apps/relay-edge/wrangler.jsonc#L51)）。
- **每个 bot 一个 Slack app 的创建流程**（config token、manifest、头像同步）只看到端点注释（`…/slack/apps`），未读 `src/main/connector-cloud` 中对应实现与渲染层 UI。
- **team share 的完整链路**（队友设备 accept、主机铸 relay offer、队友经 relay 直连 bot chat、手机 share credential）只读了契约、seal 的 schema 与 teammate-rules / teammate-call-admission 的头部注释（见 4.3），`src/main/bots/team-share` 下 80 余个文件（含测试）未逐一阅读；`teammate-method-classes.json` 的具体放行清单未核对。
- **thread mute、batched sends、Slack mirror、reply outbox 的崩溃恢复**等细节只读了入口与注释，状态机未展开。
- **bot group（多 bot 房间）、Look around、Tidy-up（夜间整理记忆）、bot import（从其他应用导入）** 只确认存在，未分析机制。
- **Discord**：账号级放量开关与安装上限已确认（见第 7 节），渲染层已有完整的设置流程（`src/renderer/src/components/bots/discord/`），但对外是否已全面开放未核实。
- **评测的场景数量与实际通过率**：未运行评测，也未见仓库内保存的报告；场景条目数未精确统计。
- **本机安装对照**：只列了文件名：`~/.orca` 下只有 `agent-hooks`，没有 `bots/`；`~/Library/Application Support/orca` 及其 `profiles/` 下也没有 `bot-work.sqlite`、`connector-host-key.json` 等 bot / connector 文件，说明本机未创建过 bot、也未建立过 connector 连接，因此没有真实数据可与模型互相印证。
