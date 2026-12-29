/**
 * ============================================================================
 * 自动生成 tsconfig.base.json 里的工作区「包根」路径别名
 * （对齐 DSH 的 scripts/gen-tsconfig-paths.ts）
 * ============================================================================
 *
 * DSH 的 paths 表分成两种写法：
 *
 *   1. 每个包只有一条「包名根入口」别名，指向包的 src 目录，例如：
 *
 *        "@dsh-mini/dsh-app-boot": ["./packages/boot/app-boot/src"]
 *
 *      TypeScript / tsx 查到目录后，会自动在目录里找 index.ts 或 index.tsx。
 *
 *   2. 浏览器半边的 /client 子路径不逐包写，而是用一条通配符统一映射：
 *
 *        "@dsh-mini/dsh-client-<目录>/client": ["./packages/client/<目录>/src/client"]
 *
 *      实际文件里写的是 @dsh-mini/dsh-client- 星号 /client 这条通配符，
 *      所以像 @dsh-mini/dsh-client-ui-sidebar/client 会由这一条通配符处理，
 *      不需要再为 ui-sidebar 单独写一行 /client。
 *
 * 这个脚本只生成第 1 种里的“标准包名”：
 *   - 只扫描 packages/<分组>/<目录>/package.json（不扫描 vendor/ 和 apps/）；
 *   - 只生成包名恰好等于 @dsh-mini/dsh-<目录名> 的包：
 *       packages/boot/app-boot → @dsh-mini/dsh-app-boot（会生成）
 *       packages/client/ui-sidebar → 包名是 @dsh-mini/dsh-client-ui-sidebar，
 *       带着 client- 前缀，不能由目录名推导，所以和 DSH 一样手写在 tsconfig.base.json 里；
 *   - 每个包只生成一条，目标是 ./packages/<分组>/<目录>/src 目录，不写具体 index 文件名。
 *
 * 为什么还要检查“每个包都有根别名”：
 *   如果新加了包却忘了写 paths，TypeScript 还能通过 node_modules 链接找到它，
 *   但会落到构建产物 lib/ 而不是源码。--check 会报错提醒补一条手写别名，
 *   和 DSH 的 uncoveredPackages 检查一致。
 *
 * 用法：
 *   pnpm run gen:tsconfig-paths      重新生成
 *   pnpm run verify:tsconfig-paths   只检查，不写入；过期或漏包时退出码为 1
 */
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CONFIG = join(ROOT, 'tsconfig.base.json')

// 生成区域在 tsconfig.base.json 里的起止标记（缩进和 JSON 的 paths 保持一致）
const BEGIN = '      // BEGIN generated package aliases — pnpm run gen:tsconfig-paths'
const END = '      // END generated package aliases'

// 只自动处理这个前缀的包；完整规则是 前缀 + 目录名 必须等于 package.json 的 name
const PREFIX = '@dsh-mini/dsh-'

/** 生成器写进 tsconfig.base.json 的一条别名 */
interface PackageAlias {
  /** 模块名，例如 @dsh-mini/dsh-app-boot */
  specifier: string
  /** 相对仓库根目录的源码目录，例如 ./packages/boot/app-boot/src */
  source: string
}

/** 一个 packages/<分组>/<目录> 下的工作区包 */
interface WorkspacePackage {
  /** 分组目录名，例如 client、boot */
  group: string
  /** 包目录名，例如 ui-sidebar、app-boot */
  directory: string
  /** package.json 里的 name */
  name: string
}

/**
 * 找出 packages/<分组>/<目录> 下所有 @dsh-mini/dsh-* 包（且带有 src 目录）。
 * 和 DSH 一样只扫描 packages/，不扫描 vendor/ 和 apps/。
 */
function workspacePackages(): WorkspacePackage[] {
  const manifests = globSync('packages/*/*/package.json', { cwd: ROOT })
    .map((file) => file.replaceAll('\\', '/'))
    .sort()

  const found: WorkspacePackage[] = []
  for (const manifest of manifests) {
    const parts = manifest.split('/') // 例如 packages/client/ui-sidebar/package.json
    const group = parts[1]
    const directory = parts[2]
    if (group === undefined || directory === undefined) continue

    const packageJson = JSON.parse(readFileSync(join(ROOT, manifest), 'utf8')) as { name?: unknown }
    const name = packageJson.name
    if (typeof name !== 'string' || !name.startsWith(PREFIX)) continue
    if (!existsSync(join(ROOT, 'packages', group, directory, 'src'))) continue

    found.push({ group, directory, name })
  }
  return found
}

/**
 * 收集由生成器自动产出的包根别名。
 * 只包含包名 === @dsh-mini/dsh-<目录名> 的包；其余包由手写区负责。
 */
function collectPackageAliases(): PackageAlias[] {
  const bySpecifier = new Map<string, PackageAlias & { directory: string }>()

  for (const { group, directory, name } of workspacePackages()) {
    if (name !== `${PREFIX}${directory}`) continue

    const previous = bySpecifier.get(name)
    if (previous !== undefined) {
      throw new Error(
        `gen-tsconfig-paths: ${name} 同时来自 packages/${previous.directory} 和 packages/${group}/${directory}，`
        + '两条目录不可能同时映射到一个包名，请统一包名或目录名。',
      )
    }

    bySpecifier.set(name, {
      specifier: name,
      source: `./packages/${group}/${directory}/src`,
      directory: `${group}/${directory}`,
    })
  }

  // 按模块名排序，保证每次生成结果稳定，git diff 不会因为顺序变化而抖动
  return [...bySpecifier.values()]
    .map(({ specifier, source }) => ({ specifier, source }))
    .sort((left, right) => left.specifier.localeCompare(right.specifier))
}

/** 需要被 paths 覆盖的所有包名（标准包由生成器管，其余必须手写） */
function collectPackageNames(): string[] {
  return workspacePackages()
    .map(({ name }) => name)
    .sort((left, right) => left.localeCompare(right))
}

/** 读出 paths 里已经映射了的「不带子路径的包名」（手写区和生成区都算） */
function mappedSpecifiers(text: string): Set<string> {
  const keys = new Set<string>()
  for (const match of text.matchAll(/^\s*"(@dsh-mini\/dsh-[^"/]+)":/gm)) {
    const key = match[1]
    if (key !== undefined) keys.add(key)
  }
  return keys
}

/** 找出还没有任何根别名的包（漏写 paths 会导致类型解析落到 lib 产物） */
function uncoveredPackages(packages: readonly string[], mapped: ReadonlySet<string>): string[] {
  return packages.filter((name) => !mapped.has(name))
}

/** 读出标记区域外已经手写过的 key，避免生成区写出重复 key */
function handWrittenSpecifiers(text: string): Set<string> {
  const begin = text.indexOf(BEGIN)
  const end = text.indexOf(END)
  const outside = begin < 0 || end < begin ? text : text.slice(0, begin) + text.slice(end)

  const keys = new Set<string>()
  for (const match of outside.matchAll(/^\s*"(@dsh-mini\/[^"]+)":/gm)) {
    const key = match[1]
    if (key !== undefined) keys.add(key)
  }
  return keys
}

/**
 * 把别名渲染成 tsconfig.base.json 里的 JSON 行。
 * 生成区位于 paths 的最后，所以最后一行不加逗号（和 DSH 一致）。
 */
function renderAliases(
  aliases: readonly PackageAlias[],
  handWritten: ReadonlySet<string>,
  eol: string,
): string {
  const lines: string[] = []
  for (const alias of aliases) {
    if (!handWritten.has(alias.specifier)) {
      lines.push(`      ${JSON.stringify(alias.specifier)}: [${JSON.stringify(alias.source)}]`)
    }
  }
  return lines.join(`,${eol}`)
}

/** 只替换 BEGIN / END 标记之间的内容，手写区保持原样 */
function writeRegion(text: string, body: string, eol: string): string {
  const begin = text.indexOf(BEGIN)
  const end = text.indexOf(END)
  if (begin < 0 || end < begin) {
    throw new Error('gen-tsconfig-paths: tsconfig.base.json 中找不到 BEGIN/END generated package aliases 标记')
  }
  return `${text.slice(0, begin)}${BEGIN}${eol}${body}${eol}${text.slice(end)}`
}

function main(): void {
  const checkOnly = process.argv.includes('--check')
  const current = readFileSync(CONFIG, 'utf8')
  const eol = current.includes('\r\n') ? '\r\n' : '\n'

  const next = writeRegion(
    current,
    renderAliases(collectPackageAliases(), handWrittenSpecifiers(current), eol),
    eol,
  )
  const uncovered = uncoveredPackages(collectPackageNames(), mappedSpecifiers(next))

  if (uncovered.length > 0) {
    console.error(
      '[gen:tsconfig-paths] 以下包没有包根别名：'
      + `${uncovered.join(', ')}；请仿照 tsconfig.base.json 手写区补一条，`
      + '（包名带 client-/host- 等前缀的包无法由目录名自动生成）。',
    )
    process.exitCode = 1
  } else if (next === current) {
    console.log('[gen:tsconfig-paths] OK：已是最新')
  } else if (checkOnly) {
    console.error('[gen:tsconfig-paths] tsconfig.base.json 已过期，请运行 pnpm run gen:tsconfig-paths')
    process.exitCode = 1
  } else {
    writeFileSync(CONFIG, next)
    console.log('[gen:tsconfig-paths] 已更新 tsconfig.base.json')
  }
}

main()
