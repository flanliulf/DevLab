# 项目、工作区与 Git（Projects, Workspaces and Git）

在两台机器打开同一个仓库，用户可以按同一项目归组。执行文件、分支和终端仍属于各自主机上的工作区。这里有三个身份：`projectKey` 用于归组，`workspaceId` 标识主机记录，`cwd` 表示实际工作目录。多个工作区记录允许指向同一目录。[归组算法](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/project-key.ts#L5-L33) · [创建记录](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L289-L321) · [同目录双工作区测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-record-scoped.e2e.test.ts#L156-L188)

## 如何认出同一个项目（Project Identity）

解析出 Git 远端时，归组键使用主机名、显式端口和仓库路径。GitHub 路径转小写，其他主机保留路径大小写；若选择仓库内的子目录，再拼入相对路径。无远端时，回退到规范化的本地路径，并在具备 `serverId` 时加入主机标识。因此同一仓库的根目录和某个子项目可以分开显示，同一路径字符串在两台机器上也不必指向同一项目。[键生成](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/project-key.ts#L12-L33) · [端口和本地键测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/project-key.test.ts#L20-L53) · [子项目跨机测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/project-key.test.ts#L76-L108)

## 从目录创建工作区（Workspace Creation）

普通目录入口先解析绝对路径，再读取 checkout 信息。若新工作区已有明确项目就使用它；受管 worktree 可以按参数继承来源项目。写入记录时，保存工作区 ID、所属项目、目录放置方式、比较基线和来源标记，再向订阅者广播工作区已创建。对于具备 checkout 锁的受管 worktree，这段写入在锁内执行。[定位项目](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L261-L288) · [保存并广播](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L289-L321)

新建 worktree 的入口还显式保存 `branch`、`baseBranch`、`worktreeRoot` 和 `mainRepoRoot`。由此可以区分“分支名”和“目录名”，以及“当前工作目录”和“主仓库目录”。上游测试分别检查已有分支归档还原、目录名和分支名不同、工作树目录名已被占用的情况。[受管工作区记录](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L324-L360) · [既有分支还原](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-create-worktree-source.e2e.test.ts#L267-L321) · [分支名与目录名](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-create-worktree-source.e2e.test.ts#L327-L357)

## 归档何时会清理磁盘（Archive and Cleanup）

归档先按目标范围停止相关设置任务、归档会话与工作区记录，再决定是否移除 backing checkout（背后的实际工作树目录）。没有证据表明该目录归 Paseo 管理时，保留目录；若原记录预期是受管目录，还会返回未删除的原因。[归档顺序](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-service.ts#L199-L255) · [归属检查](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-service.ts#L550-L577)

清理前重新检查还有没有活动工作区引用同一目录。只要仍被引用，便返回保留。若 teardown 命令失败，已完成的工作区归档仍保留；若最终删除目录失败，会返回路径及原因。于是“侧栏已归档”“同目录另一个工作区可继续用”“磁盘目录仍存在”可以同时成立。[清理钩子失败](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-service.ts#L592-L614) · [最后引用检查与删除结果](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-service.ts#L617-L661) · [保留兄弟工作区测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/workspace-archive-record-scoped.e2e.test.ts#L156-L195)

## 核验范围（Verification Scope）

核对范围覆盖项目归组、记录创建和归档判定。未实际创建或删除 Git 工作树，未验证自定义 worktree 管理插件对目录删除的具体实现。
