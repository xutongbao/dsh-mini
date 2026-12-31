/**
 * 命令行入口：`pnpm dsh-mini <子命令>`。
 *
 * 目前只有一个子命令 `plugin`，用来管理 profile 里的第三方插件：
 *
 *   pnpm dsh-mini plugin --profile web add <包名或本地目录>
 *   pnpm dsh-mini plugin --profile web remove <包名>
 *
 * 参数顺序对齐 DSH：--profile 必须写在 add / remove 前面。
 * 其余参数原样转发给 pnpm，在 profiles/<profile>/ 目录里执行（具体见 plugin.ts）。
 *
 * 这个文件不直接操作 pnpm，也不读写插件配置，它只做三件事：
 *   1. 看用户敲的命令是不是 `plugin`；
 *   2. 解析并检查 `--profile` 参数；
 *   3. 把剩下的参数交给 plugin.ts 的 runPluginCommand()。
 *
 * 举个完整的真实例子：
 *   用户执行：
 *     pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
 *
 *   Node 运行这个文件时，process.argv 大概是：
 *     [
 *       "D:\\Program Files\\nodejs\\node.exe",           // process.argv[0]：node 程序本身
 *       "D:\\source\\dsh-mini\\apps\\cli\\src\\cli.ts",    // process.argv[1]：当前脚本路径
 *       "plugin",                                       // process.argv[2]：子命令
 *       "--profile",                                    // process.argv[3]
 *       "web",                                          // process.argv[4]
 *       "add",                                          // process.argv[5]
 *       "./examples/third-party-panel"                  // process.argv[6]
 *     ]
 *
 *   所以代码里用 process.argv.slice(2) 只取用户真正输入的参数：
 *     ["plugin", "--profile", "web", "add", "./examples/third-party-panel"]
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPluginCommand } from './plugin.ts'

// 当前文件是 apps/cli/src/cli.ts，向上三级是项目根目录 dsh-mini（和 main.ts 一样）：
//   D:\source\dsh-mini\apps\cli\src
//   → 上一级 cli → 再上一级 apps → 再上一级 dsh-mini
// 例：import.meta.url = "file:///D:/source/dsh-mini/apps/cli/src/cli.ts"
//     fileURLToPath(...) = "D:\source\dsh-mini\apps\cli\src\cli.ts"
//     dirname(...)       = "D:\source\dsh-mini\apps\cli\src"
//     resolve(...)       = "D:\source\dsh-mini"
// 后面 plugin.ts 会用这个根目录去找 profiles/web 和 bundles/*。
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// 出错时打印给用户看的用法说明。
// 例：用户乱输成 `pnpm dsh-mini foo` 时，终端会打印下面这段文字。
const usage = `用法：
  pnpm dsh-mini plugin --profile <名字> <pnpm 参数...>

例子：
  pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
  pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel`

/**
 * 解析 --profile 之后得到的结果。
 *
 * 真实例子（输入："--profile web add dsh-mini-example-panel"）：
 *   {
 *     profile: "web",                              // profiles/ 下的文件夹名字
 *     pnpmArgs: ["add", "dsh-mini-example-panel"]  // 原样交给 pnpm 的参数
 *   }
 */
interface ParsedArgs {
  /** profile 名字，例如 "web"；用户没写 --profile 时是 undefined */
  profile?: string
  /** 剩下的参数，例如 ["add", "dsh-mini-example-panel"] 或 ["remove", "dsh-mini-example-panel"] */
  pnpmArgs: string[]
}

/**
 * 解析 --profile（支持 --profile web 和 --profile=web 两种写法），剩下的参数交给 pnpm。
 *
 * 参数 args 是去掉 `plugin` 子命令之后的数组。
 * 真实例子 1（用空格分开）：
 *   args  = ["--profile", "web", "add", "./examples/third-party-panel"]
 *   返回  = { profile: "web", pnpmArgs: ["add", "./examples/third-party-panel"] }
 *
 * 真实例子 2（用等号连起来）：
 *   args  = ["--profile=web", "remove", "dsh-mini-example-panel"]
 *   返回  = { profile: "web", pnpmArgs: ["remove", "dsh-mini-example-panel"] }
 *
 * 真实例子 3（没写 --profile）：
 *   args  = ["add", "dsh-mini-example-panel"]
 *   返回  = { profile: undefined, pnpmArgs: ["add", "dsh-mini-example-panel"] }
 *   后面 main() 会检查缺少 profile 并报错。
 *
 * 真实例子 4（写错参数）：
 *   args  = ["--profile"]
 *   返回前会抛出错误："--profile 后面需要写 profile 名字，例如 --profile web"
 *
 * 解析规则（和 DSH 一样，--profile 必须写在 add / remove 前面）：
 *   - 只从左边开始看，遇到第一个不是 --profile 的参数就停下；
 *   - 从那个参数开始的全部内容都当成 pnpm 参数，不再解析。
 */
function parseProfileArgs(args: string[]): ParsedArgs {
  let profile: string | undefined
  let index = 0

  // 从 args[0] 开始，一个一个检查参数
  while (index < args.length) {
    const arg = args[index]!
    // 写法一：--profile web（名字写在下一个位置）
    if (arg === '--profile') {
      const value = args[index + 1]
      // value 不存在，或者以 "-" 开头（例如用户写了 --profile --profile=web），
      // 都认为没有正确提供 profile 名字
      if (!value || value.startsWith('-')) {
        throw new Error('--profile 后面需要写 profile 名字，例如 --profile web')
      }
      profile = value
      // 消耗掉 --profile 和它后面的名字两个位置，跳到再下一个参数
      index += 2
      continue
    }
    // 写法二：--profile=web（名字和 --profile 连在一起）
    if (arg.startsWith('--profile=')) {
      // '--profile='.length 是 10，slice(10) 得到等号后面的部分 "web"
      profile = arg.slice('--profile='.length)
      if (!profile) throw new Error('--profile 后面需要写 profile 名字，例如 --profile=web')
      // 只消耗当前这一个位置
      index += 1
      continue
    }
    // 遇到第一个不是 --profile 的参数（例如 add / remove），后面全部属于 pnpm
    // 例：args = ["--profile", "web", "add", "--profile", "other"]
    // 解析到 "add" 就停，pnpmArgs = ["add", "--profile", "other"]
    break
  }

  // args.slice(index) 取出从 index 到末尾的所有参数
  // 例：index = 2，args = ["--profile", "web", "add", "xxx"]
  //     slice(2) = ["add", "xxx"]
  return { profile, pnpmArgs: args.slice(index) }
}

/**
 * profile 名字只允许普通文件夹名，避免 ../ 跳出 profiles 目录。
 *
 * 例：
 *   isValidProfileName("web")           → true
 *   isValidProfileName("my-profile")    → true
 *   isValidProfileName("")              → false（空名字）
 *   isValidProfileName("../other")      → false（含 "/" 或 "\\"，可能跳出 profiles 目录）
 *   isValidProfileName("node_modules")  → false（不能把 node_modules 当 profile）
 *   isValidProfileName(".") / ("..")    → false
 */
function isValidProfileName(name: string): boolean {
  return name !== '' && !name.includes('/') && !name.includes('\\')
    && name !== '.' && name !== '..' && name !== 'node_modules'
}

/**
 * 程序主流程，返回退出码（0 表示成功，非 0 表示失败）。
 *
 * 举例：完整命令
 *   pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
 * 会依次走到下面这些分支：
 *   args             = ["plugin", "--profile", "web", "add", "./examples/third-party-panel"]
 *   command          = "plugin"
 *   rest             = ["--profile", "web", "add", "./examples/third-party-panel"]
 *   parsed           = { profile: "web", pnpmArgs: ["add", "./examples/third-party-panel"] }
 *   最后调用 runPluginCommand("web", ["add", "./examples/third-party-panel"], "D:\\source\\dsh-mini")
 *   返回它的退出码（例如 0 成功，1 失败）。
 */
function main(): number {
  // process.argv 的前两项是 node 路径和脚本路径，从第 3 项开始才是用户输入
  // 例：["plugin", "--profile", "web", "add", "./examples/third-party-panel"]
  const args = process.argv.slice(2)
  // 第一项是子命令，剩下的放进 rest
  // 例：command = "plugin"，rest = ["--profile", "web", "add", "./examples/third-party-panel"]
  const [command, ...rest] = args

  // 目前只支持 plugin 子命令；
  // 例：用户敲了 `pnpm dsh-mini help` 或 `pnpm dsh-mini`，command 不是 "plugin"，打印用法并返回失败退出码 1
  if (command !== 'plugin') {
    console.error(usage)
    return 1
  }

  // 解析 --profile 和后面的参数
  // 例：rest = ["--profile", "web", "add", "dsh-mini-example-panel"]
  //     parsed = { profile: "web", pnpmArgs: ["add", "dsh-mini-example-panel"] }
  let parsed: ParsedArgs
  try {
    parsed = parseProfileArgs(rest)
  } catch (error) {
    // 例：rest = ["--profile"]
    // parseProfileArgs 会抛错，这里接住并打印错误信息和用法，返回 1
    console.error(`[cli] ${error instanceof Error ? error.message : String(error)}`)
    console.error(usage)
    return 1
  }

  // 例：用户敲 `pnpm dsh-mini plugin add dsh-mini-example-panel`，没写 --profile
  // parsed.profile 是 undefined，这里报错并返回 1
  if (!parsed.profile) {
    console.error('[cli] 缺少 --profile 参数，例如 --profile web')
    console.error(usage)
    return 1
  }
  // 例：用户敲 `pnpm dsh-mini plugin --profile ../etc add xxx`，profile 名字不合法，返回 1
  if (!isValidProfileName(parsed.profile)) {
    console.error(`[cli] profile 名字不合法：${JSON.stringify(parsed.profile)}`)
    return 1
  }
  // 例：只写了 `pnpm dsh-mini plugin --profile web`，后面没有 add / remove，返回 1
  if (parsed.pnpmArgs.length === 0) {
    console.error('[cli] 缺少 pnpm 参数，例如 add <包名> 或 remove <包名>')
    console.error(usage)
    return 1
  }

  // 把校验过的参数交给 plugin.ts：
  //   parsed.profile   例："web"
  //   parsed.pnpmArgs  例：["add", "./examples/third-party-panel"]
  //   rootDir          例："D:\\source\\dsh-mini"
  // 返回值是 pnpm 命令的退出码：0 成功，非 0 失败
  return runPluginCommand(parsed.profile, parsed.pnpmArgs, rootDir)
}

// 直接运行这个文件时，调用 main()，并把返回值设置成 Node 进程的退出码。
// 这样外部（例如 pnpm run 或 CI）能知道命令成功还是失败：
//   退出码 0 → 成功
//   退出码 1 → 参数错误或 pnpm 命令失败
// 例：pnpm dsh-mini plugin --profile web add ./examples/third-party-panel 成功时 main() 返回 0，
//     process.exitCode = 0，终端命令正常结束。
process.exitCode = main()
