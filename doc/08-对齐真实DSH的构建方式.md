# 对齐真实 DSH 的构建方式：React 19 + TSX + tsdown + Vite + 共享模块表

> 上一篇 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 里，dsh-mini 为了不引入打包工具，用了 React 18 UMD + 手写 `h(...)`。
> 但真实 DeepSeek Harness（DSH）并不是这么做的：
>
> - 它写的是 TypeScript + TSX；
> - 每个浏览器插件用 **tsdown（底层 Rolldown）** 打包成调用 `window.__ModuleLoader__.load(...)` 的闭包工厂；
> - React 19 不重复打进每个插件，而是由 `ui-react` 插件放进**共享模块表**；
> - Web 外壳用 **Vite** 构建。
>
> 这篇记录 dsh-mini 从「React 18 UMD 无构建」升级为「和真实 DSH 一样的做法」的完整改造。

---

## 一、改造前后对比

| 方面 | 改造前（doc 07） | 改造后（当前） | 真实 DSH |
| --- | --- | --- | --- |
| React 版本 | 18.3.1（UMD） | **19.3.1** | 19.3.1 |
| 语言 | JS + 手写 `h(...)` | **TypeScript + TSX（JSX）** | TypeScript + TSX |
| 插件构建 | 无，浏览器直接 import 源文件 | **tsdown → `src/plugins/<id>/lib/client.js`** | tsdown → 各包 `lib/client.js` |
| 插件产物形式 | ES Module | **`window.__ModuleLoader__.load({ id, factory, provides })` 闭包工厂** | 同左 |
| React 来源 | `index.html` 加载 UMD，全局 `window.React` | **`ui-react` 插件提供到共享模块表**，插件 `require("react")` | 同左 |
| Web 外壳 | 直接静态提供 `index.html` + `boot.js` | **Vite 构建到 `dist/web/`** | Vite 构建 `apps/web` |
| 模块加载 | `import('/plugins/<id>/client.js')` | **`<script>` 加载 bundle + 模块表 `import(id)`** | 模块系统 `ClientModuleSystem` |
| 类型检查 | 无 | `npm run typecheck`（`tsc --noEmit`） | 严格 TypeScript |

页面行为保持不变：左侧三个入口、点击切换、停用/启用 `ui-demo-a-panel` 都正常。

---

## 二、新增的开发依赖

`package.json` 现在是：

```json
{
  "scripts": {
    "build": "npm run build:plugins && npm run build:web",
    "build:plugins": "tsdown",
    "build:web": "vite build",
    "serve": "node src/host/main.mjs",
    "start": "npm run build && node src/host/main.mjs",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "yaml": "^2.8.1"
  },
  "devDependencies": {
    "@types/node": "^24.19.5",
    "@types/react": "^19.3.4",
    "@types/react-dom": "^19.3.0",
    "tsdown": "^0.22.14",
    "typescript": "^6.0.3",
    "vite": "^8.2.2"
  }
}
```

`npm start` 会自动先构建再启动；构建产物 `dist/` 和 `src/plugins/*/lib/` 已加入 `.gitignore`。
Host 端 `src/host/main.mjs` 直接 `import '../shared/context.ts'`，依赖 Node 24+ 原生的 TypeScript 类型擦除。

---

## 三、插件源码改成 TSX

### 1. 文件改名

```
src/plugins/ui-sidebar/client.js  →  src/plugins/ui-sidebar/client.tsx
src/plugins/ui-slots/client.js    →  src/plugins/ui-slots/client.ts
src/plugins/ui-react/client.ts    ←  新增：提供 React 的插件
src/shared/context.js             →  src/shared/context.ts
src/shared/slots.js               →  src/shared/slots.tsx
src/web/boot.js                   →  src/web/boot.ts
```

`tsconfig.json` 打开 JSX 自动运行时：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["vite/client", "node"]
  }
}
```

### 2. 界面从 `h(...)` 变成 JSX

例如 `ui-demo-panel/client.tsx`：

```tsx
import type { PluginScope } from '../../shared/context'
import type { SlotRegistry } from '../../shared/slots'

export const inject: string[] = ['slots']
export const PANEL_ID = 'demo'

export function apply(ctx: PluginScope): void {
  const slots = ctx.get<SlotRegistry>('slots')

  function DemoPage() {
    return (
      <div className="page">
        <h1>3这是我自己的面板</h1>
        <p>改改这个文件保存再刷新，看看效果。</p>
      </div>
    )
  }

  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-panel: 注册 main 页面',
  )
  // ...注册侧边栏入口...
}
```

`slots.tsx` 里也改成了 JSX：

```tsx
nodes.push(
  <Component
    key={entry.options.key ?? entry.options.id ?? index}
    {...props}
    id={entry.options.id}
    renderSlot={renderSlot}
  />,
)
return <Fragment>{nodes}</Fragment>
```

`renderSlot` 依然返回 `<SlotOutlet ... />` 这个 React 元素；React 19 和 18 的这部分 API 用法一致。

### 3. React 19 的组件写法有变化吗？

本项目用到的核心 API——`useState`、`useSyncExternalStore`、`createRoot`、`useCallback`、`Fragment`——在 React 19 里都保持兼容，所以组件逻辑不需要改写。
真实 DSH 里还会用到 React 19 的新特性，但 mini 暂时用不到。

---

## 四、tsdown 打包：每个插件一个闭包工厂

### 1. 预设 `scripts/tsdown.client.ts`

设计参照真实 DSH 的 `packages/client/tsdown.client.ts`。
每个插件生成一份独立的 `tsdown` 配置：

```ts
export function clientBundle(id: string): UserConfig {
  const tsx = `src/plugins/${id}/client.tsx`
  const ts = `src/plugins/${id}/client.ts`
  const entry = existsSync(tsx) ? tsx : ts

  const isUiReact = id === 'ui-react'
  const providesField = isUiReact
    ? ', provides: { ' + Object.entries(UI_REACT_PROVIDES).map(([specifier, exportName]) =>
        `${JSON.stringify(specifier)}: (require) => require(${JSON.stringify(id)}).${exportName}`,
      ).join(', ') + ' }'
    : ''

  return {
    entry,
    outDir: `src/plugins/${id}/lib`,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    fixedExtension: false,
    deps: {
      neverBundle: isUiReact ? [] : REACT_MODULES,
      alwaysBundle: isUiReact ? REACT_MODULES : undefined,
      onlyBundle: false,
    },
    ...isUiReact ? { define: { 'process.env.NODE_ENV': '"production"' } } : {},
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: `return module.exports; }${providesField} });`,
    },
  }
}
```

几个关键配置：

- **`format: 'cjs'` + `platform: 'browser'`**：插件代码里的 `import` 会变成 `require(...)`，文件里不出现顶层 `import/export`，可以直接用 `<script>` 执行；
- **`outDir: src/plugins/<id>/lib`**：产物路径和真实 DSH 一样是每个插件包下的 `lib/client.js`；
- **`deps.neverBundle: REACT_MODULES`**：普通插件不打包 React，保留 `require("react")`、`require("react/jsx-runtime")` 等，运行时由共享模块表回答；
- **`banner` / `intro` / `footer`**：把 CommonJS 产物包进 `window.__ModuleLoader__.load({ id, factory })` 闭包工厂，和真实 DSH 的输出结构一致；
- **`ui-react` 的 `alwaysBundle: REACT_MODULES`**：只有它强制把 React、ReactDOM 打进自己的 bundle（并定义 `process.env.NODE_ENV = "production"`）。

### 2. `tsdown.config.ts` 扫描插件并逐个打包

```ts
const pluginIds = readdirSync('src/plugins').filter((id) =>
  existsSync(`src/plugins/${id}/client.tsx`) || existsSync(`src/plugins/${id}/client.ts`),
)

export default defineConfig(pluginIds.map((id) => clientBundle(id)))
```

每个插件单独一份配置，避免多个插件共享 chunk——浏览器加载插件时是一个个 `<script>` 独立加载的。

### 3. 构建出来的 `lib/client.js` 长什么样

以 `ui-sidebar/lib/client.js` 为例（节选）：

```js
window.__ModuleLoader__.load({ id: "ui-sidebar", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
let react = require("react");
let react_jsx_runtime = require("react/jsx-runtime");
// ... ui-sidebar 的源码和 JSX 编译结果 ...
exports.apply = apply;
exports.inject = inject;
return module.exports; } });
```

真实 DSH 的产物也是同一个形状（只是压缩了空格并且多了 `deps`、chunk、CSS 等）：

```js
window.__ModuleLoader__.load({ id: `@deepseek-ai/dsh-client-ui-renderer`, factory: require => {
  ...
  exports.apply = apply; exports.inject = inject;
  return module.exports
} });
```

`ui-react/lib/client.js` 则是唯一把 React 打进去的 bundle，末尾多了 `provides`：

```js
return module.exports; }, provides: {
  "react": (require) => require("ui-react").react,
  "react/jsx-runtime": (require) => require("ui-react").jsxRuntime,
  "react-dom": (require) => require("ui-react").reactDom,
  "react-dom/client": (require) => require("ui-react").reactDomClient
} });
```

> 与真实 DSH 的细微差别：真实 `ui-react` 把每个 React 模块拆成单独的 chunk，`provides` 里写 `require('./client.react.js')`；mini 为了保持简单把它们合成一个 `client.js`，从自己模块的 exports 上取。

---

## 五、`ui-react` 插件：把 React 放进共享模块表

新增目录 `src/plugins/ui-react/`：

- `plugin.json`：`dsh.client.immediately: true`，表示最先加载；
- `client.ts`：

```ts
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as JsxRuntime from 'react/jsx-runtime'

export const react = React
export const reactDom = ReactDOM
export const reactDomClient = ReactDOMClient
export const jsxRuntime = JsxRuntime
export const inject: string[] = []
export function apply(): void {}
```

这个插件自己的 `apply` 是空的，它的作用只有一个：它的 bundle 被加载后，`provides` 把下面四个模块 id 登记进共享模块表：

| 模块 id | 由哪个包导入 | 提供什么 |
| --- | --- | --- |
| `react` | `import * as React from 'react'` | `useState`、`useSyncExternalStore` 等 |
| `react/jsx-runtime` | TSX 编译后的 `jsx` / `jsxs` / `Fragment` | JSX 运行时 |
| `react-dom` | `import * as ReactDOM from 'react-dom'` | ReactDOM |
| `react-dom/client` | `import { createRoot } from 'react-dom/client'` | `createRoot` 等 |

于是所有插件 `require("react")` 时拿到的都是**同一份 React 19 实例**。
这个插件行写在 `bundles/web-app/cordis.patch.yml` 的浏览器插件名单最前面（对照真实 DSH 的 `ui-react` 行）。

这和真实 DSH `packages/client/ui-react/README.zh.md` 描述的设计一致：

> Web 外壳不打包这些库……每个浏览器插件在 require 时都会得到同一份 React、React DOM 和 TanStack Virtual；
> 替换这个 row 即可更换 React 运行时。

---

## 六、浏览器模块表：`src/web/module-table.ts`

真实 DSH 的模块系统在 `packages/client/modules/src/client/system.ts`，支持分块、异步 require、隔离 realm 等。
mini 保留最核心的四件事：

```ts
load(registration)   // 登记 bundle 的 factory 和 provides
import(id)           // 执行 factory 拿 exports（只执行一次并缓存）
require(specifier)   // 先查 provides 提供的共享模块，再查已登记的 bundle
```

数据结构：

- `registrations: Map<id, registration>`：所有登记过的 bundle；
- `exportsCache: Map<id, exports>`：bundle 工厂只执行一次；
- `provided: Map<模块名, { ownerId, resolve }>`：共享模块表；
- `providedCache: Map<模块名, 模块对象>`：保证所有插件拿到同一份 React。

### 执行顺序示例

```
boot.ts 加载 ui-react 的 bundle
  → bundle 执行：window.__ModuleLoader__.load({ id: 'ui-react', factory, provides })
  → module-table.load() 把 provides 里的 react / react-dom/client / ... 写入 provided
boot.ts 加载 ui-sidebar 的 bundle
  → bundle 执行：load({ id: 'ui-sidebar', factory })
boot.ts 调用 moduleTable.import('ui-sidebar')
  → 执行 ui-sidebar 的 factory(requireFrom('ui-sidebar'))
  → factory 里调用 require("react")
  → 在 provided 找到 React 提供者
  → provider.resolve(requireFrom('ui-react')) → require('ui-react').react
  → 第一次执行 ui-react 的 factory 并缓存 exports
  → 返回同一份 React 实例
  → ui-sidebar 的 exports（inject / apply）返回给 boot，交给迷你 Cordis 激活
```

如果 `require` 一个模块表里没有的包，会抛出和真实 DSH 类似的错误：

```
require("xxx") missed the module table — 没有插件提供它，也没有同名 bundle（来自 ui-sidebar）
```

---

## 七、启动内核 `boot.ts` 的变化

改造前的 `boot.js`：

```js
const mod = await import(item.url)
const def = { id: item.id, name: item.name, inject: mod.inject ?? [], apply: mod.apply }
```

改造后的 `boot.ts`：

```ts
// 创建模块表并挂到 window.__ModuleLoader__
const moduleTable = createBrowserModuleTable()
window.__ModuleLoader__ = moduleTable

// 用 <script> 加载 bundle（执行 bundle 里的 load(...) 登记自己）
function loadScript(item: BootPlugin): Promise<void> {
  // ... 创建 script、src = item.url、onload resolve、onerror reject ...
}

async function loadDefinition(id: string) {
  const item = boot.plugins.find((p) => p.id === id)!
  await loadScript(item)
  const mod = moduleTable.import(id)
  return {
    id: item.id,
    name: item.name,
    inject: Array.isArray(mod.inject) ? mod.inject : [],
    apply: mod.apply as PluginDefinition['apply'],
  }
}

// 先加载 immediately 插件 ui-react，再加载其它插件
const immediate = boot.plugins.filter((item) => item.immediately)
const normal = boot.plugins.filter((item) => !item.immediately)
for (const item of [...immediate, ...normal]) {
  const def = await loadDefinition(item.id)
  handles.set(item.id, ctx.plugin(def))
}
```

注意几个点：

1. 浏览器端现在加载的是**打包产物**，不再是源文件；
2. 同一个插件 bundle 只加载一次（`scriptLoads` 缓存），停用后再启用复用缓存的 `def` 和模块表里的 exports；
3. `immediately` 插件必须先于其它插件加载，否则其它插件 `require("react")` 会找不到提供者；
4. `uiRenderer.mount(root)`、`pluginControl`、`window.__miniDispose()` 的用法保持不变。

---

## 八、Web 外壳：Vite 构建 `src/web`

### 1. `vite.config.ts`

```ts
import { defineConfig } from 'vite'

export default defineConfig({
  root: 'src/web',
  base: '/',
  build: {
    outDir: '../../dist/web',
    emptyOutDir: true,
    target: 'es2022',
  },
})
```

`src/web/boot.ts` 顶部通过 `import './styles.css'` 引入样式，Vite 会一起打包。
外壳本身**不 import React**，和真实 DSH 的 shell 保持一致（真实 DSH 的 `apps/web/vite.config.ts` 里甚至有 `rejectShellReact` 插件禁止 shell 引入 React）。

### 2. 构建产物

```
dist/web/
├── index.html
└── assets/
    ├── index-xxxx.js
    └── index-xxxx.css
```

`dist/web/index.html` 里仍然保留 `{{SITE_TITLE}}` 和 `<!-- BOOT_DATA -->` 两个占位符（Vite 会保留 HTML 注释），
`host-webserver` 在访问 `/` 时照样做替换，注入 `window.__DSH_BOOT__`。

### 3. Host 端路由调整

`src/plugins/host-webserver/host.mjs` 现在只负责：

| 路径 | 返回内容 |
| --- | --- |
| `/` | `dist/web/index.html` + 注入 `__DSH_BOOT__` |
| `/plugins/<id>/client.js` | `src/plugins/<id>/lib/client.js`（tsdown 打包产物） |
| `/assets/*` | `dist/web/assets/*`（Vite 打包产物） |

原来的 `/vendor/react.js`、`/web/*`、`/shared/*` 路由都删掉了。

`host-modules` 也同步调整：

- 浏览器名单多了一个 `immediately` 字段（来自 `plugin.json` 的 `dsh.client.immediately`）；
- 插件文件路径改成 `join(dir, 'lib', client.entry ?? 'client.js')`，指向打包后的 bundle。

---

## 九、运行和验证

```bash
npm install
npm start
```

`npm start` 先执行：

```bash
tsdown                                  # 打包所有浏览器插件
vite build                              # 构建 Web 外壳
node src/host/main.mjs                  # 启动 Host
```

打开 <http://127.0.0.1:3100>，应该看到：

1. 左侧「插件」「我的演示」「我的演示a」三个入口；
2. 点击「插件」进入插件管理页；
3. 停用 `ui-demo-a-panel` → 侧边栏入口消失、状态变成「已停用」；
4. 启用 → 入口恢复；
5. 点击「我的演示」切换页面并高亮；
6. Console 无 React 报错。

也可以单独检查类型：

```bash
npm run typecheck
```

---

## 十、和真实 DSH 还有哪些差别

| 方面 | 真实 DSH | dsh-mini |
| --- | --- | --- |
| 包结构 | pnpm workspace，每个插件是独立 npm 包、独立 `tsdown.config.ts` | 单个项目，`tsdown.config.ts` 扫描目录逐个打包 |
| 分块与 CSS | 插件 bundle 可拆 `client.<name>.js` 分块、lightningcss 处理 CSS、资源文件 | 每个插件单文件 `lib/client.js`，样式只在 Web 外壳 |
| `ui-react` | 每个 React 模块单独 chunk，`provides` 里相对 require 分块 | 一个 bundle 包含 React 本体，`provides` 从自己 exports 取 |
| 模块表 | `ClientModuleSystem`：chunk、异步 require、资源 URL、隔离 realm、manifest、预取 | `src/web/module-table.ts`：登记、provides、require、缓存 |
| 启动流程 | Cordis Loader + Fiber 状态机、启动页、必需插件审计、`__DSH_BOOT_READY__` | 迷你 Cordis + `boot.ts` 顺序加载，失败直接显示文字 |
| Host 端 | TypeScript 编译 | 仍是 `.mjs`（只把浏览器半边迁到 TS/TSX） |
| 渲染器绑定 | `bindInjectSources`、`observableHook`、`usePanels` | 组件自己用 `useSyncExternalStore` 订阅 |

这套构建改造完成后，后续继续加功能（例如 doc 06 里的快照 store、`hooks` 绑定、启动审计）都可以直接写在 TS/TSX 里，和真实 DSH 的代码结构一一对应。

---

## 十一、自测四问

1. 为什么普通插件打包后的 `lib/client.js` 里是 `require("react")`，而不是把 React 一起打进去？`ui-react` 又为什么相反？
2. `window.__ModuleLoader__.load({ id, factory, provides })` 里的 `factory` 是什么？boot 什么时候调用它？
3. 为什么 `ui-react` 的 `plugin.json` 必须写 `"immediately": true`？如果去掉会发生什么？
4. Vite 构建的 Web 外壳为什么不引入 React？

参考答案：

1. 所有插件如果各自打包 React，页面里会出现多份 React 实例，Hooks 和 Context 无法共享。普通插件通过 `deps.neverBundle` 把 React 外置，运行时从共享模块表取；`ui-react` 是唯一的提供者，通过 `alwaysBundle` 把 React 打进自己的 bundle，并登记 `provides`。
2. `factory` 是打包工具生成的闭包函数，执行时传入一个 `require`，返回插件模块的 exports（包含 `inject`、`apply`）。bundle 脚本执行时只是调用 `load` 登记；boot 在脚本 onload 后调用 `moduleTable.import(id)` 才第一次执行 factory，之后缓存 exports。
3. `boot.ts` 按 `immediately` 先加载 `ui-react`，把 React 写进共享模块表；其它插件 bundle 加载和执行时会立刻 `require("react")`。如果去掉 `immediately`，`ui-react` 可能在其它插件之后才加载，后者就会报 `require("react") missed the module table`。
4. 和真实 DSH 一样，Web 外壳只负责 boot 内核、模块表和挂载点管理；React 由 `ui-react` 插件在运行时提供，这样外壳可以保持框架无关，也能替换 React 运行时。
