/**
 * ui-plugin-manager：对应 DSH 的 packages/client/ui-plugin-manager。
 *
 * 照抄这两次注册，就能拥有一个全局面板入口：
 *   1. 往 main 注册页面，key 为 PANEL_ID
 *   2. 往 sidebar.panellist 注册入口，id 也用 PANEL_ID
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
      h('p', {}, '去看 src/plugins/ui-plugin-manager/client.js，只有两次 slots.register。'),
    )
  }

  // 等槽位被声明后再注册，所以不依赖插件加载顺序
  slots.inject('main', () => slots.register({
    name: 'main',
    key: PANEL_ID,
  }, PluginManagerPage))

  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 0,
    label: '插件',
  }, PluginsPanelIcon))
}
