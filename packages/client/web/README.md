# @dsh-mini/dsh-client-web

浏览器网页外壳源码包（对应 DSH `packages/client/web`）。

## 职责

- `src/boot.ts`：浏览器启动内核。读取 `window.__DSH_BOOT__`，动态加载每个插件的 `client.js`，等 `uiRenderer` 服务就绪后挂载页面；同时提供 `pluginControl`（启停插件）和 `appRuntime`（热替换队列）两个服务。
- `src/base.css`：页面基础样式。
- `src/asset-modules.d.ts`：声明浏览器运行时地址 `/assets/react.js`、`/shared/store.js` 对应的模块类型，只供类型检查使用。

## 入口与产物

本包没有自己的 `lib/` 产物，源码由 `apps/web` 的 Vite 构建消费：

| 源码 | 构建产物 |
| --- | --- |
| `src/boot.ts` | `apps/web/dist/assets/index-<hash>.js` |
| `src/base.css` | `apps/web/dist/assets/index-<hash>.css` |

## 单独构建

没有独立的 `build` 脚本；由网页外壳工程统一构建：

```bash
pnpm --filter @dsh-mini/dsh-web-frontend run build
# 或根目录：pnpm run build:web
```

## 依赖

- `@dsh-mini/cordis`：`peerDependencies` + `devDependencies`（运行时会 import `createContext`）；
- `@dsh-mini/dsh-plugin-types`：`devDependencies`（只用类型）。

## 已知限制

- 页面是通过 `apps/web/index.html` 的相对路径直接引用本包源码的，没有按包名导入；
- 需要 `window.__DSH_BOOT__` 已由 Host 注入，否则启动会直接报错。
