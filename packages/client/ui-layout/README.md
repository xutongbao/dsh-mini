# @dsh-mini/dsh-client-ui-layout

页面整体外框与槽位声明（对应 DSH `packages/client/ui-layout` 的精简版）。

## 职责

1. 声明三个基础槽位：`root`（single）、`sidebar`（single）、`main`（keyed）；
2. 提供 `layout` 服务：`selectPanel(id)` 切换主区域页面，`getActive()` / `subscribe(fn)` 读取和监听当前选中项；
3. 往 `root` 槽位注册 `AppFrame`（左栏 + 主区域），`AppFrame` 内部用 `renderSlot('sidebar')`、`renderSlot('main')` 继续渲染子槽位；
4. 往 `main` 槽位注册一个默认页面，避免没有面板时空白。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-layout run build
```

输出 `lib/index.js` 和 `lib/client.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`（`SlotsService` 类型和模块增强）；
- 运行时依赖 `slots`、`react` 服务。

## 已知限制

- 只有两栏布局（侧边栏 + 主区域），没有 DSH 的 DockKit 多面板停靠布局。
