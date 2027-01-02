/**
 * 精简版 profile 加载器（对应 DSH packages/boot/app-boot/src/profile.ts）。
 *
 * ── 先理解 profile 是什么 ───────────────────────────────────────────────
 * profile 是用户的一套启动配置目录，mini 把它放在仓库里的 profiles/<名字>/，
 * 例如 profiles/web/。目录里有：
 *
 *   profiles/web/
 *   ├── package.json          # dsh.profile.bundles 列出启用了哪些组合包，dependencies 放额外安装的第三方包
 *   ├── cordis.patch.yml      # 用户自己的补丁层，最后应用，优先级最高
 *   └── node_modules/         # 执行 pnpm dsh-mini plugin ... add 后，第三方包安装到这里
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
 *     → profiles/<名字>/cordis.patch.yml（用户层，最后应用）
 *     → profile-boot.ts 把它们交给 applyPatches 得到最终插件行
 *
 * ── 组合包去哪里找？ ────────────────────────────────────────────────────
 * 和 DSH 一样分两级：
 *   1. 先找仓库内置的 bundles/*（例如 bundles/base、bundles/web-app）；
 *   2. 找不到再从 profile 的 node_modules 解析（第三方安装的 bundle 在这里）。
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import YAML from 'yaml'
import type { Patch } from './patch.ts'

/** profile 目录里的用户补丁文件名（和 DSH 一致） */
export const PROFILE_PATCH_FILENAME = 'cordis.patch.yml'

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
  /** profile 目录的绝对路径，例如 D:\source\dsh-mini\profiles\web */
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
 * 加载一个 profile：读取 package.json → 按 dsh.profile.bundles 顺序加载组合包补丁 →
 * 最后加载 profile 自己的 cordis.patch.yml。
 *
 * 这里的「加载」只负责把配置文件读出来、解析成 JS 对象，还没有把补丁应用成最终插件行；
 * 应用补丁是下一步 profile-boot.ts 里调用 applyPatches() 的事。
 *
 * 参数说明：
 * @param profileName - profile 名字，对应 profiles/ 下的目录名，例如 "web"。
 * @param rootDir - 仓库根目录，例如 "D:\\source\\dsh-mini"。
 *   profile 目录就是 join(rootDir, 'profiles', profileName)。
 * @param options - 可选开关，默认 {}（即 userLayer 为 true，会加载用户层）。
 *   - userLayer: true  → 读取 profiles/<名字>/cordis.patch.yml（默认行为）；
 *   - userLayer: false → 不读取用户层，patches 返回空数组（只保留各组合包的层）。
 * @returns Profile 对象：
 *   - name：profile 名字（目录名的最后一段，通常是 profileName）；
 *   - dir：profile 目录绝对路径；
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
 *   "options": { "userLayer": true }
 * }
 * ```
 * 对应调用时，函数会去读：
 *   D:\source\dsh-mini\profiles\web\package.json
 *   D:\source\dsh-mini\profiles\web\cordis.patch.yml
 *
 * 实际读取的 profiles/web/package.json（本仓库真实内容）：
 * ```json
 * {
 *   "name": "dsh-profile-web",
 *   "private": true,
 *   "dsh": {
 *     "profile": {
 *       "bundles": [
 *         "@dsh-mini/dsh-base",
 *         "@dsh-mini/dsh-web-app",
 *         "dsh-mini-example-panel"
 *       ]
 *     }
 *   },
 *   "dependencies": {
 *     "dsh-mini-example-panel": "link:D:/source/dsh-mini/examples/third-party-panel"
 *   }
 * }
 * ```
 * 其中 dsh.profile.bundles 里的每个包名（组合包）会去两个地方找目录：
 *   1. 先找仓库内置的 bundles/ 目录（按各子目录 package.json 的 name 匹配）；
 *   2. 找不到再从 profiles/web/node_modules 按 Node 规则找（第三方安装的组合包在这里）。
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
 * 返回值真实示例（JSON，完整内容是三个组合包层 + 用户层；下面是本仓库 profiles/web 的实际加载结果）：
 * ```json
 * {
 *   "name": "web",
 *   "dir": "D:\\source\\dsh-mini\\profiles\\web",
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
 *     },
 *     {
 *       "packageName": "dsh-mini-example-panel",
 *       "packageDir": "D:\\source\\dsh-mini\\profiles\\web\\node_modules\\dsh-mini-example-panel",
 *       "patchPaths": [
 *         "D:\\source\\dsh-mini\\profiles\\web\\node_modules\\dsh-mini-example-panel\\cordis.patch.yml"
 *       ],
 *       "patches": [
 *         {
 *           "insert": [
 *             {
 *               "id": "third-party-panel",
 *               "name": "dsh-mini-example-panel"
 *             }
 *           ]
 *         }
 *       ]
 *     }
 *   ],
 *   "patchPath": "D:\\source\\dsh-mini\\profiles\\web\\cordis.patch.yml",
 *   "patches": [],
 *   "skippedBundles": []
 * }
 * ```
 *
 * 出错时的处理规则：
 *   - profile 目录不存在、package.json 不是合法 JSON、dsh.profile.bundles 不是字符串数组、
 *     用户层 cordis.patch.yml 写错 → 直接抛错（启动配置本身有问题，尽早暴露）；
 *   - 某个组合包找不到、没有声明 dsh.bundle、补丁 YAML 写错 → 记到 skippedBundles 并跳过，
 *     由调用方（profile-boot.ts）打印警告后继续启动，不让整个 Host 崩溃。
 */
export function loadProfile(profileName: string, rootDir: string, options: { userLayer?: boolean } = {}): Profile {
  // ① 算出 profile 目录并确认它存在。
  // 例：profileName = "web"、rootDir = "D:\\source\\dsh-mini"
  //     → dir = "D:\\source\\dsh-mini\\profiles\\web"
  const dir = join(rootDir, 'profiles', profileName)
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`profile "${profileName}" 不存在：找不到 ${manifestPath}`)
  }

  // ② 读取 profiles/<名字>/package.json，取出 dsh.profile.bundles 列表。
  // 例：上面的真实示例 JSON → bundles = ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app", "dsh-mini-example-panel"]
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
      // 3.1 找组合包目录：先仓库内置 bundles/，再 profiles/<名字>/node_modules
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

  // ④ 最后读取用户层 profiles/<名字>/cordis.patch.yml。
  // patchPath 总是返回这个路径；
  // 只有 options.userLayer 不是 false 且文件确实存在时才解析内容，否则 patches 是空数组。
  // 例：profiles/web/cordis.patch.yml 目前全部是注释 → YAML.parse 返回 null → readPatchFile 转成 []
  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  const patches = options.userLayer !== false && existsSync(patchPath) ? readPatchFile(patchPath) : []

  // ⑤ 汇总成 Profile 对象返回。
  // name 取目录名的最后一段（"web"）；正常情况下和传入的 profileName 一样。
  return { name: basename(dir), dir, layers, patchPath, patches, skippedBundles }
}
