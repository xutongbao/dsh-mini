/**
 * ============================================================================
 * 打包全部 npm tarball：pnpm run pack:all
 * ============================================================================
 *
 * 对应 DSH 的 scripts/release/pack.ts（精简版）：把仓库里所有要发布的包
 * 用 `pnpm pack` 打成 `.tgz` 文件，统一放到仓库根目录的 `dist/npm/`。
 *
 * 它只「打包到本地磁盘」，不会上传到 npm。真正上传要单独执行 npm publish，
 * 且必须人工确认。
 *
 * 打包前请先构建：
 *   pnpm run build
 *   pnpm run pack:all
 *   pnpm run verify:packs
 *
 * 这个脚本的整体流程（从上到下读 main() 即可对应）：
 *   1. 检查构建产物是否齐全（没运行 build 时提前报错）；
 *   2. 清空并重新创建输出目录 dist/npm/；
 *   3. 调用 pnpm pack 打包所有 workspace 包；
 *   4. 单独打包不在 workspace 里的示例包 examples/third-party-panel；
 *   5. 核对每个包都生成了对应的 .tgz，打印文件清单。
 *
 * 会打包哪些包？
 *   1. 所有 workspace 包（pnpm-workspace.yaml 里的 18 个包）：
 *        apps/cli、apps/web、vendor/cordis、bundles/ 下的组合包、packages/ 下的所有插件包
 *   2. 第三方插件示例 examples/third-party-panel（不在 workspace 里，单独 pack）
 *
 * 为什么打包前要先清空 dist/npm？
 *   如果不清空，上一次打出来的旧版本 tarball 会和新 tarball 混在一起，
 *   verify:packs 也会误检查旧文件。
 *
 * 输出示例（dist/npm/ 里）：
 *   dsh-mini-cordis-0.1.0.tgz
 *   dsh-mini-dsh-0.1.0.tgz
 *   dsh-mini-dsh-client-ui-slots-0.1.0.tgz
 *   dsh-mini-example-panel-0.1.0.tgz
 *   ...
 *
 * 注意：pnpm pack 会自动把 package.json 里的 "workspace:*" / "workspace:~"
 * 改写成真实版本号（例如 "0.1.0" 或 "~0.1.0"），所以 tarball 可以直接给 npm 安装。
 */

// ── 导入 Node.js 内置模块和项目脚本 ──────────────────────────────────────
//
// spawnSync：同步启动一个外部命令（这里是 pnpm），等它执行完再继续往下走。
//   返回对象里常用字段：
//     result.error  → 启动失败时的错误（例如电脑没装 pnpm）
//     result.status → 命令退出码，0 表示成功，1 之类的表示失败
//
// existsSync：检查某个文件/目录是否存在，例如 existsSync('D:\\source\\dsh-mini\\apps\\cli\\lib\\bin.js')
// mkdirSync ：创建目录，{ recursive: true } 表示父目录不存在也一起创建
// readFileSync：同步读取文本文件，例如读取 package.json 的内容
// readdirSync：同步列出目录里有哪些文件名，例如读取 dist/npm 里生成了哪些 .tgz
// rmSync    ：删除文件或目录，{ recursive: true, force: true } 表示目录里的内容一起删、目录不存在也不报错
//
// join     ：拼接路径，例如 join('D:\\source\\dsh-mini', 'dist', 'npm')

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
// 同目录下的 scripts/workspace-packages.ts：
//   rootDir → 仓库根目录，例如 "D:\\source\\dsh-mini"
//   collectWorkspacePackageDirs() → 找出所有 workspace 包目录，返回值示例：
//     [
//       { dir: 'D:\\source\\dsh-mini\\apps\\cli', relativeDir: 'apps/cli', manifestPath: 'D:\\source\\dsh-mini\\apps\\cli\\package.json' },
//       { dir: 'D:\\source\\dsh-mini\\packages\\client\\ui-slots', relativeDir: 'packages/client/ui-slots', manifestPath: '...' },
//       ...
//     ]
import { collectWorkspacePackageDirs, rootDir } from './workspace-packages.ts'

// ── 常量与类型 ────────────────────────────────────────────────────────────

/** 打包输出目录：仓库根目录下的 dist/npm
 *  在 D:\source\dsh-mini 仓库里，它的实际值是：
 *    outputDir = "D:\\source\\dsh-mini\\dist\\npm"
 */
const outputDir = join(rootDir, 'dist', 'npm')

/** 不在 workspace 里、但也要一起打包的示例包目录
 *  实际值示例：
 *    extraPackageDirs = ["D:\\source\\dsh-mini\\examples\\third-party-panel"]
 *  为什么单独列出来？
 *    pnpm-workspace.yaml 只包含 packages、apps、vendor、bundles，
 *    examples/third-party-panel 不在其中，所以不能靠 pnpm --recursive 一起打包，
 *    只能在它自己的目录里执行一次 pnpm pack。
 */
const extraPackageDirs = [join(rootDir, 'examples', 'third-party-panel')]

/**
 * 脚本关心的 package.json 字段（只写用到的一部分）：
 *   例：packages/boot/app-boot/package.json
 *   {
 *     "name": "@dsh-mini/dsh-app-boot",
 *     "version": "0.1.0",
 *     "main": "lib/index.js"
 *   }
 */
interface PackageManifest {
  name?: string
  version?: string
  main?: string
}

/**
 * 读取某个 package.json 并解析成对象。
 *
 * 参数示例：
 *   file = "D:\\source\\dsh-mini\\packages\\boot\\app-boot\\package.json"
 * 返回示例：
 *   { name: "@dsh-mini/dsh-app-boot", version: "0.1.0", main: "lib/index.js", ... }
 *
 * readFileSync(file, 'utf8') 把文件读成字符串；JSON.parse 把 JSON 字符串转成 JS 对象。
 * as PackageManifest 是 TypeScript 的类型断言，只影响类型检查，运行时不做任何转换。
 */
function readManifest(file: string): PackageManifest {
  return JSON.parse(readFileSync(file, 'utf8')) as PackageManifest
}

/**
 * Windows 命令行参数里有空格或特殊字符时加双引号（和 apps/cli/src/plugin.ts 的规则一致）。
 *
 * 为什么需要这个函数？
 *   Windows 上 pnpm 实际是 pnpm.cmd，要通过 cmd 执行；如果把参数拼成一行命令字符串，
 *   路径里有空格却不加引号，cmd 会把一个路径拆成两个参数。
 *
 * 参数示例：
 *   quoteWindowsArg("--filter=./apps/cli")
 *     → "--filter=./apps/cli"（只有安全字符，原样返回）
 *   quoteWindowsArg("D:\\work\\my project\\dist\\npm")
 *     → "\"D:\\work\\my project\\dist\\npm\""（含空格，前后加双引号）
 *
 * 正则 ^[A-Za-z0-9@._:/\\~+=-]+$ 表示「整个字符串只由这些安全字符组成」；
 * 不满足时就用双引号包起来，并把里面已有的双引号转义。
 */
function quoteWindowsArg(arg: string): string {
  return /^[A-Za-z0-9@._:/\\~+=-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`
}

/**
 * 在指定目录里执行 pnpm 命令；失败时抛出错误（由文件末尾的 try/catch 统一打印）。
 *
 * 参数示例（打包 workspace 包时）：
 *   args = [
 *     'pack',
 *     '--recursive',
 *     '--workspace-concurrency=1',
 *     '--filter=./apps/cli',
 *     '--filter=./apps/web',
 *     ...
 *     '--pack-destination',
 *     'D:\\source\\dsh-mini\\dist\\npm',
 *   ]
 *   cwd = "D:\\source\\dsh-mini"
 *
 * 在 Windows 上会拼成一条命令交给 cmd 执行，大致是：
 *   pnpm pack --recursive --workspace-concurrency=1 --filter=./apps/cli ... --pack-destination D:\source\dsh-mini\dist\npm
 *
 * 在 macOS / Linux 上 pnpm 是普通可执行文件，直接把 args 数组原样传给 spawnSync 即可。
 *
 * stdio: 'inherit' 表示 pnpm 的输出（每个包的 Tarball Contents 等）直接显示在当前终端里，
 * 而不是被脚本悄悄藏起来。
 *
 * spawnSync 的返回值：
 *   result.error  → 启动进程本身失败时的错误（例如找不到 pnpm）
 *   result.status → 子进程退出码，0 表示成功
 */
function runPnpm(args: string[], cwd: string): void {
  const result = process.platform === 'win32'
    ? spawnSync(`pnpm ${args.map(quoteWindowsArg).join(' ')}`, {
        cwd,
        stdio: 'inherit',
        shell: true,
      })
    : spawnSync('pnpm', args, {
        cwd,
        stdio: 'inherit',
      })

  // 情况 1：根本没启动起来（例如电脑上没装 pnpm）
  // 例：result.error = Error: spawnSync pnpm ENOENT
  if (result.error) {
    throw new Error(`启动 pnpm 失败：${result.error.message}（请确认 pnpm 已在 PATH 上）`)
  }
  // 情况 2：pnpm 运行了，但执行失败
  // 例：某个包打包出错，result.status = 1；为 null（被信号终止）时用 ?? 1 兜底
  if (result.status !== 0) {
    throw new Error(`pnpm ${args.join(' ')} 执行失败，退出码 ${result.status ?? 1}`)
  }
}

/**
 * 打包前检查构建产物是否存在，没构建时给出明确提示，而不是打出缺文件的 tarball。
 *
 * 检查规则：
 *   1. 如果 package.json 写了 main，就检查 main 指向的文件存在：
 *        例：packages/boot/app-boot/package.json 的 main 是 "lib/index.js"
 *            → 检查 D:\source\dsh-mini\packages\boot\app-boot\lib\index.js 是否存在
 *   2. apps/web 没有 main 字段，但 Vite 构建产物必须有：
 *        apps/web/dist/index.html
 *   3. packages/client/web 只生成类型声明（没有 JS 主入口），要检查：
 *        packages/client/web/lib/types/services.d.ts
 *
 * 例：只运行了 pnpm run typecheck、没运行 pnpm run build 时，
 *     packages/boot/app-boot/lib/index.js 不存在，这里会抛出：
 *       "缺少构建产物 packages\boot\app-boot\lib\index.js，请先运行 pnpm run build"
 */
function checkBuildOutputs(): void {
  for (const pkg of collectWorkspacePackageDirs()) {
    // pkg 示例：
    //   { dir: "D:\\source\\dsh-mini\\apps\\cli", relativeDir: "apps/cli", manifestPath: ".../package.json" }
    const manifest = readManifest(pkg.manifestPath)

    if (typeof manifest.main === 'string') {
      // join 会把相对路径 "lib/index.js" 拼到包目录后面：
      //   join("D:\\source\\dsh-mini\\packages\\boot\\app-boot", "lib/index.js")
      //   → "D:\\source\\dsh-mini\\packages\\boot\\app-boot\\lib\\index.js"
      const mainFile = join(pkg.dir, manifest.main)
      if (!existsSync(mainFile)) {
        // relative(rootDir, mainFile) 用来在报错里显示干净一点的相对路径：
        //   relative("D:\\source\\dsh-mini", "D:\\source\\dsh-mini\\packages\\boot\\app-boot\\lib\\index.js")
        //   → "packages\\boot\\app-boot\\lib\\index.js"
        throw new Error(`缺少构建产物 ${relative(rootDir, mainFile)}，请先运行 pnpm run build`)
      }
    }

    // apps/web 的产物由 Vite 输出到 dist/index.html，没有 main 字段可检查
    if (pkg.relativeDir === 'apps/web' && !existsSync(join(pkg.dir, 'dist', 'index.html'))) {
      throw new Error('缺少网页外壳构建产物 apps/web/dist/index.html，请先运行 pnpm run build')
    }

    // packages/client/web 只有类型声明（services.ts 没有运行时代码），没有 main 字段
    if (pkg.relativeDir === 'packages/client/web' && !existsSync(join(pkg.dir, 'lib', 'types', 'services.d.ts'))) {
      throw new Error('缺少类型产物 packages/client/web/lib/types/services.d.ts，请先运行 pnpm run build')
    }
  }
}

/**
 * 把包名转成 pnpm pack 生成的文件名前缀。
 *
 * pnpm pack 生成 tarball 的命名规则：
 *   包名里的 "@scope/" 去掉 @ 并把 / 换成 -，后面拼上 "-版本号.tgz"
 *
 * 例子：
 *   '@dsh-mini/cordis'           → 'dsh-mini-cordis'
 *       slice(1) 去掉开头的 @：'dsh-mini/cordis'
 *       replace('/', '-') 把第一个 / 换成 -：'dsh-mini-cordis'
 *   '@dsh-mini/dsh'              → 'dsh-mini-dsh'
 *   'dsh-mini-example-panel'     → 'dsh-mini-example-panel'（没有 @scope，原样返回）
 *
 * 拼上版本号后就是真实文件名：
 *   '@dsh-mini/cordis' + '0.1.0' → 'dsh-mini-cordis-0.1.0.tgz'
 */
function tarballBaseName(packageName: string): string {
  return packageName.startsWith('@') ? packageName.slice(1).replace('/', '-') : packageName
}

/**
 * 主流程：检查 → 清空输出目录 → 打包 workspace 包 → 打包示例包 → 核对文件 → 打印结果。
 * 不传任何命令行参数，直接使用仓库根目录和固定的 dist/npm 输出目录。
 */
function main(): void {
  // ── 第 1 步：检查构建产物 ──────────────────────────────────────────────
  // 如果还没 build，后面虽然也能打出 tarball，但里面会缺 lib/index.js 等文件，
  // 所以这里提前失败并提示先运行 pnpm run build。
  checkBuildOutputs()

  // ── 第 2 步：清空并重新创建输出目录 ────────────────────────────────────
  // rmSync(outputDir, { recursive: true, force: true })：
  //   例：删除整个 D:\source\dsh-mini\dist\npm 目录（里面上次生成的旧 .tgz 一起删掉）
  //   recursive: true  目录非空时也能删
  //   force: true      目录本来不存在也不报错
  // mkdirSync(outputDir, { recursive: true })：
  //   例：重新创建 D:\source\dsh-mini\dist\npm（dist 父目录不存在也会一起创建）
  rmSync(outputDir, { recursive: true, force: true })
  mkdirSync(outputDir, { recursive: true })

  // 收集所有 workspace 包；示例（只列前几个）：
  //   [
  //     { dir: "...\\apps\\cli", relativeDir: "apps/cli", ... },
  //     { dir: "...\\apps\\web", relativeDir: "apps/web", ... },
  //     ...
  //   ]
  const workspacePackages = collectWorkspacePackageDirs()

  // ── 第 3 步：一次性打包所有 workspace 包 ───────────────────────────────
  // 拼出来的 packArgs 示例：
  //   [
  //     'pack',
  //     '--recursive',
  //     '--workspace-concurrency=1',
  //     '--filter=./apps/cli',
  //     '--filter=./apps/web',
  //     '--filter=./bundles/base',
  //     ...
  //     '--pack-destination',
  //     'D:\\source\\dsh-mini\\dist\\npm',
  //   ]
  //
  // 每个参数的意思：
  //   pack                      执行打包（只生成本地 .tgz，不会上传）
  //   --recursive               告诉 pnpm 这是对多个 workspace 包的递归操作
  //   --workspace-concurrency=1 一次只打包一个包，输出日志不会互相穿插，结果更稳定
  //   --filter=./<目录>         只打包指定目录的包；逐包列出可以避免把私有根目录也当成包打进去
  //   --pack-destination <目录>  所有生成的 .tgz 都放到这个目录（这里是 dist/npm）
  const packArgs = [
    'pack',
    '--recursive',
    '--workspace-concurrency=1',
    ...workspacePackages.map((pkg) => `--filter=./${pkg.relativeDir}`),
    '--pack-destination',
    outputDir,
  ]
  // cwd 是仓库根目录，因为 --filter=./apps/cli 这样的相对路径是相对根目录 workspace 解析的
  runPnpm(packArgs, rootDir)

  // ── 第 4 步：单独打包不在 workspace 里的示例包 ─────────────────────────
  // 对每个示例目录执行：
  //   cwd  = "D:\\source\\dsh-mini\\examples\\third-party-panel"
  //   args = ['pack', '--pack-destination', 'D:\\source\\dsh-mini\\dist\\npm']
  // 因为示例包不在 pnpm-workspace.yaml 里，只能进入它自己的目录单独 pack。
  for (const dir of extraPackageDirs) {
    runPnpm(['pack', '--pack-destination', outputDir], dir)
  }

  // ── 第 5 步：核对每个包都产出了对应的 tarball ─────────────────────────
  // 为什么还要核对？pnpm 某个包失败或被过滤掉时可能不会明显报错，
  // 这里根据每个 package.json 的 name + version 算出「应该存在的文件名」，
  // 再和目录里实际生成的 .tgz 对比。
  //
  // 例子：
  //   manifest.name = "@dsh-mini/dsh-client-ui-slots", manifest.version = "0.1.0"
  //   → tarballBaseName(name) = "dsh-mini-dsh-client-ui-slots"
  //   → expected 里加入 "dsh-mini-dsh-client-ui-slots-0.1.0.tgz"
  const expected: string[] = []
  for (const pkg of [...workspacePackages.map((p) => p.manifestPath), ...extraPackageDirs.map((d) => join(d, 'package.json'))]) {
    const manifest = readManifest(pkg)
    if (!manifest.name || !manifest.version) {
      throw new Error(`${relative(rootDir, pkg)} 缺少 name 或 version`)
    }
    expected.push(`${tarballBaseName(manifest.name)}-${manifest.version}.tgz`)
  }

  // 列出 dist/npm 里的文件，只留下 .tgz，再按字母排序，得到：
  //   ["dsh-mini-cordis-0.1.0.tgz", "dsh-mini-dsh-0.1.0.tgz", "dsh-mini-dsh-app-boot-0.1.0.tgz", ...]
  const produced = readdirSync(outputDir).filter((name) => name.endsWith('.tgz')).sort()

  // 找出「应该存在、实际没生成」的文件
  // 例：expected 有 19 项，produced 少了 "dsh-mini-dsh-web-app-0.1.0.tgz"
  //     → missing = ["dsh-mini-dsh-web-app-0.1.0.tgz"]，直接报错
  const missing = expected.filter((name) => !produced.includes(name))
  if (missing.length > 0) {
    throw new Error(`pack:all 没有生成这些 tarball：${missing.join(', ')}`)
  }

  // 全部核对通过，打印结果：
  //   relative(rootDir, outputDir) 得到 "dist\\npm"，replaceAll 换成 "dist/npm"
  console.log(`[pack:all] 完成：${produced.length} 个 tarball 已生成到 ${relative(rootDir, outputDir).replaceAll('\\', '/')}/`)
  for (const name of produced) {
    console.log(`  - ${name}`)
  }
  console.log('[pack:all] 下一步可以运行 pnpm run verify:packs 检查 tarball 内容')
}

// ── 入口：调用 main()，捕获任何抛出的错误 ───────────────────────────────
// main() 里用 throw new Error(...) 抛错后，会在 catch 里统一打印：
//   [pack:all] 失败：缺少构建产物 ...，请先运行 pnpm run build
// 然后设置 process.exitCode = 1，让终端/CI 知道命令执行失败（退出码非 0）。
try {
  main()
} catch (error) {
  // error 的类型是 unknown：先判断它是不是 Error，是就取 message，否则转成字符串
  console.error(`[pack:all] 失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
