/**
 * 开发模式一键启动脚本（pnpm run dev）。
 *
 * 对应 DSH 的 scripts/dev-web.ts：先做一次完整构建，再启动一组常驻监听，最后启动 Host。
 *   1. 首次构建（--skip-build 跳过）：
 *        插件浏览器半边 → lib/client.js（含 lib/store.js）
 *        Host 半边 → lib/index.js、apps/cli/lib/main.js
 *        网页外壳 → apps/web/dist/
 *   2. 四个监听进程：
 *        tsc --noEmit --watch：类型检查（改任何 .ts 都会重新检查）
 *        tsdown --config tsdown.host.config.ts --watch：Host 半边 → lib/*.js
 *        tsdown --watch：浏览器插件 → lib/client.js
 *        vite build --watch：网页外壳 → apps/web/dist/
 *   3. Host（--no-serve 跳过）：
 *        和 DSH 的 dev:web 一样，用 tsx 直接运行 TypeScript 源码：
 *          node --import tsx/esm apps/cli/src/main.ts
 *        Host 半边源码变化时自动重启 Host，不需要重新运行 pnpm run dev。
 *
 * 参数（写在 `pnpm run dev --` 后面）：
 *   --skip-build   跳过首次完整构建，直接启动监听和 Host
 *   --no-serve     只启动监听，不启动 Host（配合别处启动的 Host 使用）
 *   --poll[=ms]    把文件监听切换为轮询，默认 500ms（对应 DSH dev:web 的 --poll[=ms]）
 *                  适合收不到文件系统事件的网络盘 / Docker / WSL；
 *                  本机盘建议不带 --poll（例如 `pnpm exec tsx scripts/dev.ts`），避免无谓的 CPU 占用
 *
 * 注意：
 *   - pnpm run dev 和 DSH 的 dev:web 一样默认带上 --poll；不想轮询就直接运行 `pnpm exec tsx scripts/dev.ts`
 *   - 修改 package.json、bundles/*.yml 或新增插件目录后，仍然需要重新运行 pnpm run dev
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 当前文件在 scripts/ 下，向上两级就是项目根目录
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Vite、tsdown、tsc 的命令行入口，直接用 node 执行它们，避免不同系统上 npm/npx 外壳的差异
const viteBin = join(rootDir, 'node_modules/vite/bin/vite.js')
const tsdownBin = join(rootDir, 'node_modules/tsdown/dist/run.mjs')
const tscBin = join(rootDir, 'node_modules/typescript/bin/tsc')
// Vite 配置在 apps/web 下，需要显式指定
const viteArgs = ['build', '--config', 'apps/web/vite.config.ts']
// Host 构建配置：把 Host 半边的 src/*.ts 编译成 lib/*.js
const hostBuildArgs = ['--config', 'tsdown.host.config.ts']

// --poll 不带数字时的默认轮询间隔（和 DSH dev-web 一样是 500ms）
const DEFAULT_POLL_INTERVAL = 500

/** 命令行参数 */
interface DevOptions {
  skipBuild: boolean
  serve: boolean
  pollInterval: number | undefined
}

/** 解析 `pnpm run dev -- ...` 传进来的参数 */
function parseDevOptions(argv: readonly string[]): DevOptions {
  let skipBuild = false
  let serve = true
  let pollInterval: number | undefined

  for (const arg of argv) {
    // pnpm run 会把 `--` 分隔符原样传进来，它本身没有含义
    if (arg === '--') continue
    if (arg === '--skip-build') {
      skipBuild = true
    } else if (arg === '--no-serve') {
      serve = false
    } else if (arg === '--poll' || arg.startsWith('--poll=')) {
      pollInterval = arg === '--poll' ? DEFAULT_POLL_INTERVAL : Number(arg.slice('--poll='.length))
      if (!Number.isInteger(pollInterval) || pollInterval <= 0) {
        throw new Error(`[dev] 无效的 --poll 间隔："${arg}"`)
      }
    } else {
      throw new Error(`[dev] 未知参数："${arg}"`)
    }
  }

  return { skipBuild, serve, pollInterval }
}

/** 子进程环境变量：--poll 时通知 tsdown / vite 的配置改用轮询监听 */
interface SpawnOptions {
  env?: Record<string, string>
}

interface ChildEntry {
  label: string
  child: ChildProcess
}

const children: ChildEntry[] = []
let stopping = false

/** 用当前 Node 启动一个子进程，附加 --poll 环境变量 */
function spawnNode(label: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  return spawn(process.execPath, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: options.env === undefined ? process.env : { ...process.env, ...options.env },
  })
}

/** 执行一个一次性命令，完成后继续下一步 */
function runOnce(label: string, args: string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    console.log(`\n[dev] 首次执行：${label}`)
    const child = spawnNode(label, args)
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code === 0) {
        resolvePromise()
      } else {
        reject(new Error(`[dev] ${label} 失败，退出码 ${code}`))
      }
    })
  })
}

/** 启动一个常驻 watcher 子进程（监听脚本） */
function start(label: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  const child = spawnNode(label, args, options)
  children.push({ label, child })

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

// ── Host 进程与 Host 源码监听 ─────────────────────────────────────────

let hostChild: ChildProcess | undefined
let hostRestarting = false
let hostRestartPending = false
let hostRestartTimer: NodeJS.Timeout | undefined

/** 用 tsx 以源码方式启动 Host（和 DSH dev-web 相同的启动参数） */
function startHost(): void {
  console.log('[dev] 启动 Host（tsx 运行源码 apps/cli/src/main.ts）')
  const child = spawnNode('Host', ['--import', 'tsx/esm', 'apps/cli/src/main.ts'])
  hostChild = child

  child.on('error', (error) => {
    console.error(`[dev] 启动 Host 失败：${error.message}`)
    stop(1)
  })
  child.on('exit', (code, signal) => {
    // 重启期间旧进程的退出是正常现象；只有当前 Host 自己意外退出才停止整个 dev
    if (stopping || hostChild !== child) return
    console.error(`\n[dev] Host 已退出（code=${code}, signal=${signal}）`)
    stop(code ?? 1)
  })
}

/** 重启 Host：等旧进程退出后再启动新进程，避免端口被占用 */
function restartHost(): void {
  if (stopping) return
  if (hostRestarting) {
    hostRestartPending = true
    return
  }
  const old = hostChild
  if (!old) {
    startHost()
    return
  }

  hostRestarting = true
  hostChild = undefined
  old.once('exit', () => {
    hostRestarting = false
    if (stopping) return
    startHost()
    if (hostRestartPending) {
      hostRestartPending = false
      restartHost()
    }
  })
  old.kill()
}

/** 防抖后重启 Host，一次保存可能触发多个文件事件 */
function scheduleHostRestart(): void {
  if (stopping) return
  if (hostRestartTimer === undefined) console.log('[dev] 检测到 Host 源码变化，重启 Host...')
  if (hostRestartTimer) clearTimeout(hostRestartTimer)
  hostRestartTimer = setTimeout(() => {
    hostRestartTimer = undefined
    restartHost()
  }, 80)
}

// 需要监听变化以重启 Host 的源码目录（浏览器半边由 tsdown / client-hmr 处理，不在这里重启）
const HOST_SOURCE_ROOTS = [
  'apps/cli/src',
  'vendor/cordis/src',
  'packages/host',
  'packages/client/modules/src',
  'packages/client/hmr/src',
]

/** 递归收集 Host 相关 .ts 文件（跳过浏览器半边 src/client 目录和构建产物目录） */
function collectHostSourceFiles(dir: string, files: string[]): void {
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'lib' || entry.name === 'dist') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'client') continue // 浏览器半边：src/client/*
      collectHostSourceFiles(full, files)
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      files.push(full)
    }
  }
}

/** 生成 Host 源码快照：文件路径 → mtime + size */
function hostSourceSnapshot(): Map<string, string> {
  const files: string[] = []
  for (const root of HOST_SOURCE_ROOTS) collectHostSourceFiles(join(rootDir, root), files)

  const snapshot = new Map<string, string>()
  for (const file of files) {
    try {
      const stat = statSync(file)
      snapshot.set(file, `${stat.mtimeMs}:${stat.size}`)
    } catch {
      // 文件可能在扫描过程中被删除，忽略即可
    }
  }
  return snapshot
}

/** 比较两份快照是否完全一致 */
function sameSnapshot(a: Map<string, string>, b: Map<string, string>): boolean {
  if (a.size !== b.size) return false
  for (const [file, stamp] of a) {
    if (b.get(file) !== stamp) return false
  }
  return true
}

/** 监听 Host 源码：--poll 时定时扫描；否则用 fs.watch */
function watchHostSources(pollInterval: number | undefined): void {
  let snapshot = hostSourceSnapshot()

  if (pollInterval !== undefined) {
    // 轮询模式：每隔 pollInterval 毫秒重新扫描一遍文件 mtime / size
    setInterval(() => {
      const next = hostSourceSnapshot()
      if (!sameSnapshot(snapshot, next)) {
        snapshot = next
        scheduleHostRestart()
      }
    }, pollInterval)
    return
  }

  // 原生事件模式：用 fs.watch 监听目录，收到事件后稍等片刻再比较快照
  let checkTimer: NodeJS.Timeout | undefined
  const check = (): void => {
    const next = hostSourceSnapshot()
    if (!sameSnapshot(snapshot, next)) {
      snapshot = next
      scheduleHostRestart()
    }
  }
  const watchers: FSWatcher[] = []
  for (const root of HOST_SOURCE_ROOTS) {
    const dir = join(rootDir, root)
    if (!existsSync(dir)) continue
    try {
      const watcher = watch(dir, { recursive: true }, () => {
        if (checkTimer) clearTimeout(checkTimer)
        checkTimer = setTimeout(check, 100)
      })
      watcher.on('error', (error) => console.warn(`[dev] Host 源码监听出错：${dir}`, error))
      watchers.push(watcher)
    } catch (error) {
      console.warn(`[dev] 无法监听 Host 源码目录：${dir}`, error)
    }
  }
}

/** 关闭所有子进程并退出 */
function stop(code = 0): void {
  if (stopping) return
  stopping = true
  if (hostRestartTimer) clearTimeout(hostRestartTimer)
  for (const { child } of children) {
    if (!child.killed) child.kill()
  }
  if (hostChild && !hostChild.killed) hostChild.kill()
  process.exit(code)
}

// 解析参数，写错时给出用法提示
let options: DevOptions
try {
  options = parseDevOptions(process.argv.slice(2))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  console.error('[dev] 用法：pnpm run dev [-- --skip-build] [-- --no-serve] [-- --poll[=ms]]')
  process.exit(1)
}

// 终端按 Ctrl+C 时，把所有子进程一起关掉
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

try {
  if (options.skipBuild) {
    console.log(`[dev] 已指定 --skip-build：跳过首次构建，直接启动${options.serve ? '监听和 Host' : '监听'}`)
  } else {
    // 先完成首次完整构建（对应 DSH dev-web 先执行 build:artifacts）
    await runOnce('构建插件', [tsdownBin])
    await runOnce('构建 Host', [tsdownBin, ...hostBuildArgs])
    await runOnce('构建网页外壳', [viteBin, ...viteArgs])
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}

const pollEnv = options.pollInterval === undefined
  ? undefined
  : { DSH_MINI_POLL_INTERVAL: String(options.pollInterval) }

console.log(
  `\n[dev] 启动监听${options.serve ? '和 Host' : '（--no-serve：不启动 Host）'}`
  + `${options.pollInterval === undefined ? '' : `，文件监听使用轮询（${options.pollInterval}ms）`}`,
)

// 1. 类型检查监听：覆盖所有 TypeScript 源码（Host + 浏览器）。
//    mini 使用 TypeScript 7 原生编译器，它和 DSH 文档说的一样没有 --watchFile 轮询参数
start('类型检查监听', [tscBin, '--noEmit', '--watch', '--preserveWatchOutput'])
// 2. Host 构建监听：Host 半边 src/index.ts → lib/index.js（--poll 时改用轮询）
start('Host 构建监听', [tsdownBin, ...hostBuildArgs, '--watch'], { env: pollEnv })
// 3. 浏览器插件监听：src/client/index.ts(x) → lib/client.js，保存后浏览器插件级热替换
start('插件监听', [tsdownBin, '--watch'], { env: pollEnv })
// 4. 网页外壳监听：apps/web/index.html + packages/client/web/src/* → apps/web/dist/
//    轮询模式下 vite.config.ts 已经设置了 build.watch，vite build 自己进入监听模式
const viteWatchArgs = options.pollInterval === undefined
  ? [...viteArgs, '--watch']
  : viteArgs
start('网页外壳监听', [viteBin, ...viteWatchArgs], { env: pollEnv })

// 5. Host：用 tsx 运行源码；源码变化时自动重启
if (options.serve) {
  startHost()
  watchHostSources(options.pollInterval)
}
