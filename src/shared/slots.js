/**
 * 迷你槽位系统（对应 DSH 的 packages/client/ui-slots）。
 *
 * 核心概念：
 *   - declare(name, kind)：声明一个槽位，kind 可以是 single / list / keyed
 *   - register(options, component)：往槽位里注册一个组件
 *   - renderSlot(name, props, opts)：把槽位里的组件渲染成 DOM
 *   - inject(name, fn)：等槽位被声明后再注册（对应 DSH 的 ctx.slots.inject）
 *
 * 「声明槽位 = 拥有渲染权」：没被声明的槽位不允许注册，也不允许渲染。
 */

/**
 * @returns 槽位注册表对象
 */
export function createSlotRegistry() {
  /** @type {Map<string, { kind: 'single' | 'list' | 'keyed' }>} 已声明的槽位 */
  const declarations = new Map()
  /** @type {Map<string, Array<{ options: any, component: Function }>>} 槽位里的注册项 */
  const entries = new Map()
  /** @type {Map<string, Set<Function>>} 槽位变更监听器 */
  const listeners = new Map()
  /** @type {Map<string, Function[]>} 等槽位声明后再执行的注册任务 */
  const waiters = new Map()

  function notify(name) {
    for (const listener of [...(listeners.get(name) ?? [])]) listener()
  }

  /**
   * 声明一个槽位。
   * @param {string} name 槽位名，例如 'main'、'sidebar.panellist'
   * @param {'single' | 'list' | 'keyed'} kind 槽位类型
   */
  function declare(name, kind) {
    if (declarations.has(name)) throw new Error(`槽位 "${name}" 已经被声明过了`)
    declarations.set(name, { kind })
    if (!entries.has(name)) entries.set(name, [])
    // 槽位一被声明，就执行之前排队等待它的注册回调
    const pending = waiters.get(name) ?? []
    waiters.delete(name)
    for (const fn of pending) fn()
  }

  /**
   * 等槽位被声明后再执行 fn；如果已经声明则立即执行。
   * 对应 DSH 里的 ctx.slots.inject('main', () => ctx.slots.register(...))。
   */
  function inject(name, fn) {
    if (declarations.has(name)) return fn()
    if (!waiters.has(name)) waiters.set(name, [])
    waiters.get(name).push(fn)
    return () => {
      const list = waiters.get(name)
      if (!list) return
      const index = list.indexOf(fn)
      if (index >= 0) list.splice(index, 1)
    }
  }

  /**
   * 往槽位里注册一个组件。
   * @param {object} options 至少包含 name；list 槽位用 id/order/label；keyed 槽位用 key
   * @param {Function} component 渲染函数，接收 props 并返回 DOM 节点
   * @returns {() => void} 注销函数
   */
  function register(options, component) {
    const { name } = options
    const declaration = declarations.get(name)
    if (!declaration) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件（需要先 declare）`)
    }
    const entry = { options, component }
    entries.get(name).push(entry)
    // list 槽位按 order 从小到大排序，order 相同的保持注册顺序
    if (declaration.kind === 'list') {
      entries.get(name).sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }
    notify(name)
    return () => {
      const list = entries.get(name)
      const index = list.indexOf(entry)
      if (index >= 0) list.splice(index, 1)
      notify(name)
    }
  }

  /** 读取某个槽位里的全部注册项。 */
  function entriesOfSlot(name) {
    return [...(entries.get(name) ?? [])]
  }

  /** 订阅某个槽位的变化（注册/注销时触发）。 */
  function subscribe(name, listener) {
    if (!listeners.has(name)) listeners.set(name, new Set())
    listeners.get(name).add(listener)
    return () => listeners.get(name)?.delete(listener)
  }

  /**
   * 渲染槽位，返回一个 DocumentFragment。
   * @param {string} name 槽位名
   * @param {object} ownerProps 父组件传给槽位组件的 props
   * @param {{ only?: string, entryKey?: string, fallback?: Node }} opts
   */
  function renderSlot(name, ownerProps = {}, opts = {}) {
    const declaration = declarations.get(name)
    if (!declaration) throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    let list = entriesOfSlot(name)
    // list 槽位按 id 只渲染其中一个（例如侧边栏每一行只画自己的图标）
    if (opts.only !== undefined) list = list.filter((entry) => entry.options.id === opts.only)
    // keyed 槽位按 key 只渲染对应的那一个（例如 main 槽位按当前面板 id 切换页面）
    if (declaration.kind === 'keyed') list = list.filter((entry) => entry.options.key === opts.entryKey)
    // single 槽位只取第一个
    if (declaration.kind === 'single') list = list.slice(0, 1)
    if (list.length === 0) return opts.fallback ?? document.createDocumentFragment()

    const fragment = document.createDocumentFragment()
    for (const entry of list) {
      const node = entry.component({
        ...ownerProps,
        id: entry.options.id,
        active: ownerProps.active ?? false,
        renderSlot,
      })
      if (node != null) fragment.append(node)
    }
    return fragment
  }

  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
