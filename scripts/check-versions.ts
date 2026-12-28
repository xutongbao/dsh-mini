/**
 * 版本一致性检查：所有 workspace 包的 version 必须和根 package.json 一致。
 *
 * 对应 DSH 的「统一版本」策略：整个仓库所有包共用一个版本号，一次发布全部一起升级。
 * 为什么版本必须一致：
 *   - dsh 系列包之间在 package.json 里用 "workspace:*" 互相引用，发布时 pnpm 会把
 *     workspace:* 改写成被依赖包当时的精确版本号；如果版本不一致，发布后的依赖会指向不同版本，
 *     整套 dsh 包就不再对齐；
 *   - vendor 包 @dsh-mini/cordis 用 "workspace:~" 引用（对应 DSH 独立的 vendor 发布系列），
 *     发布时改写成 "~0.1.0" 这样的范围，允许补丁版本更新。
 * 教程见 doc/37-pnpm-workspace协议新手教程.md。
 * 用法：pnpm run check:versions
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')

interface PackageManifest {
  name?: string
  version?: string
}

function readManifest(file: string): PackageManifest {
  return JSON.parse(readFileSync(file, 'utf8')) as PackageManifest
}

/** 收集 workspace 包目录：packages/<组>/<包>、apps/<包>、vendor/<包>、bundles/<包>（和 pnpm-workspace.yaml 一致） */
function collectPackageDirs(): string[] {
  const dirs: string[] = []

  const packagesRoot = join(rootDir, 'packages')
  if (existsSync(packagesRoot)) {
    for (const group of readdirSync(packagesRoot, { withFileTypes: true })) {
      if (!group.isDirectory()) continue
      const groupDir = join(packagesRoot, group.name)
      for (const pkg of readdirSync(groupDir, { withFileTypes: true })) {
        if (pkg.isDirectory()) dirs.push(join(groupDir, pkg.name))
      }
    }
  }

  for (const parent of ['apps', 'vendor', 'bundles']) {
    const parentDir = join(rootDir, parent)
    if (!existsSync(parentDir)) continue
    for (const pkg of readdirSync(parentDir, { withFileTypes: true })) {
      if (pkg.isDirectory()) dirs.push(join(parentDir, pkg.name))
    }
  }

  return dirs
}

const rootVersion = readManifest(join(rootDir, 'package.json')).version
let ok = true
let count = 0

for (const dir of collectPackageDirs()) {
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) continue
  count += 1
  const manifest = readManifest(manifestPath)
  const dirName = relative(rootDir, dir).replaceAll('\\', '/')
  if (manifest.version !== rootVersion) {
    ok = false
    console.error(`[check:versions] ${dirName}: version=${manifest.version ?? '(缺失)'}，应为 ${rootVersion}`)
  }
}

if (!ok) {
  console.error(`[check:versions] 版本不一致，根版本是 ${rootVersion}`)
  process.exit(1)
}

console.log(`[check:versions] OK：${count} 个包版本都是 ${rootVersion}`)
