# Rex 产品研究（Rex Product Study）

此处的 Rex 是 Superlogical 的终端与终端复用器。可以在开发机上同时运行编码 Agent、测试和构建命令，离开电脑后再从其他设备连接原来的终端。[产品介绍](https://www.superlogical.com/rex/docs/what-is-rex)

按界面查操作，见[产品功能清单](产品功能清单.md)。与其他工作台对照，见[功能对比矩阵](../产品功能对比矩阵.md)。已有的接入研究见[Herdr 与 Rex 终端复用核查](../cli-session-workbench/design/research_notes/Herdr与Rex终端复用核查.md)。

## 来源与本机核验（Sources and Local Verification）

2026-12-17 核对了 Superlogical 的公开 GitHub 组织、安装说明、产品手册及版本记录。未找到 Rex 客户端或 Rex Server 本体的公开源码仓库，因此本机没有对应的 Git 克隆。常用应用目录和当前 Shell 的 `PATH` 中也未发现 Rex。本文按公开文档记录产品行为，未进行源码审计或实机验证。[官方 GitHub 组织](https://github.com/superlogical) · [安装说明](https://www.superlogical.com/rex/docs/installation) · [版本记录](https://www.superlogical.com/rex/changelog)

## 如何定位工作（Finding a Terminal）

| 对象 | 用户从这里看到什么 |
| --- | --- |
| Server | 实际运行程序并保存终端状态的主机服务。切换设备时先确认连到了哪台服务器。 |
| Session | 一组相关工作，例如同一项目中的开发与测试。一个 Session 可以包含多个窗口。 |
| Window | Session 中的一个标签页，保存分屏布局。 |
| Block | 窗口里运行程序的终端单元。定位具体 Agent、检查屏幕或发送输入时需要选对 Block。 |
| Client | 连接服务的界面。打开命令面板等动作针对客户端，读取终端内容则针对 Block。 |

这套层级决定了脚本的操作目标。若需复核某个已部署版本，`rex api list` 和 `rex api describe` 可查看所连接服务器实际提供的方法及参数。[CLI 对象说明](https://www.superlogical.com/rex/docs/automate/cli#taxonomy) · [Server API](https://www.superlogical.com/rex/docs/automate/server-api)

## 断开与恢复（Disconnection and Recovery）

- **关闭客户端后重连**。只要原服务器和进程仍在运行，其他设备可以接回原终端。远端接入方式包括 SSH 和内置 Tailscale。[远程接入](https://www.superlogical.com/rex/docs/linux/remote-access)
- **服务器重启**。Rex 恢复布局和标签，再按程序上报及可信恢复规则尝试重新启动程序。缺少恢复条件时，在原目录打开 Shell。核对 Agent 是否续接原对话时，需要查看该程序的恢复支持情况。[会话恢复](https://www.superlogical.com/rex/docs/features/session-restore) · [程序恢复协议](https://www.superlogical.com/rex/docs/build/program-resume)
- **判断何时需要人介入**。程序可通过 `OSC 7501` 上报忙碌、待输入、完成或失败等状态。能否看到这些提示取决于程序和集成是否上报。[程序状态协议](https://www.superlogical.com/rex/docs/build/program-status)
