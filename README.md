# dsh-mini：照着 DeepSeek Harness 搭的迷你学习项目

用尽量少的代码复刻 DeepSeek Harness（DSH）前端的核心架构，方便对照学习。

保留的五个核心机制：

1. `cordis.patch.yml` 插件清单：`insert` 插入行、按 `id` 覆盖、多层叠加；
2. 一个插件可以分 Host 半边（Node）和浏览器半边（`client.js`），也可以同时拥有两半（如 `host-hmr`）；
3. Host 扫描清单生成 `window.__DSH_BOOT__`，浏览器按名单逐个加载插件；
4. 浏览器里的迷你 Cordis 上下文：`provide` 提供服务，`inject` 等依赖就绪再激活插件；
5. 界面靠槽位（slot）拼起来：`ui-renderer` 只渲染 `root`，其他组件往槽位里注册。

为了让项目足够小，界面全部由 React 槽位渲染；所有浏览器插件都用 TypeScript 编写：画界面的插件使用 `client.tsx`（TypeScript + JSX），不画界面的 `ui-react`、`ui-slots` 使用 `client.ts`；它们都由 tsdown 去掉类型并转换 JSX，输出成 `lib/client.js` 后再加载。开发模式支持**插件级热替换**：保存 `client.ts` 或 `client.tsx` 后，Host 通过 SSE 通知浏览器销毁并重新加载对应插件，不需要刷新整页。Host 插件和其他后端代码继续使用普通 JS；浏览器外壳用 Vite 构建，入口 `boot.ts` 使用 TypeScript。要看完整实现，对照 `D:\source\deepseek-harness`。

## 运行

```bash
npm install
npm run typecheck   # 可选：检查 boot.ts 和所有 TypeScript 插件的类型
npm start           # 生产式启动：只构建一次，然后启动 Host
```

开发时推荐用一条命令启动：

```bash
npm run dev                      # 首次构建 + 监听插件源码 + 监听网页外壳 + 启动 Host
npm run dev -- --skip-build      # 跳过首次构建，直接启动监听和 Host（已有产物时更快）
```

`npm run dev` 会一次性启动三个常驻进程：插件监听、网页外壳监听和 Host。保存 `client.ts` 或 `client.tsx` 后：

- 面板插件（`ui-demo-panel`、`ui-demo-a-panel`、`ui-plugin-manager`）会在浏览器里被**插件级热替换**，不刷新整页；
- 基础插件（`host-hmr`、`ui-react`、`ui-slots`、`ui-renderer`、`ui-layout`、`ui-sidebar`）改动后会整页刷新；
- 修改 `src/web/*` 时 Vite 会重新构建网页外壳，需要手动刷新页面。

`--skip-build` 对应 DSH 的 `dev-web.ts --skip-build`：跳过启动时的一次性全量构建，适合已经有 `dist/` 和 `lib/` 产物、只是反复改代码时使用。按 `Ctrl+C` 会一起关闭所有子进程。

注意：

- 新增插件目录后，需要重新运行一次 `npm run dev`
- 如果改了 `plugin.json`、YAML 插件清单或 Host 代码，仍然需要重新运行 `npm run dev`
- 如果只想单独监听插件源码，也可以用 `npm run watch:plugins`

打开 <http://127.0.0.1:3100>：左侧有「插件」「我的演示」两个入口，点击切换主区域页面。建议打开浏览器 Console，能看到每个插件的激活顺序。

## 目录结构

```
dsh-mini/
├── vite.config.js                     # Vite：只打包网页外壳
├── tsdown.config.ts                   # tsdown：把 client.ts / client.tsx 转成 lib/client.js
├── tsconfig.json                      # TypeScript 类型检查配置
├── scripts/
│   └── dev.mjs                        # npm run dev：构建 + 监听 + 启动 Host
├── bundles/
│   ├── base/cordis.patch.yml          # 基础层插件行
│   └── web-app/cordis.patch.yml       # Web 层：覆盖配置 + 插入浏览器插件名单
├── profiles/web/cordis.patch.yml      # 用户层：优先级最高，可禁用插件
└── src/
    ├── host/
    │   ├── main.mjs                   # Host 启动入口：组装插件行、加载 Host 插件
    │   └── patch.mjs                  # 迷你补丁算法（insert / 按 id 覆盖）
    ├── shared/
    │   ├── context.js                 # 迷你 Cordis（provide / inject / plugin / effect）
    │   ├── slots.js                   # 迷你槽位系统（declare / register / renderSlot）
    │   ├── plugin-types.ts            # 浏览器插件的公共 TypeScript 类型
    │   └── asset-modules.d.ts         # 浏览器路径模块（/assets/*、/shared/*）的类型声明
    ├── web/
    │   ├── index.html                 # 页面壳
    │   ├── boot.ts                    # 浏览器启动内核
    │   ├── react-entry.js             # 共享 React 构建入口（打包成 /assets/react.js）
    │   └── styles.css
    └── plugins/
        ├── host-modules/              # Host：扫描插件行，生成浏览器名单
        ├── host-webserver/            # Host：HTTP 服务、注入 __DSH_BOOT__、提供自定义路由注册
        ├── host-hmr/                  # 双半边：Host 监听文件并通过 SSE 推送热更新；client.ts 接收并触发热替换
        ├── ui-react/                  # 浏览器：提供共享 React 服务（client.ts）
        ├── ui-slots/                  # 浏览器：槽位服务（client.ts）
        ├── ui-renderer/               # 浏览器：唯一渲染入口（client.tsx）
        ├── ui-layout/                 # 浏览器：root/sidebar/main 槽位 + selectPanel（client.tsx）
        ├── ui-sidebar/                # 浏览器：侧边栏 + 收集 sidebar.panellist（client.tsx）
        ├── ui-plugin-manager/         # 浏览器：插件管理面板（client.tsx）
        ├── ui-demo-panel/             # 浏览器：示例面板（client.tsx）
        └── ui-demo-a-panel/           # 浏览器：可停用示例面板（client.tsx）
```

每个插件目录里的 `plugin.json` 声明它是哪半边：

- 有 `host` 字段：Host 加载它的 Node 半边；
- 有 `dsh.client` 字段：`host-modules` 把它收进浏览器插件名单；
- 两个字段都有（例如 `host-hmr`）：同时作为 Host 插件和浏览器插件运行。

## 和 DSH 的对应关系

| dsh-mini | DSH |
| --- | --- |
| `bundles/*/cordis.patch.yml`、`profiles/web/cordis.patch.yml` | `packages/bundle/*/cordis.patch.yml`、profile 配置 |
| `src/host/main.mjs`、`patch.mjs` | `apps/cli`、`packages/boot/app-boot`、`vendor/include` |
| `src/shared/context.js` | `@deepseek-ai/cordis` |
| `src/shared/slots.js` | `packages/client/ui-slots` |
| `src/plugins/host-modules/host.mjs` | `packages/client/modules`（Node 半边） |
| `src/plugins/host-webserver/host.mjs` | `packages/host/webserver` + web-app 胶水插件 |
| `src/plugins/host-hmr/host.mjs` + `client.ts` | `packages/client/hmr`（Host 半边 + 浏览器半边，mini 用 SSE 简化） |
| `vite.config.js` | `apps/web/vite.config.ts`（只构建网页外壳，不打包插件） |
| `src/web/boot.ts` | `packages/client/web/src/boot.ts` |
| `src/plugins/ui-react` | `packages/client/ui-react` |
| `src/plugins/ui-*` | `packages/client/ui-*` |

## 启动流程

1. `npm start` 先执行 `npm run build:plugins`（用 tsdown 把插件的 `client.ts` / `client.tsx` 转成 `lib/client.js`），再执行 `npm run build:web`（`vite build` 把 `src/web/index.html`、`boot.ts`、`styles.css` 打包到 `dist/`，并把共享 React 打成 `dist/assets/react.js`），最后运行 `src/host/main.mjs`；
2. 依次应用 `bundles/base` → `bundles/web-app` → `profiles/web` 三份补丁，得到最终插件行；
3. Host 加载有 `host` 字段的插件：
   - `host-modules` 扫描插件行，找出带 `dsh.client` 的行，生成浏览器清单；
   - `host-webserver` 启动 HTTP 服务，访问 `/` 时把 `window.__DSH_BOOT__` 注入 `index.html`，并提供自定义路由注册；
   - `host-hmr` 注册 SSE 路由 `/__hmr`，用 `fs.watch` 监听每个浏览器插件的真实文件；
4. 浏览器执行 Vite 打包出的 `/assets/index-xxx.js`（源码是 `src/web/boot.ts`），读取名单，逐个 `import('/plugins/<id>/client.js')`；
5. 插件按 `inject` 依赖依次激活（Console 会打印顺序）；
6. 最后等 `uiRenderer` 服务就绪，调用 `mount(#root)`，它只渲染 `root` 槽位；
7. `AppFrame` 渲染 `sidebar` 和 `main`；点侧边栏某一行 → `layout.selectPanel(id)` → 用同一个 id 作为 `key` 渲染 `main` 槽位里的页面；
8. `host-hmr` 的浏览器半边（`client.ts`）连接 `/__hmr` 的 SSE：插件文件重新生成后收到 `rebuilt` 消息，调用 `boot.ts` 提供的 `appRuntime.reloadPlugin(id, rev)`；`boot.ts` 对面板插件执行 `dispose()` + 用 `?rev=` 重新 `import` + `ctx.plugin()`，实现插件级热替换。

## 建议阅读顺序

1. `src/plugins/ui-demo-panel/client.tsx`：最小示例，看懂「注册页面 + 注册入口」；
2. `src/plugins/ui-sidebar/client.tsx`：看 `sidebar.panellist` 怎么被收集、排序、画成导航行；
3. `src/plugins/ui-layout/client.tsx`：看槽位声明和 `selectPanel` 怎么切 `main`；
4. `src/shared/slots.js`：槽位注册表实现；
5. `src/web/boot.ts` + `src/shared/context.js`：浏览器怎么加载插件、按依赖激活；
6. `src/host/main.mjs` + `patch.mjs` + `bundles/*.yml`：Host 怎么组装插件行；
7. `src/plugins/host-modules/host.mjs` + `host-webserver/host.mjs`：`__DSH_BOOT__` 从哪来；
8. `src/plugins/host-hmr/host.mjs` + `src/plugins/host-hmr/client.ts` + `src/web/boot.ts` 的 `reloadPlugin`：插件级热替换怎么实现。

## 动手练习

**练习 1：改演示面板**
改 `src/plugins/ui-demo-panel/client.tsx` 里的文字或把 `order: 10` 改成 `-1`，重新执行 `npm start`（会自动重新生成 `lib/client.js`，再刷新浏览器）看侧边栏顺序变化。

**练习 2：禁用一个入口**
打开 `profiles/web/cordis.patch.yml`，取消注释：

```yaml
- id: ui-demo-panel
  disabled: true
```

重启 `npm start`，侧边栏只剩「插件」。

**练习 3：新增自己的插件**
复制 `src/plugins/ui-demo-panel` 为 `src/plugins/ui-my-panel`，改 `plugin.json` 的 `name`、改 `client.tsx` 里的 `PANEL_ID` 和文案（`plugin.json` 的 `entry` 保持 `lib/client.js`），再在 `bundles/web-app/cordis.patch.yml` 的 `insert:` 末尾加：

```yaml
    - id: ui-my-panel
      name: ui-my-panel
```

重启后侧边栏出现新入口。如果把 `main` 的 `key` 和 `sidebar.panellist` 的 `id` 写得不一致，点击时会报 `layout.selectPanel: main panel "..." is not registered`。

**练习 4：观察数据**
在浏览器访问 <http://127.0.0.1:3100> 查看源码，找到 `window.__DSH_BOOT__`；在 Network 里看每个 `/plugins/<id>/client.js` 的加载顺序。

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

- DSH 的界面已经全面使用 React；本项目现在也由 `ui-react` 提供共享 React 19，并通过 React 槽位渲染全部界面；所有浏览器插件都已使用 TypeScript（由 tsdown 转换成 `lib/client.js`），还没有引入模块表；「只有 renderer 调 `renderSlot('root')`」的结构一致。
- DSH 每个插件是独立 npm 包并用 tsdown 打包成 `lib/client.js`；本项目是单目录里的 `client.ts` / `client.tsx`，同样由 tsdown 转换，但配置集中在根目录 `tsdown.config.ts`，并使用 `unbundle` 只做语法转换、不打包依赖；Host 插件仍然是普通 `.mjs`。
- 热替换方面：DSH 用定时 stat 轮询 + Remote/WebSocket 流，支持所有插件的替换和模块图同步；本项目用 `fs.watch` + SSE，只对面板插件做局部替换，基础插件改动时整页刷新兜底。
- DSH 的 Cordis 服务注入、槽位系统有完整实现；本项目只保留最核心的同步逻辑。
- 省略了多语言、Session、权限、Remote API、样式系统等能力。
