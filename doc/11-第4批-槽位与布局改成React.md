# 11 第 4 批：槽位系统和页面外框全部改成 React

前 3 批已经：

1. 用 `ui-react` 提供共享 React
2. 把 `ui-demo-panel` 改成 React（用临时容器桥接）
3. 把 `ui-plugin-manager` 改成 React（用 `useState`，仍然用临时容器桥接）

这一批把真正的渲染核心改成 React：

- `src/shared/slots.js`
- `src/plugins/ui-slots/client.js`
- `src/plugins/ui-renderer/client.js`
- `src/plugins/ui-layout/client.js`
- `src/plugins/ui-sidebar/client.js`
- `src/plugins/ui-demo-a-panel/client.js`
- `ui-demo-panel` 和 `ui-plugin-manager` 删除临时桥接

后端和插件仍然使用普通 JS，仍然没有 JSX、没有 TypeScript。

---

## 一、改动前的问题

前 3 批里，槽位系统还是 DOM 版：

```js
const node = entry.component({ ...props, id, renderSlot })
fragment.append(node)
return fragment
```

所以 React 页面需要临时桥接：

```js
function DemoPage() {
  const container = document.createElement('div')
  const root = ReactDOMClient.createRoot(container)
  root.render(React.createElement(DemoContent))
  return container
}
```

这样每切一次页面就多创建一个 React root，而且不是真正的 React 组件树。

---

## 二、改动后的整体流程

```text
boot.ts 等 uiRenderer 服务就绪
  → uiRenderer.mount(#root)
  → ReactDOMClient.createRoot(#root).render(<RootView />)
  → RootView 返回 renderSlot('root', {})
  → RootView 里渲染 AppFrame（来自 ui-layout）
  → AppFrame 渲染：
      renderSlot('sidebar', {})
      renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' })
  → 每个槽位里的组件都用 React.createElement 生成 React 元素
  → 全部由同一个 React 根渲染
```

现在槽位里保存的组件都是 React 组件，不再返回 DOM 元素。

---

## 三、逐个文件说明

### 1. `src/shared/slots.js`

创建槽位记录表时需要传入共享 React：

```js
export function createSlotRegistry(React) {
  ...
}
```

`renderSlot` 不再调用组件函数，而是交给 `React.createElement`：

```js
const elements = []
for (const entry of list) {
  if (!entry.component) continue

  elements.push(React.createElement(entry.component, {
    ...props,
    key: entry.options.id ?? entry.options.key ?? elements.length,
    id: entry.options.id,
    renderSlot,
  }))
}

if (kind === 'single') return elements[0] ?? null
return React.createElement(React.Fragment, null, ...elements)
```

为什么不能直接写 `entry.component(props)`：

- React 组件里会使用 `useState`、`useEffect` 等 Hooks
- Hooks 必须由 React 在渲染该组件时调用
- 自己手动调用组件函数，Hooks 找不到所属的组件，会报错

所以必须用 `React.createElement` 生成 React 元素，再由 React 负责调用组件。

返回值也变了：

- `single`：返回一个 React 元素，没有组件时返回 `null`
- `list` / `keyed`：返回一个 `React.Fragment`，里面装着选中的组件元素

### 2. `src/plugins/ui-slots/client.js`

因为 `createSlotRegistry` 需要 React，所以 `ui-slots` 增加对 `react` 服务的依赖：

```js
export const inject = ['react']

export function apply(ctx) {
  const { React } = ctx.get('react')
  ctx.provide('slots', createSlotRegistry(React))
}
```

### 3. `src/plugins/ui-renderer/client.js`

依赖变成 `['slots', 'react']`。

挂载方式从手动拼 DOM：

```js
container.replaceChildren(slots.renderSlot('root', {}))
```

改成创建 React 根：

```js
function RootView() {
  return slots.renderSlot('root', {})
}

mount(container) {
  container.replaceChildren()
  const root = ReactDOMClient.createRoot(container)
  root.render(React.createElement(RootView))
}
```

### 4. `src/plugins/ui-layout/client.js`

- `inject` 增加 `react`
- `ConversationPage` 改为返回 React 元素
- `AppFrame` 改为 React 组件

AppFrame 用 `useState` 保存当前面板 id，用 `useEffect` 订阅 layout 变化：

```js
function AppFrame({ renderSlot }) {
  const [activePanelId, setActivePanelId] = React.useState(() => layout.activePanelId)

  React.useEffect(
    () => layout.subscribe(() => setActivePanelId(layout.activePanelId)),
    [layout],
  )

  return React.createElement(
    'div',
    { className: 'app-frame' },
    React.createElement('aside', { className: 'sidebar-column' }, renderSlot('sidebar', {})),
    React.createElement(
      'main',
      { className: 'main-column' },
      renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' }),
    ),
  )
}
```

这里从旧的 `ctx.effect(() => layout.subscribe(renderMain))` 换成了 React 的 `useEffect`：

- 旧方式：手动调用 `replaceChildren(renderSlot(...))` 重画主区域
- 新方式：`setActivePanelId` 更新状态，React 自动重新渲染 AppFrame

### 5. `src/plugins/ui-sidebar/client.js`

- `inject` 增加 `react`
- `SidebarRoot` 改为 React 组件

用两个 `useState` 保存界面数据：

```js
const [entries, setEntries] = React.useState(() => slots.entriesOfSlot('sidebar.panellist'))
const [activePanelId, setActivePanelId] = React.useState(() => layout.activePanelId)
```

用两个 `useEffect` 分别订阅：

```js
React.useEffect(
  () => layout.subscribe(() => setActivePanelId(layout.activePanelId)),
  [layout],
)

React.useEffect(
  () => slots.subscribe('sidebar.panellist', () => {
    setEntries(slots.entriesOfSlot('sidebar.panellist'))
  }),
  [slots],
)
```

`useEffect` 如果返回一个函数，React 会在组件卸载或依赖变化时调用它，正好用来取消订阅。

列表渲染时每个按钮加 `key: id`：

```js
React.createElement('button', {
  key: id,
  className: `panel-row${active ? ' active' : ''}`,
  onClick: () => layout.selectPanel(id),
}, label)
```

### 6. `src/plugins/ui-demo-a-panel/client.js`

`DemoPage` 改成 React 组件，直接返回 React 元素。

心跳定时器仍然由 `ctx.effect` 管理，而不是 React 的 `useEffect`：

- `ctx.effect` 管的是**插件生命周期**（停用插件时清理）
- `useEffect` 管的是**React 组件生命周期**（组件卸载时清理）

两者职责不同。

### 7. 删除临时桥接

`ui-demo-panel` 和 `ui-plugin-manager` 都删除了：

```js
const container = document.createElement('div')
const root = ReactDOMClient.createRoot(container)
root.render(...)
return container
```

现在直接把 React 组件注册到 `main` 槽位：

```js
slots.register({ name: 'main', key: PANEL_ID }, DemoPage)
slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage)
```

---

## 四、验证

```bash
npm run typecheck
npm run build:web
npm start
```

打开 `http://127.0.0.1:3100`：

1. 首页正常显示欢迎页
2. 点击「我的演示」，显示 React 槽位直接渲染的页面
3. 点击「插件」，插件管理页正常显示
4. 停用 `ui-demo-a-panel`：
   - 状态变成「已停用」
   - 左侧「我的演示a」入口消失
5. 再启用：
   - 状态变成「运行中」
   - 左侧入口恢复
6. 点击「我的演示a」，页面正常显示
7. 点击左上角品牌按钮，回到默认欢迎页
8. Console 没有报错

---

## 五、当前架构

| 部分 | 实现方式 |
| --- | --- |
| 共享 React | `ui-react` 插件提供 |
| 槽位系统 | `slots.js` 返回 React 元素 |
| 根挂载 | `ui-renderer` 用 `createRoot` |
| 页面外框 | `ui-layout` 的 `AppFrame` React 组件 |
| 左侧导航 | `ui-sidebar` 的 `SidebarRoot` React 组件 |
| 页面插件 | React 组件函数，返回 `React.createElement(...)` |
| 插件注册清理 | 仍然是插件自己的 `ctx.effect` |
| 界面订阅清理 | 改为 React 的 `useEffect` 返回取消订阅函数 |
| 后端 / 插件语言 | 仍然是普通 JS，没有 JSX / TS |

后续可选的第 5 批：

- 给插件加 JSX 构建（仍然可以是 JS，不必用 TS）
- 或者做真实 DSH 那样的模块表 `__ModuleLoader__`
