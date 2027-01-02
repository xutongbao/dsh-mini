# 34 - scripts/dev.ts 开发脚本新手导读

`scripts/dev.ts` 是 `pnpm run dev` 实际执行的文件。它自己不做编译，更像一个「包工头」：按顺序把 tsc、tsdown、Vite 这些外部工具启动起来，Host 则交给 nodemon 启动和自动重启，统一管理所有子进程的输出和退出。源码里已经按执行顺序添加了面向新手的详细注释，这里把整体思路再串一遍。

对应 DSH：`scripts/dev-web.ts`。这是本机开发用的简化版，不带命令行参数。

## 一、一句话理解

> 先完整构建一次，然后开 4 个编译监听进程盯着源码变化，最后用 nodemon + tsx 直接运行 Host 源码，Host 源码一变 nodemon 就自动重启 Host。

## 二、执行顺序（从 `scripts/dev.ts` 的「主流程」注释往下看）

```text
pnpm run dev
   │
   ├─ ① 注册 Ctrl+C 处理
   │     SIGINT / SIGTERM → stop() 关闭全部子进程
   │
   ├─ ② 首次完整构建（串行，前一条成功才执行下一条）
   │     a. tsdown                    → 浏览器插件 lib/client.js
   │     b. tsdown Host 配置          → Host 半边 lib/*.js
   │     c. vite build                → 网页外壳 apps/web/dist/
   │
   ├─ ③ 启动 4 个常驻监听（同时跑，不阻塞）
   │     a. tsc --noEmit --watch            类型检查
   │     b. tsdown Host --watch             重建 Host 半边 lib/*.js
   │     c. tsdown --watch                  重建浏览器插件 lib/client.js
   │     d. vite build --watch              重建 apps/web/dist/
   │
   ├─ ④ 启动 Host：nodemon --config nodemon.json
   │     nodemon 执行 node --import tsx/esm apps/cli/src/bin.ts web
   │     监听 Host 源码，变化后自动重启 Host
   │
   └─ ⑤ 常驻等待，直到 Ctrl+C 或某个常驻子进程意外退出
```

## 三、开发时改文件，分别由谁处理

| 改了什么 | 谁重新编译 | 浏览器/Host 怎么生效 |
| --- | --- | --- |
| 浏览器插件 `src/client`、`store.ts` | 插件监听 tsdown | 重建 `lib/client.js`，client-hmr 热替换；tsc 同步类型检查 |
| 网页外壳 `apps/web`、`packages/client/web/src` | Vite 监听 | 重建 `apps/web/dist/`，刷新页面 |
| Host 源码 `apps/cli/src`、`vendor/cordis/src`、`packages/boot/app-boot/src`、`packages/host`、client-modules / client-hmr 的 Host 半边 | Host 构建监听 tsdown 重建 `lib/*.js`；nodemon 发现变化后重启 Host | 结束旧 Host，用 tsx 启动新 Host |
| `package.json`、`nodemon.json`、`profiles/*.yml`、新增插件目录 | 没有监听 | 需要重新运行 `pnpm run dev` |

注意：`nodemon.json` 里用 `ignore` 排除了 `**/src/client/**`，那是浏览器半边，改它不需要重启 Host。

## 四、nodemon.json 配置说明

根目录的 `nodemon.json` 负责 Host 的启动和重启：

```json
{
  "watch": [
    "apps/cli/src",
    "vendor/cordis/src",
    "packages/boot/app-boot/src",
    "packages/host",
    "packages/client/modules/src",
    "packages/client/hmr/src"
  ],
  "ignore": [
    "**/src/client/**",
    "**/lib/**",
    "**/dist/**",
    "**/*.d.ts"
  ],
  "ext": "ts",
  "delay": 200,
  "signal": "SIGINT",
  "exec": "node --import tsx/esm apps/cli/src/bin.ts web"
}
```

- `watch`：要监听哪些 Host 源码目录；
- `ignore`：排除浏览器半边 `src/client`、构建产物目录和类型声明文件；
- `ext`：只关心 `.ts` 文件；
- `delay`：最后一次文件变化后等 200ms 再重启，避免一次保存触发多次重启；
- `signal`：重启时给旧 Host 发 `SIGINT`，和终端 Ctrl+C 一样会走 Host 的清理逻辑；
- `exec`：真正启动 Host 的命令，`--import tsx/esm` 让 Node 能直接运行 `.ts` 源码。

## 五、几个关键写法（新手最容易卡住的地方）

### 1. 为什么用 `spawn(process.execPath, ...)` 而不是 `npx`？

`node_modules` 里的工具入口直接交给当前 Node 执行：

```ts
spawn(process.execPath, [tscBin, '--noEmit', '--watch'], ...)
```

- 不依赖系统 PATH 里的 npm/npx；
- Windows 上不用处理 `.cmd` 外壳；
- 用的是项目自己安装的那份工具。

`stdio: 'inherit'` 让子进程的输出直接显示在当前终端，所以能同时看到 tsc、tsdown、Vite、nodemon 的日志。

### 2. `runOnce` 和 `start` 的区别

- `runOnce`：一次性命令，用 Promise 包装 `exit` 事件，`await` 它就能按顺序等构建完成；
- `start`：常驻命令，不等待结束，只把子进程记进 `children` 数组，退出时统一结束。

### 3. 子进程意外退出怎么办？

`start` 里监听了 `exit`：

- 如果是脚本自己调用 `stop()` 关闭的（`stopping === true`），正常退出不处理；
- 否则说明某个常驻进程崩了，打印日志后 `stop(1)` 把整个开发环境关掉，避免留下半死不活的状态。

### 4. 为什么 Windows 上要用 `taskkill /T /F`？

`dev.ts` 通过 nodemon 启动 Host，进程关系是：

```text
dev.ts → nodemon → node (Host)
```

Windows 上 `child.kill()` 只能结束直接子进程 nodemon，Host 可能残留在后台占着 3100 端口。所以 `killChild` 在 Windows 上用 `taskkill /pid <pid> /T /F` 把整棵进程树一起结束；macOS / Linux 上直接 `child.kill()` 即可。

## 六、参数说明

为了保持学习项目足够简单，`dev.ts` 不接受命令行参数；`package.json` 的 `dev` 脚本就是 `tsx scripts/dev.ts`。每次运行都会完整构建一次，然后启动监听和 Host；需要重新构建时重新运行 `pnpm run dev` 即可。
