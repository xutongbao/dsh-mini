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
 * 第 4 批：槽位里保存的组件已经是 React 组件，renderSlot 不再拼 DOM，
 * 而是通过 React.createElement 返回 React 元素，由 ui-renderer 的 React 根统一渲染。
 */

/**
 * 创建一份槽位记录表（整个页面只需要一份，由 ui-slots 插件创建并作为 slots 服务提供）。
 *
 * @param {object} React 共享的 React 对象（由 ui-react 插件提供）
 *         renderSlot 需要用 React.createElement 生成 React 元素，所以创建记录表时传进来。
 */
export function createSlotRegistry(React) {
  // ── 内部数据 ────────────────────────────────────────────────────────

  /**
   * 记录每个槽位的类型。
   * 数据结构：Map<槽位名, 'single' | 'list' | 'keyed'>
   * 例：'main' → 'keyed'
   */
  const slotKinds = new Map()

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
   */
  const slotEntries = new Map()

  /**
   * 记录每个槽位变化时，要通知哪些函数。
   * 数据结构：Map<槽位名, Set<函数>>
   * 例：ui-sidebar 订阅了 sidebar.panellist，有新入口注册时就会收到通知并重新渲染导航。
   */
  const changeListeners = new Map()

  /**
   * 等待槽位声明的函数列表。
   * 数据结构：Map<槽位名, Array<{ fn, off, cancelled }>>
   * 例：ui-demo-panel 启动时，main 槽位可能还没 declare；
   *     先把注册函数放在这里，等 ui-layout 调用 declare('main', ...) 时再执行。
   */
  const waitingRegistrars = new Map()

  // ── 小工具 ──────────────────────────────────────────────────────────

  /** 依次调用订阅了某个槽位的所有函数，告诉它们「这个槽位变了」 */
  function notify(name) {
    const listeners = changeListeners.get(name)
    if (!listeners) return
    // 复制成数组再遍历：防止遍历过程中某个监听函数又取消订阅
    for (const listener of [...listeners]) listener()
  }

  /** 取得某个槽位里保存的注册项数组（调用前已经确认槽位被声明过） */
  function getEntries(name) {
    return slotEntries.get(name)
  }

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────

  /**
   * 声明一个槽位，也就是告诉系统：这个位置存在，类型是单人或列表或按 key 选择。
   * 同一个槽位只能声明一次。
   *
   * @param {string} name 槽位名，例如 'root'、'main'、'sidebar.panellist'
   * @param {'single' | 'list' | 'keyed'} kind 槽位类型
   */
  function declare(name, kind) {
    if (!['single', 'list', 'keyed'].includes(kind)) {
      throw new Error(`槽位 "${name}" 的类型必须是 single / list / keyed，收到的是 "${kind}"`)
    }
    if (slotKinds.has(name)) {
      throw new Error(`槽位 "${name}" 已经被声明过了`)
    }

    slotKinds.set(name, kind)
    slotEntries.set(name, [])

    // 之前因为槽位没声明而排队的注册函数，现在可以执行了
    const waiting = waitingRegistrars.get(name) ?? []
    waitingRegistrars.delete(name)
    for (const record of waiting) {
      if (record.cancelled) continue // 等待期间注册函数已经被取消
      // 执行注册函数；它通常返回一个「注销函数」，先存到 record.off 里
      record.off = record.fn()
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
   *
   * @param {string} name 槽位名
   * @param {() => ((() => void) | void)} fn 槽位声明后要执行的函数（里面通常调用 register）
   * @returns {() => void} 取消函数
   */
  function inject(name, fn) {
    if (slotKinds.has(name)) {
      // 槽位已经声明了，马上执行；fn 如果返回注销函数，就把它返回出去
      const off = fn()
      return typeof off === 'function' ? off : () => {}
    }

    // 槽位还没声明：先记到等待列表里
    if (!waitingRegistrars.has(name)) waitingRegistrars.set(name, [])
    const record = { fn, off: null, cancelled: false }
    waitingRegistrars.get(name).push(record)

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
   * 这里的「组件」是 React 组件函数：
   *   function MyPage() { return React.createElement(...) }
   *
   * register 只负责保存 { options, component }，不会立刻画到页面上；
   * 之后由 renderSlot 生成 React 元素，交给上层 React 组件渲染。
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
   * @param {object} options 这一项的信息，至少要有 name（槽位名）：
   *        - name:  要放进哪个槽位，例如 'main'、'sidebar.panellist'，必须先 declare 过
   *        - key:   keyed 槽位用，用来找对应页面（例如 main 按面板 id 取页面）
   *        - id:    这一项的编号（例如侧边栏入口 id，要和 main 的 key 一致）
   *        - order: list 槽位用，数字越小越靠前（例如 0、10、20）
   *        - label: list 槽位用，显示的文字（例如按钮文字）
   * @param {Function | null} component React 组件函数；
   *        不传或传 null 表示只保存文字信息，renderSlot 渲染时会跳过这一项
   * @returns {() => void} 注销函数：调用后把这一项从槽位里删掉，并通知监听者重画
   *        （通常会交给 ctx.effect 保存，插件停用时自动执行）
   */
  function register(options, component = null) {
    const { name } = options
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件`)
    }

    const entries = getEntries(name)
    // 这一项保存的内容：options 是 id/order/label 等信息，component 是 React 组件函数（可为 null）
    const entry = { options, component }
    entries.push(entry) // 放进槽位的列表里（只是保存，不会立刻渲染）

    // list 槽位按 order 从小到大排序；order 相同时保持先注册的在前
    // 例：sidebar.panellist 里 order: 0 的「插件」排在 order: 10 的「我的演示」前面
    if (kind === 'list') {
      entries.sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }

    // 通知订阅了这个槽位的函数（例如 ui-sidebar），让它们重新读取列表并重画
    notify(name)

    // 返回注销函数：把刚才这一项从列表里删掉，并通知监听者重画
    // 插件停用时，ctx.effect 会调用这个函数，于是入口或页面就会消失
    return () => {
      const list = getEntries(name)
      const index = list.indexOf(entry)
      if (index >= 0) {
        list.splice(index, 1)
        notify(name)
      }
    }
  }

  // ── 4. 读取槽位内容 ─────────────────────────────────────────────────

  /**
   * 取得某个槽位里的所有注册项。
   * 返回的是复制出来的新数组，防止外部代码直接修改内部数组。
   * 侧边栏就是用这个函数读出 sidebar.panellist 里的入口列表。
   */
  function entriesOfSlot(name) {
    const entries = slotEntries.get(name)
    return entries ? [...entries] : []
  }

  /**
   * 订阅某个槽位的变化：有人注册或注销时，调用 listener。
   * @returns {() => void} 取消订阅函数，调用后不再收到通知
   */
  function subscribe(name, listener) {
    if (!changeListeners.has(name)) changeListeners.set(name, new Set())
    const listeners = changeListeners.get(name)
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  // ── 5. 渲染槽位 ─────────────────────────────────────────────────────

  /**
   * 把槽位里的 React 组件生成 React 元素，调用方可以直接放进 React.createElement 的 children 里。
   *
   * 注意：这里不是直接调用组件函数 component(props)，而是交给 React.createElement。
   * 原因是 React 组件里可能用 useState/useEffect 等 Hooks，
   * Hooks 必须由 React 在渲染该组件时调用，不能在外面手动执行组件函数。
   *
   * @param {string} name 槽位名
   * @param {object} props 传给槽位内组件的 props（例如 { size: 18 }）
   * @param {{ only?: string, entryKey?: string }} opts 选择条件：
   *        - only：list 槽位只渲染 id 等于它的那一项
   *        - entryKey：keyed 槽位按 key 选一项，例如 main 槽位按当前面板 id
   * @returns {import('react').ReactNode}
   *          single 槽位返回第一个组件元素（没有组件时返回 null）；
   *          list / keyed 槽位返回一个 React.Fragment，里面装着选中的组件元素。
   */
  function renderSlot(name, props = {}, opts = {}) {
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }

    // 根据槽位类型和 opts，挑出这次要渲染的注册项
    let list = entriesOfSlot(name)
    if (kind === 'single') {
      list = list.slice(0, 1) // single：只取第一个
    } else if (kind === 'keyed') {
      list = list.filter((entry) => entry.options.key === opts.entryKey) // keyed：按 key 匹配
    }
    if (opts.only !== undefined) {
      list = list.filter((entry) => entry.options.id === opts.only)
    }

    // 逐个把注册的组件变成 React 元素
    const elements = []
    for (const entry of list) {
      // 只保存了文字信息、没有组件函数的项，跳过不渲染
      if (!entry.component) continue

      elements.push(React.createElement(entry.component, {
        ...props,             // 调用方传进来的数据，例如 size / active
        // key 帮助 React 区分列表里的不同项；切换 main 面板时也会用 key 重新挂载新页面
        key: entry.options.id ?? entry.options.key ?? elements.length,
        id: entry.options.id, // 当前这一项的 id，组件可能需要知道自己的编号
        renderSlot,           // 把 renderSlot 也传进去，组件内部可以继续渲染其他槽位
      }))
    }

    // single 槽位只可能有一个组件，直接返回这个 React 元素
    if (kind === 'single') return elements[0] ?? null

    // list / keyed 槽位可能有 0 个或多个组件，用 Fragment 包成一组 React 元素
    return React.createElement(React.Fragment, null, ...elements)
  }

  // 对外提供的 6 个方法
  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
