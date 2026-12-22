/**
 * ui-react：向浏览器模块表提供 React、React DOM 和 JSX 运行时（对应 DSH 的
 * packages/client/ui-react）。
 *
 * 真实 DSH 的插件 bundle 里不会各自打包一份 React，而是把 react、react-dom/client、
 * react/jsx-runtime 这些 import 保留成 require("react")，等运行时再从共享模块表里取。
 * 所有插件拿到的是同一个 React 实例。
 *
 * 这个插件的 bundle 是唯一打包 React 本体的插件：
 *   - 它导出 react / reactDom / reactDomClient / jsxRuntime 四个模块对象；
 *   - 构建它的 tsdown 包装代码会在注册时附带 provides：
 *       { 'react': (require) => require('ui-react').react, ... }
 *   - boot.ts 先加载 dsh.client.immediately 为 true 的插件（也就是它），
 *     之后其他插件 require('react') 就能从模块表里取到这一份 React。
 *
 * 注意：它自己的 apply 是空的，只是一个把模块放进共享表的插件行；
 * 页面上的界面仍然由 ui-renderer 等插件负责。
 */
import * as React from 'react'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as JsxRuntime from 'react/jsx-runtime'

// 这四个导出会被 provides 映射成模块表里的模块 id
export const react = React
export const reactDom = ReactDOM
export const reactDomClient = ReactDOMClient
export const jsxRuntime = JsxRuntime

// 不需要任何服务
export const inject: string[] = []

// 空函数：这个插件只负责提供模块，不注册界面
export function apply(): void {}
