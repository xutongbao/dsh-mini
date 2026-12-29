// 第三方插件的浏览器半边（构建产物，直接作为 ES Module 发给浏览器）。
//
// 注意：浏览器端不能写裸包名 import（例如 import React from 'react'），
// 因为浏览器不认识 npm 包名。这里只通过 ctx 服务拿共享 React 和槽位服务。
export const inject = ['slots', 'react']

export const PANEL_ID = 'third-party-demo'

export function apply(ctx) {
  const slots = ctx.get('slots')
  const { React } = ctx.get('react')

  function ThirdPartyPage() {
    return React.createElement(
      'div',
      { className: 'page' },
      React.createElement('h1', null, '第三方插件面板'),
      React.createElement('p', null, '这个面板来自 profiles/web/node_modules 里安装的第三方 npm 包。'),
      React.createElement('p', null, '它的插件行由组合包自带的 cordis.patch.yml 插入，不需要手动修改 profile 的用户补丁。'),
    )
  }

  // 插件停用时，ctx.effect 会调用这里注册的清理函数，把页面和侧边栏入口一起删掉
  ctx.effect(
    () => slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID }, ThirdPartyPage)),
    'third-party-panel: 注册 main 页面',
  )
  ctx.effect(
    () => slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: '第三方插件',
    })),
    'third-party-panel: 注册侧边栏入口',
  )
}
