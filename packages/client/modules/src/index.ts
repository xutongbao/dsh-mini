/**
 * modules：对应 DSH @deepseek-ai/dsh-client-modules 的 Node 半边。
 *
 * 它做的事：
 *   1. 读取最终插件配置列表（hostRows 服务）
 *   2. 按包名找到插件包，读取它的 package.json
 *   3. 找出声明了 dsh.client（platform 为 web）的包，整理成浏览器名单
 *   4. 用 browserManifest 服务把名单和文件路径交给 host-webserver
 *
 * browserManifest 的结构：
 *   {
 *     plugins: [{ id, name, url, toggleable }, ...], // 会写进 window.__DSH_BOOT__
 *     files:   Map<id, 文件的绝对路径>                // host-webserver 根据 id 读取 client.js
 *   }
 */
import { join } from 'node:path'
import { clientEntryOf, findPackage } from '../../../../apps/cli/src/packages.ts'
import type { PluginRow } from '../../../../apps/cli/src/patch.ts'
import type { PluginScope } from '../../../../vendor/cordis/src/index.ts'

// 需要 hostRows 服务：main.ts 已经提供了最终插件配置列表，所以这个插件会马上启动
export const inject = ['hostRows']

/** 浏览器名单里的一项，会写进 window.__DSH_BOOT__ */
interface BrowserPlugin {
  id: string
  name: string
  url: string
  toggleable: boolean
}

/** 启动插件时传进来的附加信息：项目根目录 */
interface ModulesMeta {
  rootDir: string
}

export function apply(ctx: PluginScope, { rootDir }: ModulesMeta) {
  const plugins: BrowserPlugin[] = [] // 浏览器插件名单
  const files = new Map<string, string>() // 插件 id → client.js 文件在磁盘上的完整路径

  // 逐个检查最终插件配置
  for (const row of ctx.get<PluginRow[]>('hostRows') ?? []) {
    if (row.disabled) continue // 被用户层禁用的插件不放进浏览器名单

    // 按包名找到插件包（对应 DSH 从 node_modules 里解析包）
    const found = findPackage(rootDir, row.name ?? '')
    if (!found) continue

    // 只收集声明了「浏览器端、web 平台」的包
    const client = found.pkg.dsh?.client
    if (!client || client.platform !== 'web') continue

    plugins.push({
      id: row.id,
      name: row.name ?? '',
      // 浏览器里用这个地址加载插件文件
      url: `/plugins/${row.id}/client.js`,
      // package.json 里写了 mini.toggleable: true 的包，才会出现在插件管理页的启停列表中
      toggleable: found.pkg.mini?.toggleable === true,
    })

    // 浏览器入口：package.json 的 exports["./client"]，例如 ./lib/client.js
    const entry = clientEntryOf(found.pkg) ?? './lib/client.js'
    files.set(row.id, join(found.dir, entry))
  }

  console.log(`[client-modules] 浏览器插件名单：${plugins.map((p) => p.id).join(', ')}`)

  // 提供 browserManifest 服务。
  // host-webserver 声明了 inject: ['browserManifest']，所以它拿到这个服务后就会启动。
  ctx.provide('browserManifest', { plugins, files })
}
