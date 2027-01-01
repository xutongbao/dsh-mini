/**
 * ============================================================================
 * 找出仓库里所有 workspace 包目录（给 clean / check:versions / pack:all 共用）
 * ============================================================================
 *
 * 为什么需要这个文件？
 * ----------------------------------------------------------------------------
 * pnpm-workspace.yaml 里写了四类成员：
 *   packages/<分类>/<包名>
 *   apps/<包名>
 *   vendor/<包名>
 *   bundles/<包名>
 *
 * 不少脚本都要「遍历所有包」：
 *   - scripts/check-versions.ts：检查每个包的 version 是否一致；
 *   - scripts/clean.ts：删除每个包的 lib/ 构建产物；
 *   - scripts/pack-all.ts：把每个包打成 npm tarball。
 *
 * 如果每个脚本各写一遍目录扫描，以后 workspace 多一种目录时容易漏改。
 * 这里按 pnpm-workspace.yaml 的规则统一扫描一次，排序后返回给各个脚本使用。
 *
 * 注意：examples/third-party-panel 不在 pnpm-workspace.yaml 里，所以不算 workspace 包；
 * pack:all 会单独把它也打一份 tarball（见 scripts/pack-all.ts）。
 *
 * 返回值示例（Windows 上 dir 使用反斜杠，relativeDir 统一使用正斜杠）：
 *   [
 *     { dir: 'D:\\source\\dsh-mini\\apps\\cli', relativeDir: 'apps/cli', manifestPath: '...' },
 *     { dir: 'D:\\source\\dsh-mini\\packages\\client\\ui-slots', relativeDir: 'packages/client/ui-slots', manifestPath: '...' },
 *   ]
 */
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 仓库根目录（当前文件在 scripts/ 下，向上两级就是仓库根目录） */
export const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 一个 workspace 包在磁盘上的位置 */
export interface WorkspacePackageDir {
  /** 包的绝对路径，例如 D:\source\dsh-mini\packages\client\ui-slots */
  dir: string
  /** 相对仓库根目录的路径（统一用 /），例如 packages/client/ui-slots */
  relativeDir: string
  /** package.json 的绝对路径，例如 D:\source\dsh-mini\packages\client\ui-slots\package.json */
  manifestPath: string
}

/**
 * 列出仓库里所有含 package.json 的 workspace 包目录。
 *
 * @param root - 仓库根目录，默认就是当前仓库；参数可传入便于脚本复用/测试。
 * @returns 按 relativeDir 字母顺序排好的包目录列表。
 */
export function collectWorkspacePackageDirs(root: string = rootDir): WorkspacePackageDir[] {
  const packageDirs: string[] = []

  // 1) packages/<分类>/<包名>/package.json
  //    例如 packages/client/ui-slots/package.json
  const packagesRoot = join(root, 'packages')
  if (existsSync(packagesRoot)) {
    for (const group of readdirSync(packagesRoot, { withFileTypes: true })) {
      if (!group.isDirectory()) continue
      const groupDir = join(packagesRoot, group.name)
      for (const pkg of readdirSync(groupDir, { withFileTypes: true })) {
        if (!pkg.isDirectory()) continue
        const dir = join(groupDir, pkg.name)
        if (existsSync(join(dir, 'package.json'))) packageDirs.push(dir)
      }
    }
  }

  // 2) apps/<包名>、vendor/<包名>、bundles/<包名>
  //    例如 apps/cli、vendor/cordis、bundles/web-app
  for (const parent of ['apps', 'vendor', 'bundles']) {
    const parentDir = join(root, parent)
    if (!existsSync(parentDir)) continue
    for (const pkg of readdirSync(parentDir, { withFileTypes: true })) {
      if (!pkg.isDirectory()) continue
      const dir = join(parentDir, pkg.name)
      if (existsSync(join(dir, 'package.json'))) packageDirs.push(dir)
    }
  }

  return packageDirs
    .map((dir) => ({
      dir,
      relativeDir: relative(root, dir).replaceAll('\\', '/'),
      manifestPath: join(dir, 'package.json'),
    }))
    .sort((a, b) => a.relativeDir.localeCompare(b.relativeDir))
}
