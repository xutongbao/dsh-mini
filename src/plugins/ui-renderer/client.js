/**
 * ui-renderer：唯一真正操作 DOM 的渲染器（对应 DSH 的 packages/client/ui-renderer）。
 * 它只渲染一次 root 槽位，其余界面都由槽位里的组件拼出来。
 */
export const inject = ['slots']

export function apply(ctx) {
  ctx.provide('uiRenderer', {
    mount(container) {
      const slots = ctx.get('slots')
      container.replaceChildren(slots.renderSlot('root', {}))
    },
  })
}
