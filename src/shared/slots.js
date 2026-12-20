/**
 * 迷你槽位系统（对应 DSH 的 packages/client/ui-slots）。
 * declare 声明槽位 → register 注册组件 → renderSlot 渲染。
 * inject 用于「等槽位声明后再注册」，所以插件加载顺序无所谓。
 */
export function createSlotRegistry() {
  const declared = new Map()   // 槽位名 → single / list / keyed
  const entries = new Map()    // 槽位名 → 注册项数组
  const listeners = new Map()
  const waiters = new Map()

  function notify(name) {
    for (const fn of listeners.get(name) ?? []) fn()
  }

  function declare(name, kind) {
    declared.set(name, kind)
    entries.set(name, [])
    for (const fn of waiters.get(name) ?? []) fn()
    waiters.delete(name)
  }

  function inject(name, fn) {
    if (declared.has(name)) return fn()
    if (!waiters.has(name)) waiters.set(name, [])
    waiters.get(name).push(fn)
  }

  function register(options, component = null) {
    const { name } = options
    if (!declared.has(name)) throw new Error(`槽位 "${name}" 还没有声明`)
    entries.get(name).push({ options, component })
    // list 槽位按 order 从小到大排序
    if (declared.get(name) === 'list') {
      entries.get(name).sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
    }
    notify(name)
  }

  function entriesOfSlot(name) {
    return [...(entries.get(name) ?? [])]
  }

  function subscribe(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set())
    listeners.get(name).add(fn)
    return () => listeners.get(name).delete(fn)
  }

  function renderSlot(name, props = {}, opts = {}) {
    if (!declared.has(name)) throw new Error(`槽位 "${name}" 还没有声明`)
    const kind = declared.get(name)
    let list = entriesOfSlot(name)
    if (opts.only !== undefined) list = list.filter((e) => e.options.id === opts.only)
    if (kind === 'keyed') list = list.filter((e) => e.options.key === opts.entryKey)
    if (kind === 'single') list = list.slice(0, 1)
    const fragment = document.createDocumentFragment()
    for (const entry of list) {
      if (!entry.component) continue
      const node = entry.component({ ...props, id: entry.options.id, renderSlot })
      if (node) fragment.append(node)
    }
    return fragment
  }

  return { declare, inject, register, entriesOfSlot, subscribe, renderSlot }
}
