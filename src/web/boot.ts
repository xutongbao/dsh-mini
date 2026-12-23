/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）：
 * 读取 window.__DSH_BOOT__ → 加载每个插件的 client.js → 等 uiRenderer 服务就绪后挂载页面。
 * 同时提供 pluginControl 服务，让插件管理页可以真实地"停用/启用"某个插件。
 *
 * 这个文件是 TypeScript，会先经过 Vite 构建（转成普通 JS）再发给浏览器；
 * 浏览器不会直接认识 .ts 文件。
 *
 * window.__DSH_BOOT__ 是 Host 端 host-webserver 写进 HTML 的浏览器插件名单，长这样：
 *   window.__DSH_BOOT__ = {
 *     plugins: [
 *       { id: 'ui-slots', name: 'ui-slots', url: '/plugins/ui-slots/client.js', toggleable: false },
 *       ...
 *     ]
 *   }
 */
import { createContext } from '../shared/context.js'

// ── 类型声明：只描述本文件用到的数据结构 ──────────────────────────────
// TypeScript 的类型只在开发/检查阶段存在，Vite 构建后会被完全删掉，不会影响运行结果。

/** Host 写进 HTML 的插件名单里的一项 */
interface BootPlugin {
  id: string               // 插件编号，例如 'ui-slots'
  name: string             // 插件名字
  url: string              // 浏览器加载插件文件的地址，例如 '/plugins/ui-slots/client.js'
  toggleable?: boolean     // 是否允许在插件管理页里停用/启用
}

/** window.__DSH_BOOT__ 的完整结构 */
interface BootData {
  plugins: BootPlugin[]
}

/** 一个浏览器插件的运行时定义，由 client.js 导出并由 boot 组装而成 */
interface PluginDefinition {
  id: string
  name: string
  inject: string[]         // 这个插件依赖哪些服务名
  // 浏览器插件的 apply 通常只用到第一个参数 ctx；第二个参数 meta 这里用不到
  apply: (ctx: unknown, meta?: unknown) => void
}

/** ctx.plugin() 返回的插件控制对象，调用 dispose() 可以停用插件 */
interface PluginHandle {
  id: string
  name: string
  dispose: () => void
}

// 告诉 TypeScript：window 上还有 Host 注入的启动名单和调试用的全局清理函数
declare global {
  interface Window {
    __DSH_BOOT__?: BootData
    __miniDispose?: () => void
  }
}

// #root 是 index.html 里预留的容器，整个页面最后会渲染到这个元素里
const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('找不到 index.html 里的 #root 容器')
// 再保存成明确类型的常量：这样在下面的函数里使用时，TypeScript 能确认它不是 null
const root: HTMLElement = rootElement

// 读取 Host 写进 HTML 的插件名单
const boot = window.__DSH_BOOT__
if (!boot) throw new Error('缺少 window.__DSH_BOOT__，请通过 npm start 访问页面')
// 同样保存成明确类型的常量，下面的函数里就不用反复判断 undefined
const bootData: BootData = boot

async function start() {
  // 1. 创建浏览器端的根 ctx（迷你 Cordis）
  const ctx = createContext()

  // 插件文件只 import 一次，加载后的插件定义缓存起来，停用后再启用时直接复用
  const defs = new Map<string, PluginDefinition>()    // 插件 id → 插件定义
  const handles = new Map<string, PluginHandle>()     // 插件 id → 正在运行的插件控制对象（停用后从这里删除）

  /**
   * 按 id 取得插件定义：
   *   - 已经在 defs 里缓存过，直接返回
   *   - 否则从 bootData.plugins 里找到这个插件的 url，用浏览器动态 import 加载 client.js
   *   - 把模块导出的 inject、apply 组装成 context.js 需要的对象
   *
   * 注意：浏览器端没有传 meta，所以浏览器插件的 apply 只有第一个参数 ctx。
   */
  async function loadDefinition(id: string): Promise<PluginDefinition> {
    const cached = defs.get(id)
    if (cached) return cached

    const item = bootData.plugins.find((p) => p.id === id)
    if (!item) throw new Error(`找不到插件：${id}`)

    // 浏览器的动态 import：请求 /plugins/<id>/client.js 并执行这个模块。
    // item.url 是运行时从 window.__DSH_BOOT__ 读出来的地址，Vite 打包时不需要分析它；
    // /* @vite-ignore */ 告诉 Vite 保留这行动态 import，不要尝试提前把插件打进外壳。
    const mod: { inject?: string[]; apply: PluginDefinition['apply'] } = await import(/* @vite-ignore */ item.url)

    const def: PluginDefinition = {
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
      return bootData.plugins.map((item) => ({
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
    disable(id: string) {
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
    async enable(id: string) {
      if (handles.has(id)) return
      const def = await loadDefinition(id)
      handles.set(id, ctx.plugin(def))
    },
  }
  ctx.provide('pluginControl', pluginControl)

  // 3. 按 Host 给的名单逐个加载并启动插件
  //    虽然这里是按顺序调用 import，但插件什么时候执行 apply 由 inject 决定：
  //    例如 ui-renderer 声明 inject: ['slots']，它会等 ui-slots 调用 provide('slots', ...) 后才执行 apply。
  console.log(`[boot] 浏览器插件名单：${bootData.plugins.map((p) => p.id).join(', ')}`)
  for (const item of bootData.plugins) {
    const def = await loadDefinition(item.id)
    handles.set(item.id, ctx.plugin(def))
  }

  // 4. 等 uiRenderer 服务可用后，把页面挂载到 #root（对应 DSH 的 mountClient）
  //    mini 的 ctx.inject 会把根 ctx 传给这里面的函数，所以用 scope.get('uiRenderer') 取服务；
  //    如果 uiRenderer 已经提供，这个函数会马上执行。
  ctx.inject(['uiRenderer'], (scope) => {
    // context.js 是普通 JS 文件，TypeScript 看不到它内部方法的完整类型，
    // 这里用 as 告诉 TypeScript：scope 上有 get 方法，返回的 uiRenderer 有 mount 方法
    const uiRenderer = (scope as { get: (name: string) => { mount: (container: HTMLElement) => void } }).get('uiRenderer')
    uiRenderer.mount(root)
    console.log('[boot] 界面挂载完成')
  })

  // 5. 一次性停用整个页面里的所有插件（相当于退出应用）
  //    平时更常用的是上面 pluginControl 里的单个插件停用/启用
  window.__miniDispose = () => ctx.dispose()
  console.log('[boot] 打开「插件」页，可以停用/启用「我的演示a」，观察 ctx.effect 的真实清理过程')
}

// 启动失败时（例如插件文件有语法错误、找不到插件），把错误信息显示在页面上，方便排查
start().catch((error: unknown) => {
  console.error(error)
  // error 的类型是 unknown；先判断它是不是 Error，避免类型检查报错
  root.textContent = `启动失败：${error instanceof Error ? (error.stack ?? error.message) : error}`
})
