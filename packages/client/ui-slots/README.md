# @dsh-mini/dsh-client-ui-slots

槽位系统：共享注册表实现 + 提供 `slots` 服务的浏览器插件（对应 DSH `packages/client/ui-slots`）。

## 职责

- `src/client/store.ts`：槽位记录表实现，支持 `declare` / `register` / `inject` / `entriesOfSlot` / `subscribe` / `renderSlot`，三种槽位类型 `single` / `list` / `keyed`；
- `src/client/index.ts`：浏览器插件，等 `react` 服务就绪后创建槽位记录表，提供 `slots` 服务。

## 入口与产物

| 源码 | 产物 | 浏览器运行时地址 |
| --- | --- | --- |
| `src/index.ts` | `lib/index.js` | Host 半边（空的 `apply`，让迷你 Loader 按包名加载） |
| `src/client/index.ts` | `lib/client.js` | `/plugins/ui-slots/client.js` |
| `src/client/store.ts` | `lib/store.js` | `/shared/store.js` |

其他插件的 `lib/client.js` 里写的是 `import ... from '/shared/store.js'`，浏览器向 Host 请求这个地址，`host-webserver` 读取 `lib/store.js` 返回。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-client-ui-slots run build
```

`tsdown.config.ts` 配置了三个入口，产出 `lib/index.js`、`lib/client.js` 和 `lib/store.js`。

## 依赖

- `devDependencies`：`@dsh-mini/cordis`（`PluginScope` 类型，同时是 `peerDependencies`）、`@dsh-mini/dsh-client-ui-react`（引入 `react` 服务类型增强）、`react`（`store.ts` 里 `ReactModule` 类型）；
- `src/client/store.ts` 导出 `SlotsService`、`SlotEntry` 等槽位类型，`src/client/index.ts` 重新导出它们并用 `declare module '@dsh-mini/cordis'` 把 `slots` 服务登记到 `ServiceMap`；
- `src/client/runtime-modules.d.ts` 声明浏览器运行时地址 `/shared/store.js` 的模块类型，只供类型检查。
- 运行时依赖 `react` 服务（由 `ui-react` 提供，通过 `/assets/react.js` 加载）。

## 已知限制

- `store.ts` 直接导出到浏览器地址 `/shared/store.js` 而不是包名导出；
- `store.ts` 的声明（`lib/types/client/store.d.ts`）会随包发布，但 `exports` 没有单独导出 `./store` 子路径。
