/**
 * ui-layout：对应 DSH 的 packages/client/ui-layout。
 *
 * 它做三件事：
 *   1. 声明 root / sidebar / main 三个槽位
 *   2. 提供 layout 服务：selectPanel(id) 负责切换主区域显示的页面
 *   3. 往 root 槽位注册 AppFrame（左栏 + 主区域的整体框架）
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'locale']

const NS = 'common'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const locale = ctx.get('locale')

  // 注册公共文案
  ctx.effect(() => locale.register(NS, {
    zh: {
      appName: '迷你版 DeepSeek Harness',
      conversationTitle: '欢迎使用迷你版 Harness',
      conversationBody: '点击左侧的「插件」或「我的演示」，观察主区域是怎么切换的。',
    },
    en: {
      appName: 'Mini DeepSeek Harness',
      conversationTitle: 'Welcome to Mini Harness',
      conversationBody: 'Click "Plugins" or "My Demo" on the left to see how the main area switches.',
    },
  }))
  const t = locale.bind(NS)

  // ── 1. 声明槽位（声明槽位 = 拥有渲染权）────────────────────────────
  slots.declare('root', 'single')      // 整个界面的最外层
  slots.declare('sidebar', 'single')   // 左侧导航栏
  slots.declare('main', 'keyed')       // 主区域：按 key 切换不同页面

  // ── 2. layout 服务：管理当前选中的全局面板 ─────────────────────────
  let activePanelId = null // null 表示显示默认对话页
  const listeners = new Set()

  const layout = {
    get activePanelId() {
      return activePanelId
    },
    /** main 槽位里有没有对应 key 的页面 */
    hasMainPanel(id) {
      return slots.entriesOfSlot('main').some((entry) => entry.options.key === id)
    },
    /** 切换主区域显示的页面；没有对应页面时直接报错，方便早发现问题 */
    selectPanel(id) {
      if (id !== null && !layout.hasMainPanel(id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      for (const listener of [...listeners]) listener()
    },
    /** 订阅选中面板的变化 */
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  ctx.provide('layout', layout)

  // ── 3. 默认对话页：main 槽位里 key 为 "conversation" 的页面 ────────
  function ConversationPage() {
    return h('div', { className: 'page' },
      h('h1', {}, t('conversationTitle')),
      h('p', {}, t('conversationBody')),
    )
  }
  slots.register({ name: 'main', key: 'conversation' }, ConversationPage)

  // ── 4. AppFrame：注册到 root 槽位，负责画左栏和主区域 ───────────────
  function AppFrame({ renderSlot }) {
    const root = h('div', { className: 'app-frame' })
    const sidebarBox = h('aside', { className: 'sidebar-column' })
    const mainBox = h('main', { className: 'main-column' })
    root.append(sidebarBox, mainBox)

    // 左栏交给 sidebar 槽位里的组件去画
    sidebarBox.append(renderSlot('sidebar', { wide: true }))

    // 主区域根据 layout.activePanelId 选择 main 槽位的 key
    function renderMain() {
      const panelId = layout.activePanelId
      mainBox.replaceChildren(renderSlot('main', {}, { entryKey: panelId ?? 'conversation' }))
    }
    renderMain()
    ctx.effect(() => layout.subscribe(renderMain))
    return root
  }

  slots.register({ name: 'root' }, AppFrame)
}
