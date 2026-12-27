/**
 * 浏览器运行时地址 /shared/store.js 的类型声明。
 *
 * 源码里写的是 `import { createSlotRegistry } from '/shared/store.js'`，
 * 这个地址不是磁盘路径，而是 Host 的 HTTP 路由：
 *   /shared/store.js → packages/client/ui-slots/lib/store.js
 *   （由同目录 src/client/store.ts 经 tsdown 编译而来）
 * TypeScript 不能把这种地址当磁盘文件查找，所以在这里声明模块长什么样。
 * 这些声明只在类型检查时使用，构建时会被删掉，不进入浏览器代码。
 */

declare module '*/shared/store.js' {
  export function createSlotRegistry(React: unknown): import('./store.ts').SlotsService
}
