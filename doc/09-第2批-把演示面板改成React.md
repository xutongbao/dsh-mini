# 09 第 2 批：把最小面板 `ui-demo-panel` 改成 React

第 1 批已经通过 `ui-react` 插件提供了共享 React。

这一批只改一个插件：

```text
src/plugins/ui-demo-panel/client.js
```

其他插件和整个 DOM 渲染链路都不动：

- `ui-layout`、`ui-sidebar`、`ui-renderer` 仍然是原生 DOM
- `ui-plugin-manager`、`ui-demo-a-panel` 仍然是原生 DOM
- `src/shared/slots.js` 仍然返回 DOM 节点
- 后端、插件仍然使用普通 JS

---

## 一、改动前

原来的 `ui-demo-panel` 是这样的：

```js
import { h } from '/shared/dom.js'

export const inject = ['slots']

export function apply(ctx) {
  const slots = ctx.get('slots')

  function DemoPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '3这是我自己的面板'),
      h('p', {}, '改改这个文件保存再刷新，看看效果。'),
    )
  }

  // 往 main 槽位注册 DemoPage
  ...
}
```

槽位系统对页面函数的要求是：

```text
调用 pageFunction(props) → 返回一个 DOM 元素
```

`renderSlot` 会把它返回的 DOM 节点放进 `DocumentFragment`，最后拼到页面上。

---

## 二、改动后

### 1. 增加对 react 服务的依赖

```js
export const inject = ['slots', 'react']
```

第 1 批的 `ui-react` 已经提供了 `react` 服务，所以这里可以拿到：

```js
const { React, ReactDOMClient } = ctx.get('react')
```

### 2. 用一个 React 组件写页面内容

因为插件的 `client.js` 没有经过构建，浏览器不认识 JSX，所以先用 `React.createElement`：

```js
function DemoContent() {
  return React.createElement(
    'div',
    { className: 'page' },
    React.createElement('h1', {}, '3这是我自己的面板'),
    React.createElement('p', {}, '改改这个文件保存再刷新，看看效果。'),
    React.createElement('p', {}, '这个页面已经由 React 渲染，其他页面暂时还是原生 DOM。'),
  )
}
```

`DemoContent` 就是一个普通的 React 函数组件：

- 没有参数
- 返回 React 元素
- 以后可以在这里用 `useState`、`useEffect` 等 Hooks

### 3. 用临时桥接兼容旧的槽位系统

槽位系统现在仍然要求页面函数返回 DOM 元素，而 React 组件返回的是 React 元素，两者不能直接对接。

所以 `DemoPage` 做一个临时转换：

```js
function DemoPage() {
  const container = document.createElement('div')
  const root = ReactDOMClient.createRoot(container)
  root.render(React.createElement(DemoContent))
  return container
}
```

执行过程：

```text
slots.renderSlot('main', ..., { entryKey: 'demo' })
  → 调用 DemoPage()
      → 创建普通 div 作为容器
      → createRoot(container)
      → root.render(<DemoContent />)   // 把 React 组件画进容器
      → 返回 container                // 槽位系统把它当成普通 DOM 节点处理
  → 主区域显示 React 渲染出来的内容
```

这就是本批所谓的“临时桥接”：

- 槽位系统不用改
- 其他插件不用改
- 只把 React 当作一个“页面内容渲染器”挂到现有 DOM 流程里

---

## 三、为什么先改这个最小面板

`ui-demo-panel` 最简单：

- 只有一个静态页面
- 没有定时器
- 没有内部状态
- 没有手动 `replaceChildren()`

最适合作为第一个 React 试点。

真正适合展示 React 优势的是下一批的 `ui-plugin-manager`：

- 现在它要自己维护 DOM 列表、手动调用 `renderList()`
- 改成 React 后可以用 `useState` 自动更新界面

---

## 四、验证

```bash
npm run typecheck
npm run build:web
npm start
```

打开 `http://127.0.0.1:3100`：

1. 打开页面，默认「欢迎使用迷你版 Harness」仍正常显示
2. 点击左侧「我的演示」，能看到：
   - `3这是我自己的面板`
   - `这个页面已经由 React 渲染，其他页面暂时还是原生 DOM。`
3. 点击「插件」，插件管理页面正常
4. 再点回「我的演示」，React 页面仍然正常
5. Console 没有报错，`[ui-react] 已提供共享 React 19.3.1` 正常输出

---

## 五、本批的边界和后续

本批只说明：

> **插件可以从 `ui-react` 拿到共享 React，用 React 写组件，再通过一个临时容器接回现有 DOM 槽位。**

还没有解决的事：

- 插件仍然不能用 JSX，只能 `React.createElement`
- 其他面板仍然是 DOM
- `ui-demo-panel` 每次切回来都会新建一个 React root，还没有卸载逻辑
- 槽位系统本身仍然只认识 DOM 节点

这些问题留到后续批次：

- 第 3 批：`ui-plugin-manager` 改为 React，引入 `useState` 等 Hooks
- 第 4 批：把 `ui-renderer`、`ui-layout`、`ui-sidebar`、`slots.js` 改成真正的 React 槽位渲染，去掉这里的临时桥接
- 第 5 批（可选）：给插件加 JSX 构建
