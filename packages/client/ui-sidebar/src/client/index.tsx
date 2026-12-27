/**
 * ui-sidebar：画左侧导航栏，并声明 sidebar.panellist 槽位（所有面板入口的列表）。
 * 其他插件往 sidebar.panellist 注册一条入口信息，侧边栏就多显示一个按钮；
 * 点击按钮时，按入口的 id 去 main 槽位找对应页面。
 *
 * 分工：
 *   - 面板插件只保存入口信息（id / order / label），不画按钮；
 *   - ui-sidebar 读取 sidebar.panellist 列表，统一画成按钮。
 *
 * SidebarRoot 是使用 TypeScript + JSX（src/client/index.tsx）编写的 React 组件：
 * 用 useState 保存数据、用 useEffect 订阅变化，由 tsdown 去掉类型并转换 JSX 后交给浏览器。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：三个 import type {} 分别引入 layout、react、slots 服务的模块增强，
// 让 ctx.get('layout') / ctx.get('react') / ctx.get('slots') 自动得到各自的类型
import type {} from '@dsh-mini/dsh-client-ui-layout/client'
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type {} from '@dsh-mini/dsh-client-ui-slots/client'

// 需要 slots 服务（注册入口、读取列表）、layout 服务（切换面板、读取当前选中项）和 react 服务
export const inject = ['slots', 'layout', 'react']

export function apply(ctx: PluginScope) {
  const slots = ctx.get('slots')
  const layout = ctx.get('layout')
  const { React } = ctx.get('react')

  // 声明入口列表槽位（sidebar 槽位由 ui-layout 声明）
  // list 类型：register 时会按 options.order 从小到大自动排序
  slots.declare('sidebar.panellist', 'list')

  function SidebarRoot() {
    // 状态 1：sidebar.panellist 槽位里的入口列表
    const [entries, setEntries] = React.useState(() => slots.entriesOfSlot('sidebar.panellist'))
    // 状态 2：当前选中的面板 id，用来决定哪个入口加高亮样式
    const [activePanelId, setActivePanelId] = React.useState(() => layout.activePanelId)

    // 订阅 1：当前选中的面板变化时更新 activePanelId，React 会自动重新渲染高亮
    // useEffect 返回取消订阅函数，组件卸载时 React 会自动调用它
    React.useEffect(
      () => layout.subscribe(() => setActivePanelId(layout.activePanelId)),
      [layout],
    )

    // 订阅 2：有插件注册或注销 sidebar.panellist 入口时马上读取新列表，更新 entries 状态
    React.useEffect(
      () => slots.subscribe('sidebar.panellist', () => {
        setEntries(slots.entriesOfSlot('sidebar.panellist'))
      }),
      [slots],
    )

    return (
      <div className="sidebar">
        {/* 品牌按钮：点击后 selectPanel(null)，回到默认的 conversation 页面 */}
        <button className="brand" onClick={() => layout.selectPanel(null)}>
          迷你 Harness
        </button>
        <nav className="sidebar-nav">
          {/* 槽位记录表已经按 order 排好序。
              这里只读取每条注册信息里的 id 和 label，不需要组件函数。 */}
          {entries.map(({ options }) => {
            const id = options.id ?? '' // 入口信息项一定带 id，这里只是让类型检查知道它是字符串
            const label = options.label ?? id // 没写 label 时就用 id 当按钮文字
            const active = activePanelId === id // 当前选中的入口加高亮样式
            return (
              // key 帮助 React 区分入口列表里的每一个按钮
              // onClick 用同一个 id 去 main 槽位找页面
              <button
                key={id}
                className={`panel-row${active ? ' active' : ''}`}
                onClick={() => layout.selectPanel(id)}
              >
                {label}
              </button>
            )
          })}
        </nav>
      </div>
    )
  }

  // sidebar 槽位由 ui-layout 声明。
  // 插件加载顺序不确定，ui-sidebar 可能比 ui-layout 先启动，
  // 所以用 slots.inject 等 sidebar 槽位声明之后再注册。
  slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
}
