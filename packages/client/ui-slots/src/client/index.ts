/**
 * ui-slots：提供槽位服务 slots（对应 DSH 的 packages/client/ui-slots）。
 *
 * 其他界面插件都通过它来：
 *   - 声明槽位：declare
 *   - 往槽位里注册页面或入口：register / inject
 *   - 读取和订阅槽位：entriesOfSlot / subscribe
 *   - 渲染槽位：renderSlot
 *
 * ── 为什么 import 写的是 '/shared/store.js'？磁盘上并没有 shared 目录 ──
 *
 * 这里的 '/shared/store.js' 不是磁盘路径，而是「浏览器运行时地址」：
 *   - 开头的 / 表示从网站根目录开始，完整地址是 http://127.0.0.1:3100/shared/store.js
 *   - 浏览器加载这个插件后，会按 import 里的 URL 向 Host 发 HTTP 请求
 *   - 所以你在磁盘上找不到 <项目根>/shared/store.js 是正常的
 *
 * 它对应的真实源码是同目录下的 store.ts：
 *   packages/client/ui-slots/src/client/store.ts
 *
 * 从源码到浏览器拿到代码的完整链路：
 *   1. pnpm run build:plugins（tsdown）把 src/client/store.ts 去掉类型，
 *      生成 packages/client/ui-slots/lib/store.js（构建产物，不提交，pnpm start/dev 会自动生成）
 *   2. Host 的 host-webserver 收到 GET /shared/store.js 请求时，
 *      读取 packages/client/ui-slots/lib/store.js 并返回给浏览器
 *      （见 packages/host/webserver/src/index.ts 里「情况 3：/assets/* 和 /shared/*」）
 *   3. 当前文件 src/client/index.ts 由 tsdown 编译成 lib/client.js；
 *      tsdown 配置了 unbundle，所以 import '/shared/store.js' 会被原样保留，
 *      tsdown 不会把它当磁盘文件去解析
 *   4. 浏览器加载 /plugins/ui-slots/client.js 后，执行这句 import，
 *      再请求 http://127.0.0.1:3100/shared/store.js，拿到 createSlotRegistry 函数
 *
 * ── 为什么要拆成两个文件？──────────────────────────────────────────────
 *
 * 1. 职责分开：
 *    - index.ts（当前文件）是「插件入口」：等 ui-react 提供 react 服务，
 *      调用 createSlotRegistry(React) 创建槽位记录表，再通过 ctx.provide('slots', ...)
 *      把服务提供给其他插件；
 *    - store.ts 是「槽位核心实现」：declare / register / inject / entriesOfSlot / subscribe /
 *      renderSlot 这些逻辑都在那里；它不依赖 Cordis，只导出一个工厂函数 createSlotRegistry。
 *
 * 2. 核心可以被单独共享：
 *    store.ts 单独编译成 lib/store.js，浏览器通过 /shared/store.js 加载（原因见上面流程）。
 *    以后如果有其他浏览器插件也要复用槽位相关的工具函数，可以 import 这个稳定地址，
 *    而不用去导入 /plugins/ui-slots/client.js —— 插件入口的地址在热替换时会变成 ?rev=...
 *    这种拆分也是对 DSH 的模拟：DSH 的 packages/client/ui-slots 同样把槽位核心实现
 *    （store.ts / renderer.ts）与对外模块入口分开，核心可被其他模块复用；
 *    只是 DSH 用浏览器模块表来共享模块，mini 用 /shared/store.js 这个 URL 简化实现。
 *
 * 3. 明确「整个页面只有一份槽位记录表」：
 *    store.ts 导出的是工厂函数：每调用一次 createSlotRegistry(React) 都会新建一份记录表。
 *    真正调用它的是当前文件 index.ts，而且整个页面只调用一次，再通过 ctx.provide('slots', ...)
 *    提供给所有插件；其他插件用 ctx.get('slots') 拿到的是同一个对象。
 *    把实现放在 store.ts、把「创建并注册服务」放在 index.ts，也能提醒大家不要在别的插件里
 *    再调用 createSlotRegistry 创建第二份互不相通的槽位表。
 *
 * 4. 一个取舍（不是 bug）：
 *    目前 mini 里只有当前文件 index.ts 导入了 '/shared/store.js'，其他插件都是通过
 *    ctx.get('slots') 使用槽位服务，并没有直接 import 这个共享文件。
 *    所以从「当前功能必需」的角度看，把 createSlotRegistry 直接写进 index.ts 也能跑通；
 *    拆开的真正价值是架构对齐和后续扩展。
 *    代价是：开发时的插件级热替换只监听各插件的 /plugins/<id>/client.js
 *    （client-hmr 监听的是 client-modules 提供的 manifest.files），
 *    /shared/store.js 不在这个名单里。因此修改 src/client/store.ts 后：
 *      - tsdown 会重新生成 lib/store.js；
 *      - 但插件级热替换不会自动通知浏览器换掉已加载的 store 模块；
 *      - 通常需要整页刷新，重新加载模块后才能拿到新的 store。
 *    这是 mini 简化方案的取舍，不是 bug。
 *
 * 这个插件使用 TypeScript（src/client/index.ts）编写，由 tsdown 去掉类型后输出 lib/client.js。
 */
// 注意：这是浏览器运行时地址，不是磁盘路径；Host 会把它映射到
// packages/client/ui-slots/lib/store.js（由同目录 store.ts 构建而来）
import { createSlotRegistry } from '/shared/store.js'
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：只为了把 ui-react 的 ServiceMap 增强带进来，让 ctx.get('react') 有正确类型；
// tsdown 构建时会擦掉 import type，不会出现在 lib/client.js 里
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type { SlotsService } from './store.ts'

// 从 index.ts 重新导出槽位类型，其他插件可以写：
//   import type { SlotsService } from '@dsh-mini/dsh-client-ui-slots/client'
export type { SlotEntry, SlotKind, SlotRegisterOptions, SlotsService } from './store.ts'

// 模块增强：告诉迷你 Cordis，名为 'slots' 的服务是 SlotsService 类型。
// 其他插件 import type {} from '@dsh-mini/dsh-client-ui-slots/client' 后，
// ctx.get('slots') 就会自动得到 SlotsService 类型（对应 DSH 在 ui-renderer 里增强 Context.slots）。
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    slots: SlotsService
  }
}

// 槽位里的组件是 React 组件，renderSlot 需要 React.createElement 生成 React 元素，
// 所以要先等 ui-react 提供 react 服务，再创建槽位记录表
export const inject = ['react']

export function apply(ctx: PluginScope) {
  // 取出共享 React，传给 createSlotRegistry，供 renderSlot 创建 React 元素使用
  const { React } = ctx.get('react')

  // 提供 slots 服务后，所有声明了 inject: ['slots'] 的插件（ui-renderer、ui-layout、
  // ui-demo-panel 等）都会被迷你 Cordis 启动，执行各自的 apply
  ctx.provide('slots', createSlotRegistry(React))
}
