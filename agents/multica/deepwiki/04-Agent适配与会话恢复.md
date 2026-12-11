# Agent 适配与会话恢复（Agent Adapters and Session Recovery）

同一张工单、同一条任务日志、同一个原生 Agent 会话各有自己的身份。Multica 能利用之前的执行记录继续工作，前提是服务端选出的会话与目标 runtime 匹配，而且 provider 在执行机器上还能打开它。[服务端选择](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/handler/daemon.go#L3881-L3899) · [Codex 本地检查](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/daemon.go#L7649-L7666)

## 一次模型调用的接口（Execution Contract）

适配器实现 `Backend.Execute(ctx, prompt, opts)`。调用方可消费 `Session.Messages`，并等待 `Session.Result` 判断最终结果。`ExecOptions` 传递目录、模型等本次执行参数。部分运行时从工作目录里的上下文文件读取任务简报，另一些从 `SystemPrompt` 获取，所以适配新 CLI 时要核对实际传递路径。[接口与目录选项](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/agent.go#L18-L45)

运行中追加指令也是单独的能力。`Supplement` 负责投递，`SupplementReady` 表示 provider 已确认存在可接收消息的回合。缺少就绪函数时不能领取待投递输入，否则在 provider 启动中的短暂空档就可能把人的消息误判为投递失败。[会话控制接口](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/agent.go#L221-L236) · [Claude 投递测试](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/claude_supplement_test.go#L73-L108)

部分运行时身份可复用同一种协议。例如，描述符可把一个独立 CLI 名映射到已有协议族。构建时先创建协议适配器，再施加可执行文件名等覆盖项。协议实现没有提供覆盖能力时返回错误，防止以另一个 CLI 的身份启动。[描述符](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/builtin_runtimes.go#L16-L40) · [实例化](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/builtin_runtimes.go#L160-L185)

## 从历史记录恢复（Resume Path）

1. 工单跟进任务可按 `agent_id` 和 `issue_id` 查最近的可用原生会话。服务端先按每个会话筛出最新终态，避免一条较早的健康记录把已淘汰的会话带回。只有命中同一 runtime 时才把该 ID 放进领取响应。[会话查询设计](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/db/queries/agent.sql#L1251-L1269) · [响应组装](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/handler/daemon.go#L3881-L3899)
2. Codex daemon 检查任务有效的 `CODEX_HOME` 里有没有对应 rollout（原生会话记录）。若缺失则清空旧 ID，明确记录上一次会话无法接续。任务完成时也会等待一个有上限的落盘窗口，以免保存一个稍后永远无法打开的指针。[读写两端的存在性检查](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/daemon.go#L7649-L7689)
3. 到了协议层，`thread/resume` 返回有效 ID 即继续使用。回复中没有 ID，或出现可回退的协议错误时，可以开启新线程；传输错误则直接返回，避免在连接状态不明时另开线程。[恢复响应分支](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/codex.go#L1944-L1967)
4. Claude 的路径不同。有 warm pool 时，先用待恢复会话和运行配置指纹寻找现存进程，未命中再启动。没有 warm pool 时，新进程绑定当前运行上下文。把「同一进程」和「同一原生会话」拆开，才能正确解释重用现象。[Claude 进程选择](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/claude.go#L74-L111)

## 核验与待验证（Evidence and Open Questions）

上游测试覆盖 Codex 恢复长历史时无需完整装载消息，以及 Claude 在自定义配置目录下迁移工作树会话记录。这说明测试覆盖了两类不同的恢复条件。此次没有实际启动 vendor CLI，没有测量跨电脑迁移成功率，也未将这条实现推广到所有 provider。[Codex 长历史用例](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/pkg/agent/codex_test.go#L3870-L3928) · [Claude 配置目录用例](https://github.com/multica-ai/multica/blob/5258ad93a0001852ce81596c5bafcce2adaec56f/server/internal/daemon/claude_worktree_resume_test.go#L21-L69)
