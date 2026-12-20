/**
 * ui-layout：对应 DSH 的 packages/client/ui-layout。
 *
 * 三件事：
 *   1. 声明 root / sidebar / main 槽位
 *   2. 提供 layout 服务：selectPanel(id) 切换主区域页面
 *   3. 往 root 槽位注册 AppFrame（左栏 + 主区域）
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export function apply(ctx) {
  const slots = ctx.get('slots')

  // 1. 声明槽位（声明槽位 = 拥有渲染权）
  slots.declare('root', 'single')     // 整个界面的最外层
  slots.declare('sidebar', 'single')  // 左侧导航栏
  slots.declare('main', 'keyed')      // 主区域：按 key 切换不同页面

  // 2. layout 服务：管理当前选中的全局面板（null 表示默认对话页）
  let activePanelId = null
  const listeners = new Set()
  const layout = {
    get activePanelId() {
      return activePanelId
    },
    hasMainPanel(id) {
      return slots.entriesOfSlot('main').some((entry) => entry.options.key === id)
    },
    selectPanel(id) {
      if (id !== null && !layout.hasMainPanel(id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  ctx.provide('layout', layout)

  // 3. 默认对话页：main 槽位里 key 为 "conversation" 的页面
  slots.register({ name: 'main', key: 'conversation' }, function ConversationPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '欢迎使用迷你版 Harness'),
      h('p', {}, '点击左侧的「插件」或「我的演示」，观察主区域是怎么切换的。'),
    )
  })

  // 4. AppFrame：注册到 root 槽位，负责画左栏和主区域
  function AppFrame({ renderSlot }) {
    const root = h('div', { className: 'app-frame' })
    const sidebarBox = h('aside', { className: 'sidebar-column' })
    const mainBox = h('main', { className: 'main-column' })
    root.append(sidebarBox, mainBox)
    sidebarBox.append(renderSlot('sidebar', {}))

    function renderMain() {
      // 按 activePanelId 找 main 槽位里对应 key 的页面
      mainBox.replaceChildren(renderSlot('main', {}, { entryKey: layout.activePanelId ?? 'conversation' }))
    }
    renderMain()
    ctx.effect(() => layout.subscribe(renderMain))
    return root
  }
  slots.register({ name: 'root' }, AppFrame)
}
