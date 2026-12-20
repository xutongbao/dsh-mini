/**
 * ui-slots：浏览器端插件，提供槽位服务 ctx.slots。
 * 对应 DSH 的 packages/client/ui-slots。
 */
import { createSlotRegistry } from '/shared/slots.js'

// 不依赖任何服务，浏览器加载后立刻激活
export const inject = []

export function apply(ctx) {
  ctx.provide('slots', createSlotRegistry())
}
