/**
 * ui-demo-a-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 *
 * 它同时还是一个"可停用插件"：在「插件管理」页点击停用后，
 * 下面 ctx.effect 登记的所有清理函数都会执行（槽位摘除、心跳停止）。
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

  // 用 ctx.effect 包住槽位注册：返回的注销函数会被登记，停用插件时自动摘掉入口
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-a-panel: 注册 main 页面',
  )
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: '我的演示a',
    })),
    'ui-demo-a-panel: 注册侧边栏入口',
  )

  // 模拟真实的持续资源：一个每 5 秒打印一次的心跳定时器。
  // 停用插件时 return 的清理函数会 clearInterval，日志停止就是清理生效的证据。
  let tick = 0
  ctx.effect(() => {
    console.log('[ui-demo-a-panel] 启动心跳定时器（每 5 秒打印一次）')
    const timer = setInterval(() => {
      tick += 1
      console.log(`[ui-demo-a-panel] 心跳 tick ${tick}`)
    }, 5000)
    return () => {
      clearInterval(timer)
      console.log('[ui-demo-a-panel] 已停止心跳定时器')
    }
  }, 'ui-demo-a-panel: 心跳定时器')
}
