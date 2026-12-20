/**
 * ui-sidebar：画左侧导航栏，并声明关键槽位 sidebar.panellist（全局面板入口列表）。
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
      root.replaceChildren(
        h('button', { className: 'brand', onClick: () => layout.selectPanel(null) }, '迷你 Harness'),
        h('nav', { className: 'sidebar-nav' },
          // 槽位注册表已经按 order 排好序
          ...slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
            const { id, label = id } = options
            const active = layout.activePanelId === id
            return h('button', {
              className: `panel-row${active ? ' active' : ''}`,
              onClick: () => layout.selectPanel(id),
            },
              h('span', { className: 'panel-icon' },
                renderSlot('sidebar.panellist', { size: 18, active }, { only: id })),
              h('span', {}, label),
            )
          }),
        ),
      )
    }

    render()
    layout.subscribe(render)
    slots.subscribe('sidebar.panellist', render)
    return root
  }

  // sidebar 槽位由 ui-layout 声明，用 inject 等声明后再注册
  slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
}
