/**
 * ui-slots：提供槽位服务 slots（对应 DSH 的 packages/client/ui-slots）。
 *
 * 其他界面插件都通过它来：
 *   - 声明槽位：declare
 *   - 往槽位里注册页面或入口：register / inject
 *   - 读取和订阅槽位：entriesOfSlot / subscribe
 *   - 渲染槽位：renderSlot
 *
 * 具体实现都在 /src/shared/slots.tsx 里；这里只是创建一份记录表，作为 slots 服务提供出去。
 */
import { createSlotRegistry } from '../../shared/slots'
import type { PluginScope } from '../../shared/context'

// inject 是空数组：不需要任何服务，所以浏览器加载它后马上就会执行 apply
export const inject: string[] = []

export function apply(ctx: PluginScope): void {
  // 提供 slots 服务后，所有声明了 inject: ['slots'] 的插件（ui-renderer、ui-layout、
  // ui-demo-panel 等）都会被迷你 Cordis 启动，执行各自的 apply
  ctx.provide('slots', createSlotRegistry())
}
