# dsh-mini

> 一个用来理解 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）前端架构的迷你复刻项目：**插件清单 + Host/浏览器双半边 + 迷你 Cordis + 槽位渲染**。

dsh-mini 用尽量少的代码还原 DSH 的核心机制：没有固定的 `App.tsx` 和路由，页面由插件注册到槽位、再由唯一的渲染器统一挂载；Host 端按包名加载插件、生成浏览器插件名单，浏览器端用一套迷你 Cordis 按依赖激活插件。

项目全部使用 TypeScript，源码中文注释详细，适合作为阅读 DSH 之前的对照实现。

## 命令与目录命名约定

- mini 的所有命令统一使用 `dsh-mini`，例如 `pnpm dsh-mini plugin --profile web ...`；后续安装后的可执行命令也计划命名为 `dsh-mini`，避免和真实 DSH 的 `dsh` 命令冲突。
- 用户配置目录（dsh-mini home）为 `~/.dsh-mini`（可通过环境变量 `DSH_MINI_HOME` 覆盖），profile 位于 `<home>/profiles/<名字>/`，不会读写真实 DSH 的 `~/.dsh`。
- `package.json` / `cordis.patch.yml` 里的 `dsh.profile`、`dsh.bundle`、`dsh.client` 字段保留原名：它们是对齐 DSH 的插件协议字段，不是系统命令或目录。
- 所有开发、构建和验证都在 `D:\source\dsh-mini` 内进行，不修改 DSH 仓库。

## 核心特性

- **分层插件清单**：profile 位于 dsh-mini home 下（默认 `~/.dsh-mini/profiles/<名字>/`，可用 `DSH_MINI_HOME` 覆盖）。首次启动 `web` 时如果 `package.json` 不存在，会自动按模板创建 `package.json`（`dsh.profile.bundles` 初始为 `@dsh-mini/dsh-base`、`@dsh-mini/dsh-web-app`）、空的 `cordis.patch.yml` 和 `pnpm-workspace.yaml`；启动时按顺序叠加各组合包的 `cordis.patch.yml`，最后叠加 profile 自己的 `cordis.patch.yml` 用户层，支持 `insert`、按 `id` 覆盖配置、`disabled` 禁用。
- **安装第三方插件**：提供 `pnpm dsh-mini plugin --profile web add <包名或本地目录>` / `remove <包名>`，在 profile 目录（默认 `~/.dsh-mini/profiles/web/`）里调用 pnpm 安装或卸载第三方包，并自动同步 `dsh.profile.bundles`；仓库内附带可安装的示例包 `examples/third-party-panel/`。
- **双半边插件**：一个插件包可以同时拥有 Host 半边（包内源码入口 `src/index.ts`，构建后输出到包内 `lib/index.js`，在 Node 里运行）和浏览器半边（包内源码入口 `src/client/index.ts(x)`，构建后输出到包内 `lib/client.js`，由浏览器加载），例如 `packages/client/hmr/`（包名 `@dsh-mini/dsh-client-hmr`）。
- **迷你 Loader 按包名加载**：以插件包 `packages/client/ui-sidebar`（包名 `@dsh-mini/dsh-client-ui-sidebar`）为例——开发模式由 tsx 读取 `tsconfig.base.json` 的 `paths`，把包名映射到该包的源码目录 `packages/client/ui-sidebar/src`，再加载目录里的入口文件 `packages/client/ui-sidebar/src/index.ts`；生产模式从 `bundles/web-app/package.json` 出发按 `node_modules` 链接找到该包的构建产物 `packages/client/ui-sidebar/lib/index.js`。第三方插件装在 profile 的 `node_modules`，Loader 会先从该 profile 的 `package.json` 这个解析基准找它（开发模式同样回退到它的 `lib/index.js`）。包目录和 `package.json` 从实际加载的模块位置反推。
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

打开 <http://127.0.0.1:3100> 即可看到页面。`pnpm start` 会先完整构建，再执行 `node apps/cli/lib/bin.js --profile web` 启动 Host。

第一次启动 `web` 时，如果 `~/.dsh-mini/profiles/web/package.json` 不存在，会自动创建 profile 目录和三个配置文件；已有文件不会被覆盖。如果不想写入用户目录，可以设置 `DSH_MINI_HOME` 指向临时目录：

```bash
DSH_MINI_HOME=D:/tmp/dsh-mini-home pnpm dsh-mini web
```

也可以直接使用统一的命令行入口（开发时通过 tsx 运行 `apps/cli/src/bin.ts`）：

```bash
pnpm dsh-mini web                 # 启动 Host（等价于 --profile web）
pnpm dsh-mini --profile web       # 显式指定 profile
pnpm dsh-mini --help              # 查看用法
pnpm dsh-mini --version           # 查看版本
```

开发时推荐：

```bash
pnpm run dev
```

`pnpm run dev` 会先做一次完整构建，然后同时启动 4 个监听进程，并用 nodemon + tsx 以源码方式启动 Host。按 `Ctrl+C` 会关闭所有子进程。

## 它是怎么工作的

下面用 `<home>` 表示 dsh-mini home（设置了环境变量 `DSH_MINI_HOME` 时就是它，否则是 `~/.dsh-mini`）：

```text
<home>/profiles/web/package.json 的 dsh.profile.bundles
  → 各组合包的 cordis.patch.yml（@dsh-mini/dsh-base、@dsh-mini/dsh-web-app、第三方 bundle）
  → <home>/profiles/web/cordis.patch.yml 用户层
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
   - `build:host`（`--env.DSH_BUILD_FACE host`）：tsdown 让各包只返回 Host 半边任务，打成 `lib/index.js`、迷你 Loader 打成 `vendor/cordis/lib/loader.js`、CLI 打成 `apps/cli/lib/bin.js`（唯一的命令行入口，和 DSH 一样不再保留 main 兼容入口）；
   - `build:types`：`tsc -b` 生成各包 `lib/types/**/*.d.ts`；
   - `build:web`：Vite 打包网页外壳到 `apps/web/dist/`（含共享 React `/assets/react.js`）。
2. CLI 读取 `<home>/profiles/web/package.json` 的 `dsh.profile.bundles`（首次启动 `web` 会自动初始化 profile），按顺序加载各组合包的 `cordis.patch.yml`（`@dsh-mini/dsh-base` → `@dsh-mini/dsh-web-app` → 已安装的第三方组合包），再应用 `<home>/profiles/web/cordis.patch.yml` 用户层，得到最终插件行。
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

dsh-mini 的仓库内置插件（`@dsh-mini/*`）仍然只在 workspace 内部按包名解析，并没有真正发布到 npm；但各插件包都保留了和 DSH 对齐的结构（`name`、`license`、`repository`、`exports` 的 `./client` 子路径、`files` 显式包含 `lib/index.js`、`lib/client.js`、`lib/types/**/*.d.ts` 和 `src`、`publishConfig.access: "public"`），方便对照学习，也方便以后演练打包发布（见 [doc/33-第22批-打包与发布演练.md](doc/33-第22批-打包与发布演练.md) 和 [doc/50-第29批-npm包元数据与tarball校验.md](doc/50-第29批-npm包元数据与tarball校验.md)）。另外 mini 已经支持像 DSH 一样把第三方插件包安装到 profile 的 `node_modules`（默认 `~/.dsh-mini/profiles/web/node_modules`，见下面「安装第三方插件」）。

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
     - 开发模式（`pnpm run dev`）：tsx 读取 `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承它），按「包名 → 源码目录」对照表找到本仓库的源码。例如 YAML 里的 `@dsh-mini/dsh-client-ui-layout` 对应目录 `./packages/client/ui-layout/src`，tsx 会加载该目录下的入口文件 `packages/client/ui-layout/src/index.ts` 并执行它（`index.ts` 导出 `apply` 给迷你 Loader 调用）；因为 tsx 能边运行边转换 TypeScript，所以不用先 build 成 `lib/index.js`；如果写的是 `包名/client`，则由通配符映射到对应包的 `src/client/index.ts(x)`；
     - 生产模式（`pnpm start`）：Node 先尝试从 `<home>/profiles/web/package.json`（第三方插件安装在这里的 `node_modules`），再尝试从 `bundles/web-app/package.json`，按 `node_modules` 查找规则找到对应包的 `lib/index.js`；
  3. 「**只在 workspace 内部**」说的是仓库内置插件：mini 没有把 `@dsh-mini/*` 这些包发布到 npm，而是利用 pnpm workspace —— `pnpm install` 时 pnpm 会根据各 `package.json` 里的 `"workspace:*"` 把本仓库的包目录链接进 `node_modules`（例如 `bundles/web-app/node_modules/@dsh-mini/dsh-client-ui-layout` 指向 `packages/client/ui-layout`）。所以解析内置插件时始终是本仓库里的包，不会去 npm 下载；第三方插件则通过 `pnpm dsh-mini plugin --profile web add ...` 安装到 `<home>/profiles/web/node_modules`，由 profile 这个解析基准找到。
  4. 浏览器端同样不按 npm 包名找代码：Host 的 `client-modules` 根据 Loader 记下的包目录，把每个插件的 `lib/client.js` 映射成 `/plugins/<id>/client.js`；浏览器里的 `boot.ts` 只请求这些 URL，共享 React 也是通过 `/assets/react.js` 这样的地址提供。

这样做是为了对齐 DSH 的插件方式。DSH 里的 **profile** 可以理解成「一套用户启动配置的文件夹」：

- 目录名就是 profile 的名字（默认 Web 的叫 `web`），位于 `$DSH_HOME/profiles/<名字>/`（通常是 `~/.dsh/profiles/web/`）；
- 里面的 `package.json` 声明这套配置装了哪些组合包/插件（以及顺序）；
- 里面的 `cordis.patch.yml` 是用户自己的插件配置覆盖层；
- 里面的 `node_modules` 是安装依赖后、从 npm 真正下载下来的插件包；执行 `dsh --profile web` 启动时，Loader 就从这里按包名找插件。

DSH 发布后，组合包和插件包都通过 npm 正式分发；mini 不发布 npm 包，而是把仓库内目录映射成同样的结构：

- `bundles/base`（`@dsh-mini/dsh-base`）、`bundles/web-app`（`@dsh-mini/dsh-web-app`）是内置组合包，它们的 `package.json` 用 `dsh.bundle.patch` 声明自己的 `cordis.patch.yml`；
- mini 的 profile 同样放在 dsh-mini home 下：默认 `~/.dsh-mini/profiles/<名字>/`，或 `DSH_MINI_HOME/profiles/<名字>/`（对应 DSH 的 `$DSH_HOME/profiles/<名字>/`，绝不读写 `~/.dsh`）；
- 首次启动 `web` 时自动按模板创建 `package.json`、`cordis.patch.yml`、`pnpm-workspace.yaml`；
- `package.json` 是 profile 清单：`dsh.profile.bundles` 列出启用的组合包，`dependencies` 记录额外安装的第三方包；
- `cordis.patch.yml` 是 profile 自己的用户 patch 层；
- 第三方包通过 `pnpm dsh-mini plugin --profile web add <包>` 安装到 profile 的 `node_modules`，和 DSH 的 profile 安装方式一致；
- 内置插件仍由 `bundles/web-app/package.json` + `bundles/web-app/node_modules` 的 pnpm workspace 链接提供。

关于 `package.json` 里 `workspace:*` 和 `workspace:~` 的区别、本地链接和发布时的版本改写，见专门的新手教程：[doc/37-pnpm-workspace协议新手教程.md](doc/37-pnpm-workspace协议新手教程.md)。

### 安装第三方插件

mini 提供了一个本地第三方组合包示例 `examples/third-party-panel/`（包名 `dsh-mini-example-panel`，里面已经放好构建好的 `lib/index.js`、`lib/client.js`、`cordis.patch.yml`）：

```bash
# 安装到 ~/.dsh-mini/profiles/web/node_modules（或 DSH_MINI_HOME 指定的 home），并把包名写进 dsh.profile.bundles
pnpm dsh-mini plugin --profile web add ./examples/third-party-panel

# 重启后页面侧边栏会出现「第三方插件」入口
pnpm start
# 或者开发模式（内置插件跑 src 源码，第三方插件回退加载它的 lib/index.js）
pnpm run dev

# 卸载并移除 bundles 里的记录
pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
```

注意：

- `--profile` 要写在 `add` / `remove` 前面，和 DSH 命令一致；其余参数会原样转发给 pnpm（在 profile 目录里执行）；
- 安装或卸载后需要重启 Host（`pnpm run dev` 或 `pnpm start`），运行中的进程不会自动重读 profile；
- 只有 package.json 里声明了 `dsh.bundle.patch` 的包会自动加入 `dsh.profile.bundles`，普通依赖只装进 `dependencies`；
- 第三方插件的浏览器代码直接作为 ES Module 发给浏览器，不能用 `import React from 'react'` 这类裸包名导入，需要 React 或槽位服务时通过 `ctx.get(...)` / `inject` 获取；Host 入口必须导出 `apply` 函数；
- 完整说明见 [doc/43-第27批-支持安装第三方插件.md](doc/43-第27批-支持安装第三方插件.md)。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pnpm run dev` | 完整构建 + 4 个监听进程 + nodemon/tsx 源码启动 Host |
| `pnpm start` | 完整构建后以生产模式启动 Host（`node apps/cli/lib/bin.js --profile web`） |
| `pnpm dsh-mini web` / `pnpm dsh-mini --profile web` | 启动指定 profile 的 Host（开发时用 tsx 运行 `apps/cli/src/bin.ts`） |
| `pnpm dsh-mini --help` / `pnpm dsh-mini --version` | 查看命令行用法 / 版本号 |
| `pnpm dsh-mini plugin --profile web add <包>` | 在 profile 目录（默认 `~/.dsh-mini/profiles/web/`）里用 pnpm 安装第三方插件，并同步 `dsh.profile.bundles` |
| `pnpm dsh-mini plugin --profile web remove <包>` | 卸载第三方插件，并从 `dsh.profile.bundles` 移除 |
| `pnpm run build` | 依次执行 `build:plugins`、`build:host`、`build:types`、`build:web` |
| `pnpm run typecheck` | 整仓 TypeScript 类型检查（`tsc -b tsconfig.json`，沿 Host/Client 两个聚合工程检查所有包和脚本） |
| `pnpm run check:versions` | 检查所有工作区包版本是否一致 |
| `pnpm run clean` | 删除所有包的 `lib/`、`apps/web/dist/`、`dist/` 和 `*.tsbuildinfo` 构建产物 |
| `pnpm run pack:all` | 构建后把所有工作区包和示例包打成 `.tgz`，输出到 `dist/npm/`（只打包到本地，不上传） |
| `pnpm run verify:packs` | 校验 `dist/npm/` 里每个 tarball 的入口文件、`license`、README、`workspace:` 协议改写等 |
| `pnpm run build:plugins` | 只构建浏览器插件与 `ui-slots` 共享模块 |
| `pnpm run build:host` | 只构建 Host 半边、迷你 Loader 与 CLI |
| `pnpm run build:types` | 通过 `tsconfig.host.json` / `tsconfig.client.json` 两个聚合工程为所有包生成 `lib/types` 类型声明 |
| `pnpm run build:web` | 只用 Vite 构建网页外壳 |
| `pnpm run watch:plugins` | 只监听并重建浏览器插件 |
| `pnpm run gen:tsconfig-paths` | 扫描 `packages/*/*`，生成包名等于 `@dsh-mini/dsh-<目录名>` 的包根别名（指向 `src` 目录） |
| `pnpm run verify:tsconfig-paths` | 只检查 `tsconfig.base.json` 的包根别名是否过期、是否有包漏写（不写入） |

单独构建某个包（每个包的 `build` 脚本都会先生成类型声明再打包）：

```bash
pnpm --filter @dsh-mini/dsh-client-ui-layout run build   # Host 空入口 + 浏览器半边
pnpm --filter @dsh-mini/dsh-client-ui-slots run build    # lib/index.js + lib/client.js + lib/store.js
pnpm --filter @dsh-mini/dsh-host-webserver run build     # lib/index.js
pnpm --filter @dsh-mini/cordis run build                 # lib/index.js + lib/loader.js
pnpm --filter @dsh-mini/dsh run build                    # lib/bin.js
pnpm --filter @dsh-mini/dsh-web-frontend run build       # apps/web/dist
```

## 打包 npm tarball（本地演练，不上传）

所有工作区包的 `package.json` 都补齐了和 DSH 对齐的发布元数据：

- `"license": "MIT"`，仓库根目录有 `LICENSE` 文件（pnpm pack 时会自动放进各工作区包的 tarball）；
- `"repository"`（GitHub 地址 + 本包在仓库里的 `directory`）；
- 根 `package.json` 和 `apps/cli/package.json` 的 `"engines.node": ">=22.18.0"`；
- `files` 显式列出 `lib/index.js`、`lib/client.js`、`lib/types/**/*.d.ts`、`src` 等；
- `@dsh-mini/dsh-client-web` 的 `./services` 子路径只保留 `types` 条件（它是纯类型文件，没有运行时代码）。

完整构建并打 tarball、检查内容：

```bash
pnpm run clean
pnpm run build
pnpm run check:versions
pnpm run pack:all       # 输出 19 个 .tgz 到 dist/npm/（18 个工作区包 + examples/third-party-panel）
pnpm run verify:packs   # 检查每个 tarball 的入口、license、README、workspace 协议改写等
```

`pack:all` 只在本机生成 `.tgz`，**不会执行 `npm publish`**；真正上传到 npm 必须人工确认。
详细说明见 [doc/50-第29批-npm包元数据与tarball校验.md](doc/50-第29批-npm包元数据与tarball校验.md)。

## 开发模式

`pnpm run dev` 启动 5 个常驻进程：

| 进程 | 作用 |
| --- | --- |
| `tsc -b tsconfig.host.json tsconfig.client.json --watch` | 类型检查监听（沿 Host / Client 聚合工程检查并增量构建） |
| `tsdown --env.DSH_BUILD_FACE host --watch` | Host 构建监听 |
| `tsdown --env.DSH_BUILD_FACE client --watch` | 浏览器插件构建监听 |
| `vite build --watch` | 网页外壳构建监听 |
| `nodemon` → `node --import tsx/esm apps/cli/src/bin.ts web` | Host 进程：源码变化自动重启 |

读上表最容易卡住的地方是 `node --import tsx/esm apps/cli/src/bin.ts web`：

- Node 原生不能直接执行 `.ts` 文件；`--import tsx/esm` 会先加载 tsx，让 Node 能边运行边转换 TypeScript。
- tsx 还会读取 `tsconfig.base.json` 的 `paths` 表（根 `tsconfig.json` 通过 `extends` 继承它），把源码里的包名直接解析到各包源码：
  - `import { createContext } from '@dsh-mini/cordis'` → `vendor/cordis/src/index.ts`
  - Loader 运行时 `import.meta.resolve('@dsh-mini/dsh-client-ui-sidebar')` → `packages/client/ui-sidebar/src/index.ts`
- 所以开发模式运行的是 `src` 源码。`pnpm start` 改为 `node apps/cli/lib/bin.js --profile web`，不经过 tsx，也不读 `paths`，Node 按 `node_modules` 找各包编译后的 `lib/index.js`。
- 第三方插件不在 `paths` 表里：开发模式下 `import.meta.resolve` 失败后，Loader 会回退到按 `node_modules` 规则从 profile 的 `package.json` 解析，加载第三方包自带的 `lib/index.js`。
- 完整流程图和例子见 [doc/41-开发模式tsx与paths新手教程.md](doc/41-开发模式tsx与paths新手教程.md)。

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
│   ├── base/                 # @dsh-mini/dsh-base：基础组合包（package.json + YAML）
│   └── web-app/              # @dsh-mini/dsh-web-app：Web 组合包（YAML + 插件依赖声明）
├── examples/
│   └── third-party-panel/    # dsh-mini-example-panel：可安装的第三方组合包示例
├── packages/
│   ├── boot/app-boot/        # @dsh-mini/dsh-app-boot：YAML 补丁算法 + profile 加载
│   ├── client/
│   │   ├── hmr/              # @dsh-mini/dsh-client-hmr：Host + 浏览器双半边热替换
│   │   ├── modules/          # @dsh-mini/dsh-client-modules：生成浏览器插件名单
│   │   ├── web/              # @dsh-mini/dsh-client-web：浏览器启动内核 boot.ts
│   │   └── ui-*/             # @dsh-mini/dsh-client-ui-*：React 界面与槽位插件
│   └── host/webserver/       # @dsh-mini/dsh-host-webserver：本地 HTTP 服务
├── vendor/cordis/            # @dsh-mini/cordis：迷你 Cordis 与迷你 Loader
├── scripts/                  # dev.ts、clean.ts、pack-all.ts、verify-packs.ts、tsdown-presets.ts 等脚本
├── doc/                      # 分阶段学习笔记
├── ARCHITECTURE.md           # 架构详解
├── nodemon.json              # Host 监听与重启配置
├── tsdown.config.ts          # 唯一一份 tsdown 根配置：workspace 模式驱动所有包，DSH_BUILD_FACE 区分 Host/浏览器
├── tsconfig.base.json        # 公共 TypeScript 选项 + paths（手写区 + 生成的标准包根别名 + /client 通配符）
├── tsconfig.base.client.json # 浏览器侧公共配置（DOM、JSX，不加载 Node 全局类型）
├── tsconfig.host.json        # Host 侧聚合工程：构建脚本 + Host 包工程的 references
├── tsconfig.client.json      # 浏览器侧聚合工程：所有浏览器包工程的 references
└── tsconfig.json             # Solution 文件：files: []，只 references 上面两个聚合；extends base 供 tsx 读取 paths
```

profile 不在仓库目录里：默认位于 `~/.dsh-mini/profiles/web/`（可用 `DSH_MINI_HOME` 覆盖），首次启动自动初始化。仓库里不再有 `profiles/` 目录。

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
5. TypeScript 工程配置：
   - 新包目录里已有模板的 `tsconfig.json`（继承 `tsconfig.base.client.json`，`include: ["src"]`，`references` 指向它用到的包工程）和 `tsdown.config.ts`；
   - 在根 `tsconfig.client.json` 的 `references` 里加上 `{ "path": "./packages/client/ui-my-panel" }`，这样 `pnpm run typecheck` / `pnpm run build:types` 会检查并生成这个包的类型声明；
   - 在 `tsconfig.base.json` 的 `paths` 手写区加一条根别名 `"@dsh-mini/dsh-client-ui-my-panel": ["./packages/client/ui-my-panel/src"]`：包名带着 `client-` 前缀，不能由目录名推导，所以和 DSH 一样手写根别名；`/client` 子路径已经由通配符 `@dsh-mini/dsh-client-*/client` 统一映射，不需要再写一条。如果包名是标准形式 `@dsh-mini/dsh-<目录名>`，运行 `pnpm run gen:tsconfig-paths` 会自动生成；`pnpm run verify:tsconfig-paths` 会检查是否有包漏写根别名；
   - 像其他面板包一样在 `devDependencies` 里声明 `@dsh-mini/cordis`、`@dsh-mini/dsh-client-ui-react`、`@dsh-mini/dsh-client-ui-slots`（如果用到别的包，同时把它的 `tsconfig.json` 路径加进新包的 `references`）；
6. 重新运行 `pnpm run dev` 或 `pnpm start`。

## 和 DSH 的对应关系

| dsh-mini | DSH |
| --- | --- |
| `bundles/*/cordis.patch.yml`、`~/.dsh-mini/profiles/web/package.json`、`~/.dsh-mini/profiles/web/cordis.patch.yml`（`DSH_MINI_HOME` 可覆盖） | `packages/bundle/*/cordis.patch.yml`、`$DSH_HOME/profiles/web/` 下的 profile 配置（`dsh.profile.bundles` + 用户 patch 层） |
| `~/.dsh-mini/profiles/web/pnpm-workspace.yaml`、`pnpm dsh-mini plugin --profile web ...`、`DSH_MINI_HOME`、`resolveProfileDir` / `initProfile` | `$DSH_HOME/profiles/web/pnpm-workspace.yaml`、`dsh plugin --profile web ...`、`$DSH_HOME`、`resolveProfileDir` / `initProfile` |
| `apps/cli/src/bin.ts`、`apps/cli/src/args.ts`、`apps/cli/src/profile-boot.ts`、`apps/cli/src/plugin.ts`、`packages/boot/app-boot/src/patch.ts`、`packages/boot/app-boot/src/profile.ts` | `apps/cli/src/bin.ts` + `args.ts` + `profile-boot.ts` + `plugin.ts`、`packages/boot/app-boot`（补丁与 profile 加载）、`packages/boot/plugin-manager`（安装同步） |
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
| 根 `tsconfig.json` Solution + `tsconfig.base.json` / `tsconfig.base.client.json` / `tsconfig.host.json` / `tsconfig.client.json` + 每包 `tsconfig.json` + `gen:tsconfig-paths` | 根 `tsconfig.json` Solution + `tsconfig.base.json` / `tsconfig.base.client.json` / `tsconfig.host.json` / `tsconfig.client.json` + 每包 `tsconfig.json`（双半边包如 hmr 拆分）+ `gen-tsconfig-paths` |

### 已知简化

- mini 的 Loader 只在启动时加载一次，解析基准为 `<home>/profiles/web/package.json` 和 `bundles/web-app/package.json` 两个；支持通过 `pnpm dsh-mini plugin` 安装/卸载第三方组合包，支持 `dsh-mini --profile <名字>` / `dsh-mini <名字>` 启动指定 profile，profile 默认放在 `~/.dsh-mini`（`DSH_MINI_HOME` 可覆盖）并支持首次自动初始化模板；还没有 `--patch`、运行时热重载和运行中热增删插件，内置组合包和前端资源仍从仓库目录查找（安装锚点解析在第 32 批）。
- 开发/生产模式由入口扩展名（`.ts` / `.js`）判断，开发模式先用 tsx + `tsconfig` 的 `paths` 解析内置包，找不到时再回退到 `createRequire(baseUrl).resolve`；DSH 通过 tsx + profile-resolution 的解析钩子统一处理。
- 热替换用 `fs.watch` + SSE，只对面板插件做局部替换；DSH 使用 stat 轮询 + Remote/WebSocket 流，支持所有插件替换和模块图同步。
- 构建上 tsdown 直接从 `src/*.ts` 产出 `lib/*.js`；DSH 先由 tsc 输出 `lib/types/*.js` 再打包。
- mini 的包目前只在 workspace 内使用，没有真正发布到 npm；DSH 的每个非 `private` 包都会按依赖顺序发布到 npm（原因见上面「为什么插件包也要发布到 npm？」）。
- 只保留最小的 Cordis 服务注入、槽位系统和 React 渲染，省略了多语言、Session、权限、Remote API、样式系统等能力。

## 学习与参考

- [ARCHITECTURE.md](ARCHITECTURE.md)：从「没有 App.tsx 的 SPA」讲起，完整梳理一次页面渲染流程；
- [packages/README.md](packages/README.md)：包地图，以及每个包的单独构建命令；
- [doc/](doc/)：按开发批次整理的原理笔记（例如 [DSH 的 monorepo 介绍与优势](doc/28-DSH的monorepo介绍与优势.md)、[dev.ts 开发脚本导读](doc/34-dev.ts开发脚本新手导读.md)、[迷你 Loader 按包名加载插件](doc/35-第23批-迷你Loader按包名加载插件.md)、[pnpm workspace 协议新手教程](doc/37-pnpm-workspace协议新手教程.md)、[根 tsdown 配置改用 workspace 模式](doc/38-第25批-根tsdown配置改用workspace模式.md)、[tsdown 新手教程（webpack 视角）](doc/39-tsdown新手教程（webpack视角）.md)、[对齐 DSH 的 tsconfig 结构](doc/40-第26批-对齐DSH的tsconfig结构.md)、[开发模式下 tsx 与 paths](doc/41-开发模式tsx与paths新手教程.md)、[支持安装第三方插件](doc/43-第27批-支持安装第三方插件.md)）。

建议阅读顺序：

1. `packages/client/ui-demo-panel/src/client/index.tsx`：最小插件，注册页面与侧边栏入口；
2. `packages/client/ui-sidebar/src/client/index.tsx`：入口如何被收集、排序、渲染；
3. `packages/client/ui-layout/src/client/index.tsx`：槽位声明与 `selectPanel`；
4. `packages/client/ui-slots/src/client/store.ts`：槽位系统实现；
5. `packages/client/web/src/boot.ts` + `vendor/cordis/src/index.ts`：浏览器如何加载并激活插件；
6. `apps/cli/src/bin.ts` + `args.ts` + `profile-boot.ts` + `vendor/cordis/src/loader.ts` + `packages/client/modules/src/index.ts`：命令行入口如何分派，Host 如何组装插件行并生成浏览器名单；
7. `packages/client/hmr/`：插件级热替换的完整链路。

动手试试：

- 在 `~/.dsh-mini/profiles/web/cordis.patch.yml`（或 `DSH_MINI_HOME` 指定的 profile）里取消注释 `disabled: true`，禁用某个插件后重启；
- 执行 `pnpm dsh-mini plugin --profile web add ./examples/third-party-panel` 安装示例第三方插件，重启后查看侧边栏「第三方插件」入口，再 `remove` 卸载；
- 打开页面左侧「插件」页，停用/启用 `ui-demo-a-panel`，看 Console 里 `ctx.effect` 的清理顺序；
- 查看页面源码里的 `window.__DSH_BOOT__`，并在浏览器 Network 里观察 `/plugins/<id>/client.js` 的加载顺序。
