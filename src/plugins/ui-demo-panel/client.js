/**
 * ui-demo-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export const PANEL_ID = 'demo'

export function apply(ctx) {
  const slots = ctx.get('slots')

  function DemoPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '3这是我自己的面板'),
      h('p', {}, '改改这个文件保存再刷新，看看效果。'),
    )
  }

  // 用 ctx.effect 包住槽位注册，插件停用时自动注销页面和侧边栏入口
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-panel: 注册 main 页面',
  )
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 10, label: '我的演示',
    })),
    'ui-demo-panel: 注册侧边栏入口',
  )
}
