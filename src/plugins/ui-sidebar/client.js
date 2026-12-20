/**
 * ui-sidebar：对应 DSH 的 packages/client/ui-sidebar。
 *
 * 它画左侧导航栏，并声明关键槽位 sidebar.panellist（全局面板入口列表）。
 * 其他插件往这个槽位注册一项，侧边栏就多出一行；点击时按同一个 id 去 main 找页面。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'layout']

export function apply(ctx) {
  const slots = ctx.get('slots')
  const layout = ctx.get('layout')

  // 声明面板入口列表槽位（sidebar 槽位由 ui-layout 声明）
  slots.declare('sidebar.panellist', 'list')

  function SidebarRoot({ renderSlot }) {
    const root = h('div', { className: 'sidebar' })

    function render() {
      root.replaceChildren()

      // 点击品牌名回到默认对话页（selectPanel(null)）
      root.append(h('button', {
        className: 'brand',
        onClick: () => layout.selectPanel(null),
      }, '迷你 Harness'))

      const nav = h('nav', { className: 'sidebar-nav' })
      // 槽位注册表里已经按 order 排好序
      for (const entry of slots.entriesOfSlot('sidebar.panellist')) {
        const { id, label = id } = entry.options
        const active = layout.activePanelId === id
        // 图标来自 sidebar.panellist 里同一个 id 的注册项
        const iconBox = h('span', { className: 'panel-icon' })
        iconBox.append(renderSlot('sidebar.panellist', { size: 18, active }, { only: id }))
        nav.append(h('button', {
          className: `panel-row${active ? ' active' : ''}`,
          onClick: () => layout.selectPanel(id),
        }, iconBox, h('span', {}, label)))
      }
      root.append(nav)
    }

    render()
    // 选中面板变化或入口列表变化时重绘
    ctx.effect(() => layout.subscribe(render))
    ctx.effect(() => slots.subscribe('sidebar.panellist', render))
    return root
  }

  // sidebar 槽位由 ui-layout 声明，用 inject 等声明后再注册
  slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
}
