# 23 - 第 14 批：全部改成 TypeScript

> 注：本文里「Host 由 Node 直接运行 `.ts`」的做法在下一批已改成先构建成 `lib/index.js` 再运行，见 `24-第15批-Host构建成lib再运行.md`。

## 先回答：DSH 是不是都用 TS？

基本是，但不完全。DSH 里绝大多数源码都是 `.ts` / `.tsx`，不过仔细找也能看到极少数 `.js`，例如 `packages/client/ui-slots/src/index.js`。那个文件是包的根入口（没有 `index.ts`），专门给「从包根解析」的场景留的占位实现，注释里解释了原因。

所以「对齐 DSH 用 TS」的合理目标是：**mini 里我们自己写的源码都用 TypeScript**，构建产物（`lib/client.js`、`apps/web/dist/*`）仍然是浏览器要执行的 JS。

## 改之前：哪些还是 JS

| 类别 | 文件 |
| --- | --- |
| Host 入口和工具 | `apps/cli/src/main.mjs`、`patch.mjs`、`packages.mjs` |
| Host 插件半边 | `packages/host/webserver/src/index.mjs`、`packages/client/modules/src/index.mjs`、`packages/client/hmr/src/index.mjs` |
| 公共模块 | `vendor/cordis/src/index.js`、`packages/client/ui-slots/src/client/store.js`、`packages/client/ui-react/src/react-entry.js` |
| 构建配置和脚本 | `apps/web/vite.config.js`、`scripts/dev.mjs` |

浏览器插件源码和网页外壳 `boot.ts` 已经在之前的批次里改成了 TS。

## 这次改成什么

上面这些文件全部改成 `.ts`：

| 之前 | 现在 |
| --- | --- |
| `apps/cli/src/main.mjs` | `apps/cli/src/main.ts` |
| `apps/cli/src/patch.mjs` | `apps/cli/src/patch.ts` |
| `apps/cli/src/packages.mjs` | `apps/cli/src/packages.ts` |
| `packages/host/webserver/src/index.mjs` | `packages/host/webserver/src/index.ts` |
| `packages/client/modules/src/index.mjs` | `packages/client/modules/src/index.ts` |
| `packages/client/hmr/src/index.mjs` | `packages/client/hmr/src/index.ts` |
| `vendor/cordis/src/index.js` | `vendor/cordis/src/index.ts` |
| `packages/client/ui-slots/src/client/store.js` | `packages/client/ui-slots/src/client/store.ts` |
| `packages/client/ui-react/src/react-entry.js` | `packages/client/ui-react/src/react-entry.ts` |
| `apps/web/vite.config.js` | `apps/web/vite.config.ts` |
| `scripts/dev.mjs` | `scripts/dev.ts` |

各包 `package.json` 里的 `main` 也相应改成 `src/index.ts`。

## 不同代码由谁把 TS 变成 JS？

这是这次最关键的问题。浏览器和旧式 Node 只认识 JS，所以每条路径都要有一个「去类型」的环节：

### 1. Host 端：Node 直接运行 `.ts`

Node 24 及以上（本机是 Node 26）内置了 TypeScript 类型剥离：运行 `node apps/cli/src/main.ts` 时，Node 会在加载时把类型标注删掉，再执行剩下的 JS。

- 不需要额外安装 `tsx` 或 `ts-node`；
- 不做类型检查（类型错误不会阻止运行），类型检查仍然由 `npm run typecheck` 负责；
- 因为 Node 原生 ESM 要求写全扩展名，源码里的相对 import 要写 `.ts`，例如 `import { findPackage } from './packages.ts'`；
- 只支持「可擦除」的 TS 语法：不能用 `enum`、`namespace`、构造函数参数属性等需要生成代码的写法。mini 里没有用到这些。

Host 动态加载插件时也一样：`package.json` 的 `main` 指向 `src/index.ts`，`main.ts` 里 `import(pathToFileURL(...).href)` 直接加载这个 `.ts` 文件。

### 2. 浏览器插件：tsdown 去掉类型并转 JSX

`packages/client/*/src/client/index.ts(x)` 还是由 tsdown 转成 `lib/client.js`，规则和之前一样。

### 3. 槽位共享代码：store.ts 也交给 tsdown

之前 `/shared/store.js` 是直接读源码 `store.js` 返回给浏览器。现在源码叫 `store.ts`，浏览器不能直接执行，所以 tsdown 额外把它编译成 `packages/client/ui-slots/lib/store.js`：

- `tsdown.config.ts` 除了扫描每个包的 `src/client/index.ts(x)`，还会检查 `src/client/store.ts`，存在就多生成一份配置，输出到同一个 `lib/`；
- `packages/client/ui-slots/src/client/index.ts` 里仍然写 `import { createSlotRegistry } from '/shared/store.js'`（浏览器看到的地址不变）；
- `host-webserver` 的 `/shared/*` 改为从 `packages/client/ui-slots/lib` 读取构建产物，不再直接读源码。

这和 DSH 的思路一致：浏览器拿到的永远是构建后的 JS。

### 4. 网页外壳和共享 React：Vite 负责

- `apps/web/vite.config.ts` 是 Vite 配置文件，Vite 自己会加载 TS 配置；
- 入口 `packages/client/ui-react/src/react-entry.ts` 由 Vite 打包成 `apps/web/dist/assets/react.js`；
- `packages/client/web/src/boot.ts` 仍然由 Vite 打包成 `apps/web/dist/assets/index-xxx.js`。

### 5. 开发脚本：Node 直接运行

`package.json` 的 `dev` 脚本改为 `node scripts/dev.ts`。脚本里启动的三个子进程路径也同步更新：

- 插件监听：`tsdown --watch`（不变）；
- 网页外壳监听：`vite build --config apps/web/vite.config.ts --watch`；
- Host：`node apps/cli/src/main.ts`。

## tsconfig 的变化

- 新增 `"allowImportingTsExtensions": true`：允许 import 写 `.ts` 后缀（配合已有的 `"noEmit": true`）；
- 去掉了 `allowJs`、`checkJs`：项目里已经没有需要被检查的普通 JS 源码；
- `include` 扩大到所有 TS 源码：`apps/cli/src/**/*.ts`、`apps/web/vite.config.ts`、`scripts/**/*.ts`、`vendor/cordis/src/**/*.ts`，加上原来的插件包和公共类型。

## 给 JS 补上类型

改成 TS 后，`npm run typecheck` 会检查这些以前没检查过的文件，所以顺手补了最小必要的类型：

- `vendor/cordis/src/index.ts`：`PluginDefinition`、`PluginScope`、`RootContext`、`PluginHandle`、`CleanupFunction` 等接口，以及 `get<T>(name)` 的泛型返回；
- `apps/cli/src/patch.ts`：`PluginRow`、`Patch`、`Warn`；
- `apps/cli/src/packages.ts`：`PackageJson`、`FoundPackage`；
- Host 插件：`WebServerConfig`、`BrowserManifest`、`HmrEvent` 等局部接口；
- `store.ts`：`SlotRecord`、`SlotEntryInternal`，返回值标注为 `SlotsService`，和 `plugin-types` 里的公共类型保持一致；
- `scripts/dev.ts`：`ChildProcess` 和子进程列表的类型，`catch` 里的 `error` 按 `unknown` 处理。

## 验证

```bash
npm run typecheck     # 全部 TS 源码类型检查通过
npm run build:plugins # 生成 9 个 lib/client.js + 1 个 lib/store.js
npm run build:web     # 生成 apps/web/dist
npm start             # 启动 Host，访问 / 和几个静态地址都返回 200
npm run dev -- --skip-build  # dev 脚本（TypeScript）能正常启动监听和 Host
```

## 还剩的差异

- 仍然是单仓单包，没加 pnpm workspace；`apps/cli/src/packages.ts` 用扫描找包，代替 DSH 的 `node_modules` 解析；
- 每个包还没有自己的 `tsconfig.json` 和 `tsdown.config.ts`，仍共用根目录一份；
- Host 半边由 Node 直接运行 `.ts` 源码，而 DSH 是先用 tsc 编译成 `lib/index.js` 再运行；
- `vendor/cordis/src/index.ts`、`packages/client/ui-slots/src/client/store.ts` 仍是单文件实现，没有像 DSH 那样拆成多个模块。
