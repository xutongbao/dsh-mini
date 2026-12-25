/**
 * 插件包查找工具：对应 DSH 里「按包名找到包目录和 package.json」的那一步。
 *
 * DSH 的插件都是 npm 包，靠 node_modules 里的软链接按包名解析；
 * mini 还是单仓单包，所以这里用扫描代替：
 *   - 扫描 packages/client/* 和 packages/host/* 下的 package.json
 *   - 按 package.json 里的 name（例如 @dsh-mini/dsh-client-ui-layout）建立索引
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 存放插件包的目录，对应 DSH 的 packages/client 和 packages/host
const PACKAGE_ROOTS = ['packages/client', 'packages/host']

/** 扫描所有插件包，返回 Map<包名, { dir, pkg }> */
export function readPackages(rootDir) {
  const packages = new Map()

  for (const root of PACKAGE_ROOTS) {
    const base = join(rootDir, root)
    if (!existsSync(base)) continue

    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue

      const dir = join(base, entry.name)
      const manifest = join(dir, 'package.json')
      if (!existsSync(manifest)) continue

      const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
      packages.set(pkg.name, { dir, pkg })
    }
  }

  return packages
}

/** 按插件行里的 name（包名）找到插件包；找不到返回 undefined */
export function findPackage(rootDir, name) {
  return readPackages(rootDir).get(name)
}

/** 浏览器半边入口：优先读 package.json 的 exports["./client"]，兼容旧的 dsh.client.entry */
export function clientEntryOf(pkg) {
  const exported = pkg.exports?.['./client']
  if (typeof exported === 'string') return exported
  if (exported && typeof exported === 'object') return exported.default ?? exported.import
  return pkg.dsh?.client?.entry
}
