/**
 * ui-demo-panel：最小示例，复制它就能新增一个全局面板入口。
 * 关键：main 的 key 和 sidebar.panellist 的 id 必须是同一个 PANEL_ID。
 *
 * 新增一个面板只需要三步：
 *   1. 定一个 PANEL_ID（例如 'demo'）
 *   2. 往 main 槽位注册 React 页面组件（key = PANEL_ID）
 *   3. 往 sidebar.panellist 槽位保存入口信息（id = PANEL_ID，order 决定显示顺序）
 *
 * 这个插件使用 TypeScript + JSX（src/client/index.tsx）编写。
 * 浏览器不认识 TypeScript 和 JSX，所以需要先执行 pnpm run build:plugins，
 * 由 tsdown 去掉类型、把 JSX 转成普通 JS，
 * 输出 lib/client.js；package.json 里的 entry 也指向 lib/client.js。
 *
 * TypeScript 类型只在编写代码和运行 pnpm run typecheck 时使用，
 * 构建后的 lib/client.js 里不会保留类型。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：引入 react、slots 服务的模块增强，让 ctx.get(...) 自动得到对应类型
import type {} from '@dsh-mini/dsh-client-ui-react/client'
import type {} from '@dsh-mini/dsh-client-ui-slots/client'

// 需要 slots 服务（注册页面和入口）和 react 服务（由 ui-react 提供）
export const inject = ['slots', 'react']

// 面板编号：同时作为 main 的 key 和 sidebar.panellist 的 id
export const PANEL_ID = 'demo'

export function apply(ctx: PluginScope) {
  const slots = ctx.get('slots')
  // 从 ui-react 提供的 react 服务里取出共享 React
  // 下面 JSX 会被 tsdown 转换成 React.createElement(...)，所以需要这个 React 变量
  const { React } = ctx.get('react')

  /**
   * 页面 React 组件：直接使用 JSX 写元素。
   *
   * 构建后大约会变成：
   *   React.createElement('div', { className: 'page' }, ...)
   */
  function DemoPage() {
    return (
      <div className="page">
        <h1>3这是我自己的面板</h1>
        <p>改改这个文件保存再刷新，看看效果。</p>
        <p>这个页面由 TSX 编写，经 tsdown 去掉类型并转换 JSX 后交给 React 槽位渲染。</p>
      </div>
    )
  }

  // 使用 ctx.effect 包住槽位注册，插件停用时自动注销页面和侧边栏入口。
  // 这里的执行过程：
  //   1. slots.inject 等对应槽位被声明；已经声明就立刻执行传进去的函数
  //   2. 里面的 slots.register(...) 返回一个「注销函数」，用来把注册项删掉
  //   3. slots.inject 把这个注销函数返回出来
  //   4. ctx.effect 把返回的函数保存到本插件自己的清理列表里
  // 插件停用时，ctx.effect 保存的函数会被调用，页面和入口就从槽位里删掉了。

  // 注册 1：main 槽位页面（带页面组件 DemoPage）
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
