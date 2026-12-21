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

  // 学习用：在浏览器控制台执行 __miniDispose() 可模拟插件销毁，
  // 观察 ctx.effect 登记的清理函数被依次执行。
  window.__miniDispose = () => ctx.dispose()
  console.log('[boot] 提示：在控制台执行 __miniDispose() 可以观察 ctx.effect 的清理过程')
}

start().catch((error) => {
  console.error(error)
  root.textContent = `启动失败：${error.stack ?? error}`
})
