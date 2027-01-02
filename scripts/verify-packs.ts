/**
 * ============================================================================
 * 校验 npm tarball：pnpm run verify:packs
 * ============================================================================
 *
 * 对应 DSH 的 scripts/release/ 里对打包结果的检查（精简版）。
 * 它读取 dist/npm/ 里由 `pnpm run pack:all` 生成的 .tgz 文件，
 * 不读取源码目录的 package.json，专门检查「真正要发布出去的包里有什么」。
 *
 * 每个 tarball 会检查：
 *   1. package.json 里有 name、version，license 是 MIT；
 *   2. README.md、LICENSE、package.json 都在 tarball 里；
 *   3. package.json 的 main / types / bin / exports 指向的文件都真实存在于 tarball；
 *        例：main 是 "lib/index.js" → tarball 里必须有 package/lib/index.js；
 *            exports["."].default 是 "./lib/index.js" → 同样检查 package/lib/index.js；
 *            通配路径 "./src/*" → 只要 tarball 里有任意 package/src/ 下的文件就算通过；
 *   4. 依赖里不再有 "workspace:*" / "workspace:~"（打包时应该已经改写成版本号）；
 *   5. 没有把 node_modules/ 或 *.tsbuildinfo 误打进包里。
 *
 * 整个脚本的流程（从上到下读 main() 即可对应）：
 *   1. 检查 dist/npm/ 是否存在、里面有没有 .tgz；
 *   2. 依次对每个 .tgz 调用 verifyTarball()；
 *   3. verifyTarball() 用 tar 命令列出包内文件、读出包内 package.json，
 *      收集这一项的全部问题；
 *   4. 有问题就打印 FAIL 和具体原因，最后统计失败数量，进程退出码设为 1。
 *
 * 为什么用系统自带的 tar 命令？
 *   Node.js 没有内置读写 .tgz 的 API；系统里的 tar 可以列出压缩包内容
 *   （tar -tzf）和读取压缩包里的某个文件（tar -xOzf <包> package/package.json）。
 *   注意 Windows 上不能把 "D:\..." 直接传给 tar（盘符里的冒号会被当成远程主机），
 *   所以脚本先切换到 tarball 所在目录，只传文件名。
 *
 * tar 参数小抄：
 *   tar -tzf 文件.tgz                 t = 列出内容（list），z = gzip 压缩，f = 指定文件
 *   tar -xOzf 文件.tgz package/package.json
 *                                    x = 解压，O = 输出到终端而不是写磁盘，z = gzip，f = 指定文件
 *                                    合起来就是「只打印压缩包里的 package/package.json」
 *
 * 用法：
 *   pnpm run pack:all
 *   pnpm run verify:packs
 */

// ── 导入 Node.js 内置模块和项目脚本 ──────────────────────────────────────
//
// spawnSync：同步启动外部命令（这里是 tar），并等它执行完拿到结果：
//   result.stdout → 命令打印到标准输出的字符串（这里用来接文件列表和 package.json）
//   result.stderr → 命令报错时的错误文本
//   result.status → 退出码，0 表示成功
//   result.error  → 启动失败时的错误（例如电脑没有 tar 命令）
//
// existsSync：检查文件/目录是否存在
// readdirSync：列出目录里的文件名
//
// basename：取路径最后一段文件名，例如 basename("D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-cordis-0.1.0.tgz")
//           → "dsh-mini-cordis-0.1.0.tgz"
// dirname ：取路径所在目录，例如 dirname("D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-cordis-0.1.0.tgz")
//           → "D:\\source\\dsh-mini\\dist\\npm"
// join    ：拼接路径，例如 join("D:\\source\\dsh-mini", "dist", "npm")
//           → "D:\\source\\dsh-mini\\dist\\npm"
// relative：计算相对路径，例如 relative("D:\\source\\dsh-mini", "D:\\source\\dsh-mini\\dist\\npm")
//           → "dist\\npm"
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
// 从 workspace-packages.ts 只拿 rootDir（仓库根目录，例如 "D:\\source\\dsh-mini"）
import { rootDir } from './workspace-packages.ts'

/** 打包输出目录（和 scripts/pack-all.ts 保持一致）
 *  实际值示例：packsDir = "D:\\source\\dsh-mini\\dist\\npm"
 */
const packsDir = join(rootDir, 'dist', 'npm')

/**
 * 从 tarball 里读出来的 package.json 的形状。
 *
 * 为什么字段都写成 unknown？
 *   JSON.parse 得到的对象结构在类型上不受控制，用 unknown 表示「先当成未知值，
 *   用之前必须判断类型」（例如先判断 typeof manifest.name === 'string'）。
 *   这样比直接写 any 更安全，也能在后面的类型收窄处更清楚。
 *
 * 例：一个包内 package.json 可能长这样：
 *   {
 *     "name": "@dsh-mini/dsh-client-ui-slots",
 *     "version": "0.1.0",
 *     "license": "MIT",
 *     "main": "lib/index.js",
 *     "types": "./lib/types/index.d.ts",
 *     "exports": {
 *       ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
 *       "./client": { "types": "./lib/types/client/index.d.ts", "default": "./lib/client.js" }
 *     }
 *   }
 *
 * [key: string]: unknown 表示还允许有其他任意字段（例如 dependencies、files、repository）。
 */
interface PackedManifest {
  name?: unknown
  version?: unknown
  license?: unknown
  main?: unknown
  types?: unknown
  bin?: unknown
  exports?: unknown
  [key: string]: unknown
}

/**
 * 执行 tar 命令，返回标准输出；失败时抛出带 stderr 的错误。
 *
 * 参数示例（读取包内 package.json）：
 *   args = ['-xOzf', 'dsh-mini-cordis-0.1.0.tgz', 'package/package.json']
 *   cwd  = "D:\\source\\dsh-mini\\dist\\npm"
 *
 * 返回值示例：
 *   '{\n  "name": "@dsh-mini/cordis",\n  "version": "0.1.0",\n  ...\n}\n'
 *
 * encoding: 'utf8' 让 stdout / stderr 直接是字符串，而不是二进制 Buffer。
 */
function runTar(args: string[], cwd: string): string {
  const result = spawnSync('tar', args, { cwd, encoding: 'utf8' })
  if (result.error) {
    // 例：电脑没装 tar，result.error = Error: spawnSync tar ENOENT
    throw new Error(`启动 tar 失败：${result.error.message}`)
  }
  if (result.status !== 0) {
    // 例：tarball 损坏或文件不存在，stderr = "tar: ...: Cannot open: No such file or directory"
    throw new Error(`tar ${args.join(' ')} 失败：${(result.stderr ?? '').trim()}`)
  }
  return result.stdout
}

/**
 * 列出 tarball 里所有文件路径。
 *
 * 参数示例：
 *   tarball = "D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-cordis-0.1.0.tgz"
 *
 * 实际执行的 tar 命令：
 *   - cwd = "D:\\source\\dsh-mini\\dist\\npm"
 *   - args = ['-tzf', 'dsh-mini-cordis-0.1.0.tgz']
 * 先切到 tarball 所在目录、只传文件名，避免 Windows 盘符 D: 里的冒号被 tar 误认为远程主机。
 *
 * tar 的输出每行一个路径，例如：
 *   'package/lib/index.js\npackage/lib/loader.js\npackage/package.json\npackage/README.md\n...'
 * split(/\r?\n/u) 按换行拆成数组（同时兼容 Windows 的 \r\n 和 Unix 的 \n），
 * filter 去掉最后可能出现的空行，最终得到：
 *   ['package/lib/index.js', 'package/lib/loader.js', 'package/package.json', ...]
 */
function tarballFiles(tarball: string): string[] {
  const output = runTar(['-tzf', basename(tarball)], dirname(tarball))
  return output.split(/\r?\n/u).filter((line) => line !== '')
}

/**
 * 读取 tarball 里的 package.json（打包后 pnpm 改写过的版本，不是源码里的那份）。
 *
 * 参数示例：
 *   tarball = "D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-dsh-0.1.0.tgz"
 *
 * 实际执行：
 *   tar -xOzf dsh-mini-dsh-0.1.0.tgz package/package.json
 * 输出示例（打包后的依赖里 workspace:* 已经被改写成真实版本）：
 *   {
 *     "name": "@dsh-mini/dsh",
 *     "dependencies": {
 *       "@dsh-mini/cordis": "~0.1.0",
 *       "@dsh-mini/dsh-app-boot": "0.1.0",
 *       "yaml": "^2.8.1"
 *     }
 *   }
 *
 * JSON.parse 把字符串转成对象；随后检查它必须是「对象」（不能是 null、数组、数字）。
 */
function packedManifest(tarball: string): PackedManifest {
  const output = runTar(['-xOzf', basename(tarball), 'package/package.json'], dirname(tarball))
  const parsed: unknown = JSON.parse(output)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('package/package.json 不是 JSON 对象')
  }
  return parsed as PackedManifest
}

/**
 * 把 package.json 里写的文件路径统一成 tarball 里的路径。
 *
 * npm tarball 里所有文件都放在最外层的 package/ 目录下，所以要补上 package/ 前缀：
 *   "./lib/index.js"         → "package/lib/index.js"
 *   "lib/index.js"           → "package/lib/index.js"
 *   "./lib/types/index.d.ts" → "package/lib/types/index.d.ts"
 *
 * 步骤：
 *   1. replaceAll('\\', '/') 把 Windows 反斜杠统一成正斜杠（package.json 一般用 /，这里防御处理）；
 *   2. replace(/^\.\//u, '') 去掉开头的 "./"；
 *   3. 拼上 "package/"。
 */
function toArchivePath(target: string): string {
  const normalized = target.replaceAll('\\', '/').replace(/^\.\//u, '')
  return `package/${normalized}`
}

/**
 * 把包含 * 的通配路径转成正则表达式，例如：
 *   'package/src/*'  → /^package\/src\/.*$/u
 *
 * 为什么不能直接字符串比较？
 *   "package/src/*" 里的 * 是通配符，实际文件可能是 "package/src/index.ts"，
 *   用 includes 永远不相等，所以要转成正则表达式逐个匹配。
 *
 * 转换规则（逐字符处理）：
 *   '*'           → '.*'（任意多个任意字符）
 *   正则特殊字符   → 前面加 \ 转义，例如 '.' → '\.'，'(' → '\('，'?' → '\?'
 *   其他普通字符   → 原样拼进去
 * 最后包上 ^...$，表示必须匹配整个路径。
 */
function wildcardToRegExp(pattern: string): RegExp {
  let regex = ''
  for (const char of pattern) {
    if (char === '*') {
      regex += '.*'
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      regex += `\\${char}`
    } else {
      regex += char
    }
  }
  return new RegExp(`^${regex}$`, 'u')
}

/**
 * 检查一个路径目标是否存在；通配路径只要有任意文件匹配即可。
 *
 * 参数示例 1（普通路径）：
 *   label = 'exports["."].default'
 *   target = './lib/index.js'
 *   files = ['package/package.json', 'package/lib/index.js', ...]
 *   检查 files 里有没有 'package/lib/index.js'，有就通过，没有就往 errors 里加一条错误。
 *
 * 参数示例 2（通配路径）：
 *   label = 'exports["./src/*"]'
 *   target = './src/*'
 *   files 里只要有任意文件匹配 /^package\/src\/.*$/，例如 'package/src/index.ts'，就通过。
 *
 * 注意：errors 是外部传进来的数组，函数把错误「追加」进去，而不是返回值；
 * 最后 verifyTarball() 会把所有错误一起返回。
 */
function checkTarget(label: string, target: string, files: string[], errors: string[]): void {
  const archivePath = toArchivePath(target)
  if (target.includes('*')) {
    const matcher = wildcardToRegExp(archivePath)
    if (!files.some((file) => matcher.test(file))) {
      errors.push(`${label} 指向的通配路径 ${target} 在 tarball 里没有任何匹配文件`)
    }
    return
  }
  if (!files.includes(archivePath)) {
    errors.push(`${label} 指向的 ${archivePath} 不在 tarball 里`)
  }
}

/**
 * 递归遍历 exports 字段（可能是字符串、数组、条件对象、子路径对象），收集所有路径目标。
 *
 * exports 在 package.json 里有好几种写法，例如：
 *
 *   写法 1：字符串
 *     "exports": "./lib/index.js"
 *     → 收集到 { label: "exports", target: "./lib/index.js" }
 *
 *   写法 2：条件对象
 *     "exports": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" }
 *     → label 分别是 "exports.types"、"exports.default"
 *
 *   写法 3：子路径 + 条件对象（mini 里的常见写法）
 *     "exports": {
 *       ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
 *       "./client": { "types": "./lib/types/client/index.d.ts", "default": "./lib/client.js" },
 *       "./package.json": "./package.json"
 *     }
 *     → 收集结果类似：
 *       [
 *         { label: 'exports["."].types', target: './lib/types/index.d.ts' },
 *         { label: 'exports["."].default', target: './lib/index.js' },
 *         { label: 'exports["./client"].types', target: './lib/types/client/index.d.ts' },
 *         { label: 'exports["./client"].default', target: './lib/client.js' },
 *         { label: 'exports["./package.json"]', target: './package.json' },
 *       ]
 *
 * 递归三句话：
 *   看到字符串 → 收集起来；
 *   看到数组   → 每个元素继续递归；
 *   看到对象   → 每个键值继续递归（键以 "." 开头的是子路径，否则是条件名，只影响 label 写法）。
 *
 * 键名里可能包含 / 和 *，所以 label 用 JSON.stringify(key) 包成 ["..."] 方便看清。
 */
function collectExportTargets(value: unknown, label: string, targets: { label: string; target: string }[]): void {
  if (typeof value === 'string') {
    targets.push({ label, target: value })
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectExportTargets(item, `${label}[${index}]`, targets))
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const childLabel = key.startsWith('.') ? `${label}[${JSON.stringify(key)}]` : `${label}.${key}`
      collectExportTargets(child, childLabel, targets)
    }
  }
}

/**
 * 递归查找 package.json 里还残留的 workspace: 协议字符串。
 *
 * 为什么只查字符串？
 *   workspace 协议总是以字符串形式出现在依赖字段里，例如：
 *     "dependencies": { "@dsh-mini/cordis": "workspace:~" }
 *   打包时 pnpm 应该把它改写成 "~0.1.0" 或 "0.1.0"；
 *   如果 tarball 里的 package.json 仍然有 "workspace:~"，别人 npm install 会失败。
 *
 * 返回值示例：
 *   ['dependencies.@dsh-mini/cordis = workspace:~']
 * 如果完全没有残留，返回空数组 []。
 *
 * flatMap 相当于「把每个子数组展开合并成一个大数组」：
 *   先递归得到每个字段的结果数组，再拼在一起。
 */
function findWorkspaceProtocol(value: unknown, label: string): string[] {
  if (typeof value === 'string') {
    return value.startsWith('workspace:') ? [`${label} = ${value}`] : []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findWorkspaceProtocol(item, `${label}[${index}]`))
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      findWorkspaceProtocol(child, label === '' ? key : `${label}.${key}`),
    )
  }
  return []
}

/**
 * 校验一个 tarball；返回发现的错误列表（空数组表示通过），同时返回包名/版本用于日志。
 *
 * 参数示例：
 *   tarball = "D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-cordis-0.1.0.tgz"
 *
 * 返回值示例（通过时）：
 *   { identity: "@dsh-mini/cordis@0.1.0", errors: [] }
 * 返回值示例（失败时）：
 *   {
 *     identity: "@dsh-mini/dsh@0.1.0",
 *     errors: ['main 指向的 package/lib/index.js 不在 tarball 里', ...],
 *   }
 *
 * 这个函数只负责「收集问题」，不打印也不退出；是否打印/失败由 main() 处理。
 */
function verifyTarball(tarball: string): { identity: string; errors: string[] } {
  const errors: string[] = []
  // 列出 tarball 里的所有文件；后面检查入口文件是否存在都靠这个数组
  const files = tarballFiles(tarball)
  // 读取 tarball 里的 package.json；注意这是 pnpm 改写后的版本（workspace 协议已改写）
  const manifest = packedManifest(tarball)
  const name = typeof manifest.name === 'string' ? manifest.name : '(缺少 name)'
  const version = typeof manifest.version === 'string' ? manifest.version : '(缺少 version)'
  const identity = `${name}@${version}` // 例如 "@dsh-mini/cordis@0.1.0"，用于日志显示

  // ── 1) 基本字段 ────────────────────────────────────────────────────────
  // 例：name 缺失、version 缺失、license 不是 MIT，都会往 errors 里追加一条
  if (typeof manifest.name !== 'string' || manifest.name === '') errors.push('package.json 缺少 name')
  if (typeof manifest.version !== 'string' || manifest.version === '') errors.push('package.json 缺少 version')
  if (manifest.license !== 'MIT') {
    errors.push(`package.json 的 license 应为 "MIT"，实际是 ${JSON.stringify(manifest.license)}`)
  }

  // ── 2) 必备文件：package.json、README.md、LICENSE ──────────────────────
  // files 里的路径都带 package/ 前缀，例如 'package/README.md'
  if (!files.includes('package/package.json')) errors.push('tarball 里没有 package/package.json')
  if (!files.includes('package/README.md')) errors.push('tarball 里没有 package/README.md')
  if (!files.includes('package/LICENSE')) errors.push('tarball 里没有 package/LICENSE')

  // ── 3) main / types / bin / exports 指向的文件必须存在 ─────────────────
  // main 例：packages/host/webserver/package.json 的 main = "lib/index.js"
  //         → 检查 files 里有没有 "package/lib/index.js"
  if (manifest.main !== undefined) {
    if (typeof manifest.main !== 'string') errors.push('main 不是字符串')
    else checkTarget('main', manifest.main, files, errors)
  }

  // types 例：packages/host/webserver/package.json 的 types = "./lib/types/index.d.ts"
  //         → 检查 files 里有没有 "package/lib/types/index.d.ts"
  if (manifest.types !== undefined) {
    if (typeof manifest.types !== 'string') errors.push('types 不是字符串')
    else checkTarget('types', manifest.types, files, errors)
  }

  // bin 有两种写法：
  //   字符串："bin": "./lib/bin.js"（只有一个命令）
  //   对象  ："bin": { "dsh-mini": "lib/bin.js" }（命令名 → 文件路径）
  // 例：mini 的 apps/cli/package.json 里写的是 "bin": { "dsh-mini": "lib/bin.js" }，
  //     这里会检查 tarball 里确实存在 "package/lib/bin.js"。
  if (manifest.bin !== undefined) {
    if (typeof manifest.bin === 'string') {
      checkTarget('bin', manifest.bin, files, errors)
    } else if (manifest.bin !== null && typeof manifest.bin === 'object') {
      for (const [command, target] of Object.entries(manifest.bin)) {
        if (typeof target !== 'string') errors.push(`bin.${command} 不是字符串`)
        else checkTarget(`bin.${command}`, target, files, errors)
      }
    } else {
      errors.push('bin 不是字符串或对象')
    }
  }

  // exports 结构最复杂，先用 collectExportTargets 把所有路径目标摊平成数组，再逐个检查：
  //   例：targets = [
  //     { label: 'exports["."].default', target: './lib/index.js' },
  //     { label: 'exports["./src/*"]', target: './src/*' },
  //     ...
  //   ]
  // Node.js 规定 exports 里的目标路径必须以 "./" 开头，所以先检查开头；
  // 不是 "./" 开头的（例如 "lib/index.js"）直接记错误，不再去查文件。
  if (manifest.exports !== undefined) {
    const targets: { label: string; target: string }[] = []
    collectExportTargets(manifest.exports, 'exports', targets)
    for (const { label, target } of targets) {
      if (!target.startsWith('./')) {
        errors.push(`${label} 的目标 ${JSON.stringify(target)} 必须以 "./" 开头`)
      } else {
        checkTarget(label, target, files, errors)
      }
    }
  }

  // ── 4) workspace 协议必须已经在打包时被改写 ─────────────────────────────
  // 例：如果 tarball 的 dependencies 里还是 "@dsh-mini/cordis": "workspace:~"，
  //     workspaceLeft 会是 ['dependencies.@dsh-mini/cordis = workspace:~']，记成错误。
  const workspaceLeft = findWorkspaceProtocol(manifest, '')
  for (const item of workspaceLeft) {
    errors.push(`package.json 里还残留 workspace 协议：${item}`)
  }

  // ── 5) 不应该打进包里的东西 ─────────────────────────────────────────────
  // 例：
  //   'package/node_modules/foo/index.js' → 错误
  //   'package/lib/tsconfig.tsbuildinfo'  → 错误
  for (const file of files) {
    if (file.includes('node_modules/')) errors.push(`tarball 里不应包含 node_modules：${file}`)
    if (file.endsWith('.tsbuildinfo')) errors.push(`tarball 里不应包含 *.tsbuildinfo：${file}`)
  }

  return { identity, errors }
}

/**
 * 主流程：找到 dist/npm 里的每个 .tgz，逐个校验并打印结果。
 *
 * 输出示例（全部通过）：
 *   [verify:packs] OK   dsh-mini-cordis-0.1.0.tgz  (@dsh-mini/cordis@0.1.0)
 *   [verify:packs] OK   dsh-mini-dsh-0.1.0.tgz  (@dsh-mini/dsh@0.1.0)
 *   ...
 *   [verify:packs] 全部通过：共检查 19 个 tarball
 *
 * 输出示例（有失败）：
 *   [verify:packs] FAIL dsh-mini-dsh-0.1.0.tgz  (@dsh-mini/dsh@0.1.0)
 *       - main 指向的 package/lib/index.js 不在 tarball 里
 *   [verify:packs] 失败：1/19 个 tarball 没通过检查
 */
function main(): void {
  // 情况 1：还没打包，dist/npm 目录不存在
  // 例：找不到打包目录 dist/npm，请先运行 pnpm run pack:all
  if (!existsSync(packsDir)) {
    console.error(`[verify:packs] 找不到打包目录 ${relative(rootDir, packsDir).replaceAll('\\', '/')}，请先运行 pnpm run pack:all`)
    process.exitCode = 1
    return
  }

  // 列出 dist/npm 里的所有 .tgz，按字母排序后拼成完整路径数组，例如：
  //   [
  //     "D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-cordis-0.1.0.tgz",
  //     "D:\\source\\dsh-mini\\dist\\npm\\dsh-mini-dsh-0.1.0.tgz",
  //     ...
  //   ]
  const tarballs = readdirSync(packsDir)
    .filter((name) => name.endsWith('.tgz'))
    .sort()
    .map((name) => join(packsDir, name))

  // 情况 2：目录存在但是空的（例如 pack:all 没跑完就被中断）
  if (tarballs.length === 0) {
    console.error('[verify:packs] 打包目录里没有 .tgz 文件，请先运行 pnpm run pack:all')
    process.exitCode = 1
    return
  }

  // failed 记录有多少个 tarball 没通过；最后用来决定退出码
  let failed = 0
  for (const tarball of tarballs) {
    try {
      const { identity, errors } = verifyTarball(tarball)
      if (errors.length === 0) {
        // 通过：只打印一行 OK
        console.log(`[verify:packs] OK   ${basename(tarball)}  (${identity})`)
      } else {
        // 有业务错误：打印 FAIL，再逐条打印具体原因，例如：
        //   - package.json 的 license 应为 "MIT"，实际是 undefined
        failed += 1
        console.error(`[verify:packs] FAIL ${basename(tarball)}  (${identity})`)
        for (const error of errors) console.error(`    - ${error}`)
      }
    } catch (error) {
      // 读取 tarball 本身就失败（例如 tar 报错、package.json 不是合法 JSON）
      // 这种情况也要算失败，并继续检查下一个 tarball
      failed += 1
      console.error(`[verify:packs] FAIL ${basename(tarball)}`)
      console.error(`    - 读取 tarball 失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  if (failed > 0) {
    console.error(`[verify:packs] 失败：${failed}/${tarballs.length} 个 tarball 没通过检查`)
    process.exitCode = 1 // 退出码非 0，终端 / CI 会认为命令失败
  } else {
    console.log(`[verify:packs] 全部通过：共检查 ${tarballs.length} 个 tarball`)
  }
}

main()
