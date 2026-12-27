/**
 * ui-plugin-manager 的 Host 半边入口：这个插件只有浏览器半边，Host 端不做事。
 *
 * 和 DSH 的 packages/client/ui-plugin-manager/src/index.ts 一样导出空的 apply：
 * 迷你 Loader 按包名加载每个插件包，并把 package.json 记录到 loader.entries()；
 * client-modules 再从那里读取 dsh.client，生成浏览器插件名单。
 */
export function apply(): void {}
