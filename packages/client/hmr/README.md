# @dsh-mini/dsh-client-hmr

开发期的插件级热替换插件（对应 DSH 的 `packages/client/hmr`）。一个包同时拥有 Host 半边和浏览器半边。

## 职责

1. **Host 半边**（`src/index.ts`）：监听浏览器插件的 `lib/client.js` 文件变化，变化后计算版本号，通过 SSE 地址 `/__hmr` 推送给浏览器。
2. **浏览器半边**（`src/client/index.ts`）：连接 `/__hmr`，收到 `rebuilt` 消息后调用 `appRuntime` 服务，把热替换任务排进启动队列。

## 入口与产物

| 入口 | 路径 | 说明 |
| --- | --- | --- |
| `main` / `exports["."]` | `lib/index.js` | Host 半边，由 `src/index.ts` 构建 |
| `exports["./client"]` | `lib/client.js` | 浏览器半边，由 `src/client/index.ts` 构建 |
| `dsh.client.platform` | `web` | 声明为浏览器插件 |

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-hmr run build
```

输出 `lib/index.js` 和 `lib/client.js`（包里的 `tsdown.config.ts` 同时配置了两个入口）。

## 依赖

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`（只用到 `PluginScope` 类型）；
- `@dsh-mini/dsh-client-web`：`devDependencies`（`workspace:*`，浏览器半边 `import type` 它的 `/services` 子路径，拿到 `appRuntime` 服务类型）；
- Node 内置模块：`node:crypto`、`node:fs`、`node:http`、`node:path`。

## 实现要点

- Host 半边 `inject = ['browserManifest', 'webServer']`：从浏览器名单拿到每个插件的文件绝对路径，用 `fs.watch` 监听，通过 webserver 注册 `/__hmr` SSE 路由；
- 浏览器半边 `inject = ['appRuntime']`：用 `EventSource` 连接 SSE，收到消息交给 `boot.ts` 的队列；
- 只监听已有的插件文件；新增/删除插件、修改 YAML 或 `package.json` 仍需重启 Host。

## 已知限制

- mini 用 `fs.watch` 直接监听，没有 DSH 的 stat 轮询（网络盘兼容）；
- 传输用 SSE，DSH 用的是 Remote 流式调用。
