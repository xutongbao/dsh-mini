/**
 * Host 入口（Node 端）。
 *
 * 对应 DSH 里 `dsh --profile web` 的启动过程，这里压缩成三步：
 *   1. 读取多层 cordis.patch.yml，组装出最终的插件行列表
 *   2. 创建 Host 上下文，加载每一行插件的 Host 半边
 *   3. 由 host-webserver 插件把页面和浏览器插件名单提供给浏览器
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { createContext } from '../shared/context.js'
import { applyPatches } from './patch.mjs'

/** 项目根目录：src/host/main.mjs → 往上两级 */
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * 读取一个 YAML 补丁文件。
 * @param {string} file 文件路径
 * @param {boolean} optional 文件不存在时是否允许跳过
 * @returns {Array<object>}
 */
function readPatches(file, optional = false) {
  if (!existsSync(file)) {
    if (optional) return []
    throw new Error(`找不到补丁文件：${file}`)
  }
  const parsed = YAML.parse(readFileSync(file, 'utf8'))
  if (parsed == null) return []
  if (!Array.isArray(parsed)) throw new Error(`${file} 最外层必须是数组`)
  return parsed
}

// ── 第 1 步：按层叠加补丁，得到最终插件行 ─────────────────────────────
// 顺序和 DSH 类似：基础层 → Web 层 → 用户层；越靠后优先级越高。
const rows = []
const layers = [
  { label: 'dsh-base', file: join(rootDir, 'bundles/base/cordis.patch.yml'), optional: false },
  { label: 'dsh-web-app', file: join(rootDir, 'bundles/web-app/cordis.patch.yml'), optional: false },
  { label: 'profile:web', file: join(rootDir, 'profiles/web/cordis.patch.yml'), optional: true },
]
for (const layer of layers) {
  const patches = readPatches(layer.file, layer.optional)
  applyPatches(rows, patches, (message) => console.warn(`[${layer.label}] ${message}`))
}
console.log(`[host] 组合后的插件行：${rows.map((row) => `${row.id}${row.disabled ? '（禁用）' : ''}`).join(', ')}`)

// ── 第 2 步：创建 Host 上下文并加载 Host 插件 ─────────────────────────
const ctx = createContext()
// 把最终插件行提供给 host-modules，用来扫描浏览器插件名单
ctx.provide('hostRows', rows)

for (const row of rows) {
  if (row.disabled) continue
  const pluginDir = join(rootDir, 'src', 'plugins', row.name)
  let meta
  try {
    meta = JSON.parse(readFileSync(join(pluginDir, 'plugin.json'), 'utf8'))
  } catch {
    console.warn(`[host] 找不到插件元数据：${row.name}`)
    continue
  }
  // 没有 host 字段说明它只有浏览器半边，Host 这边跳过
  if (!meta.host) continue
  const moduleUrl = pathToFileURL(join(pluginDir, meta.host)).href
  const mod = await import(moduleUrl)
  ctx.plugin({
    name: row.name,
    inject: mod.inject ?? [],
    apply: mod.apply,
    // meta 就是插件「这一行自己的配置和运行环境」
    meta: { config: row.config ?? {}, rootDir, row },
  })
}
