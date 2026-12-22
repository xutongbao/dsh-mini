/**
 * 浏览器启动内核（简化版 DSH packages/client/web/src/boot.ts）：
 * 创建模块表 → 加载每个插件的 client.js bundle → 通过迷你 Cordis 按依赖激活插件 →
 * 等 uiRenderer 服务就绪后挂载 React 页面。
 *
 * 和上一版的区别（对齐真实 DSH）：
 *   - 插件的 client.js 不再是源文件，而是 tsdown 打包出来的 bundle；
 *   - bundle 执行时会调用 window.__ModuleLoader__.load({ id, factory, provides }) 登记自己；
 *   - boot 用 <script> 加载插件 bundle，再用模块表的 import(id) 取插件的 inject / apply；
 *   - 声明了 dsh.client.immediately 的插件（ui-react）先加载，它负责把 React 放进共享模块表。
 *
 * window.__DSH_BOOT__ 是 Host 端 host-webserver 写进 HTML 的浏览器插件名单，长这样：
 *   window.__DSH_BOOT__ = {
 *     plugins: [
 *       { id: 'ui-react', name: 'ui-react', url: '/plugins/ui-react/client.js', immediately: true, toggleable: false },
 *       { id: 'ui-slots', ... },
 *     ]
 *   }
 */
import './styles.css'
import { createContext } from '../shared/context'
import type { PluginDefinition, PluginHandle, RootContext } from '../shared/context'
import { createBrowserModuleTable } from './module-table'
import type { BrowserModuleTable } from './module-table'

interface BootPlugin {
  id: string
  name: string
  url: string
  toggleable?: boolean
  immediately?: boolean
}

interface BootData {
  plugins: BootPlugin[]
}

declare global {
  interface Window {
    __DSH_BOOT__: BootData
    __ModuleLoader__?: BrowserModuleTable
    __miniDispose?: () => void
  }
}

// #root 是 index.html 里预留的容器，整个页面最后会渲染到这个元素里
const root = document.getElementById('root')!

// 读取 Host 写进 HTML 的插件名单
const boot = window.__DSH_BOOT__

// 浏览器模块表：插件 bundle 会调用 window.__ModuleLoader__.load(...) 登记自己
const moduleTable = createBrowserModuleTable()
window.__ModuleLoader__ = moduleTable

// 同一个插件 bundle 只下载一次，下载后的 Promise 缓存起来
const scriptLoads = new Map<string, Promise<void>>()

/** 往页面里插入一个 <script> 加载插件 bundle，等它执行完（调用 load 登记）后 resolve */
function loadScript(item: BootPlugin): Promise<void> {
  const cached = scriptLoads.get(item.id)
  if (cached) return cached

  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = item.url
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`加载插件脚本失败：${item.url}`))
    document.head.append(script)
  })
  scriptLoads.set(item.id, promise)
  return promise
}

async function start(): Promise<void> {
  // 1. 创建浏览器端的根 ctx（迷你 Cordis）
  const ctx: RootContext = createContext()

  // 插件定义缓存：停用后再启用时直接复用，不用再执行一遍 bundle
  const defs = new Map<string, PluginDefinition>()
  const handles = new Map<string, PluginHandle>()

  /**
   * 按 id 取得插件定义：
   *   - 已经在 defs 里缓存过，直接返回
   *   - 否则先加载 /plugins/<id>/client.js（bundle 会登记到模块表）
   *   - 再用 moduleTable.import(id) 执行 bundle 工厂，拿到模块导出的 inject / apply
   *
   * 注意：浏览器端没有传 meta，所以浏览器插件的 apply 只有第一个参数 ctx。
   */
  async function loadDefinition(id: string): Promise<PluginDefinition> {
    const cached = defs.get(id)
    if (cached) return cached

    const item = boot.plugins.find((p) => p.id === id)
    if (!item) throw new Error(`找不到插件：${id}`)

    // ① 用 <script> 下载并执行 bundle；bundle 里的 window.__ModuleLoader__.load(...) 会登记自己
    await loadScript(item)
    // ② 从模块表里执行工厂，取得模块的 exports（inject / apply 等）
    const mod = moduleTable.import(id)
    if (typeof mod.apply !== 'function') {
      throw new Error(`插件 ${id} 的 bundle 没有导出 apply 函数`)
    }

    const def: PluginDefinition = {
      id: item.id,
      name: item.name,
      inject: Array.isArray(mod.inject) ? (mod.inject as string[]) : [],
      apply: mod.apply as PluginDefinition['apply'],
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
     * bundle 已经加载并缓存过，不会重新下载；但 apply 会重新执行一遍，页面和入口会重新注册。
     */
    async enable(id: string) {
      if (handles.has(id)) return
      const def = await loadDefinition(id)
      handles.set(id, ctx.plugin(def))
    },
  }
  ctx.provide('pluginControl', pluginControl)

  // 3. 按 Host 给的名单逐个加载并启动插件
  //    先加载 immediately 插件（ui-react），它提供 React 到共享模块表；
  //    再加载其余插件，它们的 bundle 里 require("react") 才能从模块表里取到 React。
  const immediate = boot.plugins.filter((item) => item.immediately)
  const normal = boot.plugins.filter((item) => !item.immediately)

  console.log(`[boot] 浏览器插件名单：${boot.plugins.map((p) => p.id).join(', ')}`)
  for (const item of [...immediate, ...normal]) {
    const def = await loadDefinition(item.id)
    handles.set(item.id, ctx.plugin(def))
  }

  // 4. 等 uiRenderer 服务可用后，把页面挂载到 #root（对应 DSH 的 mountClient）
  ctx.inject(['uiRenderer'], (scope) => {
    scope.get<{ mount(container: HTMLElement): void }>('uiRenderer').mount(root)
    console.log('[boot] 界面挂载完成')
  })

  // 5. 一次性停用整个页面里的所有插件（相当于退出应用）
  window.__miniDispose = () => ctx.dispose()
  console.log('[boot] 打开「插件」页，可以停用/启用「我的演示a」，观察 ctx.effect 的真实清理过程')
}

// 启动失败时（例如插件 bundle 有语法错误、找不到插件），把错误信息显示在页面上，方便排查
start().catch((error: unknown) => {
  console.error(error)
  root.textContent = `启动失败：${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
})
