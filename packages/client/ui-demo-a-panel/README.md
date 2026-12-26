# @dsh-mini/dsh-client-ui-demo-a-panel

第二个示例面板「我的演示a」，结构复制自 `ui-demo-panel`。

## 职责

- `PANEL_ID = 'demo-a'`，往 `main` 注册页面、往 `sidebar.panellist` 注册入口（`order: 20`）；
- `package.json` 里 `mini.toggleable: true`，可在「插件」面板启停；
- 演示如何在停用插件时清理 `ctx.effect` 登记的定时器和槽位注册。

## 入口与产物

- `exports["./client"]` → `lib/client.js`，由 `src/client/index.tsx` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-demo-a-panel run build
```

## 依赖

- `dependencies`：`@dsh-mini/dsh-plugin-types`（类型）；
- 运行时依赖 `slots`、`react` 服务。

## 已知限制

- 纯演示面板，仅用于对照学习。
