/**
 * Host 入口（Node 进程）：
 *   读取多层补丁 → 得到最终插件行 → 创建 Host 端 ctx 和迷你 Loader →
 *   由 Loader 按包名加载每个插件包并启动插件。
 *
 * 所有插件包都有 Host 半边入口（src/index.ts）：
 *   - Host 插件在这里干活，例如 host-webserver、client-modules、client-hmr；
 *   - 只有浏览器半边的插件导出空的 apply，Host 端什么也不做，
 *     真正代码由浏览器通过 /plugins/<id>/client.js 加载。
 * client-modules 从 Loader 已加载的条目里读取 package.json，生成浏览器插件名单，再交给 host-webserver。
 *
 * 这个文件有两种运行方式（和 DSH 一致）：
 *   - 开发（pnpm run dev）：由 nodemon 监听源码变化，用 tsx 直接运行源码 apps/cli/src/main.ts，
 *     迷你 Loader 通过 tsx + tsconfig paths 把插件包名解析到各包的 src/index.ts，改 Host 代码会自动重启；
 *   - 生产（pnpm start）：先由 tsdown 构建成 apps/cli/lib/main.js，
 *     再由 Node 运行构建后的 JS，迷你 Loader 从 bundles/web-app/package.json 按 node_modules 解析到各包的 lib/index.js。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { createContext } from '@dsh-mini/cordis'
import { createLoader } from '@dsh-mini/cordis/loader'
import { applyPatches, type Patch, type PluginRow } from '@dsh-mini/dsh-app-boot'

// 读上面三行 import 时可能疑惑：@dsh-mini/cordis 是仓库里的包，Node 怎么找到它？
// 两条路（取决于怎么启动这个文件）：
//   - 开发模式 pnpm run dev：nodemon 执行 node --import tsx/esm apps/cli/src/main.ts。
//     tsx 先加载，它会读取 tsconfig.base.json 里的 paths 表：
//       '@dsh-mini/cordis'      → ./vendor/cordis/src/index.ts
//       '@dsh-mini/dsh-app-boot' → ./packages/boot/app-boot/src/index.ts
//     所以开发模式下跑的是 src 源码，不是 lib/ 里编译好的 JS（改源码重启即生效）。
//   - 生产模式 pnpm start：没有 tsx，由 Node 直接执行 apps/cli/lib/main.js。
//     Node 不读 tsconfig 的 paths，只按 node_modules 规则找包：
//       node_modules/@dsh-mini/cordis（pnpm workspace 链接）
//       → package.json 的 exports["."] → lib/index.js
// 下面 Loader 按 YAML 里的插件包名解析时，走的也是这两条路（见 vendor/cordis/src/loader.ts）。

// 当前文件是 apps/cli/src/main.ts（构建后是 apps/cli/lib/main.js）：
// dirname 得到所在目录（src 或 lib），再向上三级
//   src/lib → cli → apps → 项目根目录 dsh-mini
// 所以 '../../..' 得到的就是项目根目录。
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// 当前入口是 .ts（pnpm run dev 用 tsx 运行源码）还是 .js（pnpm start 运行 apps/cli/lib/main.js）：
// 迷你 Loader 用它决定按包名解析到 src 源码还是 lib 构建产物（对应 DSH 用 tsx + tsconfig paths 的源码启动）
const fromSource = import.meta.url.endsWith('.ts')
console.log(`[host] 运行模式：${fromSource ? '源码（tsx 运行 src/*.ts）' : '构建产物（Node 运行 lib/*.js）'}`)

// ── 1. 按层叠加补丁：基础层 → Web 层 → 用户层（越靠后优先级越高）──────
// 每层都是一份 YAML 数组，里面的规则交给 patch.ts 的 applyPatches 执行。
// 执行完后得到 rows：一条条插件配置，例如 { id, name, config?, disabled? }。
// 其中 name 是包名，例如 @dsh-mini/dsh-client-ui-layout。
const rows: PluginRow[] = []
const layers = [
  'bundles/base/cordis.patch.yml',     // 基础层：host-webserver 的默认配置
  'bundles/web-app/cordis.patch.yml',  // Web 层：覆盖配置 + 插入所有 Web 插件
  'profiles/web/cordis.patch.yml',     // 用户层：可以覆盖或禁用前面任意插件
]
for (const relative of layers) {
  const file = join(rootDir, relative)
  if (!existsSync(file)) continue // 这一层文件不存在就跳过，不报错
  const patches = (YAML.parse(readFileSync(file, 'utf8')) ?? []) as Patch[]
  // applyPatches 会直接修改 rows；第三个参数是输出警告的函数
  applyPatches(rows, patches, (message) => console.warn(`[${relative}] ${message}`))
}
console.log(`[host] 最终插件行：${rows.map((row) => row.id + (row.disabled ? '(禁用)' : '')).join(', ') }`)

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
// 这里的「只在 workspace 内部按包名解析」是指：
//   - mini 没有把 @dsh-mini/* 这些包发布到 npm；
//   - pnpm install 时，pnpm 根据 bundles/web-app/package.json 里的 "workspace:*"
//     把本仓库 packages/... 的包目录链接到 bundles/web-app/node_modules（符号链接）；
//   - 所以 Node 按包名查找时，找到的始终是本仓库自己的包，不会去 npm 下载；
//   - 开发模式更进一步：tsx 通过 tsconfig.base.json 的 paths（根 tsconfig.json 继承它）
//     直接把包名映射到各包 src/index.ts。
// 这样模拟 DSH 里「profile 的 node_modules 中安装了 npm 插件包」的结果。
// 补充：package.json 里的 workspace 协议本地效果一样，发布时才有区别——
//   workspace:* 变成精确版本（如 "0.1.0"），workspace:~ 变成范围（如 "~0.1.0"）；
//   mini 里引用 @dsh-mini/cordis 用 workspace:~，其他 @dsh-mini/dsh-* 包用 workspace:*，
//   对应 DSH 的 vendor 系列与 dsh 系列。详见 doc/37-pnpm-workspace协议新手教程.md。

// 迷你 Loader：负责按插件行里的包名解析、import 插件模块，并记录每个插件的 package.json。
// baseUrl 是解析基准：bundles/web-app/package.json 声明了所有 Web 插件依赖
// （对应 DSH 从 profile 目录的 node_modules 解析插件包）。
// 注意这里传的是 package.json 文件的完整路径，不是目录：Node 会从该文件所在目录开始找 node_modules。
const loader = createLoader(ctx, {
  baseUrl: join(rootDir, 'bundles/web-app/package.json'),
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
