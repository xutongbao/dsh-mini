/**
 * ui-renderer：负责把页面真正挂载到 DOM 上的插件（对应 DSH 的 packages/client/ui-renderer）。
 * 它只做一件事：用 React 19 的 createRoot 把 root 槽位里的组件渲染到 #root 容器里。
 *
 * 它提供 uiRenderer 服务；boot.ts 等这个服务可用后调用 uiRenderer.mount(#root)。
 * 页面上的侧边栏和主区域不是在这里直接写的，而是由 root 槽位里的 AppFrame
 * 再调用 renderSlot('sidebar') 和 renderSlot('main')，一层层把 React 元素组合出来。
 *
 * 整个应用只有这一个 React 根节点，也只有一个挂载入口。
 */
import { createRoot } from 'react-dom/client'
import type { PluginScope } from '../../shared/context'
import type { SlotRegistry } from '../../shared/slots'

// 需要 slots 服务：mount 时要调用 renderSlot('root') 取得根组件的 React 元素
export const inject: string[] = ['slots']

export function apply(ctx: PluginScope): void {
  ctx.provide('uiRenderer', {
    /**
     * 把整个页面挂载到指定容器里。
     * @param container 页面容器，对应 index.html 里的 #root
     */
    mount(container: HTMLElement): void {
      const slots = ctx.get<SlotRegistry>('slots')

      // index.html 里的 #root 一开始放着「正在启动…」的文字。
      // createRoot 接管容器前先清空，避免残留旧 DOM。
      container.replaceChildren()

      // 创建 React 根节点。之后 React 负责管理 #root 里的所有 DOM。
      const root = createRoot(container)

      // renderSlot('root') 返回一个 React 元素：
      //   <SlotOutlet name="root" />
      // 它内部会读取 root 槽位里注册的 AppFrame 组件并渲染出来。
      root.render(slots.renderSlot('root', {}))

      // 用 ctx.effect 保存卸载函数：整个上下文销毁（例如 __miniDispose()）时，
      // 让 React 卸载根节点，执行所有组件的 useEffect 清理函数。
      ctx.effect(() => () => root.unmount(), 'ui-renderer: 卸载 React 根节点')
    },
  })
}
