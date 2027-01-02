# dsh-mini 架构讲解

> dsh-mini 复刻 DeepSeek Harness（DSH）前端的核心架构：插件清单、Host/浏览器双半边、迷你 Cordis、槽位渲染。
>
> 运行方式、目录结构和与 DSH 的对应关系见 [README.md](README.md)；包清单见 [packages/README.md](packages/README.md)。

## 一句话理解

普通 SPA 是**一家定制餐厅**：菜单、厨房、桌椅、服务员一开始全写死。

dsh-mini 更像**一个美食城**：

- **Host（Node 端）** 是物业：读商户名单、通水电、开门；
- **`cordis.patch.yml`** 是招商名单：这次营业有哪些摊位；
- **每个插件包** 是摊位：自己带招牌和菜单，开业时把摊位牌挂到指定槽位；
- **槽位（slot）** 是墙上的铺位：`sidebar.panellist` 是门口那排招牌位，`main` 是中间大舞台；
- **`ui-renderer`** 是唯一的施工队：只干一件事——把 `root` 槽位里的东西搭到页面上。

没有固定的 `App.tsx`，没有前端路由；页面由**插件自己注册到槽位、槽位负责渲染**。

## 全景图

```text
两种启动方式（最终都进入同一个 Host 启动流程）：

pnpm start（生产模式）
  ├─ build:plugins → tsdown 把各包浏览器半边转成 lib/client.js（ui-slots 还有 lib/store.js）
  ├─ build:host    → tsdown 把各包 Host 半边打成 lib/index.js，
  │                  迷你 Loader 打成 vendor/cordis/lib/loader.js，CLI 打成 apps/cli/lib/bin.js
  ├─ build:types   → tsc -b 生成各包 lib/types/**/*.d.ts
  ├─ build:web     → Vite 把 apps/web/index.html + packages/client/web/src/* 打成 apps/web/dist/
  │                   （共享 React 单独打成 /assets/react.js）
  └─ ① 启动：node apps/cli/lib/bin.js --profile web
                （没有 tsx，Loader 从 bundles/web-app/package.json 按 node_modules 链接加载各包 lib/index.js）

pnpm run dev（开发模式）
  首次完整构建（build:plugins → build:host → build:web）后同时运行 tsc / tsdown / Vite 监听，
  nodemon 执行 node --import tsx/esm apps/cli/src/bin.ts web（Host 源码变化自动重启）
  └─ ① 启动：用 tsx 直接运行源码 apps/cli/src/bin.ts web
                （tsx 查 tsconfig.base.json 的 paths，把包名映射到各包 src 目录并直接加载 src/index.ts）
                         │
        <home>/profiles/web/package.json 的 dsh.profile.bundles
          → 各组合包的 cordis.patch.yml（@dsh-mini/dsh-base、@dsh-mini/dsh-web-app、第三方 bundle）
          → <home>/profiles/web/cordis.patch.yml 用户层
                         │  按层叠加成最终插件行
                         ▼
       Host 的迷你 Loader 按包名加载所有插件（浏览器插件的 Host 入口是空的 apply）
       解析基准：<home>/profiles/web/package.json（第三方）→ bundles/web-app/package.json（内置）
       并从模块位置向上找到 package.json，记录到 loader.entries()
                         │
        client-modules 遍历 loader.entries()，筛选带 dsh.client 的插件
                         │  生成 browserManifest
                         ▼
        host-webserver 把 window.__DSH_BOOT__ 注入 HTML，并提供静态与插件路由
        client-hmr（Host 半边）用 fs.watch 监听插件文件，提供 SSE /__hmr
                         │
                         ▼
              ② 浏览器：加载 /assets/index-xxx.js（源码 packages/client/web/src/boot.ts）
   读取 window.__DSH_BOOT__，逐个 import('/plugins/<id>/client.js')
                         │  放进浏览器端的迷你 Cordis，按 inject 依赖自动激活
                         ▼
   client-hmr 浏览器半边（连接 SSE，通过 appRuntime 触发热替换）
   ui-react（/assets/react.js 提供共享 React）
   ui-slots（/shared/store.js）/ ui-renderer / ui-layout / ui-sidebar / 各种面板插件
                         │  各自 register 到槽位
                         ▼
        ui-renderer.mount(#root)
        └─ 只调用一次 renderSlot('root')
             └─ AppFrame（由 ui-layout 注册）
                  ├─ renderSlot('sidebar') ──→ 导航栏（读 sidebar.panellist）
                  └─ renderSlot('main', { entryKey: 当前面板 id })
```

图中 `<home>` 是 dsh-mini home：设置了 `DSH_MINI_HOME` 时就是它，否则默认 `~/.dsh-mini`。首次启动 `web` 且 profile 不存在时，会自动按模板创建三个配置文件。

构建时，根 `tsdown.config.ts` 用 tsdown 的 workspace 模式一次驱动所有包，进入每个包读取它自己的 `tsdown.config.ts`；`build:host` 和 `build:plugins` 分别通过 `--env.DSH_BUILD_FACE host` / `client` 让各包只构建 Host 半边或浏览器半边（和 DSH 的做法一致，详见 [doc/38-第25批-根tsdown配置改用workspace模式.md](doc/38-第25批-根tsdown配置改用workspace模式.md)）。

浏览器里点击某个导航按钮：

```text
点击「我的演示a」
  → layout.selectPanel('demo-a')
  → 检查 main 槽位里有没有 key='demo-a' 的页面
  → AppFrame 重新执行 renderSlot('main', {}, { entryKey: 'demo-a' })
  → 主区域换成对应页面
```

## 四个核心概念

### 1. 插件行与多层补丁

`bundles/web-app/cordis.patch.yml` 里每一行 `- id / name` 就是一条插件登记：

```yaml
- insert:
    - id: ui-sidebar
      name: '@dsh-mini/dsh-client-ui-sidebar'
    - id: ui-demo-a-panel
      name: '@dsh-mini/dsh-client-ui-demo-a-panel'
```

三层补丁来自 profile 的清单和每个组合包自己的声明：

1. `<home>/profiles/web/package.json` 的 `dsh.profile.bundles` 按顺序列出组合包：
   - `@dsh-mini/dsh-base` → `bundles/base/cordis.patch.yml`：基础插件行和默认配置；
   - `@dsh-mini/dsh-web-app` → `bundles/web-app/cordis.patch.yml`：覆盖配置并插入 Web 专属插件；
   - 通过 `pnpm dsh-mini plugin --profile web add <包>` 安装的第三方组合包 → 它自己 `dsh.bundle.patch` 指向的 YAML；
2. `<home>/profiles/web/cordis.patch.yml`：用户层，最后应用，优先级最高，可以覆盖配置或 `disabled: true` 禁用插件。

补丁支持 `insert` 追加行和按 `id` 覆盖字段。注意 `config` 是**整块替换**，补丁里要把需要的字段写全。

`packages/boot/app-boot/src/profile.ts` 的 `resolveDshMiniHome` / `resolveProfileDir` / `initProfile` / `loadProfile` 负责解析 home、首次初始化 profile、读取 profile 清单和解析各组合包的补丁文件；`apps/cli/src/profile-boot.ts` 再把它们交给 `applyPatches`（`packages/boot/app-boot/src/patch.ts`）叠加。

#### 安装第三方插件

```bash
pnpm dsh-mini plugin --profile web add <包名或本地目录>
pnpm dsh-mini plugin --profile web remove <包名>
```

`apps/cli/src/plugin.ts` 在 profile 目录（默认 `~/.dsh-mini/profiles/web/`）里调用 pnpm，并对照安装前后的 `dependencies` 更新 `dsh.profile.bundles`：声明了 `dsh.bundle.patch` 的新依赖会自动加入，被移除的依赖会从 bundles 里删掉。仓库里的 `examples/third-party-panel/` 是一个可直接安装的示例组合包。安装/卸载后需要重启 Host。

### 2. 一个插件有「两半」

每个插件包目录下都有 `package.json`：

```json
{
  "name": "@dsh-mini/dsh-client-ui-demo-a-panel",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js"
  },
  "dsh": { "client": { "platform": "web" } },
  "mini": { "toggleable": true }
}
```

- `main` / `exports["."]`：Host 半边入口。生产模式加载构建后的 `lib/index.js`，开发模式由 tsx 加载 `src/index.ts`。只有浏览器半边的 `ui-*` 插件也导出空的 `apply`，这样每个插件包都能被迷你 Loader 按包名加载（和 DSH 一致）；
- `exports["./client"]`：浏览器半边入口，先由 tsdown 把 `src/client/index.ts(x)` 转成 `lib/client.js`；Host 的 `host-webserver` 按这个路径读文件，通过 `/plugins/<id>/client.js` 发给浏览器；
- `dsh.client`：声明这是浏览器插件，`client-modules` 会把它收进浏览器名单；
- `mini.toggleable`：是否允许在页面「插件」面板里启停；
- 两个半边都有实际逻辑的包（例如 `client-hmr`）同时作为 Host 插件和浏览器插件运行，这就是 DSH 的「双半边插件」。

**浏览器只会通过 HTTP 加载 `client.js`，Host 不直接执行浏览器半边代码。**

### 3. 迷你 Cordis 与迷你 Loader

#### 迷你 Cordis：`vendor/cordis/src/index.ts`

Host 和浏览器共用同一套轻量插件框架，核心是四个动作：

- `ctx.provide('slots', 对象)`：提供一个服务；
- `ctx.get('slots')`：读取服务；
- `ctx.inject(['slots'], fn)`：等依赖的服务都就绪后执行 `fn`；
- `ctx.plugin({ inject, apply })`：注册插件，依赖齐了自动执行 `apply(scope, meta)`；
- `ctx.effect(fn, label)`：立即执行 `fn`，把返回的函数登记为清理函数；调用 `ctx.dispose()` 时按相反顺序执行（关闭服务器、清理定时器、注销槽位注册等）。

所以插件谁先加载、谁后加载无所谓：**缺服务就等着，服务一 `provide` 立刻被唤醒**。每个插件都有自己独立的 `scope`，清理函数互不影响。

#### 迷你 Loader：`vendor/cordis/src/loader.ts`

Host 插件不靠手写 `import()`，而是由迷你 Loader（`@dsh-mini/cordis/loader`）按插件行里的包名加载：

```ts
const loader = createLoader(ctx, {
  baseUrls: [
    join(profile.dir, 'package.json'),
    join(rootDir, 'bundles/web-app/package.json'),
  ],
  rootDir,
  source: fromSource,
})
ctx.provide('loader', loader)
await loader.load(rows)
```

`loader.load(rows)` 分两个阶段：

1. **解析并 import 所有启用的插件行**
   - 源码模式（`pnpm run dev` 用 tsx 运行）：先尝试 `import.meta.resolve(包名)`，通过 `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承）解析到各包 `src/index.ts`；
   - 产物模式（`pnpm start` 用 Node 运行），以及源码模式里没有命中 `paths` 的第三方插件：按顺序用 `createRequire(baseUrl).resolve(包名)` 从 `baseUrls` 的 `node_modules` 解析到各包 `lib/index.js`（profile 的 `package.json` 对应第三方安装的包，`bundles/web-app/package.json` 对应内置插件的依赖）；
   - 从实际加载的模块文件向上找最近的 `package.json`，并校验 `name` 等于包名（对应 DSH 的 `nearestPackage`），把 `baseUrl`、`packageDir` 和 `packageJson` 记进 `loader.entries()`。
2. **按 YAML 顺序调用 `ctx.plugin()` 启动插件**

先全部放进 `entries` 再启动，是为了让 `client-modules` 激活时遍历 `loader.entries()` 能看到完整名单（包括排在它后面的浏览器插件）。

`client-modules` 因此不需要自己找包：它直接读取 `entry.packageJson` 的 `dsh.client`，用 `entry.packageDir` 拼出浏览器文件路径，生成 `browserManifest` 服务。

#### 新手对照：和普通 SPA 的模块解析有什么不同？

| | 普通 SPA | dsh-mini（和 DSH） |
| --- | --- | --- |
| 模块什么时候解析 | Vite 在**构建时**解析 `import`，打成一个/几个 JS 文件 | Host 在**运行时**由迷你 Loader 按插件行里的包名解析 |
| 包从哪里来 | `pnpm add` 从 npm registry 下载到 `node_modules` | 内置 `@dsh-mini/*` 包用 pnpm workspace 的 `"workspace:*"` 在 `node_modules` 建链接，指向本仓库的 `packages/...`；第三方插件用 `pnpm dsh-mini plugin --profile web add` 装进 profile 的 `node_modules`（默认 `~/.dsh-mini/profiles/web/node_modules`，和 DSH 安装到 profile 的方式一致） |
| 浏览器加载什么 | `dist/assets/index-xxx.js` 一个打包文件 | `boot.ts` 按 `window.__DSH_BOOT__` 的 URL 逐个请求 `/plugins/<id>/client.js`，Host 从 workspace 插件包的 `lib/client.js` 读取返回 |

所以「只在 workspace 内部按包名解析」说的是内置插件：从 `bundles/web-app/package.json`（或开发模式的 `tsconfig.base.json` `paths`）找到的 `@dsh-mini/*` 都是本仓库内的包，没有经过 npm registry；第三方插件则从 profile 的 `node_modules` 解析。浏览器端只认 `/plugins/<id>/client.js` 这样的 URL，根本不认识 npm 包名。

这里的 `"workspace:*"` 和 `"workspace:~"` 是 pnpm 的 workspace 协议，本地开发时都链接到本仓库的包，只有打包发布时才会改写成不同的版本范围；mini 里 dsh 系列内部包用 `workspace:*`，vendor 包 `@dsh-mini/cordis` 用 `workspace:~`，完整教程见 [doc/37-pnpm-workspace协议新手教程.md](doc/37-pnpm-workspace协议新手教程.md)。

### 4. 槽位：界面拼图

实现在 `packages/client/ui-slots/src/client/store.ts`：

- `slots.declare('main', 'keyed')`：声明一个槽位。`single` 只渲染第一个、`list` 是列表、`keyed` 按 key 对号入座；
- `slots.register({ name: 'main', key: 'demo-a' }, DemoPage)`：往槽位里放组件；
- `slots.inject('main', () => ...)`：等槽位声明后再注册，不依赖插件加载顺序；
- `slots.renderSlot('main', {}, { entryKey: 'demo-a' })`：按 key 把组件渲染出来；
- `slots.entriesOfSlot('sidebar.panellist')`：侧边栏读取入口列表，按 `order` 排序后画成按钮。

注意：**声明槽位的插件才拥有渲染权**。没声明就注册会直接报错，错误信息带中文，方便定位。

## 跟着一个入口走完全程

以 `ui-demo-a-panel` 为例：

**Host 阶段**

1. `bundles/web-app/cordis.patch.yml` 里有一行 `ui-demo-a-panel`；
2. 迷你 Loader 按包名加载它的 Host 入口（空的 `apply`），并把 `package.json` 记进 `loader.entries()`；
3. `client-modules` 遍历条目，发现它声明了 `dsh.client`，生成浏览器名单；
4. `host-webserver` 把名单写成 `window.__DSH_BOOT__` 注入 `index.html`；`client-hmr` 注册 `/__hmr` 并监听插件文件。

**浏览器阶段**

5. `boot.ts` 读取名单，`import('/plugins/ui-demo-a-panel/client.js')`；
6. 模块导出 `inject = ['slots', 'react']`，等 `ui-slots` 和 `ui-react` 提供服务后执行 `apply`；
7. `apply` 做两次注册：
   - `main` 槽位，`key: 'demo-a'` → 页面组件 `DemoPage`；
   - `sidebar.panellist` 槽位，`id: 'demo-a'`，`order: 20`，`label: '我的演示a'`；
8. `ui-sidebar` 收到槽位变化，重画导航，多出一行「我的演示a」；
9. 点击它 → `layout.selectPanel('demo-a')` → 检查 `main` 里有 `key='demo-a'` → 主区域渲染 `DemoPage`。

如果第 7 步把 `id` 和 `key` 写成不同的值，点击时会报错：

```text
layout.selectPanel: main panel "xxx" is not registered
```

## 插件级热替换

1. 保存 `src/client/index.tsx` 后，dev 模式下的 tsdown 监听重新生成 `lib/client.js`；
2. `client-hmr` 的 Host 半边发现文件内容变化，计算版本号 `rev`，通过 `/__hmr` SSE 推送 `{ type: 'rebuilt', id, rev }`；
3. 浏览器里的 `client-hmr` 半边收到消息，调用 `boot.ts` 提供的 `appRuntime.reloadPlugin(id, rev)`；
4. `boot.ts` 用 `?rev=` 作为新地址重新 `import('/plugins/<id>/client.js?rev=...')`，对旧插件执行 `dispose()`（运行 `ctx.effect` 登记的清理函数），再用新模块定义 `ctx.plugin()`；
5. `AppFrame` 和 `ui-sidebar` 订阅了槽位变化，界面自动更新，不需要刷新整页。

目前只有面板插件（`ui-demo-panel`、`ui-demo-a-panel`、`ui-plugin-manager`）做插件级热替换；基础插件改动时整页刷新。Host 源码改动由 nodemon 自动重启 Host。

## 怎么读这份代码

不要从 `bin.ts` 开始啃，容易迷路。按「界面 → 注册 → 渲染 → 启动」倒着看：

1. `packages/client/ui-demo-a-panel/src/client/index.tsx`：最小插件，只有两次 `slots.register`；
2. `packages/client/ui-sidebar/src/client/index.tsx`：看 `entriesOfSlot`、`slots.subscribe`、`selectPanel`；
3. `packages/client/ui-layout/src/client/index.tsx`：看三个槽位的 `declare` 和 `renderSlot('main', ..., { entryKey })`；
4. `packages/client/ui-slots/src/client/store.ts`：槽位系统本身；
5. `vendor/cordis/src/index.ts` + `packages/client/web/src/boot.ts`：插件如何加载、按依赖激活；
6. `apps/cli/src/bin.ts` + `args.ts` + `profile-boot.ts` + `vendor/cordis/src/loader.ts` + `packages/client/modules/src/index.ts` + `packages/host/webserver/src/index.ts`：命令行入口如何分派，Host 如何加载插件、生成 `window.__DSH_BOOT__`；
7. `packages/client/hmr/src/index.ts` + `src/client/index.ts` + `boot.ts` 的 `reloadPlugin`：热替换完整链路。

读一个功能时带着三个问题：

- 这个组件是**谁注册**到哪个槽位的？
- 这个槽位是**谁声明**、谁 `renderSlot` 的？
- 它依赖的服务是**谁 `provide`** 的？

浏览器打开 Console 能看到每个插件的激活顺序；Network 面板能看到每个 `/plugins/<id>/client.js` 是单独请求的，而不是打成一个巨大的 `bundle.js`。

## 常见问题

**Q：`App.tsx` 在哪？**
A：不存在。`root` 槽位上注册的 `AppFrame` 就是根组件，它由 `ui-layout` 插件提供，理论上可以被替换。

**Q：路由在哪？**
A：没有 URL 路由。主区域切换就是 `layout` 的当前面板 id 变化，再按这个 id 去 `main` 槽位取组件。完整 DSH 还有会话、工作区等导航，这里只保留最核心的面板切换。

**Q：为什么不把所有插件都 import 到 `main.js` 里？**
A：插件是「按名单开业」的：加一行 YAML 就多一个插件，删一行就少一个，宿主代码不用改。Loader 按包名加载插件，浏览器端再按名单动态 import `client.js`。

**Q：「只在 workspace 内部按包名解析」是什么意思？**
A：普通 SPA 用相对路径或 npm 包名写 `import`，由 Vite 在构建时处理；dsh-mini 是 Host 运行时由 Loader 按 YAML 里的包名找模块。内置的 `@dsh-mini/*` 没有发给 npm，而是靠 pnpm workspace 的 `"workspace:*"` 在 `bundles/web-app/node_modules` 建链接（开发模式则用 `tsconfig.base.json` 的 `paths` 直接指向 `src/index.ts`）；第三方插件则通过 `pnpm dsh-mini plugin --profile web add` 安装到 profile 的 `node_modules`。详见 [README.md](README.md) 的「新手对照」和「安装第三方插件」。

**Q：为什么改完代码刷新就能看到？**
A：`host-webserver` 每次都从磁盘读 `exports["./client"]` 指向的文件和静态资源，而且响应带 `cache-control: no-store`。用 `pnpm run dev` 时 tsdown / Vite 会自动重建，`client-hmr` 再通过 SSE 通知浏览器；Host 源码改动由 nodemon 自动重启。

**Q：开发模式和生产模式加载插件的区别？**
A：开发模式用 tsx 运行源码，内置包通过 `tsconfig.base.json` 的 `paths` 解析到 `src/index.ts`；第三方包不在 `paths` 里，会回退到从 profile 的 `package.json` 按 `node_modules` 解析它构建好的 `lib/index.js`。生产模式不经过 tsx，直接按 `node_modules` 从 profile 的 `package.json`、`bundles/web-app/package.json` 解析到各包 `lib/index.js`。两者都通过模块文件位置向上找 `package.json`。

## 动手验证

- 在 `~/.dsh-mini/profiles/web/cordis.patch.yml`（或 `DSH_MINI_HOME` 指定的 profile）中取消注释 `disabled: true`，重启 `pnpm start`，看侧边栏少一个入口；
- 打开页面左侧「插件」页，停用 `ui-demo-a-panel`，Console 会按相反顺序打印 `ctx.effect` 的清理过程；再启用会重新注册；
- 查看页面源码里的 `window.__DSH_BOOT__`，在 Network 里观察 `/plugins/<id>/client.js` 的加载顺序；
- 新增自己的插件步骤见 README 的[新增一个插件](README.md#新增一个插件)。

完整版 DSH 把这里的每一块都换成了生产级实现：真实 Cordis Loader、profile-resolution、React 渲染器、Session/权限/Remote、完整打包与热更新；但整体骨架和 dsh-mini 是同一套。
