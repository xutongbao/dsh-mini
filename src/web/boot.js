/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）：
 * 读取 window.__DSH_BOOT__ → 加载每个插件的 client.js → 等 uiRenderer 服务挂载。
 * 同时提供 pluginControl 服务，让插件管理页可以真实地"停用/启用"某个插件。
 */
import { createContext } from '/shared/context.js'

const root = document.getElementById('root')
const boot = window.__DSH_BOOT__

async function start() {
  const ctx = createContext()
  const defs = new Map()    // 插件 id → 插件定义（模块只 import 一次，之后复用）
  const handles = new Map() // 插件 id → 当前激活的生命周期句柄

  async function loadDefinition(id) {
    if (defs.has(id)) return defs.get(id)
    const item = boot.plugins.find((p) => p.id === id)
    if (!item) throw new Error(`找不到插件：${id}`)
    const mod = await import(item.url)
    const def = { id: item.id, name: item.name, inject: mod.inject ?? [], apply: mod.apply }
    defs.set(id, def)
    return def
  }

  // 提供给插件的"插件启停服务"（类似真实项目里的插件管理能力）
  const pluginControl = {
    list() {
      return boot.plugins.map((item) => ({
        id: item.id,
        name: item.name,
        active: handles.has(item.id),
        toggleable: item.toggleable === true,
      }))
    },
    // 停用：销毁该插件的句柄 → 执行它登记的所有 ctx.effect 清理函数
    disable(id) {
      const handle = handles.get(id)
      if (!handle) return
      handle.dispose()
      handles.delete(id)
    },
    // 启用：重新执行一次该插件的 apply（模块已经缓存，不会重复下载）
    async enable(id) {
      if (handles.has(id)) return
      const def = await loadDefinition(id)
      handles.set(id, ctx.plugin(def))
    },
  }
  ctx.provide('pluginControl', pluginControl)

  console.log(`[boot] 浏览器插件名单：${boot.plugins.map((p) => p.id).join(', ')}`)
  for (const item of boot.plugins) {
    const def = await loadDefinition(item.id)
    handles.set(item.id, ctx.plugin(def))
  }

  // 等 uiRenderer 服务就绪后挂载界面（对应 DSH 的 mountClient）
  ctx.inject(['uiRenderer'], (scope) => {
    scope.get('uiRenderer').mount(root)
    console.log('[boot] 界面挂载完成')
  })

  // 整个页面的"大退场"：一次性销毁所有插件（正常开发里更常用的是上面的单个插件启停）
  window.__miniDispose = () => ctx.dispose()
  console.log('[boot] 打开「插件」页，可以停用/启用「我的演示a」，观察 ctx.effect 的真实清理过程')
}

start().catch((error) => {
  console.error(error)
  root.textContent = `启动失败：${error.stack ?? error}`
})
