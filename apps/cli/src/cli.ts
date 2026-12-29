/**
 * 命令行入口：`pnpm dsh <子命令>`。
 *
 * 目前只有一个子命令 `plugin`，用来管理 profile 里的第三方插件：
 *
 *   pnpm dsh plugin --profile web add <包名或本地目录>
 *   pnpm dsh plugin --profile web remove <包名>
 *
 * 参数顺序对齐 DSH：--profile 必须写在 add / remove 前面。
 * 其余参数原样转发给 pnpm，在 profiles/<profile>/ 目录里执行（具体见 plugin.ts）。
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runPluginCommand } from './plugin.ts'

// 当前文件是 apps/cli/src/cli.ts，向上三级是项目根目录 dsh-mini（和 main.ts 一样）
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const usage = `用法：
  pnpm dsh plugin --profile <名字> <pnpm 参数...>

例子：
  pnpm dsh plugin --profile web add ./examples/third-party-panel
  pnpm dsh plugin --profile web remove dsh-mini-example-panel`

interface ParsedArgs {
  profile?: string
  pnpmArgs: string[]
}

/** 解析 --profile（支持 --profile web 和 --profile=web 两种写法），剩下的参数交给 pnpm */
function parseProfileArgs(args: string[]): ParsedArgs {
  let profile: string | undefined
  let index = 0

  while (index < args.length) {
    const arg = args[index]!
    if (arg === '--profile') {
      const value = args[index + 1]
      if (!value || value.startsWith('-')) {
        throw new Error('--profile 后面需要写 profile 名字，例如 --profile web')
      }
      profile = value
      index += 2
      continue
    }
    if (arg.startsWith('--profile=')) {
      profile = arg.slice('--profile='.length)
      if (!profile) throw new Error('--profile 后面需要写 profile 名字，例如 --profile=web')
      index += 1
      continue
    }
    // 遇到第一个不是 --profile 的参数（例如 add / remove），后面全部属于 pnpm
    break
  }

  return { profile, pnpmArgs: args.slice(index) }
}

/** profile 名字只允许普通文件夹名，避免 ../ 跳出 profiles 目录 */
function isValidProfileName(name: string): boolean {
  return name !== '' && !name.includes('/') && !name.includes('\\')
    && name !== '.' && name !== '..' && name !== 'node_modules'
}

function main(): number {
  const args = process.argv.slice(2)
  const [command, ...rest] = args

  if (command !== 'plugin') {
    console.error(usage)
    return 1
  }

  let parsed: ParsedArgs
  try {
    parsed = parseProfileArgs(rest)
  } catch (error) {
    console.error(`[cli] ${error instanceof Error ? error.message : String(error)}`)
    console.error(usage)
    return 1
  }

  if (!parsed.profile) {
    console.error('[cli] 缺少 --profile 参数，例如 --profile web')
    console.error(usage)
    return 1
  }
  if (!isValidProfileName(parsed.profile)) {
    console.error(`[cli] profile 名字不合法：${JSON.stringify(parsed.profile)}`)
    return 1
  }
  if (parsed.pnpmArgs.length === 0) {
    console.error('[cli] 缺少 pnpm 参数，例如 add <包名> 或 remove <包名>')
    console.error(usage)
    return 1
  }

  return runPluginCommand(parsed.profile, parsed.pnpmArgs, rootDir)
}

process.exitCode = main()
