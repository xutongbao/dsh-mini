# @dsh-mini/cordis

迷你 Cordis：Host 和浏览器共用的轻量插件/服务框架（对应 DSH 的 `@deepseek-ai/cordis`），另外在 `@dsh-mini/cordis/loader` 子路径里提供一个 Host 专用的迷你 Loader（对应 DSH 的 `@deepseek-ai/cordis-plugin-loader`）。

## 职责

### `@dsh-mini/cordis`（`src/index.ts`，Host 和浏览器共用）

用「共享服务 + 依赖注入」管理插件，插件之间不互相 import：

- `ctx.provide(name, value)`：提供一个服务，并唤醒等待这个服务的任务；
- `ctx.get(name)`：读取服务；
- `ctx.inject(deps, fn)`：等待依赖的服务就绪后执行 `fn`；
- `ctx.plugin(def)`：启动插件 `{ name, inject, apply }`，返回带 `dispose()` 的控制对象；
- `scope.effect(fn, label)`：登记收尾函数，插件停用时按相反顺序执行；
- `ctx.dispose()`：停用所有插件并清空服务表。

### `@dsh-mini/cordis/loader`（`src/loader.ts`，只给 Host 用）

迷你 Loader 负责「按插件行里的包名加载 Host 插件」：

- `createLoader(ctx, { baseUrls, rootDir, source })`：创建 Loader；
  - `baseUrls`：解析基准文件列表，按顺序尝试、先命中的优先。mini 传 `[<home>/profiles/web/package.json, bundles/web-app/package.json]`（前者是第三方插件安装的位置，`<home>` 默认为 `~/.dsh-mini`、可用 `DSH_MINI_HOME` 覆盖；后者是仓库内置插件的依赖声明；对应 DSH 的安装 + profile 两级解析）；
  - `rootDir`：放进插件 `meta.rootDir`；
  - `source`：`true` 表示源码模式（tsx 运行），先尝试通过 `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承）把内置包解析到各包 `src/index.ts`；如果没命中（第三方插件不在 `paths` 里），回退到用 `createRequire(baseUrl).resolve(包名)` 按 `node_modules` 解析到 `lib/index.js`。`false` 表示产物模式，直接按 `baseUrls` 顺序用 `createRequire(baseUrl).resolve(包名)` 解析到 `lib/index.js`。
- `loader.load(rows)`：分两阶段加载：
  1. 逐行按包名解析模块 URL、`import` 模块、从模块文件所在目录向上找最近的 `package.json`（要求 `name` 等于包名），生成 entry；禁用或加载失败的行跳过；
  2. 把准备好的模块交给 `ctx.plugin()` 启动，注入 `meta: { config, rootDir }`；
- `loader.entries()`：返回所有已加载插件的 entry，包含 `id`、`options.name`、`options.config`、`baseUrl`、`moduleUrl`、`packageDir`、`packageJson`、`handle`。

两阶段的原因：`client-modules` 激活时会遍历 `loader.entries()` 生成浏览器名单，所以先把所有插件行都解析进 entries，再开始启动插件。

新手对照：普通 SPA 由 Vite 在**构建时**解析 `import` 并打包，浏览器运行时不再按包名找模块；Loader 是 Host 在**运行时**按 YAML 插件行里的包名解析模块。内置插件的解析发生在 workspace 内部：`bundles/web-app/package.json` 里的 `"workspace:*"` 依赖由 pnpm install 链接到本仓库的 `packages/...`（开发模式则通过 `tsconfig.base.json` 的 `paths` 直接指到各包 `src/index.ts`），不会从 npm 下载包；第三方插件则由 `pnpm dsh-mini plugin --profile web add` 安装到 profile 的 `node_modules`（默认 `~/.dsh-mini/profiles/web/node_modules`），Loader 从 profile 这个解析基准找到它构建好的 `lib/index.js`。

`@dsh-mini/cordis` 是 vendor 包，其他包引用它时写成 `"workspace:~"`（发布时改成 `"~0.1.0"`），而 dsh 系列包之间用 `"workspace:*"`（发布时改成精确版本）；两种写法本地都链接到本仓库，详见 [doc/37-pnpm-workspace协议新手教程.md](../../doc/37-pnpm-workspace协议新手教程.md)。

## 入口与产物

| 入口 | 产物 | 说明 |
| --- | --- | --- |
| `main` / `exports["."]` | `lib/index.js` | `createContext`，Host 和浏览器共用 |
| `exports["./loader"]` | `lib/loader.js` | Host 专用迷你 Loader，使用 Node 内置的 `fs` / `module` / `path` / `url` |

`src/index.ts` 不重新导出 `loader.ts`，这样浏览器打 `boot.ts` 时不会把 Node 内置模块带进浏览器包。

## 单独构建

```bash
pnpm --filter @dsh-mini/cordis run build
```

输出 `lib/index.js` 和 `lib/loader.js`。

## 依赖

`src/index.ts` 无外部依赖（纯 TypeScript 实现）；`src/loader.ts` 只用 Node 内置模块 `node:fs`、`node:module`、`node:path`、`node:url`。

## 实现要点

- 服务表、等待列表和插件控制对象是 `createContext()` 闭包里的共享数据；
- `flush()` 用 `while + changed` 循环和 `flushing` 标记，处理「任务执行时又 provide 新服务」的连锁激活；
- 每个插件的清理函数保存在自己的 `cleanups` 数组里，停用时逐个 `pop()` 执行；
- Loader 的包目录不是猜出来的：源码模式 `moduleUrl` 指向 `src/index.ts`，产物模式指向 `lib/index.js`，再向上找到包名匹配的 `package.json`（对应 DSH 的 `nearestPackage`）。

## 已知限制

- 只支持同步 `effect`，不支持 async、生成器、dispose 异步等待；
- 没有 DSH 真实 Cordis 的事件、生命周期钩子、realm/isolate 等能力；
- 迷你 Loader 只在启动时加载一次，不支持运行时热增删插件或模块解析钩子；支持从 `baseUrls`（profile 和内置 bundle）解析，但没有 DSH 的完整 profile-resolution；
- Loader 只负责按包名加载，不解析包内子路径；`client-modules` 的浏览器入口由各包 `exports["./client"]` 决定。
