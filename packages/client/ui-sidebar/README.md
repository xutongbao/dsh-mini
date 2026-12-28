# @dsh-mini/dsh-client-ui-sidebar

左侧导航栏插件（对应 DSH `packages/client/ui-sidebar` 的精简版）。

## 职责

- 声明 `sidebar.panellist` 槽位（`list` 类型，按 `order` 从小到大排序）；
- `ui-sidebar` 自己不画入口，只读取 `sidebar.panellist` 里的数据，统一渲染成左侧按钮；
- 点击按钮时调用 `layout.selectPanel(id)` 切换主区域页面，并高亮当前选中项。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-sidebar run build
```

输出 `lib/index.js` 和 `lib/client.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`、`@dsh-mini/dsh-client-ui-layout`（`import type` 引入服务类型增强）；
- 依赖写法：`@dsh-mini/cordis` 用 `workspace:~`，其他 `@dsh-mini/dsh-*` 包用 `workspace:*`，和 DSH 一样按 dsh 系列 / vendor 系列区分（见 [doc/37-pnpm-workspace协议新手教程.md](../../../doc/37-pnpm-workspace协议新手教程.md)）；
- 运行时依赖 `slots`、`layout`、`react` 服务。

## 已知限制

- 只渲染一级入口列表，没有分组、折叠、拖拽排序等能力。
