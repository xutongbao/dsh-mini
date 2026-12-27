/**
 * 迷你槽位系统（对应 DSH 的 packages/client/ui-slots/src/client/store.ts）。
 *
 * 槽位（slot）就是页面里预先留好的一个位置，例如：
 *   - root：整个页面的最外层
 *   - sidebar：左侧导航栏
 *   - main：右边主区域
 *   - sidebar.panellist：侧边栏里的一列入口按钮
 *
 * 使用步骤：
 *   1. declare(name, kind)：先声明这个位置存在，以及它能放几个/怎么选
 *   2. register(options, component)：往这个位置里放 React 组件
 *   3. renderSlot(name, props, opts)：返回 React 元素，交给上层 React 组件渲染
 *
 * 三种槽位类型：
 *   - single：只能渲染第一个注册项（例如 root、sidebar）
 *   - list：  按 order 从小到大排序（例如 sidebar.panellist 入口列表）
 *   - keyed： 按 key 选择要渲染的那一项（例如 main 按面板 id 切换页面）
 *
 * 另外提供 inject(name, fn)：如果槽位还没被声明，就先等着；
 * 等 declare 声明它以后再执行 fn。这样插件加载顺序不同也不会出错。
 *
 * 整个槽位记录表只有一个 Map：每个槽位对应一个记录对象，
 * 类型、注册项、订阅者和等待声明的函数都放在这个对象里。
 *
 * 注意：磁盘上没有 /shared 目录。/shared/store.js 是浏览器运行时地址，它对应的就是本文件：
 *   src/client/store.ts → tsdown 去掉类型 → lib/store.js → host-webserver 生成 URL /shared/store.js
 * 其他插件在 lib/client.js 里写 import ... from '/shared/store.js'，浏览器请求这个 URL 时拿到本文件的实现。
 *
 * ── mini 项目里实际使用的 4 个槽位 ───────────────────────────────────
 *
 * 槽位名             类型     谁声明                谁往里注册                        谁读取/渲染
 * root               single   ui-layout             ui-layout(AppFrame)              ui-renderer
 * sidebar            single   ui-layout             ui-sidebar(SidebarRoot)          ui-layout(AppFrame)
 * main               keyed    ui-layout             ui-layout / 三个面板插件          ui-layout(AppFrame)
 * sidebar.panellist  list     ui-sidebar            三个面板插件（只存入口信息）      ui-sidebar
 *
 * 这些名字在源码里的实际位置：
 *   - ui-layout/src/client/index.tsx：声明 root、sidebar、main，
 *     注册 main 的 conversation 页面和 root 的 AppFrame，并用 renderSlot 渲染 sidebar 和 main
 *   - ui-sidebar/src/client/index.tsx：声明 sidebar.panellist，
 *     注册 sidebar 的 SidebarRoot，并用 entriesOfSlot 读出入口列表、subscribe 监听变化
 *   - ui-demo-panel/src/client/index.tsx、ui-demo-a-panel/src/client/index.tsx、ui-plugin-manager/src/client/index.tsx：
 *     每个面板插件都往 main 注册页面组件，同时往 sidebar.panellist 注册一条入口信息
 *   - ui-renderer/src/client/index.tsx：调用 renderSlot('root', {}) 挂载整个页面
 *
 * ── 跟着「我的演示」走一遍完整流程 ───────────────────────────────────
 *
 * 1. ui-layout 声明外框需要的槽位：
 *
 *      slots.declare('root', 'single')
 *      slots.declare('sidebar', 'single')
 *      slots.declare('main', 'keyed')
 *      slots.register({ name: 'main', key: 'conversation' }, ConversationPage)
 *      slots.register({ name: 'root' }, AppFrame)
 *
 * 2. ui-sidebar 声明入口列表槽位，并把自己注册到 sidebar：
 *
 *      slots.declare('sidebar.panellist', 'list')
 *      slots.inject('sidebar', () => slots.register({ name: 'sidebar' }, SidebarRoot))
 *
 * 3. ui-demo-panel 启动时用同一个 PANEL_ID 注册两次：
 *
 *      const PANEL_ID = 'demo'
 *
 *      // ① 主区域页面：key 用 PANEL_ID
 *      ctx.effect(
 *        () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
 *        'ui-demo-panel: 注册 main 页面',
 *      )
 *
 *      // ② 侧边栏入口：id 也用 PANEL_ID，不传组件，只保存入口信息
 *      ctx.effect(
 *        () => slots.inject('sidebar.panellist', () => slots.register({
 *          name: 'sidebar.panellist', id: PANEL_ID, order: 10, label: '我的演示',
 *        })),
 *        'ui-demo-panel: 注册侧边栏入口',
 *      )
 *
 * 4. 执行结果：
 *   - sidebar.panellist 里有 3 条入口，list 槽位按 order 排序后是：
 *       插件(order: 0)、我的演示(order: 10)、我的演示a(order: 20)
 *   - ui-sidebar 用 entriesOfSlot('sidebar.panellist') 读出这 3 条信息，
 *     自己画成左侧按钮；点击按钮时调用 layout.selectPanel('demo')
 *   - AppFrame 用 renderSlot('main', {}, { entryKey: 'demo' }) 渲染主区域，
 *     槽位系统在 main 里找到 key === 'demo' 的那一项，生成 DemoPage 的 React 元素
 *
 * ── 几个容易混的点 ───────────────────────────────────────────────────
 *
 * 1. main 的 key 和 sidebar.panellist 的 id 必须相同：
 *    侧边栏按钮点击时传的是 id，AppFrame 按同一个值去 main 里找 key；
 *    如果写成两个不同的值，点击就会报错「main panel "xxx" is not registered」。
 *
 * 2. 为什么面板插件都用 slots.inject，而不是直接 slots.register？
 *    浏览器插件加载顺序不固定，ui-demo-panel 可能比 ui-layout 先执行 apply，
 *    那时 main 或 sidebar.panellist 还没被声明；
 *    inject 会先把注册函数排进 waiting，等 declare 时再自动执行。
 *
 * 3. 为什么注册要放在 ctx.effect 里？
 *    插件被停用或热替换时，迷你 Cordis 会执行清理函数；
 *    inject 返回的取消函数会调用 register 返回的注销函数，
 *    把页面和入口从槽位里删掉，并通知 ui-sidebar / AppFrame 重新渲染。
 *
 * 4. 两类注册项的区别：
 *    - 往 main / root / sidebar 注册：带组件函数，renderSlot 会渲染成 React 元素；
 *    - 往 sidebar.panellist 注册：不带组件，只保存 id / order / label，
 *      由 ui-sidebar 读取这些数据后自己画按钮。
 */
import type * as ReactModule from 'react'

// ── 槽位系统的对外类型 ────────────────────────────────────────────────
// 这些类型和实现放在同一个包里（对应 DSH 由 ui-slots 包声明槽位服务类型），
// 其他插件通过 `import type { ... } from '@dsh-mini/dsh-client-ui-slots/client'` 使用。

/** 槽位类型：single 只渲染第一个，list 按 order 排序全部渲染，keyed 按 key 选一个 */
export type SlotKind = 'single' | 'list' | 'keyed'

/** slots.register 的 options 参数 */
export interface SlotRegisterOptions {
  /** 要注册到哪个槽位，例如 'main'、'sidebar.panellist' */
  name: string
  /** keyed 槽位按 key 匹配，例如 main 按面板 id 选择页面 */
  key?: string
  /** 注册项编号，例如侧边栏入口的 id */
  id?: string
  /** list 槽位按 order 从小到大排序 */
  order?: number
  /** list 槽位显示的文字 */
  label?: string
}

/** 槽位里保存的一项：options 是注册信息，component 是 React 组件函数（入口信息项为 null） */
export interface SlotEntry {
  options: SlotRegisterOptions
  component: unknown
}

/** ui-slots 插件提供的槽位服务类型 */
export interface SlotsService {
  /** 声明槽位；同一个槽位只能声明一次 */
  declare(name: string, kind: SlotKind): void
  /** 等槽位声明后执行 fn，并返回取消函数 */
  inject(name: string, fn: () => (() => void) | void): () => void
  /** 往已声明的槽位里注册一项，返回注销函数 */
  register(options: SlotRegisterOptions, component?: unknown): () => void
  /** 读取槽位里的全部注册项（返回复制后的数组） */
  entriesOfSlot(name: string): SlotEntry[]
  /** 订阅槽位变化，返回取消订阅函数 */
  subscribe(name: string, listener: () => void): () => void
  /** 渲染槽位里的 React 组件，返回 React 元素 */
  renderSlot(name: string, props?: Record<string, unknown>, opts?: { entryKey?: string }): ReactModule.ReactNode
}

/** 槽位里能注册的 React 组件类型 */
type ComponentType = ReactModule.ComponentType<any>

/** 槽位里保存的一项（内部使用，比对外类型更具体：component 要么是组件函数，要么是 null） */
interface SlotEntryInternal extends SlotEntry {
  component: ComponentType | null
}

/** 一个槽位的记录 */
interface SlotRecord {
  /** 槽位类型；null 表示还没有被 declare */
  kind: SlotKind | null
  /** 注册项 */
  entries: SlotEntryInternal[]
  /** 订阅槽位变化的函数 */
  listeners: Set<() => void>
  /** 等待槽位声明的函数 */
  waiting: Array<() => void>
}

/**
 * 创建一份槽位记录表（整个页面只需要一份，由 ui-slots 插件创建并作为 slots 服务提供）。
 *
 * @param React 共享的 React 对象（由 ui-react 插件提供）
 *        renderSlot 需要用 React.createElement 生成 React 元素，所以创建记录表时传进来。
 */
export function createSlotRegistry(React: typeof ReactModule): SlotsService {
  const SLOT_KINDS: SlotKind[] = ['single', 'list', 'keyed']

  /** 槽位名 → 槽位记录 */
  const slotRecords = new Map<string, SlotRecord>()

  /** 取出槽位记录；还没有就创建一个空记录（用于提前 subscribe、inject 的情况） */
  function ensureRecord(name: string): SlotRecord {
    let record = slotRecords.get(name)
    if (!record) {
      record = { kind: null, entries: [], listeners: new Set(), waiting: [] }
      slotRecords.set(name, record)
    }
    return record
  }

  /** 依次调用订阅了这个槽位的所有函数，告诉它们「这个槽位变了」 */
  function notify(record: SlotRecord): void {
    // 复制成数组再遍历：防止遍历过程中某个监听函数又取消订阅
    for (const listener of [...record.listeners]) listener()
  }

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────

  /**
   * 声明一个槽位：这个位置存在，类型是 single / list / keyed。
   * 同一个槽位只能声明一次。
   *
   * mini 项目里的例子：
   *   ui-layout 声明页面外框需要的三个槽位：
   *     slots.declare('root', 'single')
   *     slots.declare('sidebar', 'single')
   *     slots.declare('main', 'keyed')
   *   ui-sidebar 声明侧边栏入口列表：
   *     slots.declare('sidebar.panellist', 'list')
   *   声明之后，其他插件才能往对应的槽位 register。
   *
   * @param name 槽位名，例如 'root'、'main'、'sidebar.panellist'
   * @param kind 槽位类型
   */
  function declare(name: string, kind: SlotKind): void {
    if (!SLOT_KINDS.includes(kind)) {
      throw new Error(`槽位 "${name}" 的类型必须是 single / list / keyed，收到的是 "${kind}"`)
    }

    const record = ensureRecord(name)
    if (record.kind) {
      throw new Error(`槽位 "${name}" 已经被声明过了`)
    }

    record.kind = kind

    // 之前因为槽位没声明而排队的函数，现在依次执行
    //splice(0) 很关键：它先快照队列并清空，然后才执行回调。这意味着在执行回调期间新 push 进 record.waiting 
    // 的任务不会被本次循环执行——它们会留到之后再处理。同时也能防止某个回调把自己重新加入队列而导致死循环。
    for (const run of record.waiting.splice(0)) run()
  }

  // ── 2. 等槽位声明后再注册 ───────────────────────────────────────────

  /**
   * 等槽位被声明后，再执行传进来的 fn；如果槽位已经声明，就立刻执行。
   *
   * 返回一个取消函数：
   *   - 如果还在等待：把等待项删掉，以后不再执行 fn
   *   - 如果已经执行过：调用 fn 返回的注销函数，把注册项删掉
   *
   * mini 项目里的例子：
   *   ui-demo-panel 启动时，main 可能还没被 ui-layout 声明：
   *     ctx.effect(
   *       () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
   *       'ui-demo-panel: 注册 main 页面',
   *     )
   *   - 如果 main 已经声明：里面的 register 立即执行
   *   - 如果 main 还没声明：先把注册函数放进 waiting 排队，
   *     等 ui-layout 调用 declare('main', 'keyed') 时再自动执行
   *   - 插件停用或热替换时，ctx.effect 会调用 inject 返回的取消函数：
   *     还没注册就取消等待，已经注册就执行 register 返回的注销函数
   *
   * 插件里常写：
   *   ctx.effect(() => slots.inject('main', () => slots.register(...)), '说明')
   *
   * @param name 槽位名
   * @param fn 槽位声明后要执行的函数（里面通常调用 register）
   * @returns 取消函数
   */
  function inject(name: string, fn: () => (() => void) | void): () => void {
    const record = ensureRecord(name)

    let cleaned = false
    let ran = false
    let off: (() => void) | null = null

    function run(): void {
      if (cleaned || ran) return
      ran = true
      const result = fn()
      if (typeof result === 'function') off = result
    }

    if (record.kind) {
      run() // 槽位已经声明，马上执行
    } else {
      record.waiting.push(run) // 槽位还没声明，先排队
    }

    return () => {
      if (cleaned) return
      cleaned = true

      // 还没执行就取消：从等待列表里删掉
      const index = record.waiting.indexOf(run)
      if (index >= 0) record.waiting.splice(index, 1)

      // 已经执行过：调用注册时返回的注销函数
      if (off) off()
    }
  }

  // ── 3. 往槽位里注册组件 ─────────────────────────────────────────────

  /**
   * 往某个槽位里保存一项内容。
   *
   * 两种常见用法：
   *
   *   1) 带 React 组件：把页面组件放进槽位
   *      slots.register({ name: 'main', key: 'demo-a' }, DemoPage)
   *      → 之后 renderSlot('main', {}, { entryKey: 'demo-a' }) 会生成 DemoPage 的 React 元素
   *
   *   2) 只保存文字信息：不传 component
   *      slots.register({ name: 'sidebar.panellist', id: 'demo-a', order: 20, label: '我的演示a' })
   *      → ui-sidebar 用 entriesOfSlot 读出这条信息，自己画成左侧按钮
   *
   * mini 项目注册完成后的实际结果：
   *   root               ← ui-layout 的 AppFrame
   *   sidebar            ← ui-sidebar 的 SidebarRoot
   *   main               ← key='conversation'（ui-layout 的 ConversationPage）
   *                        key='plugins'（ui-plugin-manager 的 PluginManagerPage）
   *                        key='demo'（ui-demo-panel 的 DemoPage）
   *                        key='demo-a'（ui-demo-a-panel 的 DemoPage）
   *   sidebar.panellist  ← id='plugins' order=0 label='插件'
   *                        id='demo' order=10 label='我的演示'
   *                        id='demo-a' order=20 label='我的演示a'
   *
   * 返回值是注销函数，mini 里通常交给 ctx.effect 保存：
   *   const off = slots.register({ name: 'root' }, AppFrame)
   *   off() // 把 AppFrame 从 root 槽位里删掉，并通知订阅者
   *
   * @param options 这一项的信息，至少要有 name（要放进哪个槽位）：
   *        - key:   keyed 槽位用，用来找对应页面
   *        - id:    这一项的编号（例如侧边栏入口 id，要和 main 的 key 一致）
   *        - order: list 槽位用，数字越小越靠前
   *        - label: list 槽位用，显示的文字
   * @param component React 组件函数；不传表示只保存文字信息
   * @returns 注销函数：调用后把这一项从槽位里删掉，并通知监听者重画
   */
  function register(options: SlotRegisterOptions, component: unknown = null): () => void {
    const { name } = options
    const record = slotRecords.get(name)
    if (!record?.kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件`)
    }

    const normalizedComponent = typeof component === 'function' ? component as ComponentType : null
    const entry: SlotEntryInternal = { options, component: normalizedComponent }
    record.entries.push(entry)

    // list 槽位按 order 从小到大排序；order 相同时保持先注册的在前
    if (record.kind === 'list') {
      record.entries.sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }

    notify(record)

    return () => {
      const index = record.entries.indexOf(entry)
      if (index < 0) return
      record.entries.splice(index, 1)
      notify(record)
    }
  }

  // ── 4. 读取槽位内容 ─────────────────────────────────────────────────

  /**
   * 取得某个槽位里的所有注册项。
   * 返回的是复制出来的新数组，防止外部代码直接修改内部数组。
   *
   * 每一项的结构是 { options, component }：
   *   - options：注册时传进来的 name / key / id / order / label 等信息
   *   - component：React 组件函数；只保存文字信息的入口项是 null
   *
   * mini 项目里的例子：
   *   ui-sidebar 读取入口列表：
   *     const entries = slots.entriesOfSlot('sidebar.panellist')
   *     // list 槽位已经按 order 排好序，读出的是：
   *     // [
   *     //   { options: { name: 'sidebar.panellist', id: 'plugins', order: 0, label: '插件' }, component: null },
   *     //   { options: { name: 'sidebar.panellist', id: 'demo', order: 10, label: '我的演示' }, component: null },
   *     //   { options: { name: 'sidebar.panellist', id: 'demo-a', order: 20, label: '我的演示a' }, component: null },
   *     // ]
   *
   *   ui-layout 检查 main 里有没有 key='demo' 的页面：
   *     const exists = slots.entriesOfSlot('main')
   *       .some((entry) => entry.options.key === 'demo')
   */
  function entriesOfSlot(name: string): SlotEntryInternal[] {
    const entries = slotRecords.get(name)?.entries
    return entries ? [...entries] : []
  }

  /**
   * 订阅某个槽位的变化：有人注册或注销时，调用 listener。
   * @returns 取消订阅函数
   *
   * mini 项目里的例子：
   *   1) ui-sidebar 监听入口列表变化：
   *        React.useEffect(
   *          () => slots.subscribe('sidebar.panellist', () => {
   *            setEntries(slots.entriesOfSlot('sidebar.panellist'))
   *          }),
   *          [slots],
   *        )
   *      停用或启用「我的演示a」时，会删除或重新注册 sidebar.panellist 的入口，
   *      这里收到通知后重新读取列表，侧边栏自动增减按钮。
   *
   *   2) ui-layout 的 AppFrame 监听 main 槽位变化：
   *        React.useEffect(
   *          () => slots.subscribe('main', () => setMainSlotVersion((version) => version + 1)),
   *          [slots],
   *        )
   *      插件级热替换时，旧插件注销 main 页面、新插件重新注册 main 页面，
   *      AppFrame 收到通知后重新执行 renderSlot('main', ...) 拿到新组件。
   */
  function subscribe(name: string, listener: () => void): () => void {
    const record = ensureRecord(name)
    record.listeners.add(listener)
    return () => record.listeners.delete(listener)
  }

  // ── 5. 渲染槽位 ─────────────────────────────────────────────────────

  /**
   * 根据槽位类型和 opts，挑出这次要渲染的注册项。
   *
   * mini 项目里的例子：
   *   - single：root 槽位取第一个注册项 → ui-layout 的 AppFrame
   *   - list：  sidebar.panellist 取全部注册项，按 order 排序后交给 ui-sidebar 画按钮
   *   - keyed： main 槽位按 entryKey 匹配 key：
   *             entryKey='demo' 时取到 ui-demo-panel 注册的 DemoPage
   *             entryKey='conversation' 时取到 ui-layout 注册的 ConversationPage
   */
  function selectEntries(record: SlotRecord, opts: { entryKey?: string }): SlotEntryInternal[] {
    if (record.kind === 'single') return record.entries.slice(0, 1)
    if (record.kind === 'keyed') {
      return record.entries.filter((entry) => entry.options.key === opts.entryKey)
    }
    return record.entries
  }

  /**
   * 把槽位里的 React 组件生成 React 元素，调用方可以直接放进 JSX 里。
   *
   * 注意：这里不是直接调用组件函数 component(props)，而是交给 React.createElement。
   * 原因是 React 组件里可能用 useState/useEffect 等 Hooks，
   * Hooks 必须由 React 在渲染该组件时调用，不能在外面手动执行组件函数。
   *
   * mini 项目里的例子：
   *   1) ui-renderer 挂载整个页面：
   *        slots.renderSlot('root', {})
   *        // 返回 ui-layout 的 AppFrame 的 React 元素
   *
   *   2) ui-layout 的 AppFrame 渲染左侧导航和主区域：
   *        {renderSlot('sidebar', {})}
   *        {renderSlot('main', {}, { entryKey: activePanelId ?? 'conversation' })}
   *      - activePanelId 为 null 时，entryKey 是 'conversation'，
   *        返回 ui-layout 的 ConversationPage
   *      - activePanelId 为 'demo' 时，返回 ui-demo-panel 的 DemoPage
   *      - activePanelId 为 'plugins' 时，返回 ui-plugin-manager 的 PluginManagerPage
   *
   *   3) 组件收到的 props：
   *      - 调用 renderSlot 时传入的 props（例如上面 AppFrame 传的空对象）
   *      - id：注册项里的 options.id（如果注册时写了）
   *      - renderSlot：让 AppFrame 这类组件可以继续渲染子槽位
   *
   * @param name 槽位名
   * @param props 传给槽位内组件的 props
   * @param opts keyed 槽位按 key 选一项，例如 main 按当前面板 id
   * @returns single 槽位返回第一个组件元素（没有组件时返回 null）；
   *          list / keyed 槽位返回一个 React.Fragment，里面装着选中的组件元素。
   */
  function renderSlot(
    name: string,
    props: Record<string, unknown> = {},
    opts: { entryKey?: string } = {},
  ): ReactModule.ReactNode {
    const record = slotRecords.get(name)
    if (!record?.kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }

    const elements: ReactModule.ReactNode[] = []
    for (const entry of selectEntries(record, opts)) {
      // 只保存了文字信息、没有组件函数的项，跳过不渲染
      if (!entry.component) continue

      elements.push(React.createElement(entry.component, {
        ...props,
        // key 帮助 React 区分列表里的不同项；切换 main 面板时也会用 key 重新挂载新页面
        key: entry.options.id ?? entry.options.key ?? elements.length,
        id: entry.options.id, // 当前这一项的 id，组件可能需要知道自己的编号
        renderSlot,           // 把 renderSlot 也传进去，组件内部可以继续渲染其他槽位
      }))
    }

    if (record.kind === 'single') return elements[0] ?? null
    return React.createElement(React.Fragment, null, ...elements)
  }

  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
