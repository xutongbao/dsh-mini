/**
 * ui-layout：页面的整体外框。负责：
 *   1. 声明三个基础槽位：root（最外层）、sidebar（左栏）、main（主区域，按 key 选页面）
 *   2. 提供 layout 服务：selectPanel(id) 切换主区域页面，subscribe(fn) 监听切换
 *   3. 往 main 槽位注册默认的 conversation 页面
 *   4. 往 root 槽位注册 AppFrame（左栏 + 主区域）
 *
 * 它只负责画外框和切换，不关心各个面板是谁注册的。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export function apply(ctx) {
  const slots = ctx.get('slots')

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────
  // 必须先 declare，后面才能 register。三种类型的区别：
  //   single：只渲染第一个注册的组件
  //   list：  按 order 从小到大排序，供侧边栏逐项读取
  //   keyed： 按 key 选一个组件渲染
  slots.declare('root', 'single')     // 整个页面的最外层
  slots.declare('sidebar', 'single')  // 左侧导航栏
  slots.declare('main', 'keyed')      // 主区域：按 key 切换页面

  // ── 2. layout 服务：记录主区域当前显示哪个面板 ──────────────────────
  // activePanelId 为 null 时，主区域显示默认的 conversation 页面
  let activePanelId = null
  const listeners = new Set() // 所有订阅「面板切换」的函数
  const layout = {
    get activePanelId() {
      return activePanelId
    },

    /**
     * 切换主区域显示的面板。传 null 表示回到默认对话页。
     * 切换前先检查 main 槽位里有没有 key 对应的页面，避免切过去后主区域空白。
     */
    selectPanel(id) {
      if (id !== null && !slots.entriesOfSlot('main').some((e) => e.options.key === id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      // 通知所有订阅了这个事件的函数（ui-sidebar 重画高亮，AppFrame 重画主区域）
      for (const fn of listeners) fn()
    },

    /**
     * 订阅面板切换：以后每次 selectPanel 都会调用 fn。
     * @returns {() => void} 取消订阅函数；通常交给 ctx.effect 保存，
     *          插件停用时自动调用，避免这个函数一直被保存在 listeners 里
     */
    subscribe(fn) {
      listeners.add(fn)
      // 返回取消订阅函数，交给 ctx.effect 保存，ctx.dispose() 时会自动调用
      return () => listeners.delete(fn)
    },
  }
  ctx.provide('layout', layout)

  // ── 3. 默认对话页 ───────────────────────────────────────────────────
  // key 为 'conversation'；activePanelId 为 null 时 AppFrame 就显示这一页
  slots.register({ name: 'main', key: 'conversation' }, function ConversationPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '1欢迎使用迷你版 Harness'),
      h('p', {}, '点击左侧的「插件」或「我的演示」，观察主区域怎么切换。'),
    )
  })

  // ── 4. AppFrame：注册到 root 槽位 ───────────────────────────────────
  // renderSlot 会作为参数传给 root 槽位里的组件，所以这里可以解构出 { renderSlot }
  function AppFrame({ renderSlot }) {
    // 左边的容器：里面放 sidebar 槽位渲染出的导航栏
    const sidebarBox = h('aside', { className: 'sidebar-column' })
    // 右边的容器：里面放 main 槽位渲染出的页面
    const mainBox = h('main', { className: 'main-column' })
    sidebarBox.append(renderSlot('sidebar', {}))

    // 根据 layout.activePanelId 渲染 main 槽位：
    //   activePanelId 为 null 时，用 'conversation' 作为 key
    function renderMain() {
      mainBox.replaceChildren(renderSlot('main', {}, { entryKey: layout.activePanelId ?? 'conversation' }))
    }
    renderMain()

    // ctx.effect：执行 layout.subscribe，并把返回的取消订阅函数保存起来；
    // 插件停用或页面销毁时会自动取消订阅
    ctx.effect(() => layout.subscribe(renderMain), 'ui-layout: 订阅面板切换')
    return h('div', { className: 'app-frame' }, sidebarBox, mainBox)
  }
  slots.register({ name: 'root' }, AppFrame)
}
