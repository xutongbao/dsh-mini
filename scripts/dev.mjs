/**
 * 开发模式一键启动脚本（npm run dev）。
 *
 * 做四件事：
 *   1. 首次构建所有插件包的 src/client/index.ts(x) → lib/client.js
 *   2. 首次构建网页外壳 apps/web/index.html + packages/client/web/src/* → apps/web/dist/
 *   3. 启动插件监听（改 src/client/index.ts(x) 自动重建）和网页外壳监听（改外壳源码自动重建）
 *   4. 启动 Host（http://127.0.0.1:3100）
 *
 * 支持 --skip-build（对应 DSH 的 pnpm run dev:web --skip-build）：
 *   跳过 1、2 两步一次性构建，直接启动监听和 Host，减少启动时间；
 *   适合已经有 apps/web/dist 和 lib/ 产物、只是反复改代码的场景。
 *   用法：npm run dev -- --skip-build
 *
 * 插件级热替换：
 *   tsdown 重新生成 lib/client.js 后，Host 的 client-hmr 插件会通过 SSE 通知浏览器，
 *   浏览器自动替换对应插件代码，不需要手动刷新页面。
 *
 * 注意：
 *   - 修改 package.json、bundles/*.yml 或 Host 代码后，仍然需要重新运行 npm run dev
 *   - 新增插件目录后，也需要重新运行 npm run dev（监听脚本启动时会扫描一次目录）
 */
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 当前文件在 scripts/ 下，向上两级就是项目根目录
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
// Vite 和 tsdown 的命令行入口，直接用 node 执行它们，避免不同系统上 npm/npx 外壳的差异
const viteBin = join(rootDir, 'node_modules/vite/bin/vite.js')
const tsdownBin = join(rootDir, 'node_modules/tsdown/dist/run.mjs')
// Vite 配置在 apps/web 下，需要显式指定
const viteArgs = ['build', '--config', 'apps/web/vite.config.js']
const skipBuild = process.argv.includes('--skip-build')

const children = []
let stopping = false

/** 执行一个一次性命令，完成后继续下一步 */
function runOnce(label, args) {
  return new Promise((resolvePromise, reject) => {
    console.log(`\n[dev] 首次执行：${label}`)
    const child = spawn(process.execPath, args, { cwd: rootDir, stdio: 'inherit' })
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

/** 启动一个常驻子进程（监听脚本或 Host） */
function start(label, args) {
  const child = spawn(process.execPath, args, { cwd: rootDir, stdio: 'inherit' })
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
}

/** 关闭所有子进程并退出 */
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const { child } of children) {
    if (!child.killed) child.kill()
  }
  process.exit(code)
}

// 终端按 Ctrl+C 时，把所有子进程一起关掉
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

try {
  if (skipBuild) {
    console.log('[dev] 已指定 --skip-build：跳过首次构建，直接启动监听和 Host')
  } else {
    // 先完成首次构建，保证 Host 启动时 lib/client.js 和 apps/web/dist 已经存在
    await runOnce('构建插件', [tsdownBin])
    await runOnce('构建网页外壳', [viteBin, ...viteArgs])
  }
} catch (error) {
  console.error(error.message)
  process.exit(1)
}

console.log('\n[dev] 启动监听和 Host：修改 src/client/index.ts(x) 热替换插件，修改 apps/web 或 packages/client/web 自动重建（刷新页面）')
start('监听插件', [tsdownBin, '--watch'])
start('监听网页外壳', [viteBin, ...viteArgs, '--watch'])
start('Host', ['apps/cli/src/main.mjs'])
