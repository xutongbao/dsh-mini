/**
 * ui-demo-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 *
 * 新增一个面板只需要三步：
 *   1. 定一个 PANEL_ID（例如 'demo'）
 *   2. 往 main 槽位注册页面函数（key = PANEL_ID）
 *   3. 往 sidebar.panellist 槽位保存入口信息（id = PANEL_ID，order 决定显示顺序）
 *
 * 第 2 批：这个最小面板先改成 React 组件，其他面板仍保持原生 DOM。
 * 因为现在槽位系统还只认识“返回 DOM 元素的函数”，
 * 所以这里用一个临时桥接：先准备一个空 div，把 React 渲染进去，再把 div 返回给槽位。
 */

// 需要 slots 服务（注册页面和入口）和 react 服务（第 1 批由 ui-react 提供）
export const inject = ['slots', 'react']

// 面板编号：同时作为 main 的 key 和 sidebar.panellist 的 id
export const PANEL_ID = 'demo'

export function apply(ctx) {
  const slots = ctx.get('slots')
  // 从 ui-react 提供的 react 服务里取出共享 React
  const { React, ReactDOMClient } = ctx.get('react')

  /**
   * 真正的 React 组件：用 React.createElement 创建元素。
   *
   * 目前插件 client.js 没有经过构建，浏览器不认识 JSX（<div>...</div>），
   * 所以先用 React.createElement 的写法。以后加 JSX 构建时可以换成 JSX。
   */
  function DemoContent() {
    return React.createElement(
      'div',
      { className: 'page' },
      React.createElement('h1', {}, '3这是我自己的面板'),
      React.createElement('p', {}, '改改这个文件保存再刷新，看看效果。'),
      React.createElement('p', {}, '这个页面已经由 React 渲染，其他页面暂时还是原生 DOM。'),
    )
  }

  /**
   * 槽位页面函数：slots 期望它返回一个 DOM 元素。
   *
   * 临时桥接步骤：
   *   1. 创建一个普通 div 作为挂载容器
   *   2. 用 ReactDOMClient.createRoot 创建 React 根
   *   3. root.render(...) 把 DemoContent 画到容器里
   *   4. 把容器返回给槽位系统，让它像普通 DOM 一样放进主区域
   *
   * 以后第 4 批把槽位系统本身改成 React 渲染后，这个桥接就可以删掉。
   */
  function DemoPage() {
    const container = document.createElement('div')
    const root = ReactDOMClient.createRoot(container)
    root.render(React.createElement(DemoContent))
    return container
  }

  // 使用 ctx.effect 包住槽位注册，插件停用时自动注销页面和侧边栏入口。
  // 这里的执行过程：
  //   1. slots.inject 等对应槽位被声明；已经声明就立刻执行传进去的函数
  //   2. 里面的 slots.register(...) 返回一个「注销函数」，用来把注册项删掉
  //   3. slots.inject 把这个注销函数返回出来
  //   4. ctx.effect 把返回的函数保存到本插件自己的清理列表里
  // 插件停用时，ctx.effect 保存的函数会被调用，页面和入口就从槽位里删掉了。

  // 注册 1：main 槽位页面（带页面函数 DemoPage）
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, DemoPage)),
    'ui-demo-panel: 注册 main 页面',
  )

  // 注册 2：sidebar.panellist 槽位入口（只保存 id / order / label 这些信息）
  // order: 10 表示排在 order:0 的「插件」之后；数字越小越靠前
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 10, label: '我的演示',
    })),
    'ui-demo-panel: 注册侧边栏入口',
  )
}
