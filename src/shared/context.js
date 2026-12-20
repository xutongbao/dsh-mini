/**
 * 迷你 Cordis：Host 和浏览器共用的插件容器（对应 @deepseek-ai/cordis）。
 * provide 提供服务；inject 等依赖服务就绪后执行；plugin 注册插件。
 */
export function createContext() {
  const services = new Map()
  const waiting = new Set()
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
