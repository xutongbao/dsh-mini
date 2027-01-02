#!/usr/bin/env node
/**
 * dsh-mini 统一命令行入口（对应 DSH 的 apps/cli/src/bin.ts 精简版）。
 *
 * 为什么只有一个统一的 bin.ts？
 * ----------------------------------------------------------------------------
 * 和 DSH 一样，mini 的命令行入口只有这一个文件：
 *   bin.ts 负责「看用户想做什么 → 调用对应函数」：
 *     dsh-mini --profile web        → profile-boot.ts 的 runProfile({ profile: "web" })
 *     dsh-mini web                  → 同上（简写）
 *     dsh-mini plugin --profile web add <包> → plugin.ts 的 runPluginCommand(...)
 *   参数解析拆到 args.ts，Host 启动拆到 profile-boot.ts。
 *
 * 三个关键点（和 DSH 的 bin.ts 一样）：
 *   1. 第一行 Shebang `#!/usr/bin/env node`：
 *        npm 安装这个包后，会在 node_modules/.bin 下生成名为 dsh-mini 的命令，
 *        指向构建后的 lib/bin.js。操作系统直接执行它时需要 Shebang 告诉系统「用 node 运行」。
 *   2. 导出 runCli() 函数：
 *        别的程序（桌面端、测试脚本）可以 import { runCli } from '@dsh-mini/dsh/bin'
 *        复用同一套命令行逻辑，而不是自己重新解析参数。
 *   3. 只有被直接执行时才自动运行：
 *        if (import.meta.main) { await runCli() }
 *        import.meta.main 为 true 表示「当前文件就是启动入口」；
 *        如果只是被别的文件 import，则只导出 runCli，不会自动执行。
 *
 * 运行方式（以及 `pnpm dsh-mini --profile web` 和 `pnpm run dev` 的区别）：
 * ----------------------------------------------------------------------------
 * 1. 只启动一次 Host（源码方式，不监听）：
 *      pnpm dsh-mini --profile web      （简写：pnpm dsh-mini web）
 *    根脚本实际执行：
 *      tsx apps/cli/src/bin.ts --profile web
 *    也就是用 tsx 直接运行当前源码、启动一次 Host。
 *    它不会自动构建，也不会监听文件变化：
 *      - 不会重新编译各插件的 lib/client.js 和网页外壳 apps/web/dist；
 *      - 不会自动重启 Host；
 *      - 改了 Host 源码需要手动停掉再重新执行；改了浏览器插件或网页外壳需要先重新构建
 *        （例如 pnpm run build）再刷新页面。
 *    所以它适合临时启动看效果、调试 Host 源码或验证命令行参数（--help / --version）。
 *    注意：浏览器页面依赖构建产物，运行前至少要完整构建过一次（pnpm run build 或 pnpm run dev），
 *    否则 apps/web/dist、各插件 lib/client.js 等文件可能还不存在。
 *
 * 2. 日常开发（一键构建 + 监听 + 自动重启）：
 *      pnpm run dev
 *    实际执行的是 tsx scripts/dev.ts：
 *      - 先做一次完整构建（浏览器插件 lib/client.js、Host lib/index.js、网页外壳 apps/web/dist）；
 *      - 再启动 tsc / tsdown / Vite 监听：改浏览器插件会自动重建 lib/client.js（并通过 client-hmr
 *        热替换，无需刷新整页）；改网页外壳会自动重建 apps/web/dist（刷新页面即可）；
 *      - Host 交给 nodemon 运行 `node --import tsx/esm apps/cli/src/bin.ts web`
 *        （内部同样进入本文件的 profile 模式），改 Host 源码后自动重启 Host。
 *    简单记：pnpm run dev = 构建 + 监听 + 自动重启；pnpm dsh-mini ... = 只运行一次 bin.ts。
 *
 * 3. 生产（先完整构建之后）：
 *      node apps/cli/lib/bin.js --profile web
 *    运行构建产物 lib/bin.js，不经过 tsx，Loader 按 node_modules 加载各包的 lib/index.js。
 *
 * process.argv 示例：
 *   执行 `pnpm dsh-mini plugin --profile web add ./examples/third-party-panel`
 *   时，bin.ts 里的 process.argv 大概是：
 *     [
 *       "D:\\Program Files\\nodejs\\node.exe",           // argv[0]：node 程序
 *       "D:\\source\\dsh-mini\\apps\\cli\\src\\bin.ts",  // argv[1]：当前脚本
 *       "plugin", "--profile", "web", "add", "./examples/third-party-panel"
 *     ]
 *   所以用 process.argv.slice(2) 只保留用户真正输入的参数。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCliArgs } from './args.ts'
import { runPluginCommand } from './plugin.ts'
import { runProfile } from './profile-boot.ts'

// 当前文件在 apps/cli/src/bin.ts（构建后在 apps/cli/lib/bin.js），
// 向上三级是仓库根目录：src（或 lib）→ cli → apps → dsh-mini。
// 例：import.meta.url = "file:///D:/source/dsh-mini/apps/cli/src/bin.ts"
//     fileURLToPath(...) = "D:\\source\\dsh-mini\\apps\\cli\\src\\bin.ts"
//     dirname(...)       = "D:\\source\\dsh-mini\\apps\\cli\\src"
//     resolve(..., '../../..') = "D:\\source\\dsh-mini"
// 注意：这个路径假设目前仍从仓库目录运行；等做 profile 家目录 / 安装锚点（后续批次）时再改造。
const defaultRootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/**
 * runCli() 的可选参数。
 * 主要给测试脚本或嵌入场景使用；命令行正常执行时全部使用默认值。
 *
 * 例子：
 *   runCli()                                              // 读 process.argv.slice(2)、仓库根目录
 *   runCli({ argv: ['web'] })                             // 测试：等价于执行 dsh-mini web
 *   runCli({ argv: ['--version'], rootDir: 'D:\\tmp' })   // 测试：指定参数和根目录
 */
export interface RunCliOptions {
  /** 命令行参数，默认 process.argv.slice(2)（去掉 node 路径和脚本路径） */
  argv?: readonly string[]
  /** 仓库根目录，默认从 bin.ts / bin.js 所在位置向上三级 */
  rootDir?: string
}

/**
 * 读取当前包版本号（package.json 的 version 字段），供 `--version` 打印。
 *
 * new URL('../package.json', import.meta.url) 的含义：
 *   import.meta.url 指向当前文件：
 *     - 源码：D:\source\dsh-mini\apps\cli\src\bin.ts
 *     - 构建：D:\source\dsh-mini\apps\cli\lib\bin.js
 *   两者都在 apps/cli/ 下面一层，所以 '../package.json' 都是 apps/cli/package.json。
 * 返回示例："0.1.0"
 */
function readCliVersion(): string {
  const manifestPath = fileURLToPath(new URL('../package.json', import.meta.url))
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: unknown }
  return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
}

/**
 * 执行一次完整的命令行调用：
 *   1. 用 args.ts 解析参数，得到 invocation；
 *   2. 按 invocation.mode 分派：
 *        exit    → 设置 process.exitCode（帮助/版本/参数错误已经由 args.ts 打印过）
 *        plugin  → 调用 runPluginCommand()，把返回的退出码设置到 process.exitCode
 *        profile → await runProfile()，启动 Host（函数会一直运行到按 Ctrl+C）
 *
 * 参数示例：
 *   runCli()  // 正常命令行
 *   runCli({ argv: ['plugin', '--profile', 'web', 'add', './examples/third-party-panel'] })
 *
 * 注意：
 *   - plugin 模式是同步执行 pnpm 并返回退出码，执行完就结束；
 *   - profile 模式会 await runProfile()，Host 启动后 Promise 才 resolve，
 *     但 HTTP 服务会让 Node 进程继续运行，直到 Ctrl+C。
 */
export async function runCli(options: RunCliOptions = {}): Promise<void> {
  const argv = options.argv ?? process.argv.slice(2)
  const rootDir = options.rootDir ?? defaultRootDir
  const version = readCliVersion()

  const invocation = parseCliArgs(argv, version)

  switch (invocation.mode) {
    case 'exit':
      // 例：--help、--version 时 exitCode = 0；参数写错时 exitCode = 1
      process.exitCode = invocation.exitCode
      return

    case 'plugin':
      // 例：invocation.profile = "web"
      //     invocation.args = ["add", "./examples/third-party-panel"]
      // runPluginCommand 会在 <home>/profiles/web 目录里执行 pnpm，返回 0 或非 0 的退出码
      process.exitCode = runPluginCommand(invocation.profile, invocation.args, rootDir)
      return

    case 'profile':
      // 例：invocation.profile = "web"、invocation.args = []
      // runProfile 会读取 <home>/profiles/web、加载所有 Host 插件并启动 HTTP 服务
      await runProfile({ profile: invocation.profile, args: invocation.args, rootDir })
      return
  }
}

// 只有这个文件被直接当作入口执行时才运行；
// 被别的文件 import（例如测试或未来桌面端）时只导出 runCli。
if (import.meta.main) {
  await runCli()
}
