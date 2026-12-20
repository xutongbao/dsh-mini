/**
 * ui-demo-panel：你自己练习用的示例插件，对应 DSH 里的 ui-demo-panel。
 *
 * 想新增一个全局面板入口，只需要：
 *   1. 往 main 槽位注册页面，编号 PANEL_ID
 *   2. 往 sidebar.panellist 槽位注册入口，编号也用 PANEL_ID
 *   3. 在 bundles/web-app/cordis.patch.yml 的 insert 里加一行
 *
 * 下面每一段都可以改着玩：改名字、改排序、改图标、改页面内容。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'locale']

const NS = 'demoPanel'
export const PANEL_ID = 'demo' // main 的 key 和 sidebar.panellist 的 id 必须一致

export function apply(ctx) {
  const slots = ctx.get('slots')
  const locale = ctx.get('locale')

  // 本插件的文案：改这里就能改侧边栏文字（支持中英切换）
  ctx.effect(() => locale.register(NS, {
    zh: {
      panel: '我的演示',
      title: '这是我自己的面板',
      description: '这个入口和页面都是 ui-demo-panel 自己注册的。改改这个文件保存，刷新页面看看变化。',
      button: '点我 +1',
      count: '你点了 {count} 次',
    },
    en: {
      panel: 'My Demo',
      title: 'This is my own panel',
      description: 'This entry and page are registered by ui-demo-panel itself. Edit this file, refresh, and see what changes.',
      button: 'Click me +1',
      count: 'Clicked {count} times',
    },
  }))
  const t = locale.bind(NS)

  // 侧边栏图标组件：侧边栏会传入 size（大小）和 active（是否选中）
  function DemoPanelIcon({ size }) {
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'aria-hidden': 'true',
    },
      h('path', { d: 'M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.1L12 17.1 6.4 20l1.2-6.1L3 9.6l6.3-.8z' }),
    )
  }

  // 点击入口后主区域显示的页面
  function DemoPage() {
    let count = 0
    const counter = h('p', { className: 'counter' }, t('count', { count }))
    const button = h('button', {
      className: 'primary-button',
      onClick: () => {
        count += 1
        counter.textContent = t('count', { count })
      },
    }, t('button'))

    return h('div', { className: 'page' },
      h('h1', {}, t('title')),
      h('p', {}, t('description')),
      button,
      counter,
    )
  }

  // 第一次注册：页面 → main 槽位（keyed 槽位，按 key 切换）
  slots.inject('main', () => slots.register({
    name: 'main',
    key: PANEL_ID,
  }, DemoPage))

  // 第二次注册：侧边栏入口 → sidebar.panellist 槽位（list 槽位，按 order 排序）
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 10, // 比 Plugins 的 0 大，所以排在后面
    label: () => t('panel'), // 写成函数，切换语言时文字会自动更新
  }, DemoPanelIcon))
}
