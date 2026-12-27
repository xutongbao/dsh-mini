/**
 * ui-plugin-manager：一个全局面板入口示例，同时演示怎么停用/启用插件。
 *
 * 一个面板插件通常要注册两次，而且编号要一致：
 *   1. main 槽位：key='plugins'，带上页面组件 PluginManagerPage
 *      → 点击左侧入口后，主区域显示这个页面
 *   2. sidebar.panellist 槽位：id='plugins'，order=0，label='插件'
 *      → 左侧导航栏出现「插件」按钮
 *
 * 页面使用 useState 保存插件列表，页面组件直接注册到槽位，由槽位系统交给 React 渲染。
 * 源码使用 TypeScript + JSX（src/client/index.tsx），由 tsdown 去掉类型并转换 JSX 成 lib/client.js。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：引入 react、slots 服务的模块增强（pluginControl 的类型由下面 web/services 那行一并带进来）
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type {} from '@dsh-mini/dsh-client-ui-slots/client'
import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'

// 需要 slots 服务（注册页面和入口）、pluginControl 服务（启停插件）和 react 服务
export const inject = ['slots', 'pluginControl', 'react']

// 统一编号：main 的 key 和侧边栏入口的 id 都必须用这个值，否则点击时会报错
export const PANEL_ID = 'plugins'

export function apply(ctx: PluginScope) {
  const slots = ctx.get('slots')
  const pluginControl = ctx.get('pluginControl')
  // 从 ui-react 提供的服务里取出共享 React（JSX 也会转成 React.createElement）
  const { React } = ctx.get('react')

  /** 只读取允许用户停用/启用的插件，基础插件不显示在列表里 */
  function readToggleablePlugins() {
    return pluginControl.list().filter((p) => p.toggleable)
  }

  /**
   * 插件管理页的 React 组件。
   *
   * useState 的用法：
   *   const [plugins, setPlugins] = React.useState(初始值)
   *   - plugins：当前状态值（这里是插件数组）
   *   - setPlugins：更新状态的函数；调用后会触发 React 重新执行本组件，画出新界面
   *
   * 这里用函数作为初始值：readToggleablePlugins
   * 只在组件第一次渲染时执行一次，读取当前插件列表。
   */
  function PluginManagerPage() {
    const [plugins, setPlugins] = React.useState(readToggleablePlugins)

    /** 点击停用/启用后，重新读取插件列表并更新状态，让 React 重新渲染 */
    function refresh() {
      setPlugins(readToggleablePlugins())
    }

    /** 切换某个插件的运行状态 */
    async function togglePlugin(plugin: PluginInfo) {
      if (plugin.active) {
        // 停用：调用插件的 dispose()，执行它用 ctx.effect 保存的所有清理函数
        pluginControl.disable(plugin.id)
      } else {
        // 启用：重新启动插件（文件已经缓存，但 apply 会重新执行一遍）
        await pluginControl.enable(plugin.id)
      }
      // 操作完成后更新状态，状态文字和按钮文字会自动刷新
      refresh()
    }

    return (
      <div className="page">
        <h1>2插件管理</h1>
        <p>这个页面和左侧入口，都是 ui-plugin-manager 自己注册到槽位里的。</p>
        <p>看 packages/client/ui-plugin-manager/src/client/index.tsx，只有两次 slots.register。</p>
        <h2>插件启停（观察 ctx.effect 清理）</h2>
        <p>停用「我的演示a」：侧边栏入口消失、心跳定时器停止、Console 打印清理日志；再启用会重新注册。</p>
        {/* 插件列表：plugins 状态变化时，React 会自动重新生成下面的每一行 */}
        <div className="plugin-list">
          {plugins.map((plugin) => (
            // key 是 React 用来区分列表每一项的编号，数据变化时能准确更新对应的一行
            <div className="plugin-item" key={plugin.id}>
              <span className="plugin-id">{plugin.id}</span>
              <span className="plugin-status">{plugin.active ? '运行中' : '已停用'}</span>
              <button className="toggle-button" onClick={() => togglePlugin(plugin)}>
                {plugin.active ? '停用' : '启用'}
              </button>
            </div>
          ))}
        </div>
      </div>
    )
  }

  // 注册主区域页面：key 用 PANEL_ID；slots.inject 会等 main 槽位声明后再注册
  // 用 ctx.effect 包住后，插件被停用或热替换时，旧的页面注册会自动注销
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, PluginManagerPage)),
    'ui-plugin-manager: 注册 main 页面',
  )

  // 注册侧边栏入口：id 用同一个 PANEL_ID，不传组件函数（只保存 id/order/label 这些信息）
  // order: 0 表示排在入口列表的最前面
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 0, label: '插件',
    })),
    'ui-plugin-manager: 注册侧边栏入口',
  )
}
