# 10 第 3 批：把插件管理页 `ui-plugin-manager` 改成 React

第 2 批把最小的静态面板 `ui-demo-panel` 改成了 React。

这一批改一个带交互和状态的页面：

```text
src/plugins/ui-plugin-manager/client.js
```

其他插件仍然不动：

- `ui-layout`、`ui-sidebar`、`ui-renderer` 仍是原生 DOM
- `ui-demo-a-panel` 仍是原生 DOM
- 槽位系统仍然返回 DOM 节点
- 插件仍然用普通 JS，没有 JSX、没有 TypeScript

---

## 一、改动前：手动操作 DOM

原来的插件管理页思路是：

```js
function PluginManagerPage() {
  const list = h('div', { className: 'plugin-list' })

  function renderList() {
    list.replaceChildren()
    for (const plugin of pluginControl.list().filter((p) => p.toggleable)) {
      list.append(h('div', { className: 'plugin-item' }, ...))
    }
  }

  renderList()
  return h('div', { className: 'page' }, ..., list)
}
```

点击停用/启用按钮时：

1. 调用 `pluginControl.disable()` 或 `pluginControl.enable()`
2. 手动调用 `renderList()`
3. `renderList()` 里手动 `replaceChildren()` 清空列表，再重新 `append` 每一项

界面更新完全靠代码自己记得调用 `renderList()`。

---

## 二、改动后：用 useState 管理状态

### 1. 依赖 react 服务

```js
export const inject = ['slots', 'pluginControl', 'react']

const { React, ReactDOMClient } = ctx.get('react')
```

### 2. 用 useState 保存插件列表

```js
function PluginManagerContent() {
  const [plugins, setPlugins] = React.useState(readToggleablePlugins)
  ...
}
```

- `plugins`：当前的插件列表
- `setPlugins`：更新列表的函数
- `readToggleablePlugins`：初始值读取函数，只在第一次渲染时执行

当状态更新时，React 会自动重新执行 `PluginManagerContent()`，画出新的列表。

### 3. 切换插件后更新状态

```js
async function togglePlugin(plugin) {
  if (plugin.active) {
    pluginControl.disable(plugin.id)
  } else {
    await pluginControl.enable(plugin.id)
  }
  setPlugins(readToggleablePlugins())
}
```

现在不需要 `replaceChildren()` 和 `renderList()` 了：

```text
点击按钮
  → togglePlugin(plugin)
  → disable / enable
  → setPlugins(新列表)
  → React 发现 plugins 变了
  → 自动重新渲染 PluginManagerContent
  → 状态文字和按钮文字自动更新
```

### 4. 列表项加 key

```js
React.createElement(
  'div',
  { className: 'plugin-item', key: plugin.id },
  ...
)
```

`key` 是 React 区分列表中每一项的编号，帮助 React 准确知道哪一项发生了变化。

### 5. 仍然是临时桥接

和 `ui-demo-panel` 一样，因为槽位系统目前要求页面函数返回 DOM 元素，所以还需要：

```js
function PluginManagerPage() {
  const container = document.createElement('div')
  const root = ReactDOMClient.createRoot(container)
  root.render(React.createElement(PluginManagerContent))
  return container
}
```

---

## 三、为什么能直接用 Hooks

`React.useState` 等 Hooks 能正常工作，有一个前提：

> 页面里只有一份 React。

这份 React 来自第 1 批的 `ui-react` 插件。`ui-demo-panel`、`ui-plugin-manager` 都从 `ctx.get('react')` 拿同一个 React，所以不会出现两份 React 导致的 `Invalid hook call`。

另外 Hooks 必须写在 React 组件函数内部：

```js
// 正确：写在组件函数里
function PluginManagerContent() {
  const [plugins, setPlugins] = React.useState(...)
}

// 错误：不要写在普通函数里
function helper() {
  const [x] = React.useState(0)
}
```

---

## 四、验证

```bash
npm run typecheck
npm run build:web
npm start
```

打开页面后：

1. 点击左侧「插件」，显示插件管理页
2. 列表里有两个可启停插件：
   - `ui-demo-panel`：运行中
   - `ui-demo-a-panel`：运行中
3. 点击 `ui-demo-a-panel` 的「停用」：
   - 状态变成「已停用」
   - 按钮变成「启用」
   - 左侧「我的演示a」入口消失
4. 再点击「启用」：
   - 状态变成「运行中」
   - 按钮变成「停用」
   - 左侧「我的演示a」入口恢复
5. Console 没有报错

---

## 五、本批的边界

- 仍然使用 `React.createElement`，没有 JSX
- 仍然用临时桥接接入现有 DOM 槽位
- 其他面板仍然保持原生 DOM
- 下一批才把 `ui-renderer`、`ui-layout`、`ui-sidebar`、`slots.js` 改成真正的 React 槽位渲染
