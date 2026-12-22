# dsh-mini 改用 React 渲染：没有打包工具，也能把 React 接进插件架构

> **历史说明**：本文记录的是第一阶段改造——React 18 UMD、不引入打包工具。
> 随后已经按真实 DSH 的做法升级为 **React 19 + TypeScript/TSX + tsdown + Vite + 共享模块表**，
> 当前实现请看 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)。
> 本文保留作为学习过程的历史备份；其中提到的 `shared/react.js`、`/vendor/*` 等已经不在了。

> 这篇记录 dsh-mini 从「原生 DOM `h()` 直接操作元素」升级到「React 18 组件 + 槽位渲染」的完整过程。
> 改完之后，页面行为保持不变：
>
> - 左侧三个入口：`插件`、`我的演示`、`我的演示a`；
> - 点击入口切换主区域页面；
> - 在「插件」页可以停用/启用 `ui-demo-a-panel`，侧边栏入口和心跳定时器会跟着消失/恢复。
>
> 但内部已经从「手动 `replaceChildren` 重画」变成了「React 根据状态自动重新渲染」，
> 离真实 DeepSeek Harness 的渲染方式更近了一步。

---

## 一、改造前后对比

| 方面 | 改造前 | 改造后 |
| --- | --- | --- |
| 页面组件 | 普通函数，返回 DOM 节点 | React 函数组件，返回 React 元素 |
| 创建元素 | `src/shared/dom.js` 的 `h()` 调 `document.createElement` | `src/shared/react.js` 的 `h = React.createElement` |
| 槽位 `renderSlot` | 返回 `DocumentFragment` | 返回 React 元素 `<SlotOutlet name="..." />` |
| 挂载页面 | `container.replaceChildren(renderSlot('root'))` | `createRoot(container).render(renderSlot('root'))` |
| 侧边栏刷新 | 手动 `slots.subscribe(..., render)`，再 `root.replaceChildren(...)` | `useSyncExternalStore` 订阅槽位，React 自动重新渲染 |
| 面板切换刷新 | 手动 `layout.subscribe(renderMain)` 重画 `main` | `AppFrame` 用 `useSyncExternalStore` 订阅 `layout` |
| 插件管理页 | 手动 `renderList()` 重建列表 DOM | `useState` 保存插件列表，`setPlugins` 触发重新渲染 |
| 依赖 | 只有 `yaml` | 新增 `react`、`react-dom`（18.3.1） |
| 打包工具 | 没有 | 仍然没有（直接加载 React UMD 文件） |

核心原则没有变：

> **页面由插件注册到槽位，`ui-renderer` 是唯一挂载入口，`ctx.effect` 负责插件停用时的清理。**

---

## 二、没有打包工具，React 怎么进浏览器？

真实 DSH 用 Vite/打包流程把 TypeScript、JSX、React 一起编译成产物。
dsh-mini 为了保持「浏览器直接 `import` 源文件」的简单结构，没有引入打包工具，而是用了 React 官方提供的 **UMD 文件**：

- `node_modules/react/umd/react.development.js`
- `node_modules/react-dom/umd/react-dom.development.js`

UMD 文件是「用普通 `<script>` 引入就能运行」的版本，执行后会创建两个全局变量：

```js
window.React     // React.createElement、useState、useSyncExternalStore 等
window.ReactDOM  // ReactDOM.createRoot 等
```

### 1. `package.json` 增加依赖

```json
"dependencies": {
  "react": "^18.3.1",
  "react-dom": "^18.3.1",
  "yaml": "^2.8.1"
}
```

### 2. Host 端 `host-webserver` 提供 `/vendor/*`

`src/plugins/host-webserver/host.mjs` 新增了一份白名单：

```js
const VENDOR_FILES = {
  '/vendor/react.js': 'node_modules/react/umd/react.development.js',
  '/vendor/react-dom.js': 'node_modules/react-dom/umd/react-dom.development.js',
}
```

浏览器请求 `/vendor/react.js` 时，HTTP 服务从 `node_modules` 读出文件返回。
用白名单而不是暴露整个 `node_modules`，既简单又安全。

### 3. `index.html` 先加载两个普通脚本

`src/web/index.html` 在加载 `/web/boot.js` 之前加了：

```html
<script src="/vendor/react.js"></script>
<script src="/vendor/react-dom.js"></script>
<script type="module" src="/web/boot.js"></script>
```

普通 `<script>` 会先执行，所以等 `boot.js` 和插件模块运行时，`window.React` 和 `window.ReactDOM` 已经存在。

### 4. `src/shared/react.js` 包装成 ES Module

插件文件里想写 `import { h, useState } from ...`，需要 ES Module 导出。
新建的 `src/shared/react.js` 做这层桥接：

```js
const React = window.React
const ReactDOM = window.ReactDOM

export const h = React.createElement
export const Fragment = React.Fragment
export const useState = React.useState
export const useEffect = React.useEffect
export const useCallback = React.useCallback
export const useSyncExternalStore = React.useSyncExternalStore
export const createRoot = ReactDOM.createRoot
```

这样所有插件统一从 `/shared/react.js` 导入，原来的 `/shared/dom.js` 就删掉了。

> 真实 DSH 里对应的是 `import { createRoot } from 'react-dom/client'`、`import { useState } from 'react'`，由打包工具解析。
> mini 里这个文件扮演的就是「打包工具 + React 包入口」的最小替身。

---

## 三、`h` 是什么？和 JSX 什么关系？

`h` 就是 `React.createElement`。

平时写 JSX：

```jsx
<div className="page">
  <h1>标题</h1>
  <button onClick={() => console.log('点了')}>点我</button>
</div>
```

编译后的结果本质上就是：

```js
h('div', { className: 'page' },
  h('h1', {}, '标题'),
  h('button', { onClick: () => console.log('点了') }, '点我'),
)
```

dsh-mini 没有 JSX 编译器，所以直接把 `h(...)` 写出来。
事件名用 `onClick`、样式用 `className`，和 JSX 规则一致。

---

## 四、槽位系统怎么返回 React 元素

改造前，`renderSlot` 会立刻调用注册的函数，把返回的 DOM 塞进 `DocumentFragment`。
改造后，`renderSlot` 只返回一个 React 元素，真正调用组件的是 React。

### 1. `renderSlot` 返回 `<SlotOutlet />`

`src/shared/slots.js`：

```js
function renderSlot(name, props = {}, opts = {}) {
  if (!slotKinds.has(name)) {
    throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
  }
  return h(SlotOutlet, { name, props, opts })
}
```

组件里就可以这样写：

```js
h('main', { className: 'main-column' },
  renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' }),
)
```

### 2. `SlotOutlet` 负责挑条目、生成组件元素

```js
function SlotOutlet({ name, props, opts }) {
  const subscribeSlot = useCallback((onChange) => subscribe(name, onChange), [name])
  const getSnapshot = useCallback(() => entriesOfSlot(name), [name])
  const entries = useSyncExternalStore(subscribeSlot, getSnapshot)

  // 按 single / keyed / only 过滤出这次要渲染的条目 ...
  // 对每一条调用 h(entry.component, { key, ...props, id, renderSlot })
  // 返回 h(Fragment, null, nodes)
}
```

几个关键点：

- **`useSyncExternalStore`**：React 官方 Hook，把「React 外部的数据」接进组件；
- **`key`**：React 渲染数组时要求每一项有稳定的 key，这里用 `key` 或 `id`；
- **`renderSlot` 继续往下传**：`AppFrame` 收到的 `renderSlot` 就是它，所以 `AppFrame` 可以继续渲染 `sidebar` 和 `main` 槽位；
- **`component` 现在是 React 函数组件**：`(props) => React 元素`，Hook 只能在这样的组件里使用。

### 3. 为什么要给 `entriesOfSlot` 加快照缓存

`useSyncExternalStore` 会反复调用 `getSnapshot()`，用 `Object.is` 比较新旧值：

- 如果每次 `entriesOfSlot` 都返回 `[...entries]` 新数组，内容没变但引用变了；
- React 会认为仓库一直在变，触发无限重渲染。

所以 `slots.js` 增加了一个 `slotSnapshots`：

```js
function refreshSnapshot(name) {
  slotSnapshots.set(name, [...(slotEntries.get(name) ?? [])])
}

function entriesOfSlot(name) {
  return slotSnapshots.get(name) ?? []
}
```

只有在 `declare`、`register`、注销时才调用 `refreshSnapshot` 换成新数组。
内容没变化时，`getSnapshot` 返回的是同一个数组引用。

> 这和真实 DSH `createSnapshotStore` 里 `getSnapshot` 必须返回稳定快照的要求是同一个道理。

### 4. 注册后再变化，页面也会自动更新

因为 `SlotOutlet` 自己订阅了槽位的 `subscribe`：

- 插件后来才注册 `main` 页面 → `register` 通知槽位 → `SlotOutlet` 重新渲染；
- 插件停用注销入口/页面 → `notify` → 相关组件重新渲染。

不需要等下一次整页刷新。

---

## 五、`ui-renderer`：用 `createRoot` 挂载，用 `ctx.effect` 卸载

`src/plugins/ui-renderer/client.js`：

```js
import { createRoot } from '/shared/react.js'

export const inject = ['slots']

export function apply(ctx) {
  ctx.provide('uiRenderer', {
    mount(container) {
      const slots = ctx.get('slots')
      container.replaceChildren() // 清掉启动文字
      const root = createRoot(container)
      root.render(slots.renderSlot('root', {}))
      ctx.effect(() => () => root.unmount(), 'ui-renderer: 卸载 React 根节点')
    },
  })
}
```

- `createRoot(container)` 创建 React 根节点；
- `root.render(slots.renderSlot('root', {}))` 把 `root` 槽位（也就是 `AppFrame`）渲染进去；
- 用 `ctx.effect` 保存 `() => root.unmount()`：调用 `__miniDispose()` 销毁整个上下文时，React 会正常卸载，执行所有组件里的 `useEffect` 清理函数。

对应真实 DSH：

- `packages/client/ui-renderer/src/client/index.ts` 的 `UiRendererService.mount(container)`；
- 真实版返回一个卸载函数，mini 简化成用 `ctx.effect` 保存 `root.unmount()`。

---

## 六、React 外部数据怎么驱动界面更新

现在有两类外部数据需要 React 订阅：

1. 槽位里的注册项（`sidebar.panellist`、`main` 等）；
2. `layout` 服务里的当前选中面板 `activePanelId`。

### 1. `layout` 加上 `getSnapshot` 和 `subscribe`

`src/plugins/ui-layout/client.js`：

```js
let activePanelId = null
const listeners = new Set()

function getSnapshot() {
  return activePanelId
}

function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

const layout = {
  get activePanelId() { return activePanelId },
  getSnapshot,
  subscribe,
  selectPanel(id) {
    // 检查 main 槽位里有没有这个 key
    activePanelId = id
    for (const fn of [...listeners]) fn()
  },
}
```

`activePanelId` 是字符串或 `null`，本身是不可变值，可以直接作为快照。

### 2. `AppFrame` 订阅 `layout`

```js
function AppFrame({ renderSlot }) {
  const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

  return h('div', { className: 'app-frame' },
    h('aside', { className: 'sidebar-column' }, renderSlot('sidebar', {})),
    h('main', { className: 'main-column' },
      renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' }),
    ),
  )
}
```

点击侧边栏 → `layout.selectPanel(id)` → `listeners` 里的函数被调用 → React 收到订阅通知 → 重新执行 `AppFrame` → `renderSlot('main', ..., { entryKey: id })` 生成新的 `<SlotOutlet />` → 新页面出现。

### 3. `SidebarRoot` 同时订阅两个数据源

`src/plugins/ui-sidebar/client.js`：

```js
const subscribePanels = (onChange) => slots.subscribe('sidebar.panellist', onChange)
const getPanels = () => slots.entriesOfSlot('sidebar.panellist')

function SidebarRoot() {
  const panels = useSyncExternalStore(subscribePanels, getPanels)
  const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

  return h('div', { className: 'sidebar' },
    h('button', { className: 'brand', onClick: () => layout.selectPanel(null) }, '迷你 Harness'),
    h('nav', { className: 'sidebar-nav' },
      panels.map(({ options }) => {
        const { id, label = id } = options
        return h('button', {
          key: id,
          className: `panel-row${activePanelId === id ? ' active' : ''}`,
          onClick: () => layout.selectPanel(id),
        }, label)
      }),
    ),
  )
}
```

改造前这里需要：

- 在 `apply` 里写两个 `ctx.effect(() => layout.subscribe(render))`、`ctx.effect(() => slots.subscribe(...))`；
- `render()` 里调用 `root.replaceChildren(...)` 重建所有按钮 DOM。

改造后：

- 订阅写在 React 组件里，由 `useSyncExternalStore` 统一管理；
- React 根据新的 `panels` 和 `activePanelId` 计算出新界面；
- 组件卸载时 React 自动调用取消订阅函数，不需要插件手动清理订阅。

### 4. 插件管理页用 `useState`

`src/plugins/ui-plugin-manager/client.js`：

```js
import { h, useState } from '/shared/react.js'

function PluginManagerPage() {
  const [plugins, setPlugins] = useState(() =>
    pluginControl.list().filter((plugin) => plugin.toggleable),
  )

  async function toggle(plugin) {
    if (plugin.active) {
      pluginControl.disable(plugin.id)
    } else {
      await pluginControl.enable(plugin.id)
    }
    setPlugins(pluginControl.list().filter((item) => item.toggleable))
  }

  return h('div', { className: 'page' },
    /* ... */
    h('div', { className: 'plugin-list' },
      plugins.map((plugin) => h('div', { key: plugin.id, className: 'plugin-item' },
        /* ... 状态和按钮 ... */
      )),
    ),
  )
}
```

点击「停用」：

1. `pluginControl.disable('ui-demo-a-panel')` 执行插件的 `dispose()`，清理函数倒序执行，槽位注销并通知；
2. `SidebarRoot` 和 `SlotOutlet` 订阅到槽位变化，React 自动更新侧边栏和主区域；
3. `setPlugins(...)` 更新本页状态，按钮文字从「停用」变成「启用」。

### 5. 示例面板也是 React 组件

`ui-demo-panel` 和 `ui-demo-a-panel` 的页面变成：

```js
import { h } from '/shared/react.js'

function DemoPage() {
  return h('div', { className: 'page' },
    h('h1', {}, '3这是我自己的面板'),
    h('p', {}, '改改这个文件保存再刷新，看看效果。'),
  )
}
```

注册方式没有变化：

```js
slots.register({ name: 'main', key: PANEL_ID }, DemoPage)
```

心跳定时器仍然用 `ctx.effect` 管理，这部分和 React 无关，正好可以对比：

- 组件内部的订阅 → `useSyncExternalStore` 自动清理；
- 插件级的定时器/槽位注册 → `ctx.effect` 在插件停用时清理。

---

## 七、停用 `ui-demo-a-panel` 时完整发生了什么

```
点击「停用」
  → pluginControl.disable('ui-demo-a-panel')
  → handle.dispose()
       ├─ clearInterval（停掉心跳）
       ├─ 注销 sidebar.panellist 入口 → refreshSnapshot → notify
       │      → SidebarRoot 的 useSyncExternalStore 收到通知
       │      → React 重新渲染侧边栏：少一行「我的演示a」
       └─ 注销 main 页面 → refreshSnapshot → notify
              → main 槽位当前没有 key='demo-a'，但当前可能显示别的页面；
                 若正好在 demo-a 页面，AppFrame 会按 activePanelId 重新渲染
  → 插件管理页 setPlugins(...) → React 重新渲染列表：显示「已停用」
```

再点「启用」：

```
pluginControl.enable('ui-demo-a-panel')
  → 复用已加载的模块定义 → ctx.plugin(def)
  → 依赖 slots 已就绪 → 立刻执行 apply
  → 重新注册 main 页面、侧边栏入口、启动心跳
  → 槽位 notify → SidebarRoot / SlotOutlet 重新渲染
  → setPlugins(...) → 按钮变回「停用」
```

---

## 八、和真实 DSH 的 React 渲染对照

| 真实 DSH | dsh-mini（改造后） | 说明 |
| --- | --- | --- |
| `react` / `react-dom` + 打包工具 | React 18 UMD + `/shared/react.js` | 都不需要 CDN，本地离线可运行 |
| JSX | `h(...)`（`React.createElement`） | 本质相同，只是没有编译步骤 |
| `renderSlot` 返回 `<SlotOutlet />`（`scoped-slots.tsx`） | `renderSlot` 返回 `<SlotOutlet />`（`shared/slots.js`） | 都把真正渲染交给 React 组件 |
| `useSyncExternalStore` 接入外部数据（`scoped-slots.tsx`） | `useSyncExternalStore` 订阅槽位和 `layout` | 原理一致 |
| `createSnapshotStore` + `panels` store | `slotSnapshots` + `layout` 快照 | mini 还没有独立的 store 文件 |
| `hooks: { panels }` → 渲染器转成 `usePanels`（`bindings.tsx`、`bind.ts`） | 组件自己写 `useSyncExternalStore` | `hooks` 自动转换尚未搬到 mini |
| `useSyncExternalStoreWithSelector` | React 内置 `useSyncExternalStore` | mini 暂时不需要 selector 和自定义比较函数 |
| `createRoot` + 卸载函数（`UiRendererService.mount`） | `createRoot` + `ctx.effect(() => () => root.unmount())` | 都能正确卸载 React 树 |
| 每个组件包有构建产物 `lib/client.js` | 浏览器直接 `import` 源文件 `client.js` | mini 保持无构建 |

---

## 九、怎么验证改造成功

1. 在项目根目录执行 `npm install`（会安装 `react`、`react-dom`、`yaml`）；
2. 执行 `npm start`，打开 <http://127.0.0.1:3100>；
3. 页面应显示侧边栏三个入口和默认对话页；
4. 点击「插件」→ 主区域显示插件管理页；
5. 点击 `ui-demo-a-panel` 的「停用」→ 侧边栏「我的演示a」消失，Console 打印倒序清理日志；
6. 点击「启用」→ 入口恢复；
7. 点击「我的演示」→ 主区域显示「3这是我自己的面板」，侧边栏对应高亮；
8. 点击左上角「迷你 Harness」→ 回到默认对话页；
9. 打开浏览器 Console，不应有 React 报错或警告。

---

## 十、自测四问

1. dsh-mini 没有打包工具，React 是怎么加载到浏览器里的？
2. `renderSlot` 改造前后分别返回什么？为什么 `entriesOfSlot` 必须返回同一个数组引用？
3. `layout` 服务为什么要增加 `getSnapshot()` 和 `subscribe()`？`AppFrame` 是怎么用它们的？
4. 现在哪些清理还属于 `ctx.effect`，哪些已经交给 React？为什么？

参考答案：

1. `host-webserver` 从 `node_modules` 读取 React 的 UMD 文件，通过 `/vendor/react.js` 和 `/vendor/react-dom.js` 提供给浏览器；`index.html` 先用普通 `<script>` 加载它们，得到全局 `window.React` / `window.ReactDOM`；`src/shared/react.js` 再把它们包装成 ES Module 导出，供插件 `import`。
2. 改造前返回 `DocumentFragment`，由 `replaceChildren` 直接插入 DOM；改造后返回 React 元素 `<SlotOutlet />`，由 React 决定何时调用组件。`useSyncExternalStore` 会用 `Object.is` 比较 `getSnapshot()` 的返回值，如果每次都是新数组，React 会认为数据一直变化而无限重渲染，所以内容不变时必须返回同一个引用。
3. React 组件不能直接感知普通对象的变化。`getSnapshot()` 返回当前的 `activePanelId` 作为稳定快照，`subscribe()` 保存 React 传入的监听函数并在 `selectPanel` 时调用，取消订阅函数负责移除。`AppFrame` 用 `useSyncExternalStore(layout.subscribe, layout.getSnapshot)` 读取当前面板 id，切换时自动重新渲染。
4. 组件内部对槽位和 `layout` 的订阅由 React 管理：`useSyncExternalStore` 在组件卸载时自动取消订阅；插件级的东西仍由 `ctx.effect` 管理，例如 `ui-demo-a-panel` 的心跳定时器、槽位注册的注销函数、Host 端 `host-webserver` 关闭 HTTP 服务、`ui-renderer` 卸载 React 根节点。原因是这些资源属于「插件启动时创建、插件停用时销毁」，和某个组件是否挂载无关，交给 `ctx.effect` 才能在停用插件时可靠清理。
