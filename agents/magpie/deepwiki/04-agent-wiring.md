# 客户端配置与归属（Agent Configuration Ownership）

## 接入时记录哪些值（Applying Changes）

Magpie 为不同 Agent 适配各自的配置格式，把端点、网关标识及模型写入客户端配置。通用 `Apply` 会先读取字段快照，调用该字段的 `Set`，成功后重读实际值。若一个字段的变更连带影响另一个已受管理字段，后者的记录也会更新。原生适配器可以通过 `Native.Apply` 接管这条路径。[接入约定](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/docs/subsystems/agent-wiring.md#L3-L15) [写入顺序](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L123-L161)

`applied.json` 按 Agent 保存上次应用的时间和字段值，用来区分客户端当前值和 Magpie 上次写下的值。不可解析的旧文件需先另存。另存失败会终止覆盖。该文件记录上次管理状态，不能把它当作整个客户端目录的备份。[状态记录与保存](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L34-L71)

## 配置在外部被改动（Configuration Drift）

| 动作 | 通用适配器的行为 |
| --- | --- |
| `Reapply` | 对 `replaced` 类型的差异，先恢复主要字段，再按记录恢复其余已变化字段。模型相关的 effort 等选项由此可按正确顺序校验。[重放配置](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L516-L537) |
| `Keep` | 保留用户当前配置，将管理记录替换成 `Kept: true`。后续仍可识别这个 Agent 曾经接入，旧字段值不再作为当前期望值。[接受外部更改](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L556-L568) |
| `Disconnect` | 检查间接接入关系和显式断开标志，再撤销接入。逐字段比较当前值、上次记录与值归属，可识别的受管字段才会清除。在原生适配器存在时，由原生计划执行。[断开路径](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/applied.go#L957-L1010) |

## Orca 如何复用客户端设置（Orca Integration）

Orca 适配器的引擎清单是 Codex 和 Claude Code。连接 Orca 时，Magpie 接入本机已经安装、尚未连接的引擎，并记录哪些连接由这次操作创建。关闭 Orca 接入时，仅撤回此次代为建立的连接。这样用户原先单独接入的 Codex 可以继续使用网关。上游测试在临时配置中先接入再断开，并检查 Claude Code 保留原主题、Codex 恢复原模型。[适配器范围](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/orca.go#L15-L42) [连接归属记录](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/orca.go#L57-L92) [上游往返测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/orca_test.go#L58-L106)

## Codex 多目录的例外（Secondary Codex Homes）

主目录以外的 Codex 配置只进入模型目录刷新流程。代码先确认配置仍指向当前网关，再核对目录文件名、解析后的真实路径、硬链接和 JSON 结构。选中了 profile、目录不存在或指向他处时会跳过。该流程不会读取副目录的认证文件或修改其配置，避免一次目录刷新顺带改变另一套 Codex 的登录和会话。[遍历与归属](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/codex_other_homes.go#L20-L38) [端点及路径校验](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/codex_other_homes.go#L39-L88) [内容校验](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/codex_other_homes.go#L89-L106) [上游回归用例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/agent/codex_other_homes_review_test.go#L103-L146)

[返回研究索引](../README.md) · [继续阅读调用预算](05-budget.md)
