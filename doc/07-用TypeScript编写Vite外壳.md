# 07 用 TypeScript 编写 Vite 外壳

上一篇给项目加上了 Vite，打包的是浏览器外壳：

```text
src/web/index.html
src/web/boot.js
src/web/styles.css
```

这一篇只把其中的 `boot.js` 改成 `boot.ts`，其他都不动：

- 不引入 React
- 不改插件 `client.js`
- 不改 `src/shared/*.js`
- 不改 Host 逻辑

---

## 一、为什么只有 boot.js 能直接改成 TS

当前构建分工是：

```text
Vite 负责打包：
  src/web/index.html
  src/web/boot.ts
  src/web/styles.css
  （以及 boot.ts 里 import 的 src/shared/context.js）

host-webserver 原样返回：
  /plugins/<id>/client.js
  /shared/dom.js
  /shared/slots.js
```

浏览器只能执行 JS，不能直接执行 TS。

所以：

- 被 Vite 打包的文件，可以写成 `.ts`，因为构建时会先转换成 JS
- 插件文件没有经过 Vite，仍然是浏览器直接请求的 `.js`，暂时不能改 `.ts`

这也是真实 DSH 的边界：外壳用 Vite 构建，插件需要单独的构建流程。

---

## 二、改了哪些文件

### 1. 重命名入口

```text
src/web/boot.js  →  src/web/boot.ts
```

`src/web/index.html` 里的入口跟着改：

```html
<script type="module" src="/web/boot.ts"></script>
```

### 2. `boot.ts` 里增加类型

之前是普通 JS：

```js
const defs = new Map()
const handles = new Map()

async function loadDefinition(id) {
  ...
}
```

现在给常用数据补上类型：

```ts
interface BootPlugin {
  id: string
  name: string
  url: string
  toggleable?: boolean
}

interface BootData {
  plugins: BootPlugin[]
}

const defs = new Map<string, PluginDefinition>()
const handles = new Map<string, PluginHandle>()

async function loadDefinition(id: string): Promise<PluginDefinition> {
  ...
}
```

这些类型只在开发和检查时存在，Vite 构建时会全部删掉，不会进入最终 JS。

### 3. 给 window 补上类型

`window.__DSH_BOOT__` 和 `window.__miniDispose` 是项目运行时自己挂到 `window` 上的，浏览器自带的类型里没有它们。

所以 `boot.ts` 里用 `declare global` 告诉 TypeScript：

```ts
declare global {
  interface Window {
    __DSH_BOOT__?: BootData
    __miniDispose?: () => void
  }
}
```

### 4. 处理可能为空的值

`document.getElementById('root')` 的返回类型是 `HTMLElement | null`，`window.__DSH_BOOT__` 也可能不存在。

所以先判断，再保存成确定类型的常量：

```ts
const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('找不到 index.html 里的 #root 容器')
const root: HTMLElement = rootElement

const boot = window.__DSH_BOOT__
if (!boot) throw new Error('缺少 window.__DSH_BOOT__，请通过 npm start 访问页面')
const bootData: BootData = boot
```

### 5. 新增 `tsconfig.json`

`tsconfig.json` 是 TypeScript 的配置文件，几个关键项：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "allowJs": true,
    "checkJs": false,
    "noEmit": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"]
  },
  "include": ["src/web/**/*.ts"]
}
```

重点：

- `strict: true`：开启严格类型检查
- `allowJs: true`：允许 `.ts` 文件 import 普通 `.js` 文件（例如 `src/shared/context.js`）
- `checkJs: false`：不检查 `.js` 文件内部
- `noEmit: true`：`tsc` 只检查类型，不生成 JS；生成 JS 仍然交给 Vite
- `lib` 里的 `DOM`：提供 `window`、`document`、`HTMLElement` 等浏览器类型

### 6. `package.json` 增加 typecheck 脚本

```json
"scripts": {
  "build:web": "vite build",
  "typecheck": "tsc --noEmit",
  "start": "npm run build:web && node src/host/main.mjs"
}
```

分工：

- `npm run typecheck`：用 `tsc` 检查类型错误
- `npm run build:web`：用 Vite 把 TS 转成 JS 并打包
- `npm start`：先构建，再启动 Host

---

## 三、怎么验证

```bash
npm run typecheck
npm run build:web
npm start
```

打开 `http://127.0.0.1:3100`：

- 页面正常渲染
- 侧边栏、插件管理页行为不变
- 浏览器 Network 里加载的仍然是 `/assets/index-xxxx.js`，不会请求 `.ts` 文件

可以故意把 `boot.ts` 里某个类型改错，再执行 `npm run typecheck`，观察 `tsc` 报错；Vite 构建仍然只负责转换和打包。

---

## 四、为什么插件暂时不能直接改 TS

因为插件的加载地址是：

```text
/plugins/<id>/client.js
```

这个文件是 `host-webserver` 直接从磁盘读取后发给浏览器的，没有经过 Vite 转换。

如果直接改成 `client.ts`，浏览器拿到 TypeScript 代码后无法执行。

要解决这个问题，下一步需要给插件增加单独的构建步骤（真实 DSH 使用 `tsdown` 构建插件），让插件也先编译成 JS 再提供给浏览器。

---

## 五、这一步的边界

| 部分 | 当前语言 | 是否经过 Vite |
| --- | --- | --- |
| `src/web/boot.ts` | TypeScript | 是 |
| `src/web/index.html` | HTML | 是 |
| `src/web/styles.css` | CSS | 是 |
| `src/shared/context.js` | JavaScript | 被 boot.ts import，会一起打进外壳 |
| `src/plugins/*/client.js` | JavaScript | 否，Host 原样返回 |
| `src/shared/dom.js`、`slots.js` | JavaScript | 否，插件直接 import |

所以这一步只验证一件事：

> **Vite 打包范围内的文件可以写 TypeScript；打包范围外的运行时插件文件仍然是浏览器直接加载的 JS。**
