# 上游账号与额度窗口（Accounts and Quota Windows）

## 三类上游（Upstream Sources）

提供方（provider）描述请求发到哪里，账号（account）描述哪个订阅身份承担请求。源码文档列出三类来源。第一类来自 `providers.json`，可以含多个 API key。第二类来自 Agent 原有登录或在 Magpie 内添加的订阅。第三类由 OpenCode 插件提供。`Account` 同时描述 Agent、用户和可选套餐，部分连接细节仅在运行时使用。[上游分类](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/docs/subsystems/providers-accounts.md#L3-L10) [账号字段](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account.go#L45-L73)

保存提供方目录时，`store` 复制组配置、过滤由规则动态匹配的成员，再序列化并替换文件。下次读取时会重新求出匹配项。这使用户写下的匹配规则和某次运行算出的成员名单可以独立变化。遇到无法解析的人工编辑时，代码先调用 `KeepEdited`，保留冲突信息。[目录持久化](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/provider.go#L1137-L1167)

## 如何理解未知额度（Unknown Quota）

| 现场 | 读取结果与后果 |
| --- | --- |
| 缓存存在、窗口匹配、上游给出数值 | `AccountWindowUsed` 返回 0 到 100 内的百分比。重置时间允许未知，时间值与 `known` 要分别读取。[读数处理](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L111-L145) |
| 窗口只含说明文字，或上次重置时间已过去 | 返回 `known=false`。返回元组中的零值不能当作新周期已用 0%。[过期和文字窗口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L131-L145) |
| 需要计算窗口的起止时间 | `AccountWindow` 根据采样时间和窗口跨度计算边界。旧窗口已结束时，可以保留上次结束时刻，但当前窗口仍然未知。[窗口边界](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L45-L82) |
| 厂商只给距重置的秒数 | 在原始采样时间上加秒数求重置时刻，重复打开页面不会把重置时间不断推迟。[重置换算](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L148-L155) |

这个读取路径从缓存取数。未知、读数较老或接近停止阈值时触发后台刷新。上游为缺失窗口、缓存过期和刷新行为提供测试样例。诊断分流时，应同时看使用百分比、窗口名称和采样新鲜度。[刷新契约](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window.go#L86-L98) [窗口测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window_test.go#L14-L67) [刷新测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/provider/account_window_test.go#L96-L145)

[返回研究索引](../README.md) · [继续阅读路由](03-routing.md)
