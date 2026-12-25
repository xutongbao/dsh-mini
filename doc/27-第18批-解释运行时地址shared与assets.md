# 27 - 第 18 批：解释 `/shared/store.js` 和 `/assets/react.js` 这类「运行时地址」

## 新手的困惑

看 `packages/client/ui-slots/src/client/index.ts` 时，会看到：

```ts
import { createSlotRegistry } from '/shared/store.js'
```

注解里还写着「具体实现都在 `/shared/store.js` 里」。可去磁盘上找，根本没有 `shared/` 这个目录，也没有 `store.js` 这个文件。

同样，`packages/client/ui-react/src/client/index.ts` 里有：

```ts
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'
```

磁盘上也没有 `assets/` 目录。

## 关键区分：磁盘路径 vs 浏览器运行时地址

以 `/` 开头的 import 在这里**不是磁盘路径**，而是浏览器运行时向 Host 请求的 URL：

| import 里写的 | 浏览器实际请求的地址 | 服务器去哪里读文件 |
| --- | --- | --- |
| `/shared/store.js` | `http://127.0.0.1:3100/shared/store.js` | `packages/client/ui-slots/lib/store.js` |
| `/assets/react.js` | `http://127.0.0.1:3100/assets/react.js` | `apps/web/dist/assets/react.js` |

这些磁盘文件都在构建产物目录（`lib/`、`apps/web/dist/`）里，而且是 `npm run build:plugins` / `npm run build:web` / `npm start` 时自动生成的，所以刚 clone 下来时也看不到。

## `/shared/store.js` 的完整链路

1. **源码**：`packages/client/ui-slots/src/client/store.ts`，里面是 `createSlotRegistry` 的实现。
2. **构建**：`npm run build:plugins`（tsdown）去掉 TypeScript 类型，生成：
   ```
   packages/client/ui-slots/lib/store.js
   ```
   `tsdown.config.ts` 里对 ui-slots 额外生成了一份 `store` 入口配置，就是为它准备的。
3. **插件入口编译**：同一目录下的 `src/client/index.ts` 被 tsdown 编译成 `lib/client.js`。
   tsdown 使用 `unbundle: true`，并把 `/assets/*`、`/shared/*` 标记为外部依赖，所以产物里保留了：
   ```js
   import { createSlotRegistry } from "/shared/store.js";
   ```
4. **Host 提供 URL**：浏览器请求 `GET /shared/store.js` 时，`host-webserver` 的「情况 3：`/assets/*` 和 `/shared/*`」会从 `packages/client/ui-slots/lib` 读取文件返回：
   ```ts
   const base = folder === 'assets'
     ? join(rootDir, 'apps/web/dist/assets')
     : join(rootDir, 'packages/client/ui-slots/lib')
   ```
5. **浏览器加载**：浏览器先加载 `/plugins/ui-slots/client.js`，执行里面的 `import '/shared/store.js'`，再向 Host 请求这个地址，拿到 `createSlotRegistry`。

所以磁盘上没有 `/shared` 目录完全正常：`/shared/store.js` 是 **Host 的一个 HTTP 路由**，它的背后是构建产物 `packages/client/ui-slots/lib/store.js`，再背后才是源码 `store.ts`。

## `/assets/react.js` 的完整链路

1. **源码**：`packages/client/ui-react/src/react-entry.ts`，导出 `React`、`ReactDOMClient`、`JsxRuntime`。
2. **构建**：`npm run build:web`（Vite）把它打包成固定文件名：
   ```
   apps/web/dist/assets/react.js
   ```
   `apps/web/vite.config.ts` 里把入口 `react` 的输出文件名固定成 `assets/react.js`，因为插件代码里写死了这个 URL。
3. **Host 提供 URL**：`host-webserver` 从 `apps/web/dist/assets` 读取它返回。
4. **浏览器加载**：`ui-react` 插件的 `lib/client.js` 里保留 `import ... from '/assets/react.js'`，浏览器按 URL 请求它。

## TypeScript 为什么能通过？

TypeScript 默认会把 `import '/shared/store.js'` 当成磁盘绝对路径，找不到就报错。所以 `packages/client/web/src/asset-modules.d.ts` 用 `declare module` 声明了这两个「运行时 URL 模块」导出了什么：

```ts
declare module '*/shared/store.js' {
  import type { SlotsService } from '../../../util/plugin-types/src/index.ts'
  export function createSlotRegistry(React: unknown): SlotsService
}

declare module '*/assets/react.js' {
  export const React: typeof import('react')
  export const ReactDOMClient: typeof import('react-dom/client')
  export const JsxRuntime: unknown
}
```

这些声明只在 `npm run typecheck` 时生效，不会出现在浏览器加载的 JS 里。

## 这次补充注释的位置

- `packages/client/ui-slots/src/client/index.ts`：文件头部说明 `/shared/store.js` 是运行时地址、完整链路、为什么拆成 `index.ts` + `store.ts`；import 上加了一行提示；
- `packages/client/ui-react/src/client/index.ts`：同样说明 `/assets/react.js` 从源码到 URL 的链路；
- `packages/client/ui-slots/src/client/store.ts`：头部说明自己就是 `/shared/store.js` 对应的源码；
- `packages/host/webserver/src/index.ts`：「情况 3」里列出每个 URL 映射到的磁盘构建产物；
- `packages/client/web/src/asset-modules.d.ts`：说明这两个运行时地址对应磁盘哪里、为什么需要模块声明；
- `tsdown.config.ts`：说明为什么 `/assets/*`、`/shared/*` 被标记为外部依赖，以及 `store.ts` 为什么额外编译成 `lib/store.js`。
