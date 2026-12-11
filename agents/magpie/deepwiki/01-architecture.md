# 架构与进程入口（Architecture and Entry Points）

## 从哪个入口开始（Entrypoint）

`main.go` 导入内置插件集合，把第三方声明嵌入可执行文件，再交给 `cli.Main` 分派。`tui`、`web`、`app` 和 `serve` 共用这条入口。界面负责配置和查看，接受模型请求的是 HTTP handler。只看桌面窗口的启动代码会错过请求真正经过的路径。[主程序](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/main.go#L8-L27) [界面分派](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/cli/main.go#L728-L742) [服务分派](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/cli/main.go#L805-L815) [HTTP 分派](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L1435-L1454)

```mermaid
flowchart LR
  A[编程 Agent] --> B[本地 HTTP 网关]
  C[CLI 或图形界面] --> D[账号与路由配置]
  D --> E[生成候选]
  B --> E
  E --> F[上游接口与模型]
  F --> B
  B --> A
```

## 一次模型请求（Request Path）

1. 原生默认地址为 `127.0.0.1:3425`，可由设置或 `MAGPIE_ADDR` 改写。Chat Completions、Responses 和 Anthropic Messages 有各自的入口，部分路径同时接受带和不带 `/v1` 的形式。[地址](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L49-L60) [协议入口](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L1435-L1454)
2. 网关以已选提供方、模型和入站协议生成候选，收集按 key 排序的尝试项和被排除的原因。单凭客户端写出的模型名，无法判断哪一个账号实际接单。[候选构建](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/fallback.go#L612-L652)
3. 在协议转换分支，若候选协议为空，先查模型指定的 API，再查提供方支持的 API。上游没有可用端点会得到 502。有协议时，转交 `translate` 处理。[协议决策](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/gateway/gateway.go#L7947-L7969)

## 第二个进程启动时（Port Contention）

普通 `serve` 会等待端口释放。另一份 Magpie 或其他程序占用端口时，等待循环先检查当前持有者，再按间隔重查。上游解释了这个顺序的原因。桌面程序与受系统监督的后台服务并存时，若每次先启动插件、获取模型，再因绑定失败退出，就会反复占用登录锁和写日志。[等待实现与原因](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/cli/serve_wait.go#L34-L68) [上游端口测试](https://github.com/yetone/magpie/blob/7f48f0ea8da615e18650952f1b26315f767cc2a9/internal/cli/serve_wait_test.go#L18-L59)

[返回研究索引](../README.md) · [继续阅读上游账号](02-accounts.md)
