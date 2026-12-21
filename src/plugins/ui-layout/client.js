/**
 * ui-layout：声明 root / sidebar / main 槽位，提供 layout 服务，
 * 并往 root 槽位注册 AppFrame（左栏 + 主区域）。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export function apply(ctx) {
  const slots = ctx.get('slots')

  slots.declare('root', 'single')     // 整个界面的最外层
  slots.declare('sidebar', 'single')  // 左侧导航栏
  slots.declare('main', 'keyed')      // 主区域：按 key 切换页面

  // layout 服务：selectPanel(id) 切换主区域页面；null 表示默认对话页
  let activePanelId = null
  const listeners = new Set()
  const layout = {
    get activePanelId() {
      return activePanelId
    },
    selectPanel(id) {
      if (id !== null && !slots.entriesOfSlot('main').some((e) => e.options.key === id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      for (const fn of listeners) fn()
    },
    subscribe(fn) {
      listeners.add(fn)
      // 返回取消订阅函数，交给 ctx.effect 保存，ctx.dispose() 时会自动调用
      return () => listeners.delete(fn)
    },
  }
  ctx.provide('layout', layout)

  // 默认对话页：main 槽位里 key 为 conversation 的页面
  slots.register({ name: 'main', key: 'conversation' }, function ConversationPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '1欢迎使用迷你版 Harness'),
      h('p', {}, '点击左侧的「插件」或「我的演示」，观察主区域怎么切换。'),
    )
  })

  // AppFrame：注册到 root 槽位
  function AppFrame({ renderSlot }) {
    const sidebarBox = h('aside', { className: 'sidebar-column' })
    const mainBox = h('main', { className: 'main-column' })
    sidebarBox.append(renderSlot('sidebar', {}))

    function renderMain() {
      mainBox.replaceChildren(renderSlot('main', {}, { entryKey: layout.activePanelId ?? 'conversation' }))
    }
    renderMain()
    // ctx.effect：subscribe 返回的取消订阅函数会被自动登记，销毁时自动清理
    ctx.effect(() => layout.subscribe(renderMain), 'ui-layout: 订阅面板切换')
    return h('div', { className: 'app-frame' }, sidebarBox, mainBox)
  }
  slots.register({ name: 'root' }, AppFrame)
}
