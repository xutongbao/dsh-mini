# dsh-mini 整体架构：一个「没有 App.tsx」的 SPA 是怎么跑起来的

> 这篇是 dsh-mini 的总览图。建议先通读一遍建立整体印象，再按文末的阅读顺序进入具体文件。
> 想深入看插件上下文，可以接着读 [01-scope与apply参数详解.md](./01-scope与apply参数详解.md)。

---



## 一、dsh-mini 是什么

dsh-mini 是一个**极小的 DeepSeek Harness 前端架构复刻版**。

它不追求功能完整，只保留 DSH 最核心的五件事：

1. **`cordis.patch.yml` 插件清单**：用配置决定这次启动有哪些插件；
2. **双半边插件**：一个插件可以同时有 Host 半边（Node）和浏览器半边（`client.js`）；
3. **启动名单注入**：Host 扫描清单，把浏览器插件名单写进 `window.__DSH_BOOT__`；
4. **迷你 Cordis**：`provide` / `inject` / `plugin` / `effect`，按依赖激活、按插件清理；
5. **槽位（slot）拼界面**：`ui-renderer` 只渲染 `root`，其他页面通过注册槽位挂进去。

为了把代码压到最少，它省略了：

- React（用原生 DOM 的 `h()` 代替）；
- TypeScript、打包工具（浏览器直接 `import` 源文件）；
- 多语言、Session、权限、Remote API、样式系统。

**骨架和完整版 DSH 是同一套。**

---

## 二、一句话看懂：美食城类比

普通 Vite / Webpack SPA 是**一家定制餐厅**：菜单、厨房、桌椅、服务员一开张就写死。

dsh-mini 是**一个美食城**：

| 角色 | 对应代码 | 干什么 |
| --- | --- | --- |
| 物业 | `src/host/main.mjs` | 读招商名单、通水电、开门 |
| 招商名单 | `bundles/**/cordis.patch.yml` | 这次营业有哪些摊位 |
| 摊位 | `src/plugins/*` | 自己带招牌和菜单，开业时挂到指定铺位 |
| 铺位 | 槽位 slot | `sidebar.panellist` 是门口招牌位，`main` 是中间大舞台 |
| 施工队 | `ui-renderer` | 唯一能把 `root` 槽位搭成页面的人 |

没有固定的 `App.tsx`，没有路由表。页面是**插件自己报名、槽位负责挂出来**的。

---

## 三、全景图

```
① Host 启动：npm start → node src/host/main.mjs
        │
        ├─ 叠加三份 cordis.patch.yml
        │    bundles/base → bundles/web-app → profiles/web
        │    得到最终插件行 rows
        │
        ├─ 创建 Host 上下文 ctx（迷你 Cordis）
        │
        └─ 逐个加载有 host 字段的插件
             ├─ host-modules：扫描 rows，把带 dsh.client 的行
             │                收进 browserManifest（浏览器插件名单）
             └─ host-webserver：启动 HTTP 服务
                              访问 / 时把 window.__DSH_BOOT__ 注入 HTML

② 浏览器启动：src/web/boot.ts
        │
        ├─ 读 window.__DSH_BOOT__，拿到浏览器插件名单
        ├─ 创建浏览器上下文 ctx
        ├─ 逐个 import('/plugins/<id>/client.js') → ctx.plugin(def)
        ├─ 按 inject 依赖自动激活插件
        └─ 等 uiRenderer 服务就绪 → uiRenderer.mount(#root)

③ 界面渲染
        │
        └─ renderSlot('root')
             └─ AppFrame（由 ui-layout 注册）
                  ├─ renderSlot('sidebar')  → 导航栏（读 sidebar.panellist）
                  └─ renderSlot('main', …, { entryKey: 当前面板 id })
```

点击侧边栏某个入口：

```
点击「我的演示a」
  → layout.selectPanel('demo-a')
  → 检查 main 槽位里有没有 key='demo-a' 的页面
  → 通知订阅者 → AppFrame 重画 main
  → renderSlot('main', {}, { entryKey: 'demo-a' })
  → DemoPage 出现
```

---

## 四、目录结构

```
dsh-mini/
├── bundles/
│   ├── base/cordis.patch.yml          # 基础层：host-webserver 默认配置
│   └── web-app/cordis.patch.yml       # Web 层：覆盖配置 + 插入插件名单
├── profiles/web/cordis.patch.yml      # 用户层：优先级最高，可禁用插件
├── doc/                               # 学习文档（就是这里）
└── src/
    ├── host/
    │   ├── main.mjs                   # Host 入口：叠加补丁、加载 Host 插件
    │   └── patch.mjs                  # 迷你补丁算法（insert / 按 id 覆盖）
    ├── shared/
    │   ├── context.js                 # 迷你 Cordis（provide/inject/plugin/effect）
    │   ├── slots.js                   # 迷你槽位系统
    │   └── dom.js                     # 极简 DOM 工具 h()
    ├── web/
    │   ├── index.html                 # 页面壳
    │   ├── boot.ts                    # 浏览器启动内核
    │   └── styles.css
    └── plugins/
        ├── host-modules/              # Host：生成浏览器插件名单
        ├── host-webserver/            # Host：HTTP 服务 + 注入 __DSH_BOOT__
        ├── ui-slots/                  # 浏览器：槽位服务
        ├── ui-renderer/               # 浏览器：唯一渲染入口
        ├── ui-layout/                 # 浏览器：声明槽位 + 切换主区域
        ├── ui-sidebar/                # 浏览器：左侧导航栏
        ├── ui-plugin-manager/         # 浏览器：插件管理页
        ├── ui-demo-panel/             # 浏览器：演示面板
        └── ui-demo-a-panel/           # 浏览器：第二个演示面板（可停用）
```

每个插件目录里都有 `plugin.json`：

```json
{
  "name": "ui-demo-a-panel",
  "mini": { "toggleable": true },
  "dsh": { "client": { "platform": "web", "entry": "lib/client.js" } }
}
```

- 有 `host` 字段：Host 加载它的 Node 半边；
- 有 `dsh.client` 字段：`host-modules` 把它收进浏览器名单；
- 有 `mini.toggleable: true`：它才会出现在插件管理页的启停列表里。

---

## 五、核心机制逐个看

### 1. 补丁清单：启动哪些插件，配置说了算

三份 YAML 从低到高叠加：

```
bundles/base/cordis.patch.yml
        ↓
bundles/web-app/cordis.patch.yml
        ↓
profiles/web/cordis.patch.yml     ← 用户层，优先级最高
```

支持两种操作：

| 写法 | 效果 |
| --- | --- |
| `- insert: [ 行... ]` | 往插件行列表末尾追加 |
| `- id: xxx` + 字段 | 按 id 找到已有行并覆盖字段（`config` 是整块替换） |
| `- id: xxx` + `disabled: true` | 把这一行标记为禁用，Host 加载时跳过 |

在 `profiles/web/cordis.patch.yml` 取消注释：

```yaml
- id: ui-demo-panel
  disabled: true
```

重启后侧边栏就少「我的演示」入口。**没改一行 JS，只是改了配置。**

### 2. 插件有「两半」

一个插件目录里可能同时有 `host` 和 `dsh.client`，分别跑在两个进程里：

```
Node（Host）                               浏览器
┌─────────────────────┐                  ┌──────────────────────┐
│ host-webserver      │  HTTP 响应 HTML  │ ui-slots             │
│ host-modules        │ ───────────────→ │ ui-renderer          │
│ src/plugins/*/host  │  注入 __DSH_BOOT__│ ui-layout / ui-sidebar│
└─────────────────────┘                  │ ui-*-panel/client.jsx│
                                         └──────────────────────┘
```

Host 不执行 `client.js`，只是把它作为静态文件通过 HTTP 发给浏览器；浏览器再 `import` 执行。

### 3. 迷你 Cordis：插件怎么被激活

`src/shared/context.js` 只有 100 多行，记住四个动作：

```js
ctx.provide('slots', 对象)       // 我提供一个服务
ctx.inject(['slots'], (scope) => {}) // 等服务都就绪后执行我
ctx.plugin(def)                  // 激活一个插件，返回带 dispose() 的句柄
ctx.effect(fn, label)            // 立刻执行 fn，返回的清理函数归当前插件管
```

几个关键点：

- **谁会等待？** `inject` 登记的依赖没齐就先放进 `waiting`；每次 `provide` 后执行 `flush()`，把依赖已齐的任务唤醒。
- **插件顺序无关**：谁先加载都行，缺服务的等着，服务到了自动激活。
- **每个插件有独立的 `scope`**：`apply(scope, def.meta)` 收到的 `ctx` 就是这个小上下文。服务共享，清理清单私有。
- **`effect` 负责收摊**：插件停用/销毁时，`scope.effect` 登记的清理函数按**相反顺序**执行。

想彻底看懂 `scope` 和 `apply(scope, def.meta)`，读 [01-scope与apply参数详解.md](./01-scope与apply参数详解.md)。

### 4. 槽位：界面拼图

`src/shared/slots.js` 是一个迷你注册表：

| API | 作用 |
| --- | --- |
| `declare(name, kind)` | 声明一个槽位。`single` 单人坑、`list` 列表坑、`keyed` 按编号对号入座 |
| `register(options, component?)` | 往槽位里放页面/入口，返回注销函数 |
| `inject(name, fn)` | 等槽位声明后再执行注册，不怕插件顺序乱 |
| `renderSlot(name, props, opts)` | 把槽位里的组件渲染成 DOM 片段，**只有声明者/渲染者调它** |
| `entriesOfSlot(name)` | 读列表槽位当前条目（列表按 `order` 排序） |
| `subscribe(name, fn)` | 订阅槽位变化，返回取消订阅函数 |

本项目一共四个槽位：

| 槽位 | 类型 | 谁声明 | 谁注册 | 干嘛的 |
| --- | --- | --- | --- | --- |
| `root` | single | `ui-layout` | `ui-layout` 注册 `AppFrame` | 整个界面最外层 |
| `sidebar` | single | `ui-layout` | `ui-sidebar` | 左侧导航栏容器 |
| `main` | keyed | `ui-layout` | `ui-layout`（conversation）、`ui-plugin-manager`、`ui-demo-panel`、`ui-demo-a-panel` | 主区域页面，按 key 切换 |
| `sidebar.panellist` | list | `ui-sidebar` | 三个面板插件 | 左侧入口列表，`ui-sidebar` 自己读并画成按钮 |

**配对约定**：往 `main` 注册时的 `key`，必须和往 `sidebar.panellist` 注册时的 `id` 相同。不一致的话，点击入口时 `layout.selectPanel` 会报错：

```
layout.selectPanel: main panel "xxx" is not registered
```

这是故意留的报错，帮你早点发现编号对不上。

### 5. 插件启停：真实可观察的 `effect` 清理

`src/web/boot.ts` 额外提供两个服务/能力：

- `pluginControl`：`list()` / `disable(id)` / `enable(id)`；
- 全局函数 `window.__miniDispose()`：一次性销毁整个浏览器上下文（相当于页面退出）。

插件管理页（`ui-plugin-manager`）调用 `pluginControl`，把标记了 `mini.toggleable` 的插件列出来。

停用 `ui-demo-a-panel` 时控制台会打印：

```
[plugin] 开始销毁：ui-demo-a-panel
[ui-demo-a-panel] 已停止心跳定时器
[effect] 已清理：ui-demo-a-panel: 心跳定时器
[effect] 已清理：ui-demo-a-panel: 注册侧边栏入口
[effect] 已清理：ui-demo-a-panel: 注册 main 页面
[plugin] 已销毁：ui-demo-a-panel
```

顺序是**后登记的先清理**：先停 5 秒心跳定时器，再摘侧边栏入口，最后摘 main 页面。再点「启用」会重新执行插件的 `apply`，入口和心跳恢复。

---

## 六、插件阵容一览

### Host 半边（Node）

| 插件 | inject | provide | 职责 |
| --- | --- | --- | --- |
| `host-modules` | `hostRows` | `browserManifest` | 读最终插件行和 `plugin.json`，生成浏览器插件名单 |
| `host-webserver` | `browserManifest` | — | HTTP 服务：首页注入 `__DSH_BOOT__`、发插件 `client.js`、发静态文件；退出时关服务 |

### 浏览器半边

| 插件 | inject | provide / 声明 | 职责 |
| --- | --- | --- | --- |
| `ui-slots` | — | `slots` 服务 | 槽位注册表 |
| `ui-renderer` | `slots` | `uiRenderer` 服务 | 唯一挂载入口：`mount(container)` 只渲染 `root` |
| `ui-layout` | `slots` | 声明 `root`/`sidebar`/`main`；提供 `layout` 服务 | 布局框架 `AppFrame`、`selectPanel`、默认 conversation 页 |
| `ui-sidebar` | `slots`, `layout` | 声明 `sidebar.panellist` | 画左侧导航栏，收集入口列表 |
| `ui-plugin-manager` | `slots`, `pluginControl` | 注册 main `plugins` + 入口 `plugins`（order 0） | 插件管理页 + 启停按钮 |
| `ui-demo-panel` | `slots` | 注册 main `demo` + 入口 `demo`（order 10） | 最小演示面板 |
| `ui-demo-a-panel` | `slots` | 注册 main `demo-a` + 入口 `demo-a`（order 20） | 可停用演示面板 + 心跳定时器 |

> 正式启动顺序不是按表格从上到下，而是由依赖决定：`ui-slots` 先提供 `slots`，`ui-renderer`、`ui-layout` 等才能激活。

---

## 七、跟着 `ui-demo-a-panel` 走完全程

1. `bundles/web-app/cordis.patch.yml` 里有一行 `ui-demo-a-panel`；
2. `host-modules` 读它的 `plugin.json`，发现 `dsh.client.platform === 'web'`，写进 `window.__DSH_BOOT__`；
3. 浏览器 `boot.ts` 看到名单里有它，`import('/plugins/ui-demo-a-panel/client.js')`；
4. 模块导出 `inject = ['slots']`，等 `ui-slots` 提供 `slots` 服务后执行 `apply(scope)`；
5. `apply` 里用 `ctx.effect` 做了三件事：
   - `main` 槽位注册 `key: 'demo-a'` 的页面；
   - `sidebar.panellist` 槽位注册 `id: 'demo-a'`、`order: 20`、`label: '我的演示a'` 的入口；
   - 启动一个 5 秒心跳定时器，并登记 `clearInterval` 清理；
6. `ui-sidebar` 收到入口列表变化，重画导航，多出一行「我的演示a」；
7. 点击它 → `layout.selectPanel('demo-a')` → 检查 `main` 里有 `key='demo-a'` → `AppFrame` 重画主区域 → `DemoPage` 出现；
8. 在插件管理页点「停用」→ 三个清理函数倒序执行 → 入口消失、心跳停止；
9. 点「启用」→ 重新执行 `apply` → 入口和心跳回来。

---

## 八、怎么读代码（建议倒着读）

别从 `main.mjs` 开始啃，容易迷路。按「界面 → 注册 → 渲染 → 启动」倒推：

1. **最小插件** `src/plugins/ui-demo-panel/client.jsx`：两次 `slots.register`，看懂它就看懂了所有入口；
2. **侧边栏怎么接客** `src/plugins/ui-sidebar/client.jsx`：`entriesOfSlot`、`selectPanel`、`subscribe`；
3. **舞台怎么换节目** `src/plugins/ui-layout/client.jsx`：三个 `declare`、`AppFrame`、带 `entryKey` 的 `renderSlot`；
4. **拼图板本身** `src/shared/slots.js`：`declare` / `register` / `inject` / `renderSlot` 的实现；
5. **插件运行时** `src/shared/context.js` + `src/web/boot.ts`：`provide` / `inject` / `plugin` / `scope` / `effect`；
6. **物业** `src/host/main.mjs`、`patch.mjs`、`host-modules`、`host-webserver` 和三份 YAML。

读任何一条功能链时问自己三个问题：

- 这个组件是**谁注册**到哪个槽位的？
- 这个槽位是**谁声明**、谁 `renderSlot` 的？
- 它依赖的服务是**谁 provide** 的？

三问走完，任何功能都能定位。

小技巧：打开浏览器 Console 看插件激活顺序和 `[effect]` 日志；Network 面板能看到每个 `/plugins/<id>/client.js` 是单独请求的，而不是一个巨大的 `bundle.js`。

---

## 九、和真实 DeepSeek Harness 的对应关系

| dsh-mini | DeepSeek Harness |
| --- | --- |
| `bundles/*/cordis.patch.yml`、`profiles/web/cordis.patch.yml` | `packages/bundle/*/cordis.patch.yml`、profile 配置 |
| `src/host/main.mjs`、`patch.mjs` | `apps/cli`、`packages/boot/app-boot`、`vendor/include` |
| `src/shared/context.js` | `@deepseek-ai/cordis`（`vendor/cordis`） |
| `src/shared/slots.js` | `packages/client/ui-slots` |
| `src/shared/dom.js` | React + `ui-renderer` |
| `src/plugins/host-modules/host.mjs` | `packages/client/modules`（Node 半边） |
| `src/plugins/host-webserver/host.mjs` | `packages/host/webserver` + web-app 胶水插件 |
| `src/web/boot.ts` | `packages/client/web/src/boot.ts` + `boot-client.ts` + `mount.ts` |
| `src/plugins/ui-*` | `packages/client/ui-*` |

真实版在同样的骨架上多了：Cordis Loader、Fiber 状态机、启动页与启动审计、预取、React 渲染器、Session/权限/Remote、多语言、构建与热更新等。

---

## 十、常见问题快问快答

**Q：`App.tsx` 在哪？**
A：不存在。`root` 槽位上注册的 `AppFrame` 就是根组件，只不过它由 `ui-layout` 插件提供，理论上可以替换。

**Q：路由在哪？**
A：没有 URL 路由。主区域切换就是 `layout.activePanelId` 变了，再按这个 id 去 `main` 槽位取组件。

**Q：为什么不把所有插件 import 到 `main.js`？**
A：因为插件是「按名单开业」的。加一行 YAML 就多一个插件，删一行就少一个，宿主代码一行不用改。

**Q：为什么改完代码刷新就能看到？**
A：`host-webserver` 每次都从磁盘读 `client.js` 和静态文件，浏览器动态 import 也没有长期缓存。

**Q：`slots.register` 已经返回注销函数了，为什么还要 `ctx.effect` 包一层？**
A：注销函数只管把条目从槽位里摘掉；`ctx.effect` 负责把「摘掉」这件事登记到当前插件的生命周期里，插件销毁时自动执行。两者组合起来才是完整的「注册 + 自动回收」。

**Q：为什么 `ui-sidebar` 用 `slots.inject('sidebar', ...)`，而不是直接 `slots.register`？**
A：`sidebar` 槽位由 `ui-layout` 声明，插件加载顺序不保证谁先谁后；`slots.inject` 会等槽位声明后再注册。

---

## 十一、动手 3 分钟

1. **加一个入口**：复制 `src/plugins/ui-demo-a-panel` 为 `ui-x-panel`，改目录名、`plugin.json` 的 `name`、`PANEL_ID` 和文案，在 `bundles/web-app/cordis.patch.yml` 的 `insert:` 末尾加：

   ```yaml
       - id: ui-x-panel
         name: ui-x-panel
   ```

   重启 `npm start`。

2. **关掉一个入口**：在 `profiles/web/cordis.patch.yml` 取消注释 `ui-demo-panel` 的 `disabled: true`，重启后侧边栏少一行。

3. **观察生命周期**：打开「插件」页，停用/启用「我的演示a」，对照 Console 里的清理日志；也可以在 Console 执行 `__miniDispose()` 看整个页面一次性退场。

4. **故意写错编号**：把某个插件 `main` 的 `key` 改成别的值，点击入口看 `layout.selectPanel: main panel "..." is not registered` 报错。

---

> 读完这篇，再回到 [01-scope与apply参数详解.md](./01-scope与apply参数详解.md)，你就能把「整体架构」和「插件上下文细节」两块拼起来了。
