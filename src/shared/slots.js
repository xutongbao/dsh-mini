/**
 * 迷你槽位系统（对应 DSH 的 packages/client/ui-slots）。
 *
 * 一句话理解：
 *   槽位就是提前留好的「坑位」。
 *   先 declare 声明坑位，再 register 往坑里放组件，最后由 renderSlot 把坑里的组件画出来。
 *
 * 本文件里有三种槽位类型：
 *   - single：单人坑，只渲染第一个注册的组件（例如 root、sidebar）
 *   - list：  列表坑，按 order 从小到大排（例如 sidebar.panellist 面板入口列表）
 *   - keyed： 对号入座坑，按 key 找组件（例如 main 主区域，按面板 id 切换页面）
 *
 * 另外提供 inject：等某个槽位被声明后再注册，这样插件谁先加载都不怕。
 */

/** 创建一份槽位注册表（一个页面通常只需要一份，由 ui-slots 插件提供） */
export function createSlotRegistry() {
  // ── 内部数据 ────────────────────────────────────────────────────────
  /**
   * 槽位的「户口本」：记录每个槽位的类型。
   * 结构：槽位名 → 'single' | 'list' | 'keyed'
   * 例：'main' → 'keyed'
   */
  const slotKinds = new Map()

  /**
   * 槽位的「入住名单」：记录每个槽位里注册了哪些组件。
   * 结构：槽位名 → [{ options, component }, ...]
   * options 里常见字段：id（入口编号）、order（排序）、label（文字）、key（keyed 槽位用）
   * component 可以为空，表示只登记元数据（例如 sidebar.panellist 只需要 id/order/label）
   */
  const slotEntries = new Map()

  /**
   * 槽位变化监听器：槽位里有注册/变化时，通知关心它的人重画面板。
   * 结构：槽位名 → Set<回调函数>
   * 例：ui-sidebar 订阅 sidebar.panellist，新入口注册进来时自动重画导航。
   */
  const changeListeners = new Map()

  /**
   * 等待槽位声明的任务队列。
   * 结构：槽位名 → [回调, 回调, ...]
   * 例：ui-demo-panel 加载时 main 槽位可能还没声明，
   *     先排在这里，等 ui-layout 调用 declare('main', ...) 时一起执行。
   */
  const waitingRegistrars = new Map()

  // ── 小工具 ──────────────────────────────────────────────────────────

  /** 通知所有订阅了某个槽位的人：这个槽位变了 */
  function notify(name) {
    const listeners = changeListeners.get(name)
    if (!listeners) return
    for (const listener of [...listeners]) listener()
  }

  /** 获取某个槽位的注册项数组（调用前保证槽位已经声明过） */
  function getEntries(name) {
    return slotEntries.get(name)
  }

  // ── 1. 声明槽位 ─────────────────────────────────────────────────────

  /**
   * 声明一个槽位。相当于把墙上的铺位划出来：这里以后归某个组件渲染。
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

    // 之前排队等这个槽位的注册任务，现在可以执行了
    const waiting = waitingRegistrars.get(name) ?? []
    waitingRegistrars.delete(name)
    for (const record of waiting) {
      if (record.cancelled) continue
      // 保存回调返回的注销函数，等插件销毁时调用（由 inject 返回的清理函数触发）
      record.off = record.fn()
    }
  }

  // ── 2. 等槽位声明后再注册 ───────────────────────────────────────────

  /**
   * 等槽位被声明后，再执行回调 fn。
   * 如果槽位已经声明了，会立刻执行。
   *
   * 返回一个清理函数：插件销毁时调用它，可以取消等待，或者撤销已经完成的注册。
   * 所以配合 ctx.effect 使用就能实现"插件停用时把入口摘掉"。
   *
   * @param {string} name 槽位名
   * @param {() => ((() => void) | void)} fn 槽位声明后要执行的回调（通常里面调用 register）
   * @returns {() => void} 清理函数
   */
  function inject(name, fn) {
    if (slotKinds.has(name)) {
      const off = fn()
      return typeof off === 'function' ? off : () => {}
    }
    if (!waitingRegistrars.has(name)) waitingRegistrars.set(name, [])
    const record = { fn, off: null, cancelled: false }
    waitingRegistrars.get(name).push(record)
    return () => {
      record.cancelled = true
      const list = waitingRegistrars.get(name)
      if (list) {
        const index = list.indexOf(record)
        if (index >= 0) list.splice(index, 1)
      }
      if (typeof record.off === 'function') record.off()
    }
  }

  // ── 3. 往槽位里注册组件 ─────────────────────────────────────────────

  /**
   * 注册一个组件到指定槽位。
   * 返回注销函数：调用后会把这一项从槽位里摘掉并通知监听者重画。
   * @param {object} options 至少要有 name；list 槽位常用 id / order / label；keyed 槽位常用 key
   * @param {Function | null} component 渲染函数，接收 props 并返回 DOM 节点；不传表示只登记元数据
   * @returns {() => void} 注销函数
   */
  function register(options, component = null) {
    const { name } = options
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能注册组件`)
    }

    const entries = getEntries(name)
    const entry = { options, component }
    entries.push(entry)

    // list 槽位按 order 从小到大排；order 相同就保持注册先后顺序
    // 例：sidebar.panellist 里 order: 0 的「插件」排在 order: 10 的「我的演示」前面
    if (kind === 'list') {
      entries.sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }

    notify(name)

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
   * 取出某个槽位里的全部注册项（返回副本，防止外面的人直接改坏内部数组）。
   * 侧边栏就是用它读出 sidebar.panellist 里的入口列表。
   */
  function entriesOfSlot(name) {
    const entries = slotEntries.get(name)
    return entries ? [...entries] : []
  }

  /**
   * 订阅某个槽位的变化（有人注册 / 槽位重新声明时触发）。
   * @returns {() => void} 取消订阅函数
   */
  function subscribe(name, listener) {
    if (!changeListeners.has(name)) changeListeners.set(name, new Set())
    const listeners = changeListeners.get(name)
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  // ── 5. 渲染槽位 ─────────────────────────────────────────────────────

  /**
   * 把槽位里的组件画成 DOM。
   * 返回 DocumentFragment：里面可能有 0 个、1 个或多个节点，父组件直接 append 即可。
   *
   * @param {string} name 槽位名
   * @param {object} props 父组件传给槽位内组件的 props（例如 { size: 18 }）
   * @param {{ only?: string, entryKey?: string }} opts 过滤条件：
   *        - only：list 槽位只渲染 id 等于它的那一项
   *        - entryKey：keyed 槽位按 key 选一个，例如 main 槽位按当前面板 id
   */
  function renderSlot(name, props = {}, opts = {}) {
    const kind = slotKinds.get(name)
    if (!kind) {
      throw new Error(`槽位 "${name}" 还没有被声明，不能渲染`)
    }

    // 根据槽位类型和过滤条件，挑出这次要渲染的注册项
    let list = entriesOfSlot(name)
    if (kind === 'single') {
      list = list.slice(0, 1) // 单人坑：只取第一个
    } else if (kind === 'keyed') {
      list = list.filter((entry) => entry.options.key === opts.entryKey) // 对号入座
    }
    if (opts.only !== undefined) {
      list = list.filter((entry) => entry.options.id === opts.only)
    }

    // 逐个调用组件函数，把返回的 DOM 节点装进 fragment
    const fragment = document.createDocumentFragment()
    for (const entry of list) {
      if (!entry.component) continue // 只登记了元数据、没有组件的注册项跳过
      const node = entry.component({
        ...props,                 // 父组件传下来的属性，例如 size / active
        id: entry.options.id,     // 当前注册项的编号，方便组件知道自己是谁
        renderSlot,               // 把 renderSlot 传下去，组件内部还能继续渲染子槽位
      })
      if (node) fragment.append(node)
    }
    return fragment
  }

  // 对外暴露的 6 个方法，对应上面 5 个步骤
  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
