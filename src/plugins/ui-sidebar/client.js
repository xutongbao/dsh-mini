/**
 * ui-sidebar：对应 DSH 的 packages/client/ui-sidebar。
 *
 * 它负责左侧导航栏本身，并声明一个关键槽位：
 *   sidebar.panellist —— 全局面板入口列表
 *
 * 其他插件（例如 ui-plugin-manager、ui-demo-panel）只要往 sidebar.panellist
 * 注册一项，侧边栏就会自动多出一行入口；点击时按同一个 id 去 main 槽位找页面。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'layout', 'locale']

const NS = 'sidebar'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const layout = ctx.get('layout')
  const locale = ctx.get('locale')

  ctx.effect(() => locale.register(NS, {
    zh: {
      brand: '迷你 Harness',
      panelTitle: '全局面板',
      switchLanguage: '切换 English',
      footer: '学习用迷你架构',
    },
    en: {
      brand: 'Mini Harness',
      panelTitle: 'Global panels',
      switchLanguage: '切换到中文',
      footer: 'Mini architecture for learning',
    },
  }))
  const t = locale.bind(NS)

  // 声明面板入口列表槽位（sidebar 槽位由 ui-layout 声明）
  slots.declare('sidebar.panellist', 'list')

  // ── 收集 sidebar.panellist 的所有入口，按 order 排序 ─────────────────
  let panels = []
  const panelListeners = new Set()

  function resolveLabel(label) {
    return typeof label === 'function' ? label() : label
  }

  function syncPanels() {
    panels = slots.entriesOfSlot('sidebar.panellist').map(({ options }) => ({
      id: options.id,
      order: options.order ?? 0,
      label: resolveLabel(options.label) ?? options.id,
    })).sort((a, b) => a.order - b.order)
    for (const listener of [...panelListeners]) listener()
  }

  // 有插件注册/注销入口时重新收集；切换语言时 label 也要重新算
  ctx.effect(() => slots.subscribe('sidebar.panellist', syncPanels))
  ctx.effect(() => locale.subscribe(syncPanels))
  syncPanels()

  // ── SidebarRoot：画导航栏 ───────────────────────────────────────────
  function SidebarRoot({ renderSlot }) {
    const root = h('div', { className: 'sidebar' })

    function render() {
      root.replaceChildren()

      // 点击品牌名回到默认对话页（selectPanel(null)）
      root.append(h('button', {
        className: 'brand',
        onClick: () => layout.selectPanel(null),
      }, t('brand')))

      root.append(h('div', { className: 'nav-title' }, t('panelTitle')))

      const nav = h('nav', { className: 'sidebar-nav' })
      for (const panel of panels) {
        const active = layout.activePanelId === panel.id
        // 图标来自 sidebar.panellist 槽位里同一个 id 的注册项
        const iconBox = h('span', { className: 'panel-icon' })
        iconBox.append(renderSlot('sidebar.panellist', { size: 18, active }, { only: panel.id }))
        nav.append(h('button', {
          className: `panel-row${active ? ' active' : ''}`,
          onClick: () => layout.selectPanel(panel.id),
        }, iconBox, h('span', { className: 'panel-label' }, panel.label)))
      }
      root.append(nav)

      // 底部：切换语言按钮
      root.append(h('div', { className: 'sidebar-footer' },
        h('button', {
          className: 'footer-button',
          onClick: () => locale.setActive(locale.active === 'zh' ? 'en' : 'zh'),
        }, t('switchLanguage')),
        h('span', { className: 'muted' }, t('footer')),
      ))
    }

    render()
    // 面板选中状态或入口列表变化时重绘
    ctx.effect(() => layout.subscribe(render))
    panelListeners.add(render)
    ctx.effect(() => () => panelListeners.delete(render))
    return root
  }

  slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
}
