/**
 * ui-renderer：唯一真正操作 DOM 的渲染器，只渲染一次 root 槽位。
 */
export const inject = ['slots']

export function apply(ctx) {
  ctx.provide('uiRenderer', {
    mount(container) {
      container.replaceChildren(ctx.get('slots').renderSlot('root', {}))
    },
  })
}
