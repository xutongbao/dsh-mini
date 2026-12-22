/**
 * 浏览器插件 bundle 的 tsdown 预设（对应 DSH packages/client/tsdown.client.ts 的简化版）。
 *
 * 真实 DSH 用 tsdown（底层 Rolldown）把每个插件的 TSX 打包成
 * src/plugins/<id>/lib/client.js，并且输出成闭包工厂的形式：
 *
 *   window.__ModuleLoader__.load({
 *     id: 'ui-sidebar',
 *     factory: (require) => {
 *       var module = { exports: {} }
 *       var exports = module.exports
 *       // ...插件代码...
 *       return module.exports
 *     },
 *   })
 *
 * 这样浏览器先执行 bundle 脚本（登记工厂），再由启动内核通过模块表调用
 * factory(require) 拿到插件导出的 inject / apply。
 *
 * React 等共享依赖不打包进普通插件：它们保留成 require("react")，
 * 由 ui-react 插件在运行时放进共享模块表（见 ui-react/client.ts）。
 */
import { existsSync } from 'node:fs'
import type { UserConfig } from 'tsdown'

/** 普通插件不打包、留给共享模块表解析的 React 模块 */
const REACT_MODULES = [
  /^react$/,
  /^react\/jsx-runtime$/,
  /^react-dom$/,
  /^react-dom\/client$/,
]

/** ui-react 插件向共享模块表提供的模块名 → 从它自己的 exports 上取哪个字段 */
const UI_REACT_PROVIDES: Record<string, string> = {
  'react': 'react',
  'react/jsx-runtime': 'jsxRuntime',
  'react-dom': 'reactDom',
  'react-dom/client': 'reactDomClient',
}

/**
 * 为一个插件生成 tsdown 配置。
 * @param id 插件目录名，例如 'ui-sidebar'
 */
export function clientBundle(id: string): UserConfig {
  const tsx = `src/plugins/${id}/client.tsx`
  const ts = `src/plugins/${id}/client.ts`
  const entry = existsSync(tsx) ? tsx : ts

  // ui-react 是唯一打包 React 本体的插件；它在注册时附带 provides，把 React 放进共享模块表
  const isUiReact = id === 'ui-react'
  const providesField = isUiReact
    ? ', provides: { ' + Object.entries(UI_REACT_PROVIDES).map(([specifier, exportName]) =>
        `${JSON.stringify(specifier)}: (require) => require(${JSON.stringify(id)}).${exportName}`,
      ).join(', ') + ' }'
    : ''

  return {
    name: `${id}/client`,
    entry,
    // 产物路径和 DSH 一致：每个插件目录下都有 lib/client.js
    outDir: `src/plugins/${id}/lib`,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    dts: false,
    sourcemap: false,
    minify: false,
    clean: true,
    fixedExtension: false,
    deps: {
      // 普通插件：React 留给模块表；其它依赖和共享源码（如 shared/slots.tsx）打进来
      neverBundle: isUiReact ? [] : REACT_MODULES,
      // ui-react：强制把 React、ReactDOM 打进自己的 bundle
      alwaysBundle: isUiReact ? REACT_MODULES : undefined,
      onlyBundle: false,
    },
    // ui-react 里把 React 的生产构建分支固定下来，避免浏览器里出现 development 警告
    ...isUiReact ? { define: { 'process.env.NODE_ENV': '"production"' } } : {},
    outputOptions: {
      entryFileNames: 'client.js',
      // 这三段合起来就是 closure-factory 包装，和真实 DSH 的产物结构一致
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(id)}, factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: `return module.exports; }${providesField} });`,
    },
  }
}
