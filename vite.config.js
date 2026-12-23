/**
 * Vite 构建配置：只负责打包浏览器「外壳」：
 *   - src/web/index.html
 *   - src/web/boot.ts
 *   - src/web/styles.css
 *
 * 另外还会把共享 React 单独打包成 dist/assets/react.js（固定文件名），
 * 供 ui-react 插件在浏览器运行时 import。
 *
 * 插件的 client.js / client.jsx 输出不由 Vite 打包，仍然由 host-webserver 原样返回，
 * 然后由 boot.ts 在浏览器里动态 import。
 * 其中使用 JSX 的插件由 scripts/build-plugins.mjs 单独把 client.jsx 转成 lib/client.js。
 *
 * 为什么把 root 设为 src：
 *   页面和启动脚本里写的是 `/web/styles.css`、`/web/boot.ts`、`../shared/context.js`，
 *   Vite 会把以 / 开头的地址当成「相对 root 的路径」；
 *   root 设为 src 后，这些路径刚好对应 src/web/* 和 src/shared/*。
 */
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  // 所有源码都在 src 目录下，Vite 从 src 开始查找模块
  // 这里用绝对路径，保证从任何目录执行 vite 命令都能找到 src
  root: fileURLToPath(new URL('./src', import.meta.url)),
  build: {
    // 构建结果放到项目根目录的 dist 下。
    // 因为入口是相对于 root(src) 的 web/index.html，所以 HTML 会输出到 dist/web/index.html，
    // 打包出的 js/css 会输出到 dist/assets/。
    outDir: '../dist',
    // 每次构建前清空 dist，避免留下上一次的旧文件
    emptyOutDir: true,
    rollupOptions: {
      // 保留入口文件 export 出来的内容：
      // react-entry.js 导出的是给浏览器直接 import 的函数，不能被 Rollup 当成没用的代码删掉
      preserveEntrySignatures: 'exports-only',
      input: {
        // 入口 1：页面 HTML。Vite 会沿着里面的 <script> 和 <link> 找到 boot.ts 和 CSS
        index: fileURLToPath(new URL('./src/web/index.html', import.meta.url)),
        // 入口 2：共享 React。打包后供 ui-react 插件直接 import
        react: fileURLToPath(new URL('./src/web/react-entry.js', import.meta.url)),
      },
      output: {
        // 页面入口保留 hash 文件名，修改后浏览器会重新下载；
        // React 入口使用固定文件名 /assets/react.js，因为普通插件 client.js 里要写死这个地址
        entryFileNames: (chunk) => (
          chunk.name === 'react' ? 'assets/react.js' : 'assets/[name]-[hash].js'
        ),
      },
    },
  },
})
