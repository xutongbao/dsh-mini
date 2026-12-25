/**
 * 共享 React 构建入口（只给 Vite 打包用，浏览器不会直接加载这个 .ts 源文件）。
 *
 * Vite 会把这个文件里 import 的 react、react-dom/client、react/jsx-runtime
 * 打包成 apps/web/dist/assets/react.js，并且使用固定文件名。
 *
 * 为什么要单独打包一份 React：
 *   插件 lib/client.js 是 host-webserver 原样返回的普通 JS，浏览器直接加载；
 *   浏览器不认识 `import React from 'react'` 这种 npm 包名。
 *   所以先由 Vite 把 React 打包成固定地址 /assets/react.js，
 *   再让 ui-react 插件加载它，并作为共享服务提供给其他插件。
 */
import * as React from 'react'
import * as ReactDOMClient from 'react-dom/client'
import * as JsxRuntime from 'react/jsx-runtime'

// 三个入口都导出：
//   React          —— 组件、createElement、Hooks 等
//   ReactDOMClient —— createRoot，用来把 React 组件挂到页面元素上
//   JsxRuntime     —— 以后使用 JSX 时生成的运行时函数
export { React, ReactDOMClient, JsxRuntime }
