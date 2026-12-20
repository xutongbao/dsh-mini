/**
 * ui-slots：提供槽位服务 ctx.slots（对应 DSH 的 packages/client/ui-slots）。
 */
import { createSlotRegistry } from '/shared/slots.js'

export const inject = []

export function apply(ctx) {
  ctx.provide('slots', createSlotRegistry())
}
