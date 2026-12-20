/**
 * host-modules：对应 DSH packages/client/modules 的 Node 半边。
 * 扫描最终插件行，把带 dsh.client 的行收集成浏览器启动清单。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const inject = ['hostRows']

export function apply(ctx, { rootDir }) {
  const rows = ctx.get('hostRows')
  const plugins = []
  const files = new Map()

  for (const row of rows) {
    if (row.disabled) continue
    const pluginDir = join(rootDir, 'src', 'plugins', row.name)
    let meta
    try {
      meta = JSON.parse(readFileSync(join(pluginDir, 'plugin.json'), 'utf8'))
    } catch {
      continue
    }
    const client = meta.dsh?.client
    if (!client || client.platform !== 'web') continue
    plugins.push({
      id: row.id,
      name: row.name,
      url: `/plugins/${row.id}/client.js`,
      inject: client.inject ?? [],
    })
    files.set(row.id, join(pluginDir, client.entry ?? 'client.js'))
  }

  console.log(`[host-modules] 浏览器插件名单：${plugins.map((plugin) => plugin.id).join(', ')}`)
  ctx.provide('browserManifest', { plugins, files })
}
