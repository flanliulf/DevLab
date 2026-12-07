# T3 Code 替代方案调研（T3 Code Alternatives）

调研时间为 2026-11-29。起因是社区文章称 T3 Code 发生遥测事件，并推荐了一批「平替」。本文按 [README](README.md) 已明确的需求逐项核对这些工具，用官方文档、仓库源码、PR 和 issue 作为证据。所有结论都未经实机运行或抓包，标为「推断」的条目只依据文档结构判断。

候选范围：文章提到的 Paseo、Orca、Herdr、Happy、cmux、Pane、Paradev，以及用户补充的 Codeg 和 tern。

## 一、结论先行（Summary）

1. **T3 Code 遥测事件属实，原选型顺序需要调整。** README 原计划「先用 T3 Code 核对多账号和额度」，现改为不把 T3 Code 作为首个验证对象。确需对比时，执行电脑统一设置 `DO_NOT_TRACK=1`，并锁定到 v0.1.12 及以上版本。
2. **第一版关键场景仍然没有现成答案。** 除 Happy 外，所有候选的会话历史都留在执行电脑本地，原电脑关机后其他设备读不到完整历史。Happy 把加密后的历史存在服务器上（可自建），是唯一与「共享历史库」思路一致的现成方案，但在 Claude 调用方式和多账号上证据不足。
3. **建议的工作台候选调整为 Paseo 与 Pane，Orca 作为多账号与额度的对照。**
   - Paseo：隐私最干净（零遥测、免登录、Noise NK 端到端加密中继）。
   - Pane：跨机按仓库归组和导入已有会话最强，原生 Windows 与 WSL 都支持，但默认开启带身份的遥测，必须先关。
   - Orca：多账号热切换和五小时/周额度显示最完整，但遥测默认开启，跨机归组未找到。
4. **排除或降级：** Paradev（只支持 macOS、强制登录、中继未见端到端加密）、cmux（只支持 macOS）、tern（闭源封闭测试）。Codeg 和 herdr 保留为参考，原因见第四节。
5. **新发现的共性风险：** Orca、Paradev 启动 Claude 时默认传 `--dangerously-skip-permissions`（Codex 对应 `--dangerously-bypass-approvals-and-sandbox`），Pane 首次启动会替用户接受跳过审批的提示。worktree 只隔离文件，不是沙箱。选用任一工具都要先把审批改回 CLI 默认行为。

## 二、T3 Code 遥测事件核实（Telemetry Incident）

| 时间 | 事实 | 证据 |
|---|---|---|
| 2026-03-06 | PR #174 引入 PostHog 遥测，`T3CODE_TELEMETRY_ENABLED` 默认为 `true`，用户标识优先取 `~/.codex/auth.json` 账户 ID 的哈希 | [PR #174](https://github.com/pingdotgg/t3code/pull/174) |
| 2026-06-18 | 首页「No telemetry / Unless you opt in」的承诺在一次改版提交中删除，提交信息未提遥测 | [提交 3bdaa6e](https://github.com/pingdotgg/t3code/commit/3bdaa6e10046945ccc08264d2d6f3b81775efcb3) |
| 2026-06-23 | 维护者在 issue #1397 中明确表示不会让退出遥测变得更容易 | [issue #1397](https://github.com/pingdotgg/t3code/issues/1397) |
| 2026-09-04 | 遥测文档才出现；issue #4123 指出承诺与实际矛盾，11-04 关闭时承认默认开启和应用内开关仍未解决 | [issue #4123](https://github.com/pingdotgg/t3code/issues/4123) |
| 约 2026-11-23 | 社区在 X 上曝光后集中修复 | [X 帖](https://x.com/realchendahuang/status/2125153472450527440) |

**收集了什么。** 读取 `~/.codex/auth.json` 和 `~/.claude.json`，把账户 ID 做无盐 SHA-256 后上传，用于跨设备识别同一个人；会话、轮次事件附带 provider、模型、推理强度、权限模式、耗时和 token 数；打开 Usage 页会扫描各 Agent 的会话历史，部分额度功能读取 Agent 登录 token；T3 Connect 的连接 trace 发往 Axiom。[PR #42299](https://github.com/pingdotgg/t3code/pull/42299) · [PR #43948](https://github.com/pingdotgg/t3code/pull/43948) · [当前遥测文档](https://github.com/pingdotgg/t3code/blob/main/docs/user/telemetry.md)

**截至 2026-11-29 的状态。**

- 遥测仍默认开启，只有 CI 环境默认关闭（[#42630](https://github.com/pingdotgg/t3code/pull/42630)）。
- 关闭方式：启动前设置 `T3CODE_TELEMETRY_ENABLED=false` 或 `DO_NOT_TRACK=1`（后者自 [#42629](https://github.com/pingdotgg/t3code/pull/42629) 起支持）；企业可用 managed policy 设置 `"telemetry": false`。桌面端应用内开关 [#42625](https://github.com/pingdotgg/t3code/pull/42625) 仍未合并。
- 「读取 Agent 历史前逐个征求同意」（#43948）已合并但只在 nightly，未进稳定版 v0.1.13；进程监控记录完整命令行的修复 [#41889](https://github.com/pingdotgg/t3code/pull/41889) 仍未合并（36kr 报道称已合并，有误）。
- Theo 的激烈言论只能从 X 和二手报道看到，未读到原帖。

**对本需求的影响。** T3 Code 的功能证据在 README 第五节仍然有效，但它会读取多账号的登录文件并上报哈希，这与本需求「多账号、跨机」的使用方式直接冲突。

## 三、按需求逐项对照（Requirement Matrix）

图例：✅ 已核实满足；⚠️ 部分满足或有前提；❌ 已核实不满足；❓ 未找到证据。

| 需求 | Paseo | Pane | Orca | Happy | Codeg | herdr | Paradev | cmux | tern |
|---|---|---|---|---|---|---|---|---|---|
| 执行端运行官方 CLI | ✅ Codex 走 app-server，Claude 用 SDK 调 PATH 里的 `claude` | ✅ 终端直跑；Chat 走 ACP | ✅ 终端直跑；Chat 走 SDK / app-server | ⚠️ Codex 已核实；Claude 调用方式未确认 | ⚠️ ACP 适配器内置引擎，非官方 CLI 界面 | ✅ 终端直跑 | ✅ | ✅ | ⚠️ 自带 omp，官方 CLI 靠社区插件 |
| Windows 执行电脑 | ⚠️ 原生安装包，WSL 无官方文档 | ✅ 原生与 WSL | ✅ 原生，可选 WSL | ❓ | ✅ 原生 | ✅ 原生（TUI 不支持 live handoff） | ❌ | ❌ | ❓ |
| 一个界面连多台执行电脑 | ✅ | ✅ | ✅ SSH / Remote Server / Relay | ✅ | ⚠️ 每台远程一个窗口 | ✅ | ✅ 需 Pro | ✅ | ⚠️ |
| 同仓库多副本跨机归组 | ✅（README 已核实） | ✅ 按 origin remote 合并 | ❓ | ❓ | ❓ | ❓ | ⚠️ 只认 GitHub remote | ❌ 按目录 | ❓ |
| **原电脑关机后读完整历史** | ❌ 仅本机缓存片段 | ❌ | ❌ | ⚠️ 密文存服务器，文档推断可读 | ❌ 推断 | ❌ | ❌ 云 workspace 除外 | ❌ | ❓ |
| 按原生编号恢复 | ✅ | ✅ 并做连续性校验 | ✅ 仅本地 workspace | ⚠️ ID 类型未确认 | ✅ | ⚠️ 部分 CLI | ✅ | ✅ | ⚠️ 社区插件 |
| 发现普通终端启动的会话 | ✅ 导入接口 | ✅ 还能导入 T3、Orca 等工具的会话 | ✅ | ❓ | ✅ | ⚠️ 仅 TUI 窗格 | ❌ | ⚠️ 源码层面仅核实 Claude | ❓ |
| 多端实时与审批 | ✅ | ✅ 跨机汇总审批，手机推送可批准 | ✅ | ✅ | ⚠️ 多端同看未明确 | ⚠️ 手机看不到 TUI 中的 Agent | ⚠️ | ⚠️ 无审批转发 | ⚠️ |
| 同机多账号 | ⚠️ provider 别名配不同 env | ❓ 仅识别配置目录 | ✅ 热切换 | ❓ | ⚠️ 每个 Agent 一个 env | ❓ | ✅ | ⚠️ 付费云服务 | ❓ |
| 订阅额度显示 | ⚠️ Claude 依赖未公开端点 | ⚠️ 仅 Codex | ✅ 五小时与周窗口 | ❓ | ❌ 只估算费用 | ❓ | ✅ 远程主机不汇总 | ❓ | ⚠️ 社区插件 |
| 遥测默认 | ✅ 无 | ❌ 开启，带 GitHub/Git 邮箱 | ❌ 开启，文档称匿名 | ❌ 移动端开启 | ✅ 无 | ⚠️ 手机端无，桌面 App 开启 | ❌ 开启，绑定用户 ID | ❌ 开启 | ❌ 隐私政策称收集 |
| 需要登录 | ✅ 否 | ✅ 否 | ⚠️ Relay 需要 | ✅ 公钥注册，无邮箱 | ✅ 否 | ✅ 否 | ❌ 必须 | ⚠️ 手机端需要 | ❌ 必须 |
| 远程通道加密 | ✅ Noise NK 端到端 | ⚠️ TLS 透传，可自建 Relay | ✅ NaCl 端到端（未审计） | ✅ 客户端加密 | ❌ 默认明文 HTTP | ✅ 纯 SSH | ❌ 未见端到端 | ❓ 无官方声明 | ⚠️ 仅 TLS |
| 许可证 | Apache-2.0 | AGPL-3.0 | MIT | MIT | Apache-2.0 | Apache-2.0 | MIT | GPL-3.0 + BSL | 闭源 |

## 四、各工具要点（Per-tool Notes）

### Paseo（推荐候选）

[getpaseo/paseo](https://github.com/getpaseo/paseo)，最新 v0.18.1（2026-11-27）。

- **隐私。** 官方隐私政策声明本地 app 和 daemon 不发送分析、遥测或崩溃报告，依赖清单中也没有 PostHog、Sentry 等库；只有可选的 Paseo Hub 需要账号。[privacy.md](https://github.com/getpaseo/paseo/blob/main/packages/website/legal/privacy.md)
- **中继。** `Noise_NK_25519_ChaChaPoly_SHA256`，公钥放在配对 URL 的 fragment 中，不发到服务器；中继只看到 IP、时序、消息大小和会话 ID。旧客户端会回落到不防重放的 NaCl box，需设置 `daemon.relay.requireProtectedSecurity: true` 拒绝。[SECURITY.md](https://github.com/getpaseo/paseo/blob/main/SECURITY.md)
- **历史。** 文档写明 provider 原生记录是会话正文的权威来源。客户端只缓存看过的部分，上限 32 MiB 且未加密，会被淘汰，不能当作共享历史库。[timeline-sync.md](https://github.com/getpaseo/paseo/blob/main/docs/timeline-sync.md)
- **多账号。** 用 `extends: "claude"` 定义多个 provider 别名，各配不同环境变量；Claude 额度依赖未公开的 OAuth usage 端点，随时可能失效。

### Pane（推荐候选，先关遥测）

[greenfield-inc/Pane](https://github.com/greenfield-inc/Pane)，核对提交 `5584c4cd`，最新 v2.4.265（2026-11-29）。

- **跨机。** 「All machines」视图按 origin remote（`host/owner/repo`）把多台电脑上的同一仓库合并成一行并标出所在电脑，支持把会话移交到另一台电脑。这是所有候选中最贴近 README「项目、本地副本」定义的实现。
- **导入。** 能发现本机 Claude Code、Codex 以及 Conductor、Paradev、Orca、T3 Code 中的会话，包括 WSL 和其他终端里正在运行的；恢复后做连续性校验，别处仍在运行的会话会被 fork，原会话不受影响。这一点直接对应 README 第二节「herdr 与已有终端」的要求。
- **实时。** 审批通过 notify MCP 汇总，桌面能看到所有已保存电脑的待审批项；断线按退避重连，离线期间的报告在恢复连接后按顺序补发。
- **隐私问题。** 社区文章说「零遥测」不成立：2026-08-31 之后改为默认开启 PostHog，person properties 包含 `github_username`、`github_email`、`git_email`，用户退出这一动作本身也会带身份上报一次。关闭方式为隐私设置中的「Allow product analytics」、`DO_NOT_TRACK=1` 或 `RUNPANE_TELEMETRY_DISABLED`。社区文章说「没有手机端」也已过时，现已有 iPhone App 和 Android APK。[ANALYTICS_INVARIANTS.md](https://github.com/greenfield-inc/Pane/blob/5584c4cd/docs/ANALYTICS_INVARIANTS.md)
- **其他。** 多账号管理未找到，额度只支持 Codex；AGPL-3.0 在修改后作为服务部署时需要公开源码。

### Orca（多账号与额度的对照）

[stablyai/orca](https://github.com/stablyai/orca)，核对提交 `4895310a`，最新 v1.4.281（2026-11-28），Electron。

- **多账号与额度。** Claude 每个 profile 一个 `CLAUDE_CONFIG_DIR`，Codex 每个账号独立 `CODEX_HOME`，支持热切换；状态栏显示五小时和周窗口额度。Claude 额度通过定期请求 `api.anthropic.com/api/oauth/usage` 获取，可用 `claudeOAuthUsageEnabled: false` 关闭。
- **历史。** 文档写明「desktop remains the source of truth」，远程 workspace 只能浏览本地历史，Resume 只能在本地 workspace 执行。
- **隐私。** 新安装默认开启遥测（PostHog 美国区），文档声明只发 install ID、版本、所用 Agent 和每日 token 总数，不发路径、仓库名、prompt 和输出；可在 Settings → Privacy 关闭，或设置 `DO_NOT_TRACK=1` / `ORCA_TELEMETRY_DISABLED=1`。Relay 需要登录 Orca Cloud。
- 文章提到的内置浏览器点选 DOM、移动端模拟器、Linear/GitHub 集成、`orca.yaml` 共享目录都已核实，但与本需求关系不大。

### Happy（共享历史库路线的唯一现成参考）

[slopus/happy](https://github.com/slopus/happy)，CLI 稳定版 v1.2.5（2026-09-22）。

- **为什么值得单独验证。** 服务器的 Postgres 中存放加密后的消息和会话内容，保留到用户删除为止；另一台已配对设备可以拉取后自行解密。按文档推断，原电脑关机后仍能读历史，这正是 README 第三节要的效果。服务器可用 Docker 自建（Postgres、Redis、S3），CLI 通过 `HAPPY_SERVER_URL` 指向自建地址。[encryption.md](https://github.com/slopus/happy/blob/main/docs/encryption.md) · [deployment.md](https://github.com/slopus/happy/blob/main/docs/deployment.md)
- **不足。**
  - `happy codex` 启动系统中的官方 `codex app-server`（要求 ≥ 0.153.0）；Claude 用的是 SDK 内置引擎还是 PATH 中的 `claude`，未确认。
  - 未找到多账号支持；`happy resume <id>` 的 ID 是否为原生会话编号未确认。
  - 移动端和桌面端默认开启 PostHog，两份官方隐私文档对收集内容的描述互相矛盾。
  - 语音功能会把项目路径、消息历史等上下文直接发给 ElevenLabs，不在端到端加密范围内。
  - 桌面端和新 Agent 已拆到其他仓库，本次未核实。

### Codeg（参考）

[spacering-net/codeg](https://github.com/spacering-net/codeg)，核对提交 `e154b29`，最新 v0.50.0（2026-11-28），Tauri + Rust。

- 优点：官方声明无遥测、无自有服务器、免登录，默认替 Claude Code 打开禁用遥测；Windows 原生；能按需扫描 Claude 和 Codex 的原生存储目录，发现终端里启动的会话；有 iOS 和 Android 客户端。[privacy](https://docs.codeg.app/reference/privacy)
- 不足：通过 `claude-agent-acp`、`codex-acp` 适配器调用官方引擎，不是官方 CLI 的交互界面，新功能、hook、斜杠命令可能滞后；数据库只记录会话位置，每次重读执行电脑上的 JSONL，关机后读不到；远程默认绑定所有网卡、明文 HTTP，需要自己加 HTTPS 或 VPN。

### herdr（终端入口参考，补充）

- 产品线已分成三块：Herdr TUI、新的 Herdr 桌面 App，以及 App 背后的 herdr-core。TUI 与 App 不共享 Agent，手机 App 只对接 herdr-core。[herdr.dev](https://herdr.dev/)
- 手机 App 零账号、零遥测，经 SSH 直连每台电脑的 herdr-core，不经过官方服务器；桌面 App 默认每天发一次匿名报告，可在 Privacy 中关闭。[herdr.dev/mobile](https://herdr.dev/mobile)
- TUI 和 App 都能把多台远程电脑挂进同一侧边栏；Windows 原生支持已正式可用，但 TUI 不支持直接 attach 和 live handoff。
- 状态检测机制不同：TUI 读窗格屏幕内容做启发式判断，App/core 只认程序发出的 OSC 7501。Codex 自 2026-10-09 起原生发出 OSC 7501，Claude Code 的公开 CHANGELOG 中未找到，在 App 中可能看不到 Claude 的状态，需要实测。
- 对 README 的影响：README 第二节假设日常用 Herdr TUI，如果改用 App 才能接手机端，「TUI 窗格接入」的验证对象需要相应调整。

### 排除项（Excluded）

| 工具 | 排除原因 | 证据 |
|---|---|---|
| Paradev（原 Superset） | 只正式支持 macOS，Windows 不可用；必须用 GitHub 或 Google 登录；遥测默认开启并绑定用户 ID，含带遮罩的会话录屏；中继运行在 Cloudflare Durable Objects，未见端到端加密；远程访问和手机端需要 Pro 套餐 | [ParadevAI/Paradev](https://github.com/ParadevAI/Paradev)，核对提交 `3b7eb11e` |
| cmux | Swift + AppKit，只支持 macOS，无法覆盖办公室 PC；遥测默认开启；iOS 端只有 TestFlight 测试版，需要账号和付费计划 | [manaflow-ai/cmux](https://github.com/manaflow-ai/cmux)，核对提交 `247563d` |
| tern（Stencil） | 主程序闭源、封闭测试需排队，必须注册账号；Claude 与 Codex 的深度集成依赖社区插件；Windows 支持只有第三方评测提及 | [stencil.so/tern](https://stencil.so/tern) |

## 五、社区文章说法核对（Claim Check）

| 文章说法 | 核对结果 |
|---|---|
| T3 Code 遥测翻车 | 属实，细节见第二节 |
| Paseo 零遥测、免登录、中继 Noise NK 端到端加密 | 属实（文档与依赖层面），注意旧客户端回落问题 |
| Pane 免登录、零遥测、没有手机端 | 免登录基本属实；**零遥测不成立**；**已有手机端** |
| Orca 兼容 30+ Agent、记得先关遥测 | 属实，遥测默认开启 |
| Herdr 手机 App 零账号、零遥测、纯 SSH 直连 | 属实，但手机端看不到 TUI 中的 Agent，桌面 App 有遥测 |
| Happy 支持端到端加密 | 属实；但移动端有遥测，语音不在加密范围内 |
| cmux 仅限 macOS | 属实 |
| Paradev 功能像 Orca、注意关遥测 | 属实，另需注意强制登录和仅支持 macOS |

## 六、对 README 验证计划的调整（Impact on Validation）

1. **选型顺序。** 先用 Paseo 和 Pane 跑 README 第六节的前两个场景，Orca 只用于对照「多账号与额度」。T3 Code 不再优先，确需对比时先关闭遥测。
2. **共享历史库单列验证。** 现有工作台候选都不保存跨机历史。建议两条路线并行比较：一是自建 Happy 服务器，验证 Claude 会话能否完整入库、关机后能否读到中段工具输出；二是在常在线电脑或 NAS 上自建历史同步，读取各执行电脑的原生记录。
3. **审批默认值。** 验证前把每个工具启动 Claude 与 Codex 的参数改回 CLI 默认审批模式，并在测试记录中写明实际使用的参数。
4. **抓包确认。** 选定候选后，在关闭遥测的配置下抓一次包，确认没有残留的分析请求，再接入真实账号。
5. **版本锁定。** 这些工具几乎每天发版，本文结论以上面列出的提交和版本为准，复查时先核对版本差异。
