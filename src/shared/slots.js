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
 */

/**
 * 创建一份槽位记录表（整个页面只需要一份，由 ui-slots 插件创建并作为 slots 服务提供）。
 *
 * @param {object} React 共享的 React 对象（由 ui-react 插件提供）
 *         renderSlot 需要用 React.createElement 生成 React 元素，所以创建记录表时传进来。
 */
export function createSlotRegistry(React) {
  const SLOT_KINDS = ['single', 'list', 'keyed']

  /**
   * 槽位名 → 槽位记录。
   *
   * 每条记录的结构：
   *   {
   *     kind: 'single' | 'list' | 'keyed' | null, // null 表示还没有被 declare
   *     entries: Array<{ options, component }>,   // 注册项
   *     listeners: Set<() => void>,               // 订阅槽位变化的函数
   *     waiting: Array<() => void>,               // 等待槽位声明的函数
   *   }
   */
  const slotRecords = new Map()

  /** 取出槽位记录；还没有就创建一个空记录（用于提前 subscribe、inject 的情况） */
  function ensureRecord(name) {
    let record = slotRecords.get(name)
    if (!record) {
      record = { kind: null, entries: [], listeners: new Set(), waiting: [] }
      slotRecords.set(name, record)
    }
    return record
  }

  /** 依次调用订阅了这个槽位的所有函数，告诉它们「这个槽位变了」 */
  function notify(record) {
    // 复制成数组再遍历：防止遍历过程中某个监听函数又取消订阅
    for (const listener of [...record.listeners]) listener()
  }

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────

  /**
   * 声明一个槽位：这个位置存在，类型是 single / list / keyed。
   * 同一个槽位只能声明一次。
   *
   * @param {string} name 槽位名，例如 'root'、'main'、'sidebar.panellist'
   * @param {'single' | 'list' | 'keyed'} kind 槽位类型
   */
  function declare(name, kind) {
    if (!SLOT_KINDS.includes(kind)) {
      throw new Error(`槽位 "${name}" 的类型必须是 single / list / keyed，收到的是 "${kind}"`)
    }

    const record = ensureRecord(name)
    if (record.kind) {
      throw new Error(`槽位 "${name}" 已经被声明过了`)
    }

    record.kind = kind

    // 之前因为槽位没声明而排队的函数，现在依次执行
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
   * 插件里常写：
   *   ctx.effect(() => slots.inject('main', () => slots.register(...)), '说明')
   *
   * @param {string} name 槽位名
   * @param {() => ((() => void) | void)} fn 槽位声明后要执行的函数（里面通常调用 register）
   * @returns {() => void} 取消函数
   */
  function inject(name, fn) {
    const record = ensureRecord(name)

    let cleaned = false
    let ran = false
    let off = null

    function run() {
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
   * @param {object} options 这一项的信息，至少要有 name（要放进哪个槽位）：
   *        - key:   keyed 槽位用，用来找对应页面
   *        - id:    这一项的编号（例如侧边栏入口 id，要和 main 的 key 一致）
   *        - order: list 槽位用，数字越小越靠前
   *        - label: list 槽位用，显示的文字
   * @param {Function | null} component React 组件函数；不传表示只保存文字信息
   * @returns {() => void} 注销函数：调用后把这一项从槽位里删掉，并通知监听者重画
   */
  function register(options, component = null) {
    const { name } = options
    const record = slotRecords.get(name)
    if (!record?.kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件`)
    }

    const entry = { options, component }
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
   */
  function entriesOfSlot(name) {
    const entries = slotRecords.get(name)?.entries
    return entries ? [...entries] : []
  }

  /**
   * 订阅某个槽位的变化：有人注册或注销时，调用 listener。
   * @returns {() => void} 取消订阅函数
   */
  function subscribe(name, listener) {
    const record = ensureRecord(name)
    record.listeners.add(listener)
    return () => record.listeners.delete(listener)
  }

  // ── 5. 渲染槽位 ─────────────────────────────────────────────────────

  /** 根据槽位类型和 opts，挑出这次要渲染的注册项 */
  function selectEntries(record, opts) {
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
   * @param {string} name 槽位名
   * @param {object} props 传给槽位内组件的 props
   * @param {{ entryKey?: string }} opts keyed 槽位按 key 选一项，例如 main 按当前面板 id
   * @returns {import('react').ReactNode}
   *          single 槽位返回第一个组件元素（没有组件时返回 null）；
   *          list / keyed 槽位返回一个 React.Fragment，里面装着选中的组件元素。
   */
  function renderSlot(name, props = {}, opts = {}) {
    const record = slotRecords.get(name)
    if (!record?.kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }

    const elements = []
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
