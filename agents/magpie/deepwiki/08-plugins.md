# 内置插件生命周期（Built-in Plugin Lifecycle）

## 插件怎样进入主程序（Registration）

入口空导入 `plugins/all`，后者逐一导入预算、路由、会话、OTel 等内置插件。以 `rotation` 为例，它在包初始化时注册 manifest，声明需要 `providers` 和 `gateway` 服务。实际激活时才把每种内置轮转策略写入路由注册表。缺 ID 或在注册表中重复 ID 会触发 panic，属于程序组装错误。[内置清单](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/plugins/all/all.go#L1-L20) [rotation 定义](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/plugins/rotation/rotation.go#L19-L34) [manifest 校验](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L138-L162)

## 开启与关闭会发生什么（State Transitions）

| 条件 | 状态及影响 |
| --- | --- |
| 想开启、所需服务尚未出现 | 进入 `Pending`。宿主反复尝试可以激活的插件，直到没有新进展。[依赖调度](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L252-L279) |
| 宿主 API 不兼容，或 `Apply` 返回错误、发生 panic | 进入 `Failed`。`Apply` 过程中已登记的清理动作会执行，避免失败的插件留下半套服务。[版本检查](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L260-L273) [失败清理](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L316-L339) |
| 已开启的服务被关闭 | 先找出需要一起停用的依赖者，按激活顺序逆序停用。单个插件的清理动作也逆序执行。[依赖停用](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L221-L252) [清理顺序](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L342-L364) |

`Ctx.Provide` 在注册共享服务时同步登记清除动作。轮转插件把 `routes.Register` 返回的移除函数交给 `OnDispose`。同名路由策略可以叠加，最后一次注册者生效，移除操作通过 `sync.Once` 防重复。这个接口使增加行为和撤销该行为一一对应。[上下文 API](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt.go#L101-L129) [策略注册](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/plugins/rotation/rotation.go#L25-L31) [策略移除](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/routes/routes.go#L162-L182)

## 测试中的依赖关系（Dependency Fixture）

`TestReconcile` 构造插件 A 依赖 B、另有独立 UI 插件。关闭 B 后，测试断言 A 的两个清理函数以反序调用，然后才轮到 B。UI 仍在运行。把 B 打开后，A 又能激活。这个结论来自进程内插件宿主。以 OpenCode 插件提供上游订阅的机制在账号文档中另有定义，不能用上述断言推断第三方插件具有相同生命周期。[依赖样例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt_test.go#L20-L35) [状态与顺序断言](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/pluginrt/pluginrt_test.go#L64-L81) [订阅插件](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/docs/subsystems/providers-accounts.md#L3-L10)

[返回研究索引](../README.md) · [继续阅读发布与验证](09-release.md)
