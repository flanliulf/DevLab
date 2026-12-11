# Agent 识别与输入（Agent Detection and Input）

状态列表有四种值。Working 表示程序正在工作，Blocked 表示等待人的输入，Idle 表示已回到提示，Unknown 则涵盖普通 shell 或未识别的程序。对同一窗格，应分别问“这里是什么程序”“程序处于什么状态”“服务器是否仍能向它发送输入”。[状态枚举](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/detect/mod.rs#L9-L30) · [取得运行时并核对身份](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/agents.rs#L388-L413)

## 屏幕如何产生状态（Screen Detection）

检测器接收已识别的 Agent、终端文字及 OSC 标题等信号。以 Claude 规则为例，旋转标题、终端底部的中断提示和后台任务提示分别有独立的匹配区域、优先级和状态。某些“正在工作”的规则会排除出现权限确认提示的画面。不同 CLI 版本改变标题或屏幕排版，就可能改变这条检测路径的结果。[检测入口](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/detect/mod.rs#L298-L335) · [标题与前台活动规则](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/detect/manifests/claude.toml#L7-L25) · [后台活动与排除项](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/detect/manifests/claude.toml#L27-L51)

Working 突然变成缺少明确画面证据的 Idle 时，代码会延迟发布：只有 Agent 没切换、进程没退出、也没有显式 Idle 或 Blocked 信号时才等待。最多等 700 毫秒；连续确认也能提前结束。这样短暂重绘较少被显示成“任务完成”。这是状态显示策略，不能据此推断测试或构建通过。[等待常量](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/pane/agent_detection.rs#L5-L13) · [发布条件](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/pane/agent_detection.rs#L39-L77)

## 原生身份怎样补上（Native Session Identity）

此稳定版的 Claude hook 只处理指定的 session 动作。它要求窗格环境包含 Herdr 的 socket 和窗格 ID；还会过滤 Cursor 环境、非 SessionStart 事件和子 Agent。构造的请求包含来源、窗格、原生会话 ID 等字段，交给 `pane.report_agent_session`。它提供了恢复原生对话的线索，屏幕中的忙闲信号仍由相应检测路径提供。[环境筛选](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/integration/assets/claude/herdr-agent-state.sh#L15-L25) · [事件与对象筛选](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/integration/assets/claude/herdr-agent-state.sh#L50-L66) · [会话上报](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/integration/assets/claude/herdr-agent-state.sh#L68-L85)

## 投递输入时的保护（Input Delivery）

`agent.send_keys` 先解析命名目标，再核对终端当前的 Agent 类型与运行时是否一致。全部按键都能编码后才写入；无法识别的按键返回 `invalid_key`。上游还覆盖了向 Blocked Agent 发普通提示时拒绝且不写入的路径。调用方拿到发送成功，只能证明请求经运行时受理，后续需要观察对话或状态变化判断结果。[身份与编码](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/agents.rs#L388-L425) · [阻塞时的断言](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/agents.rs#L743-L779) · [无效按键用例](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/src/app/api/agents.rs#L819-L855)

## 复核范围（Verification Limits）

本机在 TUI 研究克隆中执行 `python3 -B -m unittest scripts.test_agent_detection_manifest_check`，13 项通过。这组测试使用临时目录里的合成清单，覆盖发布清单与内置版本不同步、内容被改动、检测引擎版本不满足等条件。真实终端的识别准确率、不同模型响应时间和登录状态均未实测。[测试夹具](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/scripts/test_agent_detection_manifest_check.py#L10-L52) · [版本与内容用例](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/scripts/test_agent_detection_manifest_check.py#L91-L130) · [引擎条件测试](https://github.com/herdrdev/herdr/blob/2ecf19a92fc3a7fff75b6ce3655ef04f4625ec01/scripts/test_agent_detection_manifest_check.py#L193-L235)
