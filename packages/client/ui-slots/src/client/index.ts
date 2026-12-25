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
 *   1. npm run build:plugins（tsdown）把 src/client/store.ts 去掉类型，
 *      生成 packages/client/ui-slots/lib/store.js（构建产物，不提交，npm start/dev 会自动生成）
 *   2. Host 的 host-webserver 收到 GET /shared/store.js 请求时，
 *      读取 packages/client/ui-slots/lib/store.js 并返回给浏览器
 *      （见 packages/host/webserver/src/index.ts 里「情况 3：/assets/* 和 /shared/*」）
 *   3. 当前文件 src/client/index.ts 由 tsdown 编译成 lib/client.js；
 *      tsdown 配置了 unbundle，所以 import '/shared/store.js' 会被原样保留，
 *      tsdown 不会把它当磁盘文件去解析
 *   4. 浏览器加载 /plugins/ui-slots/client.js 后，执行这句 import，
 *      再请求 http://127.0.0.1:3100/shared/store.js，拿到 createSlotRegistry 函数
 *
 * 为什么要拆成两个文件？
 *   - index.ts 是插件入口，只负责把槽位服务 provide 出去；
 *   - store.ts 是槽位系统的具体实现（declare / register / renderSlot），
 *     单独编译成一份共享代码，由浏览器按 URL 加载，结构对应 DSH 的 packages/client/ui-slots。
 *
 * 这个插件使用 TypeScript（src/client/index.ts）编写，由 tsdown 去掉类型后输出 lib/client.js。
 */
// 注意：这是浏览器运行时地址，不是磁盘路径；Host 会把它映射到
// packages/client/ui-slots/lib/store.js（由同目录 store.ts 构建而来）
import { createSlotRegistry } from '/shared/store.js'
import type { PluginContext } from '../../../../util/plugin-types/src/index.ts'

// 槽位里的组件是 React 组件，renderSlot 需要 React.createElement 生成 React 元素，
// 所以要先等 ui-react 提供 react 服务，再创建槽位记录表
export const inject = ['react']

export function apply(ctx: PluginContext) {
  // 取出共享 React，传给 createSlotRegistry，供 renderSlot 创建 React 元素使用
  const { React } = ctx.get('react')

  // 提供 slots 服务后，所有声明了 inject: ['slots'] 的插件（ui-renderer、ui-layout、
  // ui-demo-panel 等）都会被迷你 Cordis 启动，执行各自的 apply
  ctx.provide('slots', createSlotRegistry(React))
}
