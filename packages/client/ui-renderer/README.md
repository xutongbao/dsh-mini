# @dsh-mini/dsh-client-ui-renderer

槽位渲染器：把 `root` 槽位真正挂载到页面 `#root`（对应 DSH `packages/client/ui-renderer`）。

## 职责

- 等 `slots`、`react` 服务就绪后，读取 `root` 槽位里的组件；
- 提供 `uiRenderer` 服务，`boot.ts` 在所有插件加载后调用 `uiRenderer.mount()`，用 `ReactDOMClient.createRoot(container).render(...)` 渲染；
- 整个页面只有这一个挂载入口，其他界面都是槽位里的组件。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建（TS + JSX 经 tsdown 转换）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-renderer run build
```

输出 `lib/index.js` 和 `lib/client.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`（`import type` 引入服务类型增强）；
- 运行时依赖 `slots`、`react` 服务，分别在 `ui-slots`、`ui-react` 中提供。

## 已知限制

- 只支持一个 React 根容器（`#root`），没有 DSH 的多渲染面、错误边界和异步加载状态。
