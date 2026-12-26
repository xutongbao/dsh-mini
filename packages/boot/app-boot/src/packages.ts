/**
 * 插件包查找工具：对应 DSH 里「按包名找到包目录和 package.json」的那一步。
 *
 * DSH 的插件都在 node_modules 里，靠 Node 的模块解析按包名找到真实包目录；
 * mini 也一样：以 bundles/web-app/package.json 作为解析起点，
 * 它像 DSH 的 packages/bundle/web-app 一样声明了所有 Web 插件包依赖，
 * pnpm 会把依赖链接到 bundles/web-app/node_modules 下。
 * 查找时通过 createRequire(...).resolve('<包名>/package.json') 解析到真实包目录，
 * 不再扫描工作区里的目录。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// 插件依赖声明在 Web 应用组合包里，Node 模块解析从这里开始（对应 DSH 从 profile 的 node_modules 解析包）
const BUNDLE_MANIFEST = 'bundles/web-app/package.json'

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

/** 一个找到的插件包：真实目录和 package.json 内容 */
export interface FoundPackage {
  dir: string
  pkg: PackageJson
}

/**
 * 按插件行里的 name（包名）找到插件包；找不到返回 undefined。
 *
 * 用 Node 的 require.resolve 解析 `<包名>/package.json`：
 *   - 只在 bundles/web-app/package.json 声明的依赖里查找；
 *   - 包名写错或没有声明依赖时返回 undefined，不会去扫目录碰运气；
 *   - 包自己的 exports 必须导出 "./package.json"。
 */
export function findPackage(rootDir: string, name: string): FoundPackage | undefined {
  if (name === '') return undefined
  let manifestPath: string
  try {
    manifestPath = createRequire(join(rootDir, BUNDLE_MANIFEST)).resolve(`${name}/package.json`)
  } catch {
    return undefined
  }
  const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageJson
  return { dir: dirname(manifestPath), pkg }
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
