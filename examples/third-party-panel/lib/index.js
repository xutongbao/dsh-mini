// 第三方插件的 Host 半边（构建产物）。
// Loader 会 import 这个文件并调用 apply()；它必须导出 apply 函数。
// 这个示例只有浏览器界面，所以 Host 这边什么都不做，和内置的 ui-* 插件一样导出空 apply。
export const inject = []

export function apply() {}
