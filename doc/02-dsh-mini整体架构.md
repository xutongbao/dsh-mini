# dsh-mini 整体架构：一个「没有 App.tsx」的 SPA 是怎么跑起来的

> 这篇是 dsh-mini 的总览图。建议先通读一遍建立整体印象，再按文末的阅读顺序进入具体文件。
> 想深入看插件上下文，可以接着读 [01-scope与apply参数详解.md](./01-scope与apply参数详解.md)。

---



## 一、dsh-mini 是什么

dsh-mini 是一个**极小的 DeepSeek Harness 前端架构复刻版**。

它不追求功能完整，只保留 DSH 最核心的五件事：

1. **`cordis.patch.yml` 插件清单**：用配置决定这次启动有哪些插件；
2. **双半边插件**：一个插件可以同时有 Host 半边（Node）和浏览器半边（`client.tsx` 源码 → 打包后的 `lib/client.js`）；
3. **启动名单注入**：Host 扫描清单，把浏览器插件名单写进 `window.__DSH_BOOT__`；
4. **迷你 Cordis**：`provide` / `inject` / `plugin` / `effect`，按依赖激活、按插件清理；
5. **槽位（slot）拼界面**：`ui-renderer` 只渲染 `root`，其他页面通过注册槽位挂进去。

界面和构建方式和真实 DSH 对齐：

- **React 19 + TypeScript/TSX**：浏览器插件源码是 `client.tsx` / `client.ts`，用 JSX 写界面；
- **tsdown（Rolldown）打包插件**：每个插件生成 `src/plugins/<id>/lib/client.js`，内容是调用 `window.__ModuleLoader__.load({ id, factory, provides })` 的闭包工厂；
- **共享模块表**：`ui-react` 声明 `immediately: true` 最先加载，把 `react`、`react-dom/client`、`react/jsx-runtime` 放进模块表，其它插件 bundle 里的 `require("react")` 都从这张表取；
- **Vite 构建 Web 外壳**：`src/web` 构建到 `dist/web/`，外壳本身不 import React。

为了把代码压到最少，它省略了：

- 真实 DSH 的独立 npm 包、分块拆包、CSS 处理、HMR、预取等构建工程；
- Cordis Loader / Fiber、Session、权限、Remote API、多语言、样式系统。

> React 与构建方式的变化见 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 和 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)。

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

② 浏览器启动：dist/web/assets/*.js（由 src/web/boot.ts 经 Vite 打包）
        │
        ├─ 读 window.__DSH_BOOT__，拿到浏览器插件名单
        ├─ 创建模块表 window.__ModuleLoader__ 和浏览器上下文 ctx
        ├─ 先加载 immediately 插件 ui-react → 把 React 放进共享模块表
        ├─ 再加载其它 /plugins/<id>/client.js bundle → 从模块表取 exports → ctx.plugin(def)
        ├─ 按 inject 依赖自动激活插件
        └─ 等 uiRenderer 服务就绪 → uiRenderer.mount(#root)（React createRoot）

③ 界面渲染（React）
        │
        └─ renderSlot('root') 返回 <SlotOutlet name="root" />
             └─ AppFrame（由 ui-layout 注册的 React 组件）
                  ├─ renderSlot('sidebar')  → 导航栏（SidebarRoot 订阅 sidebar.panellist）
                  └─ renderSlot('main', …, { entryKey: 当前面板 id })
```

点击侧边栏某个入口：

```
点击「我的演示a」
  → layout.selectPanel('demo-a')
  → 检查 main 槽位里有没有 key='demo-a' 的页面
  → layout 通知订阅者 → AppFrame 的 useSyncExternalStore 触发 React 重新渲染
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
    │   ├── context.ts                 # 迷你 Cordis（provide/inject/plugin/effect）
    │   └── slots.tsx                  # 迷你槽位系统（renderSlot 返回 React 元素）
    ├── web/
    │   ├── index.html                 # Vite 页面壳模板
    │   ├── boot.ts                    # 浏览器启动内核（加载 bundle + 模块表）
    │   ├── module-table.ts            # 迷你 __ModuleLoader__ / 共享模块表
    │   └── styles.css
    └── plugins/
        ├── host-modules/              # Host：生成浏览器插件名单
        ├── host-webserver/            # Host：HTTP 服务 + 注入 __DSH_BOOT__ + 发 dist/web 和插件 bundle
        ├── ui-react/                  # 浏览器：提供 React 到共享模块表（immediately: true）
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
  "dsh": { "client": { "platform": "web", "entry": "client.js" } }
}
```

- 有 `host` 字段：Host 加载它的 Node 半边；
- 有 `dsh.client` 字段：`host-modules` 把它收进浏览器名单，浏览器加载它打包后的 `lib/client.js`；
- 有 `dsh.client.immediately: true`：它最先加载（`ui-react` 靠这个把 React 放进共享模块表）；
- 有 `mini.toggleable: true`：它才会出现在插件管理页的启停列表里。

浏览器源码是 `client.tsx` / `client.ts`，构建后生成 `lib/client.js`。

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
└─────────────────────┘                  │ ui-*-panel/client.tsx│
                                         └──────────────────────┘
```

Host 不执行浏览器插件，只是把 tsdown 打包后的 `lib/client.js` 通过 HTTP 发给浏览器；浏览器用 `<script>` 加载 bundle，bundle 执行时向 `__ModuleLoader__` 登记工厂，再由 boot 从模块表取出 `inject` / `apply`。

### 3. 迷你 Cordis：插件怎么被激活

`src/shared/context.ts` 只有 100 多行，记住四个动作：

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

`src/shared/slots.tsx` 是一个迷你注册表：

| API | 作用 |
| --- | --- |
| `declare(name, kind)` | 声明一个槽位。`single` 单人坑、`list` 列表坑、`keyed` 按编号对号入座 |
| `register(options, component?)` | 往槽位里放页面/入口，返回注销函数 |
| `inject(name, fn)` | 等槽位声明后再执行注册，不怕插件顺序乱 |
| `renderSlot(name, props, opts)` | 返回一个 React 元素 `<SlotOutlet />`，由 React 选出组件并渲染，**只有声明者/渲染者调它** |
| `entriesOfSlot(name)` | 读列表槽位当前条目快照（列表按 `order` 排序，内容没变时返回同一个数组） |
| `subscribe(name, fn)` | 订阅槽位变化，返回取消订阅函数（`useSyncExternalStore` 内部用它） |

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
| `host-webserver` | `browserManifest` | — | HTTP 服务：首页注入 `__DSH_BOOT__`、发插件 `lib/client.js`、发 `dist/web` 构建产物；退出时关服务 |

### 浏览器半边

| 插件 | inject | provide / 声明 | 职责 |
| --- | --- | --- | --- |
| `ui-react` | — | 向共享模块表提供 React / ReactDOM / JSX runtime（`immediately: true`） | 让所有插件共享同一份 React 19 |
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
3. 浏览器 `boot.ts` 先加载 `ui-react` 提供 React，然后为 `ui-demo-a-panel` 插入 `<script src="/plugins/ui-demo-a-panel/client.js">` 加载打包产物，再从模块表 `import(id)` 取出 `inject` / `apply`；
4. 模块导出 `inject = ['slots']`，等 `ui-slots` 提供 `slots` 服务后执行 `apply(scope)`；
5. `apply` 里用 `ctx.effect` 做了三件事：
   - `main` 槽位注册 `key: 'demo-a'` 的页面；
   - `sidebar.panellist` 槽位注册 `id: 'demo-a'`、`order: 20`、`label: '我的演示a'` 的入口；
   - 启动一个 5 秒心跳定时器，并登记 `clearInterval` 清理；
6. `ui-sidebar` 的 `SidebarRoot` 通过 `useSyncExternalStore` 收到入口列表变化，React 自动重新渲染导航，多出一行「我的演示a」；
7. 点击它 → `layout.selectPanel('demo-a')` → 检查 `main` 里有 `key='demo-a'` → `AppFrame` 通过 `useSyncExternalStore` 收到通知并重新渲染 → `<DemoPage />` 出现；
8. 在插件管理页点「停用」→ 三个清理函数倒序执行 → 入口消失、心跳停止；
9. 点「启用」→ 重新执行 `apply` → 入口和心跳回来。

---

## 八、怎么读代码（建议倒着读）

别从 `main.mjs` 开始啃，容易迷路。按「界面 → 注册 → 渲染 → 启动」倒推：

1. **最小插件** `src/plugins/ui-demo-panel/client.tsx`：两次 `slots.register`，看懂它就看懂了所有入口；
2. **构建与模块表** `scripts/tsdown.client.ts` + `src/plugins/ui-react/client.ts` + `src/web/module-table.ts`：插件 bundle 怎么包装、React 怎么进共享模块表；
3. **启动内核** `src/web/boot.ts`：加载 `ui-react` 和其它 bundle、从模块表取 exports、交给迷你 Cordis；
4. **侧边栏怎么接客** `src/plugins/ui-sidebar/client.tsx`：`useSyncExternalStore`、`entriesOfSlot`、`selectPanel`；
5. **舞台怎么换节目** `src/plugins/ui-layout/client.tsx`：三个 `declare`、`AppFrame`、`layout.getSnapshot/subscribe`、带 `entryKey` 的 `renderSlot`；
6. **拼图板和 React 渲染** `src/shared/slots.tsx` + `src/plugins/ui-renderer/client.tsx`：`declare` / `register` / `inject` / `renderSlot` 和 `createRoot` 挂载；
7. **插件运行时** `src/shared/context.ts` + `src/web/boot.ts`：`provide` / `inject` / `plugin` / `scope` / `effect`；
8. **物业** `src/host/main.mjs`、`patch.mjs`、`host-modules`、`host-webserver`、`tsdown.config.ts`、`vite.config.ts` 和三份 YAML。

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
| `src/shared/context.ts` | `@deepseek-ai/cordis`（`vendor/cordis`） |
| `src/shared/slots.tsx` | `packages/client/ui-slots` |
| `src/plugins/ui-react/` | `packages/client/ui-react` |
| `scripts/tsdown.client.ts`、`tsdown.config.ts` | `packages/client/tsdown.client.ts` + 各插件 `tsdown.config.ts` |
| `vite.config.ts`、`src/web` | `apps/web/vite.config.ts`、`packages/client/web` |
| `src/web/module-table.ts` | `packages/client/modules` |
| `src/plugins/host-modules/host.mjs` | `packages/client/modules`（Node 半边） |
| `src/plugins/host-webserver/host.mjs` | `packages/host/webserver` + web-app 胶水插件 |
| `src/web/boot.ts` | `packages/client/web/src/boot.ts` + `boot-client.ts` + `mount.ts` |
| `src/plugins/ui-*` | `packages/client/ui-*` |

mini 已经使用 React 19 + TypeScript/TSX + tsdown + Vite + 共享模块表；真实版在同样的骨架上还多了：独立 npm 包与分块、Cordis Loader、Fiber 状态机、启动页与启动审计、预取、带 `hooks` 绑定的渲染器、Session/权限/Remote、多语言、热更新等。

---

## 十、常见问题快问快答

**Q：`App.tsx` 在哪？**
A：不存在。`root` 槽位上注册的 `AppFrame` 就是根组件，只不过它由 `ui-layout` 插件提供，理论上可以替换。

**Q：路由在哪？**
A：没有 URL 路由。主区域切换就是 `layout.activePanelId` 变了，再按这个 id 去 `main` 槽位取组件。

**Q：为什么不把所有插件 import 到 `main.js`？**
A：因为插件是「按名单开业」的。加一行 YAML 就多一个插件，删一行就少一个，宿主代码一行不用改。

**Q：为什么改完代码刷新就能看到？**
A：浏览器插件加载的是构建产物，改完 `client.tsx` 后要重新执行 `npm run build` 或 `npm start`；`host-webserver` 每次都从磁盘读 `lib/client.js` 和 `dist/web/` 文件。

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
