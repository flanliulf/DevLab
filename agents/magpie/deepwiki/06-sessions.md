# 会话记录与交接（Session Recording and Handoff）

## 能落盘的请求（Gateway Recording）

网关保存一轮对话时，会核对本机 `GatewayConversations` 开关、请求开始时的授权代次、Agent 与会话标识，以及保留期限。关闭记录或执行清除会增加代次。即使用户立即重新打开开关，旧请求也不能以先前的授权写回。清除会同时处理记录目录及回收站中的记录。[保存资格](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/gateway.go#L99-L130) [清除与代次](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/gateway.go#L238-L251) [上游记录测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/gateway_test.go#L47-L64)

输入和输出各有 64 KiB 处理预算，包含部件名和固定开销估算。代码先清理文本再截断，并修正 UTF-8 边界及截断标志。较长的请求历史不会吃光回复的独立预算。导出时即使能看到一轮对话，其内容也可能已经被截断。[分方向处理](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/gateway.go#L131-L157)

## 继续原来的 Codex 会话（Native Resume）

`ResumeNow` 在用户打开会话时才求出实际恢复命令。它以只读模式查 Codex 状态库里的 `model_provider`，查不到时再从 rollout 元数据取值。若原提供方仍存在，可把原提供方写进这一次恢复命令的参数。若提供方已经移除，代码尝试迁移线程的提供方记录，再返回恢复命令。因而“打开原会话”在这一特定分支会改动会话状态。WSL 等不适用此逻辑的情况保留原命令。[提供方查询](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/codex_resume.go#L27-L58) [恢复分支](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/codex_resume.go#L61-L93) [上游恢复测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/codex_resume_test.go#L19-L70)

## 换另一个 Agent 继续（Cross-Agent Carry）

`carries` 先过滤只读、WSL、缺文件路径和缺工作目录的会话，再列出本机有对应工具的目标。对于兼容格式，例如用 omp 接手 Pi，会生成 fork 命令。其他目标可以声明需要转换，等用户选中时才执行。[交接对象](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/carry.go#L25-L32) [候选过滤](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/carry.go#L45-L60)

`CarryOver` 复核来源是否可读及目标是否允许，按来源读出统一的对话项，配对后交给目标格式的写入器。相同输入、相同目标且既有结果仍存在时，缓存可返回已有转换结果。该路径创建目标 Agent 可以继续的会话。可移交内容由读写器覆盖的格式决定。[重复请求与来源读取](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/carry_convert.go#L186-L231) [按目标写入](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/sessions/carry_convert.go#L231-L252)

[返回研究索引](../README.md) · [继续阅读存储与同步](07-storage-sync.md)
