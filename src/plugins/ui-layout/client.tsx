/**
 * ui-layout：页面的整体外框。负责：
 *   1. 声明三个基础槽位：root（最外层）、sidebar（左栏）、main（主区域，按 key 选页面）
 *   2. 提供 layout 服务：selectPanel(id) 切换主区域页面，subscribe / getSnapshot 便于 React 订阅
 *   3. 往 main 槽位注册默认的 conversation 页面
 *   4. 往 root 槽位注册 AppFrame（左栏 + 主区域）
 *
 * 它只负责画外框和切换，不关心各个面板是谁注册的。
 */
import { useSyncExternalStore } from 'react'
import type { PluginScope } from '../../shared/context'
import type { SlotComponentProps, SlotRegistry } from '../../shared/slots'

// 需要 slots 服务：声明槽位、读取 main 槽位里的页面 key
export const inject: string[] = ['slots']

/** layout 服务对外的方法 */
interface LayoutService {
  readonly activePanelId: string | null
  getSnapshot(): string | null
  subscribe(fn: () => void): () => void
  selectPanel(id: string | null): void
}

export function apply(ctx: PluginScope): void {
  const slots = ctx.get<SlotRegistry>('slots')

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────
  // 必须先 declare，后面才能 register。三种类型的区别：
  //   single：只渲染第一个注册的组件
  //   list：  按 order 从小到大排序，供侧边栏逐项读取
  //   keyed： 按 key 选一个组件渲染
  slots.declare('root', 'single')     // 整个页面的最外层
  slots.declare('sidebar', 'single')  // 左侧导航栏
  slots.declare('main', 'keyed')      // 主区域：按 key 切换页面

  // ── 2. layout 服务：记录主区域当前显示哪个面板 ──────────────────────
  // activePanelId 为 null 时，主区域显示默认的 conversation 页面
  let activePanelId: string | null = null
  const listeners = new Set<() => void>() // 所有订阅「面板切换」的函数

  // React 的 useSyncExternalStore 需要两个函数：
  //   getSnapshot：返回当前值（值没变时 React 不会重新渲染）
  //   subscribe： 保存一个监听函数，返回取消订阅函数
  function getSnapshot(): string | null {
    return activePanelId
  }

  function subscribe(fn: () => void): () => void {
    listeners.add(fn)
    // 返回取消订阅函数，useSyncExternalStore 会在组件卸载时自动调用它
    return () => listeners.delete(fn)
  }

  const layout: LayoutService = {
    get activePanelId() {
      return activePanelId
    },

    // 把这两个函数放到 layout 上，组件可以直接写：
    //   useSyncExternalStore(layout.subscribe, layout.getSnapshot)
    getSnapshot,
    subscribe,

    /**
     * 切换主区域显示的面板。传 null 表示回到默认对话页。
     * 切换前先检查 main 槽位里有没有 key 对应的页面，避免切过去后主区域空白。
     */
    selectPanel(id) {
      if (id !== null && !slots.entriesOfSlot('main').some((e) => e.options.key === id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      // 通知所有订阅了面板切换的 React 组件（AppFrame 重画主区域，ui-sidebar 更新高亮）
      for (const fn of [...listeners]) fn()
    },
  }
  ctx.provide('layout', layout)

  // ── 3. 默认对话页 ───────────────────────────────────────────────────
  // 这是一个 React 函数组件，用 JSX 描述页面结构（由 tsdown 编译成 React.createElement）
  // key 为 'conversation'；activePanelId 为 null 时 AppFrame 就显示这一页
  slots.register({ name: 'main', key: 'conversation' }, function ConversationPage() {
    return (
      <div className="page">
        <h1>1欢迎使用迷你版 Harness</h1>
        <p>点击左侧的「插件」或「我的演示」，观察主区域怎么切换。</p>
      </div>
    )
  })

  // ── 4. AppFrame：注册到 root 槽位 ───────────────────────────────────
  // renderSlot 会作为 prop 传给 root 槽位里的组件，所以这里可以解构出 { renderSlot }
  function AppFrame({ renderSlot }: SlotComponentProps) {
    // 订阅 layout 里的当前选中面板：
    //   - 第一次渲染时返回 layout.getSnapshot()，也就是 activePanelId
    //   - 之后每次 selectPanel 触发通知，React 会自动重新执行 AppFrame
    //   - 组件卸载时 useSyncExternalStore 自动调用 layout.subscribe 返回的取消函数
    const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

    // renderSlot 返回的是 React 元素，直接通过 JSX 放进 children 即可
    return (
      <div className="app-frame">
        <aside className="sidebar-column">
          {renderSlot('sidebar', {})}
        </aside>
        <main className="main-column">
          {renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' })}
        </main>
      </div>
    )
  }
  slots.register({ name: 'root' }, AppFrame)
}
