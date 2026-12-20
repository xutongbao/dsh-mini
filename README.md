# dsh-mini：照着 DeepSeek Harness 搭的迷你学习项目

这个项目的目标是：**用尽量少的代码，复刻 DeepSeek Harness（DSH）前端的核心架构**，方便你对照学习。

它保留了 DSH 最关键的五个机制：

1. `cordis.patch.yml` 插件清单（`insert` 插入行、按 `id` 覆盖、分层叠加）
2. 一个插件分 **Host 半边（Node）** 和 **浏览器半边（client.js）** 两半
3. Host 扫描清单生成 `window.__DSH_BOOT__`，浏览器按名单逐个加载插件
4. 浏览器里有迷你 Cordis 上下文：`provide` 提供服务，`inject` 等依赖就绪再激活插件
5. 界面靠 **槽位（slot）** 拼起来：`ui-renderer` 只渲染 `root`，其他组件往槽位里注册

为了保持代码量小，做了几处简化：

- 不用 React，用原生 DOM 代替（`src/shared/dom.js`），组件写法从 JSX 变成 `h('div', ...)`；
- 不用 TypeScript、不用 tsdown 打包，浏览器直接加载 ESM 文件；
- 不做成 monorepo，所有插件放在一个目录下；
- 没有 Session、权限、Remote 等复杂模块，只保留「插件清单 → 启动 → 槽位渲染 → 面板切换」。

---

## 快速开始

要求：Node.js 18 以上。

```bash
npm install
npm start
```

看到下面的输出后，打开浏览器：

```
[host] 组合后的插件行：host-webserver, host-modules, ui-slots, ...
[host-modules] 浏览器插件名单：ui-slots, ui-locale, ui-renderer, ui-layout, ui-sidebar, ui-plugin-manager, ui-demo-panel
[host-webserver] 已启动：http://127.0.0.1:3100
```

打开 <http://127.0.0.1:3100> ，你会看到：

- 左侧栏有「插件」「我的演示」两个入口；
- 点击「插件」显示插件列表（数据来自 Host 的 `/api/rows`）；
- 点击「我的演示」显示可以点 +1 的演示页；
- 左下角按钮可以切换中文 / English；
- 点击左上角品牌名回到默认对话页。

建议同时打开浏览器开发者工具的 Console 和 Network 面板，能看到插件依次激活、逐个加载 `client.js` 的过程。

---

## 和 DSH 的对应关系

| 迷你项目（dsh-mini） | DeepSeek Harness（DSH） | 作用 |
| --- | --- | --- |
| `bundles/base/cordis.patch.yml` | `packages/bundle/base/cordis.patch.yml` | 基础层插件行 |
| `bundles/web-app/cordis.patch.yml` | `packages/bundle/web-app/cordis.patch.yml` | Web 层：覆盖配置 + 插入 Web 插件行 |
| `profiles/web/cordis.patch.yml` | 运行时的 `$DSH_HOME/profiles/web/cordis.patch.yml` | 用户层：优先级最高，可禁用/覆盖插件 |
| `src/host/main.mjs` | `apps/cli` + `packages/boot/app-boot` | Host 启动：组装插件行、加载 Host 插件 |
| `src/host/patch.mjs` | `vendor/include/src/patch.ts` | 补丁算法（insert / 按 id 覆盖） |
| `src/shared/context.js` | `@deepseek-ai/cordis` | 迷你插件容器：provide / inject / effect / plugin |
| `src/shared/slots.js` | `packages/client/ui-slots` | 迷你槽位系统：declare / register / renderSlot |
| `src/plugins/host-modules` | `packages/client/modules`（Node 半边） | 扫描插件行，生成 `window.__DSH_BOOT__` |
| `src/plugins/host-webserver` | `packages/host/webserver` + `web-app` 胶水插件 | HTTP 服务、注入启动清单、发送插件脚本 |
| `src/web/boot.js` | `packages/client/web/src/boot.ts` | 浏览器启动内核：读名单、加载插件、挂载渲染器 |
| `src/plugins/ui-renderer` | `packages/client/ui-renderer` | 唯一真正操作 DOM 的渲染器 |
| `src/plugins/ui-layout` | `packages/client/ui-layout` | `root` / `sidebar` / `main` 槽位、`selectPanel` |
| `src/plugins/ui-sidebar` | `packages/client/ui-sidebar` | 侧边栏和 `sidebar.panellist` 入口列表 |
| `src/plugins/ui-plugin-manager` | `packages/client/ui-plugin-manager` | 「插件」面板：注册页面 + 入口 |
| `src/plugins/ui-demo-panel` | `packages/client/ui-demo-panel` | 「我的演示」面板：给你改着玩的示例 |

每个插件目录里都有 `plugin.json`：

- 有 `host` 字段的，Host 会加载它的 Node 半边；
- 有 `dsh.client` 字段的，会被 `host-modules` 收进浏览器插件名单。

---

## 启动后到底发生了什么

1. `npm start` 运行 `src/host/main.mjs`；
2. 依次读取 `bundles/base`、`bundles/web-app`、`profiles/web` 三个补丁文件，得到最终插件行；
3. Host 加载有 `host` 字段的插件：`host-modules` 和 `host-webserver`；
4. `host-modules` 扫描插件行，找到带 `dsh.client` 的行，生成浏览器清单；
5. `host-webserver` 启动服务，请求 `/` 时把 `window.__DSH_BOOT__` 注入到 `index.html`；
6. 浏览器执行 `src/web/boot.js`，读取名单，逐个 `import('/plugins/<id>/client.js')`；
7. 每个插件的 `apply(ctx)` 按 `inject` 依赖依次激活：
   - `ui-slots` 提供 `slots`；
   - `ui-locale` 提供 `locale`；
   - `ui-renderer` 提供 `uiRenderer`；
   - `ui-layout` 声明 `root`/`sidebar`/`main` 槽位，提供 `layout`，往 `root` 注册 `AppFrame`；
   - `ui-sidebar` 声明 `sidebar`/`sidebar.panellist` 槽位，注册 `SidebarRoot`；
   - `ui-plugin-manager`、`ui-demo-panel` 往 `main` 和 `sidebar.panellist` 注册自己的页面和入口；
8. 启动内核等 `uiRenderer` 就绪，调用 `mount(#root)`；
9. `ui-renderer` 只渲染 `root` 槽位，`AppFrame` 依次渲染 `sidebar` 和 `main`；
10. 点击侧边栏某一行 → 调用 `ctx.layout.selectPanel(id)` → `AppFrame` 用同一个 id 作为 `key` 去渲染 `main` 槽位里对应的页面。

---

## 目录结构

```
dsh-mini/
├── package.json
├── bundles/
│   ├── base/cordis.patch.yml          # 基础层插件行
│   └── web-app/cordis.patch.yml       # Web 层：覆盖配置 + 插入浏览器插件名单
├── profiles/
│   └── web/cordis.patch.yml           # 用户层：可以禁用/覆盖插件
└── src/
    ├── host/
    │   ├── main.mjs                   # Host 启动入口
    │   └── patch.mjs                  # 迷你补丁算法
    ├── shared/
    │   ├── context.js                 # 迷你 Cordis（provide / inject / effect / plugin）
    │   ├── slots.js                   # 迷你槽位系统
    │   └── dom.js                     # 极简 DOM 创建工具 h()
    ├── web/
    │   ├── index.html                 # 页面壳，Host 会往里面注入 __DSH_BOOT__
    │   ├── boot.js                    # 浏览器启动内核
    │   └── styles.css                 # 样式
    └── plugins/
        ├── host-modules/              # Host 插件：生成浏览器插件名单
        ├── host-webserver/            # Host 插件：HTTP 服务 + 注入启动数据
        ├── ui-slots/                  # 浏览器插件：槽位服务
        ├── ui-locale/                 # 浏览器插件：多语言服务
        ├── ui-renderer/               # 浏览器插件：唯一渲染入口
        ├── ui-layout/                 # 浏览器插件：框架、根槽位、面板切换
        ├── ui-sidebar/                # 浏览器插件：侧边栏、入口列表收集
        ├── ui-plugin-manager/         # 浏览器插件：插件管理面板
        └── ui-demo-panel/             # 浏览器插件：示例面板（推荐从这里开始改）
```

---

## 建议的阅读顺序

第一次看，别从 `host` 开始，按「界面 → 注册 → 渲染」倒着看：

1. `src/plugins/ui-demo-panel/client.js`：最小、注释最全，看懂「注册页面 + 注册入口」；
2. `src/plugins/ui-sidebar/client.js`：看 `sidebar.panellist` 怎么被收集、排序、画成一行行按钮；
3. `src/plugins/ui-layout/client.js`：看槽位怎么声明、`selectPanel` 怎么切换 `main`；
4. `src/shared/slots.js`：看槽位注册表的实现（百来行）；
5. `src/web/boot.js` + `src/shared/context.js`：看浏览器怎么加载插件、按依赖激活；
6. `src/host/main.mjs` + `src/host/patch.mjs` + `bundles/*.yml`：看 Host 怎么组装插件行；
7. `src/plugins/host-modules/host.mjs` + `host-webserver/host.mjs`：看 `__DSH_BOOT__` 从哪来。

---

## 动手练习

改完代码后刷新浏览器即可（Host 插件改动需要重启 `npm start`）。

**练习 1：改演示面板的文字和图标**
打开 `src/plugins/ui-demo-panel/client.js`，修改 `locales` 里的 `panel` / `title`，或者把 `order` 从 `10` 改成 `-1`，刷新看侧边栏顺序变化。

**练习 2：禁用「我的演示」入口**
打开 `profiles/web/cordis.patch.yml`，取消注释：

```yaml
- id: ui-demo-panel
  disabled: true
```

重启 `npm start`，侧边栏只剩「插件」。再去点「插件」页面，会看到 `ui-demo-panel` 状态变成「禁用」。

**练习 3：新增一个自己的插件**
复制 `src/plugins/ui-demo-panel` 为 `src/plugins/ui-my-panel`，修改：

- `plugin.json` 的 `name` 改成 `ui-my-panel`；
- `client.js` 里 `PANEL_ID` 改成 `'my-panel'`，改文案；
- 在 `bundles/web-app/cordis.patch.yml` 的 `insert:` 末尾加一行：

```yaml
    - id: ui-my-panel
      name: ui-my-panel
```

重启 `npm start`，侧边栏就会出现新入口。如果 `main` 的 `key` 和 `sidebar.panellist` 的 `id` 不一致，点击时会看到 `layout.selectPanel: main panel "..." is not registered` 报错。

**练习 4：加一门语言或加一个参数**
在 `ui-locale/client.js` 里把 `setActive` 改成循环切换 `zh` / `en`，或给 `t('...', { count })` 加更多占位符。

**练习 5：观察数据流**
点开「插件」页时，浏览器 Network 会多一个 `/api/rows` 请求；打开 Console 能看到每个插件激活的日志。也可以直接访问 <http://127.0.0.1:3100/api/rows> 和查看页面源码里的 `window.__DSH_BOOT__`。

---

## 和 DSH 的主要差异（避免混淆）

- DSH 组件是 React 组件，靠 `ui-renderer` 里的 React 根节点渲染；迷你项目用原生 DOM，但「只有 renderer 调 `renderSlot('root')`」这个结构一致。
- DSH 每个插件是独立 npm 包，由 tsdown 打成 `lib/client.js`；迷你项目是单个目录下的 `client.js`，由 Host 静态发送。
- DSH 的 `ctx.slots.inject` 和 Cordis 服务注入有完整实现；迷你项目只保留最核心的「依赖就绪后执行」。
- DSH 里有 Session、权限、Remote API、样式系统等大量生产级能力，迷你项目刻意省略，只留下架构骨架。
