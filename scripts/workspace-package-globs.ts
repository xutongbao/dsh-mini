/**
 * ============================================================================
 * 把「package.json 的路径列表」转成「包目录的路径列表」
 * ============================================================================
 *
 * 为什么需要这个函数？
 * ----------------------------------------------------------------------------
 * 根 tsdown.config.ts 用 Node 的 globSync 按通配符查找所有包的 package.json：
 *
 *   globSync(['vendor/<包名>/package.json', 'packages/<分类>/<包名>/package.json'], { cwd })
 *
 * globSync 找到的是「文件路径」，例如：
 *
 *   vendor\cordis\package.json
 *   packages\client\ui-sidebar\package.json
 *
 * 但 tsdown 的 workspace 选项需要的是「包目录」，不是 package.json 文件路径：
 *
 *   vendor/cordis
 *   packages/client/ui-sidebar
 *
 * 这个函数就负责做这个转换。
 *
 * 为什么不用 node:path 的 dirname？
 * ----------------------------------------------------------------------------
 * Windows 上 path.dirname 会保留反斜杠，得到 packages\client\ui-sidebar。
 * tsdown 内部用 glob 模式匹配这些目录，反斜杠在 glob 里会被当成转义字符，
 * 可能导致匹配失败。所以这里统一把反斜杠替换成正斜杠，再用 posix.dirname
 * （始终按 / 分隔符处理路径）取目录部分，保证 Windows / macOS / Linux 结果一致。
 *
 * 对应 DSH：DSH 也有一份同名脚本 scripts/workspace-package-globs.ts，
 * 作用完全相同，供 DSH 根 tsdown.config.ts 的 workspace 模式使用。
 */
import { posix } from 'node:path'

/**
 * 把 package.json 路径转成包目录路径。
 *
 * 例子：
 *   'vendor\\cordis\\package.json'            → 'vendor/cordis'
 *   'packages/client/ui-sidebar/package.json' → 'packages/client/ui-sidebar'
 *
 * @param manifests - 相对仓库根目录的 package.json 路径列表（globSync 的返回值）
 */
export function workspacePackageGlobs(manifests: readonly string[]): string[] {
  return manifests.map((path) => {
    // 先把 Windows 的反斜杠换成正斜杠，例如 'packages\\client\\x\\package.json'
    // 变成 'packages/client/x/package.json'
    const normalized = path.replaceAll('\\', '/')
    // posix.dirname 按 / 拆分，取出最后一段 / 之前的目录部分：
    // 'packages/client/x/package.json' → 'packages/client/x'
    return posix.dirname(normalized)
  })
}
