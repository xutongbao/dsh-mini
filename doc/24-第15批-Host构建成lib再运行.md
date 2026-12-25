# 24 - 第 15 批：Host 构建成 `lib/index.js` 再运行

> 注：本文里「mini 开发模式也统一走构建后的 JS」的做法在下一批已改为和 DSH 的 `dev:web` 一致：开发时用 tsx 源码启动 Host，生产仍运行 `lib/*.js`，见 `25-第16批-开发模式用tsx源码启动Host.md`。

## 为什么上一批和 DSH 不一样？

上一批目标是把源码全部改成 TypeScript，Host 部分图省事用了 Node 26 的原生能力：

- `package.json` 的 `main` 直接写 `src/index.ts`；
- `node apps/cli/src/main.ts` 直接运行 TS 源码；
- Node 在加载 `.ts` 时自动去掉类型标注。

这样写确实能跑，但和 DSH 的运行方式不一致：

- DSH 生产运行的是构建后的 JS：各包 `package.json` 的 `main` 指向 `lib/index.js`，CLI 运行 `apps/cli/lib/bin.js`；
- DSH 的 Host 构建分两步：先用 tsc 把 Host 源码编译到 `lib/types/*.js`（同时生成 `.d.ts` 类型声明），再用根目录的 tsdown 把 `lib/types` 里的入口打包成各包的 `lib/index.js`（`apps/cli` 打包成 `lib/bin.js`）；
- Node 只负责执行 JS，不需要关心 TypeScript 语法；类型检查在构建阶段完成。

所以「Node 直接运行 `.ts`」只是 mini 当时为了少一步构建做的简化，并不是 DSH 的做法。

> 补充：DSH 的开发脚本 `dev:web` 会用 `tsx` 以源码方式启动 Host，方便调试；生产/构建后的入口仍然是 `lib/*.js`。mini 选择统一走「先构建、再运行 JS」这一条路，避免同时维护两套启动方式。

## 这次改了什么

新增 [tsdown.host.config.ts](../tsdown.host.config.ts)，用 tsdown 把 Host 半边的 TS 入口打包成 JS：

| 源文件 | 构建产物 | 运行时谁加载 |
| --- | --- | --- |
| `packages/host/webserver/src/index.ts` | `packages/host/webserver/lib/index.js` | Host 按 `main` 动态 import |
| `packages/client/modules/src/index.ts` | `packages/client/modules/lib/index.js` | Host 按 `main` 动态 import |
| `packages/client/hmr/src/index.ts` | `packages/client/hmr/lib/index.js` | Host 按 `main` 动态 import |
| `vendor/cordis/src/index.ts` | `vendor/cordis/lib/index.js` | 单独产出；CLI 打包时也会把用到的部分内联进去 |
| `apps/cli/src/main.ts` | `apps/cli/lib/main.js` | `npm start` / `npm run dev` 直接 `node` 运行 |

其他同步改动：

- 有 Host 半边的包（`webserver`、`modules`、`hmr`）和 `vendor/cordis` 的 `package.json` 里，`main` 从 `src/index.ts` 改成 `lib/index.js`，和 DSH 一致；
- `package.json` 新增 `build:host` 脚本，`start` 改成依次执行 `build:plugins` → `build:host` → `build:web` → `node apps/cli/lib/main.js`；
- `scripts/dev.ts` 首次构建时也执行一次 `build:host`，然后把 Host 子进程改成 `node apps/cli/lib/main.js`；
- `.gitignore` 增加 `vendor/cordis/lib/`、`apps/cli/lib/`（`packages/*/*/lib/` 之前已经忽略）；
- `tsconfig.json` 的 `include` 加入 `tsdown.host.config.ts`。

## tsdown Host 配置和浏览器配置的区别

| 配置项 | 浏览器（`tsdown.config.ts`） | Host（`tsdown.host.config.ts`） |
| --- | --- | --- |
| `platform` | `browser` | `node` |
| 是否打包本地依赖 | `unbundle: true`，保留 import 原样 | 默认打包：同一个入口引用的本地相对模块打进同一个 `lib/*.js` |
| JSX | 经典转换 `React.createElement` | 不需要 |
| 产物 | `lib/client.js`、`lib/store.js` | `lib/index.js`、`apps/cli/lib/main.js` |

为什么 Host 要打包本地相对模块？因为 `packages/client/modules/src/index.ts` 引用了 `apps/cli/src/packages.ts` 里的 `findPackage`、`clientEntryOf`，而 `apps/cli/src/main.ts` 引用了 `vendor/cordis/src/index.ts`、`patch.ts`、`packages.ts`。打包时把这些相对引用内联进各自的 `lib/*.js`，产物就不依赖源码目录结构，Node 也不需要任何 TS 加载器。

npm 依赖（例如 `yaml`）和 Node 内置模块（`node:fs`、`node:http` 等）保持在外部，运行时由 Node 正常解析。

## 验证

```bash
npm run typecheck    # 通过
npm run build:plugins # 生成浏览器 lib/client.js、lib/store.js
npm run build:host    # 生成 Host lib/index.js 和 apps/cli/lib/main.js
npm run build:web     # 生成 apps/web/dist
node apps/cli/lib/main.js  # Host 正常启动，/、/plugins/ui-slots/client.js、/shared/store.js、/assets/react.js 都返回 200
npm run dev -- --skip-build # dev 脚本能启动监听和构建后的 Host
```

构建产物里已经没有 `.ts` 引用：

- `apps/cli/lib/main.js` 只 import `node:*` 和 `yaml`；
- `packages/client/modules/lib/index.js` 只 import `node:*`；
- `packages/host/webserver/lib/index.js`、`packages/client/hmr/lib/index.js` 只 import `node:*`；
- `vendor/cordis/lib/index.js` 没有运行时 import。

## 还剩的差异

- mini 直接 `src/*.ts` → tsdown → `lib/index.js`，省掉了 DSH 的 `lib/types` 中间目录和 `.d.ts` 类型声明产物；构建工具仍然是同一个 tsdown；
- 每个包还没有自己的 `tsconfig.json` 和 tsdown 配置，仍共用根目录的 `tsconfig.json`、`tsdown.config.ts`、`tsdown.host.config.ts`；
- 仍然是单仓单包，没有 pnpm workspace 和 `node_modules` 软链接，插件包靠 `apps/cli/src/packages.ts` 扫描查找；
- Host 源码改动后仍需要重新运行 `npm run dev`（或重新 `npm run build:host`）才会生效；`dev` 目前只监听浏览器插件和网页外壳。
