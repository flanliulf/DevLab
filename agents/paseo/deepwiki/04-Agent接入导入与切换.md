# Agent 接入、导入与切换（Provider Integration and Handoff）

Paseo 的一条对话可以跨提供方分段。要理解“接着聊”，应先问两个问题：下一轮由哪个原生会话执行？它实际收到的历史有多少？导入原生会话和切换提供方分别回答这两个问题。[原生会话导入](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-session-import.ts#L15-L45) · [交接附件和截断说明](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L148-L174)

## 接入一个执行器（Provider Registration）

注册表为 Claude、Codex 和几种 ACP（Agent Client Protocol）客户端选择工厂。Codex 使用 app-server 适配器，自定义 ACP 提供方需要可执行命令。注册表同时保存能力约定，调用方可据此判断是否支持诸如预批准或包装启动命令的功能。Agent 管理器通过快照拿到可用的客户端和定义。[内置能力约定](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-registry.ts#L168-L196) · [内置工厂](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-registry.ts#L216-L245) · [自定义 ACP 判定](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-registry.ts#L908-L930) · [注入管理器](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/bootstrap.ts#L1079-L1087)

## 从其他工具接回会话（Native Import）

1. 导入函数合并提供方、工作目录和配置，使用请求提供的持久化句柄或构造一个句柄。随后先调用提供方的 `resumeSession`，再从该会话调用 `streamHistory()`。实际恢复、列出历史和读取持久化记录有不同的副作用。[导入顺序](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-session-import.ts#L15-L45)
2. 提供方列出的标识可能是文件，而真正恢复出来的对象有自己的 session ID。Paseo 优先保存后者，并尽量保留能让提供方再次找到原会话的原生句柄。若提供方未报告身份，则回退到请求里的句柄。[身份归一](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-session-import.ts#L48-L65) · [两种句柄测试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-session-import.test.ts#L29-L66)
3. 若调用者指定目标工作区，导入服务会检查工作区、所属项目和真实目录。若自动创建工作区后导入失败，代码仅针对本次新建记录回滚，再视引用情况恢复或移除项目记录。[指定目标校验](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L142-L161) · [失败回滚](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/session/workspace-provisioning/workspace-provisioning-service.ts#L164-L209)

## 聊天中途换执行器（Switching Providers）

普通切换先检查来源会话是否仍有前台轮次或待处理权限请求。要求中断时，代码在取消当前轮次前检查目标提供方已启用并有可用客户端。切换标记和目标持久化句柄写入时间线，再把提交结果发布出去。标记已写入、通知发布失败时，会记录错误；重试可以从已经提交的分段边界判断进度。[切换前检查](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/agent-manager.ts#L2620-L2641) · [落盘与发布](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/agent-manager.ts#L2840-L2866) · [已提交分段的重试](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/agent-manager.ts#L2780-L2824)

交接材料最多取末尾 80 行投影记录，选取用户消息、助手消息、工具调用及上一次切换等类型。默认字符预算为 100,000，包含用于封装上下文的文本。实现还排除了外部工具输入，超出预算时从尾部选择条目，并在摘要里记录截断原因。界面能回看的历史长度和新提供方收到的文本长度可能不同。[行数与入选类型](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L15-L24) · [字符预算](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/activity-curator.ts#L9-L16) · [选取和排除项](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L99-L120) · [预算分配及摘要](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L134-L174) · [超长条目处理](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/agent/provider-switch/handoff-context.ts#L60-L95)

## 核验范围（Verification Scope）

上游端到端测试覆盖“切换已提交、首条提示尚未投递就重启”以及两个客户端并发切换的路径。本次核对代码与测试定义，未使用真实 Claude 或 Codex 账号，也未验证各提供方版本对原生句柄的长期兼容性。[重启用例](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/provider-switching.e2e.test.ts#L352-L382) · [并发用例](https://github.com/getpaseo/paseo/blob/8fab148489763598fcc7fbf32ec7c0b035861592/packages/server/src/server/provider-switching.e2e.test.ts#L425-L456)
