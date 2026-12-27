# @dsh-mini/dsh-client-ui-plugin-manager

「插件」管理面板（对应 DSH `packages/client/ui-plugin-manager` 的精简版）。

## 职责

- 往 `main` 槽位注册 `plugins` 页面，往 `sidebar.panellist` 注册 `order: 0` 的「插件」入口；
- 通过 `pluginControl` 服务读取可启停插件列表（`mini.toggleable: true` 的插件），并执行停用/启用；
- 基础插件不能停用，因此不会出现在列表里。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-plugin-manager run build
```

输出 `lib/index.js` 和 `lib/client.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`、`@dsh-mini/dsh-client-web`（`services` 子路径提供 `PluginInfo` 和 `pluginControl` 类型）；
- 运行时依赖 `slots`、`pluginControl`、`react` 服务。

## 已知限制

- 只能启停已加载的插件，不能安装/卸载 npm 包；插件状态变化需要刷新页面才会重新整理浏览器名单。
