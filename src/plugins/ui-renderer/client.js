/**
 * ui-renderer：唯一真正操作 DOM 渲染的插件，对应 DSH 的 packages/client/ui-renderer。
 *
 * DSH 里这里调用 React 的 createRoot；迷你版用原生 DOM，
 * 但入口是一样的：只渲染一次 root 槽位，剩下的界面都由槽位里的组件拼出来。
 */
export const inject = ['slots']

export function apply(ctx) {
  ctx.provide('uiRenderer', {
    /**
     * 把 root 槽位渲染到容器里。
     * @param {HTMLElement} container 页面上的挂载点（#root）
     */
    mount(container) {
      const slots = ctx.get('slots')
      container.replaceChildren(slots.renderSlot('root', {}))
    },
  })
}
