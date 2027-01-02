/**
 * 迷你 Cordis：Host 和浏览器共用的插件管理工具（对应 @deepseek-ai/cordis）。
 *
 * 它解决一件事：插件之间不要互相 import，而是通过「共享服务」协作，
 * 并且插件停用时，要把它启动的定时器、订阅、页面注册都清理干净。
 *
 * 三个名词：
 *   1. 服务：一个共享对象，有名字，例如 'slots'、'layout'。
 *      一个插件用 provide 把服务放进去，别的插件用 get 拿出来用。
 *   2. 插件：一个对象 { name, inject, apply }。
 *      inject 写它需要哪些服务；等这些服务都有了，就会执行 apply(scope, meta) 启动它。
 *   3. scope：每个插件自己的 ctx 对象（每个插件单独一份）。
 *      它和根 ctx 用同一份服务表，但 ctx.effect 保存的清理函数只属于这个插件。
 *
 * 四个方法：
 *   提供服务的函数：ctx.provide(name, value)
 *   等待服务的函数：ctx.inject(deps, fn)
 *   启动插件的函数：ctx.plugin(def)
 *   记录收尾操作的函数：scope.effect(fn, label)
 *
 * 一个小例子：
 *   const ctx = createContext()
 *   ctx.plugin({ name: 'A', inject: ['slots'], apply(scope) { ... } })
 *   ctx.provide('slots', xxx)   // 这时 A 需要的 slots 有了，apply 才会执行
 */

/** 收尾函数：插件停用时执行，例如关闭服务、取消订阅 */
export type CleanupFunction = () => void

/** ctx.effect 接收的函数：立刻执行，可以返回一个收尾函数 */
export type EffectFunction = () => void | CleanupFunction

/** 启动插件时传入的定义 */
export interface PluginDefinition<Meta = unknown> {
  /** 插件名字，用于日志和报错 */
  name: string
  /** 可选编号，不传就用 name */
  id?: string
  /** 需要的服务名列表，不传表示不需要任何服务 */
  inject?: readonly string[]
  /** 启动函数，会被调用为 apply(scope, meta) */
  apply: (scope: PluginScope, meta?: Meta) => void
  /** 附加信息（Host 端会传 { config, rootDir }） */
  meta?: Meta
}

/** ctx.plugin() 返回的插件控制对象，调用 dispose() 可以停用插件 */
export interface PluginHandle {
  id: string
  name: string
  dispose(): void
}

/**
 * 服务类型表：每个服务名对应它的类型，对应 DSH 用模块增强给 Cordis 的 Context 增加服务属性。
 *
 * 这里默认是空的。提供服务的插件在自己的文件里用「模块增强」补充一项，例如：
 *   declare module '@dsh-mini/cordis' {
 *     interface ServiceMap {
 *       slots: SlotsService
 *     }
 *   }
 *
 * 使用服务的插件只要 import type 那个提供服务的包，就能让 ctx.get('slots') 自动得到 SlotsService 类型。
 * 下面的 get 有两个重载：
 *   1. 服务名在 ServiceMap 里：返回 ServiceMap[服务名]，不会是 undefined；
 *   2. 其他服务名：走原来的泛型写法 get<T>(name)，返回 T | undefined。
 */
export interface ServiceMap {}

/** get 方法的完整类型：已知服务返回确定类型，未知服务返回 T | undefined */
interface ServiceGetter {
  <K extends keyof ServiceMap>(name: K): ServiceMap[K]
  <T = unknown>(name: string): T | undefined
}

/** 每个插件自己的 ctx；插件代码 apply(scope, meta) 收到的就是它 */
export interface PluginScope {
  /** 提供一个服务，让等待它的插件可以启动 */
  provide(name: string, value: unknown): void
  /** 获取一个服务；没有提供过就返回 undefined */
  get: ServiceGetter
  /** 等服务就绪后执行 fn，返回取消等待的函数 */
  inject(deps: readonly string[], fn: (ctx: RootContext) => void): () => void
  /** 启动一个插件，返回它的控制对象 */
  plugin<Meta = unknown>(def: PluginDefinition<Meta>): PluginHandle
  /** 执行 fn，并保存它返回的收尾函数；插件停用时按相反顺序执行 */
  effect<T extends EffectFunction>(fn: T, label?: string): ReturnType<T>
}

/** 应用启动时创建的根 ctx（没有 effect 方法；effect 只在插件的 scope 上） */
export interface RootContext {
  /** 提供一个服务，让等待它的插件可以启动 */
  provide(name: string, value: unknown): void
  /** 获取一个服务；没有提供过就返回 undefined */
  get: ServiceGetter
  /** 等服务就绪后执行 fn，返回取消等待的函数 */
  inject(deps: readonly string[], fn: (ctx: RootContext) => void): () => void
  /** 启动一个插件，返回它的控制对象 */
  plugin<Meta = unknown>(def: PluginDefinition<Meta>): PluginHandle
  /** 停用所有正在运行的插件，并清空服务表和等待列表 */
  dispose(): void
}

/** 等待服务就绪的 inject 任务 */
interface InjectTask {
  deps: readonly string[]
  fn: (ctx: RootContext) => void
}

/** 一个插件保存的清理项 */
interface CleanupItem {
  fn: CleanupFunction
  label: string
}

export function createContext(): RootContext {
  // ── 所有插件共享的数据 ──────────────────────────────────────────────
  const services = new Map<string, unknown>() // 服务名 → 服务对象，例如 'slots' → 槽位记录表
  const waiting = new Set<InjectTask>()       // 还在等服务就绪的 inject 任务：{ deps, fn }
  const handles = new Set<PluginHandle>()     // 所有正在运行的插件控制对象，ctx.dispose() 时逐个停用
  let flushing = false                        // 防止 flush 函数自己套自己重复执行

  // 实现 get 方法：运行时只是从 services 表里取值；
  // 类型上通过类型断言变成 ServiceGetter，让上面两个重载签名生效
  // （具体服务类型由各插件用 declare module '@dsh-mini/cordis' 增强 ServiceMap 得到）。
  const get = ((name: string) => services.get(name)) as unknown as ServiceGetter

  // ── 根 ctx：应用启动时创建的那个 ctx ─────────────────────────────────
  // 注意：根 ctx 没有 effect 方法；effect 只在每个插件自己的 ctx（下面的 scope）上。
  //
  // 调用链说明（新手可以顺着这条线看）：
  //   apps/cli/src/profile-boot.ts 的 await loader.load(rows)
  //     → vendor/cordis/src/loader.ts 第二阶段调用 ctx.plugin(def)（就是下面这个方法）
  //       → plugin() 内部调用 ctx.inject(def.inject, 启动函数) 把任务放进 waiting
  //         → 该行最后的 flush() 检查服务是否齐全
  //           → 服务齐全就执行 task.fn(ctx)，最终执行插件的 def.apply(scope, def.meta)
  // 插件的 apply 里又会调用 ctx.provide(...) 提供新服务，从而唤醒下一个等待中的插件。
  const ctx: RootContext = {
    /**
     * 提供一个服务。
     * 放进去之后，马上检查有没有插件正在等这个服务；有就执行它们的启动函数。
     *
     * 语法说明：
     *   - services 是一个 Map（键值对表），services.set(名字, 值) 就是往里放一条记录；
     *   - 随后调用 flush() 扫描 waiting 列表，看哪些插件需要的服务现在凑齐了。
     *
     * 典型调用链：
     *   client-modules.apply() 调用 ctx.provide('browserManifest', ...)
     *     → host-webserver 正在等 browserManifest
     *       → flush() 发现它的依赖齐了，立刻执行它的 apply()（启动 HTTP 服务）
     */
    provide(name, value) {
      services.set(name, value)
      flush()
    },

    /** 获取一个服务；已知服务名（在 ServiceMap 里）返回确定类型，其他服务返回 T | undefined */
    get,

    /**
     * 等服务都就绪后，执行传进来的函数 fn。
     * 如果 deps 里的服务已经有了，会立刻执行 fn。
     *
     * @param deps 需要的服务名，例如 ['slots', 'layout']
     * @param fn 服务都齐了以后要执行的函数
     * @returns 取消函数：调用后把这个任务从等待列表里删掉
     *        （注意：mini 里 fn 收到的是根 ctx，不是某个插件自己的 ctx。
     *          插件里通常写 ctx.effect(() => slots.inject(...))，
     *          把返回的取消函数保存到插件自己的清理列表里。）
     */
    inject(deps, fn) {
      const task: InjectTask = { deps, fn }
      waiting.add(task)
      flush() // 可能服务已经齐了，马上执行
      return () => waiting.delete(task) // 返回一个函数，用来取消这次等待
    },

    /**
     * 启动一个插件，返回它的控制对象（里面有 dispose() 方法，用来停用插件）。
     *
     * 它在调用链里的位置：
     *   loader.ts 第二阶段调用 ctx.plugin({ id, name, inject, apply, meta })
     *     → 本方法把插件包装成自己的 scope（每个插件独立的 ctx）和 handle（控制对象）
     *     → 再调用 ctx.inject(def.inject ?? [], 启动回调) 把「等待依赖」的任务放进 waiting
     *     → 依赖的服务都 provide 之后，flush() 执行回调，回调里调用 def.apply(scope, def.meta)。
     *
     * 语法说明：
     *   - plugin<Meta = unknown>(def: PluginDefinition<Meta>)：泛型方法，Meta 是 meta 字段的类型，
     *     不传时默认 unknown；这里只是给 TypeScript 做类型检查，运行时不关心；
     *   - `def.inject ?? []`：def.inject 没写时用空数组，表示不需要等待任何服务；
     *   - 返回值 handle 对象里包含 id、name 和 dispose()，被 loader 存到 entry.handle。
     *
     * 每个插件都有自己的 ctx（下面叫 scope）。插件用 scope.effect 保存的清理函数
     * 都放在这个插件自己的列表里；调用 handle.dispose() 时，只执行这个插件保存的函数。
     */
    plugin<Meta = unknown>(def: PluginDefinition<Meta>): PluginHandle {
      // ① 这个插件自己的数据。每调用一次 plugin() 都会新建一份，插件之间不会互相影响
      const cleanups: CleanupItem[] = [] // 这个插件保存的清理函数：[{ fn, label }, ...]
      let disposed = false // 这个插件是否已经停用，防止停用后还继续启动或保存清理函数

      // ② 这个插件自己的 ctx 对象；插件代码 apply(ctx) 收到的就是它
      const scope: PluginScope = {
        // 下面四个直接使用根 ctx 的方法：服务是全局共享的
        provide: ctx.provide,
        get: ctx.get,
        inject: ctx.inject,
        plugin: ctx.plugin,

        /**
         * 执行一个操作，并保存它返回的「收尾函数」。
         *
         * 适合放需要关闭/撤销的东西，例如：
         *   - setInterval 定时器：收尾函数里 clearInterval
         *   - subscribe 订阅：收尾函数里取消订阅
         *   - slots.register 注册页面：收尾函数里把页面从槽位里删掉
         *
         * 用法：
         *   ctx.effect(() => {
         *     const timer = setInterval(...)
         *     return () => clearInterval(timer) // 插件停用时执行这个函数
         *   }, '我的定时器')
         *
         * 执行时机：
         *   1. 调用 ctx.effect 时，fn 立刻执行一次
         *   2. 如果 fn 返回了函数，就把这个函数存到 cleanups 列表里
         *   3. 插件停用（handle.dispose()）时，按保存的相反顺序执行这些函数
         *
         * 教学版只支持同步执行 fn、只接收一个返回的清理函数。
         * 真实 Cordis 还支持 async、生成器 yield 多个清理函数等写法。
         */
        effect<T extends EffectFunction>(fn: T, label = ''): ReturnType<T> {
          // 插件已经停用了就不能再执行新操作，否则保存的清理函数永远不会被执行
          if (disposed) throw new Error(`[${def.name}] 插件已销毁，不能再登记 effect`)

          // 立刻执行 fn：启动定时器、订阅、注册页面都在这里发生
          const cleanup = fn()

          // fn 返回了什么，就把它当成收尾函数保存起来
          if (typeof cleanup === 'function') {
            cleanups.push({ fn: cleanup, label: label || def.name })
            console.log(`[effect] 已登记清理：${label || def.name}`)
          }

          return cleanup as ReturnType<T>
        },
      }

      // ③ 插件控制对象：外面调用 handle.dispose() 就能停用/销毁这个插件
      const handle: PluginHandle = {
        id: def.id ?? def.name,
        name: def.name,
        dispose() {
          if (disposed) return // 已经停用过了，再调用一次什么都不做
          disposed = true
          console.log(`[plugin] 开始销毁：${def.name}`)

          // 后保存的先执行。例如保存顺序是 main 页面 → 侧边栏入口 → 心跳定时器，
          // 停用时会按 心跳定时器 → 侧边栏入口 → main 页面 的顺序清理。
          while (cleanups.length > 0) {
            const { fn, label } = cleanups.pop()!
            try {
              fn() // 执行收尾函数
              console.log(`[effect] 已清理：${label}`)
            } catch (error) {
              // 一个收尾函数出错，不能影响剩下的收尾函数继续执行
              console.error(`[effect] 清理失败：${label}`, error)
            }
          }

          handles.delete(handle) // 从「正在运行的插件」列表里删掉
          console.log(`[plugin] 已销毁：${def.name}`)
        },
      }
      handles.add(handle)

      // ④ 等 inject 里写的服务都准备好，再启动插件
      //    如果等待期间插件就被停用了，cancelWait 会把它从等待列表里删掉。
      //
      // ctx.inject() 会把任务放进 waiting，并立刻调用一次 flush()：
      //   - 如果依赖的服务已经存在，回调会马上执行（同步执行，就在这一行里面）；
      //   - 如果还缺服务，回调先不执行，等以后某个插件 provide 了缺的服务再执行。
      // 第二个参数是一个箭头函数（回调），flush() 在依赖齐全时用 task.fn(ctx) 调用它。
      const cancelWait = ctx.inject(def.inject ?? [], () => {
        if (disposed) return // 等待期间插件已经被停用，不再启动
        console.log(`[plugin] 激活：${def.name}`)
        try {
          // 这里就是插件代码真正开始执行的地方：
          //   第 1 个参数 scope：这个插件自己的 ctx（和根 ctx 共用服务表，但 effect 清理只属于它）；
          //   第 2 个参数 def.meta：loader 传来的 { config, rootDir }，浏览器端通常没有。
          //
          // 顺着这里会分别进入各个插件的 apply()：
          //   - client-modules.apply()：提供 browserManifest 服务；
          //   - host-webserver.apply()：启动 HTTP 服务器 server.listen(3100)；
          //   - client-hmr.apply()：监听插件文件并注册 /__hmr SSE 路由；
          //   - ui-*.apply()：空函数，什么也不做。
          def.apply(scope, def.meta)
        } catch (error) {
          // 一个插件启动失败，只打印错误，不影响其他插件
          console.error(`[plugin] 激活失败：${def.name}`, error)
        }
      })

      // 在原来的 dispose 外面再包一层：停用插件时也取消还没完成的 inject 等待
      const rawDispose = handle.dispose
      handle.dispose = () => {
        cancelWait()
        rawDispose()
      }

      return handle
    },

    /** 停用所有正在运行的插件，并清空服务表和等待列表 */
    dispose() {
      console.log(`[context] 销毁上下文，共 ${handles.size} 个插件`)
      // 先复制成数组再遍历：dispose 里面会执行 handles.delete，避免一边遍历一边删
      for (const handle of [...handles]) handle.dispose()
      waiting.clear()
      services.clear()
      console.log('[context] 销毁完成')
    },
  }

  /**
   * 检查所有等待中的 inject 任务：哪个任务需要的服务都齐了，就把它从 waiting 里删掉并执行。
   *
   * 为什么用 while + changed：
   *   任务函数执行时可能又调用 provide 提供新服务，这会让别的任务也满足条件。
   *   所以只要这一轮执行了任务，就再检查一轮，直到没有新任务可执行为止。
   *
   * flushing 用来防止重复执行：
   *   任务函数里调用 provide 会再次调用 flush()；这时如果上次 flush 还没结束，
   *   就直接 return，让外层正在跑的 while 循环继续检查即可。
   */
  function flush(): void {
    if (flushing) return
    flushing = true
    try {
      let changed = true
      while (changed) {
        changed = false
        // [...waiting] 把 Set 复制成一个数组再遍历：
        // 因为下面执行任务时可能会 waiting.delete(task) 或加入新任务，直接遍历原 Set 不安全
        for (const task of [...waiting]) {
          // deps 里只要有一个服务还没提供，就继续等待。
          // task.deps.every(条件函数)：所有依赖都让条件函数返回 true 时，结果才是 true；
          // services.has(dep) 判断 Map 里是否已经有这个服务名。
          if (!task.deps.every((dep) => services.has(dep))) continue

          waiting.delete(task) // 先从等待列表删掉，防止重复执行这个任务
          changed = true
          task.fn(ctx) // 依赖齐了，执行任务（对插件来说就是启动回调 → def.apply）
        }
        // 如果这一轮执行了任务，任务里可能又 provide 了新服务（例如 client-modules
        // 提供 browserManifest 唤醒 host-webserver，host-webserver 又提供 webServer）
        // 所以 changed 为 true 时再跑一轮，直到没有新任务可执行
      }
    } finally {
      // 不管任务函数有没有报错，都要把标记恢复，否则以后 provide 再也不能执行等待任务了
      flushing = false
    }
  }

  return ctx
}
