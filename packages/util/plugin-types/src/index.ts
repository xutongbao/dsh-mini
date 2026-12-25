/**
 * 浏览器端插件的公共 TypeScript 类型。
 *
 * 这些类型只在编写代码和运行 pnpm run typecheck 时使用，
 * tsdown 构建插件时会把类型全部去掉，不会出现在浏览器加载的 lib/client.js 里。
 *
 * 迷你 Cordis 和槽位系统的实现也都是 TypeScript（vendor/cordis/src/index.ts、packages/client/ui-slots/src/client/store.ts），
 * 这里集中描述插件实际会用到的服务接口，方便插件代码获得类型检查。
 */
import type * as ReactModule from 'react'
import type * as ReactDOMClientModule from 'react-dom/client'

/** ui-react 插件提供的服务 */
export interface ReactService {
  React: typeof ReactModule
  ReactDOMClient: typeof ReactDOMClientModule
  JsxRuntime: unknown
}

/** 槽位类型，对应 store.ts 里的三种槽位 */
export type SlotKind = 'single' | 'list' | 'keyed'

/** slots.register 的 options 参数 */
export interface SlotRegisterOptions {
  /** 要注册到哪个槽位，例如 'main'、'sidebar.panellist' */
  name: string
  /** keyed 槽位按 key 匹配，例如 main 按面板 id 选择页面 */
  key?: string
  /** 注册项编号，例如侧边栏入口的 id */
  id?: string
  /** list 槽位按 order 从小到大排序 */
  order?: number
  /** list 槽位显示的文字 */
  label?: string
}

/** 槽位里保存的一项：options 是注册信息，component 是 React 组件函数（入口信息项为 null） */
export interface SlotEntry {
  options: SlotRegisterOptions
  component: unknown
}

/** ui-layout 插件提供的外框服务 */
export interface LayoutService {
  /** 当前选中的面板 id；null 表示显示默认的 conversation 页面 */
  readonly activePanelId: string | null
  /** 切换主区域显示的面板，传 null 回到默认对话页 */
  selectPanel(id: string | null): void
  /** 订阅面板切换，返回取消订阅函数 */
  subscribe(fn: () => void): () => void
}

/** boot.ts 提供的插件启停服务里的一行插件信息 */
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

/** ui-slots 插件提供的槽位服务 */
export interface SlotsService {
  /** 声明槽位；同一个槽位只能声明一次 */
  declare(name: string, kind: SlotKind): void
  /** 等槽位声明后执行 fn，并返回取消函数 */
  inject(name: string, fn: () => (() => void) | void): () => void
  /** 往已声明的槽位里注册一项，返回注销函数 */
  register(options: SlotRegisterOptions, component?: unknown): () => void
  /** 读取槽位里的全部注册项（返回复制后的数组） */
  entriesOfSlot(name: string): SlotEntry[]
  /** 订阅槽位变化，返回取消订阅函数 */
  subscribe(name: string, listener: () => void): () => void
  /** 渲染槽位里的 React 组件，返回 React 元素 */
  renderSlot(name: string, props?: Record<string, unknown>, opts?: { entryKey?: string }): ReactModule.ReactNode
}

/** 每个浏览器插件 apply(ctx) 收到的插件上下文 */
export interface PluginContext {
  get(name: 'slots'): SlotsService
  get(name: 'react'): ReactService
  get(name: 'appRuntime'): AppRuntimeService
  get(name: 'layout'): LayoutService
  get(name: 'pluginControl'): PluginControlService
  get(name: string): unknown
  provide(name: string, value: unknown): void
  inject(deps: string[], fn: (ctx: PluginContext) => void): () => void
  effect<T extends (() => void) | void>(fn: () => T, label?: string): T
}
