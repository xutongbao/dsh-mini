# 18 第 10 批：用 tsdown 替换 esbuild

前面插件的构建方式是：

```text
src/plugins/<插件>/client.ts(x)
  → scripts/build-plugins.mjs（调用 esbuild）
  → src/plugins/<插件>/lib/client.js
```

DSH 的插件构建用的是 tsdown（基于 Rolldown），每个包有 `tsdown.config.ts`。为了和 DSH 保持一致、也为了学习 tsdown，这一批把 mini 的插件构建从 esbuild 换成了 tsdown。

---

## 一、改之前和改之后

| 方面 | 改之前 | 改之后 |
| --- | --- | --- |
| 构建工具 | esbuild | tsdown（基于 Rolldown） |
| 构建入口 | `scripts/build-plugins.mjs` | `tsdown.config.ts` |
| 启动构建 | `node scripts/build-plugins.mjs` | `tsdown` |
| 监听模式 | `node scripts/build-plugins.mjs --watch` | `tsdown --watch` |
| dev 脚本 | 调用 `scripts/build-plugins.mjs` | 调用 tsdown CLI |
| 依赖 | `esbuild` | `tsdown`、`@types/node` |

`scripts/build-plugins.mjs` 已经删除，`package.json` 的脚本变成：

```json
{
  "build:plugins": "tsdown",
  "watch:plugins": "tsdown --watch"
}
```

---

## 二、`tsdown.config.ts` 做了什么

`tsdown.config.ts` 会扫描 `src/plugins` 下的每个插件目录，找 `client.tsx`、`client.ts` 或 `client.jsx`，然后为每个插件生成一份配置：

```ts
{
  name: `plugin-${entry.name}`,
  entry: { client: join(pluginDir, sourceName) },
  outDir: join(pluginDir, 'lib'),
  format: 'esm',
  platform: 'browser',
  unbundle: true,
  clean: false,
  dts: false,
  fixedExtension: false,
  banner: {
    js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
  },
  deps: {
    neverBundle: [/^\/assets\//, /^\/shared\//],
  },
  inputOptions: {
    transform: {
      jsx: {
        runtime: 'classic',
        pragma: 'React.createElement',
        pragmaFrag: 'React.Fragment',
      },
    },
  },
}
```

各选项的作用：

| 选项 | 作用 |
| --- | --- |
| `entry` | 入口文件，这里固定用 `client` 作为名字，输出就是 `client.js` |
| `outDir` | 输出到插件自己的 `lib/` 目录 |
| `format: 'esm'` | 输出 ES Module，浏览器能直接 `import` |
| `platform: 'browser'` | 按浏览器环境构建 |
| `unbundle: true` | 不打包依赖，只做 TS/JSX → JS 的转换 |
| `clean: false` | 不自动清空输出目录 |
| `dts: false` | 不在构建时生成类型声明，类型检查交给 `npm run typecheck` |
| `fixedExtension: false` | 输出 `.js` 而不是 `.mjs` |
| `banner` | 在生成文件顶部加“自动生成，不要直接改”的提示 |
| `deps.neverBundle` | `/assets/*` 和 `/shared/*` 是浏览器运行时地址，不当作磁盘模块解析 |
| `inputOptions.transform.jsx` | 经典 JSX 转换，`<div>` 变成 `React.createElement(...)` |

### 为什么需要 `neverBundle`

`ui-react/client.ts` 里有：

```ts
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'
```

`ui-slots/client.ts` 里有：

```ts
import { createSlotRegistry } from '/shared/slots.js'
```

这两个地址是浏览器运行时地址，不是项目里的相对路径。如果不把它们标记为外部依赖，Rolldown 构建时会尝试去磁盘找 `/assets/react.js`，就会报找不到模块。

`neverBundle: [/^\/assets\//, /^\/shared\//]` 告诉 tsdown：以 `/assets/` 和 `/shared/` 开头的 import 原样保留，不要解析、不要打包。

---

## 三、JSX 转换配置

以前 esbuild 的配置是：

```js
jsx: 'transform',
jsxFactory: 'React.createElement',
jsxFragment: 'React.Fragment',
```

换成 tsdown 后，通过 `inputOptions.transform.jsx` 传给 Rolldown 的 Oxc 转换器：

```ts
jsx: {
  runtime: 'classic',
  pragma: 'React.createElement',
  pragmaFrag: 'React.Fragment',
}
```

效果和以前一样：

```jsx
<div className="page">标题</div>
```

会变成：

```js
React.createElement("div", { className: "page" }, "标题")
```

插件仍然从 `ctx.get('react')` 拿到共享 React，所以不需要自动引入 React。

---

## 四、dev 脚本的变化

`scripts/dev.mjs` 以前用 `node` 执行 `scripts/build-plugins.mjs`，现在改为执行 tsdown 的 CLI 入口：

```js
const tsdownBin = join(rootDir, 'node_modules/tsdown/dist/run.mjs')

await runOnce('构建插件', [tsdownBin])
start('监听插件', [tsdownBin, '--watch'])
```

和 Vite 一样，直接用 `node` 执行命令行入口，避免不同操作系统上 npm/npx 外壳的差异。

`npm run dev` 的三个常驻进程保持不变：

1. tsdown 监听插件源码
2. Vite 监听网页外壳
3. Host 启动 HTTP 服务

---

## 五、类型检查的变化

新增 `tsdown.config.ts` 后，把配置里用到的 Node 内置模块（`node:fs`、`node:path`）和 `import.meta.dirname` 也纳入类型检查：

- `package.json` 新增开发依赖 `@types/node`
- `tsconfig.json` 增加 `"types": ["node"]`
- `tsconfig.json` 的 `include` 加入 `"tsdown.config.ts"`

注意：`"types": ["node"]` 会让 `src` 里的浏览器代码也能看到 Node 的类型，但浏览器代码不应该调用 Node API，这只是为了让同一份 tsconfig 能检查构建配置。

---

## 六、验证

```bash
npm run build:plugins   # tsdown 输出 9 个插件的 lib/client.js
npm run typecheck       # 包括 tsdown.config.ts 在内全部通过
npm run build:web       # 网页外壳构建通过
node node_modules/tsdown/dist/run.mjs --watch  # 监听模式可启动
```

`npm run build:plugins` 的输出类似：

```text
ℹ tsdown v0.22.14 powered by rolldown v1.2.19
ℹ config file: d:\source\dsh-mini\tsdown.config.ts
ℹ [plugin-host-hmr] entry: src\plugins\host-hmr\client.ts
...
✔ [plugin-host-hmr] Build complete in 37ms
```

生成的文件仍然可以用下面的命令检查语法：

```bash
for f in src/plugins/*/lib/client.js; do node --check "$f"; done
```

---

## 七、和 DSH 的关系

| dsh-mini | DSH |
| --- | --- |
| 根目录 `tsdown.config.ts` 扫描所有插件 | 每个插件包各自有 `tsdown.config.ts`，根目录还有 workspace 构建配置 |
| `unbundle: true`，只转换 TS/JSX | 默认打包，输出闭包工厂格式，处理 CSS、资源、分包、模块表 |
| 依赖 `deps.neverBundle` 排除 `/assets/*`、`/shared/*` | 通过模块表 `window.__ModuleLoader__` 解析外部依赖 |
| 所有插件配置由一小段扫描代码生成 | 使用共享的 `clientBundle` 构建预设 |

现在两个项目的构建工具都是 tsdown + Vite，区别只在配置复杂度和产物形式，方便对照学习。
