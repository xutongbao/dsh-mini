/**
 * app-boot：Host 启动辅助函数（对应 DSH 的 packages/boot/app-boot 精简版）。
 *
 * 目前这里集中放和启动相关、又需要被多个包复用的事：
 *   - patch.ts：把多层 YAML 补丁（insert / 按 id 覆盖）应用到插件行列表
 *   - profile.ts：读取 profile 的 package.json 和 dsh.profile.bundles，加载各组合包补丁
 *
 * 按包名加载插件、查找插件包 package.json 的职责已经交给迷你 Loader（@dsh-mini/cordis/loader）。
 *
 * 依赖方向：
 *   apps/cli（启动 Host）依赖本包；
 *   本包不依赖任何工作区包，避免循环依赖。
 */
export * from './patch.ts'
export * from './profile.ts'
