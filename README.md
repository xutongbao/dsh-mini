# dsh-mini：照着 DeepSeek Harness 搭的迷你学习项目

用尽量少的代码复刻 DeepSeek Harness（DSH）前端的核心架构，方便对照学习。

保留的核心机制：

1. `cordis.patch.yml` 插件清单：`insert` 插入行、按 `id` 覆盖、多层叠加；
2. 一个插件可以分 Host 半边（Node）和浏览器半边（TSX 源码 → `lib/client.js`）；
3. Host 扫描清单生成 `window.__DSH_BOOT__`，浏览器按名单加载插件 bundle；
4. 浏览器里的迷你 Cordis 上下文：`provide` 提供服务，`inject` 等依赖就绪再激活插件；
5. 界面靠槽位（slot）拼起来：`ui-renderer` 只渲染 `root`，其他组件往槽位里注册；
6. React 19 + TypeScript/TSX + 打包工具：
   - 每个浏览器插件用 **tsdown（Rolldown）** 打包成闭包工厂 `lib/client.js`，执行时调用 `window.__ModuleLoader__.load({ id, factory, provides })`；
   - Web 外壳由 **Vite** 构建到 `dist/web/`；
   - `ui-react` 插件声明 `immediately: true`，最先加载，把 `react`、`react-dom/client`、`react/jsx-runtime` 放进共享模块表，所有插件共享同一份 React。

和真实 DSH 的构建方式保持一致：插件 bundle 不打包 React，而是保留 `require("react")`，由浏览器模块表在运行时提供；CSS 和共享源码按需打包；Host 端仍用纯 Node JS（真实 DSH 的 Host 是 TypeScript），其他如 Cordis Loader、Session/权限/Remote、打包优化等仍做了简化。

## 运行

要求 Node.js >= 24（Host 端直接 `import` 了 `src/shared/context.ts`，依赖 Node 原生的 TypeScript 类型擦除）。

```bash
npm install
npm start
```

`npm start` 会先执行构建再启动服务：

```bash
npm run build:plugins   # tsdown 打包所有浏览器插件到 src/plugins/<id>/lib/client.js
npm run build:web       # Vite 构建 Web 外壳到 dist/web/
node src/host/main.mjs  # 启动 Host
```

打开 <http://127.0.0.1:3100>：左侧有「插件」「我的演示」「我的演示a」三个入口，点击切换主区域页面。建议打开浏览器 Console，能看到每个插件的激活顺序。

也可以分开执行：

- `npm run build`：只构建（插件 + 外壳）
- `npm run serve`：只启动 Host（需要先 build 过）
- `npm run typecheck`：TypeScript 类型检查

## 目录结构

```
dsh-mini/
├── bundles/
│   ├── base/cordis.patch.yml          # 基础层插件行
│   └── web-app/cordis.patch.yml       # Web 层：覆盖配置 + 插入浏览器插件名单（含 ui-react）
├── profiles/web/cordis.patch.yml      # 用户层：优先级最高，可禁用插件
├── scripts/
│   └── tsdown.client.ts               # 插件 bundle 的 tsdown 预设（闭包工厂包装、React 外置）
├── tsdown.config.ts                   # 扫描 src/plugins/*/client.tsx 并逐个打包
├── vite.config.ts                     # Vite 构建 Web 外壳（src/web → dist/web）
├── tsconfig.json
└── src/
    ├── host/
    │   ├── main.mjs                   # Host 启动入口：组装插件行、加载 Host 插件
    │   └── patch.mjs                  # 迷你补丁算法（insert / 按 id 覆盖）
    ├── shared/
    │   ├── context.ts                 # 迷你 Cordis（provide / inject / plugin / effect）
    │   └── slots.tsx                  # 迷你槽位系统（declare / register / renderSlot，JSX）
    ├── web/
    │   ├── index.html                 # Vite 页面壳模板
    │   ├── boot.ts                    # 浏览器启动内核（模块表 + 加载插件 bundle）
    │   ├── module-table.ts            # 迷你 __ModuleLoader__ / 共享模块表
    │   └── styles.css
    └── plugins/
        ├── host-modules/              # Host：扫描插件行，生成浏览器名单与 bundle 路径
        ├── host-webserver/            # Host：HTTP 服务、注入 __DSH_BOOT__、发 dist/web 和插件 bundle
        ├── ui-react/                  # 浏览器：提供 React 到共享模块表（immediately: true）
        ├── ui-slots/                  # 浏览器：槽位服务
        ├── ui-renderer/               # 浏览器：唯一渲染入口（React createRoot）
        ├── ui-layout/                 # 浏览器：root/sidebar/main 槽位 + selectPanel
        ├── ui-sidebar/                # 浏览器：侧边栏 + 收集 sidebar.panellist
        ├── ui-plugin-manager/         # 浏览器：插件管理面板
        ├── ui-demo-panel/             # 浏览器：示例面板（推荐从这里开始改）
        └── ui-demo-a-panel/           # 浏览器：第二个示例面板（可停用/启用）
```

每个插件目录里的 `plugin.json` 声明它是哪半边：

- 有 `host` 字段：Host 加载它的 Node 半边；
- 有 `dsh.client` 字段：`host-modules` 把它收进浏览器插件名单，浏览器加载它打包后的 `lib/client.js`；
- 有 `dsh.client.immediately: true`：它会在其它插件之前加载（目前只有 `ui-react`）。

浏览器插件源码是 `client.tsx` / `client.ts`，构建后生成 `lib/client.js`（已加入 `.gitignore`，每次 `npm start` 会重新生成）。

## 和 DSH 的对应关系

| dsh-mini | DSH |
| --- | --- |
| `bundles/*/cordis.patch.yml`、`profiles/web/cordis.patch.yml` | `packages/bundle/*/cordis.patch.yml`、profile 配置 |
| `src/host/main.mjs`、`patch.mjs` | `apps/cli`、`packages/boot/app-boot`、`vendor/include` |
| `src/shared/context.ts` | `@deepseek-ai/cordis` |
| `src/shared/slots.tsx` | `packages/client/ui-slots` |
| `src/plugins/ui-react/` | `packages/client/ui-react`（向共享模块表提供 React / ReactDOM） |
| `scripts/tsdown.client.ts`、`tsdown.config.ts` | `packages/client/tsdown.client.ts` + 各插件包的 `tsdown.config.ts` |
| `vite.config.ts`、`src/web/` | `apps/web/vite.config.ts`、`packages/client/web` |
| `src/web/boot.ts`、`module-table.ts` | `packages/client/web/src/boot.ts`、`boot-client.ts`、`packages/client/modules` |
| `src/plugins/host-modules/host.mjs` | `packages/client/modules`（Node 半边） |
| `src/plugins/host-webserver/host.mjs` | `packages/host/webserver` + web-app 胶水插件 |
| `src/plugins/ui-*` | `packages/client/ui-*` |

## 启动流程

1. `npm start` 先执行 `npm run build`：
   - `tsdown` 扫描 `src/plugins/*/client.tsx` / `client.ts`，把每个浏览器插件打包成 `src/plugins/<id>/lib/client.js`，产物是调用 `window.__ModuleLoader__.load({ id, factory, provides })` 的闭包工厂；
   - 普通插件的 `react` / `react-dom` / `react/jsx-runtime` 保留成 `require(...)`，只有 `ui-react` 把 React 本体打进自己的 bundle；
   - `vite build` 把 `src/web/index.html`、`boot.ts`、`styles.css` 构建到 `dist/web/`；
2. 然后运行 `src/host/main.mjs`：
   - 依次应用 `bundles/base` → `bundles/web-app` → `profiles/web` 三份补丁，得到最终插件行；
   - Host 加载有 `host` 字段的插件：
     - `host-modules` 扫描插件行，找出带 `dsh.client` 的行，生成浏览器清单（含 `url`、`immediately`、`toggleable`）和每个插件的 `lib/client.js` 路径；
     - `host-webserver` 启动 HTTP 服务，访问 `/` 时把 `window.__DSH_BOOT__` 注入 `dist/web/index.html`；
3. 浏览器加载 `/assets/...` 的外壳脚本，执行 `boot.ts`：
   - 创建迷你模块表并挂到 `window.__ModuleLoader__`；
   - 先按名单加载 `immediately` 插件 `ui-react` 的 bundle，它的 `provides` 把 React 模块登记进共享模块表；
   - 再逐个用 `<script>` 加载其他插件 bundle `/plugins/<id>/client.js`，每个 bundle 执行时调用 `window.__ModuleLoader__.load(...)` 登记工厂；
   - 启动内核通过模块表执行工厂拿到 `inject` / `apply`，交给迷你 Cordis 按依赖激活（Console 会打印顺序）；
4. 最后等 `uiRenderer` 服务就绪，调用 `mount(#root)`，它用 React 19 的 `createRoot` 渲染 `root` 槽位；
5. `AppFrame` 是一个 React 组件，负责渲染 `sidebar` 和 `main`；点侧边栏某一行 → `layout.selectPanel(id)` → 订阅了 `layout` 的 React 组件自动重新渲染，用同一个 id 作为 `key` 渲染 `main` 槽位里的页面。

## 建议阅读顺序

1. `src/plugins/ui-demo-panel/client.tsx`：最小示例，看懂「注册 React 页面组件（JSX）+ 注册入口」；
2. `src/plugins/ui-react/client.ts` + `scripts/tsdown.client.ts`：React 怎么被放进共享模块表、插件 bundle 怎么包装成闭包工厂；
3. `src/web/module-table.ts` + `src/web/boot.ts`：`__ModuleLoader__` 和启动内核怎么加载、执行插件 bundle；
4. `src/plugins/ui-sidebar/client.tsx`：看 `sidebar.panellist` 怎么被收集、排序，并用 `useSyncExternalStore` 画成导航行；
5. `src/plugins/ui-layout/client.tsx`：看槽位声明、`layout` 服务订阅和 `selectPanel` 怎么切 `main`；
6. `src/plugins/ui-renderer/client.tsx` + `src/shared/slots.tsx`：React 根节点怎么挂载、`renderSlot` 怎么返回 React 元素；
7. `src/web/boot.ts` + `src/shared/context.ts`：浏览器怎么加载插件、按依赖激活；
8. `src/host/main.mjs` + `patch.mjs` + `bundles/*.yml`：Host 怎么组装插件行；
9. `src/plugins/host-modules/host.mjs` + `host-webserver/host.mjs`：`__DSH_BOOT__` 和构建产物从哪来。

## 动手练习

**练习 1：改演示面板**
改 `src/plugins/ui-demo-panel/client.tsx` 里的文字或把 `order: 10` 改成 `-1`，重新执行 `npm start`（会自动重新打包），看侧边栏顺序变化。

**练习 2：禁用一个入口**
打开 `profiles/web/cordis.patch.yml`，取消注释：

```yaml
- id: ui-demo-panel
  disabled: true
```

重启 `npm start`，侧边栏只剩「插件」和「我的演示a」。

**练习 3：新增自己的插件**
复制 `src/plugins/ui-demo-panel` 为 `src/plugins/ui-my-panel`，改 `plugin.json` 的 `name`、改 `client.tsx` 里的 `PANEL_ID` 和文案，再在 `bundles/web-app/cordis.patch.yml` 的 `insert:` 末尾加：

```yaml
    - id: ui-my-panel
      name: ui-my-panel
```

重启后侧边栏出现新入口。如果把 `main` 的 `key` 和 `sidebar.panellist` 的 `id` 写得不一致，点击时会报 `layout.selectPanel: main panel "..." is not registered`。

**练习 4：观察构建产物和模块表**
1. 运行 `npm run build` 后打开 `src/plugins/ui-sidebar/lib/client.js`：开头是 `window.__ModuleLoader__.load({ id: "ui-sidebar", factory: (require) => {`，里面能看到 `require("react")` 和 `require("react/jsx-runtime")`；
2. 打开 `src/plugins/ui-react/lib/client.js`：它没有 `require("react")`（React 本体打在里面），末尾有 `provides: { "react": ... }`；
3. 浏览器访问 <http://127.0.0.1:3100> 查看源码，找到 `window.__DSH_BOOT__`；在 Network 里看 `/plugins/<id>/client.js` 的加载顺序。

**练习 5：真实地停用 / 启用一个插件，观察 `ctx.effect` 清理**
1. 打开页面，点击左侧「插件」进入插件管理页；
2. 找到 `ui-demo-a-panel` 这一行，点击「停用」：
   - 侧边栏的「我的演示a」入口立刻消失；
   - 状态变成「已停用」，按钮变成「启用」；
   - Console 打印该插件的清理过程（后登记的先清理）：

   ```
   [plugin] 开始销毁：ui-demo-a-panel
   [ui-demo-a-panel] 已停止心跳定时器
   [effect] 已清理：ui-demo-a-panel: 心跳定时器
   [effect] 已清理：ui-demo-a-panel: 注册侧边栏入口
   [effect] 已清理：ui-demo-a-panel: 注册 main 页面
   [plugin] 已销毁：ui-demo-a-panel
   ```

3. 再点「启用」，入口重新出现，心跳定时器重新开始打印。

这里没有"假销毁"，而是真的停了插件：`ui-demo-a-panel` 用 `ctx.effect` 包住了两次槽位注册和一个 `setInterval`，停用插件时它的清理函数按相反顺序执行：`clearInterval` 停掉定时器，注销函数把 `main` 页面和侧边栏入口从槽位里摘掉。`plugin.json` 里写了 `"mini": { "toggleable": true }` 的插件才会出现在启停列表里。

另外也可以在 Console 执行 `__miniDispose()` 一次性销毁整个上下文（相当于整个页面退出），终端按 `Ctrl+C` 也能看到 Host 端 `host-webserver: 关闭 HTTP 服务` 的清理日志。

## 与 DSH 的差异

- 真实 DSH 每个插件是独立 npm 包、每个包有独立的 `tsdown.config.ts`，还会拆分 `client.<name>.js` 分块、处理 CSS、预取和 HMR；mini 把所有插件放在 `src/plugins/<id>`，用一个 `tsdown.config.ts` 逐个打包成单文件 `lib/client.js`。
- 真实 DSH 的 `ui-react` 把 React 拆到多个 chunk 里并在入口 `provides` 中懒加载；mini 把 React 打包进 `ui-react/lib/client.js` 一个文件，`provides` 直接返回它自己 exports 上的 React 对象。
- 真实 DSH 的模块表支持 chunk 依赖、异步 require、资源路径、隔离 realm 等；mini 的 `src/web/module-table.ts` 只保留「登记工厂 → provides 共享模块 → require 解析 → 缓存 exports」最核心的部分。
- 真实 DSH 的 Host 和插件包都用 TypeScript 编写并参与完整构建；mini 只把浏览器半边改成了 TypeScript/TSX，Host 仍是 `.mjs`。
- mini 还没有实现真实渲染器里的 `hooks: { panels } → usePanels` 自动绑定，组件直接用 `useSyncExternalStore` 订阅；也省略了多语言、Session、权限、Remote API、样式系统等能力。

更多说明见 [doc/07-从原生DOM到React19与DSH构建.md](doc/07-从原生DOM到React19与DSH构建.md)。
