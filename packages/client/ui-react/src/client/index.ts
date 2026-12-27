/**
 * ui-react：提供共享 React 的浏览器插件（对应真实 DSH 的 packages/client/ui-react）。
 *
 * 真实 DSH 里它会把 react、react-dom/client、react/jsx-runtime 放进运行时模块表；
 * dsh-mini 还没有模块表，先用最简方式：
 *   1. Vite 把 React 打包成固定文件 apps/web/dist/assets/react.js
 *   2. 这个插件 import 浏览器运行时地址 '/assets/react.js'
 *   3. 通过 ctx.provide('react', ...) 提供给其他插件
 *
 * ── 为什么 import 写的是 '/assets/react.js'？磁盘上也没有 assets 目录 ──
 *
 * '/assets/react.js' 不是磁盘路径，而是浏览器运行时地址：
 *   - 网页最终地址是 http://127.0.0.1:3100/assets/react.js
 *   - 真实源码是 packages/client/ui-react/src/react-entry.ts
 *   - pnpm run build:web（Vite）会把 react-entry.ts 打包成
 *       apps/web/dist/assets/react.js（固定文件名，不会带 hash）
 *   - 浏览器请求 /assets/react.js 时，host-webserver 从 apps/web/dist/assets 读取它返回
 *   - 所以磁盘上找不到 <项目根>/assets/react.js 也是正常的
 *
 * 为什么要单独打包一份 React：
 *   插件 lib/client.js 里写的是 import ... from '/assets/react.js'，浏览器直接执行；
 *   浏览器不认识 npm 包名 'react'，所以需要 Vite 先把它打成浏览器能加载的固定 URL。
 *
 * 其他插件以后可以这样拿到同一份 React：
 *   export const inject = ['react']
 *   const { React, ReactDOMClient } = ctx.get('react')
 *
 * 整页只共用这一份 React，避免出现两份 React 导致 Hooks 报错。
 *
 * 这个插件使用 TypeScript（src/client/index.ts）编写，由 tsdown 去掉类型后输出 lib/client.js。
 */
// 注意：这是浏览器运行时地址，不是磁盘路径；Host 会把它映射到
// apps/web/dist/assets/react.js（由 packages/client/ui-react/src/react-entry.ts 经 Vite 打包而来）
import { React, ReactDOMClient, JsxRuntime } from '/assets/react.js'
import type { PluginScope } from '@dsh-mini/cordis'
import type * as ReactModule from 'react'
import type * as ReactDOMClientModule from 'react-dom/client'

/** ui-react 提供的 react 服务类型（其他插件从 ctx.get('react') 拿到的就是这个形状） */
export interface ReactService {
  React: typeof ReactModule
  ReactDOMClient: typeof ReactDOMClientModule
  JsxRuntime: unknown
}

// 模块增强：告诉迷你 Cordis，名为 'react' 的服务是 ReactService 类型。
// 其他插件只要 import type {} from '@dsh-mini/dsh-client-ui-react/client'，
// ctx.get('react') 就会自动得到 ReactService 类型（对应 DSH 给 Cordis 的 Context 增加服务属性）。
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    react: ReactService
  }
}

// 不需要等待其他服务，浏览器加载本插件后马上执行 apply
export const inject = []

export function apply(ctx: PluginScope) {
  // 把三个入口放进同一个服务对象里，以后其他插件按需取用；
  // 标注成 ReactService 可以让编译器检查这里的形状和上面声明的服务类型一致
  const service: ReactService = { React, ReactDOMClient, JsxRuntime }
  ctx.provide('react', service)

  console.log(`[ui-react] 已提供共享 React ${React.version}`)
}
