/**
 * 迷你 Loader：把 YAML 插件行里的「包名」变成真正能运行的文件，再交给 Cordis 启动。
 * （对应 DSH 的 @deepseek-ai/cordis-plugin-loader）
 *
 * 先看一个具体例子。YAML 里的一行插件配置长这样：
 *
 *   { id: 'ui-sidebar', name: '@dsh-mini/dsh-client-ui-sidebar' }
 *
 * Loader 拿着这个包名，按下面的顺序做事：
 *
 *   第 1 步：找到这个包对应的入口文件。
 *            开发模式（pnpm run dev，tsx 启动）：
 *              @dsh-mini/dsh-client-ui-sidebar
 *                → tsconfig.base.json 的 paths 表
 *                → packages/client/ui-sidebar/src/index.ts（直接跑 TS 源码）
 *            生产模式（pnpm start，Node 启动）：
 *              @dsh-mini/dsh-client-ui-sidebar
 *                → bundles/web-app/package.json 的 node_modules
 *                → packages/client/ui-sidebar/lib/index.js（提前构建好的 JS）
 *            第三方插件（装到 profiles/web/node_modules 的包）：
 *              开发模式和生产模式都会按 node_modules 规则，从解析基准
 *              （profiles/web/package.json 或 bundles/web-app/package.json）找到它构建好的 lib/index.js；
 *              因为第三方包不在 tsconfig.base.json 的 paths 表里，开发模式找不到源码时会自动回退。
 *
 *   第 2 步：import 这个文件，拿到它导出的两样东西：
 *              inject：这个插件依赖哪些服务，例如 ['slots']
 *              apply ：服务准备好以后要执行的启动函数
 *
 *   第 3 步：从这个文件所在目录往上找，找到这个包自己的 package.json，
 *            记下包目录（packageDir）和 package.json 内容（client-modules 之后要用）。
 *
 *   第 4 步：所有插件行都完成第 1～3 步后，再把它们逐个交给 Cordis 启动（ctx.plugin）。
 *
 * 为什么第 4 步要等所有插件都找到以后再做？
 *   因为 YAML 靠前的 client-modules 启动时，要读取“全部插件”的名单；
 *   如果找到一行就马上启动它，后面还没找到的插件就看不到了。
 *
 * 建议的阅读顺序：
 *   1. 先看下面的 createLoader，重点看里面的 load()，那就是主流程；
 *   2. 看到 resolvePluginFile / findPackageJson 时再翻到文件末尾看它们的实现。
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { PluginHandle, PluginScope, RootContext } from './index.ts'

/** YAML 里的一条插件行（多层补丁叠加后的结果）。
 *
 * 真实数据示例（默认 Web 配置里的两条）：
 *   { "id": "host-webserver", "name": "@dsh-mini/dsh-host-webserver", "config": { "port": 3100, "title": "迷你版 DeepSeek Harness 666" } }
 *   { "id": "ui-sidebar", "name": "@dsh-mini/dsh-client-ui-sidebar" }
 */
export interface LoaderRow {
  /** 插件编号，例如 'ui-sidebar' */
  id: string
  /** 要加载的包名，例如 '@dsh-mini/dsh-client-ui-sidebar' */
  name?: string
  /** 插件配置，会作为 meta.config 传给插件的 apply */
  config?: Record<string, unknown>
  /** 被禁止时为 true，Loader 会直接跳过这一行 */
  disabled?: boolean
}

/** Loader 会读取的 package.json 字段 */
export interface PackageJson {
  /** 包名，例如 '@dsh-mini/dsh-client-ui-sidebar' */
  name: string
  /** Host 入口文件，例如 'lib/index.js' */
  main?: string
  /** exports 导出表，例如 { '.': ..., './client': './lib/client.js' } */
  exports?: Record<string, unknown>
  /** 插件声明；dsh.client.platform 为 'web' 表示它有浏览器半边 */
  dsh?: {
    client?: {
      platform?: string
      entry?: string
      inject?: string[]
      immediately?: boolean
    }
  }
  /** mini 自己的扩展字段，例如 toggleable 表示可以在插件管理页启停 */
  mini?: {
    toggleable?: boolean
  }
}

/** Loader 成功加载一个插件后记录下来的信息。
 *
 * 真实数据示例（开发模式加载 ui-sidebar 后）：
 * {
 *   "id": "ui-sidebar",
 *   "options": {
 *     "name": "@dsh-mini/dsh-client-ui-sidebar",
 *     "config": {}
 *   },
 *   "baseUrl": "D:\\source\\dsh-mini\\tsconfig.base.json",
 *   "moduleUrl": "file:///D:/source/dsh-mini/packages/client/ui-sidebar/src/index.ts",
 *   "packageDir": "D:\\source\\dsh-mini\\packages\\client\\ui-sidebar",
 *   "packageJson": {
 *     "name": "@dsh-mini/dsh-client-ui-sidebar",
 *     "main": "lib/index.js",
 *     "exports": {
 *       ".": { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
 *       "./client": { "types": "./lib/types/client/index.d.ts", "default": "./lib/client.js" },
 *       "./src/*": "./src/*",
 *       "./package.json": "./package.json"
 *     },
 *     "dsh": { "client": { "platform": "web" } }
 *   }
 * }
 * 说明：handle 是 Cordis 启动插件后返回的对象（含 dispose 函数），不是 JSON，这里没写。
 */
export interface LoaderEntry {
  /** 插件行里的 id，例如 'ui-sidebar' */
  id: string
  /** 插件行里的包名和配置 */
  options: {
    name: string
    config: Record<string, unknown>
  }
  /**
   * 实际命中的解析基准：
   *   - 开发模式走 tsconfig paths 时是 tsconfig.base.json；
   *   - 从 node_modules 解析时是那个 package.json（例如 profiles/web/package.json）。
   */
  baseUrl: string
  /** 实际加载的文件地址（开发是 src/index.ts，生产是 lib/index.js） */
  moduleUrl: string
  /** 插件包所在的文件夹 */
  packageDir: string
  /** 插件包的 package.json 内容 */
  packageJson: PackageJson
  /** Cordis 启动插件后返回的控制对象，调用 dispose() 可以停用插件 */
  handle?: PluginHandle
}

/** 创建 Loader 时传入的参数。
 *
 * 真实数据示例（profile-boot.ts 调用 createLoader 时传入）：
 * {
 *   "baseUrls": [
 *     "D:\\source\\dsh-mini\\profiles\\web\\package.json",
 *     "D:\\source\\dsh-mini\\bundles\\web-app\\package.json"
 *   ],
 *   "rootDir": "D:\\source\\dsh-mini",
 *   "source": true
 * }
 */
export interface LoaderOptions {
  /**
   * 找包的起点文件列表（写完整路径，按顺序尝试，先命中的优先）。
   * 例如第一项是 profiles/web/package.json（第三方安装的包在这里），
   * 第二项是 bundles/web-app/package.json（仓库内置插件在这里）。
   * Node 会从每个 package.json 所在目录开始往外找 node_modules。
   */
  baseUrls: string[]
  /** 项目根目录，启动插件时会作为 meta.rootDir 传给插件 */
  rootDir: string
  /** true 表示开发模式（tsx 运行 TS 源码）；false/不传表示生产模式（Node 运行 lib 产物） */
  source?: boolean
}

/** Loader 对外的两个方法 */
export interface Loader {
  /** 读取已加载的插件记录（按 YAML 里的顺序；被禁用或加载失败的不在里面） */
  entries(): LoaderEntry[]
  /** 加载一组 YAML 插件行 */
  load(rows: LoaderRow[]): Promise<void>
}

/** 插件文件（Host 半边）导出的内容 */
interface HostPluginModule {
  inject?: string[]
  apply: (scope: PluginScope, meta?: unknown) => void
}

/** 准备阶段的插件：entry 用来记录信息，inject/apply 用来启动。
 *
 * 真实数据示例（ui-sidebar 的 prepared 项）：
 * {
 *   "entry": { "id": "ui-sidebar", "options": { ... }, "packageDir": "...", "packageJson": { ... } },
 *   "inject": ["slots", "layout", "react"],
 *   "apply": "(函数，不是 JSON：插件导出的 apply)"
 * }
 */
interface PreparedPlugin {
  entry: LoaderEntry
  inject: readonly string[]
  apply: HostPluginModule['apply']
}

/** 创建 Loader */
export function createLoader(ctx: RootContext, options: LoaderOptions): Loader {
  // 这里保存所有加载成功的插件记录，entries() 返回的就是这个数组。
  // 真实数据示例（加载完 ui-sidebar 后，数组里会多出这样一项）：
  // [
  //   {
  //     "id": "ui-sidebar",
  //     "options": { "name": "@dsh-mini/dsh-client-ui-sidebar", "config": {} },
  //     "baseUrl": "D:\\source\\dsh-mini\\tsconfig.base.json",
  //     "moduleUrl": "file:///D:/source/dsh-mini/packages/client/ui-sidebar/src/index.ts",
  //     "packageDir": "D:\\source\\dsh-mini\\packages\\client\\ui-sidebar",
  //     "packageJson": { "name": "@dsh-mini/dsh-client-ui-sidebar", "dsh": { "client": { "platform": "web" } }, ... }
  //   }
  // ]
  const entries: LoaderEntry[] = []

  /**
   * 主流程：加载一组插件行。
   * 分两轮：第一轮把每行都找到并 import；第二轮再统一交给 Cordis 启动。
   */
  async function load(rows: LoaderRow[]): Promise<void> {
    // rows 的真实示例（profile-boot.ts 读取 YAML 后传来的数组，只截取几条）：
    // [
    //   { "id": "host-webserver", "name": "@dsh-mini/dsh-host-webserver", "config": { "port": 3100, "title": "迷你版 DeepSeek Harness 666" } },
    //   { "id": "client-modules", "name": "@dsh-mini/dsh-client-modules" },
    //   { "id": "ui-sidebar", "name": "@dsh-mini/dsh-client-ui-sidebar" }
    // ]
    //
    // prepared 的真实示例（第一轮结束后，每项都是 PreparedPlugin）：
    // [
    //   {
    //     "entry": { "id": "ui-sidebar", "options": { ... }, "packageDir": "...", "packageJson": { ... } },
    //     "inject": ["slots", "layout", "react"],
    //     "apply": "(函数 apply)"
    //   }
    // ]
    const prepared: PreparedPlugin[] = []

    // ── 第一轮：逐行处理，先收齐所有插件 ──────────────────────────────
    for (const row of rows) {
      const plugin = await preparePlugin(row)
      if (!plugin) continue // 被禁用、缺包名或加载失败，跳过
      entries.push(plugin.entry)
      prepared.push(plugin)
    }

    // ── 第二轮：所有插件都找到了，再按 YAML 顺序启动 ──────────────────
    for (const plugin of prepared) {
      // plugin 就是 prepared 里的一项，例如 ui-sidebar：
      // {
      //   "entry": { "id": "ui-sidebar", "options": { "name": "@dsh-mini/dsh-client-ui-sidebar", "config": {} }, ... },
      //   "inject": ["slots", "layout", "react"],
      //   "apply": "(函数 apply)"
      // }
      const { entry, inject, apply } = plugin
      // ctx.plugin 会把插件交给 Cordis 管理：
      // 等 inject 里写的服务都准备好后，Cordis 会调用 apply(scope, meta)。
      // ctx.plugin 会立刻返回控制对象，不需要 await。
      //
      // 实际传给 ctx.plugin 的对象（以 host-webserver 为例）：
      // {
      //   "id": "host-webserver",
      //   "name": "@dsh-mini/dsh-host-webserver",
      //   "inject": ["browserManifest"],
      //   "apply": "(函数 apply)",
      //   "meta": {
      //     "config": { "port": 3100, "title": "迷你版 DeepSeek Harness 666" },
      //     "rootDir": "D:\\source\\dsh-mini"
      //   }
      // }
      entry.handle = ctx.plugin({
        id: entry.id,
        name: entry.options.name,
        inject,
        apply,
        meta: {
          config: entry.options.config,
          rootDir: options.rootDir,
        },
      })
    }
  }

  /**
   * 处理一条插件行：跳过无效行 → 找到文件 → import → 找 package.json。
   * 成功返回 PreparedPlugin；失败打印警告并返回 null。
   */
  async function preparePlugin(row: LoaderRow): Promise<PreparedPlugin | null> {
    // row 真实示例：{ "id": "ui-sidebar", "name": "@dsh-mini/dsh-client-ui-sidebar" }
    if (row.disabled) return null

    if (!row.name) {
      console.warn(`[loader] 插件行 ${row.id} 缺少 name（包名），跳过`)
      return null
    }

    const packageName = row.name

    try {
      // 第 1 步：根据运行模式，把包名变成文件地址，同时记下实际命中的解析基准
      const { moduleUrl, baseUrl } = resolvePluginFile(packageName, options)

      // 第 2 步：import 文件，执行它并拿到 inject / apply。
      // mod 真实示例（插件文件导出 inject 和 apply）：
      // {
      //   "inject": ["slots", "layout", "react"],
      //   "apply": "(函数 apply)"
      // }
      const mod = await import(moduleUrl) as HostPluginModule
      if (typeof mod.apply !== 'function') {
        throw new Error(`模块没有导出 apply 函数：${moduleUrl}`)
      }

      // 第 3 步：找到这个包自己的 package.json 和包目录
      const { dir, pkg } = findPackageJson(moduleUrl, packageName)

      // entry 的真实示例见上面 LoaderEntry 注释；这里把刚刚查到的值填进去
      const entry: LoaderEntry = {
        id: row.id,
        options: {
          name: packageName,
          config: row.config ?? {},
        },
        baseUrl,
        moduleUrl,
        packageDir: dir,
        packageJson: pkg,
      }

      return {
        entry,
        inject: mod.inject ?? [],
        apply: mod.apply,
      }
    } catch (error) {
      // 一个插件加载失败，不影响其他插件继续启动
      console.warn(`[loader] 加载插件失败：${row.id} (${packageName})`, error)
      return null
    }
  }

  return {
    entries() {
      return entries
    },
    load,
  }
}

/**
 * 把「插件包名」变成「真正要 import 的文件地址」。
 *
 * 为什么要这个函数？
 *   YAML 插件行里只写包名，例如 '@dsh-mini/dsh-client-ui-sidebar'；
 *   但 import() 需要知道具体是哪个文件，例如
 *   'file:///D:/source/dsh-mini/packages/client/ui-sidebar/src/index.ts'。
 *   这个函数就负责查清楚：文件在哪、是通过哪张「对照表 / node_modules」找到的。
 *
 * ── 入参真实示例 ─────────────────────────────────────────────────────────
 * 参数 1：packageName（要加载的包名）
 *   "packageName": "@dsh-mini/dsh-client-ui-sidebar"
 *   或第三方插件：
 *   "packageName": "dsh-mini-example-panel"
 *
 * 参数 2：options（创建 Loader 时传入的 LoaderOptions）
 *   {
 *     "baseUrls": [
 *       "D:\\source\\dsh-mini\\profiles\\web\\package.json",
 *       "D:\\source\\dsh-mini\\bundles\\web-app\\package.json"
 *     ],
 *     "rootDir": "D:\\source\\dsh-mini",
 *     "source": true
 *   }
 *
 * ── 查找顺序（分两种情况）──────────────────────────────────────────────
 * 情况 A：options.source === true（开发模式，pnpm run dev 用 tsx 启动）
 *   第 1 步：先交给 import.meta.resolve(packageName)。
 *            tsx 会读取 tsconfig.base.json 的 paths 表：
 *              '@dsh-mini/dsh-client-ui-sidebar' → './packages/client/ui-sidebar/src'
 *            所以内置插件会直接找到 src/index.ts 源码。
 *   第 2 步：如果上面找不到（例如第三方插件不在 paths 表里），不要报错，
 *            继续走下面的情况 B，从 node_modules 找第三方包构建好的 lib/index.js。
 *
 * 情况 B：options.source 为 false（生产模式），或者开发模式里第 1 步没找到
 *   按 options.baseUrls 的顺序逐个尝试，先命中的先用：
 *   - createRequire(baseUrl).resolve(packageName) 的意思是
 *     「假设我站在 baseUrl 这个文件里找包」；
 *   - Node 会从 baseUrl 所在目录开始，一层层往外找 node_modules；
 *   - .resolve(包名) 只查文件路径，不执行文件。
 *
 * ── 返回值真实示例 ───────────────────────────────────────────────────────
 * 返回 { moduleUrl, baseUrl }：
 *   moduleUrl：最终交给 import() 的文件地址；
 *   baseUrl  ：这个包是从哪张「对照表 / 解析基准」找到的，记录到 loader.entries() 方便排查。
 *
 * 示例 1：开发模式，内置插件走 tsconfig paths（找到 src 源码）
 * {
 *   "moduleUrl": "file:///D:/source/dsh-mini/packages/client/ui-sidebar/src/index.ts",
 *   "baseUrl": "D:\\source\\dsh-mini\\tsconfig.base.json"
 * }
 *
 * 示例 2：生产模式，内置插件走 bundles/web-app 的 node_modules（找到 lib 产物）
 * {
 *   "moduleUrl": "file:///D:/source/dsh-mini/packages/client/ui-sidebar/lib/index.js",
 *   "baseUrl": "D:\\source\\dsh-mini\\bundles\\web-app\\package.json"
 * }
 *
 * 示例 3：开发或生产模式，第三方插件走 profile 的 node_modules
 * {
 *   "moduleUrl": "file:///D:/source/dsh-mini/examples/third-party-panel/lib/index.js",
 *   "baseUrl": "D:\\source\\dsh-mini\\profiles\\web\\package.json"
 * }
 *
 * 如果所有办法都找不到，会抛出错误，例如：
 *   "找不到插件包 not-exist-plugin（tsconfig paths 和 以下解析基准都试过了：...）"
 * 上层 preparePlugin 会 catch 住这个错误，打印警告并跳过这一行插件。
 */
function resolvePluginFile(packageName: string, options: LoaderOptions): { moduleUrl: string; baseUrl: string } {
  if (options.source) {
    // 情况 A 第 1 步：开发模式优先通过 tsconfig paths 找源码。
    // 以 packageName = '@dsh-mini/dsh-client-ui-sidebar' 为例，
    // tsconfig.base.json 里写着：
    //   "@dsh-mini/dsh-client-ui-sidebar": ["./packages/client/ui-sidebar/src"]
    // 所以下面的 import.meta.resolve 会返回：
    //   "file:///D:/source/dsh-mini/packages/client/ui-sidebar/src/index.ts"
    try {
      return {
        moduleUrl: import.meta.resolve(packageName),
        baseUrl: join(options.rootDir, 'tsconfig.base.json'),
      }
    } catch {
      // 找不到（常见原因是第三方插件不在 tsconfig 的 paths 表里）。
      // 这里故意不报错，继续往下从 node_modules 找它已经构建好的 lib/index.js。
    }
  }

  // 情况 B：生产模式，或开发模式里第三方插件的回退。
  // 以 options.baseUrls 的第一项 profiles/web/package.json 为例：
  //   createRequire("D:\\source\\dsh-mini\\profiles\\web\\package.json")
  //   .resolve("dsh-mini-example-panel")
  // 会得到：
  //   "D:\\source\\dsh-mini\\examples\\third-party-panel\\lib\\index.js"
  // 然后 pathToFileURL 把它转成 import() 能用的 file:///... 地址。
  const failures: string[] = []
  for (const baseUrl of options.baseUrls) {
    try {
      const diskPath = createRequire(baseUrl).resolve(packageName)
      // import() 需要的是 file:///... 这种 URL，这里把 Windows 路径（D:\...）转一下。
      // 返回示例（生产）：'file:///D:/source/dsh-mini/packages/client/ui-sidebar/lib/index.js'
      return { moduleUrl: pathToFileURL(diskPath).href, baseUrl }
    } catch (error) {
      // 这个基准下没找到，记下原因，继续试下一个 baseUrl
      failures.push(`${baseUrl}：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // 所有解析基准都试过了还是没找到，把每个基准的失败原因一起抛出去
  throw new Error(
    `找不到插件包 ${packageName}（${options.source ? 'tsconfig paths 和 ' : ''}以下解析基准都试过了：${failures.join('；')}）`,
  )
}

/**
 * 从模块文件所在目录开始，一层层往上找 package.json。
 * 找到的 package.json 的 name 必须等于插件行里的包名，防止找错包。
 *
 * 返回示例（ui-sidebar）：
 * {
 *   "dir": "D:\\source\\dsh-mini\\packages\\client\\ui-sidebar",
 *   "pkg": {
 *     "name": "@dsh-mini/dsh-client-ui-sidebar",
 *     "main": "lib/index.js",
 *     "exports": { ... },
 *     "dsh": { "client": { "platform": "web" } }
 *   }
 * }
 */
function findPackageJson(moduleUrl: string, packageName: string): { dir: string; pkg: PackageJson } {
  // 例如 moduleUrl 是 .../packages/client/ui-sidebar/src/index.ts，
  // fileURLToPath 先把 file:///... 变回磁盘路径，dirname 再取出所在目录 .../src
  let dir = dirname(fileURLToPath(moduleUrl))

  while (true) {
    const packageJsonPath = join(dir, 'package.json')

    if (existsSync(packageJsonPath)) {
      const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as PackageJson
      if (pkg.name === packageName) {
        // 找到了：返回包目录和 package.json 内容
        return { dir, pkg }
      }
    }

    // 当前目录没有，就去上一级目录继续找
    const parent = dirname(dir)
    if (parent === dir) {
      // 已经到磁盘根目录，还是没找到
      throw new Error(`从 ${moduleUrl} 向上找不到包 ${packageName} 的 package.json`)
    }
    dir = parent
  }
}
