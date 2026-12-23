# 08 第 1 批：引入 React 和 ui-react 插件

这一批只做一件事：**把共享的 React 19 加载进页面，并通过 `ui-react` 插件提供出来**。

现有界面不改：

- `ui-layout`、`ui-sidebar`、`ui-renderer` 仍是原来的 DOM 代码
- 所有面板仍是原来的 `h()` + 原生 DOM
- 后端和所有插件仍然使用 JS，没有引入 TSX，也没有改插件构建方式

---

## 一、为什么需要 ui-react 插件

真实 DSH 里有一个 `packages/client/ui-react` 插件，专门负责提供共享的 React。

原因很简单：

- 插件之间需要共用**同一份 React**
- 如果每个插件各打包一份 React，页面里就有多个 React 实例
- 多个 React 实例一起使用时，Hooks 会报 `Invalid hook call`

所以 React 本身也作为一个插件来提供：

```text
ui-react 插件
  → 加载 React
  → 通过 ctx.provide('react', ...) 提供出去
  → 其他插件 inject: ['react']，用 ctx.get('react') 拿到
```

---

## 二、当前还没法直接 import 'react'

现在插件的加载方式是：

```text
浏览器
  → import('/plugins/ui-react/client.js')
  → host-webserver 从磁盘原样返回这个文件
```

插件文件没有经过 Vite，浏览器也不认识 npm 包名。所以插件里不能直接写：

```js
import React from 'react' // 浏览器会报错
```

第 1 批先用一个最简单的办法：

1. Vite 额外打包一个共享 React 文件 `dist/assets/react.js`
2. `ui-react` 插件直接 `import '/assets/react.js'`
3. 插件把拿到的 React 通过 `ctx.provide('react', ...)` 提供出去

以后如果要做真实 DSH 那样的模块表，再替换这一步，但「由一个 ui-react 插件提供共享 React」这个思路不变。

---

## 三、改了哪些文件

### 1. `package.json`

安装 React 19：

```json
"dependencies": {
  "react": "^19.3.1",
  "react-dom": "^19.3.1",
  "yaml": "^2.8.1"
}
```

### 2. 新增 `src/web/react-entry.js`

这是专门给 Vite 打包用的入口：

```js
import * as React from 'react'
import * as ReactDOMClient from 'react-dom/client'
import * as JsxRuntime from 'react/jsx-runtime'

export { React, ReactDOMClient, JsxRuntime }
```

为什么导出三个：

- `React`：组件、`createElement`、Hooks 等
- `ReactDOMClient`：`createRoot`，以后用来把 React 渲染到页面
- `JsxRuntime`：以后插件用 JSX 时需要的运行时

### 3. `vite.config.js`

在 `rollupOptions.input` 里增加第二个入口：

```js
input: {
  index: fileURLToPath(new URL('./src/web/index.html', import.meta.url)),
  react: fileURLToPath(new URL('./src/web/react-entry.js', import.meta.url)),
}
```

并把 React 入口的输出文件名固定为 `/assets/react.js`：

```js
output: {
  entryFileNames: (chunk) => (
    chunk.name === 'react' ? 'assets/react.js' : 'assets/[name]-[hash].js'
  ),
}
```

为什么固定文件名：

- 普通插件的 `client.js` 是原样提供给浏览器的
- 它里面要写 `import '/assets/react.js'`
- 如果 React 文件名每次构建都带 hash，插件就不知道要 import 哪个地址

还需要：

```js
preserveEntrySignatures: 'exports-only'
```

告诉 Rollup 保留入口文件 `export` 出来的内容，否则 `react-entry.js` 导出的函数可能被当作无用代码删掉。

### 4. 新增 `src/plugins/ui-react/plugin.json`

声明它是一个浏览器端插件：

```json
{
  "name": "ui-react",
  "dsh": { "client": { "platform": "web", "entry": "client.js" } }
}
```

### 5. 新增 `src/plugins/ui-react/client.js`

```js
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'

export const inject = []

export function apply(ctx) {
  ctx.provide('react', { React, ReactDOMClient, JsxRuntime })
  console.log(`[ui-react] 已提供共享 React ${React.version}`)
}
```

它做的事情很少：

- `inject = []`：不依赖任何其他服务，加载后马上执行
- 把 React 相关模块放进 `react` 服务
- 打印一行日志，证明 React 真的加载成功了

其他插件以后就可以这样用：

```js
export const inject = ['react']

export function apply(ctx) {
  const { React, ReactDOMClient } = ctx.get('react')
  // 使用同一份共享 React
}
```

### 6. `bundles/web-app/cordis.patch.yml`

把 `ui-react` 放到浏览器插件名单最前面：

```yaml
- id: ui-react
  name: ui-react

- id: ui-slots
  name: ui-slots
```

这样它会先被 `boot.ts` 加载，并执行 `provide('react', ...)`。

---

## 四、怎么验证

```bash
npm run typecheck
npm run build:web
npm start
```

打开 `http://127.0.0.1:3100`：

1. 页面和以前完全一样，侧边栏、插件管理、演示面板都正常
2. 打开浏览器 Console 能看到：

   ```text
   [ui-react] 已提供共享 React 19.3.1
   [boot] 界面挂载完成
   ```

3. Network 里能看到：
   - `/assets/react.js` 加载成功
   - `/plugins/ui-react/client.js` 加载成功

4. 构建产物里有：

   ```text
   dist/assets/react.js
   dist/assets/index-xxxx.js
   dist/assets/index-xxxx.css
   dist/web/index.html
   ```

---

## 五、这一批刻意没有做的事

- 没有改任何界面组件
- 没有使用 React 渲染页面
- 没有写 JSX
- 没有引入 TSX / TypeScript 插件
- 没有引入真实 DSH 的模块表

下一批可以先拿 `ui-demo-panel` 一个最小页面做 React 试点，其他页面继续用 DOM。
