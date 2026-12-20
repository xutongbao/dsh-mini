/**
 * ui-demo-a-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export const PANEL_ID = 'demo-a'

export function apply(ctx) {
  const slots = ctx.get('slots')

  function DemoPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '4这是我自己的面板'),
      h('p', {}, '改改这个文件保存再刷新，看看效果。'),
    )
  }

  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage))
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: '我的演示a',
  }))
}
