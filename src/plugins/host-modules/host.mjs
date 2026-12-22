/**
 * host-modules：对应 DSH packages/client/modules 的 Node 半边。
 *
 * 它做的事：
 *   1. 读取最终插件配置列表（hostRows 服务）
 *   2. 逐个查看插件目录下的 plugin.json
 *   3. 找出声明了 dsh.client（platform 为 web）的插件，整理成浏览器名单
 *   4. 用 browserManifest 服务把名单和文件路径交给 host-webserver
 *
 * browserManifest 的结构：
 *   {
 *     plugins: [{ id, name, url, toggleable, immediately }, ...], // 会写进 window.__DSH_BOOT__
 *     files:   Map<id, 文件的绝对路径>                             // host-webserver 根据 id 读取 lib/client.js
 *   }
 *
 * 注意：现在客户端源码是 client.tsx / client.ts，浏览器加载的是 tsdown 打包后的
 * src/plugins/<id>/lib/client.js（对应真实 DSH 每个插件包的 lib/client.js）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// 需要 hostRows 服务：main.mjs 已经提供了最终插件配置列表，所以这个插件会马上启动
export const inject = ['hostRows']

/**
 * @param ctx 这个插件自己的 ctx
 * @param {{ rootDir: string }} meta 启动时传进来的附加信息：项目根目录
 */
export function apply(ctx, { rootDir }) {
  const plugins = []      // 浏览器插件名单
  const files = new Map() // 插件 id → client.js 文件在磁盘上的完整路径

  // 逐个检查最终插件配置
  for (const row of ctx.get('hostRows')) {
    if (row.disabled) continue // 被用户层禁用的插件不放进浏览器名单

    // 插件目录：src/plugins/<插件名>/plugin.json
    const dir = join(rootDir, 'src/plugins', row.name)
    let pluginJson
    try {
      pluginJson = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'))
    } catch {
      // 没有 plugin.json，或者 JSON 格式写错：跳过这个插件，不影响其他插件
      continue
    }

    // 只收集声明了「浏览器端、web 平台」的插件
    const client = pluginJson.dsh?.client
    if (!client || client.platform !== 'web') continue

    plugins.push({
      id: row.id,
      name: row.name,
      // 浏览器里用这个地址加载插件文件
      url: `/plugins/${row.id}/client.js`,
      // plugin.json 里写了 dsh.client.immediately: true 的插件会最先加载（例如提供 React 的 ui-react）
      immediately: client.immediately === true,
      // plugin.json 里写了 mini.toggleable: true 的插件，才会出现在插件管理页的启停列表中
      toggleable: pluginJson.mini?.toggleable === true,
    })

    // 保存打包后 plugin 文件的真实路径：
    // plugin.json 里的 entry 写的是 client.js，实际文件在插件的 lib/ 目录下（tsdown 产物）
    files.set(row.id, join(dir, 'lib', client.entry ?? 'client.js'))
  }

  console.log(`[host-modules] 浏览器插件名单：${plugins.map((p) => p.id).join(', ')}`)

  // 提供 browserManifest 服务。
  // host-webserver 声明了 inject: ['browserManifest']，所以它拿到这个服务后就会启动。
  ctx.provide('browserManifest', { plugins, files })
}
