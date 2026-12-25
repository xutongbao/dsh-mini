/**
 * ui-renderer：负责把页面真正挂载到 React 根上的插件。
 * 它只做一件事：把 root 槽位里的组件用 React 渲染到 #root 容器里。
 *
 * 它提供 uiRenderer 服务；boot.ts 等这个服务可用后调用 uiRenderer.mount(#root)。
 * 页面上的侧边栏和主区域不是在这里直接画的，而是由 root 槽位里的 AppFrame
 * 再用 renderSlot('sidebar') 和 renderSlot('main') 返回 React 元素，交给 React 继续渲染。
 *
 * 对应 DSH 的 packages/client/ui-renderer：整个应用只有这一个挂载入口。
 *
 * 使用 ReactDOMClient.createRoot(container).render(...) 把 root 槽位的组件挂载到容器；
 * 源码使用 TypeScript + JSX（src/client/index.tsx），由 tsdown 去掉类型并转换 JSX 成 lib/client.js。
 */
import type { PluginContext } from '../../../../util/plugin-types/src/index.ts'

export const inject = ['slots', 'react']

export function apply(ctx: PluginContext) {
  const slots = ctx.get('slots')
  // 由 ui-react 插件提供的共享 React 和 ReactDOMClient
  const { React, ReactDOMClient } = ctx.get('react')

  // 这个 React 组件只做一件事：读取并返回 root 槽位的 React 元素
  function RootView() {
    return slots.renderSlot('root', {})
  }

  ctx.provide('uiRenderer', {
    /**
     * 把整个页面挂载到指定容器里。
     * @param container 页面容器，对应 index.html 里的 #root
     */
    mount(container: HTMLElement) {
      // 先清空 #root 里的启动文字，再创建 React 根并渲染 RootView
      container.replaceChildren()
      const root = ReactDOMClient.createRoot(container)
      // RootView 返回 root 槽位里的组件（也就是 ui-layout 的 AppFrame）
      root.render(<RootView />)
    },
  })
}
