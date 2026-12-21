/**
 * host-webserver：对应 DSH 的 host-webserver + web-app 胶水插件。
 * 提供首页、注入 window.__DSH_BOOT__、发送静态文件和插件 client.js。
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

export const inject = ['browserManifest']

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

export function apply(ctx, { config, rootDir }) {
  const manifest = ctx.get('browserManifest')
  const port = config.port ?? 3100
  const title = config.title ?? 'Mini Harness'

  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)

      // 首页：把浏览器插件名单注入 HTML
      if (pathname === '/' || pathname === '/index.html') {
        const boot = `<script>window.__DSH_BOOT__ = ${JSON.stringify({ plugins: manifest.plugins })}</script>`
        const html = (await readFile(join(rootDir, 'src/web/index.html'), 'utf8'))
          .replaceAll('{{SITE_TITLE}}', title)
          .replace('<!-- BOOT_DATA -->', boot)
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(html)
        return
      }

      // 插件脚本：/plugins/<id>/client.js
      if (pathname.startsWith('/plugins/') && pathname.endsWith('/client.js')) {
        const id = pathname.slice('/plugins/'.length, -'/client.js'.length)
        const file = manifest.files.get(id)
        if (!file) {
          res.writeHead(404)
          res.end(`找不到插件：${id}`)
          return
        }
        res.writeHead(200, { 'content-type': MIME['.js'] })
        res.end(await readFile(file))
        return
      }

      // 静态文件：/web/* 和 /shared/*
      if (pathname.startsWith('/web/') || pathname.startsWith('/shared/')) {
        const [folder, ...rest] = pathname.split('/').filter(Boolean)
        const base = join(rootDir, 'src', folder)
        const file = normalize(join(base, ...rest))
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

      res.writeHead(404)
      res.end('not found')
    } catch (error) {
      res.writeHead(500)
      res.end(String(error))
    }
  })

  server.listen(port, '127.0.0.1', () => {
    console.log(`\n[host-webserver] 已启动：http://127.0.0.1:${port}\n`)
  })
  // ctx.effect：登记清理函数，进程退出（ctx.dispose）时关闭 HTTP 服务
  ctx.effect(() => () => server.close(), 'host-webserver: 关闭 HTTP 服务')
}
