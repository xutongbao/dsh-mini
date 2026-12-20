/**
 * 迷你 Cordis 上下文：整个项目的「插件容器」。
 *
 * 它只做三件事：
 *   1. provide：暴露一个服务（例如 slots、locale、layout）
 *   2. inject：等某些服务都就绪后，再执行回调（插件激活就靠它）
 *   3. effect：注册副作用和清理函数
 *
 * Host（Node 端）和浏览器端共用这一份实现，所以两边的插件写法是相同的。
 */

/**
 * 创建一个上下文对象。
 * @returns {object} ctx
 */
export function createContext() {
  /** @type {Map<string, any>} 已经提供的服务 */
  const services = new Map()
  /** @type {Set<{ deps: string[], fn: (ctx: any) => void }>} 等待依赖就绪的任务 */
  const waiting = new Set()
  /** @type {Array<() => void>} 清理函数 */
  const disposers = []
  let flushing = false

  /**
   * 检查等待队列：哪个任务的依赖都齐了，就把它激活。
   * 用 flushing 防止 provide 嵌套时重复进入。
   */
  function flush() {
    if (flushing) return
    flushing = true
    try {
      let changed = true
      while (changed) {
        changed = false
        for (const task of [...waiting]) {
          if (!task.deps.every((dep) => services.has(dep))) continue
          waiting.delete(task)
          changed = true
          task.fn(ctx)
        }
      }
    } finally {
      flushing = false
    }
  }

  const ctx = {
    /** 提供一个服务；同名服务会被后提供的覆盖。 */
    provide(name, value) {
      services.set(name, value)
      flush()
    },

    /** 读取服务；没提供时返回 undefined。 */
    get(name) {
      return services.get(name)
    },

    /**
     * 等 deps 里的服务全部就绪后执行 fn。
     * 如果已经就绪，会同步立即执行。
     * @returns {() => void} 取消等待的函数
     */
    inject(deps, fn) {
      const task = { deps, fn }
      waiting.add(task)
      flush()
      return () => waiting.delete(task)
    },

    /**
     * 立即执行 fn，并收集它返回的清理函数。
     * 用法：ctx.effect(() => locale.register(...))
     */
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') disposers.push(dispose)
      return dispose
    },

    /**
     * 注册一个插件（对应 Cordis 的 ctx.plugin）。
     * def = { name, inject, apply, meta }
     * 等 def.inject 里的服务就绪后，调用 def.apply(ctx, meta)。
     */
    plugin(def) {
      const deps = def.inject ?? []
      ctx.inject(deps, () => {
        console.log(`[plugin] 激活：${def.name}`)
        try {
          def.apply(ctx, def.meta)
        } catch (error) {
          console.error(`[plugin] 激活失败：${def.name}`, error)
        }
      })
    },

    /** 释放所有副作用（本迷你项目里基本用不到，保留以贴近 Cordis）。 */
    dispose() {
      for (const dispose of disposers.splice(0)) {
        try {
          dispose()
        } catch (error) {
          console.error('[context] 清理失败', error)
        }
      }
      waiting.clear()
      services.clear()
    },
  }

  return ctx
}
