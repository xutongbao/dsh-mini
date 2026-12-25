/**
 * Host 入口（Node 进程）：
 *   读取多层补丁 → 得到最终插件行 → 创建 Host 端的 ctx → 启动带有 main 字段的插件。
 *
 * 只有浏览器端代码的插件（package.json 里没有 main 字段）不会在这里执行；
 * client-modules 会把它们整理成浏览器插件名单，再交给 host-webserver 写进 HTML。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { createContext } from '../../../vendor/cordis/src/index.js'
import { findPackage } from './packages.mjs'
import { applyPatches } from './patch.mjs'

// 当前文件是 apps/cli/src/main.mjs，向上两级就是项目根目录 dsh-mini/
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// ── 1. 按层叠加补丁：基础层 → Web 层 → 用户层（越靠后优先级越高）──────
// 每层都是一份 YAML 数组，里面的规则交给 patch.mjs 的 applyPatches 执行。
// 执行完后得到 rows：一条条插件配置，例如 { id, name, config?, disabled? }。
// 其中 name 是包名，例如 @dsh-mini/dsh-client-ui-layout。
const rows = []
const layers = [
  'bundles/base/cordis.patch.yml',     // 基础层：host-webserver 的默认配置
  'bundles/web-app/cordis.patch.yml',  // Web 层：覆盖配置 + 插入所有 Web 插件
  'profiles/web/cordis.patch.yml',     // 用户层：可以覆盖或禁用前面任意插件
]
for (const relative of layers) {
  const file = join(rootDir, relative)
  if (!existsSync(file)) continue // 这一层文件不存在就跳过，不报错
  const patches = YAML.parse(readFileSync(file, 'utf8')) ?? []
  // applyPatches 会直接修改 rows；第三个参数是输出警告的函数
  applyPatches(rows, patches, (message) => console.warn(`[${relative}] ${message}`))
}
console.log(`[host] 最终插件行：${rows.map((row) => row.id + (row.disabled ? '(禁用)' : '')).join(', ') }`)
console.log('rows', rows)

// ── 2. 创建 Host 端的 ctx，并启动每个有 main 字段的插件 ─────────────────
const ctx = createContext()
// 提供 hostRows 服务：client-modules 会 inject: ['hostRows'] 并读取这份最终插件行
ctx.provide('hostRows', rows)

for (const row of rows) {
  if (row.disabled) continue // 被用户层禁用的插件跳过

  // 按包名找到插件包目录和 package.json
  const found = findPackage(rootDir, row.name)
  if (!found) {
    console.warn(`[host] 找不到插件包：${row.name}`)
    continue
  }
  const { dir, pkg } = found
  if (!pkg.main) continue // 没有 main 字段：只有浏览器半边，留给浏览器加载

  // 动态 import 插件的 Host 半边（例如 packages/host/webserver/src/index.mjs）
  const mod = await import(pathToFileURL(join(dir, pkg.main)).href)

  // 交给迷你 Cordis 启动：
  //   inject 来自模块导出；apply 是启动函数；
  //   meta 把 YAML 里的 config 和项目根目录传给插件
  ctx.plugin({
    name: row.name,
    inject: mod.inject ?? [],
    apply: mod.apply,
    meta: { config: row.config ?? {}, rootDir },
  })
}

// ── 3. 退出时清理 ──────────────────────────────────────────────────────
// 按 Ctrl+C 时调用 ctx.dispose()，它会执行所有插件用 ctx.effect 保存的清理函数
// （例如 host-webserver 保存的 server.close()，用来关闭 HTTP 服务）。
process.on('SIGINT', () => {
  console.log('\n[host] 收到退出信号，开始清理')
  ctx.dispose()
  process.exit(0)
})
