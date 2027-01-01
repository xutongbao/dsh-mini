# @dsh-mini/dsh-client-web

浏览器网页外壳源码包（对应 DSH `packages/client/web`）。

## 职责

- `src/boot.ts`：浏览器启动内核。读取 `window.__DSH_BOOT__`，动态加载每个插件的 `client.js`，等 `uiRenderer` 服务就绪后挂载页面；同时提供 `pluginControl`（启停插件）和 `appRuntime`（热替换队列）两个服务。
- `src/base.css`：页面基础样式。
- `src/services.ts`：`pluginControl`、`appRuntime` 两个服务的类型定义，并用 `declare module '@dsh-mini/cordis'` 登记到 `ServiceMap`（纯类型，没有运行时代码）。

## 入口与产物

页面外壳源码由 `apps/web` 的 Vite 构建消费；`services.ts` 只生成类型声明：

| 源码 | 构建产物 |
| --- | --- |
| `src/boot.ts` | `apps/web/dist/assets/index-<hash>.js` |
| `src/base.css` | `apps/web/dist/assets/index-<hash>.css` |
| `src/services.ts` | `lib/types/services.d.ts`（只含类型） |

## `./services` 子路径导出

`package.json` 的 `exports["./services"]` 只声明了 `types` 条件：

```json
"./services": {
  "types": "./lib/types/services.d.ts"
}
```

因为 `services.ts` 只有接口和 `declare module` 类型增强，没有任何运行时代码，所以不提供 `default` 运行时入口；使用方只能用 `import type` 引入类型（例如 `import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'`）。如果把 `default` 指向 `src/services.ts`，打包发布后普通 Node 无法直接执行 `.ts` 源文件。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-web run build   # 只生成 services 的类型声明
pnpm --filter @dsh-mini/dsh-web-frontend run build # 网页外壳
# 或根目录：pnpm run build:web
```

## 依赖

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`（运行时会 import `createContext`）；
- `@dsh-mini/dsh-client-ui-renderer`：`devDependencies`（`boot.ts` 里 `import type` 它的 `/client`，拿到 `uiRenderer` 服务类型）。

## 已知限制

- 页面是通过 `apps/web/index.html` 的相对路径直接引用本包源码的，没有按包名导入；
- 需要 `window.__DSH_BOOT__` 已由 Host 注入，否则启动会直接报错。
