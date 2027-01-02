/**
 * plugin 子命令：在 profile 目录里执行 pnpm，并同步 profile 的 dsh.profile.bundles。
 * 对应 DSH 的 packages/boot/plugin-manager/src/operations.ts 精简版。
 *
 * profile 目录位于 dsh-mini home 下（home = 环境变量 DSH_MINI_HOME 或默认 ~/.dsh-mini）：
 *   <home>/profiles/<名字>/，例如 C:\Users\86136\.dsh-mini\profiles\web。
 *
 * 一次安装的完整过程（以 pnpm dsh-mini plugin --profile web add ./examples/third-party-panel 为例）：
 *
 *   1. 解析 <home>/profiles/web 目录；
 *      如果 package.json 不存在，会按模板调用 initProfile() 创建
 *      package.json / cordis.patch.yml / pnpm-workspace.yaml；
 *   2. 读取安装前的 package.json；
 *   3. 在 profile 目录里执行 `pnpm add <包>`：
 *        - profile/node_modules 出现这个包；
 *        - profile/package.json 的 dependencies 出现这个包；
 *   4. pnpm 成功后读取安装后的 package.json，对照 dependencies 更新 dsh.profile.bundles：
 *        - 新装的依赖如果声明了 dsh.bundle 且补丁文件有效 → 追加到 bundles；
 *        - 新装的依赖没有 dsh.bundle → 只当普通依赖，打印提示；
 *        - 被 remove 掉的依赖 → 从 bundles 里移除；
 *   5. 写回 package.json，并提示重启 Host（重启后启动器才会重新读 profile）。
 *
 * 为什么不能只执行 pnpm：pnpm 只认识 dependencies，不知道 profile 还靠 dsh.profile.bundles
 * 决定启动时要加载哪些组合包的 cordis.patch.yml，所以需要这里补上同步逻辑。
 *
 * 读这个文件时可以按下面的顺序看：
 *   bin.ts 用 args.ts 解析好参数（mode = "plugin"）
 *     → bin.ts 调用 runPluginCommand() 定位 profile 目录（必要时初始化）并执行 pnpm
 *     → reconcileProfileBundles() 同步 dsh.profile.bundles
 *     → 几个小工具函数：resolveLocalArg / quoteWindowsArg / checkBundle
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  DEFAULT_PROFILE_BUNDLES,
  PROFILE_TEMPLATES,
  initProfile,
  loadBundlePatches,
  readProfileManifest,
  resolveBundleDir,
  resolveDshMiniHome,
  resolveProfileDir,
  writeProfileManifest,
  type ProfileManifest,
} from '@dsh-mini/dsh-app-boot'

/**
 * 把命令行里的相对路径参数（例如 ./examples/third-party-panel）按「用户执行命令时所在目录」
 * 转成绝对路径。
 *
 * 因为下一步 pnpm 是在 profile 目录（例如 <home>/profiles/web）里执行的，
 * 如果原样把 ./examples/... 传给它，pnpm 会去 profile 目录下找 examples/...，找不到。
 * 绝对路径就没有这个问题。
 *
 * 参数示例：
 *   arg = "./examples/third-party-panel"
 *   cwd = "D:\\source\\dsh-mini"（用户敲命令时所在的仓库根目录）
 *   返回  "D:\\source\\dsh-mini\\examples\\third-party-panel"
 *
 * 带前缀时前缀会保留，只把后面的路径改成绝对路径：
 *   arg = "link:./examples/third-party-panel"
 *   返回  "link:D:\\source\\dsh-mini\\examples\\third-party-panel"
 *
 * 不是本地相对路径的参数原样返回（npm 包名、版本号等）：
 *   arg = "dsh-mini-example-panel" → 原样返回 "dsh-mini-example-panel"
 *   arg = "@scope/pkg@1.0.0"       → 原样返回 "@scope/pkg@1.0.0"
 *   arg = "D:\\some\\absolute\\dir" → 原样返回，不处理
 *
 * 正则的含义（逐段拆开看）：
 *   ^
 *   (?<prefix>(?:file|link):)?   // 开头可选 file: 或 link:，记到 groups.prefix
 *   (?<path>\.{1,2}(?:[/\\].*)?) // 必须是一个点或两个点（. 或 ..），后面可跟 / 或 \ 和任意内容，记到 groups.path
 *   $
 * 所以 "./xxx"、"../xxx"、"link:./xxx"、"file:../xxx" 会匹配；
 * "xxx"、"@scope/xxx"、"/abs/path" 不会匹配。
 */
function resolveLocalArg(arg: string, cwd: string): string {
  const match = /^(?<prefix>(?:file|link):)?(?<path>\.{1,2}(?:[/\\].*)?)$/.exec(arg)
  if (!match?.groups?.path) return arg
  // match.groups.prefix 可能是 undefined（没有 file:/link: 前缀），用 ?? '' 变成空字符串
  // match.groups.path 例："./examples/third-party-panel"
  // resolve(cwd, path) 例：resolve("D:\\source\\dsh-mini", "./examples/third-party-panel")
  //                        → "D:\\source\\dsh-mini\\examples\\third-party-panel"
  return `${match.groups.prefix ?? ''}${resolve(cwd, match.groups.path)}`
}

/**
 * Windows 命令行参数里有空格或特殊字符时加双引号（例如带空格的本地路径）。
 *
 * 为什么需要：Windows 上 pnpm 是 pnpm.cmd，要通过 cmd 执行；
 * 如果路径里有空格但不加引号，cmd 会把一个路径拆成多个参数。
 *
 * 例：
 *   quoteWindowsArg("add")                              → "add"（安全字符，原样返回）
 *   quoteWindowsArg("dsh-mini-example-panel")           → "dsh-mini-example-panel"
 *   quoteWindowsArg("D:\\work\\my project\\plugin")      → "\"D:\\work\\my project\\plugin\""（加双引号）
 *   quoteWindowsArg("C:\\a\"b")                         → 把里面的双引号转义后再包起来
 */
function quoteWindowsArg(arg: string): string {
  return /^[A-Za-z0-9@._:/\\~+=-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`
}

/**
 * 检查组合包的 dsh.bundle.patch 是否能正常读取和解析。
 *
 * 输入示例（packageDir 和 bundle 来自组合包自己的 package.json）：
 *   packageDir = "D:\\source\\dsh-mini\\examples\\third-party-panel"
 *   bundle     = { "patch": "./cordis.patch.yml" }
 *
 * 正常时返回：
 *   { "ok": true }
 *
 * 文件不存在或 YAML 格式不对时返回（reason 是具体错误信息）：
 *   { "ok": false, "reason": "ENOENT: no such file or directory, open '...'" }
 *   { "ok": false, "reason": "补丁文件 ... 必须是一个 YAML 数组" }
 */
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
 *
 * 参数示例：
 *   profileDir = "C:\\Users\\86136\\.dsh-mini\\profiles\\web"
 *   rootDir    = "D:\\source\\dsh-mini"
 *
 * 场景：用户之前已经 add 过示例包，现在执行卸载：
 *   pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
 *
 * ① 卸载前（before = 执行 pnpm 之前读到的 package.json）：
 *    示例包在 dependencies 里，同时也在 dsh.profile.bundles 里：
 *     {
 *       "name": "dsh-profile-web",
 *       "private": true,
 *       "dependencies": {
 *         "dsh-mini-example-panel": "link:D:/source/dsh-mini/examples/third-party-panel"
 *       },
 *       "dsh": {
 *         "profile": {
 *           "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app", "dsh-mini-example-panel"]
 *         }
 *       }
 *     }
 *
 * ② pnpm remove 刚执行完、本函数还没处理时（after = 重新读到的 package.json）：
 *    pnpm 只负责删 dependencies 和 node_modules，不认识 dsh.profile.bundles，
 *    所以此时示例包已从 dependencies 消失，但 bundles 里仍留着旧名字（待本函数清理）：
 *     {
 *       "name": "dsh-profile-web",
 *       "private": true,
 *       "dsh": {
 *         "profile": {
 *           "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app", "dsh-mini-example-panel"]
 *         }
 *       }
 *     }
 *
 * ③ 本函数处理后（最终写回 package.json 的内容）：
 *     {
 *       "name": "dsh-profile-web",
 *       "private": true,
 *       "dsh": {
 *         "profile": {
 *           "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
 *         }
 *       }
 *     }
 *
 * 对应到函数里的变量：
 *   beforeDeps = Set { "dsh-mini-example-panel" }
 *   afterDeps  = []
 *   previous   = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app", "dsh-mini-example-panel"]
 *   最后 bundles = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
 */
function reconcileProfileBundles(profileDir: string, rootDir: string, before: ProfileManifest): void {
  // 重新读一次 package.json，拿到 pnpm 修改后的 dependencies 和原来的 bundles
  const after = readProfileManifest(profileDir)
  // Set 是「不重复的集合」，用来快速判断某个包名在不在 dependencies 里
  // 例：beforeDeps = Set { "dsh-mini-example-panel" }
  const beforeDeps = new Set(Object.keys(before.dependencies ?? {}))
  // 例：afterDeps = [] 或 ["dsh-mini-example-panel"]
  const afterDeps = Object.keys(after.dependencies ?? {})
  // 例：previous = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app", "dsh-mini-example-panel"]
  const previous = after.dsh?.profile?.bundles ?? []
  // 最终要写回的新 bundles 列表，边遍历边往里放
  const bundles: string[] = []

  // 1. 先处理 bundles 里原来就有的项
  // 例：previous 里依次是 "@dsh-mini/dsh-base"、"@dsh-mini/dsh-web-app"、"dsh-mini-example-panel"
  for (const name of previous) {
    if (!beforeDeps.has(name) && !afterDeps.includes(name)) {
      // 不是 profile 自己 dependencies 里的包（内置组合包），始终保留
      // 例：name = "@dsh-mini/dsh-web-app"
      //     beforeDeps 和 afterDeps 里都没有它 → 它是仓库内置包，保留
      if (!bundles.includes(name)) bundles.push(name)
      continue
    }
    if (!afterDeps.includes(name)) {
      // 依赖刚刚被 pnpm remove 掉了，bundles 里也删掉
      // 例：name = "dsh-mini-example-panel"
      //     beforeDeps 里有它，afterDeps 里没有 → 跳过不加入新 bundles
      continue
    }
    // 依赖还在：确认它仍然声明了有效的 dsh.bundle
    // 例：name = "dsh-mini-example-panel" 还在 afterDeps 里
    //     packageDir = "C:\\Users\\86136\\.dsh-mini\\profiles\\web\\node_modules\\dsh-mini-example-panel"
    const packageDir = resolveBundleDir(name, rootDir, profileDir)
    if (!packageDir) continue
    // 读这个包自己的 package.json，看有没有 dsh.bundle 字段
    // 例：manifest.dsh.bundle = { "patch": "./cordis.patch.yml" }
    const manifest = readProfileManifest(packageDir)
    const bundle = manifest.dsh?.bundle
    if (!bundle) continue
    // 确认补丁文件真的存在并且能解析成 YAML 数组
    const check = checkBundle(packageDir, bundle)
    if (!check.ok) {
      console.warn(`[plugin] 警告：${name} 的 dsh.bundle.patch 无效，已从 bundles 移除：${check.reason}`)
      continue
    }
    if (!bundles.includes(name)) bundles.push(name)
  }

  // 2. 再检查这次新加的 dependencies
  // 例：用户执行 add dsh-mini-example-panel
  //     beforeDeps = Set {}，afterDeps = ["dsh-mini-example-panel"]
  for (const name of afterDeps) {
    // 安装前就已经存在的依赖，第 1 步已经处理过了，跳过
    if (beforeDeps.has(name)) continue

    // 在 profile 的 node_modules（或仓库 bundles/*）里找到这个包目录
    // 例：packageDir = "C:\\Users\\86136\\.dsh-mini\\profiles\\web\\node_modules\\dsh-mini-example-panel"
    const packageDir = resolveBundleDir(name, rootDir, profileDir)
    if (!packageDir) {
      console.warn(`[plugin] 警告：在 node_modules 里找不到 ${name}，无法检查它是否声明了 dsh.bundle`)
      continue
    }

    // 读包自己的 package.json，看它是不是组合包
    const manifest = readProfileManifest(packageDir)
    const bundle = manifest.dsh?.bundle
    if (!bundle) {
      // 例：用户安装的是普通依赖（没有 dsh.bundle），只进 dependencies，不进 bundles
      console.warn(`[plugin] 提示：${name} 没有声明 dsh.bundle，作为普通依赖安装，不会加入 profile 的 bundles`)
      continue
    }

    // 是组合包，再检查它的 cordis.patch.yml 能不能读出来
    const check = checkBundle(packageDir, bundle)
    if (!check.ok) {
      console.warn(`[plugin] 警告：${name} 的 dsh.bundle.patch 无效，未加入 bundles：${check.reason}`)
      continue
    }

    // 检查都通过，加入新的 bundles
    if (!bundles.includes(name)) bundles.push(name)
    console.log(`[plugin] 组合包 ${name} 已加入 dsh.profile.bundles`)
  }

  // 3. 和原来一样就不必改写文件
  // 例：安装的只是普通依赖，bundles 没变化 → 直接 return，不碰 package.json
  if (JSON.stringify(previous) === JSON.stringify(bundles)) return

  // 用展开语法 ... 保留 after 里除 bundles 以外的所有字段，只替换 dsh.profile.bundles
  // 例：updated 就是写回 profile 目录下 package.json 的最终内容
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
  // 写回 package.json（两空格缩进 JSON + 结尾换行）
  writeProfileManifest(profileDir, updated)
  console.log(`[plugin] 已写回 ${join(profileDir, 'package.json')}：dsh.profile.bundles = [${bundles.join(', ')}]`)
}

/**
 * 执行 `pnpm dsh-mini plugin --profile <profile> <pnpm 参数...>`。
 * 返回进程退出码：0 表示成功，非 0 表示失败。
 *
 * 参数示例（用户执行 pnpm dsh-mini plugin --profile web add ./examples/third-party-panel）：
 *   profile = "web"
 *   args    = ["add", "./examples/third-party-panel"]
 *   rootDir = "D:\\source\\dsh-mini"（仓库根目录，用来解析内置 bundles）
 *   home    = "C:\\Users\\86136\\.dsh-mini"（可选；不传时取 DSH_MINI_HOME 或 ~/.dsh-mini）
 *
 * 内部实际做的事情：
 *   1. 用 resolveProfileDir(profile, home) 算出 profile 目录：
 *        <home>/profiles/web，例如 C:\Users\86136\.dsh-mini\profiles\web；
 *      如果 package.json 不存在，先调用 initProfile() 按模板初始化 profile 的三个文件；
 *   2. 确认 pnpm-workspace.yaml 存在，并读取安装前的 package.json；
 *   3. 在 profile 目录里执行：
 *        pnpm add D:\source\dsh-mini\examples\third-party-panel
 *      （相对路径已经由 resolveLocalArg 转成绝对路径）
 *   4. 执行成功后再同步 dsh.profile.bundles；
 *   5. 打印重启提示并返回 0。
 */
export function runPluginCommand(profile: string, args: string[], rootDir: string, home?: string): number {
  // 先解析 home（DSH_MINI_HOME / ~/.dsh-mini），再算出 profile 目录 <home>/profiles/<profile>。
  // resolveProfileDir 会校验 profile 名字并返回绝对路径，不会创建目录。
  const profileHome = home ?? resolveDshMiniHome()
  const profileDir = resolveProfileDir(profile, profileHome)

  // 如果 profile 还没有 package.json，说明是第一次使用这个 profile：
  // 按模板调用 initProfile 创建 package.json / cordis.patch.yml / pnpm-workspace.yaml。
  //   - web 使用 PROFILE_TEMPLATES.web（base + web-app）；
  //   - 其他自定义 profile 使用 DEFAULT_PROFILE_BUNDLES（只有 base）。
  // 已经初始化过的 profile 不会走到这里，已有文件不会被覆盖。
  if (!existsSync(join(profileDir, 'package.json'))) {
    try {
      const template = Object.hasOwn(PROFILE_TEMPLATES, profile) ? PROFILE_TEMPLATES[profile] : undefined
      initProfile(profileDir, template?.bundles ?? DEFAULT_PROFILE_BUNDLES)
      console.log(`[plugin] 已初始化 profile "${profile}"：${profileDir}`)
    } catch (error) {
      console.error(`[plugin] 初始化 profile "${profile}" 失败：${error instanceof Error ? error.message : String(error)}`)
      return 1
    }
  }

  // 检查：profile 必须有 pnpm-workspace.yaml
  // 有它，pnpm 才会把 profile 目录当成一个独立的 pnpm 项目来安装依赖，
  // 而不是去找仓库根的 pnpm-workspace.yaml
  if (!existsSync(join(profileDir, 'pnpm-workspace.yaml'))) {
    console.error(`[plugin] profile "${profile}" 缺少 pnpm-workspace.yaml，无法把它当作独立 pnpm 项目安装依赖`)
    return 1
  }

  // 读取执行 pnpm 之前的 package.json，后面同步 bundles 时要用它对比「安装前」和「安装后」
  // 例：before = {
  //         "name": "dsh-profile-web",
  //         "private": true,
  //         "dependencies": {},
  //         "dsh": { "profile": { "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"] } }
  //       }
  let before: ProfileManifest
  try {
    before = readProfileManifest(profileDir)
  } catch (error) {
    // 例：package.json 不是合法 JSON，或 dsh.profile.bundles 不是数组
    console.error(`[plugin] ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  // 把用户从仓库根目录写的相对路径参数转成绝对路径，再从 profileDir 启动 pnpm
  // 例：args = ["add", "./examples/third-party-panel"]
  //     process.cwd() = "D:\\source\\dsh-mini"
  //     pnpmArgs = ["add", "D:\\source\\dsh-mini\\examples\\third-party-panel"]
  const pnpmArgs = args.map((arg) => resolveLocalArg(arg, process.cwd()))
  // Windows 上 pnpm 是 pnpm.cmd，需要用 cmd（shell: true）启动；
  // 直接把参数数组交给 shell: true 会触发 Node 的 DEP0190 警告，所以先拼成一行命令字符串。
  // macOS / Linux 直接执行 pnpm，参数数组原样传入即可。
  //
  // Windows 示例：拼出来的命令字符串是
  //   'pnpm add D:\source\dsh-mini\examples\third-party-panel'
  // 然后 spawnSync 在 cwd = <home>/profiles/web（例如 C:\Users\86136\.dsh-mini\profiles\web）里执行它。
  //
  // spawnSync 的返回值 result 包含：
  //   result.error  启动进程本身失败时的错误（例如找不到 pnpm 命令）
  //   result.status 子进程的退出码，0 表示成功
  // stdio: 'inherit' 表示 pnpm 的输出直接显示在当前终端里。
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

  // 情况 1：根本没启动起来（例如电脑上没装 pnpm）
  // 例：result.error = Error: spawnSync pnpm ENOENT
  if (result.error) {
    console.error(`[plugin] 启动 pnpm 失败：${result.error.message}`)
    console.error('[plugin] 请确认已经安装 pnpm，并且 pnpm 在 PATH 上')
    return 1
  }
  // 情况 2：pnpm 运行了，但执行失败
  // 例：要装的包不存在，pnpm 退出码是 1，result.status = 1
  //     result.status 为 null（被信号终止）时用 ?? 1 兜底
  if (result.status !== 0) {
    console.error(`[plugin] pnpm 执行失败（退出码 ${result.status ?? 1}）`)
    return result.status ?? 1
  }

  // 情况 3：pnpm 成功，接着同步 profile 的 dsh.profile.bundles
  // 例：add 成功后把 dsh-mini-example-panel 追加到 bundles 并写回 package.json
  try {
    reconcileProfileBundles(profileDir, rootDir, before)
  } catch (error) {
    console.error(`[plugin] 同步 dsh.profile.bundles 失败：${error instanceof Error ? error.message : String(error)}`)
    return 1
  }

  // 提示用户要重启 Host：profile 只在 Host 启动时读取一次，运行中的 Host 不会自动发现新插件
  console.log('[plugin] 提示：当前正在运行的 Host 不会自动重新读取 profile，请重启 pnpm run dev 或 pnpm start')
  return 0
}
