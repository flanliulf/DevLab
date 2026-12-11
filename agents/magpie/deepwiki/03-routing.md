# 路由与故障转移（Routing and Failover）

## 从候选到首选（Candidate Ranking）

`planPaused` 先按上游 key 收集候选、搁置项和被额度等条件挡住的项，再调用 `weigh` 排序。若启用了 `CapStop`，且该提供方所有候选都因上限被挡住，计划在这里结束。其余情况依次合并提供方自己的备用项和全局备用项。遇到备用组时会展开组成员，按提供方和模型去重，备用项自身的备用列表不会递归展开。[候选筛选](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback.go#L618-L652) [备用组展开](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback.go#L654-L683)

智能排序的一个上游样例给出了六个席位的预期顺序，依次是需要学习的席位、两小时后重置、四十八小时后重置、未知、已用 92%、已用 99%。这是一组具体输入的断言。实际请求还能遇到暂停规则、人工指定、请求大小匹配和插件策略，因此不能把样例顺序当作所有路由的固定优先级。[排序样例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/routes/routes_test.go#L65-L80) [组预览条件](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/group_plan.go#L46-L76)

## 一次失败能否换上游（Retry Boundary）

| 首次响应 | 上游测试或实现的行为 |
| --- | --- |
| 429、欠费 402、过载 529、带额度耗尽信息的 403 | 上游测试要求备用提供方收到自己的模型名，客户端只收到成功结果。另一个测试检查连续请求会暂时绕过刚失败的提供方。[状态样例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback_test.go#L49-L72) [短暂休息](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback_test.go#L75-L96) |
| 400 且正文指出 `messages` 缺失 | 直接返回输入错误。换一个账号无法补上缺失字段，备用上游也不应收到请求。[请求错误测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback_test.go#L98-L106) |
| 最后一个备用项也报错 | 测试中首个上游限流、最后一个上游返回 503，客户端收到最后的 503 及其原因。[最后一次错误](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback_test.go#L108-L115) |
| 已经向客户端传出内容 | `holdWriter` 暂存可能换源的响应。流式响应开始透传后，`mayAskAgain` 返回假。这样不会把两个上游的半截回答拼在一起。[延迟透传](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback.go#L3255-L3268) [重试判定](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback.go#L4364-L4378) |

## 为什么预览不等于下一次真实请求（Preview Semantics）

`PlanGroup` 以 Chat 协议、未指定 Agent 和目录的条件模拟。输出能显示排序和暂停成员，并标明结果是否依赖输入大小、人工决定或插件。`Peek` 的上游测试反复查看轮转策略，再发起真实选择，断言预览没有消耗轮次。这既保留诊断价值，也说明依赖实际请求内容的排序要在请求到达后确认。[预览参数](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/group_plan.go#L46-L76) [排除项](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/group_plan.go#L75-L100) [预览测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/routes/peek_test.go#L12-L38)

[返回研究索引](../README.md) · [继续阅读客户端配置](04-agent-wiring.md)
