/**
 * ui-plugin-manager：全局面板入口示例。
 * 两次注册：main 里注册页面（key=plugins），sidebar.panellist 里注册入口（id=plugins）。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots']

export const PANEL_ID = 'plugins'

export function apply(ctx) {
  const slots = ctx.get('slots')

  function PluginsPanelIcon({ size }) {
    return h('svg', {
      width: size, height: size, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'aria-hidden': 'true',
    },
      h('circle', { cx: 12, cy: 12, r: 8 }),
      h('path', { d: 'M12 8v8M8 12h8' }),
    )
  }

  function PluginManagerPage() {
    return h('div', { className: 'page' },
      h('h1', {}, '插件管理'),
      h('p', {}, '这个页面和左侧入口，都是 ui-plugin-manager 自己注册到槽位里的。'),
      h('p', {}, '看 src/plugins/ui-plugin-manager/client.js，只有两次 slots.register。'),
    )
  }

  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage))
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: '插件',
  }, PluginsPanelIcon))
}
