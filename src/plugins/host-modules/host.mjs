/**
 * host-modules：对应 DSH packages/client/modules 的 Node 半边。
 * 扫描最终插件行，把 plugin.json 带 dsh.client 的行收进浏览器清单。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const inject = ['hostRows']

export function apply(ctx, { rootDir }) {
  const plugins = []
  const files = new Map()

  for (const row of ctx.get('hostRows')) {
    if (row.disabled) continue
    const dir = join(rootDir, 'src/plugins', row.name)
    let meta
    try {
      meta = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'))
    } catch {
      continue
    }
    const client = meta.dsh?.client
    if (!client || client.platform !== 'web') continue
    plugins.push({
      id: row.id,
      name: row.name,
      url: `/plugins/${row.id}/client.js`,
      // 声明了 mini.toggleable 的插件，才会出现在「插件管理」页的启停按钮里
      toggleable: meta.mini?.toggleable === true,
    })
    files.set(row.id, join(dir, client.entry ?? 'client.js'))
  }

  console.log(`[host-modules] 浏览器插件名单：${plugins.map((p) => p.id).join(', ')}`)
  ctx.provide('browserManifest', { plugins, files })
}
