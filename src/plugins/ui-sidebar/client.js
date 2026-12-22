/**
 * ui-sidebar：画左侧导航栏，并声明 sidebar.panellist 槽位（所有面板入口的列表）。
 * 其他插件往 sidebar.panellist 注册一条入口信息，侧边栏就多显示一个按钮；
 * 点击按钮时，按入口的 id 去 main 槽位找对应页面。
 *
 * 分工：
 *   - 面板插件只保存入口信息（id / order / label），不画按钮；
 *   - ui-sidebar 读取 sidebar.panellist 列表，统一画成按钮。
 */
import { h } from '/shared/dom.js'

// 需要 slots 服务（注册入口、读取列表）和 layout 服务（切换面板、读取当前选中项）
export const inject = ['slots', 'layout']

export function apply(ctx) {
  const slots = ctx.get('slots')
  const layout = ctx.get('layout')

  // 声明入口列表槽位（sidebar 槽位由 ui-layout 声明）
  // list 类型：register 时会按 options.order 从小到大自动排序
  slots.declare('sidebar.panellist', 'list')

  function SidebarRoot() {
    const root = h('div', { className: 'sidebar' })

    // 重画整个侧边栏：上面一个品牌按钮，下面是所有入口按钮。
    // 入口列表变化或当前选中的面板变化时，都会调用这个函数。
    function render() {
      root.replaceChildren(
        // 品牌按钮：点击后 selectPanel(null)，回到默认的 conversation 页面
        h('button', { className: 'brand', onClick: () => layout.selectPanel(null) }, '迷你 Harness'),
        h('nav', { className: 'sidebar-nav' },
          // 槽位记录表已经按 order 排好序。
          // 这里只读取每条注册信息里的 id 和 label，不需要组件函数。
          ...slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
            const { id, label = id } = options // 没写 label 时就用 id 当按钮文字
            const active = layout.activePanelId === id // 当前选中的入口加高亮样式
            return h('button', {
              className: `panel-row${active ? ' active' : ''}`,
              onClick: () => layout.selectPanel(id), // 用同一个 id 去 main 槽位找页面
            }, label)
          }),
        ),
      )
    }

    render()
    // ctx.effect 会立刻执行传进去的函数，并保存它返回的函数，等插件停用时调用
    // 订阅 1：当前选中的面板变化时重画（更新高亮）
    ctx.effect(() => layout.subscribe(render), 'ui-sidebar: 订阅面板选中变化')
    // 订阅 2：有插件注册或注销 sidebar.panellist 入口时重画（按钮多了或少了）
    ctx.effect(() => slots.subscribe('sidebar.panellist', render), 'ui-sidebar: 订阅入口列表变化')
    return root
  }

  // sidebar 槽位由 ui-layout 声明。
  // 插件加载顺序不确定，ui-sidebar 可能比 ui-layout 先启动，
  // 所以用 slots.inject 等 sidebar 槽位声明之后再注册。
  slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
}
