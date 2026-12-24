/**
 * 插件构建脚本：把浏览器插件的 client.ts / client.tsx / client.jsx 转换成 lib/client.js。
 *
 * 浏览器插件源码使用 TypeScript 和 JSX，而浏览器不认识 TypeScript 和 JSX。
 * 所以这个脚本做一件事：
 *   把 src/plugins/<插件>/client.ts、client.tsx 或 client.jsx
 *   用 esbuild 转换成普通 JS
 *   输出到 src/plugins/<插件>/lib/client.js
 *
 * 用法：
 *   node scripts/build-plugins.mjs          # 构建一次后退出（npm run build:plugins）
 *   node scripts/build-plugins.mjs --watch  # 监听变化，保存后自动重新生成（npm run watch:plugins）
 *
 * 注意：
 *   - 只做 TS/JSX -> JS 的语法转换；类型检查由 npm run typecheck 负责
 *   - 不打包 npm 依赖（bundle: false）
 *   - import 路径保持原样，例如 '/shared/slots.js'、'/assets/react.js'
 *   - 监听模式下新增插件目录需要重启一次监听脚本
 *
 * 转换后 plugin.json 的 dsh.client.entry 指向 lib/client.js，
 * host-modules 扫描时会把这个路径交给 host-webserver 读取。
 */
import { existsSync } from 'node:fs'
import { mkdir, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as esbuildBuild, context } from 'esbuild'

// 当前文件在 scripts/ 下，向上两级就是项目根目录
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginsDir = join(rootDir, 'src/plugins')
const watchMode = process.argv.includes('--watch')

// 扫描 src/plugins 下所有包含 client.ts / client.tsx / client.jsx 的插件目录
const SOURCE_FILES = ['client.tsx', 'client.ts', 'client.jsx']
const entries = await readdir(pluginsDir, { withFileTypes: true })
const builds = []

for (const entry of entries) {
  if (!entry.isDirectory()) continue

  const pluginDir = join(pluginsDir, entry.name)
  // 同时支持 TypeScript（client.ts）、TypeScript + JSX（client.tsx）和普通 JSX（client.jsx）
  const sourceName = SOURCE_FILES.find((name) => existsSync(join(pluginDir, name)))
  // 没有这些源文件的目录不用构建
  if (!sourceName) continue

  const sourceFile = join(pluginDir, sourceName)
  const outFile = join(pluginDir, 'lib/client.js')
  await mkdir(dirname(outFile), { recursive: true })

  builds.push({ name: entry.name, sourceName, sourceFile, outFile })
}

/** 每个插件共用的 esbuild 配置 */
function createOptions(sourceFile, outFile, sourceName) {
  return {
    // 入口是 TS、TSX 或 JSX 源文件
    entryPoints: [sourceFile],
    // 输出普通 JS 文件，给 host-webserver 直接返回给浏览器
    outfile: outFile,
    // 不打包依赖：保留 import 语句原样，只转换 TS/JSX 语法
    bundle: false,
    format: 'esm',
    // 使用经典 JSX 转换：把 <div> 转成 React.createElement('div', ...)
    // 插件代码里已经通过 ctx.get('react') 拿到了 React 变量
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    // 让输出里的中文保持中文，不转成 \uXXXX 编码，方便直接阅读构建结果
    charset: 'utf8',
    // 在输出文件顶部加一行提示，避免以后误改构建产物
    banner: {
      js: `// 此文件由 scripts/build-plugins.mjs 根据 ${sourceName} 自动生成，请不要直接修改它`,
    },
  }
}

if (watchMode) {
  // ── 监听模式：先构建一次，之后文件一保存就自动重新生成 ────────────────
  for (const item of builds) {
    const ctx = await context({
      ...createOptions(item.sourceFile, item.outFile, item.sourceName),
      plugins: [{
        name: 'watch-log',
        setup(buildApi) {
          // 每次构建完成后打印日志；有语法错误时 esbuild 会自己打印错误信息
          buildApi.onEnd((result) => {
            if (result.errors.length === 0) {
              console.log(`[build-plugins] ${item.name}: ${item.sourceName} -> lib/client.js（已更新）`)
            }
          })
        },
      }],
    })
    await ctx.watch()
  }

  if (builds.length === 0) {
    console.log('[build-plugins] 没有找到需要构建的 client.ts / client.tsx / client.jsx')
  } else {
    console.log(`[build-plugins] 正在监听 ${builds.length} 个插件源码，保存后按浏览器刷新即可；按 Ctrl+C 退出`)
  }
} else {
  // ── 单次构建模式：和以前一样，构建完就退出 ────────────────────────────
  for (const item of builds) {
    await esbuildBuild(createOptions(item.sourceFile, item.outFile, item.sourceName))
    console.log(`[build-plugins] ${item.name}: ${item.sourceName} -> lib/client.js`)
  }

  if (builds.length === 0) {
    console.log('[build-plugins] 没有找到需要构建的 client.ts / client.tsx / client.jsx')
  }
}
