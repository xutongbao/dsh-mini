/**
 * host-webserver：对应 DSH 的 host-webserver + web-app 衔接插件。
 *
 * 它启动一个本地 HTTP 服务（默认 http://127.0.0.1:3100），负责：
 *   1. 访问 / 时返回 Vite 构建出来的 dist/web/index.html，并把标题和 window.__DSH_BOOT__ 写进 HTML
 *   2. 访问 /plugins/<id>/client.js 时，返回 tsdown 打包出来的插件 bundle（lib/client.js）
 *   3. 访问 /assets/* 时，返回 Vite 构建出来的外壳脚本/样式（dist/web/assets/*）
 *
 * 浏览器端的插件文件不是在这里执行的，而是作为普通文件通过 HTTP 发给浏览器：
 * 外壳 boot.ts 用 <script> 加载插件 bundle，bundle 执行时向 __ModuleLoader__ 登记工厂。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

// 需要 browserManifest 服务：等 host-modules 提供浏览器插件名单后才会启动
export const inject = ['browserManifest']

// 文件扩展名对应的 Content-Type，告诉浏览器返回的是什么类型的文件
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

/**
 * @param ctx 这个插件自己的 ctx
 * @param {{ config: { port?: number, title?: string }, rootDir: string }} meta
 *        启动时传进来的附加信息：config 来自 YAML 配置，rootDir 是项目根目录
 */
export function apply(ctx, { config, rootDir }) {
  const manifest = ctx.get('browserManifest')
  const port = config.port ?? 3100             // YAML 没写 port 就用 3100
  const title = config.title ?? 'Mini Harness' // YAML 没写 title 就用默认标题

  // 创建 HTTP 服务。每收到一个请求，就执行一次这个 async 函数
  const server = createServer(async (req, res) => {
    try {
      // 取出请求路径，例如 /assets/index-xxxx.js；同时去掉查询参数、处理中文等编码
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)

      // ── 情况 1：请求首页 ───────────────────────────────────────────
      if (pathname === '/' || pathname === '/index.html') {
        // 读取 Vite 构建出来的页面壳；没构建过时提示用户先运行 npm run build
        let template
        try {
          template = await readFile(join(rootDir, 'dist/web/index.html'), 'utf8')
        } catch {
          throw new Error('找不到 dist/web/index.html，请先在项目根目录执行 npm run build')
        }
        // 生成一段 <script>，把浏览器插件名单赋给 window.__DSH_BOOT__
        const boot = `<script>window.__DSH_BOOT__ = ${JSON.stringify({ plugins: manifest.plugins })}</script>`
        const html = template
          .replaceAll('{{SITE_TITLE}}', title) // 替换 <title> 里的占位文字
          .replace('<!-- BOOT_DATA -->', boot) // 把启动清单脚本放进 HTML
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(html)
        return
      }

      // ── 情况 2：请求插件 bundle /plugins/<id>/client.js ─────────────
      // boot.ts 用 <script src="/plugins/ui-sidebar/client.js"> 加载这些打包后的 bundle
      if (pathname.startsWith('/plugins/') && pathname.endsWith('/client.js')) {
        // 从路径里取出插件 id
        const id = pathname.slice('/plugins/'.length, -'/client.js'.length)
        // 根据 id 找插件 bundle 的真实路径（由 host-modules 扫描得到，指向 lib/client.js）
        const file = manifest.files.get(id)
        if (!file) {
          res.writeHead(404)
          res.end(`找不到插件：${id}`)
          return
        }
        try {
          res.writeHead(200, { 'content-type': MIME['.js'] })
          res.end(await readFile(file))
        } catch {
          res.writeHead(404)
          res.end(`找不到插件 bundle：${id}。请先运行 npm run build`)
        }
        return
      }

      // ── 情况 3：请求 Vite 构建的外壳资源 /assets/* ────────────────
      // 例如 /assets/index-xxxx.js、/assets/index-xxxx.css
      if (pathname.startsWith('/assets/')) {
        const rest = pathname.slice('/assets/'.length).split('/').filter(Boolean)
        const base = join(rootDir, 'dist/web/assets')
        const file = normalize(join(base, ...rest))

        // 安全检查：防止请求里带 ../ 跳出 dist/web/assets，去读项目其他文件
        if (!file.startsWith(base)) {
          res.writeHead(403)
          res.end()
          return
        }

        try {
          res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
          res.end(await readFile(file))
        } catch {
          res.writeHead(404)
          res.end('not found')
        }
        return
      }

      // 其他路径一律返回 404
      res.writeHead(404)
      res.end('not found')
    } catch (error) {
      // 读取文件失败等错误返回 500，并把错误内容显示出来，方便排查
      res.writeHead(500)
      res.end(String(error))
    }
  })

  // 只监听本机地址 127.0.0.1；启动成功后打印访问地址
  server.listen(port, '127.0.0.1', () => {
    console.log(`\n[host-webserver] 已启动：http://127.0.0.1:${port}\n`)
  })

  // 使用 ctx.effect 保存收尾函数：
  // 外层箭头函数 () => 内层箭头函数，外层立刻执行，返回内层函数；
  // 以后进程退出调用 ctx.dispose() 时，会执行内层函数 server.close() 关闭 HTTP 服务。
  ctx.effect(() => () => server.close(), 'host-webserver: 关闭 HTTP 服务')
}
