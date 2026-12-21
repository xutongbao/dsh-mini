/**
 * 迷你 Cordis：Host 和浏览器共用的插件容器（对应 @deepseek-ai/cordis）。
 * provide 提供服务；inject 等依赖服务就绪后执行；plugin 注册插件；
 * effect 登记"副作用"和它的清理函数，ctx.dispose() 时自动清理。
 */
export function createContext() {
  const services = new Map()
  const waiting = new Set()
  const disposers = []   // 已登记的清理函数：[{ fn, label }, ...]
  let flushing = false

  const ctx = {
    provide(name, value) {
      services.set(name, value)
      flush()
    },
    get(name) {
      return services.get(name)
    },
    inject(deps, fn) {
      const task = { deps, fn }
      waiting.add(task)
      flush()
      return () => waiting.delete(task)
    },

    /**
     * 登记一个"副作用"：
     *   1. 立刻执行 fn()
     *   2. 如果 fn 返回了一个函数，就当它是清理函数，等 ctx.dispose() 时自动执行
     *
     * 典型用法：
     *   ctx.effect(() => layout.subscribe(render), 'ui-sidebar: 订阅面板变化')
     * 这样插件被销毁时，订阅就会自动取消，不会泄漏。
     *
     * @param {() => (() => void) | void} fn 立即执行的副作用函数
     * @param {string} label 清理日志里显示的名字，方便调试
     * @returns 清理函数（如果有的话）
     */
    effect(fn, label = '') {
      const cleanup = fn()
      if (typeof cleanup === 'function') {
        disposers.push({ fn: cleanup, label })
        console.log(`[effect] 已登记清理：${label || '(未命名)'}`)
      }
      return cleanup
    },

    /** 销毁上下文：按"后登记先清理"的顺序执行所有清理函数 */
    dispose() {
      if (disposers.length === 0) {
        console.log('[context] 没有需要清理的 effect')
        return
      }
      console.log(`[context] 开始清理，共 ${disposers.length} 个 effect`)
      while (disposers.length > 0) {
        const { fn, label } = disposers.pop()
        try {
          fn()
          console.log(`[effect] 已清理：${label || '(未命名)'}`)
        } catch (error) {
          console.error(`[effect] 清理失败：${label || '(未命名)'}`, error)
        }
      }
      waiting.clear()
      services.clear()
      console.log('[context] 清理完成')
    },

    plugin({ name, inject = [], apply, meta }) {
      ctx.inject(inject, () => {
        console.log(`[plugin] 激活：${name}`)
        try {
          apply(ctx, meta)
        } catch (error) {
          console.error(`[plugin] 激活失败：${name}`, error)
        }
      })
    },
  }

  // 反复扫描等待队列：哪个任务的依赖都齐了，就执行它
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

  return ctx
}
