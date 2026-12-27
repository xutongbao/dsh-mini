/**
 * 浏览器启动内核 boot.ts 提供的两个服务的类型：pluginControl 和 appRuntime。
 *
 * 参考 DSH 的做法：谁提供服务，谁在自己的包里声明服务类型，并用模块增强
 * 把服务挂到 Cordis 的 ServiceMap 上；其他插件 import type 这个文件后，
 * ctx.get('pluginControl') / ctx.get('appRuntime') 就有正确类型。
 *
 * 这个文件没有运行时代码，只导出类型并在类型层面增强 @dsh-mini/cordis。
 */
import type {} from '@dsh-mini/cordis'

/** 插件启停服务里的一行插件信息 */
export interface PluginInfo {
  id: string
  name: string
  active: boolean
  toggleable: boolean
}

/** boot.ts 提供的插件启停服务 */
export interface PluginControlService {
  /** 列出所有浏览器插件及其运行状态 */
  list(): PluginInfo[]
  /** 停用某个正在运行的插件 */
  disable(id: string): void
  /** 启用某个已停用的插件 */
  enable(id: string): Promise<void>
}

/** boot.ts 提供的运行时服务：给 client-hmr 浏览器半边触发热替换用 */
export interface AppRuntimeService {
  /** 把一次插件热替换任务排进 boot.ts 的队列 */
  reloadPlugin(id: string, rev: string): void
}

// 模块增强：把 boot.ts 提供的两个服务登记到迷你 Cordis 的 ServiceMap
declare module '@dsh-mini/cordis' {
  interface ServiceMap {
    pluginControl: PluginControlService
    appRuntime: AppRuntimeService
  }
}
