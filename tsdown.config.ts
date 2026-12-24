/**
 * tsdown 构建配置：把浏览器插件的 client.ts / client.tsx / client.jsx 转换成 lib/client.js。
 *
 * 浏览器插件源码使用 TypeScript 和 JSX，而浏览器不认识 TypeScript 和 JSX。
 * 所以这里用 tsdown（基于 Rolldown）做语法转换：
 *   把 src/plugins/<插件>/client.ts、client.tsx 或 client.jsx
 *   转换成普通 JS
 *   输出到 src/plugins/<插件>/lib/client.js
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
 * 转换后 plugin.json 的 dsh.client.entry 指向 lib/client.js，
 * host-modules 扫描时会把这个路径交给 host-webserver 读取。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type UserConfig } from 'tsdown'

// 当前文件在项目根目录下，src/plugins 存放所有插件目录
const pluginsDir = join(import.meta.dirname, 'src/plugins')
// 一个插件目录里只取第一个存在的源文件
const SOURCE_FILES = ['client.tsx', 'client.ts', 'client.jsx']

/** 扫描 src/plugins 下的插件目录，为每个需要构建的插件生成一份 tsdown 配置 */
function findPluginConfigs(): UserConfig[] {
  const configs: UserConfig[] = []

  for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue

    const pluginDir = join(pluginsDir, entry.name)
    const sourceName = SOURCE_FILES.find((name) => existsSync(join(pluginDir, name)))
    // 没有浏览器插件源码的目录（例如 host-modules 只有 host.mjs）不用构建
    if (!sourceName) continue

    configs.push({
      // 在构建日志里显示插件名字，方便区分多个构建任务
      name: `plugin-${entry.name}`,
      // 入口固定叫 client，输出文件名就是 client.js
      entry: { client: join(pluginDir, sourceName) },
      outDir: join(pluginDir, 'lib'),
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
        // /assets/react.js、/shared/slots.js 是浏览器运行时地址，不是磁盘模块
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

  return configs
}

export default defineConfig(findPluginConfigs())
