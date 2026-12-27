# @dsh-mini/dsh-client-ui-demo-panel

示例面板「我的演示」，用来演示怎么新增一个可启停的全局面板入口。

## 职责

- `PANEL_ID = 'demo'`，同时作为 `main` 槽位的 key 和 `sidebar.panellist` 的 id；
- 页面里注册一个每秒更新计数的心跳定时器，用来观察插件停用时 `ctx.effect` 清理函数是否执行；
- `package.json` 里 `mini.toggleable: true`，允许在「插件」面板里停用/启用。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建（Host 半边是空的 `apply`，让迷你 Loader 按包名加载）；
- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-demo-panel run build
```

输出 `lib/index.js` 和 `lib/client.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`（`import type` 引入服务类型增强）；
- 运行时依赖 `slots`、`react` 服务。

## 实现要点

- 注册两次：`main`（keyed，供主区域渲染页面）+ `sidebar.panellist`（list，order 10，供侧边栏显示入口）；
- 定时器写在 `ctx.effect` 里，停用插件时自动 `clearInterval`。

## 已知限制

- 只是一个演示页面，没有真实业务；复制它即可新增自己的面板。
