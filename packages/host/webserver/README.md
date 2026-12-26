# @dsh-mini/dsh-host-webserver

Host 侧本地 HTTP 服务（对应 DSH `packages/host/webserver` 的精简版）。

## 职责

1. `GET /`：读取 `apps/web/dist/index.html`，替换标题占位符和 `<!-- BOOT_DATA -->`（写入 `window.__DSH_BOOT__` 浏览器插件名单）；
2. `GET /assets/*`：返回 Vite 构建出的网页外壳资源（`apps/web/dist/assets/`，包括 `react.js`）；
3. `GET /plugins/<id>/client.js`：按浏览器名单里的文件路径读取插件产物并返回；
4. `GET /shared/*`：读取 `packages/client/ui-slots/lib/*`（主要是 `store.js`）；
5. 响应带 `cache-control: no-store`，方便开发时修改即生效。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-host-webserver run build
```

## 依赖

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`（只用到 `PluginScope` 类型）；
- Node 内置模块：`node:http`、`node:fs/promises`、`node:path`。

## 实现要点

- `inject = ['browserManifest']`，等 `client-modules` 提供名单后才启动；
- 端口和标题来自插件行 `config`（`port` 默认 3100，`title` 默认 `默认标题`）；
- 路由通过 `webServer` 服务注册，`client-hmr` 也借它注册 `/__hmr`。

## 已知限制

- 没有鉴权、HTTPS、压缩、范围请求等生产特性；
- 依赖 `apps/web/dist` 和插件 `lib/` 已构建（由 `pnpm start` / `pnpm run dev` 保证）。
