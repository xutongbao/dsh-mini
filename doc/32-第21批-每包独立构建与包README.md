# 32 - 第 21 批：每个包独立构建 + 每个包自己的 README

对应计划：`29-Monorepo改造学习计划.md` 第 3 批。
这一批让每个包都能脱离根脚本单独构建，并给每个包补上说明文档；所有构建选项和产物保持和之前完全一致。

## 一、学了 DSH 的什么

1. **共享构建 preset**：DSH 的浏览器插件包有自己的 `tsdown.config.ts`，内容是调用共享的 `packages/client/tsdown.client.ts` 里的 `clientBundle(...)`，每个包只写「入口在哪」，不重复写 platform、format、JSX 等公共选项。
2. **包级 build 脚本**：DSH 每个包的 `package.json` 都有 `scripts`，可以用 `pnpm --filter <包名> run <脚本>` 只对这一个包操作。
3. **包 README 约定**：DSH 每个包目录都有 `README.md`（带 frontmatter、职责、用法、实现、已知限制等固定章节），`packages/README.md` 是「能力组 → 包」的总地图。

mini 没有引入 DSH 的 workspace 模式 tsdown 配置，而是用「一个共享 preset 文件 + 每包一份很短的 tsdown.config.ts」达到同样效果。

## 二、mini 这一批做了什么

### 1. 新增共享构建预设 `scripts/tsdown-presets.ts`

里面有两个函数，原来分散在根配置里的选项都搬到这里：

- `browserBuild({ packageDir, source, entryName, name })`
  - `platform: 'browser'`、`format: 'esm'`、`unbundle: true`、`clean: false`、`dts: false`；
  - 经典 JSX（`React.createElement`）；
  - `deps.neverBundle: [/^\/assets\//, /^\/shared\//, /^@dsh-mini\//]`；
  - 顶部 banner 写 `// 此文件由 tsdown 根据 <source> 自动生成...`；
  - `--poll` 时给 `inputOptions.watch.watcher` 加 `usePolling` / `pollInterval`。
- `hostBuild({ packageDir, source, entryName, name })`
  - `platform: 'node'`、`format: 'esm'`、`target: 'es2022'`；
  - `deps.neverBundle: ['yaml', /^@dsh-mini\//]`（npm 依赖和工作区包不打进产物）；
  - banner 写仓库相对路径（如 `packages/host/webserver/src/index.ts`）；
  - 同样支持 `--poll`。

根配置 `tsdown.config.ts`（`build:plugins`）和 `tsdown.host.config.ts`（`build:host`）改成只负责列入口 / 扫描目录，然后调用这两个预设；产物与之前一致。

### 2. 每个包新增 `tsdown.config.ts`

| 包 | 包级配置 | 产物 |
| --- | --- | --- |
| `packages/client/hmr` | `hostBuild` + `browserBuild` 两个入口 | `lib/index.js`、`lib/client.js` |
| `packages/client/modules` | `hostBuild` | `lib/index.js` |
| `packages/client/ui-demo-a-panel` / `ui-demo-panel` / `ui-layout` / `ui-plugin-manager` / `ui-renderer` / `ui-sidebar` | `browserBuild`（入口 `src/client/index.tsx`） | `lib/client.js` |
| `packages/client/ui-react` | `browserBuild`（入口 `src/client/index.ts`） | `lib/client.js` |
| `packages/client/ui-slots` | 两个 `browserBuild`：`index.ts` + `store.ts` | `lib/client.js`、`lib/store.js` |
| `packages/host/webserver` | `hostBuild` | `lib/index.js` |
| `vendor/cordis` | `hostBuild` | `lib/index.js` |
| `apps/cli` | `hostBuild`（入口 `src/main.ts`，输出名 `main`） | `lib/main.js` |
| `apps/web` | 不用 tsdown，`vite build` | `apps/web/dist/` |

两个特殊包没有独立 `build` 脚本（README 里写明了原因）：

- `packages/util/plugin-types`：纯类型包，`types` 直接指向 `src/index.ts`，没有运行时产物；
- `packages/client/web`：浏览器启动内核源码包，`boot.ts`、`base.css` 由 `apps/web` 的 Vite 统一打包（`assets/index-<hash>.js/css`）。

`ui-react` 也有个归属说明：它的 `build` 只产出插件脚本 `lib/client.js`；共享 React 本体 `/assets/react.js` 由 `apps/web` 的 Vite 从同包的 `src/react-entry.ts` 打包（`pnpm run build:web`），单独构建 `ui-react` 不会产出 `react.js`，README 里已注明要一起更新时运行 `pnpm run build:plugins && pnpm run build:web`。

### 3. 每个包的 `package.json` 加 `build` 脚本

- 13 个包：`"scripts": { "build": "tsdown" }`；
- `apps/web`：`"scripts": { "build": "vite build" }`；
- pnpm 执行 `pnpm --filter <包名> run build` 时会把工作目录切到该包，并把根 `node_modules/.bin` 里的 `tsdown` / `vite` 放进 PATH，所以包本身不需要重复声明这些工具依赖。

### 4. 每个包一个 `README.md` + `packages/README.md`

- 16 个工作区包各有一份中文 `README.md`，统一包含：职责、入口与产物、单独构建命令、依赖、实现要点、已知限制；
- 新增 `packages/README.md`：按 `client/`、`host/`、`util/` 列出所有包的目录、包名、职责，以及单独构建示例；
- 根 `README.md` 增加「单独构建某个包」小节，并修正 `apps/web/index.html`、`profiles/web/cordis.patch.yml` 注释里残留的 `npm run` / `npm start`；
- `tsconfig.json` 的 `include` 补上 `apps/cli/tsdown.config.ts`、`vendor/cordis/tsdown.config.ts`，让这两个包级配置也参与类型检查。

## 三、验收结果

| 检查 | 结果 |
| --- | --- |
| `pnpm run typecheck` | 通过 |
| `pnpm run build:plugins` / `build:host` / `build:web` | 全部通过，产物路径和内容与之前一致 |
| 逐个删掉包产物目录后执行 `pnpm --filter <包名> run build` | 14 个带 build 脚本的包全部成功，产物齐全（`hmr` 两个文件、`ui-slots` 两个文件、`apps/web` 的 `dist/index.html` 和 `dist/assets/react.js` 等） |
| 生产启动冒烟 | `/`、`/plugins/ui-slots/client.js`、`/shared/store.js`、`/assets/react.js` 全部 200 |
| `pnpm run dev -- --skip-build` | 启动成功，页面返回 200 |

## 四、这一批之后的现状

- 每个包有自己独立的构建配置和 `README.md`，可以 `pnpm --filter <包名> run build` 单独构建；
- `lib/types/*.d.ts` 仍然没有真正生成（清单里的 `types` 指向它），也没有统一的约束检查脚本；
- 下一步（第 4 批）：统一版本、`pnpm pack` 演练、检查 tarball 内容和 `workspace:*` 改写、临时工程安装验证，以及发布说明。
