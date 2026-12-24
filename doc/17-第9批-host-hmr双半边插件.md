# 17 第 9 批：host-hmr 改成双半边插件

前面分析 DSH 时发现：

- DSH 的 `@deepseek-ai/dsh-client-hmr` 是**双半边包**：同一个包里同时有 Host 半边和浏览器半边，`package.json` 里有 `dsh.client.platform = "web"`
- dsh-mini 的 `host-hmr` 只有 `host.mjs`，浏览器半边逻辑写在 `src/web/boot.ts` 里，`plugin.json` 里自然没有 `dsh.client` 和 `platform: "web"`

这一批把 `host-hmr` 改成真正的双半边插件，让 mini 也拥有和 DSH 一样的“一个插件同时有 Host 半边和浏览器半边”的结构。

---

## 一、改之前

```text
src/plugins/host-hmr/
├── plugin.json        # 只有 "host": "host.mjs"
└── host.mjs           # Host 半边：fs.watch 监听文件，SSE 广播 rebuilt
```

浏览器端的 SSE 连接写在 `src/web/boot.ts` 里：

- `boot.ts` 直接 `new EventSource('/__hmr')`
- 收到消息后调用内部函数 `enqueueReload(id, rev)`
- `window.__miniDispose()` 需要手动 `source.close()`

也就是说，`host-hmr` 只有 Host 半边，浏览器半边被拆进了启动内核。

---

## 二、改之后

```text
src/plugins/host-hmr/
├── plugin.json        # 同时有 "host" 和 "dsh.client.platform = "web"
├── host.mjs           # Host 半边：fs.watch 监听文件，SSE 广播 rebuilt
└── client.ts          # 浏览器半边：连接 SSE，收到 rebuilt 后触发热替换
```

### 1. `plugin.json` 同时声明两半

```json
{
  "name": "host-hmr",
  "host": "host.mjs",
  "dsh": { "client": { "platform": "web", "entry": "lib/client.js" } }
}
```

mini 的插件加载代码原本就把两半分开判断：

- `src/host/main.mjs` 看到 `host` 字段，就在 Node 里加载 `host.mjs`
- `src/plugins/host-modules/host.mjs` 看到 `dsh.client`，就把这个插件收进浏览器名单

所以不需要改 Host 启动器，`plugin.json` 同时写两个字段就能自然形成双半边插件。`host-hmr/client.ts` 会由 `scripts/build-plugins.mjs` 编译成 `lib/client.js`。

### 2. 新增浏览器半边 `client.ts`

`client.ts` 从 `boot.ts` 接过了这些工作：

```ts
export const inject = ['appRuntime']

export function apply(ctx: PluginContext) {
  const appRuntime = ctx.get('appRuntime')

  ctx.effect(() => {
    const source = new EventSource('/__hmr')
    source.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.type === 'rebuilt' && message.id && message.rev) {
        appRuntime.reloadPlugin(message.id, message.rev)
      }
    }
    return () => source.close()
  }, 'host-hmr: 热更新 SSE 连接')
}
```

它不直接访问 `boot.ts` 里的 `defs`、`handles`、`ctx` 等内部数据，而是使用 `boot.ts` 提供的一个服务 `appRuntime`。

### 3. `boot.ts` 提供 `appRuntime` 服务

`boot.ts` 在加载插件前提供：

```ts
const appRuntime: AppRuntimeService = {
  reloadPlugin(id: string, rev: string) {
    enqueueReload(id, rev)
  },
}
ctx.provide('appRuntime', appRuntime)
```

`enqueueReload` 仍然是 `boot.ts` 内部的队列，负责调用 `reloadPlugin`：

```text
host-hmr/client.ts 收到 SSE
  → appRuntime.reloadPlugin(id, rev)
  → boot.ts 的 enqueueReload 排队
  → boot.ts 的 reloadPlugin 销毁旧插件、用 ?rev= 重新 import、重新 ctx.plugin
```

`src/shared/plugin-types.ts` 里增加了对应的 `AppRuntimeService` 类型，并在 `PluginContext.get` 的类型重载里加入 `'appRuntime'`。

### 4. 清理 SSE 连接

以前 `window.__miniDispose()` 里要手动 `source.close()`。现在 `boot.ts` 只调用 `ctx.dispose()`：

- `ctx.dispose()` 会销毁全部插件，包括 `host-hmr/client.ts`
- `host-hmr/client.ts` 用 `ctx.effect` 登记的清理函数执行 `source.close()`

这样浏览器半边也遵守迷你 Cordis 的生命周期。

---

## 三、完整的双半边插件流程

```text
Host 启动
  → main.mjs 看到 host-hmr 的 plugin.json 有 host
  → 加载 host.mjs
  → host.mjs 注册 /__hmr 路由并监听插件 lib/client.js

浏览器启动
  → host-modules 看到 host-hmr 的 plugin.json 有 dsh.client
  → 把 host-hmr 写进 window.__DSH_BOOT__
  → boot.ts 加载 /plugins/host-hmr/client.js
  → client.ts 的 inject = ['appRuntime'] 就绪后执行 apply
  → 建立 EventSource('/__hmr')

开发时保存 ui-demo-panel/client.tsx
  → esbuild 重新生成 ui-demo-panel/lib/client.js
  → host-hmr/host.mjs 发现变化，SSE 推送 { type: 'rebuilt', id: 'ui-demo-panel', rev }
  → host-hmr/client.ts 收到消息，调用 appRuntime.reloadPlugin(...)
  → boot.ts 执行插件级热替换
```

`host-hmr` 自己不在 `HOT_RELOADABLE` 列表里，所以修改 `host-hmr/client.ts` 时会触发整页刷新，这是预期行为（它属于基础插件）。

---

## 四、和 DSH 的对应关系

| dsh-mini | DSH |
| --- | --- |
| `src/plugins/host-hmr/host.mjs` | `@deepseek-ai/dsh-client-hmr` 的 Host 半边 |
| `src/plugins/host-hmr/client.ts` | `@deepseek-ai/dsh-client-hmr` 的浏览器半边 |
| `plugin.json` 里的 `dsh.client.platform = "web"` | `package.json` 里的 `dsh.client.platform = "web"` |
| `fs.watch` + SSE | 定时 stat 轮询 + Remote 流 |
| `appRuntime.reloadPlugin` | 浏览器半边通过模块表/Remote 触发热替换 |

改完后，mini 的 `host-hmr` 和 DSH 的 `@deepseek-ai/dsh-client-hmr` 在结构上对齐了：**一个插件目录同时包含 Host 半边和浏览器半边，`platform: "web"` 由浏览器半边使用。**

---

## 五、验证

```bash
npm run build:plugins   # 会多出一行 host-hmr: client.ts -> lib/client.js
npm run typecheck
npm run build:web
```

注意：`plugin.json` 改过之后，需要重新运行一次 `npm run dev` 或 `npm start`，Host 才会重新读取浏览器名单并包含 `host-hmr`。

---

## 六、本批边界

| 部分 | 当前状态 |
| --- | --- |
| `host-hmr` | Host + 浏览器双半边插件 |
| `host-modules` | 仍然只有 Host 半边，浏览器模块表尚未实现 |
| `host-webserver` | 纯 Host 插件，和 DSH 一致 |
| 浏览器插件的 `platform: "web"` | 存在于 `host-hmr` 和所有 `ui-*` 插件中 |
