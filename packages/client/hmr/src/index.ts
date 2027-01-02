/**
 * client-hmr：插件级热更新的 Host 半边（对应 DSH 的 packages/client/hmr 的 Host 半边）。
 *
 * 它和同目录下的 src/client/index.ts 组成一个「双半边插件」：
 *   - src/index.ts       ：Host 半边，监听插件文件并广播 SSE；
 *   - src/client/index.ts：浏览器半边，连接 SSE，收到消息后调用 boot.ts 的 appRuntime 服务。
 *
 * Host 半边做两件事：
 *   1. 用 fs.watch 监听每个浏览器插件的真实文件（entry 指向的 lib/client.js）
 *   2. 发现文件内容变化后，计算版本号 rev，通过 SSE 长连接 /__hmr 推给浏览器：
 *        data: {"type":"rebuilt","id":"ui-demo-panel","rev":"a1b2c3d4e5"}
 *
 * 浏览器半边（src/client/index.ts）用 EventSource('/__hmr') 接收消息，然后触发热替换。
 *
 * 和 DSH 的差异：
 *   - DSH 用定时 stat 轮询，为了兼容收不到 inotify 事件的网络盘；
 *     这里只考虑本机开发，直接用 fs.watch，响应更快、也更省性能
 *   - DSH 用 Remote 流式调用（WebSocket 长连接）；这里用浏览器内置的 SSE
 *   - 只监听已有插件文件的变化；新增/删除插件、修改 YAML 或 package.json 仍然需要重启
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, watch, type FSWatcher } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname } from 'node:path'
import type { PluginScope } from '@dsh-mini/cordis'

// 需要浏览器插件名单（拿到每个插件的真实文件路径）和 webserver 的路由注册能力。
//
// 调用链位置：
//   profile-boot.ts 的 await loader.load(rows)
//     → loader.ts 第二阶段 ctx.plugin(client-hmr)
//       → 它 inject 了两个服务，先进入 waiting 等待：
//           1. 'browserManifest'：client-modules.apply() 里 ctx.provide('browserManifest', ...) 提供；
//           2. 'webServer'：host-webserver.apply() 里 ctx.provide('webServer', ...) 提供；
//       → 两个服务都齐了以后，Cordis 的 flush() 才调用下面的 apply(ctx)。
// 所以 client-hmr 的启动时机在 client-modules 和 host-webserver 之后。
export const inject = ['browserManifest', 'webServer']

// 浏览器连接的 SSE 路径
const HMR_PATH = '/__hmr'
// 一次保存可能触发多个文件系统事件，稍等一小会儿再检查，避免重复推送
const DEBOUNCE_MS = 80

/** client-modules 提供的浏览器插件名单 */
interface BrowserManifest {
  plugins: Array<{ id: string; name: string; url: string; toggleable: boolean }>
  files: Map<string, string>
}

/** webserver 提供的自定义路由注册能力 */
interface WebServerService {
  route(pathname: string, handler: (req: IncomingMessage, res: ServerResponse) => void): () => void
}

/** 推送给浏览器的 SSE 消息 */
interface HmrEvent {
  type: 'rebuilt'
  id: string
  rev: string
}

export function apply(ctx: PluginScope) {
  // 从 Cordis 服务表取出两个依赖；! 是非空断言，表示它们一定已经提供过。
  // <BrowserManifest> / <WebServerService> 是泛型参数，用来告诉编译器服务对象的类型。
  const manifest = ctx.get<BrowserManifest>('browserManifest')!
  const webServer = ctx.get<WebServerService>('webServer')!

  // new Set<T>()：集合，元素不重复；这里存还没断开的浏览器响应对象。
  // new Map<K, V>()：键值对表，这里存「插件 id → 定时器 / 上次版本号」。
  const clients = new Set<ServerResponse>() // 当前连着 /__hmr 的浏览器响应对象
  const timers = new Map<string, NodeJS.Timeout>() // 插件 id → 防抖定时器
  const lastRevs = new Map<string, string>() // 插件 id → 上一次的内容版本号
  const watchers: FSWatcher[] = [] // fs.watch 返回的监听器

  /**
   * 用文件内容计算版本号：内容不变版本号就不变，避免重复刷新。
   *
   * 语法：这一行是链式调用，从左到右依次执行：
   *   createHash('sha1')         创建 sha1 哈希计算器
   *   .update(readFileSync(file)) 把文件内容（Buffer）放进去
   *   .digest('hex')             算出十六进制哈希字符串
   *   .slice(0, 10)              只取前 10 个字符，缩短日志长度
   */
  function revOf(file: string): string {
    return createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 10)
  }

  /**
   * 把一条消息推给所有已连接的浏览器。
   * SSE（Server-Sent Events）格式要求每条消息写成 `data: 内容`，
   * 并且以两个换行 `\n\n` 结尾，浏览器端的 EventSource 收到后触发一次 message 事件。
   */
  function broadcast(message: HmrEvent): void {
    const frame = `data: ${JSON.stringify(message)}\n\n`
    // for...of 遍历 Set 里的每个响应对象，往连接里写入一帧数据
    for (const res of clients) res.write(frame)
  }

  /** 检查文件内容是否变了；变了就广播 rebuilt 事件 */
  function checkFile(id: string, file: string): void {
    try {
      const rev = revOf(file)
      if (lastRevs.get(id) === rev) return // Map.get 取上次版本号，内容没变就忽略
      lastRevs.set(id, rev) // 更新记录的版本号
      console.log(`[client-hmr] 检测到插件更新：${id} rev=${rev}`)
      broadcast({ type: 'rebuilt', id, rev }) // 对象属性简写：{ id: id, rev: rev }
    } catch (error) {
      console.warn(`[client-hmr] 读取插件文件失败：${file}`, error)
    }
  }

  /** 防抖：同一个插件短时间内连续收到事件时，只检查最后一次 */
  function scheduleCheck(id: string, file: string): void {
    const timer = timers.get(id)
    // 如果这个插件之前已经排了一个定时器，先取消旧的，重新计时
    if (timer) clearTimeout(timer)
    // setTimeout(回调, 毫秒)：等 DEBOUNCE_MS 后执行一次回调；
    // 回调里先删掉定时器记录，再检查文件内容是不是真的变了
    timers.set(id, setTimeout(() => {
      timers.delete(id)
      checkFile(id, file)
    }, DEBOUNCE_MS))
  }

  // ── 1. 监听每个浏览器插件的文件 ─────────────────────────────────────
  // manifest.files 是 Map<插件id, 文件路径>。
  // for (const [id, file] of manifest.files) 会按每一项拆成 [键, 值]，
  // 再通过数组解构直接赋给 id 和 file；等价于 for (const entry of files) { const id = entry[0] ... }。
  for (const [id, file] of manifest.files) {
    if (!existsSync(file)) {
      console.warn(`[client-hmr] 插件文件不存在，跳过监听：${file}`)
      continue
    }

    // 先记录初始版本号，避免启动时的重复构建导致误推送
    lastRevs.set(id, revOf(file))

    // 监听文件所在目录，而不是文件本身：
    // 有些编辑器/构建工具会先写临时文件再改名替换，监听目录更稳
    // dirname(file) 取目录，basename(file) 取文件名
    const dir = dirname(file)
    const fileName = basename(file)
    try {
      // fs.watch(目录, 回调)：目录里有文件变化时会调用回调。
      // 回调参数：(事件类型, 发生变化的文件名)，我们只关心是不是目标文件名。
      const watcher = watch(dir, (eventType, changedName) => {
        if (changedName !== fileName) return
        scheduleCheck(id, file)
      })
      // watcher 是一个事件发射器，用 .on('error', 回调) 监听监听器本身的错误
      watcher.on('error', (error) => {
        console.warn(`[client-hmr] 监听出错：${dir}`, error)
      })
      watchers.push(watcher) // 存起来，插件销毁时统一 close()
    } catch (error) {
      console.warn(`[client-hmr] 无法监听目录：${dir}`, error)
    }
  }

  // ── 2. 注册 SSE 路由 /__hmr ─────────────────────────────────────────
  // webServer.route(路径, 处理函数) 是 host-webserver 提供的服务方法，
  // 它把处理函数放进 host-webserver 的 customRoutes Map，并返回一个「取消注册」函数。
  // 以后浏览器访问 /__hmr 时，host-webserver 就会执行这里的 (req, res) => { ... }。
  const removeRoute = webServer.route(HMR_PATH, (req, res) => {
    // 返回 SSE 响应头：内容类型是 text/event-stream，告诉浏览器这是一条持续推送的流
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    res.write(': connected\n\n') // SSE 注释行（以冒号开头），表示连接已建立
    // 把这次连接的响应对象记进 clients；后面 broadcast 会给它写消息
    clients.add(res)
    // 浏览器关闭页面或断线时，req 会发出 'close' 事件，把这条连接移除
    req.on('close', () => clients.delete(res))
  })

  // ── 3. 插件销毁时清理监听器、定时器和长连接 ──────────────────────────
  // ctx.effect 的形式还是「外层箭头函数立刻执行，返回内层箭头函数作为清理函数」：
  // 外层 () => 后面整个函数体在 apply 时并不执行清理动作，只是把内层函数登记到 Cordis；
  // 等插件停用 / ctx.dispose() 时才逐个执行 removeRoute()、clearTimeout()、watcher.close()、res.end()。
  ctx.effect(() => () => {
    removeRoute() // 从 host-webserver 的 customRoutes 里删掉 /__hmr
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    for (const watcher of watchers) watcher.close()
    for (const res of clients) res.end()
    clients.clear()
  }, 'client-hmr: 关闭文件监听和 SSE 连接')

  console.log(`[client-hmr] 正在监听 ${watchers.length} 个插件文件，SSE 地址：${HMR_PATH}`)
}
