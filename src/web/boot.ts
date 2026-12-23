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

/** Host 通过 SSE 推过来的热更新消息 */
interface HmrMessage {
  type: string             // 目前只有 'rebuilt'：某个插件文件已重新生成
  id?: string              // 更新的插件 id，例如 'ui-demo-panel'
  rev?: string             // 这次构建的版本号，用来拼到 import 地址后避免命中缓存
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

  // 插件文件只 import 一次，加载后的插件定义缓存起来，停用后再启用时直接复用；
  // 热更新时会把新代码的插件定义覆盖进这个缓存
  const defs = new Map<string, PluginDefinition>()    // 插件 id → 插件定义
  const handles = new Map<string, PluginHandle>()     // 插件 id → 正在运行的插件控制对象（停用后从这里删除）
  const revisions = new Map<string, string>()         // 插件 id → 最近一次热替换的版本号（避免同一个版本重复替换）

  // 只有“叶子面板插件”做插件级热替换：
  // 它们用 ctx.effect 完整登记了槽位注册，dispose() 能把页面和入口清干净，重新 apply() 就会注册新组件。
  // 其余插件负责提供全局服务或声明槽位，直接替换会破坏其他插件的依赖，改动时整页刷新更安全。
  const HOT_RELOADABLE = new Set(['ui-demo-panel', 'ui-demo-a-panel', 'ui-plugin-manager'])

  /**
   * 按 id 取得插件定义：
   *   - 没有传 rev 且 defs 里已经缓存过，直接返回
   *   - 否则从 bootData.plugins 里找到这个插件的 url，用浏览器动态 import 加载 client.js
   *   - 把模块导出的 inject、apply 组装成 context.js 需要的对象
   *
   * rev 是热更新时 Host 给的版本号：
   *   浏览器会按完整的 import 地址缓存模块，同一个地址不会再次下载执行；
   *   所以热更新要在地址后拼 ?rev=版本号，让浏览器把它当成一个全新的模块文件。
   *
   * 注意：浏览器端没有传 meta，所以浏览器插件的 apply 只有第一个参数 ctx。
   */
  async function loadDefinition(id: string, rev?: string): Promise<PluginDefinition> {
    if (rev === undefined) {
      const cached = defs.get(id)
      if (cached) return cached
    }

    const item = bootData.plugins.find((p) => p.id === id)
    if (!item) throw new Error(`找不到插件：${id}`)

    // 浏览器的动态 import：请求 /plugins/<id>/client.js 并执行这个模块。
    // item.url 是运行时从 window.__DSH_BOOT__ 读出来的地址，Vite 打包时不需要分析它；
    // /* @vite-ignore */ 告诉 Vite 保留这行动态 import，不要尝试提前把插件打进外壳。
    const url = rev === undefined ? item.url : `${item.url}?rev=${encodeURIComponent(rev)}`
    const mod: { inject?: string[]; apply: PluginDefinition['apply'] } = await import(/* @vite-ignore */ url)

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

  // ── 插件级热替换：对应 DSH 的 entries.reload(id, rev) ────────────────
  /**
   * 用新版本代码替换一个正在运行的插件：
   *   1. 先用带 ?rev= 的地址加载新代码（加载失败时旧插件还在运行）
   *   2. dispose() 旧插件，执行它用 ctx.effect 登记的清理函数
   *      → 槽位里的页面和入口被注销，槽位通知侧边栏和 AppFrame 重新渲染
   *   3. 用新插件定义重新 ctx.plugin()，apply() 重新注册页面和入口
   *
   * 如果插件当前处于“已停用”状态（handles 里没有它）：
   *   只更新 defs 里的新定义，保持停用，等用户点「启用」时直接用新代码。
   */
  async function reloadPlugin(id: string, rev: string): Promise<void> {
    if (!HOT_RELOADABLE.has(id)) {
      // 基础插件提供全局服务或声明槽位，不能简单 dispose 后重来；
      // 它的文件更新时直接刷新整页，让所有插件从头加载一次
      console.log(`[hmr] ${id} 是基础插件，整页刷新以加载新代码`)
      location.reload()
      return
    }

    if (revisions.get(id) === rev) return // 同一个版本已经替换过，忽略重复消息

    // 先加载新代码：新旧模块地址不同，浏览器会重新请求并执行
    const nextDef = await loadDefinition(id, rev)
    const oldHandle = handles.get(id)
    if (oldHandle) {
      oldHandle.dispose()
      handles.delete(id)
      handles.set(id, ctx.plugin(nextDef))
    }
    revisions.set(id, rev)
    console.log(`[hmr] 已热替换插件：${id}（rev=${rev}）`)
  }

  // 所有热替换排成队列依次执行，避免两个插件同时更新时互相打断
  let reloadQueue: Promise<void> = Promise.resolve()
  function enqueueReload(id: string, rev: string): void {
    reloadQueue = reloadQueue
      .then(() => reloadPlugin(id, rev))
      .catch((error: unknown) => {
        console.error(`[hmr] 热替换 ${id} 失败：`, error)
      })
  }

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

  // 5. 连接 Host 的热更新通道（SSE 长连接）
  //    Host 的 host-hmr 插件发现插件文件变化后，会推送：
  //      data: {"type":"rebuilt","id":"ui-demo-panel","rev":"a1b2c3d4e5"}
  const source = new EventSource('/__hmr')
  source.onopen = () => console.log('[hmr] 已连接热更新通道')
  source.onmessage = (event: MessageEvent) => {
    try {
      const message = JSON.parse(event.data) as HmrMessage
      if (message.type === 'rebuilt' && message.id && message.rev) {
        console.log(`[hmr] 收到插件更新：${message.id}（rev=${message.rev}）`)
        enqueueReload(message.id, message.rev)
      }
    } catch (error) {
      console.error('[hmr] 无法解析热更新消息：', error)
    }
  }
  source.onerror = () => console.warn('[hmr] 热更新连接断开，浏览器会自动重连')

  // 6. 一次性停用整个页面里的所有插件（相当于退出应用）
  //    平时更常用的是上面 pluginControl 里的单个插件停用/启用
  window.__miniDispose = () => {
    source.close()
    ctx.dispose()
  }
  console.log('[boot] 打开「插件」页，可以停用/启用「我的演示a」，观察 ctx.effect 的真实清理过程')
}

// 启动失败时（例如插件文件有语法错误、找不到插件），把错误信息显示在页面上，方便排查
start().catch((error: unknown) => {
  console.error(error)
  // error 的类型是 unknown；先判断它是不是 Error，避免类型检查报错
  root.textContent = `启动失败：${error instanceof Error ? (error.stack ?? error.message) : error}`
})
