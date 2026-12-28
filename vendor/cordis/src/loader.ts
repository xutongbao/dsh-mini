/**
 * 迷你 Loader：按插件行里的包名加载 Host 插件（对应 DSH 的 @deepseek-ai/cordis-plugin-loader）。
 *
 * ── 新手对照：普通 SPA 和 dsh-mini 怎么找模块？────────────────────────
 * 普通 SPA（Vite + React）：
 *   - 代码里写 import App from './App' 或 import React from 'react'；
 *   - Vite 在「构建时」把这些 import 解析好：相对路径读项目文件，包名读 node_modules
 *     （node_modules 里的第三方包是 pnpm/npm 从 npm registry 下载来的）；
 *   - 最终打成一个或几个 JS 文件，浏览器只加载这些打包产物，运行时不再按包名找东西。
 *
 * dsh-mini（和 DSH）：
 *   - 插件不是在 main.ts 里静态 import 的，而是写在 YAML 插件行里，只有「包名」；
 *   - Host 是 Node 进程，加载插件发生在「运行时」：Loader 拿到包名后，
 *     用 import.meta.resolve（源码模式）或 createRequire(baseUrl).resolve（产物模式）找到模块文件，
 *     再 await import(moduleUrl) 执行它；
 *   - 「只在 workspace 内部按包名解析」的意思是：dsh-mini 没有把插件包发布到 npm，
 *     而是依赖 pnpm workspace：pnpm install 时会根据 bundles/web-app/package.json 的
 *     "workspace:*" 把本仓库的 packages/... 链接到 bundles/web-app/node_modules；
 *     所以 Node 按包名找 @dsh-mini/... 时，找到的是本仓库自己的包目录（或 tsconfig paths
 *     映射到的 src），而不是从 npm 下载的包。它模拟了 DSH 从 profile 的 node_modules
 *     解析已安装插件的方式。
 *   - 补充：workspace 协议里 "workspace:*" 发布时会变成精确版本（如 "0.1.0"），
 *     "workspace:~" 发布时会变成 "~0.1.0"；mini 里引用 @dsh-mini/cordis 的包用的是 workspace:~，
 *     其他 dsh 系列包用 workspace:*，和 DSH 一样按「dsh 系列 / vendor 系列」区分。
 *     详见 doc/37-pnpm-workspace协议新手教程.md。
 *
 * 和 DSH 一样，加载插件靠的是「包名 + 解析基准 baseUrl」：
 *   1. 先把包名解析成模块文件 URL：
 *        - 源码模式（pnpm run dev 用 tsx 运行）：tsx 读取根 tsconfig 的 paths，
 *          把 @dsh-mini/* 包名直接映射到各包的 src/index.ts；
 *        - 产物模式（pnpm start 用 Node 运行 lib）：以 baseUrl（bundles/web-app/package.json）
 *          为起点，按 Node 的 node_modules 解析规则找到依赖包的 lib/index.js；
 *   2. import 这个模块文件，拿到模块导出的 inject 和 apply；
 *   3. 从模块文件所在目录向上找最近的 package.json，并确认它的 name 就是行里的包名，
 *      把包目录和 package.json 记录到 entry 里；
 *   4. 把所有插件行解析、import 完成后，再逐个交给迷你 Cordis 启动（ctx.plugin）。
 *
 * 这样包只解析一次，结果都在 loader.entries() 里：
 *   - client-modules 直接遍历 loader.entries() 读取 package.json 的 dsh.client，
 *     生成浏览器插件名单，不再自己找包；
 *   - 浏览器插件在 Host 端也有入口（src/index.ts，空的 apply），
 *     所以每个插件行都会经过同一个 Loader，没有「跳过没有 main 的行，再回头扫一遍」的分支。
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { PluginHandle, PluginScope, RootContext } from './index.ts'

/** 一条插件行（来自多层 YAML 补丁叠加后的结果） */
export interface LoaderRow {
  /** 插件编号，例如 'ui-layout' */
  id: string
  /** 插件包名，例如 '@dsh-mini/dsh-client-ui-layout' */
  name?: string
  /** 插件配置，由插件自己的 apply 读取 */
  config?: Record<string, unknown>
  /** 被用户层禁用时为 true */
  disabled?: boolean
}

/** mini 用到的 package.json 字段 */
export interface PackageJson {
  /** 包名，例如 '@dsh-mini/dsh-client-ui-layout' */
  name: string
  /** Host 半边入口，例如 'lib/index.js' */
  main?: string
  /** 导出表，例如 { './client': './lib/client.js' } */
  exports?: Record<string, unknown>
  /** 浏览器插件声明；platform 为 'web' 表示这是浏览器插件 */
  dsh?: {
    client?: {
      platform?: string
      entry?: string
      inject?: string[]
      immediately?: boolean
    }
  }
  /** mini 自己加的开关，例如 toggleable 表示可以在插件管理页启停 */
  mini?: {
    toggleable?: boolean
  }
}

/** Loader 里一条已加载插件的记录 */
export interface LoaderEntry {
  /** 插件行 id，例如 'ui-layout' */
  id: string
  /** 插件行选项：name 是包名，config 是 YAML 里的配置 */
  options: {
    name: string
    config: Record<string, unknown>
  }
  /** 解析模块时使用的基准文件（bundles/web-app/package.json） */
  baseUrl: string
  /** 实际加载的模块文件 URL（开发是 src/index.ts，生产是 lib/index.js） */
  moduleUrl: string
  /** 插件包的真实目录 */
  packageDir: string
  /** 插件包的 package.json 内容 */
  packageJson: PackageJson
  /** 交给迷你 Cordis 启动后的插件控制对象（第二阶段启动后才赋值） */
  handle?: PluginHandle
}

/** 创建 Loader 时的参数 */
export interface LoaderOptions {
  /**
   * 解析基准文件：Node 从它所在目录开始查找 node_modules（对应 DSH 里 Loader tree 的 baseUrl）。
   * dsh-mini 传的是 bundles/web-app/package.json；它 dependencies 里的包都用 "workspace:*" 声明，
   * pnpm install 后会在 bundles/web-app/node_modules 建链接指向本仓库的 packages/...（不是从 npm 下载），
   * 所以这里解析到的都是 workspace 内部的包。
   * （引用 @dsh-mini/cordis 的包则写 "workspace:~"，本地同样是本仓库链接，只是发布时范围不同，
   *   详见 doc/37-pnpm-workspace协议新手教程.md。）
   */
  baseUrl: string
  /** 项目根目录，启动插件时放进 meta.rootDir */
  rootDir: string
  /** true 表示源码模式（tsx 运行）：按根 tsconfig 的 paths 把包名解析到 src */
  source?: boolean
}

/** 迷你 Loader 对外的两个方法 */
export interface Loader {
  /** 当前 Loader 里的插件条目（按 YAML 里的顺序，禁用或加载失败的行不在里面） */
  entries(): LoaderEntry[]
  /** 加载一组插件行：先全部解析并 import，再逐个启动 */
  load(rows: LoaderRow[]): Promise<void>
}

/** Host 半边插件模块导出的内容 */
interface HostPluginModule {
  inject?: string[]
  apply: (scope: PluginScope, meta?: unknown) => void
}

/** 第一阶段准备好的模块：entry 用于对外展示，inject/apply 用于第二阶段启动 */
interface PreparedPlugin {
  entry: LoaderEntry
  inject: readonly string[]
  apply: HostPluginModule['apply']
}

/**
 * 把包名解析成「模块文件的 URL 字符串」，后面的 import(moduleUrl) 会直接加载它。
 *
 * 先补几个语法基础（看不懂下面几行，通常是卡在这几个 API 上）：
 *
 *   1. import.meta
 *      ES Module 里自带的元信息对象，只能在 .mjs / .ts 等 ESM 模块里使用。
 *      import.meta.resolve('包名') 是 Node 内置函数：把「模块说明符」解析成地址字符串，
 *      直接 return 一个字符串（不是 Promise，不需要 await）。
 *      结果长这样：'file:///D:/source/dsh-mini/packages/host/webserver/src/index.ts'。
 *      源码模式下 tsx 会接管 ESM 解析并读取根 tsconfig.json 的 paths，
 *      所以 @dsh-mini/... 这类包名会解析到对应包的 src/index.ts。
 *
 *   2. createRequire(baseUrl)
 *      来自 node:module。baseUrl 是一个「文件的绝对路径」（这里是 bundles/web-app/package.json，
 *      不是目录）。它返回一个 CommonJS 风格的 require 函数，查找 node_modules 时
 *      从 baseUrl 这个文件所在目录开始逐级向上找——「从哪个文件解析依赖」由 baseUrl 决定。
 *      对应 DSH 里 Loader tree 的 baseUrl：插件依赖声明在哪个包的 package.json，就从那里解析。
 *
 *   3. require.resolve('包名')
 *      返回模块入口文件在磁盘上的绝对路径字符串（不是模块内容），
 *      解析规则是 Node 的包入口规则：读取该包 package.json 的 exports["."] 或 main。
 *      结果长这样：'D:\\source\\dsh-mini\\...\\lib\\index.js'（Windows 用反斜杠）。
 *      注意：产物模式里 Node 不认识 tsconfig 的 paths，所以不能再靠 @dsh-mini/... 映射到 src，
 *      只能解析到真实构建产物 lib/index.js；开发模式才走上面的 tsx + paths。
 *
 *   4. pathToFileURL(文件路径).href
 *      来自 node:url。把磁盘路径（Windows 的 D:\...）转换成 file:///... 形式的标准 URL 字符串。
 *      动态 import(moduleUrl) 最适合接收这种 file URL，跨平台不会因为盘符或反斜杠出错；
 *      .href 就是取出 URL 对象里的字符串部分。
 *
 * 写法上的 `if (source) return A` 等价于 `if (source) { return A }`：
 * 单行 if 没有写花括号，return 和条件写在同一行。
 * 这里特意拆成两段写，方便对照上面两条解析路径。
 *
 * 注意：两条路径解析的都是「本仓库 workspace 内的包」。
 * mini 没有把 @dsh-mini/* 发布到 npm，只是用 pnpm workspace 的链接和 tsconfig paths
 * 把仓库里的包名映射到源码或构建产物，用来模拟 DSH 从 npm 安装插件后的解析结果。
 */
function resolveModuleUrl(name: string, baseUrl: string, source: boolean): string {
  if (source) {
    // 源码模式（pnpm run dev 用 tsx）：包名 → 各包 src/index.ts 的 file URL
    return import.meta.resolve(name)
  }

  // 产物模式（pnpm start 用 Node）：先拿到磁盘绝对路径，再转换成 file URL
  const diskPath = createRequire(baseUrl).resolve(name)
  return pathToFileURL(diskPath).href
}

/**
 * 从模块文件所在目录向上找最近的 package.json，并校验 name 等于解析时用的包名。
 *
 * 对应 DSH client-modules 里的 nearestPackage(moduleUrl, expectedPackageName)：
 * 包目录是从实际加载的模块位置反推出来的，不另外去猜目录。
 *
 * 用到的语法/API：
 *   - fileURLToPath(moduleUrl)：把 'file:///D:/...' 这种 URL 转回磁盘路径（'D:\...'），
 *     因为 dirname / join 这些路径工具需要普通路径字符串；
 *   - dirname(路径)：取出路径所在的目录，例如 .../src/index.ts → .../src；
 *   - while (true) + return/throw：循环一直往上找，只有找到或到顶才结束；
 *   - existsSync：同步判断文件是否存在；readFileSync(..., 'utf8') 同步读出文本；
 *   - JSON.parse(...) as PackageJson：把 JSON 文本解析成对象，并用 as 告诉 TypeScript
 *     它符合 PackageJson 的形状（as 只在编译期生效，不会在运行时校验）；
 *   - return { dir, pkg }：对象字面量简写，等价于 { dir: dir, pkg: pkg }。
 */
function findNearestPackage(moduleUrl: string, expectedName: string): { dir: string; pkg: PackageJson } {
  // 先从模块文件所在的目录开始找：例如 .../packages/host/webserver/src/index.ts → .../src
  let dir = dirname(fileURLToPath(moduleUrl))
  while (true) {
    // 拼接「当前目录/package.json」的完整路径
    const manifestPath = join(dir, 'package.json')
    if (existsSync(manifestPath)) {
      const pkg = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageJson
      // 找到的 package.json 的 name 必须和行里的包名一致，才算这个插件包的清单
      if (pkg.name === expectedName) return { dir, pkg }
    }
    // 当前目录没有匹配的清单，就取它的上一级目录继续找
    const parent = dirname(dir)
    // 到磁盘根目录时 dirname 会返回它自己（比如 D:\ → D:\），说明已经找遍了
    if (parent === dir) {
      throw new Error(`从 ${moduleUrl} 向上找不到包 ${expectedName} 的 package.json`)
    }
    dir = parent
  }
}

/**
 * 创建一个迷你 Loader。
 *
 * entries 数组存在 createLoader 的闭包里：即使 createLoader 已经返回，
 * 这个数组仍然被 load() 和 entries() 两个函数引用着，所以每次 load 的结果都能通过 entries() 读到。
 */
export function createLoader(ctx: RootContext, options: LoaderOptions): Loader {
  const entries: LoaderEntry[] = [] // 所有成功加载的插件条目，按 YAML 顺序追加

  /**
   * 加载一组插件行。
   *
   * 调用入口：apps/cli/src/main.ts 里的 `await loader.load(rows)`。
   * 从这里继续往下看，完整调用链是：
   *
   *   apps/cli/src/main.ts
   *     └─ loader.load(rows)（本函数）
   *          ├─ ① 解析模块并 import（执行插件的 src/index.ts 或 lib/index.js）
   *          └─ ② ctx.plugin({ inject, apply })（vendor/cordis/src/index.ts）
   *                └─ 内部调用 ctx.inject() 等依赖服务
   *                      └─ 服务齐了 → flush() → 执行插件的 apply()
   *                            ├─ client-modules.apply() → provide('browserManifest')
   *                            ├─ host-webserver.apply() → server.listen(3100)
   *                            ├─ client-hmr.apply() → fs.watch + /__hmr 路由
   *                            └─ ui-*.apply() → 空实现
   *
   * 语法：函数用了 await import()（异步操作），所以必须写成 async function；
   * 调用方也要用 await 等它结束。返回类型 Promise<void> 表示执行完没有返回值。
   */
  async function load(rows: LoaderRow[]): Promise<void> {
    // ① 第一阶段：逐行按包名解析、import 模块、读取 package.json。
    //    先不启动任何插件，保证所有插件行都进入 entries 后再开始激活。
    const prepared: PreparedPlugin[] = [] // 暂存 { entry, inject, apply }，给第二阶段用

    // for...of 会按顺序取出数组里的每一项；row 就是 YAML 中的一条插件行
    for (const row of rows) {
      if (row.disabled) continue // continue 跳过本轮循环，进入下一条 row；被禁用的行不加载
      if (!row.name) {
        // !row.name 表示没有写包名（undefined 或空字符串）
        console.warn(`[loader] 插件行 ${row.id} 缺少 name（包名），跳过`)
        continue
      }

      // try/catch：try 里任何一步抛错，都会跳到 catch；这样单个插件失败不会中断整个启动流程
      try {
        const moduleUrl = resolveModuleUrl(row.name, options.baseUrl, options.source === true)
        const found = findNearestPackage(moduleUrl, row.name)

        // 动态 import：执行 moduleUrl 指向的模块文件，并拿到它导出的内容（inject、apply 等）。
        // import() 返回 Promise，所以这里要 await 等加载完成；
        // as HostPluginModule 是 TypeScript 的类型断言，告诉编译器 mod 里有 inject / apply。
        const mod = await import(moduleUrl) as HostPluginModule
        if (typeof mod.apply !== 'function') {
          throw new Error(`模块没有导出 apply 函数：${moduleUrl}`)
        }

        // 组装一条 Loader 记录：client-modules 之后会遍历 entries 读取 packageJson / packageDir
        const entry: LoaderEntry = {
          id: row.id,
          options: {
            name: row.name,
            // ?? 是空值合并运算符：左边是 undefined 或 null 时才用右边的默认值 {}
            config: row.config ?? {},
          },
          baseUrl: options.baseUrl,
          moduleUrl,
          packageDir: found.dir,
          packageJson: found.pkg,
        }
        entries.push(entry) // push 把 entry 追加到 entries 数组末尾
        prepared.push({
          entry,
          // mod.inject 没导出时用空数组 []，表示这个插件不需要等待任何服务
          inject: mod.inject ?? [],
          apply: mod.apply,
        })
      } catch (error) {
        // 一个插件加载失败不影响其他插件，打印原因后跳过这一行
        console.warn(`[loader] 加载插件失败：${row.id} (${row.name})`, error)
      }
    }

    // ② 第二阶段：按 YAML 里的顺序把模块交给迷你 Cordis 启动。
    //    此时 entries 已经是完整名单：client-modules 激活时读 loader.entries()
    //    能看到所有插件（包括排在它后面的浏览器插件）。
    //
    // 这里的 for (const { entry, inject, apply } of prepared) 用了「解构赋值」：
    // 每个元素是 { entry, inject, apply } 对象，循环头直接把三个字段取出来当变量用，
    // 等价于写 const item = ...; item.entry; item.inject; item.apply。
    for (const { entry, inject, apply } of prepared) {
      // ctx.plugin(def) 是迷你 Cordis 的插件入口（具体实现见 vendor/cordis/src/index.ts）：
      //   - def.id：插件编号；
      //   - def.name：包名，日志和报错里显示；
      //   - def.inject：本插件依赖哪些服务，例如 ['browserManifest']；
      //   - def.apply：服务就绪后要执行的启动函数；
      //   - def.meta：启动时传给 apply 的第二个参数，这里放 YAML config 和项目根目录 rootDir。
      // ctx.plugin() 会立刻（同步）返回一个控制对象 handle，不会等插件真正激活；
      // 以后可以调用 handle.dispose() 停用这个插件。
      entry.handle = ctx.plugin({
        id: entry.id,
        name: entry.options.name,
        inject,
        apply,
        meta: { config: entry.options.config, rootDir: options.rootDir },
      })
    }
  }

  // 返回 Loader 对象：
  //   - entries() { ... } 是方法简写，等价于 entries: function () { ... }；
  //   - load 是属性简写，等价于 load: load。
  return {
    entries() {
      // 返回闭包里的 entries 数组本身（同一个引用），client-modules 会遍历它
      return entries
    },
    load,
  }
}
