# tsdown 新手教程（webpack 视角）

这份笔记写给写过 webpack、但第一次接触 tsdown 和「多包 workspace 构建」的新手，目标是看懂 dsh-mini 现在这套构建配置的完整流程。

## 一、先用 webpack 对齐概念

在普通 SPA 项目里，webpack 做的事是：

```text
webpack 读取 webpack.config.js
  → 从 entry 开始，顺着 import 找到所有依赖
  → 经过 loader / plugin 转换（TS、JSX、CSS……）
  → 打包成一个或几个文件写到 output.path
  → 浏览器加载这个 bundle.js
```

tsdown 也是「读配置 → 从 entry 转换代码 → 写出 JS 文件」，只是它更轻量，底层用的是 Rolldown（和 webpack 同类的打包器）。

| webpack 里的概念 | tsdown / dsh-mini 里的对应写法 |
| --- | --- |
| `webpack.config.js` | `tsdown.config.ts`（根目录和每个包都可以有一份） |
| `module.exports = config` | `export default defineConfig(...)` |
| `module.exports = [配置1, 配置2]` | 配置数组，或用 `workspace` 模式自动收集各包配置 |
| `entry` | `entry` |
| `output.path` / `output.filename` | `outDir` + `entry` 对象的 key |
| `target: 'web'` / `'node'` | `platform: 'browser'` / `'node'` |
| `externals` | `deps.neverBundle` |
| `ts-loader` / `babel-loader` 处理 TS 和 JSX | tsdown 内置转换 + `inputOptions.transform.jsx` |
| `BannerPlugin` | `banner.js` |
| `webpack --env.X value` 配合 `config(env)` | `tsdown --env.X value` 配合 `config({ env })` |
| 多包项目里手写循环或写一堆配置数组 | 根配置的 `workspace: [包目录...]` |

tsdown 配置文件可以导出三种东西：

1. 一个配置对象：`export default { entry: ... }`
2. 一个配置数组：`export default [配置1, 配置2]`（一次跑多个构建任务）
3. 一个函数：`export default ({ env }) => 配置对象或数组`（根据命令行参数返回不同配置，类似 webpack 的 `module.exports = (env) => ({...})`）

## 二、mini 里 tsdown 到底在构建什么？

mini **不是**像普通 SPA 那样把整个前端打成一个 `bundle.js`。它的每个包都有「两半」：

- **Host 半边**：Node.js 运行时加载的代码
  - `packages/host/webserver/src/index.ts` → `packages/host/webserver/lib/index.js`
  - `apps/cli/src/bin.ts` → `apps/cli/lib/bin.js`（唯一的命令行入口，和 DSH 一样没有 `main` 兼容入口）
  - `vendor/cordis/src/loader.ts` → `vendor/cordis/lib/loader.js`
- **浏览器半边**：浏览器通过 `/plugins/<id>/client.js` 单独加载的插件脚本
  - `packages/client/ui-sidebar/src/client/index.tsx` → `packages/client/ui-sidebar/lib/client.js`
  - `packages/client/ui-slots/src/client/store.ts` → `packages/client/ui-slots/lib/store.js`

为什么不能像 SPA 一样全部打成一个文件？

- 浏览器插件是运行时可插拔的：加一行 YAML 就多一个插件，浏览器按名单请求 `/plugins/<id>/client.js`，所以每个包要单独产出自己的 `client.js`；
- 浏览器里的共享 React、槽位 `store` 通过 `/assets/react.js`、`/shared/store.js` 这样的运行时地址加载，插件产物里要保留这些 `import` 语句，不能在构建时把它们打进去。

所以 mini 的 tsdown 配置里会看到 `unbundle: true`、`deps.neverBundle` 这些和普通 webpack 打包不太一样的选项。

## 三、先分清两个 workspace

新手最容易混淆的是两个同名的 workspace：

| 名字 | 在哪 | 是什么 |
| --- | --- | --- |
| pnpm workspace | `pnpm-workspace.yaml`、`package.json` 里的 `workspace:` 协议 | 包管理器功能：把仓库里的多个目录当成多个包，建立 `node_modules` 链接，本地互相引用 |
| tsdown workspace 模式 | `tsdown.config.ts` 里的 `workspace: [...]` | 构建工具功能：一个根配置一次驱动多个包目录的构建，自动读取每个包自己的 `tsdown.config.ts` |

pnpm workspace 协议看 [doc/37-pnpm-workspace协议新手教程.md](37-pnpm-workspace协议新手教程.md)，本笔记只讲 tsdown 的 workspace 模式。

## 四、两层配置：根配置 + 包配置

mini 里有两种 `tsdown.config.ts`：

```text
根目录/tsdown.config.ts                 ← 总调度：有哪些包要构建
packages/client/ui-sidebar/tsdown.config.ts  ← 这个包自己的构建说明
packages/host/webserver/tsdown.config.ts     ← 这个包自己的构建说明
……
```

### 1. 根配置只做三件事

打开 [tsdown.config.ts](../tsdown.config.ts)，核心代码只有几行：

```ts
export default defineConfig((): UserConfig => {
  const manifests = globSync(
    [
      'vendor/*/package.json',
      'packages/*/*/package.json',
    ],
    { cwd: import.meta.dirname },
  )
  const packages = workspacePackageGlobs(manifests)

  return {
    workspace: [...packages, 'apps/cli'],
    entry: '',
    outDir: 'lib',
    format: ['esm'],
    fixedExtension: false,
    dts: false,
    clean: false,
  }
})
```

逐行解释：

- `globSync(...)`：Node.js 自带的查找文件的函数（Node 22+）。按通配符找出所有包的 `package.json`，返回相对路径。
- `{ cwd: import.meta.dirname }`：`import.meta.dirname` 是当前文件所在目录的绝对路径（相当于 CommonJS 里的 `__dirname`）。把它作为查找起点，保证不管终端在哪个目录运行命令，都从项目根目录开始找。
- `workspacePackageGlobs(...)`：把 `packages\client\ui-sidebar\package.json` 这样的文件路径，转成 tsdown 需要的包目录 `packages/client/ui-sidebar`（统一改成正斜杠，Windows 下也不会出问题）。实现见 [scripts/workspace-package-globs.ts](../scripts/workspace-package-globs.ts)。
- `workspace: [...packages, 'apps/cli']`：这就是 tsdown 的 workspace 模式。tsdown 会依次进入这些目录，读取各包自己的 `tsdown.config.ts`。`apps/cli` 不在 `packages/<分类>/<包名>` 下面，所以显式补上。
- `entry: ''`：根默认入口为空。如果某个包目录里没有自己的 `tsdown.config.ts`（例如 `packages/client/web`），它会沿用根默认配置，因为 `entry` 是空字符串，tsdown 会把这类包跳过。

> 注意：根配置里没有 `apps/web` 和 `bundles/web-app`。前者由 Vite 构建（`build:web`），后者只有 YAML 清单和依赖声明，不需要 tsdown。

### 2. 包配置只写「我有哪些入口」

以 [packages/client/ui-sidebar/tsdown.config.ts](../packages/client/ui-sidebar/tsdown.config.ts) 为例：

```ts
export default packageBuild({
  host: hostBuild({
    name: 'host-ui-sidebar',
    packageDir: import.meta.dirname,
    source: 'src/index.ts',
    entryName: 'index',
  }),
  client: browserBuild({
    packageDir: import.meta.dirname,
    source: 'src/client/index.tsx',
  }),
})
```

- `packageDir: import.meta.dirname`：这个配置文件所在目录（也就是 `ui-sidebar` 包目录）的绝对路径；
- `hostBuild(...)` 和 `browserBuild(...)` 是 [scripts/tsdown-presets.ts](../scripts/tsdown-presets.ts) 里的共享预设函数，公共选项集中写在那边；
- `packageBuild({...})` 不直接返回配置对象，而是返回一个函数，给 tsdown 执行时按 `--env.DSH_BUILD_FACE` 挑选任务。

## 五、一次根构建的完整流程

以 `pnpm run build:plugins` 为例：

```text
终端执行：pnpm run build:plugins
  ↓ package.json 里配置的命令
node_modules/.bin/tsdown --env.DSH_BUILD_FACE client
  ↓
tsdown 找到根目录 tsdown.config.ts，调用 defineConfig 里的函数
  得到根配置：workspace = ['vendor/cordis', 'packages/client/ui-sidebar', ..., 'apps/cli']
  ↓
因为配置里有 workspace，tsdown 对列表里的每个包目录重复：
  ├─ 进入目录，找 tsdown.config.ts
  ├─ 导入它（默认导出是 packageBuild(...) 返回的函数）
  ├─ 调用函数，传入 { env: { DSH_BUILD_FACE: 'client' } }
  │    → packageBuild 只返回 client 那一半任务
  ├─ 把根默认配置和包配置合并
  └─ 执行浏览器半边任务：
       ui-sidebar → lib/client.js
       ui-slots   → lib/client.js、lib/store.js
       webserver  → 这里没有 client 任务，返回空，被 entry: '' 跳过
  ↓
没有包级 tsdown.config.ts 的包（如 packages/client/web）也用根默认 entry: ''
  → 被跳过
  ↓
构建结束：所有 lib/client.js 和 lib/store.js 更新
```

换成 `pnpm run build:host`，命令行变成 `tsdown --env.DSH_BUILD_FACE host`，流程一模一样，只是 `packageBuild` 返回 `host` 那一半任务，输出 `lib/index.js`、`lib/loader.js`、`apps/cli/lib/bin.js` 等。

单独构建某个包时：

```bash
pnpm --filter @dsh-mini/dsh-client-ui-slots run build
```

pnpm 会进入这个包目录，执行它的 `tsc -b tsconfig.json && tsdown`。此时没有传 `--env.DSH_BUILD_FACE`，`packageBuild` 返回 `host + client` 全部任务，所以一次构建 `ui-slots` 的三份产物。

## 六、`packageBuild` 是怎么按环境变量选任务的

[scripts/tsdown-presets.ts](../scripts/tsdown-presets.ts) 里的 `packageBuild` 核心代码：

```ts
export function packageBuild(options: PackageBuildOptions) {
  const host = toArray(options.host)
  const client = toArray(options.client)

  return ({ env }: { env?: Record<string, unknown> }): UserConfig[] => {
    const face = env?.DSH_BUILD_FACE
    if (face === undefined) return [...host, ...client]
    if (face === 'host') return host
    if (face === 'client') return client
    throw new Error(...)
  }
}
```

`tsdown --env.DSH_BUILD_FACE client` 里的 `--env.名称 值` 会被 tsdown 解析成对象放进 `env`，变成 `{ DSH_BUILD_FACE: 'client' }` 传给配置函数。这和 webpack 的 `webpack --env goal=local` + `module.exports = (env) => ...` 是一个思路。

| 命令 | `env.DSH_BUILD_FACE` | 包配置返回的任务 |
| --- | --- | --- |
| `pnpm run build:host` | `'host'` | 只有 host |
| `pnpm run build:plugins` | `'client'` | 只有 client |
| `pnpm --filter <包> run build` | `undefined` | host + client 全部 |

## 七、浏览器半边和 Host 半边的选项（webpack 对照）

`browserBuild` 生成的配置：

```ts
{
  name: 'client-ui-sidebar',          // 日志里的任务名
  entry: { client: '/绝对路径/src/client/index.tsx' }, // 类似 webpack entry
  outDir: '/绝对路径/lib',             // 类似 webpack output.path
  format: 'esm',
  platform: 'browser',                // 类似 webpack target: 'web'
  unbundle: true,                     // 只转换语法，不合并 import，保留运行时模块加载
  deps: {
    neverBundle: [/^\/assets\//, /^\/shared\//, /^@dsh-mini\//], // 类似 webpack externals
  },
  inputOptions: {
    transform: {
      jsx: { runtime: 'classic', pragma: 'React.createElement', pragmaFrag: 'React.Fragment' },
      // 类似 babel/ts-loader 的 jsx: 'react'（经典 JSX 运行时）
    },
  },
  banner: { js: '// 此文件由 tsdown ... 自动生成' }, // 类似 BannerPlugin
}
```

`hostBuild` 生成的配置：

```ts
{
  name: 'host-webserver',
  entry: { index: '/绝对路径/src/index.ts' }, // 输出 lib/index.js
  outDir: '/绝对路径/lib',
  format: 'esm',
  platform: 'node',                   // 类似 webpack target: 'node'
  target: 'es2022',
  deps: {
    neverBundle: ['yaml', /^@dsh-mini\//], // 类似 webpack externals
  },
  banner: { js: '// ...' },
}
```

几个容易困惑的选项：

- **`unbundle: true`**：浏览器半边打开它，意思是「不要像 webpack 那样把 import 的模块打进一个文件，只把 TS/JSX 转成 JS，保留 import 语句」。因为浏览器插件要按运行时 URL 请求其他文件（`/shared/store.js`、`/assets/react.js`、其他插件），这些路径在磁盘上并没有对应的相对模块。
- **`neverBundle`**：就是 webpack 的 `externals`，告诉打包器「看到这个 import 时不要解析、不要打进去，原样留在输出文件里」。
- **`clean: false`**：不先清空 `lib/`。因为同一个包的 `lib/` 里可能同时有 `index.js`、`client.js`、`store.js`，如果每次构建先清空，会把另一半产物删掉。
- **`dts: false`**：tsdown 不负责生成 `.d.ts`，类型声明由每个包自己的 `tsconfig.json` 生成到 `lib/types/`（根目录 `pnpm run build:types` 会通过 Host / Client 两个聚合工程统一触发）。

## 八、和 DSH 的对照

DSH 根 `tsdown.config.ts` 也是同样的结构：

- 用 `globSync` + `workspacePackageGlobs` 算出包目录；
- 根配置写 `workspace: [...packages, 'apps/cli', ...]`；
- 用 `--env.DSH_BUILD_FACE host|client` 区分 Host 和浏览器两个构建阶段；
- 各包自己的 `tsdown.config.ts` 决定这个包要构建什么（浏览器包用 `clientBundle(...)` 预设）。

mini 保留的简化：

- mini 的每个构建包都有包级 `tsdown.config.ts`，所以根默认 `entry` 始终为空，由包级 `packageBuild` 按 face 返回任务；DSH 根配置还会按 face 切换默认 entry；
- DSH 先用 tsc 输出 `lib/types/*.js` 再打包，mini 直接从 `src/*.ts` 打包；
- DSH 用 `clientBundle` + `SKIP_WORKSPACE_BUILD`，mini 用 `packageBuild({ host, client })` 达到同样的按面筛选效果。

## 九、命令速查和验证

```bash
pnpm run build          # 完整构建：plugins + host + types + web
pnpm run build:plugins  # tsdown --env.DSH_BUILD_FACE client
pnpm run build:host     # tsdown --env.DSH_BUILD_FACE host
pnpm run build:types    # tsc -b tsconfig.host.json tsconfig.client.json
pnpm run build:web      # Vite 构建网页外壳

# 单包构建（不带 face，构建该包全部产物）
pnpm --filter @dsh-mini/dsh-client-ui-slots run build
```

观察终端日志可以验证整个过程：

- 根构建日志会先打印根 `tsdown.config.ts`，然后打印每个包目录里的 `tsdown.config.ts`；
- `build:plugins` 的日志里出现 `client-*` 和 `shared-ui-slots-store` 任务名；
- `build:host` 的日志里出现 `host-*` 任务名；
- 单包构建的日志只会显示该包配置里的任务名。
