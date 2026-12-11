# 部署、发布与验证（Deployment, Release and Verification）

## 原生和容器进程（Runtime Modes）

原生网关默认监听 `127.0.0.1:3425`。容器镜像以 `nonroot` 用户运行，把用户目录、配置、缓存和状态安排到 `/config` 卷下，设置 `MAGPIE_ADDR=0.0.0.0:3425`，默认执行 `/magpie serve` 并用 `/magpie healthcheck` 检查健康情况。容器内绑定所有接口与主机实际发布哪些端口是两个独立设置。[原生地址](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L49-L51) [容器环境与启动](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/Dockerfile#L64-L93)

## 源码标签到发布附件（Release Pipeline）

1. 源码仓库工作流确定版本和 Git 引用，向 `yetone/magpie-releases` 发送携带版本的 `repository_dispatch`。主仓库能证明委派给谁和传了什么。[发布触发](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/release.yml#L3-L19) [事件载荷](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/release.yml#L49-L65)
2. 镜像任务轮询独立发布仓库。这个版本把附件数量门槛设为 17，低于门槛继续等候，超时终止。[附件门槛](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/release.yml#L115-L141)
3. 镜像任务补传已有发布的附件并更新状态，或新建发布，再读回主仓库的附件数作校验。主仓库 CI 单独为 Linux、Windows、macOS 设置测试矩阵，Linux 有独立 race 分组。工作流定义表明有哪些检查，本次未核验远端每个作业的运行结果。[镜像发布](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/release.yml#L163-L177) [测试矩阵](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/.github/workflows/test.yml#L26-L54)

## 本机证据（Local Verification）

在本地 `v0.1.6164` 源码目录执行以下命令。两组测试均离线运行，未启动服务或加载用户会话。

```sh
GOTOOLCHAIN=local GO111MODULE=off GOPROXY=off go test -v -count=1 ./internal/dayzone
node --test site/docker-tags.test.mjs
```

| 测试 | 结果 | 核验内容 |
| --- | --- | --- |
| `TestDayStartsAtTheHour`、`TestNoShiftIsTheZoneItself` | 2 项通过 | 前者在五个时区按不同起始小时检查日界，后者检查越界小时沿用原时区。这里用本机 Go 1.24.3 单独测试仅依赖标准库的包。项目整仓要求的 Go 版本见 `go.mod`。[日界用例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/dayzone/dayzone_test.go#L17-L48) [越界用例](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/dayzone/dayzone_test.go#L50-L60) [整仓版本](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/go.mod#L1-L5) |
| `site/docker-tags.test.mjs` | 4 项通过 | 核对镜像标注源仓库、各语言版本标签一致、文档所列标签都有工作流写入、`daily` 依发布频道重新标记已有镜像。测试读取仓库文件，无需构建或拉取镜像。[四项断言](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/site/docker-tags.test.mjs#L25-L53) |

其余专题的测试引用均以“上游断言”解读。真实订阅登录、模型请求转发、整仓编译、签名制品、桌面交互、Docker 部署与跨机冲突恢复均未在本机演练，因而没有相应的运行结果。

[返回研究索引](../README.md)
