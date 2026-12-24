# 15 第 8 批：插件迁移 TypeScript

前面已经把网页外壳 `src/web/boot.ts` 改成了 TypeScript，也把 `ui-demo-panel` 作为试点改成了 `client.tsx`。

这一批把**所有浏览器插件**都迁移到 TypeScript：

- 需要画界面的插件：`client.jsx` → `client.tsx`（TypeScript + JSX）
- 不需要画界面的插件：`client.js` → `client.ts`（纯 TypeScript）
- 构建脚本同时支持 `client.ts`、`client.tsx`、`client.jsx`
- 新增公共类型文件和浏览器路径模块声明

Host 端的 `host-*.mjs` 插件仍然是普通 JavaScript，不在这一批范围内。

---

## 一、迁移后的文件对应关系

| 插件 | 迁移前 | 迁移后 | 是否有界面 | 构建产物 |
| --- | --- | --- | --- | --- |
| `ui-demo-panel` | `client.tsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-demo-a-panel` | `client.jsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-layout` | `client.jsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-plugin-manager` | `client.jsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-renderer` | `client.jsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-sidebar` | `client.jsx` | `client.tsx` | 是 | `lib/client.js` |
| `ui-react` | `client.js` | `client.ts` | 否 | `lib/client.js` |
| `ui-slots` | `client.js` | `client.ts` | 否 | `lib/client.js` |

所有浏览器插件的 `plugin.json` 里，`entry` 现在都统一写成：

```json
{
  "dsh": { "client": { "platform": "web", "entry": "lib/client.js" } }
}
```

浏览器请求的地址仍然是 `/plugins/<id>/client.js`，Host 根据 `entry` 找到磁盘上的 `lib/client.js` 返回给浏览器。

---

## 二、构建脚本的变化

`scripts/build-plugins.mjs` 的扫描顺序改为：

```js
const SOURCE_FILES = ['client.tsx', 'client.ts', 'client.jsx']
```

有 `client.ts` 或 `client.tsx` 就找得到，老的 `client.jsx` 也继续兼容。esbuild 的处理方式：

- `.ts`：去掉 TypeScript 类型
- `.tsx` / `.jsx`：去掉类型并把 JSX 转成 `React.createElement(...)`

输出位置不变，仍然是每个插件的 `lib/client.js`。`npm run build:plugins` 的输出现在类似：

```text
[build-plugins] ui-demo-a-panel: client.tsx -> lib/client.js
[build-plugins] ui-layout: client.tsx -> lib/client.js
[build-plugins] ui-react: client.ts -> lib/client.js
[build-plugins] ui-slots: client.ts -> lib/client.js
```

类型检查仍然由 `npm run typecheck` 负责；esbuild 只负责转译，不检查类型。

---

## 三、`src/shared/plugin-types.ts` 是干什么的

这个文件里只有 `interface` 和 `type`，**没有任何运行时逻辑**：

- `PluginContext`：插件 `apply(ctx)` 能调用的方法
- `SlotsService`：`slots` 服务的方法
- `ReactService`：`react` 服务的结构
- `LayoutService`：`layout` 服务的方法
- `PluginControlService`、`PluginInfo`：插件启停服务的类型
- `SlotKind`、`SlotRegisterOptions`、`SlotEntry`：槽位相关类型

插件里这样使用：

```ts
import type { PluginContext } from '../../shared/plugin-types.js'

export function apply(ctx: PluginContext) {
  const slots = ctx.get('slots')
  const { React } = ctx.get('react')
}
```

注意这里是 `import type`，表示只要类型。esbuild 构建时会**把这一整行删掉**，所以所有 `lib/client.js` 和 `dist/` 里都不会出现 `plugin-types`。

它不会生成 `plugin-types.js`，因为：

- `tsc --noEmit` 只检查类型，不输出文件
- `src/shared/plugin-types.ts` 没有进入 esbuild 的构建入口
- 运行时真正存在的是 `src/shared/context.js` 和 `src/shared/slots.js`

---

## 四、为什么 `.ts` 文件里 import 的路径写 `.js`

插件里会看到这种写法：

```ts
import type { PluginContext } from '../../shared/plugin-types.js'
```

实际文件是 `plugin-types.ts`，为什么路径写 `.js`？

因为 TypeScript 的 import 路径按**编译后的文件**来写：

1. `.ts` 源码编译后会变成 `.js`
2. 运行时加载的也是 `.js`
3. 所以 import 路径统一写 `.js`

TypeScript 在 `"moduleResolution": "Bundler"` 下，看到 `plugin-types.js` 会自动去磁盘找 `plugin-types.ts`，类型检查能通过。

如果直接写 `.ts` 后缀，TypeScript 会要求开启 `allowImportingTsExtensions`；而且在真正编译输出时也要改写路径，所以项目统一按 `.js` 写。

---

## 五、`src/shared/asset-modules.d.ts` 是干什么的

有两个插件在源码里 import 的是**浏览器运行时地址**，以 `/` 开头：

```ts
// ui-react/client.ts
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'

// ui-slots/client.ts
import { createSlotRegistry } from '/shared/slots.js'
```

这些地址在浏览器里对应：

- `/assets/react.js` ← Vite 构建出的 `dist/assets/react.js`
- `/shared/slots.js` ← Host 直接从 `src/shared/slots.js` 读取并返回

但 TypeScript 不知道 `/` 开头的是浏览器地址，会报错：

```text
error TS2307: Cannot find module '/assets/react.js'
error TS2307: Cannot find module '/shared/slots.js'
```

所以新增 `src/shared/asset-modules.d.ts` 来补充声明：

```ts
declare module '*/assets/react.js' {
  export const React: typeof import('react')
  export const ReactDOMClient: typeof import('react-dom/client')
  export const JsxRuntime: unknown
}

declare module '*/shared/slots.js' {
  import type { SlotsService } from './plugin-types.js'
  export function createSlotRegistry(React: unknown): SlotsService
}
```

这里用 `*/assets/react.js` 这样的通配写法，是为了匹配以 `/` 开头的模块地址。

### 它什么时候被用到

`asset-modules.d.ts` 没有任何地方显式 `import`，它靠 `tsconfig.json` 的 `include` 自动加载：

```json
"include": [
  "src/web/**/*.ts",
  "src/plugins/**/*.ts",
  "src/plugins/**/*.tsx",
  "src/shared/**/*.ts"
]
```

`src/shared/asset-modules.d.ts` 匹配 `src/shared/**/*.ts`，所以每次执行：

```bash
npm run typecheck
```

也就是 `tsc --noEmit` 时，TypeScript 会把它一起读进来，用它来检查 `ui-react/client.ts` 和 `ui-slots/client.ts` 的 import。

可以用这个命令确认它确实被 TypeScript 加载：

```bash
npx tsc --noEmit --listFiles | grep asset-modules
```

除了 `npm run typecheck`，编辑器的 TypeScript 语言服务也使用它提供自动补全、悬停提示和报错红线。

它**不会**被以下流程使用：

| 流程 | 是否使用 `asset-modules.d.ts` | 原因 |
| --- | --- | --- |
| `npm run typecheck`（`tsc --noEmit`） | 是 | TypeScript 读取声明做类型检查 |
| 编辑器 TS 语言服务 | 是 | 提供提示和红线 |
| `npm run build:plugins`（esbuild） | 否 | esbuild 只转译源码，不读 `.d.ts` |
| `npm run build:web`（Vite） | 否 | 外壳打包不涉及插件源码 |
| 浏览器运行 | 否 | 浏览器只加载构建后的 `.js` |

删掉它不会影响页面运行，只会让 `npm run typecheck` 报上面那两个“找不到模块”的错误。

---

## 六、涉及的其他改动

- `tsconfig.json` 开启 `"jsx": "react"`，检查范围包含 `src/plugins/**/*.ts`、`src/plugins/**/*.tsx`、`src/shared/**/*.ts`
- `package.json` 增加开发依赖 `@types/react`、`@types/react-dom`
- 各个插件补充了类型：`apply(ctx: PluginContext)`、组件 props、`layout` 服务、`pluginControl` 服务等
- `ui-react`、`ui-slots` 的 `plugin.json` 中 `entry` 改为 `lib/client.js`
- 顺手删除了已经没有任何引用的 `src/shared/dom.js`（早期没有 React 时手写 DOM 的工具）
- README、ARCHITECTURE 和插件注释中的路径说明同步更新

---

## 七、验证方式

```bash
npm run build:plugins   # 8 个浏览器插件都输出 lib/client.js
npm run typecheck       # 类型检查通过
npm run build:web       # 网页外壳构建通过
```

构建产物可以用下面的命令做语法检查：

```bash
for f in src/plugins/ui-*/lib/client.js; do node --check "$f"; done
```

---

## 八、本批的边界

| 部分 | 当前状态 |
| --- | --- |
| 浏览器插件源码 | 全部是 TypeScript（`client.ts` / `client.tsx`） |
| 浏览器插件产物 | 全部由 esbuild 输出到 `lib/client.js` |
| `src/shared/context.js`、`slots.js` | 仍然是普通 JS，由 Host 原样返回 |
| `src/shared/plugin-types.ts` | 只有类型，不生成 JS |
| `src/shared/asset-modules.d.ts` | 只有声明，只用于类型检查 |
| Host 插件 `host-*.mjs` | 仍然是普通 JavaScript |
| 模块表 `__ModuleLoader__` | 尚未引入，插件仍然从 `ctx.get('react')` 取 React |

下一步可以考虑：

- 把 Host 插件也改成 TypeScript（需要给 Host 增加构建或运行时 TS 支持）
- 把 `src/shared/context.js`、`slots.js` 迁移到 TypeScript 并加入公共构建
- 引入模块表，让插件可以写 `import React from 'react'`
