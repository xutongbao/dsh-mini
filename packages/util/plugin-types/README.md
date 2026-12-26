# @dsh-mini/dsh-plugin-types

Host 与浏览器共用的插件 TypeScript 类型定义（纯类型包）。

## 职责

集中声明插件实际会用到的接口，给各包提供类型检查：

- `ReactService`：`ui-react` 提供的 `react` 服务；
- `SlotsService`、`SlotKind`、`SlotRegisterOptions`、`SlotEntry`：`ui-slots` 提供的槽位服务；
- `LayoutService`：`ui-layout` 提供的布局服务；
- `PluginInfo`、`PluginControlService`：插件管理相关的服务；
- `AppRuntimeService`：浏览器启动内核 `appRuntime` 服务；
- `PluginContext`：插件 `apply(ctx)` 拿到的上下文类型。

## 入口与产物

- 没有运行时代码，构建只产出类型声明 `lib/types/index.d.ts`（由 `tsc -b tsconfig.types.json` 生成）；
- `types` 和 `exports["."].types` 指向 `lib/types/index.d.ts`，`exports["."].default` 指向 `src/index.ts`；`files` 包含 `lib/types/**/*.d.ts` 和 `src`；
- 其他包在 `dependencies` 里声明 `"@dsh-mini/dsh-plugin-types": "workspace:*"`，用 `import type` 引入。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-plugin-types run build
```

只执行 `tsc -b tsconfig.types.json`，生成 `lib/types/index.d.ts`。整仓类型检查仍用 `pnpm run typecheck`。

## 依赖

- `dependencies` 里有 `@types/react`、`@types/react-dom`，因为声明文件里引用了 `react`、`react-dom/client` 的类型；
- 不依赖任何工作区包（最底层，避免循环依赖）。

## 已知限制

- 不包含实现，只描述 service 的形状；
- 没有运行时代码，不能作为运行时模块 import。
