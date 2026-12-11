# Magpie 源码研究（Magpie DeepWiki）

Magpie 解决的是多个编程 Agent 如何共用模型、订阅和额度。它在本机运行一个模型网关，把客户端配置指向网关，再为请求选择上游账号和接口。Orca 调用本机的 Codex 或 Claude Code。Magpie 可以为这两个客户端配置模型请求的上游。上游把账号和路由由此产生的工作放在 `internal/provider`、`internal/agent` 和 `internal/gateway` 中。[产品说明](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/README.zh-CN.md#L37-L44) [Orca 适配器](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/orca.go#L15-L42) [Agent 接入约定](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/docs/subsystems/agent-wiring.md#L3-L15) [HTTP 入口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L1435-L1454)

## 研究基线（Research Baseline）

| 项目 | 取值 |
| --- | --- |
| 上游 | [yetone/magpie](https://github.com/yetone/magpie)，主仓库采用 MIT 许可。[许可正文](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/LICENSE#L1-L18) |
| 源码快照 | `v0.1.6164`，`7f48f0ea8da615e18650952f1b26315f767cc2a9`。本地克隆位于 `/Users/fancyliu/Repos/magpie-research/magpie`。 |
| 调研日期与方法 | 2026-12-11。基于上述版本的本地源码编写 DeepWiki，按实际入口追到实现，再用相应测试核对边界。 |
| 公开实现范围 | 主程序、Agent 配置适配器、模型网关、内置插件和发布编排均可在主仓库查阅。厂商订阅后端的内部实现、外部客户端以及独立发布仓库的构建不在本次源码审阅范围。[入口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/main.go#L8-L27) [上游来源](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/docs/subsystems/providers-accounts.md#L3-L10) [发布分工](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/release.yml#L49-L65) |

## 按问题阅读（Reading Guide）

| 想查的问题 | 入口 |
| --- | --- |
| 谁启动网关？客户端连接哪个接口？ | [01 架构与进程入口](deepwiki/01-architecture.md) |
| 一个订阅对应什么身份？额度看不到如何表示？ | [02 上游账号与额度窗口](deepwiki/02-accounts.md) |
| 何时换账号？开始输出后还能换吗？ | [03 路由与故障转移](deepwiki/03-routing.md) |
| 接入和断开分别改动 Agent 的哪些配置？ | [04 客户端配置与归属](deepwiki/04-agent-wiring.md) |
| 多个请求同时到达时如何占用预算和执行名额？ | [05 调用预算与并发](deepwiki/05-budget.md) |
| 网关记录怎样清除？怎样在其他 Agent 中继续工作？ | [06 会话记录与交接](deepwiki/06-sessions.md) |
| 备份包含什么？两台电脑同时更改同一项时如何处理？ | [07 设置备份与跨机同步](deepwiki/07-storage-sync.md) |
| 哪些能力来自内置插件？关闭插件如何撤销注册？ | [08 内置插件生命周期](deepwiki/08-plugins.md) |
| 二进制从哪里发布？本次实际验证了什么？ | [09 部署、发布与验证](deepwiki/09-release.md) |

## 核验范围（Verification Scope）

本机离线运行通过 6 项上游测试，分别检查统计日边界和发布标签一致性。路由、账号、客户端配置和同步等章节引用固定版本的实现与上游测试断言。本次未运行完整测试矩阵、启动网关、接入真实客户端、访问用户凭据或会话，也未验证第三方订阅的可用性。[测试命令和结果](deepwiki/09-release.md)
