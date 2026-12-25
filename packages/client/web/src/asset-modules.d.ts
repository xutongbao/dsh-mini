/**
 * 浏览器路径模块的类型声明。
 *
 * 有些插件在源码里 import 的是浏览器运行时地址（以 / 开头），
 * 例如 '/assets/react.js' 和 '/shared/store.js'；
 * TypeScript 不能直接把这种地址当成磁盘路径，所以在这里告诉它模块长什么样。
 * 这些声明只在 npm run typecheck 时使用，构建时会被删掉，不进入浏览器代码。
 */

declare module '*/assets/react.js' {
  export const React: typeof import('react')
  export const ReactDOMClient: typeof import('react-dom/client')
  export const JsxRuntime: unknown
}

declare module '*/shared/store.js' {
  import type { SlotsService } from '../../../util/plugin-types/src/index.js'
  export function createSlotRegistry(React: unknown): SlotsService
}
