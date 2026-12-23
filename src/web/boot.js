/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）：
 * 读取 window.__DSH_BOOT__ → 加载每个插件的 client.js → 等 uiRenderer 服务就绪后挂载页面。
 * 同时提供 pluginControl 服务，让插件管理页可以真实地"停用/启用"某个插件。
 *
 * window.__DSH_BOOT__ 是 Host 端 host-webserver 写进 HTML 的浏览器插件名单，长这样：
 *   window.__DSH_BOOT__ = {
 *     plugins: [
 *       { id: 'ui-slots', name: 'ui-slots', url: '/plugins/ui-slots/client.js', toggleable: false },
 *       ...
 *     ]
 *   }
 */
import { createContext } from '/shared/context.js'

// #root 是 index.html 里预留的容器，整个页面最后会渲染到这个元素里
const root = document.getElementById('root')

// 读取 Host 写进 HTML 的插件名单
const boot = window.__DSH_BOOT__

async function start() {
  // 1. 创建浏览器端的根 ctx（迷你 Cordis）
  const ctx = createContext()

  // 插件文件只 import 一次，加载后的插件定义缓存起来，停用后再启用时直接复用
  const defs = new Map()    // 插件 id → 插件定义 { id, name, inject, apply }
  const handles = new Map() // 插件 id → 正在运行的插件控制对象（停用后从这里删除）

  /**
   * 按 id 取得插件定义：
   *   - 已经在 defs 里缓存过，直接返回
   *   - 否则从 boot.plugins 里找到这个插件的 url，用浏览器动态 import 加载 client.js
   *   - 把模块导出的 inject、apply 组装成 context.js 需要的对象
   *
   * 注意：浏览器端没有传 meta，所以浏览器插件的 apply 只有第一个参数 ctx。
   */
  async function loadDefinition(id) {
    if (defs.has(id)) return defs.get(id)

    const item = boot.plugins.find((p) => p.id === id)
    if (!item) throw new Error(`找不到插件：${id}`)

    // 浏览器的动态 import：请求 /plugins/<id>/client.js 并执行这个模块。
    // item.url 是运行时从 window.__DSH_BOOT__ 读出来的地址，Vite 打包时不需要分析它；
    // /* @vite-ignore */ 告诉 Vite 保留这行动态 import，不要尝试提前把插件打进外壳。
    const mod = await import(/* @vite-ignore */ item.url)

    const def = {
      id: item.id,
      name: item.name,
      inject: mod.inject ?? [], // 模块没有导出 inject 时，当作不需要任何服务
      apply: mod.apply,
    }
    defs.set(id, def)
    return def
  }

  // 2. 提供给插件的「插件启停服务」
  //    ui-plugin-manager 插件声明 inject: ['slots', 'pluginControl']，
  //    页面上的「停用 / 启用」按钮就是调用这里的方法。
  const pluginControl = {
    /** 列出所有浏览器插件，以及它们是否正在运行、是否允许用户启停 */
    list() {
      return boot.plugins.map((item) => ({
        id: item.id,
        name: item.name,
        active: handles.has(item.id),         // handles 里有它 = 正在运行
        toggleable: item.toggleable === true, // 来自 plugin.json 里的 mini.toggleable
      }))
    },

    /**
     * 停用插件：
     *   1. 调用插件控制对象的 dispose()，执行它用 ctx.effect 保存的所有清理函数
     *   2. 从 handles 里删掉它，之后 list() 会显示「已停用」
     * 清理函数通常包括：从槽位删掉页面和入口、clearInterval 停掉定时器。
     */
    disable(id) {
      const handle = handles.get(id)
      if (!handle) return // 本来就没有在运行，不用做什么
      handle.dispose()
      handles.delete(id)
    },

    /**
     * 启用插件：
     *   - 已经在运行就直接返回
     *   - 否则取出插件定义，重新调用 ctx.plugin(def) 启动它
     * 插件文件已经缓存过，不会重新下载；但 apply 会重新执行一遍，页面和入口会重新注册。
     */
    async enable(id) {
      if (handles.has(id)) return
      const def = await loadDefinition(id)
      handles.set(id, ctx.plugin(def))
    },
  }
  ctx.provide('pluginControl', pluginControl)

  // 3. 按 Host 给的名单逐个加载并启动插件
  //    虽然这里是按顺序调用 import，但插件什么时候执行 apply 由 inject 决定：
  //    例如 ui-renderer 声明 inject: ['slots']，它会等 ui-slots 调用 provide('slots', ...) 后才执行 apply。
  console.log(`[boot] 浏览器插件名单：${boot.plugins.map((p) => p.id).join(', ')}`)
  for (const item of boot.plugins) {
    const def = await loadDefinition(item.id)
    handles.set(item.id, ctx.plugin(def))
  }

  // 4. 等 uiRenderer 服务可用后，把页面挂载到 #root（对应 DSH 的 mountClient）
  //    mini 的 ctx.inject 会把根 ctx 传给这里面的函数，所以用 scope.get('uiRenderer') 取服务；
  //    如果 uiRenderer 已经提供，这个函数会马上执行。
  ctx.inject(['uiRenderer'], (scope) => {
    scope.get('uiRenderer').mount(root)
    console.log('[boot] 界面挂载完成')
  })

  // 5. 一次性停用整个页面里的所有插件（相当于退出应用）
  //    平时更常用的是上面 pluginControl 里的单个插件停用/启用
  window.__miniDispose = () => ctx.dispose()
  console.log('[boot] 打开「插件」页，可以停用/启用「我的演示a」，观察 ctx.effect 的真实清理过程')
}

// 启动失败时（例如插件文件有语法错误、找不到插件），把错误信息显示在页面上，方便排查
start().catch((error) => {
  console.error(error)
  root.textContent = `启动失败：${error.stack ?? error}`
})
