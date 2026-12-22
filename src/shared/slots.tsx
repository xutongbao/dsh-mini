/**
 * 迷你槽位系统（对应 DSH 的 packages/client/ui-slots）。
 *
 * 槽位（slot）就是页面里预先留好的一个位置，例如：
 *   - root：整个页面的最外层
 *   - sidebar：左侧导航栏
 *   - main：右边主区域
 *   - sidebar.panellist：侧边栏里的一列入口按钮
 *
 * 使用步骤：
 *   1. declare(name, kind)：先声明这个位置存在，以及它能放几个/怎么选
 *   2. register(options, component)：往这个位置里放 React 组件或入口信息
 *   3. renderSlot(name, props, opts)：返回一个 React 元素，由 React 把里面的组件画出来
 *      （侧边栏列表不通过 renderSlot，而是自己用 entriesOfSlot 读取入口信息）
 *
 * 三种槽位类型：
 *   - single：只能渲染第一个注册项（例如 root、sidebar）
 *   - list：  按 order 从小到大排序（例如 sidebar.panellist 入口列表）
 *   - keyed： 按 key 选择要渲染的那一项（例如 main 按面板 id 切换页面）
 *
 * 另外提供 inject(name, fn)：如果槽位还没被声明，就先等着；
 * 等 declare 声明它以后再执行 fn。这样插件加载顺序不同也不会出错。
 */
import {
  Fragment,
  createElement,
  useCallback,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react'

export type SlotKind = 'single' | 'list' | 'keyed'

/** 注册一项时附带的文字信息，例如 id / order / label / key */
export interface SlotOptions {
  name: string
  id?: string
  key?: string
  order?: number
  label?: string
  [field: string]: unknown
}

/** 槽位组件收到的 props：调用方传入的 props + 当前条目的 id + renderSlot */
export interface SlotComponentProps {
  id?: string
  renderSlot: SlotRegistry['renderSlot']
  [field: string]: unknown
}

export type SlotComponent = ComponentType<SlotComponentProps>

/** 槽位里保存的一项：options 是文字信息，component 是 React 组件（可为 null） */
export interface SlotEntry {
  options: SlotOptions
  component: SlotComponent | null
}

/** 渲染槽位时可以传的选择条件 */
export interface RenderSlotOptions {
  /** list 槽位只渲染 id 等于它的那一项 */
  only?: string
  /** keyed 槽位按 key 选一项 */
  entryKey?: string
}

/** 槽位服务：由 ui-slots 插件提供到 ctx 里 */
export interface SlotRegistry {
  declare(name: string, kind: SlotKind): void
  inject(name: string, fn: () => (() => void) | void): () => void
  register(options: SlotOptions, component?: SlotComponent | null): () => void
  entriesOfSlot(name: string): SlotEntry[]
  subscribe(name: string, listener: () => void): () => void
  renderSlot(name: string, props?: Record<string, unknown>, opts?: RenderSlotOptions): ReactElement
}

interface WaitingRegistrar {
  fn: () => (() => void) | void
  off: (() => void) | undefined
  cancelled: boolean
}

/** 创建一份槽位记录表（整个页面只需要一份，由 ui-slots 插件创建并作为 slots 服务提供） */
export function createSlotRegistry(): SlotRegistry {
  // ── 内部数据 ────────────────────────────────────────────────────────

  /**
   * 记录每个槽位的类型。
   * 数据结构：Map<槽位名, 'single' | 'list' | 'keyed'>
   * 例：'main' → 'keyed'
   */
  const slotKinds = new Map<string, SlotKind>()

  /**
   * 记录每个槽位里注册了哪些东西。
   * 数据结构：Map<槽位名, Array<{ options, component }>>
   *
   * options 里常见字段：
   *   - id：编号（入口用）
   *   - order：排序数字
   *   - label：显示文字
   *   - key：keyed 槽位用来匹配的编号
   *
   * component 可以是 null：表示只保存 id/order/label 这些文字信息，没有要画的组件。
   * 例如 sidebar.panellist 的入口只存 label/id，按钮由侧边栏自己画。
   * component 不是 null 时，它是一个 React 函数组件，由 React 调用并渲染它返回的元素。
   */
  const slotEntries = new Map<string, SlotEntry[]>()

  /**
   * 记录每个槽位「对外的快照」：内容变化时换成一个新数组，内容没变时保持同一个数组。
   *
   * 为什么需要它？
   *   React 的 useSyncExternalStore 会反复调用 getSnapshot 比较新旧值；
   *   如果每次都返回一个新数组（哪怕内容一样），React 会以为数据一直在变，导致无限重渲染。
   *   所以这里只在注册/注销时刷新快照，entriesOfSlot 直接返回缓存好的数组。
   * 数据结构：Map<槽位名, Array<{ options, component }>>
   */
  const slotSnapshots = new Map<string, SlotEntry[]>()

  /**
   * 记录每个槽位变化时，要通知哪些函数。
   * 数据结构：Map<槽位名, Set<函数>>
   * 例：SidebarRoot 通过 useSyncExternalStore 订阅了 sidebar.panellist，
   *     有新入口注册时 React 就会收到通知并重新渲染侧边栏。
   */
  const changeListeners = new Map<string, Set<() => void>>()

  /**
   * 等待槽位声明的函数列表。
   * 数据结构：Map<槽位名, Array<{ fn, off, cancelled }>>
   * 例：ui-demo-panel 启动时，main 槽位可能还没 declare；
   *     先把注册函数放在这里，等 ui-layout 调用 declare('main', ...) 时再执行。
   */
  const waitingRegistrars = new Map<string, WaitingRegistrar[]>()

  // ── 小工具 ──────────────────────────────────────────────────────────

  /** 把某个槽位的当前注册项复制成一份新快照，供 React 读取 */
  function refreshSnapshot(name: string) {
    slotSnapshots.set(name, [...(slotEntries.get(name) ?? [])])
  }

  /** 依次调用订阅了某个槽位的所有函数，告诉它们「这个槽位变了」 */
  function notify(name: string) {
    const listeners = changeListeners.get(name)
    if (!listeners) return
    // 复制成数组再遍历：防止遍历过程中某个监听函数又取消订阅
    for (const listener of [...listeners]) listener()
  }

  /** 取得某个槽位里保存的注册项数组（调用前已经确认槽位被声明过） */
  function getEntries(name: string): SlotEntry[] {
    return slotEntries.get(name)!
  }

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────

  /**
   * 声明一个槽位，也就是告诉系统：这个位置存在，类型是单人或列表或按 key 选择。
   * 同一个槽位只能声明一次。
   *
   * @param name 槽位名，例如 'root'、'main'、'sidebar.panellist'
   * @param kind 槽位类型
   */
  function declare(name: string, kind: SlotKind) {
    if (!['single', 'list', 'keyed'].includes(kind)) {
      throw new Error(`槽位 "${name}" 的类型必须是 single / list / keyed，收到的是 "${String(kind)}"`)
    }
    if (slotKinds.has(name)) {
      throw new Error(`槽位 "${name}" 已经被声明过了`)
    }

    slotKinds.set(name, kind)
    slotEntries.set(name, [])
    refreshSnapshot(name)

    // 之前因为槽位没声明而排队的注册函数，现在可以执行了
    const waiting = waitingRegistrars.get(name) ?? []
    waitingRegistrars.delete(name)
    for (const record of waiting) {
      if (record.cancelled) continue // 等待期间注册函数已经被取消
      // 执行注册函数；它通常返回一个「注销函数」，先存到 record.off 里
      const off = record.fn()
      if (typeof off === 'function') record.off = off
    }
  }

  // ── 2. 等槽位声明后再注册 ───────────────────────────────────────────

  /**
   * 等槽位被声明后，再执行传进来的 fn。
   * 如果调用时槽位已经声明了，就立刻执行 fn。
   *
   * 返回一个取消函数：
   *   - 插件销毁时调用它
   *   - 如果还在等待：把等待项删掉，以后不再执行 fn
   *   - 如果已经执行过注册：调用注册时返回的注销函数，把注册项删掉
   *
   * 所以插件里常写：
   *   ctx.effect(() => slots.inject('main', () => slots.register(...)), '说明')
   * 这样插件停用时，ctx.effect 会自动调用这个取消函数。
   */
  function inject(name: string, fn: () => (() => void) | void): () => void {
    if (slotKinds.has(name)) {
      // 槽位已经声明了，马上执行；fn 如果返回注销函数，就把它返回出去
      const off = fn()
      return typeof off === 'function' ? off : () => {}
    }

    // 槽位还没声明：先记到等待列表里
    if (!waitingRegistrars.has(name)) waitingRegistrars.set(name, [])
    const record: WaitingRegistrar = { fn, off: undefined, cancelled: false }
    waitingRegistrars.get(name)!.push(record)

    // 返回取消函数
    return () => {
      record.cancelled = true // 标记取消，即使之后 declare 也不执行
      const list = waitingRegistrars.get(name)
      if (list) {
        const index = list.indexOf(record)
        if (index >= 0) list.splice(index, 1) // 从等待列表里删掉
      }
      // 如果之前已经注册过（record.off 是注销函数），执行注销
      if (typeof record.off === 'function') record.off()
    }
  }

  // ── 3. 往槽位里注册组件 ─────────────────────────────────────────────

  /**
   * 往某个槽位里保存一项内容。
   *
   * 这里的 component 是一个 React 函数组件：
   *   (props) => React 元素
   * React 会在渲染这个槽位时调用它。真实 DSH 里注册的同样是 React 组件。
   *
   * register 只负责保存 { options, component }，不会立刻画到页面上；
   * 之后由 renderSlot 或读取列表的代码（例如 ui-sidebar）来使用。
   *
   * 两种常见用法：
   *
   *   1) 带页面组件：把 React 组件放进槽位
   *      slots.register({ name: 'main', key: 'demo-a' }, DemoPage)
   *      → 之后 renderSlot('main', {}, { entryKey: 'demo-a' }) 会渲染 <DemoPage />
   *
   *   2) 只保存文字信息：不传 component
   *      slots.register({ name: 'sidebar.panellist', id: 'demo-a', order: 20, label: '我的演示a' })
   *      → ui-sidebar 用 entriesOfSlot 读出这条信息，自己用 React 画成左侧按钮
   *
   * @param options 这一项的信息，至少要有 name（槽位名）
   * @param component React 函数组件，会接收 props 参数；
   *        不传或传 null 表示只保存文字信息，renderSlot 渲染时会跳过这一项
   * @returns 注销函数：调用后把这一项从槽位里删掉，并通知监听者重画
   *        （通常会交给 ctx.effect 保存，插件停用时自动执行）
   */
  function register(options: SlotOptions, component: SlotComponent | null = null): () => void {
    const { name } = options
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件`)
    }

    const entries = getEntries(name)
    // 这一项保存的内容：options 是 id/order/label 等信息，component 是 React 组件（可为 null）
    const entry: SlotEntry = { options, component }
    entries.push(entry) // 放进槽位的列表里（只是保存，不会立刻渲染）

    // list 槽位按 order 从小到大排序；order 相同时保持先注册的在前
    // 例：sidebar.panellist 里 order: 0 的「插件」排在 order: 10 的「我的演示」前面
    if (kind === 'list') {
      entries.sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }

    // 更新快照，再通知订阅了这个槽位的 React 组件（例如 SidebarRoot）重新渲染
    refreshSnapshot(name)
    notify(name)

    // 返回注销函数：把刚才这一项从列表里删掉，并通知监听者重画
    // 插件停用时，ctx.effect 会调用这个函数，于是入口或页面就会消失
    return () => {
      const list = getEntries(name)
      const index = list.indexOf(entry)
      if (index >= 0) {
        list.splice(index, 1)
        refreshSnapshot(name)
        notify(name)
      }
    }
  }

  // ── 4. 读取槽位内容 ─────────────────────────────────────────────────

  /**
   * 取得某个槽位里的当前注册项快照。
   *
   * 返回的数组内容是注册项列表，但不会改动它；
   * 槽位内容没变时返回的是同一个数组（配合 useSyncExternalStore 使用）。
   * 侧边栏就是用这个函数读出 sidebar.panellist 里的入口列表。
   */
  function entriesOfSlot(name: string): SlotEntry[] {
    return slotSnapshots.get(name) ?? []
  }

  /**
   * 订阅某个槽位的变化：有人注册或注销时，调用 listener。
   * @returns 取消订阅函数，调用后不再收到通知
   */
  function subscribe(name: string, listener: () => void): () => void {
    if (!changeListeners.has(name)) changeListeners.set(name, new Set())
    const listeners = changeListeners.get(name)!
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  // ── 5. 渲染槽位 ─────────────────────────────────────────────────────

  /**
   * SlotOutlet：真正把某个槽位里的组件渲染出来的 React 组件。
   * renderSlot 会返回 <SlotOutlet ... /> 这个 React 元素，React 负责调用它。
   *
   * 它内部用 useSyncExternalStore 订阅槽位变化：
   *   - 第一次渲染：读取 entriesOfSlot(name)
   *   - 以后有人注册/注销这个槽位：订阅被触发，React 重新执行 SlotOutlet
   * 所以即使页面已经显示出来，之后新增的插件页面或入口也会自动出现。
   */
  function SlotOutlet({ name, props, opts }: {
    name: string
    props: Record<string, unknown>
    opts: RenderSlotOptions
  }): ReactElement {
    // 订阅当前槽位的变化（useCallback 让函数在 name 不变时保持同一个，避免重复订阅）
    const subscribeSlot = useCallback((onChange: () => void) => subscribe(name, onChange), [name])
    const getSnapshot = useCallback(() => entriesOfSlot(name), [name])
    const entries = useSyncExternalStore(subscribeSlot, getSnapshot)

    // 根据槽位类型和 opts，挑出这次要渲染的注册项
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }

    let list: SlotEntry[] = entries
    if (kind === 'single') {
      list = list.slice(0, 1) // single：只取第一个
    } else if (kind === 'keyed') {
      list = list.filter((entry) => entry.options.key === opts.entryKey) // keyed：按 key 匹配
    }
    if (opts.only !== undefined) {
      list = list.filter((entry) => entry.options.id === opts.only)
    }

    // 逐个生成 React 元素：<Component ... /> 只是创建元素描述，
    // 真正调用组件函数、处理 Hook 的是 React 自己。
    const nodes: ReactNode[] = []
    list.forEach((entry, index) => {
      // 只保存了文字信息、没有组件函数的项，跳过不渲染
      const Component = entry.component
      if (!Component) return

      nodes.push(
        <Component
          // React 渲染数组时需要每一项有稳定的 key
          key={entry.options.key ?? entry.options.id ?? index}
          {...props}             // 调用方传进来的数据，例如 size / active
          id={entry.options.id}  // 当前这一项的 id，组件可能需要知道自己的编号
          renderSlot={renderSlot} // 把 renderSlot 也传进去，组件内部可以继续渲染其他槽位
        />,
      )
    })
    return <Fragment>{nodes}</Fragment>
  }

  /**
   * 渲染某个槽位：返回一个 React 元素（<SlotOutlet />），不是 DOM 节点。
   * 调用方把它放进自己的 React 元素树里，例如：
   *   <main className="main-column">
   *     {renderSlot('main', {}, { entryKey: 'demo' })}
   *   </main>
   *
   * @param name 槽位名
   * @param props 传给槽位内组件的数据（例如 { size: 18 }）
   * @param opts 选择条件：only 按 id 过滤，entryKey 按 key 选一项
   * @returns React 元素
   */
  function renderSlot(
    name: string,
    props: Record<string, unknown> = {},
    opts: RenderSlotOptions = {},
  ): ReactElement {
    if (!slotKinds.has(name)) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }
    return createElement(SlotOutlet, { name, props, opts })
  }

  // 对外提供的 6 个方法
  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
