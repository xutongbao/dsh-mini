# 06 用 Vite 构建前端外壳（只改构建这一步）

> 说明：这一篇完成时浏览器入口还是 `boot.js`；下一篇 [07-用TypeScript编写Vite外壳.md](./07-用TypeScript编写Vite外壳.md) 会把入口改成 `boot.ts`，Vite 构建流程和本文讲的内容不变。

这一篇只做一件事：**给 dsh-mini 加上 Vite，用 Vite 打包浏览器外壳 `index.html + boot.js + styles.css`**。

不引入 React，不引入 TypeScript，不改槽位、Cordis、插件逻辑。

---

## 一、为什么先只做 Vite

之前一次性改成 React + TSX + tsdown + Vite + 模块表，涉及的概念太多：

- React 组件怎么写
- JSX/TSX 怎么编译
- 插件为什么不能被 Vite 一起打包
- 运行时模块表 `__ModuleLoader__` 是什么

而 Vite 本身和 React 没有关系，它可以只做「构建」这件事。

所以这次把目标缩小为：

> 源码怎么经过 Vite 构建，变成 Host 可以发给浏览器的文件。

---

## 二、改动前后的流程

### 改动前

```text
node src/host/main.mjs
  → host-webserver 返回 src/web/index.html
  → 浏览器加载 /web/boot.js、/web/styles.css
  → boot.js 动态 import /plugins/<id>/client.js
  → 插件 client.js 再 import /shared/dom.js、/shared/slots.js
```

所有文件都是浏览器直接请求源码，没有构建步骤。

### 改动后

```text
npm run build:web（vite build）
  → 把 src/web/index.html、src/web/boot.js、src/web/styles.css 打包到 dist/
  → 生成：
       dist/web/index.html
       dist/assets/index-xxxx.js
       dist/assets/index-xxxx.css

npm start
  → 先执行 build:web，再运行 node src/host/main.mjs
  → host-webserver 返回 dist/web/index.html
  → 浏览器加载 /assets/index-xxxx.js 和 /assets/index-xxxx.css
  → boot.js 仍然动态 import /plugins/<id>/client.js
  → 插件 client.js 仍然直接 import /shared/dom.js、/shared/slots.js
```

注意：

- **只有网页外壳经过 Vite 打包**
- 插件的 `client.js` 仍然由 `host-webserver` 原样返回
- 插件直接 import 的 `/shared/*.js` 也仍然原样返回
- `window.__DSH_BOOT__` 仍然由 Host 在运行时写进 HTML

---

## 三、改了哪些文件

### 1. `package.json`

新增 `build:web` 脚本和 `vite` 开发依赖：

```json
"scripts": {
  "build:web": "vite build",
  "start": "npm run build:web && node src/host/main.mjs"
},
"devDependencies": {
  "vite": "^6.4.3"
}
```

`npm start` 会自动先构建再启动，所以以前的启动方式不用变。

### 2. 新增 `vite.config.js`

核心配置很少：

```js
export default defineConfig({
  root: 'src',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./src/web/index.html', import.meta.url)),
    },
  },
})
```

几个字段的意思：

- `root: 'src'`：Vite 从 `src` 目录开始找文件。源码里写的是 `/web/styles.css`、`/shared/context.js`，Vite 会把以 `/` 开头的路径当成「相对 root」，所以刚好能找到 `src/web/styles.css` 和 `src/shared/context.js`
- `outDir: '../dist'`：输出到项目根目录的 `dist/`
- `emptyOutDir: true`：每次构建先清空 `dist/`，避免旧文件残留
- `input`：入口 HTML 是 `src/web/index.html`。Vite 会沿着 HTML 里的 `<script>` 和 `<link>` 找到要打包的 JS 和 CSS

因为入口 HTML 相对于 root 的路径是 `web/index.html`，所以构建后是：

```text
dist/web/index.html
dist/assets/index-xxxx.js
dist/assets/index-xxxx.css
```

### 3. `src/web/boot.js`

只给动态 import 加了 `/* @vite-ignore */`：

```js
const mod = await import(/* @vite-ignore */ item.url)
```

为什么要加？

因为 `item.url` 是运行时从 `window.__DSH_BOOT__` 读出来的变量，Vite 打包时不可能知道它是什么地址。

`/* @vite-ignore */` 是在告诉 Vite：

> 这行动态 import 保留原样，不要尝试提前分析或打包它。

插件的加载时机仍然是浏览器运行时，没有被 Vite 提前打进去。

### 4. `src/plugins/host-webserver/host.mjs`

做了两处调整：

1. 首页从 `src/web/index.html` 改成读取 `dist/web/index.html`
2. 静态文件路由从 `/web/*`、`/shared/*` 改成 `/assets/*`、`/shared/*`

其中：

- `/assets/*` 读取 `dist/assets/`
- `/shared/*` 仍然直接读取源码 `src/shared/`

因为插件 `client.js` 还在直接 import `/shared/dom.js`，这些文件不经过 Vite，所以 Host 还要继续提供它们。

### 5. `src/web/index.html`

源码里的 `<script>` 和 `<link>` 路径不用变，仍然是：

```html
<link rel="stylesheet" href="/web/styles.css" />
...
<script type="module" src="/web/boot.js"></script>
```

构建后 Vite 会：

- 把 `styles.css` 打包进 `dist/assets/index-xxxx.css`
- 把 `boot.js` 打包进 `dist/assets/index-xxxx.js`
- 在 `dist/web/index.html` 里自动插入指向它们的标签

`<title>` 占位文字和 `<!-- BOOT_DATA -->` 注释会保留下来，之后仍然由 `host-webserver` 在运行时替换：

```js
const html = (await readFile(join(rootDir, 'dist/web/index.html'), 'utf8'))
  .replace('{{SITE_TITLE}}', title)
  .replace('<!-- BOOT_DATA -->', boot)
```

---

## 四、怎么验证

### 1. 只构建

```bash
npm run build:web
```

看到类似输出就说明成功：

```text
dist/web/index.html
dist/assets/index-xxxx.css
dist/assets/index-xxxx.js
```

### 2. 启动并访问

```bash
npm start
```

打开 `http://127.0.0.1:3100`：

- 页面标题来自 YAML 配置
- 浏览器请求的是 `/assets/index-xxxx.js`
- 插件的 `/plugins/<id>/client.js` 仍然能在 Network 里看到
- 页面交互：切换侧边栏、插件管理页启停「我的演示a」都和以前一样

---

## 五、和真实 DSH 的关系

真实 DSH 也是这样拆的：

- `apps/web` 用 Vite 构建网页外壳
- 插件的 `client.js` 不是 Vite 打包的，由单独的构建流程生成，运行时再由模块系统加载
- 真实 DSH 的 `apps/web/vite.config.ts` 还专门禁止直接运行纯 `vite` 开发服务器，因为纯 Vite 拿不到 `window.__DSH_BOOT__`

对应到 dsh-mini：

| dsh-mini | 真实 DSH |
| --- | --- |
| `vite.config.js` | `apps/web/vite.config.ts` |
| `vite build` 打包 `src/web/*` | `apps/web` 的 `vite build` |
| `host-webserver` 注入 `window.__DSH_BOOT__` | Host 注入启动清单 |
| 插件 `client.js` 原样由 Host 提供 | 插件由独立构建产物通过模块表加载 |

---

## 六、这一步刻意没有做的事

- 没有引入 React
- 没有引入 TypeScript / TSX
- 没有引入 tsdown
- 没有引入运行时模块表 `__ModuleLoader__`
- 没有做 Vite 开发服务器 / HMR（当前启动依赖 Host 注入 `__DSH_BOOT__`，纯 `vite` dev server 不经过 Host，直接启动会缺少插件名单）

这一步只理解一件事就够了：

> **Vite 负责把「网页外壳」从源码构建成 `dist` 里的文件；Host 负责在运行时注入插件名单，并把 `dist`、插件文件、共享 JS 一起提供给浏览器。**
