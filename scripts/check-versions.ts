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
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectWorkspacePackageDirs, rootDir } from './workspace-packages.ts'

interface PackageManifest {
  name?: string
  version?: string
}

function readManifest(file: string): PackageManifest {
  return JSON.parse(readFileSync(file, 'utf8')) as PackageManifest
}

const rootVersion = readManifest(join(rootDir, 'package.json')).version
let ok = true
let count = 0

for (const pkg of collectWorkspacePackageDirs()) {
  count += 1
  const manifest = readManifest(pkg.manifestPath)
  if (manifest.version !== rootVersion) {
    ok = false
    console.error(`[check:versions] ${pkg.relativeDir}: version=${manifest.version ?? '(缺失)'}，应为 ${rootVersion}`)
  }
}

if (!ok) {
  console.error(`[check:versions] 版本不一致，根版本是 ${rootVersion}`)
  process.exit(1)
}

console.log(`[check:versions] OK：${count} 个包版本都是 ${rootVersion}`)
