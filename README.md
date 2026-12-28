# dsh-mini

> 一个用来理解 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）前端架构的迷你复刻项目：**插件清单 + Host/浏览器双半边 + 迷你 Cordis + 槽位渲染**。

dsh-mini 用尽量少的代码还原 DSH 的核心机制：没有固定的 `App.tsx` 和路由，页面由插件注册到槽位、再由唯一的渲染器统一挂载；Host 端按包名加载插件、生成浏览器插件名单，浏览器端用一套迷你 Cordis 按依赖激活插件。

项目全部使用 TypeScript，源码中文注释详细，适合作为阅读 DSH 之前的对照实现。

## 核心特性

- **分层插件清单**：`bundles/base` → `bundles/web-app` → `profiles/web` 三层 `cordis.patch.yml` 叠加，支持 `insert`、按 `id` 覆盖配置、`disabled` 禁用。
- **双半边插件**：一个 npm 包可以同时拥有 Host 半边（`src/index.ts` → `lib/index.js`）和浏览器半边（`src/client/index.ts(x)` → `lib/client.js`），例如 `client-hmr`。
- **迷你 Loader 按包名加载**：开发时由 tsx + `tsconfig` 的 `paths` 解析到 `src/index.ts`，生产时从 `bundles/web-app/package.json` 按 `node_modules` 解析到 `lib/index.js`；包目录和 `package.json` 从实际加载的模块位置反推。
- **迷你 Cordis**：Host 与浏览器共用的 `provide` / `inject` / `plugin` / `effect`，插件之间不直接 import，而是通过服务协作。
- **槽位化界面**：`ui-renderer` 只渲染 `root` 槽位，后续界面通过 React 组件注册到 `sidebar`、`main` 等槽位。
- **插件级热替换**：开发时保存浏览器插件源码，Host 通过 SSE 通知浏览器销毁并重新加载对应插件，无需刷新整页。
- **pnpm workspace monorepo**：每个包独立构建、独立类型声明，布局对齐 DSH；包之间用 pnpm workspace 协议（`workspace:*` / `workspace:~`）互相引用，详见 [pnpm workspace 协议新手教程](doc/37-pnpm-workspace协议新手教程.md)。

## 快速开始

环境要求：Node.js 22.18+（开发使用 Node 26）、pnpm 11（`packageManager` 已锁定 `pnpm@11.28.5`）。

```bash
pnpm install
pnpm start
```

打开 <http://127.0.0.1:3100> 即可看到页面。`pnpm start` 会先完整构建，再启动 Host。

开发时推荐：

```bash
pnpm run dev
```

`pnpm run dev` 会先做一次完整构建，然后同时启动 4 个监听进程，并用 nodemon + tsx 以源码方式启动 Host。按 `Ctrl+C` 会关闭所有子进程。

## 它是怎么工作的

```text
bundles/base → bundles/web-app → profiles/web 的 cordis.patch.yml
                     │ applyPatches
                     ▼
Host  ── 迷你 Loader 按包名加载所有插件（记录 package.json 到 loader.entries()）
                     │
         client-modules 遍历 loader.entries()，筛选 dsh.client 插件
                     │
                     ▼
         browserManifest ──► host-webserver 注入 window.__DSH_BOOT__
                     │
                     ▼
浏览器  boot.ts 逐个 import('/plugins/<id>/client.js')
                     │
                     ▼
         迷你 Cordis 按 inject 激活 ──► 注册到槽位 ──► ui-renderer 渲染 root
```

1. `pnpm start` 执行构建（根 `tsdown.config.ts` 用 tsdown 的 workspace 模式驱动所有包，和 DSH 一样通过 `--env.DSH_BUILD_FACE` 区分两个阶段）：
   - `build:plugins`（`--env.DSH_BUILD_FACE client`）：tsdown 让各包的 `packageBuild` 只返回浏览器半边任务，把各包转成 `lib/client.js`，把 `ui-slots` 的 `store.ts` 转成 `lib/store.js`；
   - `build:host`（`--env.DSH_BUILD_FACE host`）：tsdown 让各包只返回 Host 半边任务，打成 `lib/index.js`、迷你 Loader 打成 `vendor/cordis/lib/loader.js`、CLI 打成 `apps/cli/lib/main.js`；
   - `build:types`：`tsc -b` 生成各包 `lib/types/**/*.d.ts`；
   - `build:web`：Vite 打包网页外壳到 `apps/web/dist/`（含共享 React `/assets/react.js`）。
2. CLI 依次应用 `bundles/base` → `bundles/web-app` → `profiles/web` 补丁，得到最终插件行。
3. Host 创建 `ctx` 和迷你 Loader，`loader.load(rows)` 按包名解析、import 每个插件包，并把包目录与 `package.json` 记在 `loader.entries()`。
4. `client-modules` 遍历 `loader.entries()`，把声明了 `dsh.client.platform: 'web'` 的插件整理成 `browserManifest`。
5. `host-webserver` 启动 HTTP 服务，把 `window.__DSH_BOOT__` 注入 `apps/web/dist/index.html`；`client-hmr` 注册 SSE 路由 `/__hmr` 并监听插件文件。
6. 浏览器 `boot.ts` 读取名单，逐个 `import('/plugins/<id>/client.js')`；插件按 `inject` 依赖激活，最后 `ui-renderer` 渲染 `root` 槽位。点击侧边栏时 `layout.selectPanel(id)` 切换 `main` 槽位页面。

### 一个插件包长什么样

```json
{
  "name": "@dsh-mini/dsh-client-ui-demo-panel",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js"
  },
  "dsh": { "client": { "platform": "web" } },
  "mini": { "toggleable": true }
}
```

- `name`：包名，YAML 插件行里的 `name` 写的就是它；
- `main` / `exports["."]`：Host 半边入口。只有浏览器半边的 `ui-*` 插件也会导出一个空的 `apply`，这样每个插件包都能被 Loader 按包名加载（和 DSH 一致）；
- `dsh.client`：声明这是浏览器插件，`client-modules` 从 `loader.entries()` 读取它并加入浏览器名单；
- `exports["./client"]`：浏览器半边文件，由 `host-webserver` 通过 `/plugins/<id>/client.js` 提供给浏览器；
- `mini.toggleable`：是否允许在「插件」页面启停，并出现在页面里的插件管理列表。

### 为什么插件包也要发布到 npm？

DSH 里像 `ui-sidebar` 这样的浏览器插件包，并不是只给自己仓库内部用的，它们在 npm 上都有对应的包，例如：

<https://www.npmjs.com/package/@deepseek-ai/dsh-client-ui-sidebar>

原因是 DSH 用「npm 包名」作为插件的坐标：

1. **用户用 npm 安装 DSH 时，插件文件要从 npm 下载**
   - 用户执行 `npx @deepseek-ai/dsh web`，npm 会安装 CLI 包 `@deepseek-ai/dsh`；
   - CLI 依赖 web bundle `@deepseek-ai/dsh-web-app`，bundle 的 `dependencies` 里列着 `@deepseek-ai/dsh-client-ui-sidebar`、`@deepseek-ai/dsh-client-ui-layout` 等插件包；
   - bundle 的 `cordis.patch.yml` 里写的是插件包名：
     ```yaml
     - id: ui-sidebar
       name: '@deepseek-ai/dsh-client-ui-sidebar'
     ```
   - 运行时 Loader 按这个包名从 `node_modules` 找到插件包，读取它的 `package.json`、Host 入口和浏览器入口 `lib/client.js`。如果插件包不在 npm 上，npm 安装出来的 DSH 就找不到这些文件。

2. **插件可以按 profile 从 npm 安装和升级**
   - DSH 提供 `dsh plugin --profile <名字> add <包名>`，本质是在 profile 目录里执行 pnpm 添加 npm 包；
   - 官方 bundle 和第三方插件都通过包名从 registry 解析，所以每个插件包都需要能单独从 npm 安装。

3. **第三方插件开发需要引用官方包的类型**
   - 浏览器插件通过 `import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'` 这样的语句获得 Cordis 服务类型（模块增强）；
   - 外部插件作者会把这些官方包写进自己的 `devDependencies`，从 npm 获取 `.d.ts` 类型声明，所以发布的包里会带上 `lib/types/**/*.d.ts` 和 `src`。

4. **npm 的安装单位是单个包**
   - 运行时按包名解析每个插件，所以 web bundle 依赖的整组插件包都必须分别存在于 npm；
   - DSH 的发布脚本会把同一套包用同一个版本号、按「被依赖的先发」的顺序一起发布，让它们作为一个整体版本演进，而不是每个 UI 插件各自独立发版。

所以发布 `ui-sidebar` 这类包，主要不是让人单独 `npm install` 它来当库用，而是因为**插件系统以 npm 包名寻找插件，npm 安装、profile 安装和类型依赖都要求插件包在 npm 上**。

dsh-mini 目前只在 workspace 内部按包名解析，并没有真正发布到 npm；但各插件包都保留了和 DSH 对齐的结构（`name`、`exports` 的 `./client` 子路径、`files` 包含 `lib/*.js`、`lib/types/**/*.d.ts` 和 `src`、`publishConfig.access: "public"`），方便对照学习，也方便以后演练打包发布（见 [doc/33-第22批-打包与发布演练.md](doc/33-第22批-打包与发布演练.md)）。

#### 新手对照：只在 workspace 内部按包名解析是什么意思？

如果你只写过普通 SPA，可以先这样对比：

- **普通 SPA（Vite + React）**
  1. 在 `src/main.tsx` 里写 `import App from './App'`，Vite 在**构建时**就去读项目里的 `./App.tsx`；
  2. 写 `import React from 'react'`，Vite 在构建时去 `node_modules` 里找 `react`，这个包是 `pnpm add` 时从 npm 下载的；
  3. 所有代码会被打成一个或几个 JS 文件（例如 `dist/assets/index-xxx.js`），浏览器只加载这些打包产物；
  4. 浏览器运行时不会去「按包名找模块」，页面里有哪些组件在打包时就已经固定了。

- **dsh-mini（和 DSH）**
  1. 有哪些插件不是写死在 `main.tsx` 的 `import` 里，而是写在 YAML 插件清单中，每行只写**包名**，例如 `@dsh-mini/dsh-client-ui-layout`；
  2. Host 启动后，迷你 Loader 在**运行时**按包名找模块：
     - 开发模式（`pnpm run dev`）：tsx 读取根 `tsconfig.json` 的 `paths`，把包名直接映射到本仓库的 `packages/.../src/index.ts`；
     - 生产模式（`pnpm start`）：Node 从 `bundles/web-app/package.json` 出发，按 `node_modules` 查找规则找到对应包的 `lib/index.js`；
  3. 「**只在 workspace 内部**」是说：mini 没有把 `@dsh-mini/*` 这些包发布到 npm，而是利用 pnpm workspace —— `pnpm install` 时 pnpm 会根据各 `package.json` 里的 `"workspace:*"` 把本仓库的包目录链接进 `node_modules`（例如 `bundles/web-app/node_modules/@dsh-mini/dsh-client-ui-layout` 指向 `packages/client/ui-layout`）。所以 Node 按包名解析到的始终是本仓库里的包，不会去 npm 下载；
  4. 浏览器端同样不按 npm 包名找代码：Host 的 `client-modules` 根据 Loader 记下的包目录，把每个插件的 `lib/client.js` 映射成 `/plugins/<id>/client.js`；浏览器里的 `boot.ts` 只请求这些 URL，共享 React 也是通过 `/assets/react.js` 这样的地址提供。

这样做是为了对齐 DSH 的插件方式：DSH 正式发布后插件包在 npm 上，profile 的 `node_modules` 里是真正从 npm 安装的包；mini 用一个仓库 + pnpm workspace 链接来模拟这个结果，方便本地学习。

关于 `package.json` 里 `workspace:*` 和 `workspace:~` 的区别、本地链接和发布时的版本改写，见专门的新手教程：[doc/37-pnpm-workspace协议新手教程.md](doc/37-pnpm-workspace协议新手教程.md)。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm run dev` | 完整构建 + 4 个监听进程 + nodemon/tsx 源码启动 Host |
| `pnpm start` | 完整构建后以生产模式启动 Host |
| `pnpm run build` | 依次执行 `build:plugins`、`build:host`、`build:types`、`build:web` |
| `pnpm run typecheck` | 整仓 TypeScript 类型检查（`tsc --noEmit`） |
| `pnpm run check:versions` | 检查所有工作区包版本是否一致 |
| `pnpm run build:plugins` | 只构建浏览器插件与 `ui-slots` 共享模块 |
| `pnpm run build:host` | 只构建 Host 半边、迷你 Loader 与 CLI |
| `pnpm run build:types` | 只生成各包类型声明 |
| `pnpm run build:web` | 只用 Vite 构建网页外壳 |
| `pnpm run watch:plugins` | 只监听并重建浏览器插件 |

单独构建某个包（每个包的 `build` 脚本都会先生成类型声明再打包）：

```bash
pnpm --filter @dsh-mini/dsh-client-ui-layout run build   # Host 空入口 + 浏览器半边
pnpm --filter @dsh-mini/dsh-client-ui-slots run build    # lib/index.js + lib/client.js + lib/store.js
pnpm --filter @dsh-mini/dsh-host-webserver run build     # lib/index.js
pnpm --filter @dsh-mini/cordis run build                 # lib/index.js + lib/loader.js
pnpm --filter @dsh-mini/dsh run build                    # lib/main.js
pnpm --filter @dsh-mini/dsh-web-frontend run build       # apps/web/dist
```

## 开发模式

`pnpm run dev` 启动 5 个常驻进程：

| 进程 | 作用 |
| --- | --- |
| `tsc --noEmit --watch` | 类型检查监听 |
| `tsdown --env.DSH_BUILD_FACE host --watch` | Host 构建监听 |
| `tsdown --env.DSH_BUILD_FACE client --watch` | 浏览器插件构建监听 |
| `vite build --watch` | 网页外壳构建监听 |
| `nodemon` → `node --import tsx/esm apps/cli/src/main.ts` | Host 进程：源码变化自动重启 |

保存代码后的效果：

- **浏览器插件源码** `src/client/index.ts(x)`：面板插件（`ui-demo-panel`、`ui-demo-a-panel`、`ui-plugin-manager`）走插件级热替换；基础插件改动时整页刷新。
- **Host 源码**（`apps/cli/src`、`vendor/cordis/src`、`packages/boot/app-boot/src`、`packages/host`、`packages/client/modules/src`、`packages/client/hmr/src`）：tsdown 重建、nodemon 自动重启 Host。
- **网页外壳**（`apps/web`、`packages/client/web/src`）：Vite 重建，刷新页面即可。

注意：新增插件目录、修改 `package.json`、`nodemon.json` 或 YAML 插件清单后，需要重新运行 `pnpm run dev`。

## 目录结构

```text
.
├── apps/
│   ├── cli/                  # @dsh-mini/dsh：Host 启动入口
│   └── web/                  # @dsh-mini/dsh-web-frontend：页面壳与 Vite 配置
├── bundles/
│   ├── base/                 # 基础插件行
│   └── web-app/              # @dsh-mini/dsh-web-app：Web 组合包（YAML + 插件依赖声明）
├── profiles/web/             # 用户层补丁：可覆盖或禁用任意插件
├── packages/
│   ├── boot/app-boot/        # @dsh-mini/dsh-app-boot：YAML 补丁算法
│   ├── client/
│   │   ├── hmr/              # @dsh-mini/dsh-client-hmr：Host + 浏览器双半边热替换
│   │   ├── modules/          # @dsh-mini/dsh-client-modules：生成浏览器插件名单
│   │   ├── web/              # @dsh-mini/dsh-client-web：浏览器启动内核 boot.ts
│   │   └── ui-*/             # @dsh-mini/dsh-client-ui-*：React 界面与槽位插件
│   └── host/webserver/       # @dsh-mini/dsh-host-webserver：本地 HTTP 服务
├── vendor/cordis/            # @dsh-mini/cordis：迷你 Cordis 与迷你 Loader
├── scripts/                  # dev.ts、tsdown-presets.ts、workspace-package-globs.ts、check-versions.ts
├── doc/                      # 分阶段学习笔记
├── ARCHITECTURE.md           # 架构详解
├── nodemon.json              # Host 监听与重启配置
├── tsdown.config.ts          # 唯一一份 tsdown 根配置：workspace 模式驱动所有包，DSH_BUILD_FACE 区分 Host/浏览器
└── tsconfig.json             # TypeScript 配置（含源码路径映射）
```

完整的包清单和每个包的入口、产物、构建方式见 [packages/README.md](packages/README.md) 以及各包目录下的 `README.md`。

## 新增一个插件

以复制 `packages/client/ui-demo-panel` 为 `packages/client/ui-my-panel` 为例：

1. 修改 `packages/client/ui-my-panel/package.json` 的 `name` 为 `@dsh-mini/dsh-client-ui-my-panel`；
2. 修改 `packages/client/ui-my-panel/src/client/index.tsx` 里的 `PANEL_ID` 和文案；
3. 在 `bundles/web-app/cordis.patch.yml` 的 `insert:` 里加入：

   ```yaml
   - id: ui-my-panel
     name: '@dsh-mini/dsh-client-ui-my-panel'
   ```

4. 在 `bundles/web-app/package.json` 的 `dependencies` 里加入 `"@dsh-mini/dsh-client-ui-my-panel": "workspace:*"`，然后执行 `pnpm install`；
5. 开发模式还需要在根 `tsconfig.json` 的 `paths` 里加入 `"@dsh-mini/dsh-client-ui-my-panel": ["./packages/client/ui-my-panel/src/index.ts"]`；如果其他插件要 `import type` 它的 `/client`，再加一行 `"@dsh-mini/dsh-client-ui-my-panel/client": ["./packages/client/ui-my-panel/src/client/index.tsx"]`，并像其他面板包一样在 `devDependencies` 里声明 `@dsh-mini/cordis`、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`；
6. 重新运行 `pnpm run dev` 或 `pnpm start`。

## 和 DSH 的对应关系

| dsh-mini | DSH |
| --- | --- |
| `bundles/*/cordis.patch.yml`、`profiles/web/cordis.patch.yml` | `packages/bundle/*/cordis.patch.yml`、profile 配置 |
| `apps/cli/src/main.ts`、`packages/boot/app-boot/src/patch.ts` | `apps/cli`、`packages/boot/app-boot` |
| `vendor/cordis/src/index.ts` | `vendor/cordis`（`@deepseek-ai/cordis`） |
| `vendor/cordis/src/loader.ts` | `@deepseek-ai/cordis-plugin-loader` 的解析与加载部分 |
| `packages/client/modules/src/index.ts` | `packages/client/modules`（Node 半边，遍历 `loader.entries()`） |
| `packages/host/webserver/src/index.ts` | `packages/host/webserver` + web-app 衔接插件 |
| `packages/client/hmr/` | `packages/client/hmr`（mini 用 SSE 简化） |
| `packages/client/ui-slots/src/client/store.ts` | `packages/client/ui-slots` |
| `packages/client/ui-*` | `packages/client/ui-*` |
| `packages/client/web/src/boot.ts` | `packages/client/web/src/boot.ts` |
| 各服务包里的 `declare module '@dsh-mini/cordis'` 与 `ServiceMap` | 各插件包对 Cordis `Context` 的类型增强（`declare module '@deepseek-ai/cordis'`） |
| `apps/web/index.html`、`apps/web/vite.config.ts` | `apps/web/index.html`、`apps/web/vite.config.ts` |
| 根 `tsdown.config.ts` 的 `workspace: [...]` 模式、各包 `tsdown.config.ts` 里的 `packageBuild({ host, client })`、`--env.DSH_BUILD_FACE` | 根 `tsdown.config.ts` 的 `workspace: [...]` 模式、各包 `tsdown.config.ts` 的 `clientBundle(...)`、`--env.DSH_BUILD_FACE` |

### 已知简化

- mini 的 Loader 只加载一次，解析基准固定为 `bundles/web-app/package.json`；没有 DSH 的 profile 目录、动态 bundle 组合、模块解析钩子和运行时热增删插件。
- 开发/生产模式由入口扩展名（`.ts` / `.js`）判断，分别走 tsx + `tsconfig` 的 `paths` 和 `createRequire(baseUrl).resolve`；DSH 通过 tsx + profile-resolution 的解析钩子统一处理。
- 热替换用 `fs.watch` + SSE，只对面板插件做局部替换；DSH 使用 stat 轮询 + Remote/WebSocket 流，支持所有插件替换和模块图同步。
- 构建上 tsdown 直接从 `src/*.ts` 产出 `lib/*.js`；DSH 先由 tsc 输出 `lib/types/*.js` 再打包。
- mini 的包目前只在 workspace 内使用，没有真正发布到 npm；DSH 的每个非 `private` 包都会按依赖顺序发布到 npm（原因见上面「为什么插件包也要发布到 npm？」）。
- 只保留最小的 Cordis 服务注入、槽位系统和 React 渲染，省略了多语言、Session、权限、Remote API、样式系统等能力。

## 学习与参考

- [ARCHITECTURE.md](ARCHITECTURE.md)：从「没有 App.tsx 的 SPA」讲起，完整梳理一次页面渲染流程；
- [packages/README.md](packages/README.md)：包地图，以及每个包的单独构建命令；
- [doc/](doc/)：按开发批次整理的原理笔记（例如 [DSH 的 monorepo 介绍与优势](doc/28-DSH的monorepo介绍与优势.md)、[dev.ts 开发脚本导读](doc/34-dev.ts开发脚本新手导读.md)、[迷你 Loader 按包名加载插件](doc/35-第23批-迷你Loader按包名加载插件.md)、[pnpm workspace 协议新手教程](doc/37-pnpm-workspace协议新手教程.md)、[根 tsdown 配置改用 workspace 模式](doc/38-第25批-根tsdown配置改用workspace模式.md)、[tsdown 新手教程（webpack 视角）](doc/39-tsdown新手教程（webpack视角）.md)）。

建议阅读顺序：

1. `packages/client/ui-demo-panel/src/client/index.tsx`：最小插件，注册页面与侧边栏入口；
2. `packages/client/ui-sidebar/src/client/index.tsx`：入口如何被收集、排序、渲染；
3. `packages/client/ui-layout/src/client/index.tsx`：槽位声明与 `selectPanel`；
4. `packages/client/ui-slots/src/client/store.ts`：槽位系统实现；
5. `packages/client/web/src/boot.ts` + `vendor/cordis/src/index.ts`：浏览器如何加载并激活插件；
6. `apps/cli/src/main.ts` + `vendor/cordis/src/loader.ts` + `packages/client/modules/src/index.ts`：Host 如何组装插件行并生成浏览器名单；
7. `packages/client/hmr/`：插件级热替换的完整链路。

动手试试：

- 在 `profiles/web/cordis.patch.yml` 里取消注释 `disabled: true`，禁用某个插件后重启；
- 打开页面左侧「插件」页，停用/启用 `ui-demo-a-panel`，看 Console 里 `ctx.effect` 的清理顺序；
- 查看页面源码里的 `window.__DSH_BOOT__`，并在浏览器 Network 里观察 `/plugins/<id>/client.js` 的加载顺序。
