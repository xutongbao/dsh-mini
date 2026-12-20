/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）。
 *
 * 流程：
 *   1. 读取 Host 注入的 window.__DSH_BOOT__（浏览器插件名单）
 *   2. 逐个动态 import 插件的 client.js，注册到迷你 Cordis 上下文
 *   3. 等插件按 inject 依赖自动激活后，交给 ui-renderer 服务挂载界面
 *
 * 这一步和 SPA 最大的不同：不是直接渲染一个 App 组件，而是先把插件都激活。
 */
import { createContext } from '/shared/context.js'

const rootEl = document.getElementById('root')
const boot = window.__DSH_BOOT__

async function start() {
  if (!boot || !Array.isArray(boot.plugins)) {
    throw new Error('缺少 window.__DSH_BOOT__，Host 没有注入启动清单')
  }

  const ctx = createContext()
  console.log(`[boot] 收到浏览器插件名单（共 ${boot.plugins.length} 个）：${boot.plugins.map((plugin) => plugin.id).join(', ')}`)

  // 依次加载每个浏览器插件的 client.js
  for (const item of boot.plugins) {
    try {
      const mod = await import(item.url)
      // 优先使用插件模块自己导出的 inject（对应 DSH 的 Cordis 服务注入）
      const inject = Array.isArray(mod.inject) ? mod.inject : (item.inject ?? [])
      ctx.plugin({
        name: item.name,
        inject,
        apply: mod.apply,
      })
    } catch (error) {
      // 单个可选插件失败不阻止整个页面启动，方便排查
      console.error(`[boot] 加载插件 ${item.id} 失败：`, error)
    }
  }

  // 最后一步：等 uiRenderer 服务出现后挂载界面（对应 DSH 的 mountClient）
  ctx.inject(['uiRenderer'], (scope) => {
    scope.get('uiRenderer').mount(rootEl)
    console.log('[boot] 界面挂载完成')
  })
}

start().catch((error) => {
  console.error(error)
  rootEl.replaceChildren()
  const pre = document.createElement('pre')
  pre.className = 'boot-error'
  pre.textContent = `启动失败：\n${String(error?.stack ?? error)}`
  rootEl.append(pre)
})
