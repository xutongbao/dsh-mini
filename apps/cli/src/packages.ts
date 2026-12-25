/**
 * 插件包查找工具：对应 DSH 里「按包名找到包目录和 package.json」的那一步。
 *
 * DSH 的插件都在 node_modules 里，靠包名直接解析；
 * mini 的 Host 启动还没有改成按包名加载插件行，仍然用扫描代替：
 *   - 扫描 packages/client/* 和 packages/host/* 下的 package.json
 *   - 按 package.json 里的 name（例如 @dsh-mini/dsh-client-ui-layout）建立索引
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 存放插件包的目录，对应 DSH 的 packages/client 和 packages/host
const PACKAGE_ROOTS = ['packages/client', 'packages/host']

/** mini 用到的 package.json 字段 */
export interface PackageJson {
  /** 包名，例如 '@dsh-mini/dsh-client-ui-layout' */
  name: string
  /** Host 半边入口，例如 'src/index.ts'；没有表示只有浏览器半边 */
  main?: string
  /** 导出表，例如 { './client': './lib/client.js' } */
  exports?: Record<string, unknown>
  /** 浏览器插件声明；platform 为 'web' 表示这是浏览器插件 */
  dsh?: {
    client?: {
      platform?: string
      entry?: string
      inject?: string[]
      immediately?: boolean
    }
  }
  /** mini 自己加的开关，例如 toggleable 表示可以在插件管理页启停 */
  mini?: {
    toggleable?: boolean
  }
}

/** 一个找到的插件包：目录和 package.json 内容 */
export interface FoundPackage {
  dir: string
  pkg: PackageJson
}

/** 扫描所有插件包，返回 Map<包名, { dir, pkg }> */
export function readPackages(rootDir: string): Map<string, FoundPackage> {
  const packages = new Map<string, FoundPackage>()

  for (const root of PACKAGE_ROOTS) {
    const base = join(rootDir, root)
    if (!existsSync(base)) continue

    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue

      const dir = join(base, entry.name)
      const manifest = join(dir, 'package.json')
      if (!existsSync(manifest)) continue

      const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as PackageJson
      if (typeof pkg.name !== 'string') continue
      packages.set(pkg.name, { dir, pkg })
    }
  }

  return packages
}

/** 按插件行里的 name（包名）找到插件包；找不到返回 undefined */
export function findPackage(rootDir: string, name: string): FoundPackage | undefined {
  return readPackages(rootDir).get(name)
}

/** 浏览器半边入口：优先读 package.json 的 exports["./client"]，兼容旧的 dsh.client.entry */
export function clientEntryOf(pkg: PackageJson): string | undefined {
  const exported = pkg.exports?.['./client']
  if (typeof exported === 'string') return exported
  if (exported && typeof exported === 'object') {
    const record = exported as { default?: unknown; import?: unknown }
    if (typeof record.default === 'string') return record.default
    if (typeof record.import === 'string') return record.import
  }
  return pkg.dsh?.client?.entry
}

/**
 * Host 半边入口：
 *   - 源码启动（pnpm run dev 用 tsx 运行 apps/cli/src/main.ts）时，对应 DSH 里 tsx + tsconfig paths
 *     把包解析到 src 的做法：把 package.json 的 main（lib/index.js）还原成源码 src/index.ts；
 *   - 构建后运行（pnpm start 运行 apps/cli/lib/main.js）时直接使用 main，也就是 lib/index.js。
 */
export function hostEntryOf(pkg: PackageJson, fromSource: boolean): string | undefined {
  if (!pkg.main) return undefined
  if (!fromSource) return pkg.main
  return pkg.main.replace(/^lib\//, 'src/').replace(/\.js$/, '.ts')
}
