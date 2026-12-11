# 设置备份与跨机同步（Backup and Synchronization）

## 备份里有哪些数据（Bundle Contents）

备份类型把使用历史、登录资料和 Agent 自身设置分开收集。`WithUsage` 读取调用日志和额度历史，日志读取失败会返回错误。`WithSignIns` 单独收集登录资料，`WithAgentFiles` 单独记录 Agent 文件。看见一个配置备份，不能据此断言它包含完整调用历史或客户端登录。[使用历史](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/backup/backup.go#L137-L165) [登录和设置](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/backup/backup.go#L189-L205)

`withoutKeys` 会清空提供方的 key、余额认证、云凭据等已定义字段，并删除被 `Secret` 识别的请求头。`Seal` 必须提供口令，写入使用 PBKDF2-SHA256 的加密封装，生成 nonce，并把头部作为认证数据。上游测试专门修改派生迭代数，要求解密拒绝该封装。[字段筛选](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/backup/backup.go#L399-L417) [封装](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/backup/backup.go#L452-L468) [篡改测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/backup/backup_test.go#L466-L487)

## 两台机器如何收敛（Synchronization Semantics）

同步包说明将提供方、设置、profiles、Agent 模型以及指令/MCP/skills 资料库作为五个逻辑部分。它以加密备份传输配置。WebDAV、S3 兼容存储和 GitHub 仓库都可充当远端。判断单位是发生变化的部分。[同步设计](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/davsync/davsync.go#L1-L16)

| 变化 | 同步规则 |
| --- | --- |
| 仅本机变动或仅远端变动 | 分别上传或拉回对应部分。[单边变化](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/davsync/davsync.go#L6-L12) |
| 同一部分在两侧都有变动 | 文档定义按新旧取舍，在本机同步目录另存被替换的一方并产生通知。[冲突处理](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/davsync/davsync.go#L9-L13) |
| 删除提供方、删除网关 key | 删除可传播。新机器首次加入时有单独规则，保留远端之前没见过的本机网关 key。[删除语义](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/davsync/davsync.go#L12-L16) |
| 预览时远端未变化 | 上游 fake WebDAV 测试要求返回 304、远端完整读取次数不增加，且没有待同步部分。[预览用例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/davsync/conditional_test.go#L137-L173) |

**容易混淆的两种跨机操作。** 使用远程 Magpie 时，笔记本把模型流量交给另一台机器的网关。配置同步交换的是可在多台机器落地的设置。排查“另一台机器怎么没有这次修改”时，应先确定用户使用的是哪项功能。[官方共享说明](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/README.zh-CN.md#L267-L274)

[返回研究索引](../README.md) · [继续阅读内置插件](08-plugins.md)
