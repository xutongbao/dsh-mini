/**
 * 精简版 profile 加载器（对应 DSH packages/boot/app-boot/src/profile.ts）。
 *
 * ── 先理解 profile 是什么 ───────────────────────────────────────────────
 * profile 是用户的一套启动配置目录。mini 默认把它放在用户目录下的
 * ~/.dsh-mini/profiles/<名字>/（Windows 例如 C:\Users\86136\.dsh-mini\profiles\web\），
 * 也可以用环境变量 DSH_MINI_HOME 指定另一个 home 目录（测试时常用临时目录）。
 * 这对应真实 DSH 的 $DSH_HOME/profiles/<名字>/；mini 绝不会读写真实 DSH 的 ~/.dsh。
 *
 *   ~/.dsh-mini/profiles/web/
 *   ├── package.json          # dsh.profile.bundles 列出启用了哪些组合包，dependencies 放额外安装的第三方包
 *   ├── cordis.patch.yml      # 用户自己的补丁层，最后应用，优先级最高
 *   ├── pnpm-workspace.yaml   # 让 profile 成为独立 pnpm 项目的设置（安装第三方插件时用）
 *   └── node_modules/         # 执行 pnpm dsh-mini plugin ... add 后，第三方包安装到这里
 *
 * 第一次启动 web profile 时，如果目录里还没有 package.json，会自动按模板初始化三个文件：
 *   package.json（bundles 为 @dsh-mini/dsh-base、@dsh-mini/dsh-web-app）、
 *   空的 cordis.patch.yml 和 pnpm-workspace.yaml。
 * 已有文件永远不会被覆盖；其他名字的 profile 用 `dsh-mini plugin --profile <名字> add <包>` 初始化。
 *
 * package.json 里的 dsh.profile.bundles 是一个包名数组，按顺序排列，例如：
 *
 *   { "dsh": { "profile": { "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"] } } }
 *
 * 数组里的每一项都是一个「组合包（bundle）」：
 *   组合包也是普通 npm 包，只是它的 package.json 里额外声明了补丁文件的位置：
 *
 *   { "dsh": { "bundle": { "patch": "./cordis.patch.yml" } } }
 *
 *   patch 可以是一个文件路径字符串，也可以是按顺序应用的路径数组。
 *
 * ── 启动时怎么把补丁叠起来 ─────────────────────────────────────────────
 *   profile 的 bundles 列表顺序
 *     → 每个 bundle 的 dsh.bundle.patch 文件
 *     → <home>/profiles/<名字>/cordis.patch.yml（用户层，最后应用）
 *     → profile-boot.ts 把它们交给 applyPatches 得到最终插件行
 *
 * ── 组合包去哪里找？ ────────────────────────────────────────────────────
 * 和 DSH 一样分两级：
 *   1. 先找仓库内置的 bundles/*（例如 bundles/base、bundles/web-app）；
 *   2. 找不到再从 profile 的 node_modules 解析（第三方安装的 bundle 在这里）。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import YAML from 'yaml'
import type { Patch } from './patch.ts'

/** profile 目录里的用户补丁文件名（和 DSH 一致） */
export const PROFILE_PATCH_FILENAME = 'cordis.patch.yml'

/** home 目录下存放所有 profile 的子目录名 */
export const PROFILES_DIR = 'profiles'

/** 环境变量：覆盖默认的 ~/.dsh-mini home 目录 */
export const DSH_MINI_HOME_ENV = 'DSH_MINI_HOME'

/** 默认用户目录名：~/.dsh-mini（故意不同于真实 DSH 的 .dsh） */
export const DSH_MINI_HOME_DIR_NAME = '.dsh-mini'

/** profile 的 package.json 里会用到的字段 */
export interface ProfileManifest {
  /** 包名，例如 dsh-profile-web */
  name?: string
  /** 额外安装的第三方包，例如 { "my-dsh-plugin": "^0.1.0" } */
  dependencies?: Record<string, string>
  /** DSH 约定的扩展字段 */
  dsh?: {
    /** profile 自己的配置：启用了哪些组合包 */
    profile?: {
      bundles?: string[]
    }
    /** 组合包（bundle）的配置：补丁文件在哪 */
    bundle?: {
      /** 可以是一个相对路径，也可以是按顺序应用的路径数组 */
      patch?: string | string[]
    }
  }
  [key: string]: unknown
}

/** 一个成功加载的组合包层 */
export interface ProfileLayer {
  /** 组合包名，例如 @dsh-mini/dsh-web-app */
  packageName: string
  /** 组合包所在目录 */
  packageDir: string
  /** 补丁文件的绝对路径，按应用顺序排列 */
  patchPaths: string[]
  /** 所有补丁文件解析出来的补丁内容，按应用顺序拼在一起 */
  patches: Patch[]
}

/** 加载失败的组合包：启动时打印警告并跳过，不让整个 Host 崩溃 */
export interface SkippedBundle {
  /** 组合包名 */
  packageName: string
  /** 为什么跳过 */
  reason: string
}

/** 加载完成的一个 profile */
export interface Profile {
  /** profile 名字（目录名），例如 web */
  name: string
  /** profile 目录的绝对路径，例如 C:\Users\86136\.dsh-mini\profiles\web */
  dir: string
  /** 按 dsh.profile.bundles 顺序加载成功的组合包层 */
  layers: ProfileLayer[]
  /** 用户层补丁文件的绝对路径 */
  patchPath: string
  /** 用户层补丁内容；文件不存在时是空数组 */
  patches: Patch[]
  /** 被跳过的组合包及原因 */
  skippedBundles: SkippedBundle[]
}

/** 一个内置 profile 模板：首次使用该 profile 时，写入 package.json 的 dsh.profile.bundles */
export interface ProfileTemplate {
  readonly bundles: readonly string[]
}

/**
 * 首次打开时自动初始化的内置 profile 模板（对齐 DSH 的 PROFILE_TEMPLATES）。
 * mini 目前只有 web 一个模板；未来如果支持更多 profile（如 headless），在这里增加。
 */
export const PROFILE_TEMPLATES: Readonly<Record<string, ProfileTemplate>> = {
  web: {
    bundles: ['@dsh-mini/dsh-base', '@dsh-mini/dsh-web-app'],
  },
}

/**
 * 用 plugin 命令初始化没有内置模板的自定义 profile 时，默认启用的组合包
 * （对应 DSH 的 DEFAULT_PROFILE_BUNDLES）：只有最基础的 @dsh-mini/dsh-base。
 */
export const DEFAULT_PROFILE_BUNDLES: readonly string[] = ['@dsh-mini/dsh-base']

/**
 * 把路径开头的 ~ 展开成当前操作系统用户目录。
 * 例："~" / "~/foo" / "~\\foo" → join(homedir(), ...)；其他路径原样返回。
 */
function expandHomePath(path: string): string {
  if (path === '~') return homedir()
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homedir(), path.slice(2))
  return path
}

/**
 * 解析 dsh-mini 的 home 目录：所有 profile 都放在 <home>/profiles/<名字>/ 下。
 *
 * 优先级和 DSH 的 resolveDshHome 一致（只是名字换成了 mini 专用）：
 *   1. 调用方显式传入的 configured（最高优先级，测试或嵌入调用时用）；
 *   2. 环境变量 DSH_MINI_HOME（空白字符串当作没设置）；
 *   3. 默认 ~/.dsh-mini（Windows 是 C:\Users\<用户>\.dsh-mini）。
 *
 * 返回值会用 resolve() 规范成绝对路径，并支持 ~ / ~/xxx / ~\xxx 写法。
 * 注意：这里只计算路径，不会创建目录；也绝不会解析到真实 DSH 的 ~/.dsh。
 *
 * 真实示例（JSON 形式表达“调用参数 → 返回值”）：
 *   调用 { "configured": undefined, "env": {} }
 *     → "C:\\Users\\86136\\.dsh-mini"
 *   调用 { "configured": undefined, "env": { "DSH_MINI_HOME": "D:\\tmp\\dsh-mini-home" } }
 *     → "D:\\tmp\\dsh-mini-home"
 *   调用 { "configured": "D:\\another-home", "env": { "DSH_MINI_HOME": "D:\\tmp\\dsh-mini-home" } }
 *     → "D:\\another-home"（configured 优先于环境变量）
 */
export function resolveDshMiniHome(
  configured?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const fromEnv = env[DSH_MINI_HOME_ENV]
  // 环境变量为空或全是空格时当作没设置，避免 home 被解析成当前目录
  const envValue = fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : undefined
  const selected = configured ?? envValue ?? join(homedir(), DSH_MINI_HOME_DIR_NAME)
  return resolve(expandHomePath(selected))
}

/**
 * 把 profile 名字解析成绝对目录：<home>/profiles/<name>。
 *
 * 和 DSH 的 resolveProfileDir 一样，先校验名字，防止路径跳出 profiles 目录：
 *   - 不能是空字符串；
 *   - 不能包含 / 或 \；
 *   - 不能是 "."、".."、"node_modules"。
 * 注意：只返回路径，不检查目录是否存在，也不创建目录。
 *
 * 真实示例：
 *   resolveProfileDir("web", "C:\\Users\\86136\\.dsh-mini")
 *     → "C:\\Users\\86136\\.dsh-mini\\profiles\\web"
 *   resolveProfileDir("../etc", "C:\\Users\\86136\\.dsh-mini")
 *     → 抛错：dsh-mini: invalid profile name "../etc"
 *   resolveProfileDir("web")  // 不传 home 时用 resolveDshMiniHome()
 *     → 根据 DSH_MINI_HOME 或默认 ~/.dsh-mini 计算
 */
export function resolveProfileDir(name: string, home: string = resolveDshMiniHome()): string {
  if (
    name === ''
    || name.includes('/')
    || name.includes('\\')
    || name === '.'
    || name === '..'
    || name === 'node_modules'
  ) {
    throw new Error(`dsh-mini: invalid profile name ${JSON.stringify(name)}`)
  }
  return join(home, PROFILES_DIR, name)
}

/** 新初始化 profile 时写入的 cordis.patch.yml 模板：空的 YAML 数组 */
const PROFILE_PATCH_TEMPLATE = `# 这个 profile 的用户补丁层（在组合包补丁之后应用，优先级最高）。
# 顶层必须是 YAML 数组，可以写按 id 覆盖配置、disabled 禁用或 insert 插入插件行。
[]
`

/** 新初始化 profile 时写入的 pnpm-workspace.yaml 模板（和 DSH 的 profile 设置一致） */
const PROFILE_PNPM_WORKSPACE_TEMPLATE = `# profile 是一个独立的小 pnpm 项目：
# 执行 pnpm dsh-mini plugin --profile <名字> add <包> 时，pnpm 会把包装进本目录的 node_modules。
packages:
  - .

nodeLinker: hoisted
autoInstallPeers: false
`

/**
 * 初始化一个 profile 目录（对应 DSH 的 initProfile）：只创建缺失的文件，已有文件绝不覆盖。
 *
 * 会在 dir 下补齐三个文件：
 *   1. package.json：
 *        {
 *          "name": "dsh-profile-<目录名>",
 *          "private": true,
 *          "dependencies": {},
 *          "dsh": { "profile": { "bundles": [初始组合包列表] } }
 *        }
 *   2. cordis.patch.yml：空的用户补丁层（[]）；
 *   3. pnpm-workspace.yaml：packages: [.] + nodeLinker: hoisted + autoInstallPeers: false，
 *      让 pnpm 把 profile 当作独立项目，不会误用仓库根目录的 workspace。
 *
 * 因为每个文件都先检查 existsSync 再写，重复调用是安全的：
 * 已经初始化过的 profile 不会被重置，用户改过的内容不会被覆盖。
 *
 * 参数示例：
 *   dir     = "C:\\Users\\86136\\.dsh-mini\\profiles\\web"
 *   bundles = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
 * 执行后新增：
 *   C:\Users\86136\.dsh-mini\profiles\web\package.json
 *   C:\Users\86136\.dsh-mini\profiles\web\cordis.patch.yml
 *   C:\Users\86136\.dsh-mini\profiles\web\pnpm-workspace.yaml
 */
export function initProfile(dir: string, bundles: readonly string[]): void {
  // recursive: true 表示父目录不存在时一起创建，例如 profiles/ 还不存在也能创建
  mkdirSync(dir, { recursive: true })

  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    const manifest: ProfileManifest & { private: boolean } = {
      name: `dsh-profile-${basename(dir)}`,
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: [...bundles] } },
    }
    // 两空格缩进 + 结尾换行，和 writeProfileManifest、DSH 保持一致
    writeFileSync(manifestPath, JSON.stringify(manifest, undefined, 2) + '\n')
  }

  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  if (!existsSync(patchPath)) writeFileSync(patchPath, PROFILE_PATCH_TEMPLATE)

  const workspacePath = join(dir, 'pnpm-workspace.yaml')
  if (!existsSync(workspacePath)) writeFileSync(workspacePath, PROFILE_PNPM_WORKSPACE_TEMPLATE)
}

/** 读取一个目录里的 package.json（profile 目录或组合包目录都能用） */
export function readProfileManifest(dir: string): ProfileManifest {
  const path = join(dir, 'package.json')
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new Error(`读取 package.json 失败：${path}：${String(error)}`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`${path} 不是合法的 JSON：${String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${path} 的内容必须是 JSON 对象`)
  }
  return parsed as ProfileManifest
}

/** 把 profile 的 package.json 写回磁盘（两空格缩进 + 结尾换行，和 DSH 一致） */
export function writeProfileManifest(dir: string, manifest: ProfileManifest): void {
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, undefined, 2) + '\n')
}

/**
 * 把 dsh.bundle.patch 统一成字符串数组。
 * 例如 "./cordis.patch.yml" → ["./cordis.patch.yml"]；
 *      ["./a.yml", "./b.yml"] → ["./a.yml", "./b.yml"]。
 */
export function bundlePatchFiles(bundle: { patch?: unknown }): string[] {
  const declared = typeof bundle.patch === 'string' ? [bundle.patch] : bundle.patch
  if (!Array.isArray(declared) || !declared.every((file) => typeof file === 'string')) {
    throw new Error('dsh.bundle.patch 必须是文件路径，或文件路径数组')
  }
  return declared
}

/** 读一个补丁 YAML 文件，要求它解析出来是数组 */
function readPatchFile(file: string): Patch[] {
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    throw new Error(`读取补丁文件失败：${file}：${String(error)}`)
  }
  let parsed: unknown
  try {
    parsed = YAML.parse(raw) ?? []
  } catch (error) {
    throw new Error(`补丁文件 YAML 解析失败：${file}：${String(error)}`)
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`补丁文件的内容必须是 YAML 数组：${file}`)
  }
  return parsed as Patch[]
}

/**
 * 读取一个组合包声明的所有补丁文件，返回绝对路径和解析好的补丁内容。
 * 路径是相对组合包目录写的，例如 ./cordis.patch.yml。
 */
export function loadBundlePatches(packageDir: string, bundle: { patch?: unknown }): {
  patchPaths: string[]
  patches: Patch[]
} {
  const patchPaths = bundlePatchFiles(bundle).map((file) => join(packageDir, file))
  return {
    patchPaths,
    patches: patchPaths.flatMap((patchPath) => readPatchFile(patchPath)),
  }
}

/**
 * 在仓库内置的 bundles/* 目录里按包名找组合包。
 * 例如 @dsh-mini/dsh-base → D:\source\dsh-mini\bundles\base。
 */
function builtinBundleDir(packageName: string, rootDir: string): string | undefined {
  const bundlesDir = join(rootDir, 'bundles')
  if (!existsSync(bundlesDir)) return undefined

  for (const entry of readdirSync(bundlesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = join(bundlesDir, entry.name)
    const manifestPath = join(candidate, 'package.json')
    if (!existsSync(manifestPath)) continue
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name?: unknown }
      if (manifest.name === packageName) return candidate
    } catch {
      // 坏的 package.json 直接跳过，继续找下一个
    }
  }
  return undefined
}

/**
 * 从某个 package.json 所在位置出发，按 Node 的 node_modules 查找规则找包目录。
 * 这里不请求入口文件，只检查「这个目录下有没有 package.json」，
 * 所以不要求包在 exports 里导出 ./package.json。
 */
function packageDirFromAnchor(anchor: string, packageName: string): string | undefined {
  const require = createRequire(anchor)
  for (const searchPath of require.resolve.paths(packageName) ?? []) {
    const candidate = join(searchPath, packageName)
    if (existsSync(join(candidate, 'package.json'))) return candidate
  }
  return undefined
}

/**
 * 解析一个组合包的目录：
 *   1. 先找仓库内置 bundles/*；
 *   2. 再从 profile 目录的 node_modules 找（第三方安装的包）。
 * 两边都找不到返回 undefined（DSH 在这种情况直接抛错，由调用方决定是否跳过）。
 */
export function resolveBundleDir(packageName: string, rootDir: string, profileDir: string): string | undefined {
  const builtin = builtinBundleDir(packageName, rootDir)
  if (builtin) return builtin
  return packageDirFromAnchor(join(profileDir, 'package.json'), packageName)
}

/**
 * loadProfile 的选项。
 */
export interface LoadProfileOptions {
  /** false 时跳过用户层 cordis.patch.yml（patches 返回空数组），默认 true */
  userLayer?: boolean
  /** 指定 dsh-mini home 目录；不传时依次用 DSH_MINI_HOME、默认 ~/.dsh-mini */
  home?: string
}

/**
 * 加载一个 profile：定位 <home>/profiles/<名字>/ → 首次缺失时按模板自动初始化 →
 * 读取 package.json → 按 dsh.profile.bundles 顺序加载组合包补丁 → 最后加载用户层 cordis.patch.yml。
 *
 * 这里的「加载」只负责把配置文件读出来、解析成 JS 对象，还没有把补丁应用成最终插件行；
 * 应用补丁是下一步 profile-boot.ts 里调用 applyPatches() 的事。
 *
 * 参数说明：
 * @param profileName - profile 名字（home/profiles 下的目录名），例如 "web"。
 * @param rootDir - dsh-mini 仓库根目录，例如 "D:\\source\\dsh-mini"。
 *   目前仍用它在仓库内置的 bundles/ 里找组合包（以及后续解析内置插件依赖）；
 *   profile 目录本身已经不在 rootDir 下，而是位于 home 目录里。
 * @param options - 可选配置，默认 {}：
 *   - home：指定 dsh-mini home 目录；不传时依次取 process.env.DSH_MINI_HOME、默认 ~/.dsh-mini；
 *   - userLayer: true  → 读取 <profile目录>/cordis.patch.yml（默认行为）；
 *   - userLayer: false → 不读取用户层，patches 返回空数组（只保留各组合包的层）。
 * @returns Profile 对象：
 *   - name：profile 名字（目录名的最后一段，通常是 profileName）；
 *   - dir：profile 目录绝对路径（<home>/profiles/<名字>）；
 *   - layers：按 dsh.profile.bundles 顺序加载成功的组合包层，每层包含包名、目录、补丁文件路径和解析出的补丁；
 *   - patchPath：用户层补丁文件绝对路径（即使文件不存在也会返回这个路径）；
 *   - patches：用户层补丁内容；文件不存在或 userLayer=false 时是空数组；
 *   - skippedBundles：加载失败被跳过的组合包及原因（启动时会打印警告并继续）。
 *
 * 参数真实示例（JSON）：
 * ```json
 * {
 *   "profileName": "web",
 *   "rootDir": "D:\\source\\dsh-mini",
 *   "options": {
 *     "home": "D:\\tmp\\dsh-mini-home",
 *     "userLayer": true
 *   }
 * }
 * ```
 * 如果 options.home 不传，home 会按这个优先级解析（见 resolveDshMiniHome）：
 *   1. 环境变量 DSH_MINI_HOME（例如 DSH_MINI_HOME=D:\tmp\dsh-mini-home）；
 *   2. 默认 ~/.dsh-mini（Windows 例如 C:\Users\86136\.dsh-mini）。
 * 对应示例调用会去读：
 *   D:\tmp\dsh-mini-home\profiles\web\package.json
 *   D:\tmp\dsh-mini-home\profiles\web\cordis.patch.yml
 *
 * 首次运行自动初始化：
 *   如果 <home>/profiles/web/package.json 不存在，loadProfile 会按 PROFILE_TEMPLATES.web 调用 initProfile()，
 *   自动生成 package.json / cordis.patch.yml / pnpm-workspace.yaml；
 *   之后每次启动都只读取已有文件，不会覆盖用户修改过的内容。
 *   自动生成的 package.json（真实示例）：
 * ```json
 * {
 *   "name": "dsh-profile-web",
 *   "private": true,
 *   "dependencies": {},
 *   "dsh": {
 *     "profile": {
 *       "bundles": [
 *         "@dsh-mini/dsh-base",
 *         "@dsh-mini/dsh-web-app"
 *       ]
 *     }
 *   }
 * }
 * ```
 * 其它没有内置模板的 profile（例如 demo）不会自动初始化，会抛错并提示先运行：
 *   pnpm dsh-mini plugin --profile demo add <包名>
 *
 * 其中 dsh.profile.bundles 里的每个包名（组合包）会去两个地方找目录：
 *   1. 先找仓库内置的 bundles/ 目录（按各子目录 package.json 的 name 匹配）；
 *   2. 找不到再从 <profile目录>/node_modules 按 Node 规则找（第三方安装的组合包在这里）。
 * 组合包自己的 package.json 必须声明 dsh.bundle.patch，例如 bundles/base/package.json：
 * ```json
 * {
 *   "name": "@dsh-mini/dsh-base",
 *   "version": "0.1.0",
 *   "dsh": {
 *     "bundle": {
 *       "patch": "./cordis.patch.yml"
 *     }
 *   }
 * }
 * ```
 * patch 也可以是数组：{ "dsh": { "bundle": { "patch": ["./a.yml", "./b.yml"] } } }，
 * 表示按顺序读取并拼接多个补丁文件。
 *
 * 返回值真实示例（JSON，首次运行自动初始化后的完整结果：两个内置组合包层 + 空用户层）：
 * ```json
 * {
 *   "name": "web",
 *   "dir": "D:\\tmp\\dsh-mini-home\\profiles\\web",
 *   "layers": [
 *     {
 *       "packageName": "@dsh-mini/dsh-base",
 *       "packageDir": "D:\\source\\dsh-mini\\bundles\\base",
 *       "patchPaths": [
 *         "D:\\source\\dsh-mini\\bundles\\base\\cordis.patch.yml"
 *       ],
 *       "patches": [
 *         {
 *           "insert": [
 *             {
 *               "id": "host-webserver",
 *               "name": "@dsh-mini/dsh-host-webserver",
 *               "config": {
 *                 "port": 3100,
 *                 "title": "默认标题"
 *               }
 *             }
 *           ]
 *         }
 *       ]
 *     },
 *     {
 *       "packageName": "@dsh-mini/dsh-web-app",
 *       "packageDir": "D:\\source\\dsh-mini\\bundles\\web-app",
 *       "patchPaths": [
 *         "D:\\source\\dsh-mini\\bundles\\web-app\\cordis.patch.yml"
 *       ],
 *       "patches": [
 *         {
 *           "id": "host-webserver",
 *           "config": {
 *             "port": 3100,
 *             "title": "迷你版 DeepSeek Harness 666"
 *           }
 *         },
 *         {
 *           "insert": [
 *             {
 *               "id": "client-modules",
 *               "name": "@dsh-mini/dsh-client-modules"
 *             },
 *             {
 *               "id": "client-hmr",
 *               "name": "@dsh-mini/dsh-client-hmr"
 *             },
 *             {
 *               "id": "ui-react",
 *               "name": "@dsh-mini/dsh-client-ui-react"
 *             },
 *             {
 *               "id": "ui-slots",
 *               "name": "@dsh-mini/dsh-client-ui-slots"
 *             },
 *             {
 *               "id": "ui-renderer",
 *               "name": "@dsh-mini/dsh-client-ui-renderer"
 *             },
 *             {
 *               "id": "ui-layout",
 *               "name": "@dsh-mini/dsh-client-ui-layout"
 *             },
 *             {
 *               "id": "ui-sidebar",
 *               "name": "@dsh-mini/dsh-client-ui-sidebar"
 *             },
 *             {
 *               "id": "ui-plugin-manager",
 *               "name": "@dsh-mini/dsh-client-ui-plugin-manager"
 *             },
 *             {
 *               "id": "ui-demo-panel",
 *               "name": "@dsh-mini/dsh-client-ui-demo-panel"
 *             },
 *             {
 *               "id": "ui-demo-a-panel",
 *               "name": "@dsh-mini/dsh-client-ui-demo-a-panel"
 *             }
 *           ]
 *         }
 *       ]
 *     }
 *   ],
 *   "patchPath": "D:\\tmp\\dsh-mini-home\\profiles\\web\\cordis.patch.yml",
 *   "patches": [],
 *   "skippedBundles": []
 * }
 * ```
 * 如果之后用 plugin 命令安装第三方组合包（例如 dsh-mini-example-panel），layers 末尾会再多一层，
 * 其 packageDir/patchPaths 指向 <home>/profiles/web/node_modules/<包名>/...。
 *
 * 出错时的处理规则：
 *   - profile 名字不合法、自定义 profile 不存在、package.json 不是合法 JSON、
 *     dsh.profile.bundles 不是字符串数组、用户层 cordis.patch.yml 写错 → 直接抛错（启动配置本身有问题，尽早暴露）；
 *   - 某个组合包找不到、没有声明 dsh.bundle、补丁 YAML 写错 → 记到 skippedBundles 并跳过，
 *     由调用方（profile-boot.ts）打印警告后继续启动，不让整个 Host 崩溃。
 */
export function loadProfile(profileName: string, rootDir: string, options: LoadProfileOptions = {}): Profile {
  // ① 算出 profile 目录：
  //    home 优先取 options.home，其次环境变量 DSH_MINI_HOME，最后默认 ~/.dsh-mini；
  //    resolveProfileDir 顺便校验 profileName 是否合法，并拼出 <home>/profiles/<profileName>。
  // 例：默认 home = "C:\\Users\\86136\\.dsh-mini"（即 ~/.dsh-mini）、profileName = "web"
  //     → dir = "C:\\Users\\86136\\.dsh-mini\\profiles\\web"
  const home = options.home ?? resolveDshMiniHome()
  const dir = resolveProfileDir(profileName, home)
  const manifestPath = join(dir, 'package.json')

  // 首次运行自动初始化：如果 package.json 不存在：
  //   - web 这种内置模板 → 用模板里的 bundles 调用 initProfile 创建三个文件；
  //   - 没有内置模板的自定义 profile → 报错，提示用 plugin 命令先初始化。
  if (!existsSync(manifestPath)) {
    const template = Object.hasOwn(PROFILE_TEMPLATES, profileName) ? PROFILE_TEMPLATES[profileName] : undefined
    if (template === undefined) {
      throw new Error(
        `profile "${profileName}" 不存在：找不到 ${manifestPath}；`
        + `请先运行 pnpm dsh-mini plugin --profile ${profileName} add <包名> 初始化它`,
      )
    }
    initProfile(dir, template.bundles)
    // [profile] 已初始化 profile "C:\Users\86136\.dsh-mini\profiles\web"
    console.log(`[profile] 已初始化 profile "${dir}"`)
  }

  // ② 读取 <home>/profiles/<名字>/package.json，取出 dsh.profile.bundles 列表。
  // 例：自动初始化后的 web profile → bundles = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
  const manifest = readProfileManifest(dir)
  // 没有写 dsh.profile.bundles 时当作空数组（没有任何组合包层）
  const bundles = manifest.dsh?.profile?.bundles ?? []
  // 校验类型：必须是字符串数组，否则抛错提示用户配置写错了
  if (!Array.isArray(bundles) || !bundles.every((item) => typeof item === 'string')) {
    throw new Error(`profile "${profileName}" 的 dsh.profile.bundles 必须是字符串数组`)
  }

  // ③ 按 bundles 的顺序逐个加载组合包补丁。
  // layers 收集加载成功的层，保持 bundles 里的先后顺序（后面的层优先级更高）；
  // skippedBundles 收集加载失败的组合包，稍后由调用方打印警告。
  const layers: ProfileLayer[] = []
  const skippedBundles: SkippedBundle[] = []

  for (const packageName of bundles) {
    // 每个组合包单独 try/catch：一个坏了只跳过它，不影响其他组合包继续加载
    try {
      // 3.1 找组合包目录：先仓库内置 bundles/，再 <profile目录>/node_modules
      // 例：@dsh-mini/dsh-base → D:\source\dsh-mini\bundles\base
      const packageDir = resolveBundleDir(packageName, rootDir, dir)
      if (!packageDir) {
        throw new Error(`找不到组合包 ${packageName}（已检查仓库 bundles/ 和 profile 的 node_modules）`)
      }
      // 3.2 读组合包自己的 package.json，取出 dsh.bundle 配置
      const bundleManifest = readProfileManifest(packageDir)
      const bundle = bundleManifest.dsh?.bundle
      if (!bundle) {
        throw new Error(`包 ${packageName} 的 package.json 没有声明 dsh.bundle`)
      }
      // 3.3 读取 dsh.bundle.patch 指向的所有 YAML 文件：
      //     patchPaths 是这些文件的绝对路径；patches 是解析出来、按顺序拼在一起的补丁数组
      // 例：patchPaths = ["D:\\source\\dsh-mini\\bundles\\base\\cordis.patch.yml"]
      //     patches = [{ insert: [{ id: "host-webserver", ... }] }]
      const { patchPaths, patches } = loadBundlePatches(packageDir, bundle)
      layers.push({ packageName, packageDir, patchPaths, patches })
    } catch (error) {
      // 这个组合包加载失败：记下包名和原因，继续处理下一个组合包
      skippedBundles.push({
        packageName,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }

  // ④ 最后读取用户层 <profile目录>/cordis.patch.yml。
  // patchPath 总是返回这个路径；
  // 只有 options.userLayer 不是 false 且文件确实存在时才解析内容，否则 patches 是空数组。
  // 例：initProfile 创建的 cordis.patch.yml 内容是 "[]" → 解析结果为 []
  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  const patches = options.userLayer !== false && existsSync(patchPath) ? readPatchFile(patchPath) : []

  // ⑤ 汇总成 Profile 对象返回。
  // name 取目录名的最后一段（"web"）；正常情况下和传入的 profileName 一样。
  return { name: basename(dir), dir, layers, patchPath, patches, skippedBundles }
}
