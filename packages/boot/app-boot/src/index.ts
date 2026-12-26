/**
 * app-boot：Host 启动辅助函数（对应 DSH 的 packages/boot/app-boot 精简版）。
 *
 * 这里集中放两件和启动相关、又需要被多个包复用的事：
 *   - packages.ts：按包名通过 Node 模块解析找到插件包目录、还原 Host / 浏览器入口路径
 *   - patch.ts：把多层 YAML 补丁（insert / 按 id 覆盖）应用到插件行列表
 *
 * 依赖方向：
 *   apps/cli（启动 Host）和 packages/client/modules（生成浏览器名单）都依赖本包；
 *   本包不依赖任何工作区包，避免循环依赖。
 */
export * from './packages.ts'
export * from './patch.ts'
