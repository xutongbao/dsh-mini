/**
 * Host 入口：读多层补丁 → 得到最终插件行 → 加载有 host 半边的插件。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { createContext } from '../shared/context.js'
import { applyPatches } from './patch.mjs'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// 1. 按层叠加补丁：基础层 → Web 层 → 用户层（越靠后优先级越高）
const rows = []
const layers = [
  'bundles/base/cordis.patch.yml',
  'bundles/web-app/cordis.patch.yml',
  'profiles/web/cordis.patch.yml',
]
for (const relative of layers) {
  const file = join(rootDir, relative)
  if (!existsSync(file)) continue
  const patches = YAML.parse(readFileSync(file, 'utf8')) ?? []
  applyPatches(rows, patches, (message) => console.warn(`[${relative}] ${message}`))
}
console.log(`[host] 最终插件行：${rows.map((row) => row.id + (row.disabled ? '(禁用)' : '')).join(', ')}`)

// 2. 创建 Host 上下文，并加载每个插件的 Host 半边
const ctx = createContext()
ctx.provide('hostRows', rows) // 给 host-modules 扫描用

for (const row of rows) {
  if (row.disabled) continue
  const dir = join(rootDir, 'src/plugins', row.name)
  const meta = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'))
  if (!meta.host) continue // 没有 host 字段：说明只有浏览器半边
  const mod = await import(pathToFileURL(join(dir, meta.host)).href)
  ctx.plugin({
    name: row.name,
    inject: mod.inject ?? [],
    apply: mod.apply,
    meta: { config: row.config ?? {}, rootDir },
  })
}

// 按 Ctrl+C 时演示：ctx.dispose() 会执行所有 ctx.effect 登记的清理函数
process.on('SIGINT', () => {
  console.log('\n[host] 收到退出信号，开始清理')
  ctx.dispose()
  process.exit(0)
})
