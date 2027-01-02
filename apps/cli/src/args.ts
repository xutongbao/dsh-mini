/**
 * 命令行参数解析（对应 DSH 的 apps/cli/src/args.ts）。
 *
 * 一句话概括：
 *   把终端里用户敲的参数（argv）交给 commander 解析，再整理成 bin.ts 能看懂的三种意图：
 *     profile → 启动 Host
 *     plugin  → 管理插件（转发给 pnpm）
 *     exit    → 不干别的，只设置退出码（例如打印了帮助/版本，或参数写错）
 *
 * 这个文件不启动 Host，也不执行 pnpm；它只负责「看懂用户想干什么」。
 *
 * ============================================================================
 * 跟着两个真实例子走一遍，就能看懂整个文件
 * ============================================================================
 * 例 1：执行 `pnpm dsh-mini web`
 *   argv = ["web"]
 *   ① parseCliArgs 看到第一个词不是 "-" 开头、也不是 "plugin"，
 *      就把它当成 profile 名字的简写，展开成 ["--profile", "web"]
 *   ② program.parse(...) 让 commander 解析：
 *        --profile 是选项 → options.profile = "web"
 *        没有其他参数   → args = []
 *   ③ commander 调用主命令的 .action(args, options) 回调，
 *      回调里存下结果：{ mode: "profile", profile: "web", args: [] }
 *   ④ parseCliArgs 返回这个对象，bin.ts 看到 mode === "profile" → 调用 runProfile()
 *
 * 例 2：执行 `pnpm dsh-mini plugin --profile web add ./examples/third-party-panel`
 *   argv = ["plugin", "--profile", "web", "add", "./examples/third-party-panel"]
 *   ① parseCliArgs 看到第一个词是 "plugin" → 给 program 挂上 plugin 子命令
 *   ② program.parse(...) 把剩下的参数交给 plugin 子命令解析：
 *        --profile web               → options.profile = "web"
 *        add ./examples/...          → args = ["add", "./examples/third-party-panel"]
 *   ③ commander 调用 plugin 子命令的 .action(args, options) 回调，
 *      回调里存下结果：{ mode: "plugin", profile: "web", args: [...] }
 *   ④ bin.ts 看到 mode === "plugin" → 调用 runPluginCommand()
 *
 * ============================================================================
 * commander 只需要认识这 5 个用法
 * ============================================================================
 *   const program = new Command()          // 创建一个命令对象（相当于一份菜单）
 *   program.name('dsh-mini')                // 声明命令名（可以链式一直往下写）
 *   program.option('--profile <name>', ...) // 声明选项：以 -/-- 开头，值放进 options.profile
 *   program.argument('[args...]', ...)      // 声明位置参数：剩余普通参数收集进 args 数组
 *   program.action((args, options) => {...})// 解析成功后的回调，commander 把 args/options 传进来
 *   program.parse(argv, { from: 'user' })   // 开始解析；解析过程中会调用 action
 *
 * 选项 vs 位置参数：
 *   - 选项（option）：带 `--` 或 `-`，例如 `--profile web`、`--profile=web`；
 *       写法里的 `<name>` 表示必须带一个值。
 *   - 位置参数（argument）：不带选项名的普通参数，例如 `add xxx`；
 *       写法里的 `[args...]` 表示「可以没有，也可以有很多个」，最终是字符串数组。
 *
 * 为什么能写成一长串 `.name().option().action()`？
 *   因为这些方法执行完都会返回 program 自己，所以可以连续调用，等价于一行一行分开写。
 *
 * 这个文件在基础用法上还开了几个 commander 配置，都是为了实现
 * 「启动器只看自己的参数，后面的参数原样留给应用 / pnpm」：
 *   - exitOverride()：帮助/版本/参数错误时不直接退出进程，而是抛出 CommanderError 让我们处理；
 *   - helpOption(false)：关闭自动的 -h/--help，避免 `dsh-mini web --help` 被启动器截走；
 *   - allowUnknownOption() / passThroughOptions() / enablePositionalOptions()：不认识的参数不报错、原样保留。
 * 每个配置的作用都写在下面代码旁的注释里。
 *
 * 支持的命令形式（对齐 DSH，只保留 mini 现在用得到的部分）：
 *
 *   启动 Host：
 *     pnpm dsh-mini --profile web              完整写法
 *     pnpm dsh-mini --profile=web              等号写法
 *     pnpm dsh-mini web                        简写，等价于 --profile web
 *     pnpm dsh-mini web --future-flag abc      简写后，第一个不认识的参数起交给 profile 自己的应用
 *
 *   管理插件（转发给 profile 目录里的 pnpm）：
 *     pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
 *     pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
 *
 *   帮助 / 版本：
 *     pnpm dsh-mini --help
 *     pnpm dsh-mini --version
 */
// commander 的三个导出：
//   Command              命令对象，用来声明参数并解析 argv
//   CommanderError       exitOverride 后，帮助/版本/错误都用这个错误表示「程序该退出了」，带 exitCode
//   InvalidArgumentError 选项值处理函数里发现值不合法时抛出，commander 会打印成错误信息
import { Command, CommanderError, InvalidArgumentError } from 'commander'

/** 启动 Host：例如 `dsh-mini --profile web` 或 `dsh-mini web` */
export interface ProfileInvocation {
  mode: 'profile'
  /** profile 名字，例如 "web"（对应 <home>/profiles/web） */
  profile: string
  /** profile 应用自己的参数（目前 mini 的 Host 还没有自己的参数，先保留） */
  args: string[]
}

/** 管理插件：例如 `dsh-mini plugin --profile web add <包>` */
export interface PluginInvocation {
  mode: 'plugin'
  /** profile 名字，例如 "web" */
  profile: string
  /** 原样转发给 pnpm 的参数，例如 ["add", "./examples/third-party-panel"] */
  args: string[]
}

/** 不需要执行任何操作：例如打印了帮助/版本，或参数错误已打印提示 */
export interface ExitInvocation {
  mode: 'exit'
  /** 要设置给 process.exitCode 的退出码：0 成功，1 失败 */
  exitCode: number
}

/** parseCliArgs 的返回值：三种意图之一 */
export type CliInvocation = ProfileInvocation | PluginInvocation | ExitInvocation

/**
 * commander 解析 `--profile <name>` 后放进 options 的形状：
 *   --profile web  → options = { profile: "web" }
 *   没有写 --profile → options = {}
 */
interface BootOptions {
  profile?: string
}

/**
 * `--profile <name>` 选项的「值处理函数」（作为 .option 的第三个参数）。
 *
 * commander 每读到一次 --profile 都会调用它，参数是：
 *   value    → 这次写的值，例如 "web"；
 *   previous → 这个选项之前已经解析到的值，第一次写时是 undefined。
 * 返回值会存进 options.profile。
 *
 * 如果上一次已经有值（previous !== undefined），说明用户重复写了 --profile：
 *   dsh-mini --profile web --profile other
 * 此时抛出 InvalidArgumentError，commander 会打印错误并以退出码 1 结束。
 */
function selectProfile(value: string, previous?: string): string {
  if (previous !== undefined) throw new InvalidArgumentError('select a profile only once')
  return value
}

/**
 * profile 名字只允许普通文件夹名，避免 ../ 跳出 profiles 目录。
 *
 * 例：
 *   isValidProfileName("web")           → true
 *   isValidProfileName("my-profile")    → true
 *   isValidProfileName("")              → false（空名字）
 *   isValidProfileName("../other")      → false（含 "/"，可能跳出 profiles 目录）
 *   isValidProfileName("a\\b")          → false（含 "\\"）
 *   isValidProfileName("node_modules")  → false（不能把 node_modules 当 profile）
 *   isValidProfileName(".") / ("..")    → false
 */
export function isValidProfileName(name: string): boolean {
  return name !== '' && !name.includes('/') && !name.includes('\\')
    && name !== '.' && name !== '..' && name !== 'node_modules'
}

/** `--help` 末尾追加的示例（对应 DSH 的 HELP_EXAMPLES） */
const HELP_EXAMPLES = `
Examples:
  dsh-mini web                                   boot the web profile (same as: dsh-mini --profile web)
  dsh-mini --profile web                         boot the web profile explicitly
  dsh-mini web --resume <session>                arguments after the launcher flags reach the app
  dsh-mini plugin --profile web add <package>    install a plugin into the web profile
`

/**
 * 第 1 部分：声明主命令 dsh-mini（负责 profile 模式、帮助、版本）。
 *
 * @param program - 在主函数里 new 出来的 Command 对象，这里往它上面添加规则。
 * @param version - `--version` 打印的版本号。
 * @param onResolved - 解析成功后调用它，把整理好的「意图」交给主函数保存。
 */
function configureMainProgram(
  program: Command,
  version: string,
  onResolved: (invocation: CliInvocation) => void,
): void {
  program
    // 下面几项只决定 --help / --version 显示的内容，不参与参数解析：
    .name('dsh-mini')
    .version(version, '-V, --version', 'output the version number')
    .usage('[--profile] <name> [options] [app-args...]\n       dsh-mini plugin --profile <name> <pnpm-args...>')
    .description('dsh-mini: boot a dsh-mini profile — an ordered stack of plugin-bundle patch layers under your own overrides.')
    .addHelpText('after', HELP_EXAMPLES)

    // 默认情况下 commander 遇到 --help、--version 或参数错误会直接 process.exit() 退进程，
    // 那样 parseCliArgs 就没机会把退出码交回给 bin.ts。
    // exitOverride() 改成抛出 CommanderError（带 exitCode：帮助/版本是 0，错误是 1），
    // 下面 catch 到后转成 { mode: 'exit', exitCode } 返回。
    .exitOverride()

    // 关闭 commander 自带的 -h/--help。
    // 否则 `dsh-mini web --help` 会被启动器当成自己的 --help，直接打印启动器帮助，
    // 而不是把 --help 留给 web 应用。
    // 关闭后：
    //   - `dsh-mini web --help` → --help 进入 args，交给应用；
    //   - `dsh-mini --help` / `-h` → 没有 profile，在下面的 action 里手动调用 program.help()。
    // helpCommand(false) 是顺便关掉自动生成的 help 子命令（mini 用不到）。
    .helpOption(false)
    .helpCommand(false)

    // 下面三个开关一起实现「启动器只解析自己的选项，后面全部原样交给应用 / pnpm」：
    //   allowUnknownOption()      遇到不认识的 --xxx 不报错，当成普通参数留下
    //   passThroughOptions()      从第一个不认识的参数开始，停止解析启动器选项，剩余全部放进 args
    //   enablePositionalOptions() 位置参数后面的 --xxx 也不再当成启动器选项
    // 例：`dsh-mini web --resume abc`
    //   → 先展开成 `--profile web --resume abc`
    //   → --profile web 被启动器识别；--resume 不认识 → 从它开始原样放进 args
    //   → 最终 args = ['--resume', 'abc']
    .allowUnknownOption()
    .passThroughOptions()
    .enablePositionalOptions()

    // 声明位置参数：`[args...]` 表示可以没有、也可以有很多个，全部收集进数组，
    // 在 action 里作为第一个参数 args 传入。对主命令来说就是留给 profile 应用的参数。
    .argument('[args...]', 'arguments for the booted profile\'s app (see: dsh-mini --profile <name> --help)')

    // 声明选项：`--profile <name>` 表示选项名 --profile 且必须带一个值；
    // 支持 `--profile web` 和 `--profile=web`；值存进 options.profile。
    // 第三个参数 selectProfile 是上面定义的值处理函数，用来检查重复写法。
    .option('--profile <name>', 'the profile under $DSH_MINI_HOME/profiles/ to boot', selectProfile)

    // 解析成功后 commander 调用这里，参数依次是：
    //   args    = .argument('[args...]') 收集到的剩余参数
    //   options = .option(...) 收集到的选项（形状由 BootOptions 描述）
    .action((args: string[], options: BootOptions) => {
      // 没写 --profile 时：
      if (options.profile === undefined) {
        // 用户如果只写了 `dsh-mini -h` / `dsh-mini --help`，此时打印启动器帮助：
        // program.help() 会打印帮助并抛出 exitCode=0 的 CommanderError，被主函数 catch 接住。
        if (args.some(argument => argument === '-h' || argument === '--help')) program.help()
        // 否则就是参数不完整：program.error() 打印错误并抛出 exitCode=1 的 CommanderError。
        program.error('error: --profile <name> is required')
      }
      const profile = options.profile
      // 处理 `--profile=` 这种值为空的情况
      if (profile === '') program.error('error: --profile needs a name')
      // 检查名字是否合法（不能是 ../etc、a\b、node_modules 等）
      if (!isValidProfileName(profile)) program.error(`error: invalid profile name ${JSON.stringify(profile)}`)
      // 参数都合法：把结果交给主函数保存
      onResolved({ mode: 'profile', profile, args })
    })
}

/**
 * 第 2 部分：给 program 挂上 plugin 子命令（只在用户第一个词是 plugin 时调用）。
 *
 * 子命令有自己独立的选项、位置参数、action 和帮助。
 * 例：`dsh-mini plugin --profile web add xxx` 会交给这里的规则解析。
 */
function addPluginCommand(program: Command, onResolved: (invocation: CliInvocation) => void): void {
  program
    .command('plugin')
    .description('manage a profile\'s plugins by forwarding the remaining arguments to pnpm in the profile directory')
    // 主命令关了 helpOption(false)，子命令也会继承；这里给 plugin 恢复它自己的帮助选项。
    .helpOption('-h, --help', 'show this help')
    // 同理：plugin 后面遇到 add/remove 等不认识的参数后，剩余全部原样转发给 pnpm。
    .passThroughOptions()
    // 必填选项：没写 --profile 时 commander 会在进入 action 前报错并以退出码 1 结束。
    .requiredOption('--profile <name>', 'the profile whose plugins to manage', selectProfile)
    .allowUnknownOption()
    // 收集要转发给 pnpm 的全部参数（add <pkg>、remove <pkg> 等）
    .argument('[args...]', 'pnpm arguments, forwarded verbatim (add <pkg>, remove <pkg>, ...)')
    .action((args: string[], options: { profile: string }) => {
      if (options.profile === '') program.error('error: --profile needs a name')
      if (!isValidProfileName(options.profile)) {
        program.error(`error: invalid profile name ${JSON.stringify(options.profile)}`)
      }
      if (args.length === 0) program.error('error: plugin needs pnpm arguments to forward (e.g. add <package>)')
      onResolved({ mode: 'plugin', profile: options.profile, args })
    })
}

/**
 * 把命令行参数解析成 CliInvocation。
 *
 * @param argv - 去掉 node 可执行文件和脚本路径之后的参数，通常是 process.argv.slice(2)
 * @param version - `--version` 时打印的版本号，例如 "0.1.0"
 * @returns 三种意图之一：
 *   - { mode: 'profile', profile: 'web', args: [] }
 *   - { mode: 'plugin', profile: 'web', args: ['add', '...'] }
 *   - { mode: 'exit', exitCode: 0 | 1 }（提示信息已经由 commander 打印）
 *
 * 例子：
 *   parseCliArgs(["web"], "0.1.0")
 *     → { mode: "profile", profile: "web", args: [] }
 *   parseCliArgs(["--profile", "web", "--foo", "bar"], "0.1.0")
 *     → { mode: "profile", profile: "web", args: ["--foo", "bar"] }
 *   parseCliArgs(["plugin", "--profile", "web", "add", "./examples/third-party-panel"], "0.1.0")
 *     → { mode: "plugin", profile: "web", args: ["add", "./examples/third-party-panel"] }
 *   parseCliArgs(["--help"], "0.1.0")
 *     → commander 打印用法，返回 { mode: "exit", exitCode: 0 }
 *   parseCliArgs(["plugin", "add", "xxx"], "0.1.0")
 *     → commander 打印缺少 --profile 的错误，返回 { mode: "exit", exitCode: 1 }
 */
export function parseCliArgs(argv: readonly string[], version: string): CliInvocation {
  const first = argv[0]

  // 主函数整个流程只有四步：建命令 → 挂子命令 → 开始解析 → 返回结果。
  // Commander 的 action 回调不能把结果 return 给 parse()，所以用一个小回调把结果写进 resolved。
  let resolved: CliInvocation | undefined
  const onResolved = (invocation: CliInvocation): void => {
    resolved = invocation
  }

  // 第 1 步：创建主命令并声明它的规则。
  // 显式写 `: Command`，避免 action 回调里反过来调用 program 时 TS 出现循环类型推断。
  const program: Command = new Command()
  configureMainProgram(program, version, onResolved)

  // 第 2 步：第一个词是 plugin 时，挂上 plugin 子命令。
  if (first === 'plugin') addPluginCommand(program, onResolved)

  // 第 3 步：展开简写并开始解析。
  try {
    // 简写展开：第一个参数不以 "-" 开头且不是 plugin 时，认为它是 profile 名字，补上 "--profile"。
    // 例：["web"]          → ["--profile", "web"]
    //     ["web", "--foo"] → ["--profile", "web", "--foo"]
    const expanded = first !== undefined && !first.startsWith('-') && first !== 'plugin'
      ? ['--profile', ...argv]
      : argv
    // from: 'user' 表示数组里已经是用户输入部分（没有 node 和脚本路径）。
    // 这一行内部会按规则解析 argv，并在成功时调用上面注册的 action 回调；
    // 帮助、版本或错误会抛出 CommanderError。
    program.parse(expanded, { from: 'user' })
  } catch (error) {
    // 第 4 步（异常分支）：commander 的「该退出」信号。
    // 帮助/版本 exitCode=0，参数错误 exitCode=1；提示已经打印过，这里只把退出码交回 bin.ts。
    if (!(error instanceof CommanderError)) throw error
    return { mode: 'exit', exitCode: error.exitCode }
  }

  // 第 4 步（正常分支）：action 一定会通过 onResolved 写入结果；
  // 如果还是 undefined，说明 commander 行为不符合预期，属于程序 bug。
  if (resolved === undefined) throw new Error('dsh-mini: no invocation resolved')
  return resolved
}
