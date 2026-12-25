# 26 - 第 17 批：开发监听补齐 tsc / tsdown / --poll

## 对上 DSH 的 `dev:web`

第 16 批把 Host 改成开发时用 `tsx` 跑源码、生产跑 `lib/*.js`，但 `dev` 脚本只启动了插件监听和网页外壳监听，还差 DSH `dev:web` 的几块：

DSH 的 `scripts/dev-web.ts` 在完整构建（`build:artifacts`，`--skip-build` 跳过）之后，启动这些常驻进程：

| 进程 | DSH 的命令 | 作用 |
| --- | --- | --- |
| 类型编译监听 | `tsc -b tsconfig.client.json --watch --preserveWatchOutput`（`--poll` 时再带编译器支持的轮询参数） | 输出 `lib/types`，喂给后面的 tsdown |
| tsdown 监听 | `tsdown` API `watch: true`，监听 client 插件和 client 库包，`--poll` 时设置 `inputOptions.watch.watcher.usePolling / pollInterval` | 重建 `lib/index.js`、`lib/client.js` |
| Vite 监听 | `vite build --watch`（`--poll` 时切到轮询） | 重建 `apps/web/dist` |
| Host | `node --import tsx/esm apps/cli/src/bin.ts web` | 用 tsx 以源码方式启动 Host，方便调试 |

参数也和 DSH 对齐：

- `--skip-build`：跳过首次完整构建，复用已有产物；
- `--no-serve`：只跑监听，不启动 Host；
- `--poll` / `--poll=ms`：把监听切到轮询，不带数字默认 `500`ms，适合收不到文件系统事件的网络盘；
- DSH 的根脚本是 `"dev:web": "tsx scripts/dev-web.ts --poll"`，默认就带 `--poll`。

DSH 文档还说明：`--poll` 对编译器是否生效取决于编译器实现，只有 `typescript6` 支持 `--watchFile fixedPollingInterval` 这类参数，`typescript7` 原生编译器没有轮询参数（`pollingWatchArguments: []`）。

## 之前的 mini 差在哪

- `dev.ts` 只有两个监听：浏览器插件 `tsdown --watch` 和网页外壳 `vite build --watch`；
- 没有 `tsc --watch` 类型监听；
- 没有 Host 半边编译监听（`tsdown.host.config.ts` 只在 `npm start` 和首次构建里跑）；
- Host 用 tsx 运行源码，但源码改了不会重启 Host，只能重新运行 `npm run dev`；
- 没有 `--poll`、`--no-serve` 参数。

## 这次改了什么

### 1. 参数解析：`--skip-build`、`--no-serve`、`--poll[=ms]`

`scripts/dev.ts` 新增 `parseDevOptions`，行为和 DSH 的 `parseDevWebArguments` 一致：

- `--poll` → 500ms；
- `--poll=1000` → 自定义毫秒数，必须为正整数，否则报错退出；
- `--no-serve` → 不启动 Host；
- 未知参数直接报错并打印用法（mini 没有 DSH 那样要透传给 `dsh web` 的参数）。

`package.json` 的 `dev` 脚本改成和 DSH 一样默认带 `--poll`：

```json
{
  "scripts": {
    "dev": "tsx scripts/dev.ts --poll"
  }
}
```

本机盘不想轮询时，直接运行 `npx tsx scripts/dev.ts` 即可（相当于 DSH 文档里绕开 `dev:web --poll` 的排查方式）。

### 2. 首次构建补齐 Host

`--skip-build` 以外的首次构建现在依次执行：

1. `build:plugins`（浏览器插件和 `store.ts`）；
2. `build:host`（Host 半边 → `lib/*.js`、`apps/cli/lib/main.js`）；
3. `build:web`（网页外壳）。

对应 DSH `dev:web` 先跑一次完整构建再启动监听。

### 3. 四个监听进程

| 监听 | 命令 | 说明 |
| --- | --- | --- |
| 类型检查监听 | `tsc --noEmit --watch --preserveWatchOutput` | 改任何 `.ts` 重新类型检查 |
| Host 构建监听 | `tsdown --config tsdown.host.config.ts --watch` | Host 源码变化重建 `lib/index.js`、`apps/cli/lib/main.js` |
| 插件监听 | `tsdown --watch` | 浏览器插件重建 `lib/client.js`，配合 client-hmr 热替换 |
| 网页外壳监听 | `vite build --watch` | 重建 `apps/web/dist` |

mini 只有一个根 `tsconfig.json`，所以 tsc 监听用 `--noEmit --watch` 只做类型检查；mini 用 TypeScript 7.1.2 原生编译器，它和 DSH 文档描述的一样没有 `--watchFile` 轮询参数。

### 4. `--poll` 怎么传给各个监听

| 监听 | 轮询方式 |
| --- | --- |
| tsdown Host / 浏览器 | dev 脚本通过环境变量 `DSH_MINI_POLL_INTERVAL` 传给子进程；两个 tsdown 配置读取它，写成 `inputOptions.watch.watcher: { usePolling: true, pollInterval }`（和 DSH 传给 tsdown 的写法一致） |
| Vite | 同样读 `DSH_MINI_POLL_INTERVAL`，在 `vite.config.ts` 里设置 `build.watch.chokidar: { usePolling: true, interval }`；设置 `build.watch` 后 `vite build` 自动进入监听模式，dev 脚本此时不再额外传 `--watch` |
| Host 源码监听 | 直接使用同一个 `pollInterval`：定时扫描 Host 源码的 mtime / size |
| tsc | TypeScript 7 原生编译器没有轮询参数，只做普通 `--watch` |

### 5. Host 源码变化自动重启

dev 脚本自己监听 Host 相关源码目录：

```
apps/cli/src
vendor/cordis/src
packages/host
packages/client/modules/src
packages/client/hmr/src
```

扫描时跳过 `src/client` 目录（浏览器半边由 tsdown + client-hmr 负责）和 `lib`、`dist`、`node_modules`。

- 不带 `--poll`：用 `fs.watch(dir, { recursive: true })` 监听目录，事件后 100ms 做一次快照比较；
- 带 `--poll`：每 `pollInterval` 毫秒重新扫描一次文件快照（路径 → mtime + size）；
- 快照变化后防抖 80ms，杀掉旧 Host 进程，等它退出后再用 `node --import tsx/esm apps/cli/src/main.ts` 启动新 Host。

这样改 Host 源码（`apps/cli/src/main.ts`、`patch.ts`、`packages.ts`、`vendor/cordis/src/index.ts`、`host-webserver`、`client-modules`、`client-hmr` 的 Host 半边）后，tsc 重新检查、tsdown 重建产物、Host 自动重启，不需要重新运行 `npm run dev`。

## 验证

### 带 `--poll`（`npm run dev -- --skip-build`）

日志依次出现：

```
[dev] 启动监听和 Host，文件监听使用轮询（500ms）
[dev] 启动 Host（tsx 运行源码 apps/cli/src/main.ts）
Starting compilation in watch mode...
Found 0 errors. Watching for file changes.
...tsdown 的 Host / 浏览器监听启动并输出 Rebuilt...
watching for file changes...   ← vite 监听
[host] 运行模式：源码（tsx 运行 src/*.ts）
[host-webserver] 已启动：http://127.0.0.1:3100
```

访问 `/` 返回 200。临时修改 `apps/cli/src/patch.ts`（追加一行注释）：

```
[dev] 检测到 Host 源码变化，重启 Host...
✅ [host-cli] Rebuilt in 9ms.
[dev] 启动 Host（tsx 运行源码 apps/cli/src/main.ts）
[host] 运行模式：源码（tsx 运行 src/*.ts）
[host-webserver] 已启动：http://127.0.0.1:3100
```

恢复文件后再次出现同样的重启日志，`/` 始终返回 200，没有出现循环重启。

### 不带 `--poll`（`npx tsx scripts/dev.ts --skip-build`）

日志显示 `[dev] 启动监听和 Host`（没有轮询字样），修改并恢复 Host 源码同样触发自动重启，`/` 返回 200，证明 `fs.watch` 原生监听路径正常。

### `--no-serve`

`npx tsx scripts/dev.ts --skip-build --no-serve` 只启动各个监听进程，不启动 Host，`http://127.0.0.1:3100` 没有服务监听。

### 生产路径

`npm run typecheck`、`npm run build:plugins`、`npm run build:host`、`npm run build:web` 都正常；没有设置 `DSH_MINI_POLL_INTERVAL` 时 `vite.config.ts` 不会设置 `build.watch`，`npm run build:web` 只构建一次就退出。

## 还剩的差异

- DSH 的 tsc 监听会 emit `lib/types` 给 tsdown 消费；mini 的 tsdown 直接读 `src/*.ts`，tsc 监听只做类型检查，不产出文件；
- DSH 用一个 tsdown workspace 配置同时监听所有 client 插件和库；mini 因为浏览器和 Host 是两份根目录配置，分成两个 tsdown 监听进程；
- DSH 只有一个 Host 进程启动器（`apps/cli` 的 `dsh web`）；mini 的 Host 源码自动重启是 dev 脚本自己加的源码快照监听，不属于 DSH `dev:web` 原样；
- 每个包仍没有自己的 `tsconfig.json` / `tsdown.config.ts`，仍是单仓单包。
