/**
 * 浏览器运行时地址 /assets/react.js 的类型声明。
 *
 * 源码里写的是 `import { React } from '/assets/react.js'`，
 * 这个地址不是磁盘路径，而是 Host 的 HTTP 路由：
 *   /assets/react.js → apps/web/dist/assets/react.js
 *   （由 packages/client/ui-react/src/react-entry.ts 经 Vite 打包而来）
 * TypeScript 不能把这种地址当磁盘文件查找，所以在这里声明模块长什么样。
 * 这些声明只在类型检查时使用，构建时会被删掉，不进入浏览器代码。
 */

declare module '*/assets/react.js' {
  export const React: typeof import('react')
  export const ReactDOMClient: typeof import('react-dom/client')
  export const JsxRuntime: unknown
}
