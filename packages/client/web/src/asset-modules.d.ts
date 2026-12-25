/**
 * 浏览器路径模块的类型声明。
 *
 * 有些插件在源码里 import 的是浏览器运行时地址（以 / 开头），
 * 例如：
 *   import ... from '/shared/store.js' → 浏览器实际请求 http://127.0.0.1:3100/shared/store.js
 *       （Host 读取 packages/client/ui-slots/lib/store.js，源码是 src/client/store.ts）
 *   import ... from '/assets/react.js' → 浏览器实际请求 http://127.0.0.1:3100/assets/react.js
 *       （Host 读取 apps/web/dist/assets/react.js，源码是 packages/client/ui-react/src/react-entry.ts）
 * 这些地址都不对应磁盘上的 /shared、/assets 目录，而是 Host 的 HTTP 路由。
 * TypeScript 不能把这种地址当成磁盘路径去查找，所以在这里声明模块长什么样，
 * 让 npm run typecheck 通过。这些声明只在类型检查时使用，构建时会被删掉，不进入浏览器代码。
 */

declare module '*/assets/react.js' {
  export const React: typeof import('react')
  export const ReactDOMClient: typeof import('react-dom/client')
  export const JsxRuntime: unknown
}

declare module '*/shared/store.js' {
  import type { SlotsService } from '../../../util/plugin-types/src/index.ts'
  export function createSlotRegistry(React: unknown): SlotsService
}
