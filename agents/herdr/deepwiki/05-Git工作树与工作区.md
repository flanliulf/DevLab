# Git 工作树与工作区（Git Worktrees and Workspaces）

Herdr 的工作区整理标签和窗格。Git 工作树是磁盘上的代码检出目录。Herdr 用仓库根、检出路径及是否为链接工作树等字段记下两者的联系。一次“新建并打开”的请求，既会改 Git 的磁盘状态，也会更新服务中的工作区；两步之间存在可观察的失败边界。[工作树归属字段](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/workspace.rs#L32-L50) · [打开工作区的失败返回](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/worktrees/deferred.rs#L447-L470)

## 创建与定位（Creation and Discovery）

1. 从工作目录识别 Git 所属空间，派生显示标签和状态缓存键。无法识别仓库时，标签和缓存键回退到普通目录。由此可知，同名的侧栏条目不足以定位检出目录。[发现目录身份](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/workspace.rs#L61-L74)
2. 已有本地分支时，构造检出已有分支的 `git worktree add`；新分支路径则明确使用 `-b` 和基线。默认目标路径由根目录、仓库名和处理后的分支名生成。[路径生成](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L171-L173) · [两类创建命令](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L239-L277) · [根据本地分支选择](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L309-L322)
3. Git 完成后才查找或创建对应工作区。如果磁盘已经有了新工作树，但打开工作区失败，API 返回 `worktree_open_failed` 并说明前一步成功。排查时可直接核对 Git 工作树列表，以免重试时把已有检出误判为冲突。[完成事件处理](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/worktrees/deferred.rs#L406-L470) · [读取 Git 工作树列表](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L494-L517)

## 删除与并发完成（Removal and Concurrency）

删除命令只有明确启用强制选项时才添加 `--force`。异步结果返回后，服务同时核对工作区和检出路径上的操作编号。任一编号已过期都会返回 `stale_worktree_operation`。Git 因未提交内容而拒绝普通删除时，服务尝试恢复为删除而关闭的窗格，并返回 `dirty_worktree_requires_force`。[构造删除选项](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L175-L199) · [操作编号与失败回滚](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/worktrees/deferred.rs#L520-L565)

有一个更窄的清理分支：强制删除时，若 Git 告知该路径已不属于工作树，代码先复查工作树列表，然后验证遗留目录的 `.git` 指针属于此仓库的工作树目录。只有通过这些检查才清理遗留路径。[遗留目录处理](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L346-L374) · [检查仓库归属](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/worktree.rs#L376-L397)

## 复核范围（Verification Limits）

上游集成用例分别覆盖关闭工作树组时所需的显式意图、强制删除对正在目录中运行的进程产生的影响，以及按路径和分支打开现有检出。本轮没有创建或删除真实工作树。[关闭工作区意图](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/tests/cli/workspace.rs#L220-L265) · [进程退出用例](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/tests/cli/workspace.rs#L297-L362) · [打开既有目录](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/tests/cli/workspace.rs#L366-L397)
