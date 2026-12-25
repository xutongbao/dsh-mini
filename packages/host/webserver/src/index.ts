/**
 * host-webserver：对应 DSH 的 host-webserver + web-app 衔接插件。
 *
 * 它启动一个本地 HTTP 服务（默认 http://127.0.0.1:3100），负责：
 *   1. 访问 / 时返回 Vite 构建出的 apps/web/dist/index.html，
 *      并把标题和 window.__DSH_BOOT__ 写进 HTML
 *   2. 访问 /assets/* 时，返回 Vite 构建出的 js/css 文件（文件名带 hash）
 *   3. 访问 /plugins/<id>/client.js 时，读取对应插件文件并返回给浏览器
 *   4. 访问 /shared/* 时，返回 tsdown 构建出的共享 JS（例如 /shared/store.js）
 *
 * 浏览器端的插件文件不是在这里执行的，而是作为普通文件通过 HTTP 发给浏览器去 import。
 * 所有发给浏览器的都是普通 JS：TS 源码已经在 tsdown / Vite 构建时去掉了类型。
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import type { PluginScope } from '../../../../vendor/cordis/src/index.ts'

// 需要 browserManifest 服务：等 client-modules 提供浏览器插件名单后才会启动
export const inject = ['browserManifest']

// 文件扩展名对应的 Content-Type，告诉浏览器返回的是什么类型的文件
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

/** YAML 里的配置项 */
interface WebServerConfig {
  port?: number
  title?: string
}

/** 启动插件时传进来的附加信息：config 来自 YAML 配置，rootDir 是项目根目录 */
interface WebServerMeta {
  config: WebServerConfig
  rootDir: string
}

/** client-modules 提供的浏览器插件名单 */
interface BrowserManifest {
  plugins: Array<{ id: string; name: string; url: string; toggleable: boolean }>
  files: Map<string, string>
}

/** 自定义路由处理函数，例如 client-hmr 的 /__hmr */
type RouteHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>

export function apply(ctx: PluginScope, { config, rootDir }: WebServerMeta) {
  const manifest = ctx.get<BrowserManifest>('browserManifest')!
  const port = config.port ?? 3100             // YAML 没写 port 就用 3100
  const title = config.title ?? 'Mini Harness' // YAML 没写 title 就用默认标题

  // 允许其他 Host 插件注册自定义路由，例如 client-hmr 的 /__hmr 热更新 SSE 通道。
  // 对应 DSH 里 webserver 提供的路由注册能力，这里只保留最小的一个 Map。
  const customRoutes = new Map<string, RouteHandler>() // 路径 → 处理函数
  ctx.provide('webServer', {
    /** 注册一个自定义路径；返回取消注册函数 */
    route(pathname: string, handler: RouteHandler) {
      customRoutes.set(pathname, handler)
      return () => customRoutes.delete(pathname)
    },
  })

  // 创建 HTTP 服务。每收到一个请求，就执行一次这个 async 函数
  const server = createServer(async (req, res) => {
    try {
      // 取出请求路径，例如 /assets/index-xxx.js；同时去掉查询参数、处理中文等编码
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)

      // ── 情况 0：其他插件注册的自定义路由（例如 /__hmr）──────────────
      const customHandler = customRoutes.get(pathname)
      if (customHandler) {
        await customHandler(req, res)
        return
      }

      // ── 情况 1：请求首页 ───────────────────────────────────────────
      if (pathname === '/' || pathname === '/index.html') {
        // 生成一段 <script>，把浏览器插件名单赋给 window.__DSH_BOOT__
        const boot = `<script>window.__DSH_BOOT__ = ${JSON.stringify({ plugins: manifest.plugins })}</script>`
        // 读取 Vite 构建产物中的首页（npm start 会先执行 vite build 生成它）
        const html = (await readFile(join(rootDir, 'apps/web/dist/index.html'), 'utf8'))
          .replace('{{SITE_TITLE}}', title) // 替换 <title> 里的占位文字
          .replace('<!-- BOOT_DATA -->', boot) // 把启动清单脚本放进 HTML
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(html)
        return
      }

      // ── 情况 2：请求插件文件 /plugins/<id>/client.js ───────────────
      // 浏览器的 boot.ts 执行 import('/plugins/ui-slots/client.js') 时会请求这里
      if (pathname.startsWith('/plugins/') && pathname.endsWith('/client.js')) {
        // 从路径里取出插件 id
        const id = pathname.slice('/plugins/'.length, -'/client.js'.length)
        // 根据 id 找插件文件的真实路径（由 client-modules 扫描得到）
        const file = manifest.files.get(id)
        if (!file) {
          res.writeHead(404)
          res.end(`找不到插件：${id}`)
          return
        }
        res.writeHead(200, {
          'content-type': MIME['.js'],
          // 不使用浏览器缓存：插件更新后，无论 URL 有没有带 ?rev=，都能拿到磁盘上的最新文件
          'cache-control': 'no-store',
        })
        res.end(await readFile(file)) // 每次请求都从磁盘读取，所以改完文件刷新页面就能看到
        return
      }

      // ── 情况 3：请求静态文件 /assets/* 和 /shared/* ─────────────────
      // 浏览器请求的 URL 以 / 开头，看起来像磁盘根目录，其实只是 Host 的 HTTP 路由。
      // 磁盘上并没有 /assets 或 /shared 这两个目录，这里负责把 URL 映射到构建产物：
      //   /assets/react.js
      //     → apps/web/dist/assets/react.js
      //       （Vite 由 packages/client/ui-react/src/react-entry.ts 打包）
      //   /assets/index-xxx.js、index-xxx.css
      //     → apps/web/dist/assets/...
      //       （Vite 由 apps/web/index.html、packages/client/web/src/boot.ts 打包）
      //   /shared/store.js
      //     → packages/client/ui-slots/lib/store.js
      //       （tsdown 由 packages/client/ui-slots/src/client/store.ts 编译而来）
      if (pathname.startsWith('/assets/') || pathname.startsWith('/shared/')) {
        const [folder, ...rest] = pathname.split('/').filter(Boolean)
        // 把 URL 的第一段映射成磁盘目录：
        //   /assets/* → apps/web/dist/assets（Vite 构建产物）
        //   /shared/* → packages/client/ui-slots/lib（tsdown 构建产物）
        const base = folder === 'assets'
          ? join(rootDir, 'apps/web/dist/assets')
          : join(rootDir, 'packages/client/ui-slots/lib')
        const file = normalize(join(base, ...rest))

        // 安全检查：防止请求里带 ../ 跳出 assets 或 shared 目录，去读项目其他文件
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
