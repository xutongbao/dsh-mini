/**
 * 插件 JSX 构建脚本（第 5 批）。
 *
 * 当前浏览器直接加载插件的 client.js，浏览器不认识 JSX。
 * 所以这个脚本只做一件事：
 *   把 src/plugins/<插件>/client.jsx
 *   用 esbuild 转换成普通 JS
 *   输出到 src/plugins/<插件>/lib/client.js
 *
 * 注意：
 *   - 只做 JSX -> JS 的语法转换
 *   - 不打包 npm 依赖（bundle: false）
 *   - 不处理 TypeScript
 *   - import 路径保持原样，例如 '/shared/dom.js'、'/assets/react.js'
 *
 * 转换后 plugin.json 的 dsh.client.entry 要指向 lib/client.js，
 * host-modules 扫描时会把这个路径交给 host-webserver 读取。
 */
import { existsSync } from 'node:fs'
import { mkdir, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// 当前文件在 scripts/ 下，向上两级就是项目根目录
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginsDir = join(rootDir, 'src/plugins')

// 扫描 src/plugins 下所有插件目录
const entries = await readdir(pluginsDir, { withFileTypes: true })
let builtCount = 0

for (const entry of entries) {
  if (!entry.isDirectory()) continue

  const pluginDir = join(pluginsDir, entry.name)
  const sourceFile = join(pluginDir, 'client.jsx')
  // 没有 client.jsx 的插件不用构建（它们仍然是普通 client.js）
  if (!existsSync(sourceFile)) continue

  const outFile = join(pluginDir, 'lib/client.js')
  await mkdir(dirname(outFile), { recursive: true })

  await build({
    // 入口是 JSX 源文件
    entryPoints: [sourceFile],
    // 输出普通 JS 文件，给 host-webserver 直接返回给浏览器
    outfile: outFile,
    // 不打包依赖：保留 import 语句原样，只转换 JSX 语法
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
      js: '// 此文件由 scripts/build-plugins.mjs 根据 client.jsx 自动生成，请不要直接修改它',
    },
  })

  console.log(`[build-plugins] ${entry.name}: client.jsx -> lib/client.js`)
  builtCount += 1
}

if (builtCount === 0) {
  console.log('[build-plugins] 没有找到需要构建的 client.jsx')
}
