# 从原生 DOM 到 React 19：dsh-mini 对齐真实 DSH 的改造

> 这篇介绍 dsh-mini 最新版相对于上一版「没有用 React 的原生 DOM 版」的全部改动。
>
> 上一版的特点：
>
> - 浏览器插件是普通 JavaScript（`client.js`），没有 TypeScript，也没有 JSX；
> - 界面用 `src/shared/dom.js` 里的 `h()` 手写 `document.createElement` 创建 DOM；
> - 页面函数返回 DOM 节点，`renderSlot` 返回 `DocumentFragment`，`ui-renderer` 用 `container.replaceChildren(...)` 挂载；
> - 侧边栏、面板切换、插件管理页都靠手动 `subscribe` + `replaceChildren` 重新画 DOM；
> - 没有打包工具，浏览器直接 `import('/plugins/<id>/client.js')` 加载源文件；
> - 依赖里只有 `yaml`。
>
> 最新版改成和真实 DeepSeek Harness（DSH）一样的做法：
>
> - **React 19 + TypeScript/TSX**；
> - 每个浏览器插件用 **tsdown（Rolldown）** 打包成 `lib/client.js` 闭包工厂；
> - React 由 **`ui-react` 插件**放进浏览器**共享模块表**；
> - Web 外壳用 **Vite** 构建；
> - 启动内核通过 `window.__ModuleLoader__` 加载并执行插件 bundle。

---

## 一、改造前后对比

| 方面 | 旧版（没有用 React） | 最新版 | 真实 DSH |
| --- | --- | --- | --- |
| 界面框架 | 无，纯原生 DOM | **React 19.3.1** | React 19.3.1 |
| 语言 | JavaScript，无 JSX | **TypeScript + TSX（JSX）** | TypeScript + TSX |
| 创建元素 | `dom.js` 的 `h()` → `document.createElement` | **JSX（tsdown 编译成 `jsx` / `jsxs` 调用）** | JSX |
| 页面组件 | 普通函数，返回 DOM 节点 | **React 函数组件，返回 React 元素** | React 组件 |
| 槽位 `renderSlot` | 返回 `DocumentFragment` | **返回 React 元素 `<SlotOutlet />`** | 返回 `<SlotOutlet />` |
| 挂载页面 | `container.replaceChildren(renderSlot('root'))` | **`createRoot(container).render(...)`** | `createRoot` |
| 侧边栏刷新 | 手动 `slots.subscribe(..., render)` + `replaceChildren` | **`useSyncExternalStore` 订阅，React 自动重新渲染** | store + `usePanels` |
| 面板切换刷新 | 手动 `layout.subscribe(renderMain)` 重画 `main` | **`AppFrame` 用 `useSyncExternalStore` 订阅 `layout`** | React 订阅 |
| 插件管理页 | 手动 `renderList()` 重建列表 DOM | **`useState` 保存插件列表，`setPlugins` 触发重渲染** | React 状态 |
| 插件源码 | JS，浏览器直接加载源文件 | **TSX → tsdown 打包成 `lib/client.js`** | tsdown → `lib/client.js` |
| 插件产物形式 | ES Module | **`window.__ModuleLoader__.load({ id, factory, provides })` 闭包工厂** | 同左 |
| React 来源 | 没有 React | **`ui-react` 插件提供到共享模块表**，插件 `require("react")` | 同左 |
| Web 外壳 | 静态提供 `src/web/index.html` + `boot.js` | **Vite 构建到 `dist/web/`** | Vite 构建 `apps/web` |
| 插件加载方式 | `import('/plugins/<id>/client.js')` | **`<script>` 加载 bundle + 模块表 `import(id)`** | 模块系统 |
| 类型检查 | 无 | `npm run typecheck`（`tsc --noEmit`） | 严格 TypeScript |

页面行为保持不变：左侧三个入口、点击切换主区域、停用/启用 `ui-demo-a-panel` 都和旧版一样。

---

## 二、依赖和脚本的变化

旧版 `package.json` 只有：

```json
{
  "scripts": {
    "start": "node src/host/main.mjs"
  },
  "dependencies": {
    "yaml": "^2.8.1"
  }
}
```

最新版 `package.json`：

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

- `npm start` 会先构建再启动；也可以 `npm run build` 后 `npm run serve`；
- 构建产物 `dist/` 和 `src/plugins/*/lib/` 已加入 `.gitignore`；
- Host 端 `src/host/main.mjs` 直接 `import '../shared/context.ts'`，依赖 Node 24+ 原生的 TypeScript 类型擦除；
- 新增 `tsconfig.json`、`tsdown.config.ts`、`vite.config.ts`、`scripts/tsdown.client.ts`。

---

## 三、源码从 JS + 原生 DOM 改成 TSX + React

### 1. 文件改名

```
src/plugins/ui-sidebar/client.js   →  src/plugins/ui-sidebar/client.tsx
src/plugins/ui-slots/client.js     →  src/plugins/ui-slots/client.ts
src/plugins/ui-react/client.ts     ←  新增：提供 React 的插件
src/shared/context.js              →  src/shared/context.ts
src/shared/slots.js                →  src/shared/slots.tsx
src/shared/dom.js                  →  删除
src/web/boot.js                    →  src/web/boot.ts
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

### 2. 页面从「返回 DOM 节点」变成「返回 JSX」

旧版 `ui-demo-panel/client.js`：

```js
import { h } from '/shared/dom.js'

export const inject = ['slots']
export const PANEL_ID = 'demo'

export function apply(ctx) {
  const slots = ctx.get('slots')

  function DemoPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '3这是我自己的面板'),
      h('p', {}, '改改这个文件保存再刷新，看看效果。'),
    )
  }

  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-panel: 注册 main 页面',
  )
  // ...注册侧边栏入口...
}
```

最新版 `ui-demo-panel/client.tsx`：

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

组件从「调用 `h()` 返回一个 DOM 元素」变成「返回 JSX 描述的 React 元素」，组件返回值不再直接是页面上的 DOM 节点。

### 3. 槽位系统 `slots.js` → `slots.tsx`

旧版 `renderSlot` 会立刻调用组件函数，把返回的 DOM 节点塞进 `DocumentFragment`：

```js
function renderSlot(name, props = {}, opts = {}) {
  // ...
  const fragment = document.createDocumentFragment()
  for (const entry of list) {
    if (!entry.component) continue
    const node = entry.component({ ...props, id: entry.options.id, renderSlot })
    if (node) fragment.append(node)
  }
  return fragment
}
```

最新版 `slots.tsx` 改为返回 React 元素 `<SlotOutlet />`，真正调用组件的是 React：

```tsx
function SlotOutlet({ name, props, opts }: { /* ... */ }): ReactElement {
  const subscribeSlot = useCallback((onChange: () => void) => subscribe(name, onChange), [name])
  const getSnapshot = useCallback(() => entriesOfSlot(name), [name])
  const entries = useSyncExternalStore(subscribeSlot, getSnapshot)

  // 按 single / keyed / only 过滤出这次要渲染的条目 ...

  const nodes: ReactNode[] = []
  list.forEach((entry, index) => {
    const Component = entry.component
    if (!Component) return
    nodes.push(
      <Component
        key={entry.options.key ?? entry.options.id ?? index}
        {...props}
        id={entry.options.id}
        renderSlot={renderSlot}
      />,
    )
  })
  return <Fragment>{nodes}</Fragment>
}

function renderSlot(name, props = {}, opts = {}): ReactElement {
  if (!slotKinds.has(name)) {
    throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
  }
  return createElement(SlotOutlet, { name, props, opts })
}
```

还有两个配套变化：

1. **槽位注册项的快照缓存**：`slotSnapshots` 只在注册/注销时换成新数组，内容不变时 `entriesOfSlot` 返回同一个引用。这样 `useSyncExternalStore` 比较新旧值时才不会误以为一直在变化，从而避免无限重渲染；
2. **key**：React 渲染数组需要稳定的 key，这里优先用条目的 `key` / `id`，否则用下标。

### 4. 侧边栏、面板切换、插件管理页改用 React 状态

旧版 `ui-sidebar/client.js` 自己管理 DOM 和订阅：

```js
function SidebarRoot() {
  const root = h('div', { className: 'sidebar' })

  function render() {
    root.replaceChildren(
      h('button', { className: 'brand', onClick: () => layout.selectPanel(null) }, '迷你 Harness'),
      h('nav', { className: 'sidebar-nav' },
        ...slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
          const { id, label = id } = options
          const active = layout.activePanelId === id
          return h('button', { className: active ? 'panel-row active' : 'panel-row', onClick: () => layout.selectPanel(id) }, label)
        }),
      ),
    )
  }

  render()
  ctx.effect(() => layout.subscribe(render), 'ui-sidebar: 订阅面板选中变化')
  ctx.effect(() => slots.subscribe('sidebar.panellist', render), 'ui-sidebar: 订阅入口列表变化')
  return root
}
```

最新版 `ui-sidebar/client.tsx` 用 `useSyncExternalStore` 订阅两个外部数据源：

```tsx
const subscribePanels = (onChange: () => void) => slots.subscribe('sidebar.panellist', onChange)
const getPanels = () => slots.entriesOfSlot('sidebar.panellist')

function SidebarRoot() {
  const panels = useSyncExternalStore(subscribePanels, getPanels)
  const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

  return (
    <div className="sidebar">
      <button className="brand" onClick={() => layout.selectPanel(null)}>迷你 Harness</button>
      <nav className="sidebar-nav">
        {panels.map(({ options }) => {
          const id = options.id ?? ''
          const label = options.label ?? id
          return (
            <button
              key={id}
              className={`panel-row${activePanelId === id ? ' active' : ''}`}
              onClick={() => layout.selectPanel(id)}
            >
              {label}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
```

因此 `layout` 服务也新增了 `getSnapshot()` 和 `subscribe()`，`AppFrame` 用同样的方式读取当前面板 id。
`ui-plugin-manager` 的插件列表改用 `useState`：点击停用/启用后 `setPlugins(...)` 更新状态，React 自动重画列表。
`ui-renderer` 则从 `container.replaceChildren(slots.renderSlot('root', {}))` 变成：

```tsx
container.replaceChildren()
const root = createRoot(container)
root.render(slots.renderSlot('root', {}))
ctx.effect(() => () => root.unmount(), 'ui-renderer: 卸载 React 根节点')
```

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

旧版 `boot.js` 直接用浏览器动态 `import` 加载源文件：

```js
const mod = await import(item.url)
const def = { id: item.id, name: item.name, inject: mod.inject ?? [], apply: mod.apply }
```

最新版 `boot.ts` 改为「加载 bundle 脚本 → 从模块表取 exports」：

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

`dist/web/index.html` 里仍然保留 `{{SITE_TITLE}}` 和 `<!-- BOOT_DATA -->` 两个占位符，`host-webserver` 在访问 `/` 时照样做替换，注入 `window.__DSH_BOOT__`。

### 3. Host 端路由调整

旧版 `host-webserver` 直接提供 `src/web/index.html`、`/web/*`、`/shared/*` 和插件源文件 `src/plugins/<id>/client.js`。
最新版 `src/plugins/host-webserver/host.mjs` 只负责：

| 路径 | 返回内容 |
| --- | --- |
| `/` | `dist/web/index.html` + 注入 `__DSH_BOOT__` |
| `/plugins/<id>/client.js` | `src/plugins/<id>/lib/client.js`（tsdown 打包产物） |
| `/assets/*` | `dist/web/assets/*`（Vite 打包产物） |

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

这套改造完成后，后续继续加功能（例如 doc 06 里的快照 store、`hooks` 绑定、启动审计）都可以直接写在 TS/TSX 里，和真实 DSH 的代码结构一一对应。

---

## 十一、自测四问

1. 旧版用 `dom.js` 的 `h()` 和最新版用 JSX，本质上有什么关系？为什么新版 `renderSlot` 不再返回 DOM 节点？
2. 为什么普通插件打包后的 `lib/client.js` 里是 `require("react")`，而不是把 React 一起打进去？`ui-react` 又为什么相反？
3. `window.__ModuleLoader__.load({ id, factory, provides })` 里的 `factory` 是什么？boot 什么时候调用它？
4. 和旧版相比，侧边栏和插件管理页为什么不再需要手动 `subscribe` + `replaceChildren`？现在由谁负责重新渲染？

参考答案：

1. 旧版 `h('div', ...)` 直接调用 `document.createElement` 得到 DOM；新版 JSX 由 tsdown 编译成 `jsx` / `jsxs` 调用（即 `React.createElement` 的等价物），得到的是 React 元素描述，由 React 负责创建和更新 DOM。因此 `renderSlot` 返回的是 `<SlotOutlet />` React 元素，挂载由 `ui-renderer` 的 `createRoot` 统一处理。
2. 所有插件如果各自打包 React，页面里会出现多份 React 实例，Hooks 和 Context 无法共享。普通插件通过 `deps.neverBundle` 把 React 外置，运行时从共享模块表取；`ui-react` 是唯一的提供者，通过 `alwaysBundle` 把 React 打进自己的 bundle，并登记 `provides`。
3. `factory` 是打包工具生成的闭包函数，执行时传入一个 `require`，返回插件模块的 exports（包含 `inject`、`apply`）。bundle 脚本执行时只是调用 `load` 登记；boot 在脚本 onload 后调用 `moduleTable.import(id)` 才第一次执行 factory，之后缓存 exports。
4. 旧版要自己监听槽位和 `layout` 的变化，再清空容器重建 DOM。新版把外部数据用 `useSyncExternalStore` 接到 React 组件里，把插件列表放进 `useState`；数据或状态变化时由 React 计算新界面并更新 DOM，组件卸载时 React 自动取消订阅。
