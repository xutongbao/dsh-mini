/**
 * ui-plugin-manager：对应 DSH 的 packages/client/ui-plugin-manager。
 *
 * 它做了两件事（和 DSH 里一模一样）：
 *   1. 往 main 槽位注册 key 为 "plugins" 的页面
 *   2. 往 sidebar.panellist 槽位注册 id 为 "plugins" 的入口
 *
 * 两个编号必须相同：侧边栏点击入口时，就是拿 id 去 main 槽位找页面的。
 */
import { h } from '/shared/dom.js'

export const inject = ['slots', 'locale']

const NS = 'pluginManager'
export const PANEL_ID = 'plugins'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const locale = ctx.get('locale')

  ctx.effect(() => locale.register(NS, {
    zh: {
      panel: '插件',
      title: '插件管理',
      description: '这个页面和侧边栏入口，都是本插件自己注册到槽位里的。',
      listTitle: '当前插件行（来自 Host 的 /api/rows）',
      loading: '正在读取插件列表…',
      loadFailed: '读取失败，请查看控制台',
      host: 'Host 半边',
      client: '浏览器半边',
      enabled: '启用',
      disabled: '禁用',
    },
    en: {
      panel: 'Plugins',
      title: 'Plugin manager',
      description: 'Both this page and the sidebar entry are registered into slots by this plugin.',
      listTitle: 'Current plugin rows (from Host /api/rows)',
      loading: 'Loading plugin list…',
      loadFailed: 'Failed to load; check the console',
      host: 'Host half',
      client: 'Browser half',
      enabled: 'enabled',
      disabled: 'disabled',
    },
  }))
  const t = locale.bind(NS)

  // 侧边栏图标：只接收 { size, active }
  function PluginsPanelIcon({ size }) {
    return h('svg', {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'aria-hidden': 'true',
    },
      h('circle', { cx: 12, cy: 12, r: 8 }),
      h('path', { d: 'M12 8v8M8 12h8' }),
    )
  }

  // 主区域页面：显示从 Host 接口读到的插件行
  function PluginManagerPage() {
    const listBox = h('div', { className: 'plugin-list' }, t('loading'))

    // 浏览器直接向 Host 请求数据
    fetch('/api/rows')
      .then((response) => response.json())
      .then((data) => {
        listBox.replaceChildren()
        for (const row of data.rows) {
          const tags = []
          if (row.hasHost) tags.push(t('host'))
          if (row.hasClient) tags.push(t('client'))
          listBox.append(h('div', { className: 'plugin-item' },
            h('span', { className: 'plugin-id' }, row.id),
            h('span', { className: 'plugin-tags' }, tags.join(' + ') || '—'),
            h('span', { className: `plugin-state${row.disabled ? ' off' : ''}` },
              row.disabled ? t('disabled') : t('enabled')),
          ))
        }
      })
      .catch((error) => {
        console.error(error)
        listBox.textContent = t('loadFailed')
      })

    return h('div', { className: 'page' },
      h('h1', {}, t('title')),
      h('p', {}, t('description')),
      h('h2', {}, t('listTitle')),
      listBox,
    )
  }

  // 关键：main 的 key 和 sidebar.panellist 的 id 都用 PANEL_ID
  // 用 slots.inject 等槽位被声明后再注册，所以不依赖插件加载顺序
  slots.inject('main', () => slots.register({
    name: 'main',
    key: PANEL_ID,
  }, PluginManagerPage))

  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 0, // 排在第一个
    label: () => t('panel'),
  }, PluginsPanelIcon))
}
