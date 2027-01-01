# packages/ —— 包地图

这里是 dsh-mini 的核心包目录，布局对齐 DSH 的 `packages/<组>/<包>`：

- 每个子目录都是一个独立的 npm 包，有自己的 `package.json`、`README.md`、`tsconfig.json`、`tsdown.config.ts` 和 `src/`；
- 包名统一用 `@dsh-mini/dsh-*`（`vendor/cordis` 用 `@dsh-mini/cordis`）；
- 浏览器半边源码在 `src/client/index.ts(x)`，Host 半边源码在 `src/index.ts`；
- 只有浏览器半边的 `ui-*` 插件也有一个空的 Host 入口 `src/index.ts`（`apply` 什么也不做），生产时构建成 `lib/index.js`，让迷你 Loader 能按包名加载每个插件包（和 DSH 一致）；
- 所有包都在同一个 pnpm workspace 里：`package.json` 里的 `"workspace:*"`（dsh 系列内部包，发布时转成精确版本）或 `"workspace:~"`（对 vendor 包 `@dsh-mini/cordis`，和 DSH 一样发布时转成 `~0.1.0` 范围）表示引用本仓库的包，`pnpm install` 只在 `node_modules` 里建链接，不会从 npm 下载；所以 dsh-mini 的「按包名解析」只发生在 workspace 内部（和普通 SPA 构建时解析的对比见根 [README.md](../README.md) 的「新手对照」，workspace 协议详解见 [doc/37-pnpm-workspace协议新手教程.md](../doc/37-pnpm-workspace协议新手教程.md)）；
- 服务类型由提供服务的包自己声明：在 `src/client/index.ts(x)`（或 `packages/client/web/src/services.ts`）里导出服务接口，并用 `declare module '@dsh-mini/cordis'` 增强 `ServiceMap`；使用方通过 `import type {} from '<提供服务的包>/client'` 引入类型（和 DSH 用模块增强给 Cordis 的 `Context` 增加服务属性一致）。

## client/ —— 浏览器侧

| 包目录 | 包名 | 职责 |
| --- | --- | --- |
| [`client/hmr`](client/hmr/README.md) | `@dsh-mini/dsh-client-hmr` | 开发期插件级热替换；Host 半边监听文件并通过 SSE 通知，浏览器半边触发热替换 |
| [`client/modules`](client/modules/README.md) | `@dsh-mini/dsh-client-modules` | Host 半边：从 Loader 已加载插件里生成浏览器插件名单 `browserManifest` |
| [`client/web`](client/web/README.md) | `@dsh-mini/dsh-client-web` | 浏览器启动内核 `boot.ts`、基础样式和服务类型 `services.ts`（由 apps/web 的 Vite 打包） |
| [`client/ui-react`](client/ui-react/README.md) | `@dsh-mini/dsh-client-ui-react` | 提供共享 React 服务（`react`），对应浏览器地址 `/assets/react.js` |
| [`client/ui-slots`](client/ui-slots/README.md) | `@dsh-mini/dsh-client-ui-slots` | 槽位系统：`store.ts` 共享实现 + `slots` 服务插件 |
| [`client/ui-renderer`](client/ui-renderer/README.md) | `@dsh-mini/dsh-client-ui-renderer` | 把 `root` 槽位渲染到页面 `#root`，提供 `uiRenderer` 服务 |
| [`client/ui-layout`](client/ui-layout/README.md) | `@dsh-mini/dsh-client-ui-layout` | 声明 `root` / `sidebar` / `main` 槽位，提供 `layout` 服务 |
| [`client/ui-sidebar`](client/ui-sidebar/README.md) | `@dsh-mini/dsh-client-ui-sidebar` | 左侧导航栏，声明 `sidebar.panellist` 入口列表槽位 |
| [`client/ui-plugin-manager`](client/ui-plugin-manager/README.md) | `@dsh-mini/dsh-client-ui-plugin-manager` | 「插件」面板：列出可启停插件并调用 `pluginControl` 启停 |
| [`client/ui-demo-panel`](client/ui-demo-panel/README.md) | `@dsh-mini/dsh-client-ui-demo-panel` | 示例面板「我的演示」，可启停 |
| [`client/ui-demo-a-panel`](client/ui-demo-a-panel/README.md) | `@dsh-mini/dsh-client-ui-demo-a-panel` | 第二个示例面板「我的演示a」，可启停 |

## boot/ —— Host 启动辅助

| 包目录 | 包名 | 职责 |
| --- | --- | --- |
| [`boot/app-boot`](boot/app-boot/README.md) | `@dsh-mini/dsh-app-boot` | YAML 补丁叠加 `applyPatches` + profile 加载 `loadProfile`（对应 DSH `packages/boot/app-boot`） |

## host/ —— Host 侧

| 包目录 | 包名 | 职责 |
| --- | --- | --- |
| [`host/webserver`](host/webserver/README.md) | `@dsh-mini/dsh-host-webserver` | 本地 HTTP 服务：页面注入、插件脚本、`/assets/*` 与 `/shared/*` 静态资源 |

## 其他工作区成员

| 目录 | 包名 | 职责 |
| --- | --- | --- |
| `vendor/cordis` | `@dsh-mini/cordis` | 迷你 Cordis 插件框架（Host 与浏览器共用）+ `@dsh-mini/cordis/loader` 迷你 Loader（按包名加载 Host 插件） |
| `apps/cli` | `@dsh-mini/dsh` | Host 启动入口：按 profile 加载组合包补丁、加载 Host 插件，并提供 `pnpm dsh-mini plugin` 命令 |
| `apps/web` | `@dsh-mini/dsh-web-frontend` | 网页外壳：`index.html` + Vite 构建 |

## 单独构建一个包

```bash
pnpm --filter @dsh-mini/dsh-client-ui-slots run build   # 只构建 ui-slots → lib/index.js、lib/client.js、lib/store.js
pnpm --filter @dsh-mini/dsh-host-webserver run build    # 只构建 webserver → lib/index.js
pnpm --filter @dsh-mini/dsh run build                   # 只构建 CLI → lib/main.js
```

也可以一次构建全部：

```bash
pnpm run build:plugins   # 所有浏览器插件 + ui-slots store
pnpm run build:host      # 所有 Host 半边 + CLI
pnpm run build:web       # 网页外壳（apps/web/dist）
```

清理和打包校验：

```bash
pnpm run clean          # 删除所有包的 lib/、apps/web/dist/、dist/ 和 *.tsbuildinfo
pnpm run pack:all       # 把全部包打成 tarball 到 dist/npm/（不上传）
pnpm run verify:packs   # 检查 tarball 内的入口文件、license、README、workspace 协议改写等
```

每个包的 `package.json` 都声明了 `license: "MIT"`、`repository`（带 `directory`）和 `publishConfig`；`files` 显式列出 `lib/index.js`、`lib/client.js`、`lib/types/**/*.d.ts` 和 `src`，避免依赖 npm 自动把 `main` 指向的文件加进 tarball。说明见 [doc/50-第29批-npm包元数据与tarball校验.md](../doc/50-第29批-npm包元数据与tarball校验.md)。

每个包的 `build` 脚本先执行 `tsc -b tsconfig.json` 生成本包的 `lib/types/**/*.d.ts`，再执行 `tsdown`（`@dsh-mini/dsh-client-web` 只生成类型声明，网页外壳仍由 `apps/web` 的 Vite 打包）。每个包的 `tsconfig.json` 是一个独立的 TypeScript 工程：浏览器侧包继承 `tsconfig.base.client.json`，Host 侧包继承 `tsconfig.base.json`，`include` 只包含自己的 `src`，并通过 `references` 指向依赖的包工程；`packages/client/hmr` 这种双半边包拆成 `tsconfig.host.json` + `tsconfig.client.json` 两个工程，再由它的 `tsconfig.json` 组合。

根目录的 `tsconfig.json` 是 Solution 文件，只 `references` Host / Client 两个聚合工程：`tsconfig.host.json` 负责 Host 包和构建脚本，`tsconfig.client.json` 负责浏览器包。`pnpm run typecheck`（`tsc -b tsconfig.json`）和 `pnpm run build:types`（`tsc -b tsconfig.host.json tsconfig.client.json`）都会沿项目引用按依赖顺序检查并生成声明；`tsconfig.base.json` 里的 `paths` 分成手写区和 `pnpm run gen:tsconfig-paths` 生成的包根别名（只覆盖包名等于 `@dsh-mini/dsh-<目录名>` 的包，目前只有 `dsh-app-boot`），浏览器插件的 `/client` 子路径由通配符 `@dsh-mini/dsh-client-*/client` 统一映射到 `src/client`；`pnpm run verify:tsconfig-paths` 可检查生成区是否过期以及是否有包漏写根别名。

根 `tsdown.config.ts` 用 tsdown 的 workspace 模式驱动所有包，进入每个包读取它的 `tsdown.config.ts`；包级配置用 `scripts/tsdown-presets.ts` 里的 `browserBuild` / `hostBuild` 生成任务，再用 `packageBuild({ host, client })` 包一层，根据 `--env.DSH_BUILD_FACE host|client` 只返回对应的半边（单包构建不传 face，返回全部），所以单包构建和根构建产物一致。
