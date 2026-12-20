/**
 * host-webserver：对应 DSH 的 host-webserver + web-app 胶水插件。
 *
 * 负责：
 *   - 提供页面 GET /
 *   - 把 window.__DSH_BOOT__ 注入到 index.html
 *   - 发送静态文件（/web/*、/shared/*）和插件脚本（/plugins/<id>/client.js）
 *   - 提供 /api/rows 给插件管理页面展示当前插件行
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

export const inject = ['browserManifest']

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
}

export function apply(ctx, { config, rootDir }) {
  const manifest = ctx.get('browserManifest')
  const port = config.port ?? 3100
  const title = config.title ?? 'Mini Harness'

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`)
      const pathname = decodeURIComponent(url.pathname)

      // 1. 首页：把启动清单注入到 HTML 里
      if (pathname === '/' || pathname === '/index.html') {
        let html = await readFile(join(rootDir, 'src/web/index.html'), 'utf8')
        const bootScript = `<script>window.__DSH_BOOT__ = ${JSON.stringify({ plugins: manifest.plugins })}</script>`
        html = html
          .replaceAll('{{SITE_TITLE}}', escapeHtml(title))
          .replace('<!-- BOOT_DATA -->', bootScript)
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(html)
        return
      }

      // 2. 插件列表接口：给「插件管理」页面用
      if (pathname === '/api/rows') {
        res.writeHead(200, { 'content-type': MIME['.json'] })
        res.end(JSON.stringify({ rows: manifest.summaries }))
        return
      }

      // 3. 浏览器插件脚本：/plugins/<id>/client.js
      if (pathname.startsWith('/plugins/') && pathname.endsWith('/client.js')) {
        const id = pathname.slice('/plugins/'.length, -'/client.js'.length)
        const file = manifest.files.get(id)
        if (!file) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          res.end(`找不到插件：${id}`)
          return
        }
        res.writeHead(200, { 'content-type': MIME['.js'] })
        res.end(await readFile(file))
        return
      }

      // 4. 静态文件：/web/* 和 /shared/*
      if (pathname.startsWith('/web/') || pathname.startsWith('/shared/')) {
        const [folder, ...rest] = pathname.split('/').filter(Boolean)
        const base = join(rootDir, 'src', folder)
        const file = normalize(join(base, ...rest))
        if (!file.startsWith(base)) {
          res.writeHead(403)
          res.end('forbidden')
          return
        }
        try {
          const content = await readFile(file)
          res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
          res.end(content)
        } catch {
          res.writeHead(404)
          res.end('not found')
        }
        return
      }

      res.writeHead(404)
      res.end('not found')
    } catch (error) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(`服务器内部错误：${String(error)}`)
    }
  })

  server.listen(port, '127.0.0.1', () => {
    console.log(`\n[host-webserver] 已启动：http://127.0.0.1:${port}\n`)
  })
  server.on('error', (error) => console.error('[host-webserver] 启动失败', error))
  ctx.effect(() => () => server.close())
}
