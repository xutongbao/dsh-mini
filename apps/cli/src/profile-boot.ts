/**
 * profile 启动逻辑（对应 DSH 的 apps/cli/src/profile-boot.ts 精简版）：
 *   从 profile 加载组合包补丁和用户补丁 → 得到最终插件行 → 创建 Host 端 ctx 和迷你 Loader →
 *   由 Loader 按包名加载每个插件包并启动插件。
 *
 * 为什么要把「启动 Host」抽成 runProfile() 函数，而不是写在入口文件顶层？
 * ----------------------------------------------------------------------------
 * 命令行入口统一是 bin.ts（对应 DSH 的 bin.ts），它根据参数判断用户要做什么：
 *   - `dsh-mini --profile web` / `dsh-mini web` → 调这里的 runProfile({ profile: 'web' })
 *   - `dsh-mini plugin --profile web add ...`   → 调 plugin.ts 的 runPluginCommand()
 * 如果启动 Host 的代码写在模块顶层，「仅仅 import 这个文件」也会启动 Host，
 * 就没法把多种命令放进同一个入口里。因此把真正的启动过程放进 runProfile()，
 * 只有 bin.ts 选择 profile 模式时才调用它。
 *
 * 启动链路：
 *   bin.ts → args.ts 解析参数 → mode: 'profile' → runProfile() → loader.load(rows) → 插件 apply()
 *
 * 所有插件包都有 Host 半边入口（src/index.ts）：
 *   - Host 插件在这里干活，例如 host-webserver、client-modules、client-hmr；
 *   - 只有浏览器半边的插件导出空的 apply，Host 端什么也不做，
 *     真正代码由浏览器通过 /plugins/<id>/client.js 加载。
 * client-modules 从 Loader 已加载的条目里读取 package.json，生成浏览器插件名单，再交给 host-webserver。
 *
 * 当前有两种运行方式：
 *   - 开发（pnpm run dev）：nodemon 监听源码变化，执行
 *       node --import tsx/esm apps/cli/src/bin.ts web
 *     bin.ts 再调用本文件。迷你 Loader 通过 tsx + tsconfig paths 把内置插件包名解析到各包的 src/index.ts；
 *     第三方插件不在 tsconfig paths 里，会回退到从 node_modules 加载它构建好的 lib/index.js；
 *   - 生产（pnpm start）：tsdown 构建出 apps/cli/lib/bin.js，
 *     Node 运行 `node apps/cli/lib/bin.js --profile web`，迷你 Loader 从 profile 和
 *     bundles/web-app 的 node_modules 解析到各包的 lib/index.js。
 *
 * profile 目录现在从 dsh-mini home 解析（DSH_MINI_HOME 或默认 ~/.dsh-mini），
 * 所以不再放在仓库的 profiles/ 下；但内置组合包（bundles/*）和 bundles/web-app 仍从
 * 仓库根目录 rootDir 查找，安装后的路径解析会在后续批次改造。
 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContext } from '@dsh-mini/cordis'
import { createLoader } from '@dsh-mini/cordis/loader'
import { applyPatches, loadProfile, type PluginRow } from '@dsh-mini/dsh-app-boot'

// 读上面三行 import 时可能疑惑：@dsh-mini/cordis 是仓库里的包，Node 怎么找到它？
// 两条路（取决于怎么启动这个文件）：
//   - 开发模式 pnpm run dev：nodemon 执行 node --import tsx/esm apps/cli/src/bin.ts web。
//     tsx 先加载，它会读取 tsconfig.base.json 里的 paths 表：
//       '@dsh-mini/cordis'      → ./vendor/cordis/src/index.ts
//       '@dsh-mini/dsh-app-boot' → ./packages/boot/app-boot/src/index.ts
//     所以开发模式下跑的是 src 源码，不是 lib/ 里编译好的 JS（改源码重启即生效）。
//   - 生产模式 pnpm start：没有 tsx，由 Node 直接执行 apps/cli/lib/bin.js。
//     Node 不读 tsconfig 的 paths，只按 node_modules 规则找包：
//       node_modules/@dsh-mini/cordis（pnpm workspace 链接）
//       → package.json 的 exports["."] → lib/index.js
// 下面 Loader 按 YAML 里的插件包名解析时，走的也是这两条路（见 vendor/cordis/src/loader.ts）。

/**
 * runProfile() 的参数（DSH 的同名函数也使用 options 对象，方便以后增加 --patch 等选项）。
 *
 * 参数示例：
 *   { profile: 'web', args: [] }
 *   { profile: 'web', args: [] }  // 来自 `dsh-mini --profile web` 或 `dsh-mini web`
 */
export interface RunProfileOptions {
  /** 要启动的 profile 名字，例如 'web' → 读取 <home>/profiles/web/ */
  profile: string
  /**
   * 仓库根目录（用来查找仓库内置的 bundles/* 和 bundles/web-app/package.json）。
   * 不传时按当前文件位置算：apps/cli/src/profile-boot.ts 或构建后的 apps/cli/lib/*.js 向上三级都是仓库根目录。
   * 例："D:\\source\\dsh-mini"
   */
  rootDir?: string
  /**
   * 指定 dsh-mini home 目录（profile 放在 <home>/profiles/<名字>/）。
   * 不传时依次取环境变量 DSH_MINI_HOME、默认 ~/.dsh-mini，例如：
   *   { profile: 'web', home: 'D:\\tmp\\dsh-mini-home' }
   */
  home?: string
  /**
   * 命令行里留给 profile 自己应用的参数（对应 DSH 的 invocation.args）。
   * 例：执行 `dsh-mini web --foo` 时 args 是 ['--foo']。
   * mini 的 Host 目前还没有自己的应用参数，先接收并保留，后续需要时再使用。
   */
  args?: readonly string[]
}

/**
 * 启动指定 profile 的 Host（加载补丁 → 创建 ctx / Loader → 加载所有插件 → 启动服务）。
 *
 * 调用示例：
 *   await runProfile({ profile: 'web' })
 *   await runProfile({ profile: 'web', rootDir: 'D:\\source\\dsh-mini' })
 *
 * 返回的 Promise 在 loader.load(rows) 完成后 resolve；之后 HTTP 服务会让 Node 事件循环继续运行，
 * 直到用户按 Ctrl+C（SIGINT）触发 ctx.dispose() 清理并退出。
 */
export async function runProfile(options: RunProfileOptions): Promise<void> {
  const profileName = options.profile
  // 当前文件在 apps/cli/src/（构建后在 apps/cli/lib/）：
  // dirname 得到所在目录（src 或 lib），再向上三级：
  //   src/lib → cli → apps → 项目根目录 dsh-mini
  // 所以 '../../..' 得到的就是项目根目录。
  // 例：resolve('D:\\source\\dsh-mini\\apps\\cli\\src', '../../..') → 'D:\\source\\dsh-mini'
  const rootDir = options.rootDir ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

  // 当前入口是 .ts（开发模式用 tsx 运行源码）还是 .js（生产模式运行 lib/bin.js）：
  // 迷你 Loader 用它决定按包名解析到 src 源码还是 lib 构建产物（对应 DSH 用 tsx + tsconfig paths 的源码启动）
  const fromSource = import.meta.url.endsWith('.ts')
  console.log(`[host] 运行模式：${fromSource ? '源码（tsx 运行 src/*.ts）' : '构建产物（Node 运行 lib/*.js）'}`)

  // ── 1. 从 profile 加载组合包补丁，再叠加用户层（越靠后优先级越高）──────
  // profile 是 <home>/profiles/<名字>/ 目录（home = DSH_MINI_HOME 或 ~/.dsh-mini）：
  //   - package.json 的 dsh.profile.bundles 按顺序列出启用了哪些组合包；
  //   - 每个组合包的 cordis.patch.yml 贡献一层补丁；
  //   - <profile目录>/cordis.patch.yml 是用户层，最后应用，可以覆盖或禁用前面的插件。
  // 如果 web profile 是第一次启动、目录里还没有 package.json，loadProfile 会自动按模板创建它：
  //   "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
  // 于是会依次应用：
  //   1. bundles/base/cordis.patch.yml     （@dsh-mini/dsh-base 这个组合包）
  //   2. bundles/web-app/cordis.patch.yml  （@dsh-mini/dsh-web-app 这个组合包）
  //   3. <profile目录>/cordis.patch.yml    （用户层）
  // 执行完后 rows 就是一条条插件配置，例如 { id, name, config?, disabled? }；
  // 其中 name 是包名，例如 @dsh-mini/dsh-client-ui-layout。
  console.log(`[host] 启动 profile：${profileName}`)
  const profile = loadProfile(profileName, rootDir, { home: options.home })
  console.log(`[host] profile 目录：${profile.dir}`)

  // 组合包找不到或补丁有问题时不会让 Host 崩溃，只打印警告并跳过
  for (const skipped of profile.skippedBundles) {
    console.warn(`[host] 跳过组合包 ${skipped.packageName}：${skipped.reason}`)
  }

  const rows: PluginRow[] = []
  for (const layer of profile.layers) {
    console.log(`[host] 应用组合包补丁：${layer.packageName}`)
    // applyPatches 会直接修改 rows；第三个参数是输出警告的函数
    applyPatches(rows, layer.patches, (message) => console.warn(`[${layer.packageName}] ${message}`))
  }

  // 最后应用 profile 自己的用户补丁层
  const userLayerLabel = profile.patchPath
  applyPatches(rows, profile.patches, (message) => console.warn(`[${userLayerLabel}] ${message}`))

  console.log(`[host] 最终插件行：${rows.map((row) => row.id + (row.disabled ? '(禁用)' : '')).join(', ')}`)

  // ── 2. 创建 Host 端的 ctx 和迷你 Loader，按包名加载所有插件 ─────────────
  const ctx = createContext()

  // ── 新手对照：为什么插件要靠包名找，而不是像 SPA 一样直接 import？──────
  // 普通 SPA（Vite + React）：
  //   - src/main.tsx 里写 import App from './App' 和 import React from 'react'；
  //   - Vite 在「构建时」解析这些 import：相对路径读项目文件，npm 包名读 node_modules
  //     （里面的第三方包是 pnpm/npm 从 npm registry 下载的）；
  //   - 最后打成一个/几个 JS 文件，浏览器只加载打包产物，运行时不再按包名找模块。
  //
  // dsh-mini（和 DSH）：
  //   - 页面由哪几个插件组成不写死在 import 里，而是写在 YAML 插件清单里，每行只有包名，
  //     例如 '@dsh-mini/dsh-client-ui-layout'；
  //   - Host 启动后，下面的 Loader 在「运行时」按包名找到插件包，再动态 import 它的 Host 入口。
  //
  // 插件包分两类，解析方式对应两条规则：
  //   1. 仓库内置插件（@dsh-mini/*）：
  //      mini 没有把它们发布到 npm，而是用 pnpm workspace 的 "workspace:*" 把本仓库
  //      packages/... 链接到 bundles/web-app/node_modules（符号链接）。
  //      开发模式更进一步：tsx 通过 tsconfig.base.json 的 paths 把包名直接映射到各包 src/index.ts。
  //   2. 第三方插件（通过 pnpm dsh-mini plugin --profile web add <包> 安装）：
  //      pnpm 把包装进 <profile目录>/node_modules，并记在 <profile目录>/package.json 的 dependencies。
  //      Loader 会先从这个解析基准（profile 的 package.json）按 node_modules 规则找它，
  //      找不到再试 bundles/web-app/package.json。
  // 补充：package.json 里的 workspace 协议本地效果一样，发布时才有区别——
  //   workspace:* 变成精确版本（如 "0.1.0"），workspace:~ 变成范围（如 "~0.1.0"）；
  //   mini 里引用 @dsh-mini/cordis 用 workspace:~，其他 @dsh-mini/dsh-* 包用 workspace:*，
  //   对应 DSH 的 vendor 系列与 dsh 系列。详见 doc/37-pnpm-workspace协议新手教程.md。

  // 迷你 Loader：负责按插件行里的包名解析、import 插件模块，并记录每个插件的 package.json。
  // baseUrls 是解析基准列表（按顺序尝试，先命中的优先）：
  //   1. profile 的 package.json：第三方插件安装在这里的 node_modules；
  //   2. bundles/web-app/package.json：仓库内置插件声明在这里的 dependencies。
  // 注意这里传的是 package.json 文件的完整路径，不是目录：Node 会从该文件所在目录开始找 node_modules。
  const loader = createLoader(ctx, {
    baseUrls: [
      join(profile.dir, 'package.json'),
      join(rootDir, 'bundles/web-app/package.json'),
    ],
    rootDir,
    source: fromSource,
  })

  // 提供 loader 服务：client-modules 会 inject: ['loader']，从 loader.entries() 读取已加载插件
  ctx.provide('loader', loader)

  // ── 注意：Host 服务和所有 Host 插件就是在这里启动的 ────────────────────
  // loader.load(rows) 内部做两件事：
  //   1. 按包名解析并 import 每个插件模块；
  //   2. 按 YAML 顺序调用 ctx.plugin()，依赖的服务齐了就会立刻执行插件的 apply()。
  //
  // 所以这一行执行期间会连锁发生：
  //   - client-modules.apply()：遍历 loader.entries()，提供 browserManifest 服务；
  //   - host-webserver.apply()：拿到 browserManifest 后执行 apply，里面的 server.listen(3100)
  //     让 HTTP 服务真正开始监听（后面没有单独的“启动服务器”代码）；
  //   - client-hmr.apply()：注册 /__hmr 路由并监听插件文件；
  //   - 只有浏览器半边的 ui-* 插件：Host 端加载的是空的 apply()，也会被 Cordis 激活，
  //     但什么都不做，不会在 Node 里执行浏览器代码；它们的 src/client 代码要等浏览器
  //     按 window.__DSH_BOOT__ 请求 /plugins/<id>/client.js 时才会在浏览器里执行。
  //
  // 如果某个插件 inject 的服务还没提供，ctx.plugin() 会先挂起等待，等服务 provide 后再激活。
  // 这一行之所以要 await，是因为第一阶段动态 import() 是异步的；执行完后 Host 服务已经启动，
  // 事件循环会一直运行，直到按 Ctrl+C 或进程被关闭。
  await loader.load(rows)

  // ── 3. 退出时清理 ──────────────────────────────────────────────────────
  // 按 Ctrl+C 时调用 ctx.dispose()，它会执行所有插件用 ctx.effect 保存的清理函数
  // （例如 host-webserver 保存的 server.close()，用来关闭 HTTP 服务）。
  process.on('SIGINT', () => {
    console.log('\n[host] 收到退出信号，开始清理')
    ctx.dispose()
    process.exit(0)
  })
}
