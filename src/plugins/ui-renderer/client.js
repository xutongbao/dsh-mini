/**
 * ui-renderer：负责把页面真正画到 DOM 上的插件。
 * 它只做一件事：把 root 槽位里的组件渲染到 #root 容器里。
 *
 * 它提供 uiRenderer 服务；boot.js 等这个服务可用后调用 uiRenderer.mount(#root)。
 * 页面上的侧边栏和主区域不是在这里直接画的，而是由 root 槽位里的 AppFrame
 * 再调用 renderSlot('sidebar') 和 renderSlot('main') 一步步画出来。
 *
 * 对应 DSH 的 packages/client/ui-renderer：整个应用只有这一个挂载入口。
 */
export const inject = ['slots']

export function apply(ctx) {
  ctx.provide('uiRenderer', {
    /**
     * 把整个页面挂载到指定容器里。
     * @param {HTMLElement} container 页面容器，对应 index.html 里的 #root
     */
    mount(container) {
      // 调用 renderSlot('root', {}) 取得 root 槽位渲染出的 DOM。
      // root 槽位里注册的是 ui-layout 的 AppFrame；
      // replaceChildren 会先清空 #root 里的启动文字，再放入渲染结果。
      container.replaceChildren(ctx.get('slots').renderSlot('root', {}))
    },
  })
}
