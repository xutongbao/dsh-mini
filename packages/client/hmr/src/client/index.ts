/**
 * client-hmr 的浏览器半边：连接 Host 的 SSE 热更新通道。
 *
 * 它只负责接收 Host 推过来的重建消息，然后调用 boot.ts 提供的 appRuntime 服务，
 * 把「热替换某个插件」的任务排进 boot.ts 的队列；真正的销毁旧插件、
 * 重新加载新代码由 boot.ts 里的 reloadPlugin() 完成。
 *
 * 和 src/index.ts 合在一起，client-hmr 就是一个双半边插件：
 *   - src/index.ts  ：Host 半边，监听插件文件并广播 SSE
 *   - src/client/index.ts ：浏览器半边，接收 SSE 并触发热替换
 *
 * 源码使用 TypeScript（src/client/index.ts），由 tsdown 去掉类型后输出 lib/client.js。
 */
import type { PluginScope } from '@dsh-mini/cordis'
// 类型导入：引入 appRuntime 服务的模块增强，让 ctx.get('appRuntime') 自动得到 AppRuntimeService 类型
import type {} from '@dsh-mini/dsh-client-web/services'

/** Host 通过 SSE 推过来的热更新消息 */
interface HmrMessage {
  type: string             // 目前只有 'rebuilt'：某个插件文件已重新生成
  id?: string              // 更新的插件 id，例如 'ui-demo-panel'
  rev?: string             // 这次构建的版本号，用来拼到 import 地址后避免命中缓存
}

// 需要 boot.ts 提供的 appRuntime 服务，通过它把热替换任务排进队列
export const inject = ['appRuntime']

export function apply(ctx: PluginScope) {
  const appRuntime = ctx.get('appRuntime')

  // 用 ctx.effect 包住 SSE 连接：插件停用或整个页面退出时关闭连接
  ctx.effect(() => {
    const source = new EventSource('/__hmr')
    source.onopen = () => console.log('[hmr] 已连接热更新通道')
    source.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data) as HmrMessage
        if (message.type === 'rebuilt' && message.id && message.rev) {
          console.log(`[hmr] 收到插件更新：${message.id}（rev=${message.rev}）`)
          appRuntime.reloadPlugin(message.id, message.rev)
        }
      } catch (error) {
        console.error('[hmr] 无法解析热更新消息：', error)
      }
    }
    source.onerror = () => console.warn('[hmr] 热更新连接断开，浏览器会自动重连')

    return () => {
      source.close()
      console.log('[hmr] 已关闭热更新连接')
    }
  }, 'client-hmr: 热更新 SSE 连接')
}
