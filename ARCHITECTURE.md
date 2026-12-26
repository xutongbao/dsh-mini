# dsh-mini 架构讲解：一个「没有 App.tsx」的 SPA

> 只看过普通 Vite / Webpack 单页应用的人，第一次看 DeepSeek Harness 都会懵：
>
> 「`App.tsx` 呢？路由呢？谁在渲染页面？」
>
> 这个迷你项目就是把这些问题的答案拆出来给你看。代码很少，全手写，注释比代码还啰嗦。

---

## 一句话看懂

普通 SPA 是**一家定制餐厅**：菜单、厨房、桌椅、服务员全在一开始写死。

`dsh-mini` 是**一个美食城**：

- **Host（Node 端）** 是物业：看商户名单、通水电、开门；
- **`cordis.patch.yml`** 是招商名单：这次营业有哪些摊位；
- **每个插件** 是摊位：自己带招牌和菜单，开业时把摊位牌挂到指定位置；
- **槽位（slot）** 是墙上的铺位：`sidebar.panellist` 是门口那排招牌位，`main` 是中间大舞台；
- **`ui-renderer`** 是唯一允许动手装修的施工队：它只干一件事——把 `root` 槽位的东西搭出来。

没有固定的 `App.tsx`，没有 React Router，页面是**插件自己报名、槽位负责挂出来**的。

---

## 全景图

```
       pnpm start 先执行 build:plugins（tsdown 把浏览器半边转成 lib/client.js、store.ts 转成 lib/store.js）
       再执行 build:host（tsdown 把 Host 半边 src/index.ts 打包成 lib/index.js，apps/cli/src/main.ts → apps/cli/lib/main.js）
       再执行 vite build（apps/web/index.html + packages/client/web/src/* → apps/web/dist/index.html + apps/web/dist/assets/*）
       （开发模式 pnpm run dev：首次完整构建后，同时运行 tsc、tsdown、vite 监听，并用 nodemon + tsx 源码启动 Host；Host 源码变化自动重启）
                         │
              ① 启动：node apps/cli/lib/main.js
                         │
        bundles/base + web-app + profiles/web 的 cordis.patch.yml
                         │  叠加成最终插件行
                         ▼
       Host 加载 client-modules / host-webserver / client-hmr
                         │
        client-modules 扫描插件行里带 dsh.client 的
                         │  生成浏览器插件名单
                         ▼
        host-webserver 注入 window.__DSH_BOOT__ 到 HTML
        client-hmr（Host 半边）用 fs.watch 监听插件文件，提供 SSE /__hmr
                         │
                         ▼
              ② 浏览器：/assets/index-xxx.js（源码 packages/client/web/src/boot.ts）
   逐个 import('/plugins/<id>/client.js') → 放进迷你 Cordis
                         │  按 inject 依赖自动激活
                         ▼
   client-hmr/src/client/index.ts（连接 SSE，调用 appRuntime 触发热替换）
   ui-react（提供共享 React）/ ui-slots / ui-renderer / ui-layout / ui-sidebar / 各种面板插件
                         │  各自 register 到槽位
                         ▼
        ui-renderer.mount(#root)
        └─ 只调用一次 renderSlot('root')
             └─ AppFrame
                  ├─ renderSlot('sidebar') ──→ 导航栏（读 sidebar.panellist）
                  └─ renderSlot('main', { entryKey: 当前面板 id })
```

浏览器里点击某个导航按钮：

```
点击「我的演示a」
  → layout.selectPanel('demo-a')
  → 检查 main 槽位里有没有 key='demo-a' 的页面
  → AppFrame 重新执行 renderSlot('main', {}, { entryKey: 'demo-a' })
  → 页面出现
```

---

## 四个必须懂的小概念

### 1. 插件行与预装清单

`bundles/web-app/cordis.patch.yml` 里每一行 `- id / name` 就是一条插件登记：

```yaml
- insert:
    - id: ui-sidebar
      name: '@dsh-mini/dsh-client-ui-sidebar'
    - id: ui-demo-a-panel
      name: '@dsh-mini/dsh-client-ui-demo-a-panel'
```

三份 YAML 从低到高叠加：`bundles/base` → `bundles/web-app` → `profiles/web`，后面的可以按 `id` 覆盖前面的配置，或者 `disabled: true` 把某行关掉。

> 补丁很霸道：改 `config` 是整块替换，不是帮你合并，别想着只写一半。

### 2. 一个插件有「两半」

每个插件包目录下都有 `package.json`：

```json
{
  "name": "@dsh-mini/dsh-client-ui-demo-a-panel",
  "type": "module",
  "exports": { "./client": "./lib/client.js" },
  "dsh": { "client": { "platform": "web" } },
  "mini": { "toggleable": true }
}
```

- 有 `main` 字段的（`client-modules`、`host-webserver`、`client-hmr`）：生产启动时 Host 在 Node 里加载 `main` 指向的 `lib/index.js`（由 `src/index.ts` 经 tsdown 构建而来，Node 只执行 JS）；开发模式 `pnpm run dev` 用 tsx 启动源码 Host 时，则加载各包的 `src/index.ts`；
- 有 `dsh.client` 字段的：`client-modules` 把它收进浏览器名单，浏览器再去加载 `/plugins/<id>/client.js`；
- 两个字段都有（`client-hmr`）：同时作为 Host 插件和浏览器插件运行，这就是 DSH 的「双半边插件」；
- `exports["./client"]` 是该插件实际提供给浏览器的文件：所有浏览器插件的源码都是 TypeScript（画界面的用 `src/client/index.tsx`，不画界面的用 `src/client/index.ts`），先由 `tsdown.config.ts` 配置的 tsdown 转成 `lib/client.js`，所以统一写 `./lib/client.js`。

**浏览器加载的是通过 HTTP 取的 `client.js`（由 Host 按 `exports["./client"]` 找到对应文件），不是 Host 直接执行它。**

### 3. 迷你 Cordis：插件怎么启动

`vendor/cordis/src/index.ts` 只有几十行，记住四个动作：

- `ctx.provide('slots', 对象)`：我提供一个服务；
- `ctx.inject(['slots'], fn)`：等 `slots` 服务来了再执行我；
- `ctx.plugin({ inject, apply })`：把插件塞进上下文，依赖齐了自动 `apply`；
- `ctx.effect(fn, label)`：立刻执行 `fn`，并把 `fn` 返回的函数当作清理函数登记；调用 `ctx.dispose()` 时按相反顺序执行（例如取消订阅、关闭服务器）。

所以插件谁先加载、谁后加载无所谓，**缺服务就等着，服务一 provide 立刻被唤醒**。

小练习：打开页面点左侧「插件」，在插件管理页停用 `ui-demo-a-panel`，能看到它登记的清理函数按相反顺序执行（停心跳、摘入口、摘页面）；再点启用又会重新注册。每个插件都有自己独立的 `ctx`（scope），所以停用它不会影响别的插件。终端里按 `Ctrl+C` 也能看到 Host 端的清理日志。

### 4. 槽位：界面拼图

`packages/client/ui-slots/src/client/store.ts`：

- `slots.declare('main', 'keyed')`：先声明一个坑，`single` 单人坑、`list` 列表坑、`keyed` 按编号对号入座；
- `slots.register({ name: 'main', key: 'demo-a' }, DemoPage)`：往坑里放组件；
- `slots.inject('main', () => ...)`：等坑被声明后再放，不怕插件顺序乱；
- `slots.renderSlot('main', {}, { entryKey: 'demo-a' })`：按 key 把对应组件画出来；
- `slots.entriesOfSlot('sidebar.panellist')`：侧边栏自己读列表、按 `order` 排好、画成按钮。

注意：**声明槽位的人，才拥有渲染权**。没声明就注册会直接报错，报错信息还带中文，非常适合新手。

---

## 跟着一个入口走完全程

拿你新加的 `ui-demo-a-panel` 当导游：

1. `bundles/web-app/cordis.patch.yml` 里有一行 `ui-demo-a-panel`；
2. `client-modules` 读它的 `package.json`，发现有 `dsh.client`，写进 `window.__DSH_BOOT__`；
3. 浏览器 `boot.ts` 看到名单里有它，`import('/plugins/ui-demo-a-panel/client.js')`；之后保存 `src/client/index.tsx` 时，`client-hmr` 推送 SSE 给它的浏览器半边 `src/client/index.ts`，后者通过 `boot.ts` 的 `appRuntime` 服务用带 `?rev=` 的新地址重新 import 并替换这个插件；
4. 模块导出 `inject = ['slots', 'react']`，等 `ui-slots` 和 `ui-react` 提供服务后执行 `apply`；
5. `apply` 里做了两次注册：
   - `main` 槽位，`key: 'demo-a'` → 页面组件 `DemoPage`；
   - `sidebar.panellist` 槽位，`id: 'demo-a'`，`order: 20`，`label: '我的演示a'`；
6. `ui-sidebar` 收到入口变化，重画导航，多出一行「我的演示a」；
7. 点它 → `layout.selectPanel('demo-a')` → 检查 `main` 里有 `key='demo-a'` → 主区域换成 `DemoPage`。

如果第 5 步把 `id` 和 `key` 写成两个不同的值，点了就会报错：

```
layout.selectPanel: main panel "xxx" is not registered
```

这个报错就是故意留的：让你早点知道自己编号对不上。

---

## 教你读代码（倒着读，别从头读）

别从 `main.ts` 开始啃，容易迷路。按「界面 → 注册 → 渲染 → 启动」倒推：

1. **先看最小插件**：`packages/client/ui-demo-a-panel/src/client/index.tsx`
   只有两次 `slots.register`，看懂它就看懂了所有入口；
2. **看侧边栏怎么接客**：`packages/client/ui-sidebar/src/client/index.tsx`
   读 `entriesOfSlot`、`selectPanel`、`slots.subscribe`；
3. **看舞台怎么换节目**：`packages/client/ui-layout/src/client/index.tsx`
   看 `declare` 的三个槽位和 `renderSlot('main', ..., { entryKey })`；
4. **看拼图板本身**：`packages/client/ui-slots/src/client/store.ts`；
5. **看插件的自我修养**：`vendor/cordis/src/index.ts` + `packages/client/web/src/boot.ts`，以及双半边插件示例 `packages/client/hmr/src/index.ts` + `packages/client/hmr/src/client/index.ts`；
6. **最后再看物业**：`apps/cli/src/main.ts`、`packages/boot/app-boot/src/patch.ts`、`client-modules`、`host-webserver` 和三个 YAML。

读的时候带着三个问题：

- 这个组件是**谁注册**到哪个槽位的？
- 这个槽位是**谁声明**、谁 `renderSlot` 的？
- 它依赖的服务，是**谁 provide** 的？

三问走完，任何一条功能链都能定位。

小技巧：浏览器打开 Console，能看到每个插件激活顺序；Network 面板能看到每个 `/plugins/<id>/client.js` 被单独请求，而不是一个巨大的 `bundle.js`。

---

## 常见误会快问快答

**Q：`App.tsx` 在哪？**
A：不存在。`root` 槽位上注册的 `AppFrame` 就是根组件，只不过它由 `ui-layout` 插件提供，理论上还能被替换。

**Q：路由在哪？**
A：没有 URL 路由。主区域切换就是 `layout.activePanelId` 变了，再按这个 id 去 `main` 槽位取组件。会话切换在完整版 DSH 里是另一套而已，这里不需要。

**Q：为什么不把所有插件 import 到 `main.js`？**
A：因为插件是「按名单开业」的。加一行 YAML 就多一个插件，删一行就少一个，宿主代码一行都不用改。

**Q：为什么改完代码刷新就能看到？**
A：因为 `host-webserver` 每次都从磁盘读 `exports["./client"]` 指向的文件和静态文件，而且插件响应带 `cache-control: no-store`；如果改了 `src/client/index.ts` 或 `src/client/index.tsx`，需要先有新的 `lib/client.js`。用 `pnpm run dev` 时 tsdown 会自动重新生成，`client-hmr` 再通过 SSE 通知浏览器：面板插件直接热替换，基础插件整页刷新。改 Host 源码时，tsc / tsdown 监听会重新检查和构建，nodemon 检测到变化后自动重启 Host。

**Q：热替换为什么不刷新整页？**
A：`client-hmr` 的浏览器半边（`src/client/index.ts`）收到 `{ type: 'rebuilt', id, rev }` 后调用 `appRuntime.reloadPlugin(id, rev)`，`boot.ts` 先 `import('/plugins/<id>/client.js?rev=' + rev)` 加载新模块，再对旧插件调用 `dispose()`（执行 `ctx.effect` 清理槽位注册和定时器），最后用新定义重新 `ctx.plugin()`。`AppFrame` 和 `ui-sidebar` 订阅了槽位变化，所以界面自动更新。

---

## 动手 3 分钟

1. **加一个入口**：复制 `packages/client/ui-demo-a-panel` 为 `packages/client/ui-x-panel`，改 `package.json` 的 `name` 为 `@dsh-mini/dsh-client-ui-x-panel`、改 `src/client/index.tsx` 里的 `PANEL_ID`（`exports["./client"]` 保持 `./lib/client.js`），在 `bundles/web-app/cordis.patch.yml` 的 `insert` 末尾加一行 `- id: ui-x-panel / name: '@dsh-mini/dsh-client-ui-x-panel'`，重启 `pnpm start`。
2. **关掉一个入口**：在 `profiles/web/cordis.patch.yml` 加上：

   ```yaml
   - id: ui-demo-a-panel
     disabled: true
   ```

   重启后侧边栏少一行，因为你亲手在最高优先级的用户层把它开除了。
3. **故意写错编号**：把 `main` 的 `key` 改成 `demo-b`，点击入口看控制台报错，感受一下「编号对不上」的现场。

> 完整版 DSH 只是把这里的每一块换成了生产级实现：React 渲染器、独立 npm 包、真实 Cordis、Session/权限/Remote、打包与热更新。骨架和这个迷你版是同一套。
