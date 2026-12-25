/**
 * tsdown 构建配置：把插件包里的浏览器半边转换成 lib/client.js。
 *
 * 目录结构对齐 DSH：每个插件是一个包，包目录下：
 *   - src/client/index.tsx / index.ts：浏览器半边源码（对应 DSH 各包的 src/client/index.ts）
 *   - lib/client.js：构建产物（入口由 package.json 的 exports["./client"] 指向）
 *
 * 浏览器插件源码使用 TypeScript 和 JSX，而浏览器不认识 TypeScript 和 JSX。
 * 所以这里用 tsdown（基于 Rolldown）做语法转换。
 *
 * 用法：
 *   tsdown          # 构建一次后退出（npm run build:plugins）
 *   tsdown --watch  # 监听变化，保存后自动重新生成（npm run watch:plugins）
 *
 * 注意：
 *   - 只做 TS/JSX -> JS 的语法转换；类型检查由 npm run typecheck 负责
 *   - unbundle: true 表示不打包依赖，保留 import 语句原样
 *   - /assets/* 和 /shared/* 是浏览器运行时地址，标记为外部依赖，不参与解析
 *   - 监听模式下新增插件目录需要重启一次监听
 *
 * 转换后 client-modules 扫描 package.json 的 exports["./client"]，
 * 把这个路径交给 host-webserver 读取。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'

// 插件包所在目录，对应 DSH 的 packages/client 和 packages/host
const packageRoots = [
  join(import.meta.dirname, 'packages/client'),
  join(import.meta.dirname, 'packages/host'),
]
// 一个插件包里只取第一个存在的浏览器半边入口
const SOURCE_FILES = ['src/client/index.tsx', 'src/client/index.ts', 'src/client/index.jsx']

/** 扫描插件包目录，为每个有浏览器半边的包生成一份 tsdown 配置 */
function findPluginConfigs(): UserConfig[] {
  const configs: UserConfig[] = []

  for (const root of packageRoots) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue

      const packageDir = join(root, entry.name)
      const sourceName = SOURCE_FILES.find((name) => existsSync(join(packageDir, name)))
      // 没有浏览器半边源码的包（例如 modules、webserver）不用构建
      if (!sourceName) continue

      configs.push({
        // 在构建日志里显示包名，方便区分多个构建任务
        name: `client-${entry.name}`,
        // 入口固定叫 client，输出文件名就是 client.js
        entry: { client: join(packageDir, sourceName) },
        outDir: join(packageDir, 'lib'),
        // 输出 ES Module，浏览器可以直接 import
        format: 'esm',
        // 目标是浏览器环境
        platform: 'browser',
        // 不打包依赖：保留 import 语句原样，只转换 TS/JSX 语法
        unbundle: true,
        // 不自动清空输出目录，避免误删插件 lib/ 里的其他文件
        clean: false,
        // 类型检查交给 npm run typecheck，构建时不生成 .d.ts
        dts: false,
        // 输出普通 .js 后缀（而不是 .mjs）
        fixedExtension: false,
        // 在输出文件顶部加一行提示，避免以后误改构建产物
        banner: {
          js: `// 此文件由 tsdown 根据 ${sourceName} 自动生成，请不要直接修改它`,
        },
        deps: {
          // /assets/react.js、/shared/store.js 是浏览器运行时地址，不是磁盘模块
          neverBundle: [/^\/assets\//, /^\/shared\//],
        },
        inputOptions: {
          transform: {
            // 使用经典 JSX 转换：<div> 变成 React.createElement('div', ...)
            // 插件代码里已经通过 ctx.get('react') 拿到了 React 变量
            jsx: {
              runtime: 'classic',
              pragma: 'React.createElement',
              pragmaFrag: 'React.Fragment',
            },
          },
        },
      })
    }
  }

  return configs
}

export default defineConfig(findPluginConfigs())
