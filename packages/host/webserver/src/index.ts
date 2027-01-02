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
 *
 * ── 新手对照 ─────────────────────────────────────────────────────────
 * 普通 SPA 里，Vite 构建时把页面组件都打进 dist，浏览器只请求 /assets/index-xxx.js；
 * 浏览器运行时不会按包名找模块。
 * dsh-mini 的页面由插件组成：浏览器请求 /plugins/<id>/client.js 时，Host 才按 id
 * 从 client-modules 记录的 workspace 插件包目录读取 lib/client.js 返回。
 * 所以这里多了「按插件 id 找文件」的路由；浏览器只认 URL，不认 @dsh-mini/... 包名。
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import type { PluginScope } from '@dsh-mini/cordis'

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

/**
 * 插件启动函数：迷你 Cordis 在 client-modules 提供 browserManifest 服务后自动调用这里。
 *
 * 调用链位置：
 *   profile-boot.ts 的 await loader.load(rows)
 *     → loader.ts 第二阶段调用 ctx.plugin(host-webserver)
 *       → 因为 inject = ['browserManifest']，插件先挂在 waiting 里等待
 *         → client-modules.apply() 调用 ctx.provide('browserManifest', ...)
 *           → Cordis 的 flush() 发现依赖齐了，调用本函数 apply(scope, meta)
 *             → 下面执行 server.listen(port, '127.0.0.1')，HTTP 服务真正开始监听
 *
 * 参数说明：
 *   - ctx：这个插件自己的 scope（由 Cordis 传入）；
 *   - 第二个参数 { config, rootDir }: WebServerMeta 是「解构赋值」：
 *     Loader 传给 ctx.plugin 的 meta 是 { config, rootDir }，
 *     这里直接把两个字段取出来当局部变量使用，等价于 (meta) => { const config = meta.config ... }。
 */
export function apply(ctx: PluginScope, { config, rootDir }: WebServerMeta) {
  // 从 Cordis 服务表取出浏览器名单。
  // <BrowserManifest> 是泛型参数，告诉 TypeScript 取出来的类型；
  // ! 是非空断言：我们确定 client-modules 已经 provide 过它了。
  const manifest = ctx.get<BrowserManifest>('browserManifest')!
  // ?? 是空值合并运算符：YAML 没写对应字段（undefined / null）时使用右边的默认值
  const port = config.port ?? 3100             // YAML 没写 port 就用 3100
  const title = config.title ?? 'Mini Harness' // YAML 没写 title 就用默认标题

  // 允许其他 Host 插件注册自定义路由，例如 client-hmr 的 /__hmr 热更新 SSE 通道。
  // 对应 DSH 里 webserver 提供的路由注册能力，这里只保留最小的一个 Map。
  // Map 是键值对表：set(键, 值) 存一条，get(键) 取出来，delete(键) 删除。
  const customRoutes = new Map<string, RouteHandler>() // 路径 → 处理函数

  // 提供 webServer 服务：对象里的 route 是「方法简写」，
  // 等价于 route: function (pathname, handler) { ... }。
  // route() 返回一个箭头函数 () => customRoutes.delete(pathname)，调用它就取消注册。
  // 提供这个服务后，等待 browserManifest + webServer 的 client-hmr 就能被 Cordis 激活了
  // （flush 会在当前插件 apply 执行完后继续检查 waiting 列表）。
  ctx.provide('webServer', {
    /** 注册一个自定义路径；返回取消注册函数 */
    route(pathname: string, handler: RouteHandler) {
      customRoutes.set(pathname, handler)
      // 返回一个函数，谁调用它，谁就能把刚才注册的路由删掉（client-hmr 销毁时用）
      return () => customRoutes.delete(pathname)
    },
  })

  // 创建 HTTP 服务。每收到一个请求，就执行一次这个 async 函数。
  // 语法：
  //   - createServer(回调) 返回一个 Server 对象，但此时还没有开始监听端口；
  //   - (req, res) => { ... } 是请求处理函数，req 是请求、res 是响应；
  //   - 写成 async 是为了后面能 await readFile(...) 异步读磁盘文件；
  //   - 整个函数包在 try/catch 里，任何异常都会返回 500，而不是让进程崩溃。
  const server = createServer(async (req, res) => {
    try {
      // 取出请求路径，例如 /assets/index-xxx.js；同时去掉查询参数、处理中文等编码。
      // 语法：
      //   - req.url 可能是 undefined，?? '/' 先兜底成 '/'；
      //   - new URL(路径, 'http://localhost') 把相对地址补成完整 URL 后取出 .pathname；
      //   - decodeURIComponent 把 %E4%B8%AD%E6%96%87 这类编码还原成正常字符。
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)

      // ── 情况 0：其他插件注册的自定义路由（例如 /__hmr）──────────────
      const customHandler = customRoutes.get(pathname)
      if (customHandler) {
        await customHandler(req, res)
        return
      }

      // ── 情况 1：请求首页 ───────────────────────────────────────────
      if (pathname === '/' || pathname === '/index.html') {
        // 生成一段 <script>，把浏览器插件名单赋给 window.__DSH_BOOT__。
        // JSON.stringify 把 JS 对象转成 JSON 文本，塞进模板字符串的 ${...} 位置。
        const boot = `<script>window.__DSH_BOOT__ = ${JSON.stringify({ plugins: manifest.plugins })}</script>`
        // 读取 Vite 构建产物中的首页（pnpm start 会先执行 vite build 生成它）。
        // await readFile(...) 等文件读完，返回字符串；后面连续调用两次 .replace() 得到新字符串。
        const html = (await readFile(join(rootDir, 'apps/web/dist/index.html'), 'utf8'))
          .replace('{{SITE_TITLE}}', title) // 替换 <title> 里的占位文字
          .replace('<!-- BOOT_DATA -->', boot) // 把启动清单脚本放进 HTML
        // writeHead 写入状态码和响应头，end 把内容发给浏览器并结束这次响应
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(html)
        return // 这个请求已经处理完，直接返回，不再往下判断其他路由
      }

      // ── 情况 2：请求插件文件 /plugins/<id>/client.js ───────────────
      // 浏览器的 boot.ts 执行 import('/plugins/ui-slots/client.js') 时会请求这里。
      // 这个 URL 不是普通 SPA 里 Vite 打出来的固定 bundle，而是每个插件包单独的 lib/client.js；
      // client-modules 已经从迷你 Loader 的解析结果里记下了每个插件包的磁盘目录，这里按 id 取用。
      if (pathname.startsWith('/plugins/') && pathname.endsWith('/client.js')) {
        // 从路径里取出插件 id。
        // slice(开始位置, 结束位置)：从 '/plugins/' 之后截到最后一个 '/client.js' 之前；
        // 结束位置传负数表示「从末尾往前数」，-'/client.js'.length 就是去掉末尾这一段。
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

  // 只监听本机地址 127.0.0.1；启动成功后打印访问地址。
  // 注意：这一行就是 Host HTTP 服务真正开始监听的时刻！
  // 它是在 profile-boot.ts 的 await loader.load(rows) 里一路被调用过来的：
  //   loader.load → ctx.plugin(host-webserver) → browserManifest 就绪 → apply() → server.listen()
  // 第三个参数是回调函数：端口绑定成功后才会执行一次，用来打印访问地址。
  // listen 之后 Node 进程会因为这个服务器而保持运行（事件循环不退出）。
  server.listen(port, '127.0.0.1', () => {
    console.log(`\n[host-webserver] 已启动：http://127.0.0.1:${port}\n`)
  })

  // 使用 ctx.effect 保存收尾函数：
  // 外层箭头函数 () => 内层箭头函数，外层立刻执行，返回内层函数；
  // 以后进程退出调用 ctx.dispose() 时，会执行内层函数 server.close() 关闭 HTTP 服务。
  // 拆开看等价于：
  //   ctx.effect(() => {
  //     return () => server.close() // 现在只「登记」，等插件销毁时才执行
  //   })
  ctx.effect(() => () => server.close(), 'host-webserver: 关闭 HTTP 服务')
}
