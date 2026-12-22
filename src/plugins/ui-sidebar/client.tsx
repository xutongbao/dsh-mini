/**
 * ui-sidebar：画左侧导航栏，并声明 sidebar.panellist 槽位（所有面板入口的列表）。
 * 其他插件往 sidebar.panellist 注册一条入口信息，侧边栏就多显示一个按钮；
 * 点击按钮时，按入口的 id 去 main 槽位找对应页面。
 *
 * 分工：
 *   - 面板插件只保存入口信息（id / order / label），不画按钮；
 *   - ui-sidebar 读取 sidebar.panellist 列表，统一画成按钮。
 *
 * React 版用 useSyncExternalStore 订阅外部数据：
 *   - 一条订阅入口列表（slots.subscribe），一条订阅当前选中面板（layout.subscribe）；
 *   - 槽位或 layout 一有变化，React 自己重新执行 SidebarRoot，算出新的按钮列表。
 */
import { useSyncExternalStore } from 'react'
import type { PluginScope } from '../../shared/context'
import type { SlotRegistry } from '../../shared/slots'

/** layout 服务在这个插件里用到的部分 */
interface LayoutService {
  getSnapshot(): string | null
  subscribe(fn: () => void): () => void
  selectPanel(id: string | null): void
}

// 需要 slots 服务（注册入口、读取列表）和 layout 服务（切换面板、读取当前选中项）
export const inject: string[] = ['slots', 'layout']

export function apply(ctx: PluginScope): void {
  const slots = ctx.get<SlotRegistry>('slots')
  const layout = ctx.get<LayoutService>('layout')

  // 声明入口列表槽位（sidebar 槽位由 ui-layout 声明）
  // list 类型：register 时会按 options.order 从小到大自动排序
  slots.declare('sidebar.panellist', 'list')

  // 给 useSyncExternalStore 用的两个函数，放在组件外面，保证每次渲染拿到的是同一组函数：
  //   subscribePanels：入口列表变化时通知 React 重新渲染
  //   getPanels：      读取入口列表快照（内容没变时返回同一个数组，React 就知道不用重画）
  const subscribePanels = (onChange: () => void) => slots.subscribe('sidebar.panellist', onChange)
  const getPanels = () => slots.entriesOfSlot('sidebar.panellist')

  /** 侧边栏根组件：一个 React 函数组件，返回 JSX 描述的界面 */
  function SidebarRoot() {
    // 订阅入口列表：有插件注册/注销 sidebar.panellist 时，React 自动重新渲染这个组件
    const panels = useSyncExternalStore(subscribePanels, getPanels)

    // 订阅当前选中的面板：点别的入口后，选中高亮会自动更新
    const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

    return (
      <div className="sidebar">
        {/* 品牌按钮：点击后 selectPanel(null)，回到默认的 conversation 页面 */}
        <button className="brand" onClick={() => layout.selectPanel(null)}>
          迷你 Harness
        </button>

        <nav className="sidebar-nav">
          {/* 槽位记录表已经按 order 排好序。这里只读取每条注册信息里的 id 和 label */}
          {panels.map(({ options }) => {
            const id = options.id ?? ''
            const label = options.label ?? id // 没写 label 时就用 id 当按钮文字
            const active = activePanelId === id // 当前选中的入口加高亮样式
            return (
              <button
                // React 渲染数组时要求每一项有稳定 key，这里用入口 id
                key={id}
                className={`panel-row${active ? ' active' : ''}`}
                onClick={() => layout.selectPanel(id)} // 用同一个 id 去 main 槽位找页面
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
