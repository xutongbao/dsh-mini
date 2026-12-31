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
 *     → main.ts 把它们交给 applyPatches 得到最终插件行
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
 * 组合包找不到或补丁坏了只会记到 skippedBundles，由调用方打印警告并继续启动；
 * profile 自己的 package.json 或 cordis.patch.yml 写错会直接抛错，方便尽早发现问题。
 */
export function loadProfile(profileName: string, rootDir: string, options: { userLayer?: boolean } = {}): Profile {
  const dir = join(rootDir, 'profiles', profileName)
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`profile "${profileName}" 不存在：找不到 ${manifestPath}`)
  }

  const manifest = readProfileManifest(dir)
  const bundles = manifest.dsh?.profile?.bundles ?? []
  if (!Array.isArray(bundles) || !bundles.every((item) => typeof item === 'string')) {
    throw new Error(`profile "${profileName}" 的 dsh.profile.bundles 必须是字符串数组`)
  }

  const layers: ProfileLayer[] = []
  const skippedBundles: SkippedBundle[] = []

  for (const packageName of bundles) {
    try {
      const packageDir = resolveBundleDir(packageName, rootDir, dir)
      if (!packageDir) {
        throw new Error(`找不到组合包 ${packageName}（已检查仓库 bundles/ 和 profile 的 node_modules）`)
      }
      const bundleManifest = readProfileManifest(packageDir)
      const bundle = bundleManifest.dsh?.bundle
      if (!bundle) {
        throw new Error(`包 ${packageName} 的 package.json 没有声明 dsh.bundle`)
      }
      const { patchPaths, patches } = loadBundlePatches(packageDir, bundle)
      layers.push({ packageName, packageDir, patchPaths, patches })
    } catch (error) {
      skippedBundles.push({
        packageName,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const patchPath = join(dir, PROFILE_PATCH_FILENAME)
  const patches = options.userLayer !== false && existsSync(patchPath) ? readPatchFile(patchPath) : []

  return { name: basename(dir), dir, layers, patchPath, patches, skippedBundles }
}
