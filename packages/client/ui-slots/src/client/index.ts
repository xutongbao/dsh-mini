/**
 * ui-slots：提供槽位服务 slots（对应 DSH 的 packages/client/ui-slots）。
 *
 * 其他界面插件都通过它来：
 *   - 声明槽位：declare
 *   - 往槽位里注册页面或入口：register / inject
 *   - 读取和订阅槽位：entriesOfSlot / subscribe
 *   - 渲染槽位：renderSlot
 *
 * 具体实现都在 /shared/store.js 里（源码 packages/client/ui-slots/src/client/store.js）；这里只是创建一份记录表，作为 slots 服务提供出去。
 *
 * 这个插件使用 TypeScript（src/client/index.ts）编写，由 tsdown 去掉类型后输出 lib/client.js。
 */
import { createSlotRegistry } from '/shared/store.js'
import type { PluginContext } from '../../../../util/plugin-types/src/index.js'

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
