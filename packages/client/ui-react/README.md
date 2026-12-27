# @dsh-mini/dsh-client-ui-react

提供共享 React 的浏览器插件（对应 DSH `packages/client/ui-react`）。

## 职责

- 通过 `ctx.provide('react', { React, ReactDOMClient, JsxRuntime })` 把同一份 React 提供给所有界面插件；
- 其他插件通过 `export const inject = ['react']` 等待这个服务。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.ts` 构建，内容很薄：import `/assets/react.js` 后提供 `react` 服务；
- 共享 React 本体是另一个运行时产物：`/assets/react.js`，由 **apps/web 的 Vite** 从本包的 `src/react-entry.ts` 打包到 `apps/web/dist/assets/react.js`（固定文件名）。`lib/client.js` 里写的是浏览器运行时地址，不是磁盘路径。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-react run build
```

产出 `lib/index.js` 和 `lib/client.js`。需要连同 `/assets/react.js` 一起更新时，请运行：

```bash
pnpm run build:plugins && pnpm run build:web
```

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`react`、`react-dom`（`react-entry.ts` 打包和 `ReactService` 类型用）；
- `src/client/index.ts` 导出 `ReactService`，并用 `declare module '@dsh-mini/cordis'` 把 `react` 服务登记到 `ServiceMap`；
- `src/runtime-modules.d.ts` 声明浏览器运行时地址 `/assets/react.js` 的模块类型，只供类型检查。

## 已知限制

- 还没有 DSH 的浏览器运行时模块表，靠 Vite 打一份固定文件名 `/assets/react.js` 共享；
- 单包 `build` 不构建 `react-entry.ts`，它归 `apps/web` 的 Vite 构建。
