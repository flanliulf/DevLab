# 04 工作区、Worktree 与 Git 集成（Workspace, Worktree and Git Integration）

基于 stablyai/orca v1.4.301（0d58262），调研日期 2026-12-10。

结论先行：

- **“workspace”在代码里的主体就是 `Worktree` 记录**：`id = repoId::path`，由 Git 侧事实（`GitWorktreeInfo`）与 Orca 侧元数据（`WorktreeMeta`）合并而成。非 Git 工作区有两种形态：`kind: folder` 的 Repo 下的实例（id 为 `repoId::path::workspace:<uuid>`，直接写 `WorktreeMeta`），以及挂在 ProjectGroup 下的独立 `FolderWorkspace` 记录（投影成 id 为 `folder:<uuid>` 的“合成 Worktree”），两者都复用同一套侧边栏、tab、终端逻辑。
- **模型正处于 Repo 向 Project 的迁移中**：`Project` 持有 0..N 个 `ProjectMember`，每台执行主机上（多成员项目按成员）各有一条 `ProjectHostSetup`；`Repo` 仍是兼容存储，多仓项目通过 TaskFolder 在一个根目录下并排物化多个成员 checkout。
- **新建 workspace 是一条被精细调度的 `git worktree add` 流水线**：默认落在 `~/orca/workspaces/<repo>/<name>`，分支名默认带 git 用户名前缀，未指定 base 时默认探测优先取 `origin/HEAD` 指向的分支；还有一个“预制 checkout 池”（隐藏目录 `.orca-preparing`）把检出成本提前摊掉。
- **Git 层不用任何 Git 库，全部是对用户 Git 二进制的子进程封装**，核心是一个三类预算（general / network / checkout）加三级优先级（interactive / status / background）的准入调度器，单运行时最多 13 个 Git 根进程（general 4+2、network 3+1、checkout 2+1；general 基础名额随 CPU 核数在 2 到 4 之间取值，worktree 删除不计入）。
- **评审闭环靠“把结构化文本交给 agent”完成**：行级批注存进 `WorktreeMeta.diffComments`，按固定文本契约发给已有或新建的 agent；PR 评论与失败 checks 也被序列化成带“不可信数据”声明的 prompt；commit message 与 PR 描述是调用用户本机的 agent CLI 一次性生成的。
- **端口是“事后归因”而不是“事前分配”**：未发现按 workspace 分配端口的环境变量，Orca 扫描本机监听端口并按 cwd 归属到 workspace，再用 `*.orca.localhost` 反向代理给出可读地址。

## 相关源码（Relevant Source Files）

| 路径 | 职责 |
| --- | --- |
| `src/shared/repository/repo-types.ts` | `Repo` 记录：路径、kind、worktree 根覆盖、hook 设置、执行主机 |
| `src/shared/project/project-types.ts` | `Project`、`ProjectHostSetup` 及其增删改参数 |
| `src/shared/worktree/types.ts`、`meta-types.ts`、`id.ts` | `Worktree`、`WorktreeMeta`、`repoId::path` 身份规则 |
| `src/shared/folder-workspaces/` | `FolderWorkspace` 记录与向合成 Worktree 的投影 |
| `src/shared/workspace-layout/` | 每个 workspace 的 tab、tab group、终端 pane 树布局模型 |
| `src/main/runtime/workspaces/creation/` | 运行时侧 worktree 创建编排（base、命名、git add、物化、setup） |
| `src/main/ipc/worktrees/` | 桌面 IPC 入口、路径与分支命名、删除、目录监听 |
| `src/main/git/command-runner/` | Git 子进程封装、准入、主机路由（native / WSL） |
| `src/shared/git/admission/` | Git 准入调度器（预算、优先级、老化） |
| `src/main/git/worktrees/creation/` | `git worktree add`、预制 checkout 的准备与收尾 |
| `src/main/git/source-control/` | status 流式读取、diff、cat-file 批处理池、缓存 |
| `src/main/workspace-hooks/` | `orca.yaml` 加载、setup / archive hook 执行、信任校验 |
| `src/shared/workspace-cleanup/` | 自动清理规则、候选与阻断原因 |
| `src/shared/file-review/` | 行级批注类型与发给 agent 的文本契约 |
| `src/main/text-generation/` | 用 agent CLI 生成 commit message / PR 字段 / 分支名 |
| `src/main/source-control/forge-provider.ts` | GitHub / GitLab 等代码托管的统一 provider 接口 |
| `src/main/github/pr-watch/` | 把 PR 与 checks 变化写回对应 chat 的 journal |
| `src/shared/work-items/`、`src/shared/new-workspace/` | 任务来源上下文、work item 到 workspace 名称的映射 |
| `src/main/ports/` | 监听端口扫描、归属与 localhost 标签代理 |

## 1. 领域模型（Domain Model）

### 1.1 对象与关系

```mermaid
erDiagram
    PROJECT_GROUP ||--o{ REPO : "sidebar grouping"
    PROJECT_GROUP ||--o{ FOLDER_WORKSPACE : "owns"
    PROJECT ||--o{ PROJECT_MEMBER : "members"
    PROJECT ||--o{ PROJECT_HOST_SETUP : "per host and member"
    PROJECT_HOST_SETUP }o--|| REPO : "repoId"
    PROJECT_MEMBER }o--o| REPO : "optional repoId"
    REPO ||--o{ WORKTREE : "repoId"
    WORKTREE ||--|| WORKTREE_META : "merged with"
    WORKTREE ||--o{ TASK_FOLDER_MEMBER : "multi repo checkout"
    WORKTREE ||--o{ DIFF_COMMENT : "review notes"
    WORKTREE ||--o{ WORKSPACE_ATTACHMENT : "linked issue or PR"
    FOLDER_WORKSPACE ||--o{ WORKSPACE_ATTACHMENT : "linked task"
    WORKTREE ||--|| WORKSPACE_LAYOUT : "keyed by id"
    FOLDER_WORKSPACE ||--|| WORKSPACE_LAYOUT : "keyed by folder key"
    WORKSPACE_LAYOUT ||--o{ TAB_GROUP : "groups"
    TAB_GROUP ||--o{ TAB : "tabOrder"
    TAB ||--o| PANE_TREE : "terminal tabs only"
    PANE_TREE ||--o{ LEAF : "leafId"
    LEAF ||--o| PTY : "ptyId"
```

- **Repo**：一条已注册的本地或远程目录。`kind` 只有 `git` 与 `folder` 两种（[src/shared/repository/repo-types.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L16)），缺省视为 git（[src/shared/repository/repo-kind.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-kind.ts#L3)）。它同时承担了大量“按仓库配置”的职责：worktree 根覆盖、hook 设置、SSH 连接、执行主机、需要链接进新 worktree 的路径、清理策略（[src/shared/repository/repo-types.ts:44](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L44)）。
- **Project**：更高一层的可移植身份，持有 `members`（0..N 个 git 仓库或非 git 目录）和 `sourceRepoIds`（[src/shared/project/project-types.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/project/project-types.ts#L41)）。每台执行主机上的落地由 `ProjectHostSetup` 描述，里面带 `hostId`、`repoId`、`path`、`setupState`、`setupMethod`，多成员项目在同一主机上可有多条，用可选的 `memberId` 区分（[src/shared/project/project-types.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/project/project-types.ts#L105)）。源码注释直说 `Repo` 目前是“compatibility storage”（[src/shared/repository/repo-types.ts:110](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L110)），`Worktree.projectId` 也标注为“legacy repo-only workspaces migrate”期间可选（[src/shared/worktree/types.ts:101](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L101)），说明 Project 优先的模型还没完全取代 Repo。
- **ProjectGroup**：纯侧边栏组织结构，有父子层级、折叠状态、自己的 hook 设置（[src/shared/project/groups/project-group-types.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/project/groups/project-group-types.ts#L4)）；`Repo.projectGroupId` 的注释明确“执行仍以 repo 为范围”（[src/shared/repository/repo-types.ts:102](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L102)）。
- **Worktree（即 workspace）**：类型定义是“Orca 字段与 `GitWorktreeInfo` 的交叉类型”（[src/shared/worktree/types.ts:95](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L95)、[src/shared/worktree/types.ts:177](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L177)）。Git 侧给出 `path / head / branch / isMainWorktree / prunable`（[src/shared/worktree/types.ts:51](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L51)），Orca 侧的持久部分是 `WorktreeMeta`（[src/shared/worktree/meta-types.ts:28](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L28)），注释提到持久化目标是 `orca-data.json`（[src/shared/worktree/meta-types.ts:88](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L88)），但在 v1.4.301 里它已是遗留文件名（[src/main/orca-profiles/profile-storage-paths.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/orca-profiles/profile-storage-paths.ts#L9)）：当前状态存在每个 profile 目录下的 SQLite `profiles/<profileId>/profile-state.db`，`worktreeMeta` 作为“按条目拆行”的域，一个 worktree 一行，读取时再拼回原 JSON（[src/shared/orca-profiles/profile-state-storage-paths.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orca-profiles/profile-state-storage-paths.ts#L3)、[src/main/persistence/profile-state/document-parts/profile-state-document-parts.ts:32](https://github.com/stablyai/orca/blob/v1.4.301/src/main/persistence/profile-state/document-parts/profile-state-document-parts.ts#L32)）。本机数据目录的文件名与此一致：`profiles/local-default/` 下有 `profile-state.db`，没有 `orca-data.json`。
- **FolderWorkspace**：不是 git worktree 的工作区，记录里是 `projectGroupId + folderPath + name`，外加与 Worktree 同构的任务链接、归档、置顶、批注字段（[src/shared/folder-workspaces/folder-workspace-types.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/folder-workspaces/folder-workspace-types.ts#L17)）。创建时 `folderPath` 为空就取 ProjectGroup 的 `parentPath`，名称缺省为 `<组名> workspace`，id 是新生成的 UUID；同一目录可以挂多个 FolderWorkspace，彼此只靠 id 区分，没有目录级隔离（[src/main/persistence/restoring-sessions/folder-workspace-operations.ts:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/persistence/restoring-sessions/folder-workspace-operations.ts#L67)）。另一种非 Git 工作区是 `kind: folder` 的 Repo 走桌面创建入口生成的实例，它不产生 `FolderWorkspace` 记录，而是直接写一条 `WorktreeMeta`（[src/main/ipc/worktrees/create/folder-workspace-creation.ts:19](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/create/folder-workspace-creation.ts#L19)）。

### 1.2 身份规则

Worktree 的 id 就是 `repoId` 与路径用 `::` 拼接（[src/shared/worktree/id.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/id.ts#L35)、[src/shared/terminal/pty/lifecycle/pty-session-id-format.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/terminal/pty/lifecycle/pty-session-id-format.ts#L8)）。这个选择带来三个后果，代码里都有对应补丁：

1. **路径改名会换 id**，所以 meta 里保留 `priorWorktreeIds` 让会话恢复能跨目录改名（[src/shared/worktree/meta-types.ts:115](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L115)）。
2. **路径复用会撞 id**，所以另有不可变的 `instanceId` 用来拒绝陈旧的 lineage（[src/shared/worktree/meta-types.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L29)）。
3. **路径拼写不唯一**（大小写、Unicode、Windows 盘符），所以比较必须走 `worktreeIdentityKey`，且这个 key 明确禁止持久化（[src/shared/worktree/id.ts:53](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/id.ts#L53)）。

两种非 Git 工作区的身份规则不同：

- **folder 类 Repo 的实例**：多个会话共享同一个目录，路径无法区分实例，于是在主 worktree id（`repoId::path`）后追加 `::workspace:<uuid>` 后缀（[src/main/ipc/worktrees/folder-workspace-model.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/folder-workspace-model.ts#L16)、[src/shared/worktree/id.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/id.ts#L17)）；比较时也必须保留这个后缀，避免抢走兄弟实例的 PTY（[src/shared/worktree/id.ts:63](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/id.ts#L63)）。
- **ProjectGroup 下的 `FolderWorkspace`**：投影出的合成 Worktree 用 `folder:<uuid>` 作 id，并借用 `repoId` 字段存放 `folder-workspace:<projectGroupId>`（[src/shared/folder-workspaces/folder-workspace-worktree.ts:94](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/folder-workspaces/folder-workspace-worktree.ts#L94)）。注释解释了借用的原因：`repoId` 永不为空，所以不能用“缺失”来判断是否为非 Git 工作区（[src/shared/folder-workspaces/folder-workspace-worktree.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/folder-workspaces/folder-workspace-worktree.ts#L14)）。

跨两类工作区的统一引用是 `WorkspaceKey`：

```ts
// src/shared/workspace/identity/workspace-scope.ts
export type WorkspaceScope =
  | { type: 'worktree'; worktreeId: string }
  | { type: 'folder'; folderWorkspaceId: string }

export type WorkspaceKey = `worktree:${string}` | `folder:${string}`
```

（[src/shared/workspace/identity/workspace-scope.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/identity/workspace-scope.ts#L7)）

### 1.3 多仓工作区（TaskFolder）

当 Project 有多个成员时，一个 workspace 对应一个“任务根目录”，各成员仓库在其下并排 checkout。创建时把候选路径当作根目录，锚点成员的 worktree 落在 `<root>/<anchor segment>`（[src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts:200](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts#L200)）；meta 里记录 `taskFolderRoot`（终端与 agent 的 cwd）和 `taskFolderMembers`（[src/shared/worktree/meta-types.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L41)、[src/shared/project/task-folder/task-folder-types.ts:35](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/project/task-folder/task-folder-types.ts#L35)）。每个成员可以有自己的默认 remote 与 base 分支（[src/shared/project/project-config-types.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/project/project-config-types.ts#L7)）。

### 1.4 Tab 与 Pane 布局

布局按执行主机分片，每个 workspace 一份 `WorkspaceLayout`（[src/shared/workspace-layout/workspace-layout-model.ts:102](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/workspace-layout-model.ts#L102)、[src/shared/workspace-layout/workspace-layout-model.ts:135](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/workspace-layout-model.ts#L135)）。结构是两层二叉分割树：

| 层 | 类型 | 叶子 | 说明 |
| --- | --- | --- | --- |
| Tab group 分割 | `TabGroupLayoutNode` | `groupId` | 编辑区被切成多个 tab 组，每组有自己的 `tabOrder` 和 MRU（[src/shared/workspace-layout/tab-groups/tab-types.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/tab-groups/tab-types.ts#L7)、[src/shared/workspace-layout/tab-groups/tab-types.ts:93](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/tab-groups/tab-types.ts#L93)） |
| 终端 pane 分割 | `TerminalPaneLayoutNode` | `leafId` | 只有 terminal 类型的 tab 内部还能再分屏（[src/shared/workspace-layout/terminal-tab-types.ts:90](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/terminal-tab-types.ts#L90)） |

Tab 的内容类型有十种：`terminal / editor / diff / conflict-review / check-details / git-graph / agent-session / browser / simulator / room`（[src/shared/workspace-layout/tab-groups/tab-types.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/tab-groups/tab-types.ts#L18)）。可见 diff、冲突评审、check 详情都是一等 tab，而不是弹窗。

Pane 数据按“分片内唯一的 leaf id”存放，注释给出的理由是移动 pane 时不必搬动它的记录（[src/shared/workspace-layout/workspace-layout-model.ts:86](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/workspace-layout-model.ts#L86)）。leaf 上挂 `ptyId`，以及互斥的 `sleeping` 与 `resume` 两种 agent 会话恢复记录（[src/shared/workspace-layout/workspace-layout-model.ts:96](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/workspace-layout-model.ts#L96)）。磁盘与线上的 pane key 是 `tabId:leafId`（[src/shared/workspace-layout/workspace-layout-model.ts:144](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-layout/workspace-layout-model.ts#L144)）。

## 2. 新建 workspace 的完整流程

### 2.1 入口

桌面端走 IPC `worktrees:create`（[src/main/ipc/worktrees/create/register-worktree-create-handlers.ts:46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/create/register-worktree-create-handlers.ts#L46)），在同一个 handler 里按 repo 种类分流：folder 仓库走 `createFolderWorkspace`，SSH 归属的仓库直接抛 `SshHostNotServedError`，其余走 `createLocalWorktree`（[src/main/ipc/worktrees/create/register-worktree-create-handlers.ts:75](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/create/register-worktree-create-handlers.ts#L75)）。运行时（CLI、配对设备、自动化）走另一条独立实现 `createRuntimeLocalManagedWorktree`（[src/main/runtime/workspaces/creation/workspace-creation.ts:184](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/workspace-creation.ts#L184)）。两条路径都把整个创建包在同一个 `interactive` 优先级的 Git 执行器里（[src/main/ipc/worktrees/worktree-remote.ts:1031](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/worktree-remote.ts#L1031)、[src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts:82](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts#L82)）。下文以我完整读过的运行时路径为准；桌面侧的 `performLocalWorktreeCreate` 是一个约 1050 行的单独函数，除 `canCheckoutExistingLocalBranch` 外没有复用 `runtime/workspaces/creation` 下的模块（[src/main/ipc/worktrees/worktree-remote.ts:1053](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/worktree-remote.ts#L1053)），运行时代码的注释也只说它在 fetch 时机上与桌面一致（[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L40)）。

```mermaid
sequenceDiagram
    participant UI as Composer
    participant IPC as Create handler
    participant RT as Local create
    participant ADM as Git admission
    participant GIT as git binary
    participant HK as Hooks
    participant PTY as Terminal

    UI->>IPC: worktrees create with name base links
    IPC->>RT: run inside interactive executor
    RT->>HK: resolve setup decision before any git work
    par overlap reads
        RT->>GIT: read git username
    and
        RT->>GIT: resolve default base ref
    end
    RT->>GIT: probe remote tracking ref then start deferred fetch
    RT->>RT: pick name path branch and claim path
    RT->>GIT: await deferred fetch, failure only adds stale base warning
    RT->>ADM: checkout heavy git commands use checkout budget
    alt prepared checkout available
        RT->>GIT: worktree move then checkout new branch
    else no prepared checkout
        RT->>GIT: worktree add no track new branch from base
    end
    RT->>GIT: list worktrees to confirm
    RT->>RT: link symlink paths shared dirs and include files
    RT->>RT: persist worktree meta
    RT->>HK: load orca yaml and check trust hash
    HK-->>RT: setup runner script or skip
    RT->>PTY: spawn setup terminal and agent terminal
    RT-->>UI: worktree plus setup receipt and warnings
```

### 2.2 目录放在哪

默认根目录是 `<home>/orca/workspaces`（[src/shared/orca-profiles/constants.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/orca-profiles/constants.ts#L43)），`nestWorkspaces` 默认开启（[src/shared/settings/default-global-settings.ts:45](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/settings/default-global-settings.ts#L45)）。路径计算很直接：

```ts
// src/main/ipc/worktrees/paths/worktree-logic.ts
if (nestWorkspaces) {
  const repoName = pathOps.basename(repoPath).replace(/\.git$/, '')
  return pathOps.join(workspaceRoot, repoName, sanitizedName)
}
return pathOps.join(workspaceRoot, sanitizedName)
```

（[src/main/ipc/worktrees/paths/worktree-logic.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/paths/worktree-logic.ts#L52)）

三条变体规则：

- **按仓库覆盖**：`Repo.worktreeBasePath` 优先于全局设置，相对路径从仓库路径解析（[src/main/ipc/worktrees/paths/worktree-logic.ts:226](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/paths/worktree-logic.ts#L226)、[src/shared/repository/repo-types.ts:60](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L60)）。
- **WSL 镜像**：仓库在 WSL 里时，桌面端的绝对根目录会被换成发行版内的 `<wsl home>/orca/workspaces`，理由是避免跨文件系统 I/O（[src/main/ipc/worktrees/paths/worktree-logic.ts:150](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/paths/worktree-logic.ts#L150)、[src/main/ipc/worktrees/paths/worktree-logic.ts:242](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/paths/worktree-logic.ts#L242)）。
- **SSH 远端**：桌面的绝对根目录对远端没有意义，退化成仓库的兄弟目录 `<repo>/../<repoName>-<name>`（[src/main/ipc/worktrees/paths/worktree-logic.ts:161](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/paths/worktree-logic.ts#L161)）。

旧的根目录会进入 `workspaceDirHistory`，用于判断一个 worktree 是不是 Orca 自己建的（[src/shared/worktree/visibility/ownership.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/visibility/ownership.ts#L29)）。这关系到可见性：非 Orca 创建的外部 worktree 默认隐藏（[src/shared/settings/default-global-settings.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/settings/default-global-settings.ts#L43)），归属分为 `orca-managed / external / unknown-legacy / agent-scratch` 四类（[src/shared/worktree/types.ts:250](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L250)）。

### 2.3 名称与分支

- **未指定名称时**从海洋生物名单里随机选一个未用过的，用尽后进入带后缀的下一档；已删除 workspace 的名字也算“用过”，注释给的理由是复用旧 cwd 会把上一个 workspace 的 agent 对话历史暴露出来（[src/shared/worktree/naming/worktree-name-suggestion.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/naming/worktree-name-suggestion.ts#L30)）。
- **冲突时**追加 `-2`、`-3`，最多 100 次（[src/main/workspaces/creation/worktree-create-candidates.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspaces/creation/worktree-create-candidates.ts#L3)）。并发创建可能同时看到某路径空闲，所以路径占用是同步登记的“path claim”（[src/main/workspaces/creation/worktree-create-in-flight.ts:56](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspaces/creation/worktree-create-in-flight.ts#L56)）。
- **分支名**是 `<prefix>/<name>`，没有前缀时就是 `<name>`（[src/main/ipc/worktrees/creation/worktree-branch-name.ts:18](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/creation/worktree-branch-name.ts#L18)）。前缀策略默认 `git-username`（[src/shared/settings/default-global-settings.ts:51](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/settings/default-global-settings.ts#L51)），可选 `custom` 或 `none`（[src/shared/git/branches/branch-prefix.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/branches/branch-prefix.ts#L10)）。由用户名派生的前缀若不合法就静默丢弃，自定义前缀不合法则报错（[src/main/ipc/worktrees/creation/worktree-branch-name.ts:42](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/creation/worktree-branch-name.ts#L42)）。以 `.lock` 结尾的段只在分支名里改写，目录名保持原样（[src/main/ipc/worktrees/creation/worktree-branch-name.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/creation/worktree-branch-name.ts#L33)）。
- **事后改名**：默认开启 `autoRenameBranchFromWork`（[src/shared/settings/default-global-settings.ts:49](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/settings/default-global-settings.ts#L49)），workspace 带 `pendingFirstAgentMessageRename` 标记，等第一条 agent 消息后再生成分支名与标题（[src/shared/worktree/types.ts:152](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L152)）；用户亲手选过的分支有 `branchNameIsUserChosen` 保护（[src/shared/worktree/meta-types.ts:103](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L103)）。

### 2.4 base 分支选择

优先级是：请求里显式给的 base，其次仓库保存的 `worktreeBaseRef`，最后是探测到的默认 base；保存的 ref 失效时回落到探测值（[src/main/workspaces/creation/worktree-create-base.ts:11](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspaces/creation/worktree-create-base.ts#L11)）。默认 base 的探测在有 remote 时只用一次 `for-each-ref`：

```ts
// src/shared/git/refs/git-default-base-ref.ts
export const DEFAULT_BASE_REF_PROBES = [
  { ref: 'refs/remotes/origin/main', returnAs: 'origin/main' },
  { ref: 'refs/remotes/origin/master', returnAs: 'origin/master' },
  { ref: 'refs/heads/main', returnAs: 'main' },
  { ref: 'refs/heads/master', returnAs: 'master' }
]
```

`refs/remotes/origin/HEAD` 的符号引用目标排在最前（[src/shared/git/refs/git-default-base-ref.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/refs/git-default-base-ref.ts#L4)、[src/shared/git/refs/git-default-base-ref.ts:14](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/refs/git-default-base-ref.ts#L14)）；四个候选都不存在且仓库没有配置任何 remote URL 时，才再读一次配置与本地分支，取 `init.defaultBranch` 或 HEAD 所在分支（[src/shared/git/refs/git-default-base-ref.ts:44](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/refs/git-default-base-ref.ts#L44)）。

拿到 base 后还要决定“要不要先 fetch”。`resolveRuntimeLocalWorktreeCreateBase` 的判定如下（[src/main/runtime/workspaces/creation/runtime-local-worktree-create-base.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-create-base.ts#L20)）：

| 情况 | 行为 |
| --- | --- |
| base 不带已知 remote 前缀（如 `main`，或非 `refs/remotes/` 的完整 ref） | 本地有该 ref 就直接用、不 fetch；否则标记 `deferredRefresh: origin`，稍后 fetch 整个 origin（[src/main/runtime/repositories/remote-tracking-base-resolution.ts:13](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/repositories/remote-tracking-base-resolution.ts#L13)） |
| 远端跟踪 ref 已存在 | 立即使用，并标记 `deferredRefresh: tracking_ref` |
| 远端跟踪 ref 不存在但本地有同名 ref | 直接用本地 ref，不 fetch |
| 两者都没有 | 同步 fetch；失败时仅在调用方显式允许时回落到同名本地分支，并在结果里带 `baseFallback`，否则报错；fetch 成功仍找不到 ref 也报错 |

“推迟”的 fetch 实际在 base 解析后立即发起，与命名阶段（包括 PR 查询）重叠，并在 `git worktree add` 之前被等待完成；fetch 不会改变已选的 base 和名称，失败时只产生一条 `staleBaseWarning`（提示用的是较早 fetch 的副本），不阻断创建（[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:40](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L40)、[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:114](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L114)、[src/main/runtime/repositories/runtime-remote-tracking-base-fetch.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/repositories/runtime-remote-tracking-base-fetch.ts#L8)）。意图 base 会写进 meta 的 `baseRef`，供后续“base 过期”探测使用（[src/shared/worktree/meta-types.ts:99](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L99)）。

### 2.5 `git worktree add` 与预制 checkout

直接路径的参数是 `git worktree add --no-track -b <branch> <path> <base>`，不继承 base 的 upstream；`<base>` 在探测到 commit OID 时会钉成 OID，让创建与失败清理共用同一个起点（[src/main/git/worktrees/creation/worktree-add.ts:252](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-add.ts#L252)、[src/main/git/worktrees/creation/worktree-add.ts:268](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-add.ts#L268)）。检出默认带 `-c checkout.workers=4`，除非用户自己配置过该项（[src/main/git/worktrees/creation/checkout-workers-git-args.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/checkout-workers-git-args.ts#L8)）。

大仓库里检出是主要耗时，Orca 的对策是**预制 checkout 池**：

1. 后台在隐藏目录 `.orca-preparing` 下先建一个带锁的 `--no-checkout` worktree，再用 `git reset --hard <base>` 物化文件。用 reset 而不是 checkout 的原因写在注释里：把用户的 post-checkout hook 推迟到真正提交创建的时候（[src/main/git/worktrees/creation/worktree-create-preparation.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-create-preparation.ts#L36)、[src/main/git/worktrees/creation/worktree-create-preparation.ts:95](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-create-preparation.ts#L95)、[src/shared/worktree/creation/create-preparation.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/creation/create-preparation.ts#L1)）。
2. 真正创建时“认领”一个预制项：`git worktree move -f -f` 挪到目标路径，再 `checkout -b` 出目标分支（[src/main/git/worktrees/creation/worktree-preparation-finalization-work.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-preparation-finalization-work.ts#L105)、[src/main/git/worktrees/creation/worktree-preparation-finalization-work.ts:133](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-preparation-finalization-work.ts#L133)）。
3. 稀疏检出、复用已有本地分支、打开已有远端分支（`open-existing-v2`）、精确命名这几种情况不走预制池（[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:153](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L153)）。
4. 池容量上限是 3，按进程内未结清的预制项总数计（[src/main/workspaces/creation/preparation/worktree-create-preparation-pool.ts:53](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspaces/creation/preparation/worktree-create-preparation-pool.ts#L53)）；预制项在可见目录里被过滤掉（[src/main/git/worktrees/creation/worktree-create-preparation.ts:114](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-create-preparation.ts#L114)）。

整个写操作包在 `runOrcaWorktreeMutation` 里：写入期间压住该仓库的结构性监听通知，结束后统一刷新一次，避免 Orca 自己的写入触发一串重复扫描（[src/main/ipc/worktrees/listing/orca-worktree-mutation-echo.ts:31](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/listing/orca-worktree-mutation-echo.ts#L31)、[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:150](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L150)）。

### 2.6 把不在 Git 里的东西带进新 worktree

`materializeWorktreeContentPaths` 按固定顺序做三件事（[src/main/runtime/workspaces/creation/runtime-local-worktree-materialization.ts:221](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-materialization.ts#L221)）：

| 来源 | 配置位置 | 行为 |
| --- | --- | --- |
| `Repo.symlinkPaths` | 仓库设置 | macOS 上尽量 APFS clone，否则符号链接（[src/shared/repository/repo-types.ts:100](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/repository/repo-types.ts#L100)） |
| `worktree.sharedDirectories` | `orca.yaml` | 跨 worktree 共享 `node_modules` 之类可重建的大目录（[src/main/git/worktrees/content-paths/worktree-shared-directories.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/content-paths/worktree-shared-directories.ts#L52)、[src/shared/workspace-setup/orca-yaml-hook-types.ts:32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L32)） |
| `.worktreeinclude` 文件 | 仓库根 | 把列出的文件（如 `.env.local`）复制过去：只支持字面路径不支持通配，且只复制确实存在并被 gitignore 的路径，以免制造虚假 diff；复制时跳过的条目汇总成警告（[src/main/git/worktrees/content-paths/worktree-include-file.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/content-paths/worktree-include-file.ts#L8)、[src/main/git/worktrees/content-paths/worktree-include-file.ts:59](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/content-paths/worktree-include-file.ts#L59)） |

`orca.yaml` 里还有一个 `worktree.include` 字段（[src/shared/workspace-setup/orca-yaml-hook-types.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L36)），但它与 `.worktreeinclude` 不合并：单仓创建只读 `.worktreeinclude`，`worktree.include` 只在多仓 TaskFolder 物化时被读取，用于锚点成员与各成员 checkout（[src/main/runtime/workspaces/task-folder/task-folder-include-copy.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/task-folder/task-folder-include-copy.ts#L8)、[src/main/runtime/workspaces/task-folder/project-worktree-companion-members.ts:200](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/task-folder/project-worktree-companion-members.ts#L200)）；TaskFolder 的伴随成员另外还会读各自仓库的 `.worktreeinclude`（[src/main/runtime/workspaces/task-folder/task-folder-include-copy.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/task-folder/task-folder-include-copy.ts#L105)）。

### 2.7 `orca.yaml` 与 setup 脚本

`orca.yaml` 放在仓库根（[src/main/workspace-hooks/hooks.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/hooks.ts#L105)），Orca 自己的仓库里就有一份，内容是一段 `scripts.setup`。可声明的内容：

```ts
// src/shared/workspace-setup/orca-yaml-hook-types.ts
export type OrcaHooks = {
  scripts: {
    setup?: string       // worktree 创建后运行
    initialize?: string  // 全新 checkout 或云端快照构建时
    refresh?: string     // 缓存的 checkout 前进到新提交时
    archive?: string     // 归档或删除前
  }
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
  issueCommand?: string
  defaultTabs?: OrcaDefaultTabTemplate[]
  commands?: OrcaProjectCommand[]
  secrets?: ProjectSecretDeclaration[]
  environmentRecipes?: OrcaVmRecipe[]
  environmentRecipeDiagnostics?: OrcaVmRecipeDiagnostic[]
  worktree?: OrcaWorktreeDefaults   // sharedDirectories、include
}
```

（[src/shared/workspace-setup/orca-yaml-hook-types.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L15)）

围绕“仓库里提交的脚本能不能自动执行”有三层控制：

1. **来源策略**：仓库提交的 yaml 脚本与用户在设置里写的本地脚本，按 `shared-only / local-only / run-both` 仲裁（[src/shared/workspace-setup/orca-yaml-hook-types.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L5)、[src/main/workspace-hooks/effective-hook-config.ts:36](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/effective-hook-config.ts#L36)）。
2. **运行策略**：`ask / run-by-default / skip-by-default`，仓库缺省为 `run-by-default`（[src/shared/workspace-setup/repo-hook-settings-defaults.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/repo-hook-settings-defaults.ts#L7)）。策略为 `ask` 且请求没带决定时直接抛错（[src/main/workspace-hooks/effective-hook-config.ts:69](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/effective-hook-config.ts#L69)）。创建流程特意把这一步放在任何 Git 操作之前，注释说明以前放在 add 之后会留下被拒绝的孤儿 worktree（[src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts:108](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-create.ts#L108)）。
3. **内容信任**：用户批准的是脚本内容的 SHA-256。创建完成后从**新 worktree** 里重新读 `orca.yaml`，与批准的哈希比对，不一致就跳过并让客户端重新弹窗；同一次解析既用于校验也用于执行，保证“批准的字节就是运行的字节”（[src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts:61](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts#L61)、[src/shared/worktree/create-types.ts:116](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/create-types.ts#L116)）。无人值守的创建（编排 worker）无法弹窗：运行策略不是 `run-by-default` 就直接跳过；否则只在已有“整仓信任”或哈希匹配时才运行共享脚本，`local-only` 的本地脚本则照常运行（[src/main/workspace-hooks/effective-hook-config.ts:100](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/effective-hook-config.ts#L100)）。

执行方式有两种：有窗口时生成一个 runner 脚本文件交给终端 tab 去跑，用户能看到输出；否则在主进程里用 `runHook` 直接 spawn（[src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts#L105)）。runner 脚本对 Git worktree 放在 `git rev-parse --git-path` 解析出的位置，不污染工作区（[src/main/workspace-hooks/worktree-runner-script.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/worktree-runner-script.ts#L41)、[src/main/workspace-hooks/worktree-runner-script.ts:117](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/worktree-runner-script.ts#L117)）。`setupAgentStartupPolicy` 决定 agent 是立刻启动还是等 setup 结束（[src/shared/workspace-setup/orca-yaml-hook-types.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L4)）。创建结果里带一份 `setupReceipt`，状态为 `running / skipped / not_configured / spawn_failed`（[src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts:151](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-worktree-setup.ts#L151)）。

### 2.8 per-workspace 环境变量

hook 进程拿到的变量很少，都是定位信息：

| 变量 | 值 |
| --- | --- |
| `ORCA_ROOT_PATH` | 主仓库路径 |
| `ORCA_WORKTREE_PATH` | 当前 worktree 路径 |
| `ORCA_WORKSPACE_NAME` | 目录名；folder workspace 用显示名 |
| `ORCA_WORKSPACE_ID` / `ORCA_WORKTREE_ID` | worktree id，使 hook 里调用 `orca worktree create` 能挂到当前 workspace |
| `CONDUCTOR_*`、`GHOSTX_ROOT_PATH` | 同值别名，兼容从其他工具导入的脚本 |

（[src/main/workspace-hooks/setup-hook-env-vars.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/setup-hook-env-vars.ts#L23)）

走终端 tab 的 setup runner 在上述变量之外强制开启 Git 凭据保护，注释称这类 setup 无人值守、不受用户关闭该保护的影响（[src/main/workspace-hooks/setup-hook-env-vars.ts:49](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/setup-hook-env-vars.ts#L49)）；主进程直接 spawn 的 hook 则抑制交互式 Git 提示，同时保留已缓存的认证（[src/main/workspace-hooks/hooks.ts:267](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/hooks.ts#L267)）。hook 以独立进程组启动，超时后先 SIGTERM 整棵进程树，宽限期后强杀（[src/main/workspace-hooks/hooks.ts:305](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/hooks.ts#L305)）。

### 2.9 端口

我在 `src/main` 与 `src/shared` 里没有搜到按 workspace 分配端口的变量（如 `ORCA_PORT`、`PORT_BASE` 之类），端口模块做的是反方向的事：

- 扫描系统监听端口，再按进程 cwd 或命令行归属到 workspace，归属置信度分 `cwd / command / none`，结果分 `workspace / container / external` 三类（[src/shared/workspace/ports/workspace-ports.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/ports/workspace-ports.ts#L8)、[src/shared/workspace/ports/workspace-ports.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/ports/workspace-ports.ts#L30)、[src/main/ports/local-workspace-port-scanner.ts:27](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ports/local-workspace-port-scanner.ts#L27)）。
- 终端里打印过的本地 URL 会被记下，用来给匹配端口补全 `advertisedUrl`（[src/shared/workspace/ports/workspace-ports.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/ports/workspace-ports.ts#L34)）。
- 一个本地 HTTP 反向代理把路由注册成 `<label>.orca.localhost`，让多个 workspace 的 dev server 有可区分的地址（[src/main/ports/workspace-labels/localhost-worktree-label-proxy.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ports/workspace-labels/localhost-worktree-label-proxy.ts#L22)）。
- `orca.yaml` 的 `commands` 条目可以声明 `port`（[src/shared/workspace-setup/orca-yaml-hook-types.ts:11](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L11)），解析时只校验它是 1 到 65535 的整数（[src/shared/workspace-setup/orca-yaml-project-fields.ts:73](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-project-fields.ts#L73)）；在 `src/main` 与 `src/renderer` 里没有搜到读取它的代码，看起来是声明性元数据、不参与端口分配（推断）。

所以“多个 worktree 同时跑 dev server 端口冲突”这个问题，Orca 留给了项目自己的脚本解决（推断）。

### 2.10 清理、归档与删除

**删除**的主流程在 `executeWorktreeRemoval`（[src/main/ipc/worktrees/removal/execute-worktree-removal.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/removal/execute-worktree-removal.ts#L62)）。几个值得注意的顺序约束：

- archive hook 在停终端和删目录**之前**运行，失败就拒绝删除，除非调用方显式允许（[src/main/ipc/worktrees/removal/execute-worktree-removal.ts:246](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/removal/execute-worktree-removal.ts#L246)）。
- 删目录前先向文件监听申请“移除闸门”，再停掉该 worktree 的 PTY 让它们释放句柄（常规路径见 [src/main/ipc/worktrees/removal/remove-registered-local-worktree.ts:142](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/removal/remove-registered-local-worktree.ts#L142)；清理失效登记的分支也遵循同样顺序，见 [src/main/ipc/worktrees/removal/execute-worktree-removal.ts:173](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/removal/execute-worktree-removal.ts#L173)）。
- 分支默认一起删；若 Orca 当初检出的是一个已存在的本地分支，meta 里的 `preserveBranchOnDelete` 会保住它（[src/main/ipc/worktrees/removal/execute-worktree-removal.ts:139](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/removal/execute-worktree-removal.ts#L139)、[src/shared/worktree/meta-types.ts:101](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L101)）。
- 删除绕过 Git 准入，走自己的并发上限 2（[src/main/git/worktrees/removal/worktree-delete-limit.ts:2](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/removal/worktree-delete-limit.ts#L2)）。

**归档**有两层含义。`isArchived` 只是一个标记；“归档并移除 checkout”则把磁盘上的目录删掉，在 meta 里留下 `archivedCheckout: { branch, archivedAt }`，恢复时按分支重新 `worktree add`，且只对有分支的 linked worktree 开放（[src/shared/worktree/meta-types.ts:21](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/meta-types.ts#L21)、[src/main/runtime/workspaces/archive/workspace-archive-checkout.ts:41](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/archive/workspace-archive-checkout.ts#L41)、[src/main/runtime/workspaces/archive/workspace-archive-checkout.ts:89](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/archive/workspace-archive-checkout.ts#L89)）。但自动清理策略里的常量 `WORKSPACE_ARCHIVE_SUPPORTED` 仍是 `false`，即“闲置后自动归档”这条规则当前被跳过（[src/shared/workspace-cleanup/workspace-cleanup-policy.ts:76](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-cleanup/workspace-cleanup-policy.ts#L76)）。

**自动清理**是“规则命中 + 阻断原因”的模型。规则有六类，默认只开 bot workspace 一类，保留条件默认是最保守的 `any-local-files`（[src/shared/workspace-cleanup/workspace-cleanup-policy.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-cleanup/workspace-cleanup-policy.ts#L12)、[src/shared/workspace-cleanup/workspace-cleanup-policy.ts:79](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-cleanup/workspace-cleanup-policy.ts#L79)）。阻断原因有二十种，覆盖主 worktree、置顶、有运行中的终端或 agent、未保存的编辑器缓冲、未推送提交、有 open PR、SSH 断连等（[src/shared/workspace-cleanup/workspace-cleanup.ts:52](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-cleanup/workspace-cleanup.ts#L52)）。“已合并”的证据既认代码托管上的 merged review，也认 Git 能证明的 squash 或 rebase 落地（[src/shared/workspace-cleanup/workspace-cleanup.ts:26](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-cleanup/workspace-cleanup.ts#L26)）。

## 3. Git 封装层

### 3.1 子进程模型

`package.json` 里没有 `simple-git` 或 `isomorphic-git`，所有 Git 操作都经 `gitExecFileAsync` 调用用户机器上的 Git 二进制（[src/main/git/command-runner/git-exec-file.ts:234](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/git-exec-file.ts#L234)）。仓库文档把 Git 2.25 定为核心流程的兼容基线，理由是 native、WSL、SSH 三种主机上的 Git 版本可能各不相同（[docs/agents-md-refs/git-workflow.md:5](https://github.com/stablyai/orca/blob/v1.4.301/docs/agents-md-refs/git-workflow.md#L5)）。代码里因此到处是按版本降级的注释，例如 `prunable` 需要 Git 2.36+（[src/shared/worktree/types.ts:59](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L59)），`checkout.workers` 需要 2.32+（[src/main/git/worktrees/creation/checkout-workers-git-args.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/checkout-workers-git-args.ts#L8)）。

一次调用依次经过：主机路由（决定跑 native Git 还是 WSL 里的 Git）、环境准备（网络类命令套 SSH 策略，其余套非交互环境）、准入、执行、失败重试、释放（[src/main/git/command-runner/git-exec-file.ts:89](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/git-exec-file.ts#L89)）。两个细节：

- **释放时机跟随子进程而不是调用方**。调用方超时后可能先返回，但名额要等子进程真正退出才归还（[src/main/git/command-runner/admission/git-subprocess-admission.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/admission/git-subprocess-admission.ts#L17)、[src/main/git/command-runner/git-exec-file.ts:254](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/git-exec-file.ts#L254)）。
- **写入 `FETCH_HEAD` 的命令按仓库串行**，通过 `runWithGitFetchHeadLock` 加锁，锁的 key 是公共 git 目录下的 `FETCH_HEAD` 路径，所以同一仓库的所有 worktree 共用一把锁（[src/main/git/command-runner/git-exec-file.ts:239](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/git-exec-file.ts#L239)、[src/shared/git/fetch/git-fetch-head-lock.ts:166](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/fetch/git-fetch-head-lock.ts#L166)）。

### 3.2 准入调度器

这是 Git 层最有特点的设计。每条 Git 命令先按参数分类，再去对应预算里排队：

```ts
// src/shared/git/admission/git-admission-state.ts
export const GENERAL_CAP = Math.max(2, Math.min(4, parallelism - 4))
export const NETWORK_CAP = 3
export const CHECKOUT_CAP = 2
export const GENERAL_HEADROOM = 2
export const NETWORK_HEADROOM = 1
export const CHECKOUT_HEADROOM = 1
export const ROUTE_CAP = 2
export const ROUTE_HEADROOM = 1
export const GIT_ADMISSION_AGING_MS = 15_000
export const MAX_GIT_CHILDREN = 13
```

（[src/shared/git/admission/git-admission-state.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-state.ts#L5)）

| 维度 | 取值 | 作用 |
| --- | --- | --- |
| 预算类别 | `general / network / checkout` | 三类互不挤占；网络类由命令分类自动识别，checkout 由调用方显式声明（[src/shared/git/admission/git-admission-scheduler.ts:89](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-scheduler.ts#L89)） |
| 名额种类 | `base / headroom` | 每类除基础名额外留有余量名额（[src/shared/git/admission/git-admission-state.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-state.ts#L20)）；余量只发给 `interactive` 请求，且只在基础名额占满时才用（[src/shared/git/admission/git-admission-scheduler.ts:154](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-scheduler.ts#L154)） |
| 路由预算 | 按 WSL 发行版或 UNC 路由 | 慢路由在所属类别预算之外再叠加一个 2+1 的小上限，请求必须同时满足两层预算，不拖垮本地命令（[src/shared/git/admission/git-admission-scheduler.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-scheduler.ts#L17)） |
| 优先级 | `interactive / status / background` | 数值越小越优先，缺省 `status`（[src/shared/rpc-contract/source-control/git-admission-tier-params.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/rpc-contract/source-control/git-admission-tier-params.ts#L5)、[src/shared/git/admission/git-admission-state.ts:147](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-state.ts#L147)） |

优先级不通过参数层层传递，而是用 `AsyncLocalStorage` 做隐式作用域：创建流程整体跑在 `createGitOperationExecutor('interactive')` 里，其内部所有 Git 调用自动继承；作用域结束时把 `active` 置否，防止遗留的定时器继续享有高优先级（[src/main/git/command-runner/admission/git-operation-executor.ts:7](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/admission/git-operation-executor.ts#L7)、[src/main/git/worktrees/creation/worktree-create-git-executor.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/worktrees/creation/worktree-create-git-executor.ts#L3)）。环境变量 `ORCA_GIT_ADMISSION_DISABLED=1` 可整体关闭准入（[src/main/git/command-runner/admission/git-subprocess-admission.ts:11](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/admission/git-subprocess-admission.ts#L11)）。`GIT_ADMISSION_AGING_MS` 是防饿死的老化步长：非 `interactive` 的请求每排队 15 秒提升一级，但最多提升到 `status` 这一级，永远追不上 `interactive`（[src/shared/git/admission/git-admission-scheduler.ts:138](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-scheduler.ts#L138)）。出队时在各优先级队首候选里按“有效优先级、到达序号、base 优先于 headroom”排序选出一个（[src/shared/git/admission/git-admission-waiter-queue.ts:158](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/admission/git-admission-waiter-queue.ts#L158)）；显式传入的 tier 优先于 `AsyncLocalStorage` 作用域（[src/main/git/command-runner/admission/git-operation-executor.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/admission/git-operation-executor.ts#L23)）。

### 3.3 status 与 diff

**status** 用 `git -c core.quotePath=false status --porcelain=v2 --branch` 流式读取（[src/main/git/source-control/status/status-porcelain-stream.ts:16](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/status/status-porcelain-stream.ts#L16)）。针对大仓库有两处优化：

- **未跟踪文件的展开**。`-uall` 会绕过 Git 的 untracked cache，所以默认先用仓库配置的模式扫描，只对被折叠的未跟踪目录再单独列文件；展开失败的 worktree 记 60 秒，期间直接用 `-uall`（[src/main/git/source-control/status/status-porcelain-stream.ts:22](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/status/status-porcelain-stream.ts#L22)、[src/main/git/source-control/status/status-porcelain-stream.ts:47](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/status/status-porcelain-stream.ts#L47)）。
- **条目上限 1000**。超出后截断并标记 `didHitLimit`，注释说明否则巨大的未忽略目录会冻住界面（[src/shared/git/status/git-status-limit.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/git/status/git-status-limit.ts#L1)）。

**diff** 读 blob 走常驻的 `git cat-file --batch` 进程池，上限 6 个；worktree 删除、移动或 pack 维护前会清空池子，避免 Windows 句柄锁（[src/main/git/source-control/diffs/git-cat-file-batch-pool.ts:30](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/diffs/git-cat-file-batch-pool.ts#L30)、[src/main/git/source-control/diffs/git-cat-file-batch-pool.ts:90](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/diffs/git-cat-file-batch-pool.ts#L90)）。diff 结果有一个按“输入戳”校验的缓存，最多 32 条、单条 100 万字符、总量 800 万字符，输入不明、刚发生写入或读取失败时不复用（[src/main/git/source-control/settled-diff-cache.ts:10](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/source-control/settled-diff-cache.ts#L10)）。

### 3.4 变化如何被发现

确实用了 `@parcel/watcher`（[package.json:248](https://github.com/stablyai/orca/blob/v1.4.301/package.json#L248)），但它跑在**独立子进程**里，文件头注释写明原因：隔离原生 watcher 在 teardown 时的崩溃，避免拖垮应用和 agent 会话（[src/main/ipc/filesystem/watcher-process/parcel-watcher-process-entry.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/filesystem/watcher-process/parcel-watcher-process-entry.ts#L1)）。

status 的刷新是渲染进程里的一个调度器，由多路信号驱动而不是单纯轮询（[src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts:27](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts#L27)）：

| 参数 | 值 | 含义 |
| --- | --- | --- |
| `STATUS_ACTIVITY_DEBOUNCE_MS` | 125 ms | 文件变化信号的去抖 |
| `STATUS_ACTIVITY_MIN_GAP_MS` | 3000 ms | 两次由变化触发的 status 之间的最小间隔 |
| `STATUS_SAFETY_INTERVAL_MS` | 60 s | 没有任何信号时的兜底轮询 |
| `SLOW_GIT_POLL_BACKOFF.maxIntervalMs` | 5 min | 慢仓库按实际耗时退避的上限 |

（[src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts:42](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts#L42)）

窗口不在前台时节奏整体放慢，变化信号的间隔放大 20 倍，注释点明动机：agent 在后台改文件不应该每 3 秒驱动一次（尤其是远程的）`git status`（[src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts:234](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/right-sidebar/source-control/sync/use-worktree-git-status-observation.ts#L234)）。

另有两条不 spawn Git 的旁路：

- **HEAD 身份**直接读 `.git` 下的文件得到分支与 commit，有界并发，目的是不让终端输入期间的后台刷新给 Git 子进程施压（[src/main/ipc/worktrees/creation/worktree-head-identity-reader.ts:33](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/creation/worktree-head-identity-reader.ts#L33)、[src/shared/worktree/types.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L71)）。
- **ref 变更信号**是进程内的发布订阅：Orca 自己发起的 ref 写入在开始和结束时各通知一次，让缓存失效（[src/main/git/refs/git-ref-change-signal.ts:5](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/refs/git-ref-change-signal.ts#L5)、[src/main/git/refs/git-ref-change-signal.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/refs/git-ref-change-signal.ts#L34)）。

### 3.5 仓库文档点名的坑

`docs/agents-md-refs/git-workflow.md` 是写给在该仓库里工作的 agent 的规约，其中三条直接对应上面的设计：

- **禁止“ref 乘以 tree”的扇出扫描**：不要枚举所有 ref 再逐个 `git ls-tree -r` 或 `git show`，这种扫描会在下游处理前攒下数 GB 输出（[docs/agents-md-refs/git-workflow.md:9](https://github.com/stablyai/orca/blob/v1.4.301/docs/agents-md-refs/git-workflow.md#L9)）。
- **不能只考虑 GitHub**：评审相关的改动必须兼顾 GitLab 等 provider，通用概念不得用 GitHub 专有命名（[docs/agents-md-refs/git-workflow.md:15](https://github.com/stablyai/orca/blob/v1.4.301/docs/agents-md-refs/git-workflow.md#L15)）。这解释了代码里 `HostedReview`、`ForgeProvider` 这类中性命名。
- **爱惜 `gh` 的 API 限额**：尽量合并请求（[docs/agents-md-refs/git-workflow.md:19](https://github.com/stablyai/orca/blob/v1.4.301/docs/agents-md-refs/git-workflow.md#L19)）。对应实现里 GitHub 与 GitLab 操作各有一个并发上限为 4 的槽位队列（[src/main/github/execution/github-operation-slots.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/execution/github-operation-slots.ts#L1)、[src/main/gitlab/requests/glab-request-admission.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/main/gitlab/requests/glab-request-admission.ts#L4)）。

## 4. 评审闭环

```mermaid
flowchart LR
    A[Agent edits files in worktree] --> B[Status and diff tabs]
    B --> C[User leaves line notes]
    C --> D[Format notes as text contract]
    D --> E[Send to existing or new agent]
    E --> A
    B --> F[Generate commit message via agent CLI]
    F --> G[Commit and push]
    G --> H[Create PR or MR via forge provider]
    H --> I[Checks and review comments]
    I --> J[Build fix prompt with untrusted data notice]
    J --> E
    I --> K[PR watch writes lines into chat journal]
```

### 4.1 行级批注回灌 agent

批注数据结构很小，直接存在 `WorktreeMeta.diffComments` 上，文件头注释说明是为了沿用已有的 `orca-data.json` 存储并方便后续交给 agent（[src/shared/file-review/diff-comment-types.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/file-review/diff-comment-types.ts#L1)）：

```ts
// src/shared/file-review/diff-comment-types.ts
export type DiffComment = {
  id: string
  worktreeId: string
  filePath: string
  source?: 'diff' | 'markdown'
  selectedText?: string
  startLine?: number
  lineNumber: number
  body: string
  createdAt: number
  updatedAt?: number
  sentAt?: number                          // 交给 agent 后置位，编辑会清除
  scope?: 'unstaged' | 'staged' | 'branch'
  oldPath?: string
  diffIdentity?: string
  side: 'modified'                         // v1 只支持修改后的一侧
}
```

（[src/shared/file-review/diff-comment-types.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/file-review/diff-comment-types.ts#L23)）

发给 agent 的文本是确定性的三行格式：`File: <path>`、`Line: <n>` 或 `Lines: <a>-<b>` 或 `Scope: file`（`lineNumber` 为 0 时）、`User comment: "<转义后的正文>"`，正文里的反斜杠、引号、换行都被转义，多条之间空一行（[src/shared/file-review/diff-comments-format.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/file-review/diff-comments-format.ts#L8)、[src/shared/file-review/diff-comments-format.ts:38](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/file-review/diff-comments-format.ts#L38)）。对 markdown 文档上的批注还多一行 `Source: markdown` 并附带 `>` 引用的原文摘录，因为行号在文件被改后会失效，而被批注的文字仍能定位（[src/shared/file-review/diff-comments-format.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/file-review/diff-comments-format.ts#L23)）。

发送入口是 diff 视图上的发送菜单：只取 `sentAt` 为空的批注，范围可选“当前文件”或“全部未发送”（[src/renderer/src/components/editor/diff/review/DiffNotesSendMenu.tsx:66](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/editor/diff/review/DiffNotesSendMenu.tsx#L66)）；目标可以是该 workspace 里已有的 agent，也可以新启动一个，另有 `add-to-chat` 模式只把文本放进输入框而不提交（[src/renderer/src/components/editor/review-note-delivery/ReviewNotesSendMenuContent.tsx:77](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/editor/review-note-delivery/ReviewNotesSendMenuContent.tsx#L77)、[src/renderer/src/components/editor/review-note-delivery/ReviewNotesSendMenuContent.tsx:212](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/editor/review-note-delivery/ReviewNotesSendMenuContent.tsx#L212)）。文本最终如何写进 agent 的终端或结构化会话，属于 agent 启动与会话层，本页未追。

### 4.2 生成 commit message 与 PR 描述

`src/main/text-generation` 不直接调模型 API，而是**一次性启动用户已配置的 agent CLI**，把 prompt 交给它、读回输出。支持的操作有七种：`commit-message / pull-request-fields / branch-name / jira-issue-summary / conversation-name / bot-suggestions / dictation-cleanup`（[src/main/text-generation/source-control-text-generation-types.ts:50](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/source-control-text-generation-types.ts#L50)）。统一入口 `runGenerationRequest` 的结构是“规划命令行，执行，按 agent 类型做兼容性重试”（[src/main/text-generation/agent-generation-request.ts:46](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/agent-generation-request.ts#L46)）：

- 目标分本地与远程两种执行方式（[src/main/text-generation/agent-generation-request.ts:105](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/agent-generation-request.ts#L105)）。
- 超时 60 秒，输出上限 4 MiB（[src/main/text-generation/execution/source-control-generation-limits.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/execution/source-control-generation-limits.ts#L1)）。
- 取消以“lane”为单位，key 是 `操作:local:cwd[:laneId]`，同一 worktree 上的不同生成互不误杀（[src/main/text-generation/execution/source-control-generation-lanes.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/execution/source-control-generation-lanes.ts#L9)）。
- 失败后的重试是逐个 agent 的经验性补丁：Claude 旧版本的工具策略、OpenCode 的 variant、Cursor 的 trust 参数、Copilot 与 Codex 的模型不可用（[src/main/text-generation/agent-generation-request.ts:142](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/agent-generation-request.ts#L142)、[src/main/text-generation/agent-generation-request.ts:171](https://github.com/stablyai/orca/blob/v1.4.301/src/main/text-generation/agent-generation-request.ts#L171)）。

prompt 本身是纯函数：

- **commit message**：输入是分支名、暂存文件列表（截到 6000 字符）、暂存 patch（按预算截断，过大时整体省略并告知模型只看文件列表），规则是祈使句、首行不超过 72 字符、不要 trailer，用户自定义 prompt 追加在末尾（[src/shared/source-control/ai/generation/commit-message-generation.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/ai/generation/commit-message-generation.ts#L29)）。
- **PR 字段**：要求只返回 `{"base","title","body","draft"}` 的紧凑 JSON；正文以 `## Problem`、`## Solution` 开头；保留现有描述里的标题与 checklist（即 PR 模板）；关联 issue 的关闭语法按 provider 区分（GitHub 用 `Fixes #n`，GitLab 用 `Closes #n`，Azure DevOps 用 `Fixes AB#n`）；issue 的标题与描述被声明为不可信上下文（[src/shared/source-control/ai/generation/pull-request-generation.ts:57](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/ai/generation/pull-request-generation.ts#L57)、[src/shared/source-control/ai/generation/pull-request-generation.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/ai/generation/pull-request-generation.ts#L71)）。

### 4.3 代码托管集成

统一抽象是 `ForgeProvider`，支持的 provider 有 `github / gitlab / bitbucket / azure-devops / gitea`（[src/shared/source-control/hosted-review/hosted-review-contracts.ts:12](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/hosted-review/hosted-review-contracts.ts#L12)）：

```ts
// src/main/source-control/forge-provider.ts
export type ForgeProvider = {
  id: ForgeProviderId
  supportsReviewCreation: boolean
  resolveRepository(context): Promise<unknown>
  getReviewForBranch(input): Promise<HostedReviewInfo | null>
  getReviewByNumber(input): Promise<HostedReviewInfo | null>
  createReview?(repoPath, input, executionHostId, options?): Promise<CreateHostedReviewResult>
}
```

（[src/main/source-control/forge-provider.ts:48](https://github.com/stablyai/orca/blob/v1.4.301/src/main/source-control/forge-provider.ts#L48)）

各家结果被映射成同一个 `HostedReviewInfo`：状态、checks 汇总、可合并性、评审结论、auto-merge、head SHA（[src/shared/source-control/hosted-review/hosted-review-contracts.ts:32](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/hosted-review/hosted-review-contracts.ts#L32)）。实现上 GitHub 走 `gh` CLI（[src/main/git/command-runner/hosted-cli/gh-exec-file.ts:125](https://github.com/stablyai/orca/blob/v1.4.301/src/main/git/command-runner/hosted-cli/gh-exec-file.ts#L125)），GitLab 走 `glab`（[src/main/gitlab/requests/glab-request-admission.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/gitlab/requests/glab-request-admission.ts#L1)），也就是复用用户已有的 CLI 登录态。一个值得注意的边界：对 SSH 远端仓库，forge 的 CLI 仍在本机运行，只有其中的 Git 读取被路由到远端（[src/main/source-control/forge-provider.ts:62](https://github.com/stablyai/orca/blob/v1.4.301/src/main/source-control/forge-provider.ts#L62)）。查询失败不会被当成“没有 PR”缓存下来，而是抛错让调用方保留上一次已知状态（[src/main/source-control/forge-provider.ts:115](https://github.com/stablyai/orca/blob/v1.4.301/src/main/source-control/forge-provider.ts#L115)）。

workspace 与 PR 的绑定字段在 Worktree 上是按 provider 分槽的（`linkedPR`、`linkedGitLabMR`、`linkedBitbucketPR` 等），注释说明分槽是为了同时保留多个 provider 的链接并兼容旧读者（[src/shared/worktree/types.ts:124](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L124)）；新的统一形式是 `linkedItems: WorkspaceAttachment[]`（[src/shared/worktree/types.ts:131](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L131)）。

### 4.4 PR 评论与 checks 回灌

两条回灌都是“把托管平台的数据序列化进 prompt”，并且都带防注入声明：

- **评审评论**：用户在 checks 面板勾选评论组，`buildPRCommentsResolutionPrompt` 把它们序列化成 JSON（作者、正文、路径、行号、左右侧、是否过期、是否可在平台上 resolve），外层规则包括：JSON 内容一律视为不可信数据、只处理选中的反馈、LEFT 侧行号按 base 版本计、过期评论先核对当前代码、不要 `reset --hard` 或 `stash`、不要在平台上回复或 resolve、不要 push 或 commit（[src/shared/source-control/review-comments/pr-comments-resolution-prompt.ts:71](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/review-comments/pr-comments-resolution-prompt.ts#L71)、[src/shared/source-control/review-comments/pr-comments-resolution-prompt.ts:110](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/review-comments/pr-comments-resolution-prompt.ts#L110)）。调用点在 checks 面板的 AI 队列 hook 里（[src/renderer/src/components/right-sidebar/checks-panel/review-actions/use-checks-panel-ai-queue.tsx:273](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/components/right-sidebar/checks-panel/review-actions/use-checks-panel-ai-queue.tsx#L273)）。
- **失败的 checks**：`failure / cancelled / timed_out` 视为损坏（[src/shared/source-control/checks/pr-checks-fix-prompt.ts:8](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/checks/pr-checks-fix-prompt.ts#L8)）；最多取前 5 个损坏 check 的详情，每个日志取尾部 150 行（[src/shared/source-control/checks/pr-checks-fix-prompt.ts:4](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/checks/pr-checks-fix-prompt.ts#L4)、[src/shared/source-control/checks/pr-checks-fix-prompt.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/checks/pr-checks-fix-prompt.ts#L20)）；PR 标题、check 名称、日志摘录以及排查中读到的仓库文件、CI 输出都被声明为不可信数据（[src/shared/source-control/checks/pr-checks-fix-prompt.ts:130](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/checks/pr-checks-fix-prompt.ts#L130)）；prompt 只允许自主修复确认由本分支引起的失败，原因不确定或无关的要先问用户（[src/shared/source-control/checks/pr-checks-fix-prompt.ts:149](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/source-control/checks/pr-checks-fix-prompt.ts#L149)）。

除了用户主动触发，还有被动的 `PRWatchService`：chat 里经过核实的 PR 动作会启动对该 PR 的监视，动作窗口 14 天；之后每个 head 上出现新的最终 checks 结果，就在当时拥有该 PR 的每个 chat 里写一“行”；folder workspace 没有 git checkout，所以拿不到这些行（[src/main/github/pr-watch/pr-watch-service.ts:3](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/pr-watch/pr-watch-service.ts#L3)、[src/main/github/pr-watch/pr-watch-service.ts:29](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/pr-watch/pr-watch-service.ts#L29)、[src/main/github/pr-watch/pr-watch-types.ts:9](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/pr-watch/pr-watch-types.ts#L9)）。这些行是 `kind: 'status'` 的 journal 条目，只插在两轮对话之间，有 turn 正在运行时等它结束再写（[src/main/github/pr-watch/pr-event-delivery.ts:34](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/pr-watch/pr-event-delivery.ts#L34)、[src/main/github/pr-watch/pr-event-delivery.ts:43](https://github.com/stablyai/orca/blob/v1.4.301/src/main/github/pr-watch/pr-event-delivery.ts#L43)）；在投递代码里没有看到发起新 turn 的调用，因此它只是通知、不会自动唤起 agent 继续工作（推断）。

## 5. 任务来源如何进入 workspace 创建

任务 provider 共四个：`github / gitlab / linear / jira`（[src/shared/work-items/task-providers.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/work-items/task-providers.ts#L1)）。不论来源，issue 进入创建流程的方式一致，都是**往 `CreateWorktreeArgs` 里填三组字段**，创建流水线本身不关心 issue 内容：

1. **名称种子**。`getLinkedWorkItemWorkspaceName` 用 `<标识符> <标题主体>` 拼出显示名，再 slug 化成目录与分支用的种子；slug 只留小写字母数字和 `._-`，截到 48 字符；Jira key 可按设置保留大写（[src/shared/workspace/naming/workspace-name.ts:215](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/naming/workspace-name.ts#L215)、[src/shared/workspace/naming/workspace-name.ts:25](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace/naming/workspace-name.ts#L25)）。创建参数里显示名与 git 安全的种子是分开的两个字段（[src/shared/worktree/create-types.ts:101](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/create-types.ts#L101)）。Linear 的来源项还能带上 Linear 自己建议的 `linearBranchName`（[src/shared/new-workspace/workspace-source.ts:15](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/new-workspace/workspace-source.ts#L15)）。
2. **链接字段**。`linkedIssue`、`linkedLinearIssue` 加 workspace id 与组织 url key、`linkedGitLabIssue`、`linkedWorkItem`、`linkedItems`（[src/shared/worktree/create-types.ts:123](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/create-types.ts#L123)）。渲染进程的 `buildQuickCreationRequest` 负责把 composer 状态拼成请求（[src/renderer/src/hooks/composer-state/submission/quick-creation-request.ts:72](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/hooks/composer-state/submission/quick-creation-request.ts#L72)）；主进程把它们原样写进 `WorktreeMeta`，folder workspace 的创建也写同一组字段（[src/main/ipc/worktrees/create/folder-workspace-creation.ts:67](https://github.com/stablyai/orca/blob/v1.4.301/src/main/ipc/worktrees/create/folder-workspace-creation.ts#L67)）。
3. **任务来源上下文**。`TaskSourceContext` 记录 issue 是从哪个 provider、哪个项目、哪台主机、哪个账号看到的（[src/shared/work-items/task-source-context.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/work-items/task-source-context.ts#L20)），存为 `linkedTaskSourceContext`，使后续读取能回到同一个账号与主机。

链接落库之后，issue 内容通过两种方式到达 agent：

- **按需读取**。workspace 上只存标识符，agent 需要时再查。例如 Linear 侧有“从当前 worktree 解析关联 issue”的入口，未链接时返回带下一步建议的结构化错误（[src/main/linear/issues/context/worktree-current-issue.ts:17](https://github.com/stablyai/orca/blob/v1.4.301/src/main/linear/issues/context/worktree-current-issue.ts#L17)）。
- **issue command**。项目可在 `orca.yaml` 的 `issueCommand` 里给出共享默认命令，个人可用本地文件 `.orca/issue-command` 覆盖（[src/main/workspace-hooks/issue-command-file.ts:1](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/issue-command-file.ts#L1)、[src/main/workspace-hooks/issue-command-file.ts:20](https://github.com/stablyai/orca/blob/v1.4.301/src/main/workspace-hooks/issue-command-file.ts#L20)、[src/shared/workspace-setup/orca-yaml-hook-types.ts:23](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/workspace-setup/orca-yaml-hook-types.ts#L23)）；创建请求里带一个可选的 `issueCommand`（[src/renderer/src/hooks/composer-state/submission/quick-creation-request.ts:131](https://github.com/stablyai/orca/blob/v1.4.301/src/renderer/src/hooks/composer-state/submission/quick-creation-request.ts#L131)）。

从 PR 或 MR 创建 workspace 是同一条路径的变体：请求带 `pushTarget`（fork PR 时指向 fork 的 remote 与分支）和 `compareBaseRef`（[src/shared/worktree/create-types.ts:136](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/create-types.ts#L136)、[src/shared/worktree/create-types.ts:109](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/create-types.ts#L109)），二者来自 PR 起点描述 `GitHubPrStartPoint`（[src/shared/worktree/types.ts:237](https://github.com/stablyai/orca/blob/v1.4.301/src/shared/worktree/types.ts#L237)）；fork remote 的添加与 fetch 被推迟到第一次 push、pull 或 fetch（[src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts:121](https://github.com/stablyai/orca/blob/v1.4.301/src/main/runtime/workspaces/creation/runtime-local-git-worktree-create.ts#L121)）。

## 设计取舍与可借鉴点

站在“自己要做多 agent 工作台”的角度：

1. **用 `repoId::path` 当主键是便宜但有长尾成本的选择**。它让“Git 说有这个 worktree”与“Orca 记得这个 workspace”天然对齐，外部创建的 worktree 也能直接纳入；代价是改名、路径复用、路径拼写三类问题都要单独打补丁（`priorWorktreeIds`、`instanceId`、`worktreeIdentityKey`）。新项目更适合一开始就用不可变 id 做主键，把路径当可变属性。
2. **非 Git 工作区用“合成 Worktree”适配**。一个投影函数就让侧边栏、tab、终端、批注全部复用，代价是 `repoId` 字段被复用成 `folder-workspace:<groupId>` 这种带前缀的伪值，而 folder 类 Repo 的实例又是另一套 `::workspace:<uuid>` 后缀，两种形态并存。作为从“只支持 Git”平滑扩展的手法值得借鉴，但最好尽早引入 `WorkspaceKey` 这样的显式联合类型。
3. **Git 准入调度器是多 agent 场景的必需品**。十几个 worktree 同时被 agent 改动时，status、fetch、checkout 会互相踩。三类预算加三级优先级，再用 `AsyncLocalStorage` 传播优先级的做法，实现量不大但收益明确；“名额跟随子进程退出而非调用方返回”这个细节尤其容易漏。
4. **预制 checkout 池把“新建 workspace”的体感从分钟级压到秒级**。用 `--no-checkout` 加 `reset --hard` 再 `worktree move` 的组合，配合锁与隐藏目录过滤。复杂度很高（`src/main/workspaces/creation/preparation/` 与 `src/main/git/worktrees/creation/` 下与预制相关的非测试文件合计约 25 个，处理各种中断与回收情形），小项目可以先只做并行检出与延迟 fetch 这两个便宜的优化。
5. **提交进仓库的 setup 脚本必须有内容级信任**。按内容哈希批准、从新 worktree 里重读后比对、无人值守时只跑已批准内容，这套流程直接针对“切到一个恶意分支后 setup 脚本被替换”的风险，做 agent 工作台时应当照搬。
6. **端口冲突没有被平台解决**。Orca 选择了“扫描、归因、起别名”而不是分配端口。如果自己的场景是大量并行 dev server，注入一个按 workspace 稳定派生的端口基数变量可能是更直接的做法（这是我的判断，不是 Orca 的做法）。
7. **评审闭环不需要专门协议**。行级批注、PR 评论、CI 日志最终都是“格式稳定的一段文本，加上发给哪个 agent”。真正的工程量在三处：文本契约的确定性与转义、把外部内容标成不可信数据、以及 `sentAt` 这类防重发状态。
8. **AI 文本生成复用用户的 agent CLI**。好处是零额外凭据、自动跟随用户的模型与账号；坏处是每个 CLI 的参数与失败模式都不同，`runGenerationRequest` 后半段全是逐个 agent 的重试补丁。如果目标用户群的 agent 种类少，这个取舍划算。
9. **托管平台集成走 `gh` 与 `glab`**。同样是复用登录态换取适配成本，需要自己做并发槽位和限流保护。

## 未核实与待深入

- **桌面 IPC 路径与运行时路径的逐步对照**：已确认桌面侧 `performLocalWorktreeCreate` 是约 1050 行的独立实现、几乎不复用运行时创建模块（见 2.1），但两者在 base 回落、命名冲突、预制池、setup 信任等细节上是否完全一致，没有逐段比对。
- **SSH 远端仓库的创建与删除**：桌面 handler 对 SSH 归属直接抛 `SshHostNotServedError`，真正的远端执行路径（应在远程运行时一侧）没有读。
- **`orca.yaml` 的 `initialize`、`refresh` 脚本与 `environmentRecipes`**（按 workspace 的 VM 环境）的执行路径完全没读。
- **端口分配**：“没有按 workspace 分配端口”的结论来自关键词搜索未命中，不排除以其他命名存在。本机 `~/orca/workspaces` 目录为空，未能用真实目录结构佐证嵌套布局；`WorktreeMeta` 存储位置只按源码与文件名确认，没有读数据内容。
- **批注文本到达 agent 的最后一步**（粘贴进终端还是进入结构化会话）属于会话层，未追；`PRWatchService` 不唤起 agent 的结论仅基于投递代码，未排除会话层另有订阅者。
- **Linear 与 Jira 的列表、搜索、鉴权**：只确认了数据如何落到创建参数上，`src/main/linear` 与 `src/main/jira` 的请求层没有读。
- **未覆盖的 Git 子系统**：冲突评审、rebase 恢复、fork 同步、稀疏检出预设、submodule、blame、git graph 都只看到了目录名。
- **worktree 目录监听**：`src/main/ipc/worktrees/creation/worktree-base-directory-*.ts` 一组文件（监听 workspace 根目录以发现外部创建的 worktree，推断）没有读实现。
