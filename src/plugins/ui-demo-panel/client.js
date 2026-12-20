/**
 * ui-demo-panel：给你改着玩的示例插件（最小可复制模板）。
 *
 * 新增一个全局面板入口只需三步：
 *   1. 往 main 槽位注册页面，编号 PANEL_ID
 *   2. 往 sidebar.panellist 槽位注册入口，编号也用 PANEL_ID
 *   3. 在 bundles/web-app/cordis.patch.yml 的 insert 里加一行
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export const PANEL_ID = 'demo' // main 的 key 和 sidebar.panellist 的 id 必须一致

export function apply(ctx) {
  const slots = ctx.get('slots')

  // 侧边栏图标：侧边栏会传入 size 和 active
  function DemoPanelIcon({ size }) {
    return h('svg', {
      width: size, height: size, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'aria-hidden': 'true',
    }, h('path', { d: 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.1L12 17.1 6.4 20l1.2-6.1L3 9.6l6.3-.8z' }))
  }

  // 点击入口后主区域显示的页面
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
      h('p', {}, '这个入口和页面都是 ui-demo-panel 自己注册的，改改这个文件保存再刷新试试。'),
      button,
      counter,
    )
  }

  // 注册 1：页面 → main 槽位
  slots.inject('main', () => slots.register({
    name: 'main',
    key: PANEL_ID,
  }, DemoPage))

  // 注册 2：侧边栏入口 → sidebar.panellist 槽位
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 10, // 比 Plugins 的 0 大，排在它后面
    label: '我的演示',
  }, DemoPanelIcon))
}
