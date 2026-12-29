/**
 * plugin 子命令：在 profile 目录里执行 pnpm，并同步 profile 的 dsh.profile.bundles。
 * 对应 DSH 的 packages/boot/plugin-manager/src/operations.ts 精简版。
 *
 * 一次安装的完整过程（以 pnpm dsh plugin --profile web add ./examples/third-party-panel 为例）：
 *
 *   1. 找到 profiles/web/ 目录，读取安装前的 package.json；
 *   2. 在 profiles/web 目录里执行 `pnpm add <包>`：
 *        - profiles/web/node_modules 出现这个包；
 *        - profiles/web/package.json 的 dependencies 出现这个包；
 *   3. pnpm 成功后读取安装后的 package.json，对照 dependencies 更新 dsh.profile.bundles：
 *        - 新装的依赖如果声明了 dsh.bundle 且补丁文件有效 → 追加到 bundles；
 *        - 新装的依赖没有 dsh.bundle → 只当普通依赖，打印提示；
 *        - 被 remove 掉的依赖 → 从 bundles 里移除；
 *   4. 写回 profiles/web/package.json，并提示重启 Host（重启后启动器才会重新读 profile）。
 *
 * 为什么不能只执行 pnpm：pnpm 只认识 dependencies，不知道 profile 还靠 dsh.profile.bundles
 * 决定启动时要加载哪些组合包的 cordis.patch.yml，所以需要这里补上同步逻辑。
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  loadBundlePatches,
  readProfileManifest,
  resolveBundleDir,
  writeProfileManifest,
  type ProfileManifest,
} from '@dsh-mini/dsh-app-boot'

/**
 * 把命令行里的相对路径参数（例如 ./examples/third-party-panel）按「用户执行命令时所在目录」
 * 转成绝对路径。
 *
 * 因为下一步 pnpm 是在 profiles/web 目录里执行的，如果原样把 ./examples/... 传给它，
 * pnpm 会去 profiles/web/examples/... 找包，找不到。绝对路径就没有这个问题。
 */
function resolveLocalArg(arg: string, cwd: string): string {
  const match = /^(?<prefix>(?:file|link):)?(?<path>\.{1,2}(?:[/\\].*)?)$/.exec(arg)
  if (!match?.groups?.path) return arg
  return `${match.groups.prefix ?? ''}${resolve(cwd, match.groups.path)}`
}

/** Windows 命令行参数里有空格或特殊字符时加双引号（例如带空格的本地路径） */
function quoteWindowsArg(arg: string): string {
  return /^[A-Za-z0-9@._:/\\~+=-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`
}

/** 检查组合包的 dsh.bundle.patch 是否能正常读取和解析 */
function checkBundle(packageDir: string, bundle: { patch?: unknown }): { ok: true } | { ok: false; reason: string } {
  try {
    loadBundlePatches(packageDir, bundle)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * pnpm 执行成功后，把 package.json 里的 dependencies 和 dsh.profile.bundles 对齐。
 *
 * 规则和 DSH 一致：
 *   - 本来就不在 dependencies 里的 bundle（例如仓库内置的 @dsh-mini/dsh-base）保留不动；
 *   - 旧 bundle 对应的依赖被 remove 了，就从 bundles 里删掉；
 *   - 新加的依赖声明了 dsh.bundle 并且补丁有效，就追加到 bundles；
 *   - 新加的依赖没有 dsh.bundle，只作为普通依赖保留，并打印提示。
 */
function reconcileProfileBundles(profileDir: string, rootDir: string, before: ProfileManifest): void {
  const after = readProfileManifest(profileDir)
  const beforeDeps = new Set(Object.keys(before.dependencies ?? {}))
  const afterDeps = Object.keys(after.dependencies ?? {})
  const previous = after.dsh?.profile?.bundles ?? []
  const bundles: string[] = []

  // 1. 先处理 bundles 里原来就有的项
  for (const name of previous) {
    if (!beforeDeps.has(name) && !afterDeps.includes(name)) {
      // 不是 profile 自己 dependencies 里的包（内置组合包），始终保留
      if (!bundles.includes(name)) bundles.push(name)
      continue
    }
    if (!afterDeps.includes(name)) {
      // 依赖刚刚被 pnpm remove 掉了，bundles 里也删掉
      continue
    }
    // 依赖还在：确认它仍然声明了有效的 dsh.bundle
    const packageDir = resolveBundleDir(name, rootDir, profileDir)
    if (!packageDir) continue
    const manifest = readProfileManifest(packageDir)
    const bundle = manifest.dsh?.bundle
    if (!bundle) continue
    const check = checkBundle(packageDir, bundle)
    if (!check.ok) {
      console.warn(`[plugin] 警告：${name} 的 dsh.bundle.patch 无效，已从 bundles 移除：${check.reason}`)
      continue
    }
    if (!bundles.includes(name)) bundles.push(name)
  }

  // 2. 再检查这次新加的 dependencies
  for (const name of afterDeps) {
    if (beforeDeps.has(name)) continue

    const packageDir = resolveBundleDir(name, rootDir, profileDir)
    if (!packageDir) {
      console.warn(`[plugin] 警告：在 node_modules 里找不到 ${name}，无法检查它是否声明了 dsh.bundle`)
      continue
    }

    const manifest = readProfileManifest(packageDir)
    const bundle = manifest.dsh?.bundle
    if (!bundle) {
      console.warn(`[plugin] 提示：${name} 没有声明 dsh.bundle，作为普通依赖安装，不会加入 profile 的 bundles`)
      continue
    }

    const check = checkBundle(packageDir, bundle)
    if (!check.ok) {
      console.warn(`[plugin] 警告：${name} 的 dsh.bundle.patch 无效，未加入 bundles：${check.reason}`)
      continue
    }

    if (!bundles.includes(name)) bundles.push(name)
    console.log(`[plugin] 组合包 ${name} 已加入 dsh.profile.bundles`)
  }

  // 3. 和原来一样就不必改写文件
  if (JSON.stringify(previous) === JSON.stringify(bundles)) return

  const updated: ProfileManifest = {
    ...after,
    dsh: {
      ...after.dsh,
      profile: {
        ...after.dsh?.profile,
        bundles,
      },
    },
  }
  writeProfileManifest(profileDir, updated)
  console.log(`[plugin] 已写回 ${join(profileDir, 'package.json')}：dsh.profile.bundles = [${bundles.join(', ')}]`)
}

/**
 * 执行 `pnpm dsh plugin --profile <profile> <pnpm 参数...>`。
 * 返回进程退出码：0 表示成功，非 0 表示失败。
 */
export function runPluginCommand(profile: string, args: string[], rootDir: string): number {
  const profileDir = join(rootDir, 'profiles', profile)
  if (!existsSync(join(profileDir, 'package.json'))) {
    console.error(`[plugin] 找不到 profile "${profile}"：${join(profileDir, 'package.json')} 不存在`)
    return 1
  }
  if (!existsSync(join(profileDir, 'pnpm-workspace.yaml'))) {
    console.error(`[plugin] profile "${profile}" 缺少 pnpm-workspace.yaml，无法把它当作独立 pnpm 项目安装依赖`)
    return 1
  }

  let before: ProfileManifest
  try {
    before = readProfileManifest(profileDir)
  } catch (error) {
    console.error(`[plugin] ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  // 把用户从仓库根目录写的相对路径参数转成绝对路径，再从 profileDir 启动 pnpm
  const pnpmArgs = args.map((arg) => resolveLocalArg(arg, process.cwd()))
  // Windows 上 pnpm 是 pnpm.cmd，需要用 cmd（shell: true）启动；
  // 直接把参数数组交给 shell: true 会触发 Node 的 DEP0190 警告，所以先拼成一行命令字符串。
  // macOS / Linux 直接执行 pnpm，参数数组原样传入即可。
  const result = process.platform === 'win32'
    ? spawnSync(`pnpm ${pnpmArgs.map(quoteWindowsArg).join(' ')}`, {
        cwd: profileDir,
        stdio: 'inherit',
        shell: true,
      })
    : spawnSync('pnpm', pnpmArgs, {
        cwd: profileDir,
        stdio: 'inherit',
      })

  if (result.error) {
    console.error(`[plugin] 启动 pnpm 失败：${result.error.message}`)
    console.error('[plugin] 请确认已经安装 pnpm，并且 pnpm 在 PATH 上')
    return 1
  }
  if (result.status !== 0) {
    console.error(`[plugin] pnpm 执行失败（退出码 ${result.status ?? 1}）`)
    return result.status ?? 1
  }

  try {
    reconcileProfileBundles(profileDir, rootDir, before)
  } catch (error) {
    console.error(`[plugin] 同步 dsh.profile.bundles 失败：${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  console.log('[plugin] 提示：当前正在运行的 Host 不会自动重新读取 profile，请重启 pnpm run dev 或 pnpm start')
  return 0
}
