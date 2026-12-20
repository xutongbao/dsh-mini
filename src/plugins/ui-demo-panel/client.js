/**
 * ui-demo-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export const PANEL_ID = 'demo'

export function apply(ctx) {
  const slots = ctx.get('slots')

  function DemoPanelIcon({ size }) {
    return h('svg', {
      width: size, height: size, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'aria-hidden': 'true',
    }, h('path', { d: 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.1L12 17.1 6.4 20l1.2-6.1L3 9.6l6.3-.8z' }))
  }

  function DemoPage() {
    let count = 0
    const counter = h('p', { className: 'counter' }, '你点了 0 次')
    const button = h('button', {
      className: 'primary-button',
      onClick: () => {
        count += 1
        counter.textContent = `你点了 ${count} 次`
      },
    }, '点我 +1')
    return h('div', { className: 'page' },
      h('h1', {}, '这是我自己的面板'),
      h('p', {}, '改改这个文件保存再刷新，看看效果。'),
      button,
      counter,
    )
  }

  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage))
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 10, label: '我的演示',
  }, DemoPanelIcon))
}
