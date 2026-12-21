/**
 * ui-plugin-manager：全局面板入口示例 + 插件启停演示。
 * 两次注册：main 里注册页面（key=plugins），sidebar.panellist 里注册入口（id=plugins）。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'pluginControl']

export const PANEL_ID = 'plugins'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const pluginControl = ctx.get('pluginControl')

  function PluginManagerPage() {
    const list = h('div', { className: 'plugin-list' })

    function renderList() {
      list.replaceChildren()
      for (const plugin of pluginControl.list().filter((p) => p.toggleable)) {
        list.append(h('div', { className: 'plugin-item' },
          h('span', { className: 'plugin-id' }, plugin.id),
          h('span', { className: 'plugin-status' }, plugin.active ? '运行中' : '已停用'),
          h('button', {
            className: 'toggle-button',
            onClick: async () => {
              if (plugin.active) {
                pluginControl.disable(plugin.id)
              } else {
                await pluginControl.enable(plugin.id)
              }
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

  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage))
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: '插件',
  }))
}
