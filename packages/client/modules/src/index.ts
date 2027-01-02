/**
 * modules：对应 DSH @deepseek-ai/dsh-client-modules 的 Node 半边。
 *
 * 它做的事：
 *   1. 遍历迷你 Loader 已经加载的插件条目（loader 服务），每个条目里已经带着包目录和 package.json；
 *   2. 找出声明了 dsh.client（platform 为 web）的包，整理成浏览器名单；
 *   3. 用 browserManifest 服务把名单和文件路径交给 host-webserver。
 *
 * 对应 DSH：DSH 的 client-modules 也是遍历 ctx.loader.entries()，
 * 再用 entry.options.name 和 baseUrl 找到包目录 / package.json，而不是重新扫插件行。
 *
 * 调用链：
 *   apps/cli/src/profile-boot.ts 提供 loader 服务 → await loader.load(rows)
 *     → loader.ts 第二阶段 ctx.plugin(client-modules)
 *       → Cordis 发现它 inject 的 ['loader'] 已经存在
 *         → 立即调用本文件的 apply(ctx)
 *           → 遍历 loader.entries() 生成名单
 *             → ctx.provide('browserManifest', ...)
 *               → 唤醒正在等待 browserManifest 的 host-webserver（启动 HTTP 服务）
 *
 * browserManifest 的结构：
 *   {
 *     plugins: [{ id, name, url, toggleable }, ...], // 会写进 window.__DSH_BOOT__
 *     files:   Map<id, 文件的绝对路径>                // host-webserver 根据 id 读取 client.js
 *   }
 *
 * ── 新手对照：浏览器这边也不按 npm 包名加载 ─────────────────────────
 * 普通 SPA 是 Vite 在构建时把所有页面组件打进 dist/assets/index-xxx.js，浏览器加载一个文件。
 * 这里浏览器插件是在运行时按 URL 一个个加载的：
 *   - 本文件运行在 Host（Node）里，通过 loader.entries() 拿到每个插件包的真实目录 packageDir；
 *   - 从 package.json 读 exports["./client"]（一般是 ./lib/client.js），拼成磁盘绝对路径放进 manifest.files；
 *   - 写给浏览器的是 URL /plugins/<id>/client.js，host-webserver 收到请求后按 id 找到磁盘文件返回；
 *   - 浏览器 boot.ts 只认这个 URL，不认识 @dsh-mini/... 这些包名，也不会去 node_modules 找包。
 * 这些 packageDir 是迷你 Loader 在 workspace 内部按包名解析出来的（pnpm workspace 链接），
 * 没有经过 npm 下载；对应 DSH 的 client-modules 把 npm 安装好的插件入口暴露给浏览器。
 */
import { join } from 'node:path'
import type { PluginScope } from '@dsh-mini/cordis'
import type { Loader, PackageJson } from '@dsh-mini/cordis/loader'

// 需要 loader 服务：profile-boot.ts 会在加载插件前提供迷你 Loader。
// 语法：这只是模块的一个普通具名导出（一个字符串数组），Loader 里用 `mod.inject` 读到它，
// 再传给 ctx.plugin({ inject, ... })；迷你 Cordis 会等 loader 服务 provide 后才调用 apply()。
export const inject = ['loader']

/** 浏览器名单里的一项，会写进 window.__DSH_BOOT__ */
interface BrowserPlugin {
  id: string
  name: string
  url: string
  toggleable: boolean
}

/**
 * 浏览器半边入口：优先读 package.json 的 exports["./client"]，兼容旧的 dsh.client.entry。
 *
 * 语法说明：
 *   - pkg.exports?.['./client']：可选链（?.）——如果 pkg.exports 是 undefined，
 *     整个表达式直接返回 undefined，不会报错；['./client'] 是读取对象的属性；
 *   - typeof exported === 'string'：typeof 判断运行时类型；
 *   - exported as { default?: unknown; import?: unknown }：TypeScript 类型断言，
 *     告诉编译器「把 exported 当成这个形状的对象来看」，不会改变运行时值；
 *   - 函数返回类型 string | undefined：表示可能找到路径字符串，也可能找不到。
 */
function clientEntryOf(pkg: PackageJson): string | undefined {
  const exported = pkg.exports?.['./client']
  if (typeof exported === 'string') return exported
  if (exported && typeof exported === 'object') {
    const record = exported as { default?: unknown; import?: unknown }
    if (typeof record.default === 'string') return record.default
    if (typeof record.import === 'string') return record.import
  }
  return pkg.dsh?.client?.entry
}

/**
 * 插件启动函数：由迷你 Cordis 在 loader 服务就绪后调用。
 * 调用时机发生在 profile-boot.ts 的 `await loader.load(rows)` 里面（见文件顶部调用链）。
 */
export function apply(ctx: PluginScope) {
  // ctx.get<Loader>('loader')：从 Cordis 服务表里取名为 'loader' 的服务；
  // <Loader> 是 TypeScript 泛型参数，用来告诉编译器取出来的类型；
  // 末尾的 ! 是「非空断言」，表示我们确定 loader 已经被 profile-boot.ts 提供过了，不会是 undefined。
  const loader = ctx.get<Loader>('loader')!
  const plugins: BrowserPlugin[] = [] // 浏览器插件名单（数组，最后会写进 window.__DSH_BOOT__）
  const files = new Map<string, string>() // 插件 id → client.js 文件在磁盘上的完整路径

  // 逐个检查 Loader 里已加载的插件条目（禁用或加载失败的行不在 entries 里）。
  // for...of 每次取出一个 LoaderEntry，循环变量名叫 entry。
  for (const entry of loader.entries()) {
    const pkg = entry.packageJson // Loader 在第一阶段已经帮我们读好了 package.json

    // 只收集声明了「浏览器端、web 平台」的包。
    // pkg.dsh?.client 用可选链读取：没有 dsh 字段时得到 undefined；
    // !client 表示没有声明，platform !== 'web' 表示不是 web 端，都跳过这一条。
    const client = pkg.dsh?.client
    if (!client || client.platform !== 'web') continue

    plugins.push({
      id: entry.id,
      name: entry.options.name,
      // 模板字符串（反引号）：把 ${entry.id} 替换成实际 id，拼出浏览器请求的 URL
      url: `/plugins/${entry.id}/client.js`,
      // package.json 里写了 mini.toggleable: true 的包，才会出现在插件管理页的启停列表中
      toggleable: pkg.mini?.toggleable === true,
    })

    // 浏览器入口：package.json 的 exports["./client"]，例如 ./lib/client.js；
    // ?? 是空值合并运算符：左边是 undefined / null 时才使用右边的 './lib/client.js' 兜底。
    const entryFile = clientEntryOf(pkg) ?? './lib/client.js'
    // join 把包目录和入口文件拼成完整路径，例如
    // D:\source\dsh-mini\packages\client\ui-layout + ./lib/client.js → ...\ui-layout\lib\client.js
    files.set(entry.id, join(entry.packageDir, entryFile))
  }

  // 打印一行日志，方便观察名单里最终有哪些浏览器插件
  console.log(`[client-modules] 浏览器插件名单：${plugins.map((p) => p.id).join(', ')}`)

  // 提供 browserManifest 服务。
  // host-webserver 声明了 inject: ['browserManifest']，所以它拿到这个服务后就会启动。
  // 关键：ctx.provide() 内部会调用 flush()，立刻检查等待中的插件——
  // host-webserver 的 apply() 就是在这里被连锁调用的，随后 server.listen(3100) 开始监听。
  ctx.provide('browserManifest', { plugins, files })
}
