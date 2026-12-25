/**
 * ui-react：提供共享 React 的浏览器插件（对应真实 DSH 的 packages/client/ui-react）。
 *
 * 真实 DSH 里它会把 react、react-dom/client、react/jsx-runtime 放进运行时模块表；
 * dsh-mini 还没有模块表，先用最简方式：
 *   1. Vite 把 React 打包成固定文件 /assets/react.js
 *   2. 这个插件 import 它
 *   3. 通过 ctx.provide('react', ...) 提供给其他插件
 *
 * 其他插件以后可以这样拿到同一份 React：
 *   export const inject = ['react']
 *   const { React, ReactDOMClient } = ctx.get('react')
 *
 * 整页只共用这一份 React，避免出现两份 React 导致 Hooks 报错。
 *
 * 这个插件使用 TypeScript（src/client/index.ts）编写，由 tsdown 去掉类型后输出 lib/client.js。
 */
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'
import type { PluginContext } from '../../../../util/plugin-types/src/index.js'

// 不需要等待其他服务，浏览器加载本插件后马上执行 apply
export const inject = []

export function apply(ctx: PluginContext) {
  // 把三个入口放进同一个服务对象里，以后其他插件按需取用
  ctx.provide('react', { React, ReactDOMClient, JsxRuntime })

  console.log(`[ui-react] 已提供共享 React ${React.version}`)
}
