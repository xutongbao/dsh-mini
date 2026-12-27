/**
 * ui-layout：页面的整体外框。负责：
 *   1. 声明三个基础槽位：root（最外层）、sidebar（左栏）、main（主区域，按 key 选页面）
 *   2. 提供 layout 服务：selectPanel(id) 切换主区域页面，subscribe(fn) 监听切换
 *   3. 往 main 槽位注册默认的 conversation 页面
 *   4. 往 root 槽位注册 AppFrame（左栏 + 主区域）
 *
 * 它只负责画外框和切换，不关心各个面板是谁注册的。
 *
 * AppFrame 和 ConversationPage 是使用 TypeScript + JSX（src/client/index.tsx）编写的 React 组件，
 * 由 React Hooks 管理状态和订阅；源码由 tsdown 去掉类型并转换 JSX 后交给浏览器。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：引入 react、slots 服务的模块增强；SlotsService 也用于 AppFrameProps 的类型
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type { SlotsService } from '@dsh-mini/dsh-client-ui-slots/client'

/** ui-layout 提供的 layout 服务类型 */
export interface LayoutService {
  /** 当前选中的面板 id；null 表示显示默认的 conversation 页面 */
  readonly activePanelId: string | null
  /** 切换主区域显示的面板，传 null 回到默认对话页 */
  selectPanel(id: string | null): void
  /** 订阅面板切换，返回取消订阅函数 */
  subscribe(fn: () => void): () => void
}

// 模块增强：告诉迷你 Cordis，名为 'layout' 的服务是 LayoutService 类型
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    layout: LayoutService
  }
}

// 需要 slots 服务（声明槽位、注册页面）和 react 服务（使用 Hooks；JSX 会转成 React.createElement）
export const inject = ['slots', 'react']

/** AppFrame 收到的 props：槽位渲染时会把 renderSlot 一起传进来 */
interface AppFrameProps {
  renderSlot: SlotsService['renderSlot']
}

export function apply(ctx: PluginScope) {
  const slots = ctx.get('slots')
  const { React } = ctx.get('react')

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
  // 标注服务类型，确保提供的对象和上面声明的 LayoutService 一致
  const layout: LayoutService = {
    get activePanelId() {
      return activePanelId
    },

    /**
     * 切换主区域显示的面板。传 null 表示回到默认对话页。
     * 切换前先检查 main 槽位里有没有 key 对应的页面，避免切过去后主区域空白。
     */
    selectPanel(id: string | null) {
      if (id !== null && !slots.entriesOfSlot('main').some((e) => e.options.key === id)) {
        throw new Error(`layout.selectPanel: main panel "${id}" is not registered`)
      }
      activePanelId = id
      // 通知所有订阅了这个事件的函数（ui-sidebar 和 AppFrame 里的 React 组件）
      for (const fn of listeners) fn()
    },

    /**
     * 订阅面板切换：以后每次 selectPanel 都会调用 fn。
     * 返回取消订阅函数；由 React 的 useEffect 保存并在组件卸载时自动调用
     */
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      // 返回取消订阅函数
      return () => {
        listeners.delete(fn)
      }
    },
  }
  ctx.provide('layout', layout)

  // ── 3. 默认对话页 ───────────────────────────────────────────────────
  // key 为 'conversation'；activePanelId 为 null 时 AppFrame 就显示这一页
  function ConversationPage() {
    return (
      <div className="page">
        <h1>1欢迎使用迷你版 Harness</h1>
        <p>点击左侧的「插件」或「我的演示」，观察主区域怎么切换。</p>
      </div>
    )
  }
  slots.register({ name: 'main', key: 'conversation' }, ConversationPage)

  // ── 4. AppFrame：注册到 root 槽位 ───────────────────────────────────
  // renderSlot 会作为 props 传给槽位里的 React 组件，所以这里可以解构出 { renderSlot }
  function AppFrame({ renderSlot }: AppFrameProps) {
    // 用 useState 保存当前选中的面板 id，初始值来自 layout.activePanelId
    const [activePanelId, setActivePanelId] = React.useState(() => layout.activePanelId)

    // 主区域槽位里的页面组件可能被插件级热替换：
    // 旧插件 dispose 会注销 main 页面，新插件 apply 会重新注册 main 页面；
    // 这里订阅 main 槽位的变化，让 AppFrame 重新执行 renderSlot('main', ...) 拿到新组件。
    const [, setMainSlotVersion] = React.useState(0)
    React.useEffect(
      () => slots.subscribe('main', () => setMainSlotVersion((version) => version + 1)),
      [slots],
    )

    // useEffect 在组件挂载后订阅 layout 的变化：
    //   - 点击侧边栏切换面板时，layout.selectPanel 会通知这里
    //   - setActivePanelId 更新状态，React 自动重新渲染 AppFrame
    //   - 返回的取消订阅函数会在组件卸载时被 React 自动调用
    React.useEffect(
      () => layout.subscribe(() => setActivePanelId(layout.activePanelId)),
      [layout],
    )

    return (
      <div className="app-frame">
        {/* 左边的容器：里面放 sidebar 槽位返回的 React 组件元素 */}
        <aside className="sidebar-column">
          {renderSlot('sidebar', {})}
        </aside>
        {/* 右边的容器：里面放 main 槽位返回的 React 组件元素
            activePanelId 为 null 时用 'conversation' 作为 key */}
        <main className="main-column">
          {renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' })}
        </main>
      </div>
    )
  }
  slots.register({ name: 'root' }, AppFrame)
}
