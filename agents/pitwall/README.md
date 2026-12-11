# Pitwall 事件采集器源码研究（Pitwall Collector Source Study）

调研日期为 2026-12-11。本机克隆位于 `~/Repos/pitwall-research/pitwall-collector`。研究基线为 `JasonHZS/pitwall-collector` 的 `v0.14.0`，提交 `13ed00f2f2cf8885e41996893f4de3f19417d821`。

Pitwall 在 Mac 菜单栏展示多个编程 Agent 的动向。上游把产品分成两部分：本仓库按 MIT 许可公开采集器、适配插件和调试工具；Releases 另外分发专有的 `Pitwall.app`。因此可以沿代码追到事件落盘、交互请求与导航回执。看板的卡片排序、通知调度和桌面历史保存仍需应用作者的源码或独立实测。 [官方仓库范围](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/README.md#L7-L14) · [许可与发布物](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/README.md#L114-L116)

## 核心发现（Key Findings）

- **一行事件证明采集器观察到了什么。** 文件按 Agent 分开，行上保存本机观察时间、事件名和可用的身份字段。并发、关闭窗口或 hook 失败都可能造成乱序或缺失。桌面端与第三方读取器之间能据以复用的公开约定是事件 JSONL 格式。 [兼容性与投递约定](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/docs/event-format.md#L3-L19)
- **同一个事件名在不同工具里意义不同。** 例如 Qoder CN 的 `Stop` 只提供回复预览，`QueryEnd` 才提供最终原因。调试 CLI 中 Pi 的 `agent_settled` 还要看之前是否失败或取消。 [Qoder 结束语义](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/docs/event-format.md#L122-L128) · [状态折叠](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/bin/pitwall-events#L32-L58)
- **看到等待、收到决定、回到正确窗口各有独立条件。** Codex 的同步审批还要核对当前轮次由谁审查；OpenCode 把事件处理与终端导航拆成两个插件；DeepSeek Harness 只在目标会话确实显示时报告选中。 [Codex 条件](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/bin/pitwall-approval#L195-L207) · [终端定位](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/opencode/pitwall/tui.ts#L43-L69) · [最终视图检查](https://github.com/JasonHZS/pitwall-collector/blob/13ed00f2f2cf8885e41996893f4de3f19417d821/collector/deepseek-harness/client.js#L111-L131)

## 专题导航（Reading Guide）

| 页面 | 可以回答的问题 |
|---|---|
| [01 接入方式与系统边界](deepwiki/01-接入方式与系统边界.md) | 哪些数据由 hook、扩展或产品自身的日志提供？哪些源码可查？ |
| [02 事件写入与隐私](deepwiki/02-事件写入与隐私.md) | 会保留什么文本？坏输入、重复入口或写入失败时会发生什么？ |
| [03 状态归并与读取](deepwiki/03-状态归并与读取.md) | 同名事件如何产生不同状态？调试 CLI 实际读哪些文件？ |
| [04 审批与提问](deepwiki/04-审批与提问.md) | 怎样把用户决定关联回原请求？超时或原生窗口先回答时怎样退出？ |
| [05 会话导航与确认](deepwiki/05-会话导航与确认.md) | 多终端与同名会话怎样定位？什么证据能说明已经跳到目标？ |
| [06 安装与验证](deepwiki/06-安装与验证.md) | 哪些文件会被改动？重装和卸载怎样处理已有配置？本次实际测了哪些行为？ |

## 验证范围（Verification Scope）

研究使用固定提交的代码、事件规范和上游测试。另在临时目录运行上游导航夹具，DeepSeek Harness 8 条用例及 OpenCode TUI 8 项断言通过。自行构造的 3 组事件也得到预期的 CLI 状态。此次复核未启动桌面产品、安装 hook 或读取真实用户会话。命令和样例边界见[安装与验证](deepwiki/06-安装与验证.md)。
