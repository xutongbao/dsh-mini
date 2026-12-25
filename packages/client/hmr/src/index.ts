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
import type { PluginScope } from '../../../../vendor/cordis/src/index.ts'

// 需要浏览器插件名单（拿到每个插件的真实文件路径）和 webserver 的路由注册能力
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
  const manifest = ctx.get<BrowserManifest>('browserManifest')!
  const webServer = ctx.get<WebServerService>('webServer')!

  const clients = new Set<ServerResponse>() // 当前连着 /__hmr 的浏览器响应对象
  const timers = new Map<string, NodeJS.Timeout>() // 插件 id → 防抖定时器
  const lastRevs = new Map<string, string>() // 插件 id → 上一次的内容版本号
  const watchers: FSWatcher[] = [] // fs.watch 返回的监听器

  /** 用文件内容计算版本号：内容不变版本号就不变，避免重复刷新 */
  function revOf(file: string): string {
    return createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 10)
  }

  /** 把一条消息推给所有已连接的浏览器 */
  function broadcast(message: HmrEvent): void {
    const frame = `data: ${JSON.stringify(message)}\n\n`
    for (const res of clients) res.write(frame)
  }

  /** 检查文件内容是否变了；变了就广播 rebuilt 事件 */
  function checkFile(id: string, file: string): void {
    try {
      const rev = revOf(file)
      if (lastRevs.get(id) === rev) return // 内容没变，忽略
      lastRevs.set(id, rev)
      console.log(`[client-hmr] 检测到插件更新：${id} rev=${rev}`)
      broadcast({ type: 'rebuilt', id, rev })
    } catch (error) {
      console.warn(`[client-hmr] 读取插件文件失败：${file}`, error)
    }
  }

  /** 防抖：同一个插件短时间内连续收到事件时，只检查最后一次 */
  function scheduleCheck(id: string, file: string): void {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.set(id, setTimeout(() => {
      timers.delete(id)
      checkFile(id, file)
    }, DEBOUNCE_MS))
  }

  // ── 1. 监听每个浏览器插件的文件 ─────────────────────────────────────
  for (const [id, file] of manifest.files) {
    if (!existsSync(file)) {
      console.warn(`[client-hmr] 插件文件不存在，跳过监听：${file}`)
      continue
    }

    // 先记录初始版本号，避免启动时的重复构建导致误推送
    lastRevs.set(id, revOf(file))

    // 监听文件所在目录，而不是文件本身：
    // 有些编辑器/构建工具会先写临时文件再改名替换，监听目录更稳
    const dir = dirname(file)
    const fileName = basename(file)
    try {
      const watcher = watch(dir, (eventType, changedName) => {
        if (changedName !== fileName) return
        scheduleCheck(id, file)
      })
      watcher.on('error', (error) => {
        console.warn(`[client-hmr] 监听出错：${dir}`, error)
      })
      watchers.push(watcher)
    } catch (error) {
      console.warn(`[client-hmr] 无法监听目录：${dir}`, error)
    }
  }

  // ── 2. 注册 SSE 路由 /__hmr ─────────────────────────────────────────
  const removeRoute = webServer.route(HMR_PATH, (req, res) => {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    })
    res.write(': connected\n\n') // SSE 注释行，表示连接已建立
    clients.add(res)
    // 浏览器关闭页面或断线时，把这条连接移除
    req.on('close', () => clients.delete(res))
  })

  // ── 3. 插件销毁时清理监听器、定时器和长连接 ──────────────────────────
  ctx.effect(() => () => {
    removeRoute()
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    for (const watcher of watchers) watcher.close()
    for (const res of clients) res.end()
    clients.clear()
  }, 'client-hmr: 关闭文件监听和 SSE 连接')

  console.log(`[client-hmr] 正在监听 ${watchers.length} 个插件文件，SSE 地址：${HMR_PATH}`)
}
