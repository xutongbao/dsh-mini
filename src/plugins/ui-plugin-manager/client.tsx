/**
 * ui-plugin-manager：一个全局面板入口示例，同时演示怎么停用/启用插件。
 *
 * 一个面板插件通常要注册两次，而且编号要一致：
 *   1. main 槽位：key='plugins'，带上 React 组件 PluginManagerPage
 *      → 点击左侧入口后，主区域显示这个页面
 *   2. sidebar.panellist 槽位：id='plugins'，order=0，label='插件'
 *      → 左侧导航栏出现「插件」按钮
 *
 * 这个页面还会使用 pluginControl 服务，列出允许启停的插件（plugin.json 里写了 mini.toggleable），
 * 点按钮就能真实地停用/启用它们，方便观察 ctx.effect 保存的清理函数是怎么执行的。
 */
import { useState } from 'react'
import type { PluginScope } from '../../shared/context'
import type { SlotRegistry } from '../../shared/slots'

/** boot.ts 提供的插件启停服务 */
interface PluginControlService {
  list(): { id: string; name: string; active: boolean; toggleable: boolean }[]
  disable(id: string): void
  enable(id: string): Promise<void>
}

// 需要 slots 服务（注册页面和入口）和 boot.ts 提供的插件启停服务
export const inject: string[] = ['slots', 'pluginControl']

// 统一编号：main 的 key 和侧边栏入口的 id 都必须用这个值，否则点击时会报错
export const PANEL_ID = 'plugins'

export function apply(ctx: PluginScope): void {
  const slots = ctx.get<SlotRegistry>('slots')
  const pluginControl = ctx.get<PluginControlService>('pluginControl')

  /**
   * 插件管理页：一个 React 函数组件，用 JSX 描述页面。
   * 切换到该面板时，SlotOutlet 会把 <PluginManagerPage /> 交给 React 渲染。
   */
  function PluginManagerPage() {
    // useState：把可启停插件列表保存为 React 状态。
    // 传进去的函数只在组件第一次渲染时执行一次，用来读取初始列表。
    const [plugins, setPlugins] = useState(() =>
      pluginControl.list().filter((plugin) => plugin.toggleable),
    )

    /** 点击按钮时：先停用或启用插件，再更新列表状态，React 会自动重画这一页 */
    async function toggle(plugin: { id: string; active: boolean }): Promise<void> {
      if (plugin.active) {
        // 停用：调用插件的 dispose()，执行它用 ctx.effect 保存的所有清理函数
        pluginControl.disable(plugin.id)
      } else {
        // 启用：重新启动插件（bundle 已经加载过，但 apply 会重新执行一遍）
        await pluginControl.enable(plugin.id)
      }
      // setPlugins 传入新的列表数组：React 发现状态变了，就会重新执行 PluginManagerPage，
      // 状态文字和按钮文字随之更新
      setPlugins(pluginControl.list().filter((item) => item.toggleable))
    }

    return (
      <div className="page">
        <h1>2插件管理</h1>
        <p>这个页面和左侧入口，都是 ui-plugin-manager 自己注册到槽位里的。</p>
        <p>看 src/plugins/ui-plugin-manager/client.tsx，只有两次 slots.register。</p>
        <h2>插件启停（观察 ctx.effect 清理）</h2>
        <p>停用「我的演示a」：侧边栏入口消失、心跳定时器停止、Console 打印清理日志；再启用会重新注册。</p>

        {/* 插件列表：用 plugins.map 生成一组 React 元素 */}
        <div className="plugin-list">
          {plugins.map((plugin) => (
            <div key={plugin.id} className="plugin-item">
              <span className="plugin-id">{plugin.id}</span>
              <span className="plugin-status">{plugin.active ? '运行中' : '已停用'}</span>
              <button className="toggle-button" onClick={() => toggle(plugin)}>
                {plugin.active ? '停用' : '启用'}
              </button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  // 注册主区域页面：key 用 PANEL_ID；slots.inject 会等 main 槽位声明后再注册
  slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage))

  // 注册侧边栏入口：id 用同一个 PANEL_ID，不传组件（只保存 id/order/label 这些信息）
  // order: 0 表示排在入口列表的最前面
  slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: '插件',
  }))
}
