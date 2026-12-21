/**
 * 迷你 Cordis：Host 和浏览器共用的插件容器（对应 @deepseek-ai/cordis）。
 *
 * 四个核心动作：
 *   provide(name, value)   提供一个服务
 *   inject(deps, fn)       等依赖服务就绪后执行 fn
 *   plugin(def)            激活一个插件，返回带 dispose() 的句柄
 *   effect(fn, label)      在"当前插件"里登记副作用：立即执行 fn，
 *                          并把 fn 返回的函数当作清理函数，插件停用/销毁时自动执行
 */
export function createContext() {
  const services = new Map()
  const waiting = new Set()
  const handles = new Set()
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
     * 激活一个插件，返回它的"生命周期句柄"。
     * 每个插件有自己独立的 ctx（scope），它通过 ctx.effect 登记的清理函数
     * 都会归到这个插件名下；调用 handle.dispose() 时只清理这个插件的东西。
     */
    plugin(def) {
      const cleanups = [] // 这个插件登记的清理函数：[{ fn, label }, ...]
      let disposed = false

      // 插件自己的小 ctx：和根 ctx 共用服务，但 effect 归自己管
      const scope = {
        provide: ctx.provide,
        get: ctx.get,
        inject: ctx.inject,
        plugin: ctx.plugin,
        effect(fn, label = '') {
          if (disposed) throw new Error(`[${def.name}] 插件已销毁，不能再登记 effect`)
          const cleanup = fn()
          if (typeof cleanup === 'function') {
            cleanups.push({ fn: cleanup, label: label || def.name })
            console.log(`[effect] 已登记清理：${label || def.name}`)
          }
          return cleanup
        },
      }

      const handle = {
        id: def.id ?? def.name,
        name: def.name,
        dispose() {
          if (disposed) return
          disposed = true
          console.log(`[plugin] 开始销毁：${def.name}`)
          // 后登记的先清理，和真实框架的清理顺序一致
          while (cleanups.length > 0) {
            const { fn, label } = cleanups.pop()
            try {
              fn()
              console.log(`[effect] 已清理：${label}`)
            } catch (error) {
              console.error(`[effect] 清理失败：${label}`, error)
            }
          }
          handles.delete(handle)
          console.log(`[plugin] 已销毁：${def.name}`)
        },
      }
      handles.add(handle)

      // 等依赖齐了再激活；如果等待期间就被销毁，cancelWait 会把它从队列里移除
      const cancelWait = ctx.inject(def.inject ?? [], () => {
        if (disposed) return
        console.log(`[plugin] 激活：${def.name}`)
        try {
          def.apply(scope, def.meta)
        } catch (error) {
          console.error(`[plugin] 激活失败：${def.name}`, error)
        }
      })
      const rawDispose = handle.dispose
      handle.dispose = () => {
        cancelWait()
        rawDispose()
      }
      return handle
    },

    /** 销毁整个上下文：把所有还活着的插件依次销毁 */
    dispose() {
      console.log(`[context] 销毁上下文，共 ${handles.size} 个插件`)
      for (const handle of [...handles]) handle.dispose()
      waiting.clear()
      services.clear()
      console.log('[context] 销毁完成')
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
