/**
 * ============================================================================
 * 清理构建产物：pnpm run clean
 * ============================================================================
 *
 * 对应 DSH 的 scripts/clean.ts（精简版）：在重新构建 / 重新打包之前，
 * 把上一次留下的构建结果删掉，避免旧文件混进 lib/ 或 tarball。
 *
 * 为什么要专门清理？
 * ----------------------------------------------------------------------------
 * 构建脚本（tsc / tsdown / Vite）不会自动删除「这次没生成、但上次留下」的文件。
 * 例如以前类型检查在 lib/types 里生成过一个旧文件，后来源码删掉了，
 * 但 lib/types 里还留着它；如果不 clean 就打包，它会一起被带进 npm tarball。
 *
 * 会删除哪些东西（全部在仓库目录内，不会动 node_modules 和用户目录）：
 *   1. 每个 workspace 包的 lib/
 *        例：packages/client/ui-slots/lib、apps/cli/lib、vendor/cordis/lib
 *   2. 网页外壳的构建输出 apps/web/dist/
 *   3. 打包输出根目录 dist/（pnpm run pack:all 生成的 dist/npm 也在里面）
 *   4. 仓库里所有 *.tsbuildinfo（TypeScript 增量编译缓存）
 *        例：根目录的 tsconfig.host.tsbuildinfo、各包 lib/ 里的 tsconfig.tsbuildinfo
 *
 * 不会删除：
 *   - 任何 node_modules/（包括 profiles/web/node_modules 里的第三方插件）；
 *   - examples/third-party-panel/lib/（它是示例包直接提交的源码产物，不是构建输出）；
 *   - src/、doc/、配置文件等源码文件。
 *
 * 用法：
 *   pnpm run clean
 *   pnpm run clean && pnpm run build && pnpm run pack:all
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { collectWorkspacePackageDirs, rootDir } from './workspace-packages.ts'

/** 记录删除了哪些路径，最后统一打印（相对仓库根目录、用正斜杠） */
const removed: string[] = []

function displayPath(path: string): string {
  return relative(rootDir, path).replaceAll('\\', '/')
}

/** 删除一个目录（存在才删），并记录下来 */
function removeDirectory(path: string): void {
  if (!existsSync(path)) return
  rmSync(path, { recursive: true, force: true })
  removed.push(displayPath(path))
}

/** 递归删除目录下所有 *.tsbuildinfo 文件；跳过 node_modules / .git / dist */
function removeTsBuildInfo(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      removeTsBuildInfo(fullPath)
    } else if (entry.name.endsWith('.tsbuildinfo')) {
      rmSync(fullPath, { force: true })
      removed.push(displayPath(fullPath))
    }
  }
}

// 1) 删除所有 workspace 包的 lib/（例如 packages/client/ui-slots/lib、apps/cli/lib）
for (const pkg of collectWorkspacePackageDirs()) {
  removeDirectory(join(pkg.dir, 'lib'))
}

// 2) 网页外壳的构建输出（Vite 生成）
removeDirectory(join(rootDir, 'apps', 'web', 'dist'))

// 3) 打包输出目录（scripts/pack-all.ts 生成的 dist/npm 在这里）
removeDirectory(join(rootDir, 'dist'))

// 4) TypeScript 增量编译缓存（根目录和各包里的 *.tsbuildinfo）
removeTsBuildInfo(rootDir)

if (removed.length === 0) {
  console.log('[clean] 没有需要清理的构建产物，仓库已经是干净的')
} else {
  console.log(`[clean] 已删除 ${removed.length} 项：`)
  for (const path of removed.sort()) {
    console.log(`  - ${path}`)
  }
  console.log('[clean] 完成；下一步可以运行 pnpm run build 重新构建')
}
