/**
 * ui-demo-a-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 *
 * 它同时还是一个"可停用插件"：在「插件管理」页点击停用后，
 * 下面 ctx.effect 保存的所有清理函数都会执行（页面和入口被删掉、心跳停止）。
 *
 * 它的 package.json 里写了 "mini": { "toggleable": true }，
 * 所以 Host 会把它标成可启停，插件管理页才会显示它的「停用 / 启用」按钮。
 *
 * DemoPage 是使用 TypeScript + JSX（src/client/index.tsx）编写的 React 组件，
 * 由 tsdown 去掉类型并转换 JSX 成 lib/client.js 后再交给浏览器。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：引入 react、slots 服务的模块增强，让 ctx.get(...) 自动得到对应类型
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type {} from '@dsh-mini/dsh-client-ui-slots/client'

// 需要 slots 服务（注册页面和入口）和 react 服务
export const inject = ['slots', 'react']

// 面板编号：同时作为 main 的 key 和 sidebar.panellist 的 id
export const PANEL_ID = 'demo-a'

export function apply(ctx: PluginScope) {
  const slots = ctx.get('slots')
  const { React } = ctx.get('react')

  /** 页面 React 组件：返回 JSX 写成的 React 元素，由 ui-renderer 的 React 根渲染 */
  function DemoPage() {
    return (
      <div className="page">
        <h1>4这是我自己的面板</h1>
        <p>改改这个文件保存再刷新，看看效果。</p>
      </div>
    )
  }

  // ── 注册 main 页面 ──────────────────────────────────────────────────
  // ctx.effect 会执行传进去的函数，并把返回的函数保存为「清理函数」；
  // 插件停用时执行清理函数，就能把页面从 main 槽位里删掉
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-a-panel: 注册 main 页面',
  )

  // ── 注册侧边栏入口 ──────────────────────────────────────────────────
  // 注意：这里没有传组件函数，只保存 id / order / label 这些信息，供 ui-sidebar 读取
  // order: 20 表示排在 order:0「插件」和 order:10「我的演示」之后
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: '我的演示a',
    })),
    'ui-demo-a-panel: 注册侧边栏入口',
  )

  // ── 模拟一个持续运行、需要关闭的资源：每 5 秒打印一次的心跳定时器 ────
  // 停用插件时，下面 return 的函数会执行 clearInterval，日志停止就说明清理生效了。
  //
  // 注意：定时器仍然由插件的 ctx.effect 管理，而不是 React 的 useEffect，
  // 因为“停用插件”是插件生命周期，不是 React 组件卸载。
  //
  // 保存清理函数的顺序：main 页面 → 侧边栏入口 → 心跳定时器
  // 停用时执行的顺序相反：心跳定时器 → 侧边栏入口 → main 页面
  let tick = 0
  ctx.effect(() => {
    console.log('[ui-demo-a-panel] 启动心跳定时器（每 5 秒打印一次）')
    const timer = setInterval(() => {
      tick += 1
      console.log(`[ui-demo-a-panel] 心跳 tick ${tick}`)
    }, 5000)

    // return 的函数会被 ctx.effect 保存为清理函数，插件停用时执行
    return () => {
      clearInterval(timer)
      console.log('[ui-demo-a-panel] 已停止心跳定时器')
    }
  }, 'ui-demo-a-panel: 心跳定时器')
}
