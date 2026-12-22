/**
 * ui-plugin-manager：一个全局面板入口示例，同时演示怎么停用/启用插件。
 *
 * 一个面板插件通常要注册两次，而且编号要一致：
 *   1. main 槽位：key='plugins'，带上页面函数 PluginManagerPage
 *      → 点击左侧入口后，主区域显示这个页面
 *   2. sidebar.panellist 槽位：id='plugins'，order=0，label='插件'
 *      → 左侧导航栏出现「插件」按钮
 *
 * 这个页面还会使用 pluginControl 服务，列出允许启停的插件（plugin.json 里写了 mini.toggleable），
 * 点按钮就能真实地停用/启用它们，方便观察 ctx.effect 保存的清理函数是怎么执行的。
 */
import { h } from '/shared/dom.js'

// 需要 slots 服务（注册页面和入口）和 boot.js 提供的插件启停服务
export const inject = ['slots', 'pluginControl']

// 统一编号：main 的 key 和侧边栏入口的 id 都必须用这个值，否则点击时会报错
export const PANEL_ID = 'plugins'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const pluginControl = ctx.get('pluginControl')

  /**
   * 插件管理页的页面函数，返回一个 DOM 元素。
   * 切换到该面板时，renderSlot 会调用它。
   */
  function PluginManagerPage() {
    // 列表容器：停用/启用后只重画这个容器，不用重建整个页面
    const list = h('div', { className: 'plugin-list' })

    /** 重新读取插件列表，画出每个插件的一行（插件名、运行状态、按钮） */
    function renderList() {
      list.replaceChildren()

      // 只显示允许启停的插件；基础插件不显示在这里
      for (const plugin of pluginControl.list().filter((p) => p.toggleable)) {
        list.append(h('div', { className: 'plugin-item' },
          h('span', { className: 'plugin-id' }, plugin.id),
          h('span', { className: 'plugin-status' }, plugin.active ? '运行中' : '已停用'),
          h('button', {
            className: 'toggle-button',
            onClick: async () => {
              // 根据当前状态决定是停用还是启用
              if (plugin.active) {
                // 停用：调用插件的 dispose()，执行它用 ctx.effect 保存的所有清理函数
                pluginControl.disable(plugin.id)
              } else {
                // 启用：重新启动插件（文件已经缓存，但 apply 会重新执行一遍）
                await pluginControl.enable(plugin.id)
              }
              // 操作完成后重画列表，更新状态文字和按钮文字
              renderList()
            },
          }, plugin.active ? '停用' : '启用'),
        ))
      }
    }

    renderList()
    return h('div', { className: 'page' },
      h('h1', {}, '2插件管理'),
      h('p', {}, '这个页面和左侧入口，都是 ui-plugin-manager 自己注册到槽位里的。'),
      h('p', {}, '看 src/plugins/ui-plugin-manager/client.js，只有两次 slots.register。'),
      h('h2', {}, '插件启停（观察 ctx.effect 清理）'),
      h('p', {}, '停用「我的演示a」：侧边栏入口消失、心跳定时器停止、Console 打印清理日志；再启用会重新注册。'),
      list,
    )
  }

  // 注册主区域页面：key 用 PANEL_ID；slots.inject 会等 main 槽位声明后再注册
  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage))

  // 注册侧边栏入口：id 用同一个 PANEL_ID，不传页面函数（只保存 id/order/label 这些信息）
  // order: 0 表示排在入口列表的最前面
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: '插件',
  }))
}
