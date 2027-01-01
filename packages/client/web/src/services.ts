/**
 * 浏览器启动内核 boot.ts 提供的两个服务的类型：pluginControl 和 appRuntime。
 *
 * 参考 DSH 的做法：谁提供服务，谁在自己的包里声明服务类型，并用模块增强
 * 把服务挂到 Cordis 的 ServiceMap 上；其他插件 import type 这个文件后，
 * ctx.get('pluginControl') / ctx.get('appRuntime') 就有正确类型。
 *
 * 这个文件没有运行时代码，只导出类型并在类型层面增强 @dsh-mini/cordis。
 */
import type {} from '@dsh-mini/cordis'

// ── 这个文件在哪里被引用？（先看全貌，再看下面的模块增强）──────────────────
//
// services.ts 是纯类型文件：浏览器运行时不会加载它，Vite 也不会把它打进页面 JS。
// 全仓库只有下面 3 处 import type 引用它（编译成 JS 后这些 import 都会被删掉）：
//
//   1. packages/client/web/src/boot.ts 第 33 行：
//        import type { AppRuntimeService, PluginControlService } from './services.ts'
//      用途：给 boot.ts 里真正创建的两个服务对象标注类型
//        const pluginControl: PluginControlService = { ... }  → ctx.provide('pluginControl', ...)
//        const appRuntime: AppRuntimeService = { ... }        → ctx.provide('appRuntime', ...)
//
//   2. packages/client/hmr/src/client/index.ts 第 16 行：
//        import type {} from '@dsh-mini/dsh-client-web/services'
//      用途：空导入只为加载本文件的「模块增强」，让 ctx.get('appRuntime') 自动推导出类型
//
//   3. packages/client/ui-plugin-manager/src/client/index.tsx 第 17 行：
//        import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'
//      用途：拿 PluginInfo 类型；导入同一模块也顺带获得模块增强，ctx.get('pluginControl') 有类型
//
// 包名 '@dsh-mini/dsh-client-web/services' 怎么解析到本文件？
//   - 仓库内类型检查：根 tsconfig.base.json 的 paths 把它映射到 ./packages/client/web/src/services.ts；
//   - 构建产物：packages/client/web/tsconfig.json 的 include: ["src"] 会生成 lib/types/services.d.ts；
//   - 发布后的包：packages/client/web/package.json 的 exports["./services"].types 指向这份 .d.ts。
//
// 运行时真正提供这两个服务的是 boot.ts：
//   ctx.provide('pluginControl', pluginControl) → 插件里 ctx.get('pluginControl')
//   ctx.provide('appRuntime', appRuntime)       → 插件里 ctx.get('appRuntime')
// 运行时 ctx.get 只是按字符串从 Map 里取值；本文件只负责让 TypeScript 知道取出来的对象长什么样。
//
// 完整链路图见 doc/51-services.ts的引用关系与来龙去脉.md。

/** 插件启停服务里的一行插件信息 */
export interface PluginInfo {
  id: string
  name: string
  active: boolean
  toggleable: boolean
}

/** boot.ts 提供的插件启停服务 */
export interface PluginControlService {
  /** 列出所有浏览器插件及其运行状态 */
  list(): PluginInfo[]
  /** 停用某个正在运行的插件 */
  disable(id: string): void
  /** 启用某个已停用的插件 */
  enable(id: string): Promise<void>
}

/** boot.ts 提供的运行时服务：给 client-hmr 浏览器半边触发热替换用 */
export interface AppRuntimeService {
  /** 把一次插件热替换任务排进 boot.ts 的队列 */
  reloadPlugin(id: string, rev: string): void
}

// ── 模块增强（module augmentation）到底是什么？────────────────────────────
//
// 一句话：模块增强 = 「在另一个文件里，给已经存在的模块/接口再补上几个字段」。
// 它只是 TypeScript 的类型技巧，编译成 JS 后会被完全删掉，不会产生任何运行时代码。
//
// 先用新手熟悉的东西打个比方：
// 普通 TypeScript 里，你在自己文件里写一个 interface 只在本文件/本包里生效：
//
//   interface User { name: string }
//   interface User { age: number }   // 同名 interface 会自动合并成 { name, age }
//
// TypeScript 把「同名 interface 可以合并」这个规则也用在了「别的模块导出的 interface」上：
// 只要写 declare module '那个模块的名字' { interface 那个接口名 { 新增字段 } }，
// TypeScript 就会把新增字段合并进那个模块原本的接口里。这就是「模块增强」。
//
// 在 mini 里，被增强的是 @dsh-mini/cordis 的 ServiceMap（服务类型表）。
// 可以把它想成一个「服务登记表」，一开始是空的：
//
//   // vendor/cordis/src/index.ts 里原本只有这一行
//   export interface ServiceMap {}
//
// cordis 的 ctx.get() 按这张表决定返回值类型：
//   - 名字在 ServiceMap 里 → 返回 ServiceMap[名字]，类型确定，不会是 undefined；
//   - 名字不在表里     → 走兜底写法 get<T>(name)，返回 T | undefined。
//
// 本文件用下面的 declare module 往表里补了两行，合并后等价于：
//
//   interface ServiceMap {
//     pluginControl: PluginControlService
//     appRuntime: AppRuntimeService
//   }
//
// 于是使用方只要先 import type 本文件，再写：
//
//   const appRuntime = ctx.get('appRuntime')
//   // 类型自动是 AppRuntimeService，可以直接调用 appRuntime.reloadPlugin('ui-demo-panel', 'rev-2')
//   const pluginControl = ctx.get('pluginControl')
//   // 类型自动是 PluginControlService，可以直接调用 pluginControl.disable('ui-demo-panel')
//
// 如果没有这行模块增强，同样写 ctx.get('appRuntime') 会走兜底重载，
// 类型变成 unknown（或手动写 ctx.get<AppRuntimeService>('appRuntime') 后的 AppRuntimeService | undefined），
// 每次用之前都要判断是不是 undefined，也没有方法名自动补全。
//
// 几个容易混淆的点：
//   1. 这是「类型层面的登记」，不是运行时注册。运行时仍然要在 boot.ts 里调用
//      ctx.provide('appRuntime', appRuntime) 把真正的对象放进 Cordis；
//      declare module 只负责告诉 TypeScript「这个名字将来会有、类型长这样」。
//   2. 文件顶部那行 `import type {} from '@dsh-mini/cordis'` 表示「先加载 cordis 的类型」，
//      让 TypeScript 确认 @dsh-mini/cordis 是一个真实存在的模块，再往上增强；
//      它是纯类型导入，编译后不会留下 import 语句。
//   3. declare module 写的模块名必须和别处 import 的名字一致：
//      这里是包名 '@dsh-mini/cordis'，不是相对路径，要增强的就是这个包导出的模块。
//   4. 一般只用来「新增成员」：给接口加字段/方法；它不是用来改运行时行为的。
//
// 对应 DSH：DSH 也用它给 Cordis 的接口扩充服务类型；mini 为了保持简单，
// 统一把服务类型登记到 ServiceMap，再用 ctx.get('服务名') 取出并自动获得类型。
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    pluginControl: PluginControlService
    appRuntime: AppRuntimeService
  }
}
