# 16 Host 三个插件在 DSH 中的对应关系

dsh-mini 里负责 Host 端的 3 个插件：

- `src/plugins/host-modules/host.mjs`
- `src/plugins/host-webserver/host.mjs`
- `src/plugins/host-hmr/host.mjs`

它们分别对应 DSH 项目中的以下包：

| dsh-mini Host 插件 | 对应的 DSH 包 | 插件行 id | DSH 源码位置 |
| --- | --- | --- | --- |
| `host-modules` | `@deepseek-ai/dsh-client-modules` 的 Node 半边 | `modules` | `packages/client/modules/src/index.ts` |
| `host-webserver` | `@deepseek-ai/dsh-host-webserver` | `webserver` | `packages/host/webserver/src/index.ts` |
| `host-hmr` | `@deepseek-ai/dsh-client-hmr` 的 Node 半边 | `client-hmr` | `packages/client/hmr/src/index.ts` |

DSH 的 Web 组合里，这三行插件配置在 `packages/bundle/web-app/cordis.patch.yml`：

```yaml
- id: webserver
  name: '@deepseek-ai/dsh-host-webserver'

- id: client-hmr
  name: '@deepseek-ai/dsh-client-hmr'

- id: modules
  name: '@deepseek-ai/dsh-client-modules'
```

---

## 一、`host-modules` ↔ `@deepseek-ai/dsh-client-modules`

DSH 包名：`@deepseek-ai/dsh-client-modules`

源码位置：

- Host 半边：`packages/client/modules/src/index.ts`
- 浏览器半边：`packages/client/modules/src/client/`

这是一个**双半边插件**：Node 半边扫描插件配置、生成 `window.__DSH_BOOT__` 并处理插件脚本；浏览器半边提供模块表。

dsh-mini 的 `host-modules` 做的事：

1. 读取最终插件行
2. 查看每个插件目录下的 `plugin.json`
3. 找出声明了 `dsh.client` 且 `platform: 'web'` 的插件
4. 生成浏览器插件名单 `window.__DSH_BOOT__`
5. 提供 `browserManifest` 服务，给 `host-webserver` 和 `host-hmr` 使用

mini 只保留了最核心的“扫描并生成名单”，DSH 里还包含插件图组合、chunk 打包、模块表协议等更复杂的能力。

---

## 二、`host-webserver` ↔ `@deepseek-ai/dsh-host-webserver`

DSH 包名：`@deepseek-ai/dsh-host-webserver`

源码位置：`packages/host/webserver/src/index.ts`

dsh-mini 的 `host-webserver` 做的事：

1. 启动 HTTP 服务，监听端口
2. 访问 `/` 时把 `__DSH_BOOT__` 注入 HTML
3. 提供 `/plugins/<id>/client.js`，读取插件文件返回给浏览器
4. 提供 `/assets/*` 和 `/shared/*` 静态文件
5. 提供 `webServer.route()` 方法，让 `host-hmr` 可以注册自定义路由 `/__hmr`

DSH 的 `dsh-host-webserver` 核心职责是 HTTP/HTTPS 路由注册、索引注入表和静态回退等。有一点不同：

- DSH 的 webserver 本身不直接提供静态文件，静态资源由外层应用负责
- mini 为了保持结构简单，把静态文件、插件脚本读取、HTML 注入都放进了 `host-webserver`

---

## 三、`host-hmr` ↔ `@deepseek-ai/dsh-client-hmr`

DSH 包名：`@deepseek-ai/dsh-client-hmr`

源码位置：

- Host 半边：`packages/client/hmr/src/index.ts`
- 浏览器半边：`packages/client/hmr/src/client/`

这也是一个**双半边插件**。

dsh-mini 的 `host-hmr` 做的事：

1. 用 `fs.watch` 监听每个浏览器插件的真实文件
2. 文件变化后，用文件内容的 SHA-1 前 10 位作为版本号 `rev`
3. 通过 SSE 路由 `/__hmr` 把 `{ type: 'rebuilt', id, rev }` 推给浏览器
4. 浏览器里的 `boot.ts` 收到消息后执行插件级热替换

DSH 的 `dsh-client-hmr` Host 半边通过定时 stat 轮询检测客户端 bundle 变化，再通过 `clientModules.rebuilt(id)` 和 Remote 流通知浏览器；浏览器半边在 `packages/client/hmr/src/client/` 处理更新。

mini 用 `fs.watch + SSE` 简化了检测和传输方式，但整体流程一致：

```text
插件源码变化
  → esbuild 重新生成 lib/client.js
  → Host 检测到文件变化并生成 rev
  → 通知浏览器
  → 浏览器销毁旧插件并用新代码重新加载
```

---

## 四、一句话总结

| dsh-mini | 对应 DSH |
| --- | --- |
| `host-modules` | `@deepseek-ai/dsh-client-modules` 的 Node 半边 |
| `host-webserver` | `@deepseek-ai/dsh-host-webserver` |
| `host-hmr` | `@deepseek-ai/dsh-client-hmr` 的 Node 半边 |

其中 `client-modules` 和 `client-hmr` 在 DSH 里都是 Node + 浏览器双半边包，mini 只实现了它们的 Host 部分所需的最小功能。
