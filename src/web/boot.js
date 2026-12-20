/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）：
 * 读取 window.__DSH_BOOT__ → 加载每个插件的 client.js → 等 uiRenderer 服务挂载。
 */
import { createContext } from '/shared/context.js'

const root = document.getElementById('root')
const boot = window.__DSH_BOOT__

async function start() {
  const ctx = createContext()
  console.log(`[boot] 浏览器插件名单：${boot.plugins.map((p) => p.id).join(', ')}`)
  for (const item of boot.plugins) {
    const mod = await import(item.url)
    ctx.plugin({ name: item.name, inject: mod.inject ?? [], apply: mod.apply })
  }
  // 等 uiRenderer 服务就绪后挂载界面（对应 DSH 的 mountClient）
  ctx.inject(['uiRenderer'], (scope) => {
    scope.get('uiRenderer').mount(root)
    console.log('[boot] 界面挂载完成')
  })
}

start().catch((error) => {
  console.error(error)
  root.textContent = `启动失败：${error.stack ?? error}`
})
