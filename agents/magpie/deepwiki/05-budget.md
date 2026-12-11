# 调用预算与并发（Gateway Budgets and Concurrency）

## 三个分别决策的问题（Three Decisions）

上游订阅窗口回答“这个供应商账号还剩多少”。网关预算回答“这个调用方在当前窗口还可以花多少”。并发控制回答“此刻能否开始处理这个请求”。例如，一个账号仍有订阅额度，调用方仍可能花完当天的网关预算，或正在等待空闲名额。[额度窗口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L86-L98) [本地预算](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/budget.go#L804-L841) [执行名额](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/concurrency.go#L250-L279)

## 如何避免同时超发（Budget Reservation）

1. `Reserve` 先为调用方预留用量。有签发者时，再检查签发者的总限制。第二次失败会立即释放第一次的预留。这样多个子 key 可以共同受上级预算约束。[双层预留](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/budget.go#L804-L820)
2. 预留依据窗口和模型作用域进行。实现用请求体字节数除以 4 估算输入 token，在有历史记录时加上平均输出。金额按窗口已有成本或预取单价估算。这个数用于决定能否再放进请求，不能直接当作厂商账单。[限制与单价](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/budget.go#L822-L847) [估算与登记](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/budget.go#L875-L905)
3. 释放函数通过 `sync.Once` 归还预留。上游测试同时竞争 32 个请求，在给定模型与测试价格下，大请求放行 1 个，小请求放行 7 个。另一个样例检查重新划定窗口后，旧请求不会占住新窗口。[释放逻辑](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/budget.go#L895-L917) [突发请求测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/hold_price_test.go#L97-L140) [窗口隔离测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/budget/window_test.go#L45-L69)

## 等待名额与统计日（Queue and Day Boundary）

执行名额按 `who` 分组。有空且前面无人排队时立即执行，达到已设置的排队上限则返回队列已满。设有等待时限则创建定时器。放弃等待与名额发放同时发生时，代码把名额交给下一位。解除并发限制后，进行中的请求仍进入活动计数。[队列入口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/concurrency.go#L250-L292) [退出等待](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/concurrency.go#L295-L310)

统计日可推迟到本地时间 1 至 6 点开始。例如设为 4 点，当地凌晨 1:30 仍算前一天。`dayzone.Shift` 构造保留原时区夏令时切换时刻的时区，小时不在范围时沿用原时区。本次本机运行通过该包的两项测试。这只验证本地统计口径。厂商对订阅窗口的重置时刻另取自上游读数。[统计日设计](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/dayzone/dayzone.go#L1-L15) [时区转换](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/dayzone/dayzone.go#L28-L49) [上游读数](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L148-L155)

[返回研究索引](../README.md) · [继续阅读会话交接](06-sessions.md)
