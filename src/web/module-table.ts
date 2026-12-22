/**
 * 迷你版浏览器模块表（对应 DSH packages/client/modules 的 ClientModuleSystem）。
 *
 * 真实 DSH 不把 React 等共享库重复塞进每个插件 bundle，而是：
 *   1. 每个插件的 bundle 执行时调用 window.__ModuleLoader__.load({ id, factory, provides })
 *      把自己的闭包工厂登记到模块表里；
 *   2. 插件代码里的 import React from 'react' 被构建工具改写成 require("react")；
 *   3. 运行时传给 factory 的 require 会先查 provides 注册的共享模块，再查已登记的插件 bundle；
 *   4. 某个提供了模块的包（例如 ui-react）可以把 react、react-dom/client 等放进模块表，
 *      所有插件拿到的都是同一份 React。
 *
 * 这个文件就是 mini 版的模块表实现，接口特意做得像 DSH：
 *   load(registration)  登记一个 bundle 工厂
 *   import(id)          执行某个 bundle 的工厂，拿到它的 exports（只执行一次）
 */

export type RequireFn = (specifier: string) => unknown

export interface ModuleRegistration {
  /** 插件/模块 id，例如 'ui-slots'、'ui-react' */
  id: string
  /** 打包工具生成的闭包工厂：参数 require 用来取外部依赖 */
  factory: (require: RequireFn) => Record<string, unknown>
  /** 这个 bundle 向共享模块表提供的模块，例如 { react: (require) => require('ui-react').react } */
  provides?: Record<string, (require: RequireFn) => unknown>
}

export interface BrowserModuleTable {
  load(registration: ModuleRegistration): void
  import(id: string): Record<string, unknown>
  has(id: string): boolean
}

/** 创建一份模块表。整个浏览器页面只需要一份，挂在 window.__ModuleLoader__ 上 */
export function createBrowserModuleTable(): BrowserModuleTable {
  // 所有已登记的 bundle：id → 登记信息
  const registrations = new Map<string, ModuleRegistration>()
  // 已经执行过的 bundle exports：id → exports（保证每个 bundle 的 factory 只执行一次）
  const exportsCache = new Map<string, Record<string, unknown>>()
  // 共享模块表：模块名（'react'）→ 提供它的回调
  const provided = new Map<string, { ownerId: string; resolve: (require: RequireFn) => unknown }>()
  // 提供出来的共享模块也缓存：模块名 → 模块 exports（保证所有插件拿到同一份 React）
  const providedCache = new Map<string, unknown>()

  /** 登记一个 bundle 工厂。bundle 脚本执行 window.__ModuleLoader__.load(...) 时调用 */
  function load(registration: ModuleRegistration): void {
    if (registrations.has(registration.id)) {
      throw new Error(`__ModuleLoader__.load: 模块 "${registration.id}" 已经注册过了`)
    }
    registrations.set(registration.id, registration)

    // 如果这个 bundle 声明了 provides，就把它提供的模块名写进共享模块表
    for (const [specifier, resolve] of Object.entries(registration.provides ?? {})) {
      const existing = provided.get(specifier)
      if (existing) {
        throw new Error(
          `__ModuleLoader__.load: "${registration.id}" 不能提供 "${specifier}"，`
          + `因为它已经由 "${existing.ownerId}" 提供了`,
        )
      }
      provided.set(specifier, { ownerId: registration.id, resolve })
    }
  }

  /**
   * 执行某个 bundle 的 factory，返回它的 exports。
   * 第一次调用时执行工厂，之后直接返回缓存，保证模块只执行一次。
   */
  function importModule(id: string): Record<string, unknown> {
    const cached = exportsCache.get(id)
    if (cached) return cached

    const registration = registrations.get(id)
    if (!registration) {
      throw new Error(`模块 "${id}" 还没有加载：请先加载对应的 /plugins/${id}/client.js`)
    }

    // 给这个 bundle 的 require：只允许取共享模块表里的模块和已登记的其它 bundle
    const exports = registration.factory(requireFrom(id))
    exportsCache.set(id, exports)
    return exports
  }

  /**
   * 生成传给某个 bundle 的 require 函数。
   * 先查共享模块表（react 等），再查已登记的 bundle；都没有就报错，
   * 错误信息和真实 DSH 的 "missed the module table" 类似，方便排查。
   */
  function requireFrom(fromId: string): RequireFn {
    return (specifier: string) => {
      // 1. 共享模块表：例如 react、react-dom/client、react/jsx-runtime
      const provider = provided.get(specifier)
      if (provider) {
        if (providedCache.has(specifier)) return providedCache.get(specifier)
        // 提供者也是一个 bundle，它拿到的 require 用提供者自己的 id 生成
        const value = provider.resolve(requireFrom(provider.ownerId))
        providedCache.set(specifier, value)
        return value
      }

      // 2. 其它插件的 bundle：mini 里暂时不需要互相 require，但保留这条规则
      if (registrations.has(specifier)) {
        return importModule(specifier)
      }

      throw new Error(
        `require("${specifier}") missed the module table — `
        + `没有插件提供它，也没有同名 bundle（来自 ${fromId}）`,
      )
    }
  }

  return {
    load,
    import: importModule,
    has: (id: string) => registrations.has(id),
  }
}
