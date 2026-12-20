/**
 * host-modules：对应 DSH 的 packages/client/modules Node 半边。
 *
 * 它的工作很单纯：
 *   - 扫描最终插件行列表
 *   - 找到 plugin.json 里声明了 dsh.client 的行，组成浏览器清单
 *   - 提供给 host-webserver，由后者注入到页面的 window.__DSH_BOOT__
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const inject = ['hostRows']

export function apply(ctx, { rootDir }) {
  const rows = ctx.get('hostRows')
  const plugins = []
  const files = new Map()
  const summaries = []

  for (const row of rows) {
    const pluginDir = join(rootDir, 'src', 'plugins', row.name)
    let meta = null
    try {
      meta = JSON.parse(readFileSync(join(pluginDir, 'plugin.json'), 'utf8'))
    } catch {
      // 插件目录不存在就当作没有元数据
    }
    const hasHost = Boolean(meta?.host)
    const client = meta?.dsh?.client
    const hasClient = Boolean(client && client.platform === 'web')
    summaries.push({ id: row.id, name: row.name, disabled: Boolean(row.disabled), hasHost, hasClient })

    // 被禁用的行不进入浏览器清单
    if (row.disabled || !hasClient) continue

    const entry = client.entry ?? 'client.js'
    plugins.push({
      id: row.id,
      name: row.name,
      url: `/plugins/${row.id}/client.js`,
      inject: client.inject ?? [],
    })
    // files 只在 Host 内部用来定位要发送的 client.js 文件
    files.set(row.id, join(pluginDir, entry))
  }

  console.log(`[host-modules] 浏览器插件名单：${plugins.map((plugin) => plugin.id).join(', ') || '（空）'}`)
  ctx.provide('browserManifest', { plugins, summaries, files })
}
