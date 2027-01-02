/**
 * 开发模式一键启动脚本（`pnpm run dev` 实际执行的就是本文件）。
 *
 * 对应 DSH 的 scripts/dev-web.ts：先做一次完整构建，再启动一组常驻监听，最后启动 Host。
 * 这个脚本自己不做编译，它像一个"包工头"：按顺序把 tsc、tsdown、Vite 这些工具叫起来，
 * Host 则交给 nodemon 启动和自动重启，统一管理所有子进程的输出和退出。
 *
 * ════════════════════════════════════════════════════════════════════════
 * 一、运行 `pnpm run dev` 之后的执行步骤（从上到下读文件末尾的"主流程"即可对应）
 * ════════════════════════════════════════════════════════════════════════
 *
 *   ① 注册 Ctrl+C（SIGINT）/ SIGTERM 处理，保证退出时把子进程一起关掉
 *         ↓
 *   ② 首次完整构建（三条命令串行执行，全部成功才往下走）
 *        a. tsdown --env.DSH_BUILD_FACE client → 浏览器插件 lib/client.js（含 lib/store.js）
 *        b. tsdown --env.DSH_BUILD_FACE host   → Host 半边 lib/index.js、apps/cli/lib/bin.js
 *        c. vite build                         → 网页外壳 apps/web/dist/
 *         ↓
 *   ③ 同时启动 4 个常驻"监听子进程"（各自独立运行，互不阻塞）
 *        a. tsc -b tsconfig.host.json tsconfig.client.json --watch → 类型检查（改任何 .ts 重新检查）
 *        b. tsdown --env.DSH_BUILD_FACE host --watch   → Host 半边 → lib/*.js
 *        c. tsdown --env.DSH_BUILD_FACE client --watch → 浏览器插件 → lib/client.js
 *        d. vite build --watch                         → 网页外壳 → apps/web/dist/
 *         ↓
 *   ④ 启动 Host：交给 nodemon（配置在根目录 nodemon.json）
 *        nodemon 监听 Host 源码目录，执行：
 *          node --import tsx/esm apps/cli/src/bin.ts web
 *        Host 源码一改，nodemon 自动结束旧 Host、启动新 Host。
 *        （--import tsx/esm 让 Node 能直接运行 .ts，并让 tsx 读取 tsconfig.base.json 的 paths
 *          把 @dsh-mini/* 包名解析到各包 src 源码；详见下方 nodemonArgs 处的注释）
 *         ↓
 *   ⑤ 脚本进入"常驻等待"状态，直到按 Ctrl+C 或某个常驻子进程意外退出
 *
 * ════════════════════════════════════════════════════════════════════════
 * 二、开发时改了文件，分别由谁负责重新编译
 * ════════════════════════════════════════════════════════════════════════
 *
 *   - 改浏览器插件（packages/client 下的 src/client、store.ts 等）：
 *       c 号 tsdown 监听重建 lib/client.js，浏览器里由 client-hmr 做插件级热替换；
 *       a 号 tsc 监听同步做类型检查。
 *   - 改网页外壳（apps/web、packages/client/web/src）：
 *       d 号 Vite 监听重建 apps/web/dist/，刷新页面就能看到。
 *   - 改 Host 源码（apps/cli/src、vendor/cordis/src、packages/boot/app-boot/src、
 *     packages/host、client-modules / client-hmr 的 Host 半边）：
 *       b 号 tsdown 监听重建 lib/*.js（给生产运行用）；
 *       nodemon 发现变化后自动重启 Host（监听目录和忽略规则都在 nodemon.json）。
 *   - 改 package.json、nodemon.json、profile 目录（DSH_MINI_HOME/profiles 或 ~/.dsh-mini/profiles）
 *     下的文件或新增插件目录：这些不在监听范围内，需要重新运行 pnpm run dev。
 *
 * ════════════════════════════════════════════════════════════════════════
 * 三、说明
 * ════════════════════════════════════════════════════════════════════════
 *
 *   - Host 的启动和重启由 nodemon 负责，见根目录 nodemon.json；
 *   - 其他编译监听使用工具自带的 watch（tsc / tsdown / Vite）；
 *   - 修改 package.json、nodemon.json、profile 目录下的文件或新增插件目录后，需要重新运行 pnpm run dev。
 */

// ── 导入 Node.js 内置模块 ──────────────────────────────────────────────
// Node.js 自带的能力，不需要额外安装：
//   spawn       ：启动一个外部命令（子进程），例如启动 tsc、tsdown、vite、nodemon
//   spawnSync   ：同步执行一条命令（这里只在 Windows 上调用 taskkill 清理进程树）
//   ChildProcess：spawn 返回的子进程对象类型（仅 TypeScript 类型，编译后消失）
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
//   dirname / join / resolve：拼接、解析文件路径
import { dirname, join, resolve } from 'node:path'
//   fileURLToPath：把 import.meta.url 这种 file:/// 地址转成本地磁盘路径
import { fileURLToPath } from 'node:url'

// ── 项目路径与外部工具入口 ─────────────────────────────────────────────

// 当前文件位于 scripts/dev.ts，所以从当前文件所在目录再往上一级就是项目根目录。
// import.meta.url 是 ES Module 里获取"当前文件地址"的方式。
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// 下面几个是 Vite、tsdown、tsc、nodemon 的命令行入口文件（都在 node_modules 里）。
// 直接用 `node <入口文件>` 的方式执行它们，而不是调用 npx/npm：
//   - 不依赖系统里 npm/npx 的 PATH；
//   - Windows 上 npm 命令是 .cmd 外壳，而 node 能直接执行 .js/.mjs；
//   - 使用项目里安装的那一份工具，版本稳定。
const viteBin = join(rootDir, 'node_modules/vite/bin/vite.js')
const tsdownBin = join(rootDir, 'node_modules/tsdown/dist/run.mjs')
const tscBin = join(rootDir, 'node_modules/typescript/bin/tsc')
const nodemonBin = join(rootDir, 'node_modules/nodemon/bin/nodemon.js')

// Vite 的配置文件在 apps/web 下，所以必须显式用 --config 指定。
const viteArgs = ['build', '--config', 'apps/web/vite.config.ts']
// 一次 tsdown 根构建会先读根目录 tsdown.config.ts 的 workspace 包列表，
// 再进入每个包目录读取该包的 tsdown.config.ts（里面导出的是 packageBuild 函数）。
// --env.DSH_BUILD_FACE 会作为 env 传给这个函数，让它只返回本次要构建的那一半：
//   - host   → Host 半边任务（lib/index.js、lib/loader.js、apps/cli/lib/bin.js 等）
//   - client → 浏览器半边任务（lib/client.js、lib/store.js 等）
// 可以类比 webpack：同一份配置导出成 (env) => config，命令行通过 --env 传不同值。
const hostBuildArgs = ['--env.DSH_BUILD_FACE', 'host']
const pluginBuildArgs = ['--env.DSH_BUILD_FACE', 'client']
// nodemon 的配置文件：要监听哪些 Host 源码目录、忽略哪些文件、怎么启动 Host 都写在这里。
// nodemon.json 里的 exec 是：
//   node --import tsx/esm apps/cli/src/bin.ts web
// 读到这里可能疑惑：为什么开发模式要用 tsx 启动？
//   - Node 原生不能直接运行 .ts 文件，tsx 会边运行边把 .ts 转成 JS；
//   - tsx 还会读取 tsconfig.base.json 里的 paths 表，把源码里的包名
//     '@dsh-mini/cordis'、'@dsh-mini/dsh-client-ui-sidebar' 等直接解析到各包的 src 文件。
//   所以 pnpm run dev 跑的是源码；而 pnpm start 直接 node apps/cli/lib/bin.js --profile web 时不经过 tsx，
//   也不读 paths，只按 node_modules 找各包编译好的 lib/*.js。
const nodemonArgs = ['--config', 'nodemon.json']

/** 已启动的常驻子进程列表（用于退出时统一关闭） */
interface ChildEntry {
  label: string // 名字，比如 "Host 构建监听"，只用于日志和报错
  child: ChildProcess // Node.js 的子进程对象
}

// 所有常驻子进程（第 ③④ 步启动的那几个）
const children: ChildEntry[] = []
// 是否正在退出。设为 true 后，子进程退出事件不会再触发"停止整个 dev"，避免重复清理。
let stopping = false

/**
 * 用当前 Node 可执行文件启动一个子进程。
 *
 * 参数说明：
 *   args：传给 node 的参数，例如 [tscBin, '--noEmit', '--watch']
 *
 * spawn 的选项：
 *   cwd            ：子进程的工作目录，统一设为项目根目录
 *   stdio: 'inherit'：子进程的标准输出/错误直接显示在当前终端里，
 *                     所以我们能在终端看到 tsc、tsdown、Vite、nodemon 的日志
 *   env            ：子进程的环境变量，直接继承当前进程的 process.env
 */
function spawnNode(args: string[]): ChildProcess {
  return spawn(process.execPath, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  })
}

/**
 * 执行一条"一次性"命令：等它跑完（退出码为 0）才算成功，然后继续下一步。
 *
 * 用在第 ② 步"首次完整构建"：三条构建命令必须一条接一条串行执行。
 * 因为 child_process 的 exit 事件是异步的，这里用 Promise 把它包装起来，
 * 这样主流程就能用 `await runOnce(...)` 按顺序等待。
 */
function runOnce(label: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    console.log(`\n[dev] 首次执行：${label}`)
    const child = spawnNode(args)
    // 进程根本没启动成功（例如路径不存在）
    child.on('error', reject)
    // 进程正常或异常结束：退出码 0 表示成功，继续；否则失败，抛出错误。
    child.on('exit', (code) => {
      if (code === 0) {
        resolvePromise()
      } else {
        reject(new Error(`[dev] ${label} 失败，退出码 ${code}`))
      }
    })
  })
}

/**
 * 启动一个常驻子进程（不会等待它结束）。
 *
 * 和 runOnce 的区别：常驻进程会一直运行到按 Ctrl+C，
 * 所以这里不等它的 Promise，只把它记到 children 里，
 * 并监听它的退出事件：如果不是我们主动关闭的，说明进程意外崩了，
 * 这时就把整个 dev 一起停掉，避免留下"半死不活"的开发环境。
 */
function start(label: string, args: string[]): ChildProcess {
  const child = spawnNode(args)
  children.push({ label, child })

  // 子进程创建失败
  child.on('error', (error) => {
    console.error(`[dev] 启动 ${label} 失败：${error.message}`)
    stop(1)
  })
  child.on('exit', (code, signal) => {
    // 主动关闭时退出是正常现象，不再重复处理
    if (stopping) return
    console.error(`\n[dev] ${label} 已退出（code=${code}, signal=${signal}）`)
    stop(code ?? 1)
  })
  return child
}

/**
 * 结束一个子进程。
 *
 * Windows 上 child.kill() 只能结束直接子进程；而 nodemon 下面还挂着真正的 Host 进程，
 * 只结束 nodemon 可能把 Host 留在后台占着 3100 端口。
 * 所以 Windows 上统一用 `taskkill /T /F` 把整棵进程树一起结束；
 * macOS / Linux 上直接用 child.kill() 即可。
 */
function killChild(child: ChildProcess): void {
  if (child.killed || child.pid === undefined) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill()
  }
}

/**
 * 关闭所有子进程并退出脚本。
 *
 * 触发时机：Ctrl+C、终端关闭、某个常驻子进程意外退出等。
 * stopping 是一次性开关：防止多个退出事件同时到来时重复执行清理。
 */
function stop(code = 0): void {
  if (stopping) return // 已经在关闭中，忽略重复调用
  stopping = true
  // 关掉所有常驻子进程
  for (const { child } of children) {
    killChild(child)
  }
  // 退出本脚本，退出码原样传给终端
  process.exit(code)
}

// ════════════════════════════════════════════════════════════════════════
// 主流程从这里开始（对应文件开头"执行步骤"①～⑤）
// ════════════════════════════════════════════════════════════════════════

// ① 终端按 Ctrl+C 时，把后面启动的所有子进程一起关掉
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

// ② 首次完整构建（对应 DSH dev-web 先执行 build:artifacts）
//    三条命令依次 await，前面失败会抛出错误，被 catch 捕获后打印并退出。
try {
  // a. 浏览器插件：packages/client 下的 src/client/index.ts(x) → lib/client.js
  await runOnce('构建插件', [tsdownBin, ...pluginBuildArgs])
  // b. Host 半边：packages/boot、packages/host、apps/cli 等 → lib/*.js
  await runOnce('构建 Host', [tsdownBin, ...hostBuildArgs])
  // c. 网页外壳：apps/web/index.html + packages/client/web/src → apps/web/dist/
  await runOnce('构建网页外壳', [viteBin, ...viteArgs])
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}

console.log('\n[dev] 启动监听和 Host')

// ③ 同时启动 4 个常驻监听子进程（不会阻塞，下面代码会立刻继续执行）
//    start() 把每个子进程记录进 children，并在它们意外退出时关闭整个 dev。

// 1. 类型检查监听：和 DSH 类似，用 tsc -b 监听 Host / Client 两个聚合工程。
//    -b（build）会顺着 references 逐个检查 tsconfig.host.json 和
//    tsconfig.client.json 引用的包工程，并按需生成 lib/types 声明；
//    --preserveWatchOutput 让重新检查时不清屏。
//    mini 使用 TypeScript 7 原生编译器。
start('类型检查监听', [tscBin, '-b', 'tsconfig.host.json', 'tsconfig.client.json', '--watch', '--preserveWatchOutput'])
// 2. Host 构建监听：Host 半边 src/index.ts → lib/index.js
start('Host 构建监听', [tsdownBin, ...hostBuildArgs, '--watch'])
// 3. 浏览器插件监听：src/client/index.ts(x) → lib/client.js，保存后浏览器插件级热替换
start('插件监听', [tsdownBin, ...pluginBuildArgs, '--watch'])
// 4. 网页外壳监听：apps/web/index.html + packages/client/web/src/* → apps/web/dist/
start('网页外壳监听', [viteBin, ...viteArgs, '--watch'])

// ④ 启动 Host：交给 nodemon，它会按 nodemon.json 监听 Host 源码并自动重启 Host
// 去看nodemon.json的代码，那里有启动入口 node --import tsx/esm apps/cli/src/bin.ts web
start('Host（nodemon）', [nodemonBin, ...nodemonArgs])

// ⑤ 到这一步，所有监听进程和 Host 都在后台常驻，Node 事件循环会一直等待，
//    直到 Ctrl+C 触发 stop()，或某个常驻子进程意外退出触发 stop()。
