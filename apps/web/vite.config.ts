/**
 * Vite 构建配置（对应 DSH apps/web/vite.config.ts）：只负责打包浏览器「外壳」：
 *   - apps/web/index.html
 *   - packages/client/web/src/boot.ts
 *   - packages/client/web/src/base.css
 *
 * 另外还会把共享 React 单独打包成 apps/web/dist/assets/react.js（固定文件名），
 * 供 ui-react 插件在浏览器运行时 import。
 *
 * 插件的 src/client/index.ts(x) 源码不由 Vite 打包：
 * tsdown.config.ts 配置的 tsdown 把插件源码转成 lib/client.js，再由 host-webserver 原样返回，
 * 然后由 boot.ts 在浏览器里动态 import。
 *
 * 为什么 root 设为 apps/web：
 *   DSH 的页面壳就在 apps/web 下，root 指向这里后，index.html 直接作为入口；
 *   页面里用相对路径 ../../packages/... 引用浏览器外壳源码；
 *   构建结果输出到 apps/web/dist/，和 DSH 的 apps/web/dist 保持一致。
 */
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

// dev 脚本传 --poll 时会设置这个环境变量，让 Vite 的监听也改用轮询文件系统
// （对应 DSH dev-web --poll 把 vite watcher 切换到 polling）
const pollInterval = Number(process.env.DSH_MINI_POLL_INTERVAL)
const pollWatch = Number.isInteger(pollInterval) && pollInterval > 0
  ? { chokidar: { usePolling: true, interval: pollInterval } }
  : undefined

export default defineConfig({
  // 页面壳在 apps/web 下，Vite 从这里开始查找 index.html
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: {
    // 按包名引用工作区包时指向源码，和 tsconfig.json 的 paths 保持一致：
    // 这样 Vite 不用先构建 vendor/cordis/lib，也能把工作区包打进网页外壳
    alias: {
      '@dsh-mini/cordis': fileURLToPath(new URL('../../vendor/cordis/src/index.ts', import.meta.url)),
    },
  },
  build: {
    // 设置 build.watch 后，`vite build` 会进入监听模式；只有 dev --poll 才会设置它
    ...(pollWatch === undefined ? {} : { watch: pollWatch }),
    // 构建结果放到 apps/web/dist：
    // 因为 root 是 apps/web，入口是 index.html，所以 HTML 会输出到 apps/web/dist/index.html，
    // 打包出的 js/css 会输出到 apps/web/dist/assets/。
    outDir: 'dist',
    // 每次构建前清空 apps/web/dist，避免留下上一次的旧文件
    emptyOutDir: true,
    rollupOptions: {
      // 保留入口文件 export 出来的内容：
      // react-entry.ts 导出的是给浏览器直接 import 的函数，不能被 Rollup 当成没用的代码删掉
      preserveEntrySignatures: 'exports-only',
      input: {
        // 入口 1：页面 HTML。Vite 会沿着里面的 <script> 和 <link> 找到 boot.ts 和 CSS
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        // 入口 2：共享 React。打包后供 ui-react 插件直接 import
        react: fileURLToPath(new URL('../../packages/client/ui-react/src/react-entry.ts', import.meta.url)),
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
