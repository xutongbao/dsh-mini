# dsh-mini 学习路线：一步一步把 mini 加到真实 DSH

> 这份文档是 dsh-mini 的「成长路线图」，也是后续每次加功能的备份索引。
> 当前 mini 已经包含：插件清单、Host/浏览器半边、迷你 Cordis、槽位、`ctx.effect`、插件启停，以及 **React 19 + TypeScript/TSX + tsdown + Vite + 共享模块表**（2026-12-22 提前接入，见 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 和 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)）。
> 接下来不追求一次做完，而是**每次只学一个概念，给 mini 加一小步，再对照真实 DSH 写一篇说明**。

---

## 一、总体原则

1. **每一步都能独立运行**：加完功能后 `npm start` 能打开页面，旧功能不能坏；
2. **每一步只引入一个核心概念**：代码量尽量少，注释通俗，不用没学过的术语；
3. **每一步都对应真实 DSH 的某块代码**：先看真实实现，再在 mini 里用最简方式复刻；
4. **每一步都留一篇 md**：放在 `dsh-mini/doc/`，文件名带序号 `01`、`02`…，方便按顺序回查；
5. **不提前做后面的复杂度**：React 已经先行接入，用于渲染界面；`createSnapshotStore`、`hooks` 绑定、槽位 `children`、增强 `effect`、服务替换、启动审计等复杂度仍按下面的步骤逐步添加，用得到什么再加什么。

---

## 二、阶段总览

| 阶段 | 学什么 | 真实 DSH 对应 | mini 要加什么 | 验收方式 |
| --- | --- | --- | --- | --- |
| 已完成 | 插件清单、双半边、Cordis、槽位、effect、插件启停 | `cordis.patch.yml`、Host 模块、`ui-slots`、`ui-renderer`、`ui-sidebar` | 当前项目 | 页面可切换三个入口、可停用/启用 `ui-demo-a-panel` |
| 已完成（先行） | React 19 渲染 + 对齐 DSH 的构建方式 | `packages/client/ui-react`、`packages/client/tsdown.client.ts`、`apps/web/vite.config.ts`、`packages/client/modules` | React 19 + TSX + tsdown 闭包工厂 + Vite 外壳 + `__ModuleLoader__` 共享模块表 + `ui-react` | 页面交互正常、无控制台报错（文档 07、08） |
| 第 1 步 | 快照数据仓库 | `packages/client/store` 的 `createSnapshotStore`、`ui-sidebar` 的 `panels` store | `shared/store.ts` + 改造 `ui-sidebar` 的读取方式 | 槽位变化先写入 store，再触发侧边栏重画 |
| 第 2 步 | 槽位 `children` 声明 | `ui-slots` 的 `register({ children })`、`registerFactory` | 让 `register` 可以顺带声明子槽位，替换独立 `declare` | `sidebar.panellist` 由注册入口时声明 |
| 第 3 步 | 更强的 `ctx.effect` | `vendor/cordis/src/fiber.ts` 的 `effect()` | 支持 `Promise`、生成器 `yield`、只执行一次的清理函数 | 插件里 `yield` 多个清理函数，停用时倒序全部执行 |
| 第 4 步 | 服务替换与依赖重启 | Cordis Fiber 的依赖变化重载 | `provide` 覆盖服务时，依赖它的插件先清理再启动 | 替换 `slots` 服务后相关插件自动重启 |
| 第 5 步 | hooks 绑定（React 渲染已先行完成） | `ui-renderer` 的 `bindInjectSources`、`observableHook`、`usePanels` | 在已有 React 渲染基础上实现 `hooks: { panels } → usePanels` | `SidebarRoot` 通过 `usePanels(selector => selector)` 读数据 |
| 第 6 步 | 启动内核升级 | `packages/client/web/src/boot.ts`、`boot-client.ts` | 启动页状态、插件激活失败审计、必需/可选插件区分 | 故障插件被标红，必需插件失败阻止启动 |

---

## 三、每一步详细说明

### 第 1 步：快照数据仓库（对应 `createSnapshotStore` / `panels`）

> 进展说明：React 改造时已经在 `slots.tsx` 里加了「槽位快照缓存」、在 `layout` 上加了 `getSnapshot/subscribe`，但它们还不是独立的 `createSnapshotStore`，也还没有 `panels` store。这一步仍然有价值：把快照数据仓库抽成通用工具，并让 `ui-sidebar` 先同步到 `panels` store 再渲染。

**目的**：理解真实 DSH 里为什么要有 `panels` 这个 store，而不是每次直接去读槽位。

**真实 DSH 参考**：

- `packages/client/store/src/client/index.ts`：`createSnapshotStore` 提供 `getSnapshot / subscribe / set / update`；
- `packages/client/ui-sidebar/src/client/index.ts`：`panels` store + `syncPanels()`；
- 说明文档：`doc/04-panels-store与usePanels详解.md`。

**mini 改动**：

1. 新增 `src/shared/store.ts`，实现一个极简的 `createSnapshotStore(initialValue)`：
   - `getSnapshot()` 返回当前值；
   - `subscribe(fn)` 注册监听函数，返回取消函数；
   - `set(next)` 替换值并通知所有监听函数。
2. `ui-sidebar` 启动时创建 `panels` store，写一个同步函数：
   - 用 `slots.entriesOfSlot('sidebar.panellist')` 取数据；
   - 转换成 `{ id, order, label }` 并按 `order` 排序；
   - 和旧数据一样就不 `set`，有变化才 `panels.set(next)`；
3. 侧边栏的 `render()` 改为从 `panels.getSnapshot()` 读列表；
4. 用 `ctx.effect` 订阅 `panels`（或仍订阅槽位后调用同步函数），变化时重画。

**验收**：

- 控制台能看到 `panels.set` 只在入口注册/注销时发生；
- 停用/启用 `ui-demo-a-panel`，侧边栏照常增减入口；
- 能画出数据流：`槽位 → syncPanels → panels store → SidebarRoot.render()`。

**产出文档**：`doc/09-mini增加快照数据仓库.md`（07、08 已被 React 改造占用）。

---

### 第 2 步：槽位的 `children` 声明（对应真实 `register({ children })`）

**目的**：理解真实项目为什么没有单独的 `slots.declare`，而是注册槽位/工厂时一起声明子槽位。

**真实 DSH 参考**：

- `packages/client/ui-sidebar/src/client/index.ts` 第 88-112 行：`registerFactory({ name: 'sidebar.panel.icon', children: { 'sidebar.panellist': { kind: 'list' } } }, PanelIcon)`；
- `packages/client/ui-slots/src/client/index.ts` 第 1316-1382 行：`register` 处理 `children`；
- 说明文档：`doc/03-sidebar.panellist在真实项目的实现分析.md`。

**mini 改动**：

1. 给 `slots.tsx` 的 `register` / 新增的 `registerFactory` 增加 `children` 参数：
   - 注册父槽位时，遍历 `children`，对每个子槽位执行原来的 `declare` 逻辑；
   - 注销父项时，子槽位也一起移除（或清空）；
2. `ui-layout` 注册 `root` / `sidebar` / `main` 时改用 `children` 声明；
3. `ui-sidebar` 注册 `sidebar` 时用 `children` 声明 `sidebar.panellist`，不再单独调用 `slots.declare('sidebar.panellist', 'list')`。

**验收**：

- 重复声明同一个子槽位时报错；
- 停用 `ui-sidebar`（若设为可停用）后，`sidebar.panellist` 槽位不存在了。

**产出文档**：`doc/10-mini支持槽位children声明.md`。

---

### 第 3 步：更强的 `ctx.effect`（对应真实 Cordis `Fiber.effect`）

**目的**：进一步理解真实 Cordis 的 effect 如何收集多个清理函数、如何兼容异步。

**真实 DSH 参考**：

- `vendor/cordis/src/fiber.ts`：`Effect` 类型支持单个清理函数、`Promise`、同步/异步可迭代对象；
- 说明文档：之前关于 `ctx.effect` 对比的讨论可整理为 `doc/11-...`（与产出文档编号一致）。

**mini 改动**：

1. `context.ts` 的 `scope.effect`：
   - 支持 `fn` 返回生成器（`function*`）：把每次 `yield` 出来的函数都保存为清理函数；
   - 支持 `fn` 返回 `Promise`：`await` 得到清理函数再保存（注意 `apply` 要变成 async 等待）；
   - 返回给调用方一个包装函数：手动调用后只清理一次，并且从插件列表里移除，避免重复执行；
2. 清理时按保存的反序执行，支持异步清理函数（用 `await` 依次执行）；
3. 插件停用入口 `pluginControl.disable` 也要适配异步清理。

**验收**：

- 新建一个演示插件或改 `ui-demo-a-panel`，用 `function*` 一次 `yield` 两个清理函数；
- 停用时能看到日志按相反顺序打印；
- 手动提前调用清理函数不会导致 `dispose()` 时再执行一遍。

**产出文档**：`doc/11-mini升级ctx.effect.md`。

---

### 第 4 步：服务替换与依赖重启（对应 Cordis Fiber 重载）

**目的**：理解真实 Cordis 里「服务被替换后，依赖它的插件会自动重载」的机制。

**真实 DSH 参考**：

- `vendor/cordis/src/fiber.ts`：fiber 依赖变化时先卸载旧 effect，再重新 `apply`。

**mini 改动**：

1. `context.ts` 记录每个插件依赖了哪些服务名；
2. `provide(name, value)` 时，如果 `name` 已经存在且值变了：
   - 找到所有 `inject` 里包含 `name` 的插件句柄；
   - 先执行它们的 `dispose()`（清理旧 effect）；
   - 再重新 `ctx.plugin(def)` 启动它们；
3. 注意保存插件定义 `def`，方便重启。

**验收**：

- 在控制台或新增一个演示按钮，重新 `provide('slots', 新对象)`；
- 控制台能看到依赖 `slots` 的插件依次打印「开始销毁 → 清理 → 重新激活」。

**产出文档**：`doc/12-mini服务替换与插件重载.md`。

---

### 第 5 步：`hooks` → `useXxx`（对应真实渲染器的绑定逻辑）

> 进展说明（2026-12-22）：React 渲染部分**已经完成**，见 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 和 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)。当前 mini 用 React 19 + TSX + tsdown/Vite + `ui-react` 共享模块表 + `SlotOutlet` + `useSyncExternalStore` 跑通了 React 渲染；这一步剩下的是真实渲染器里的 `bindInjectSources` / `observableHook` / `bindSnapshotSelector` 那一层转换，让插件写 `hooks: { panels }`、组件自动拿到 `usePanels`。下面保留原始计划作为后续参考。

**目的**：把 doc 04 里看到的真实数据链路在 mini 里跑通：`store → hooks: { panels } → usePanels → 组件读取`。

**真实 DSH 参考**：

- `packages/client/ui-renderer/src/client/scoped-slots.tsx`：`bindInjectSources`、`renderEntry`；
- `packages/client/ui-renderer/src/client/bindings.tsx`：`observableHook`；
- `packages/client/ui-renderer/src/client/bind.ts`：`bindSnapshotSelector`（`useSyncExternalStoreWithSelector`）；
- `packages/client/ui-slots/src/client/renderer.ts`：`standardHookPropName`；
- 说明文档：`doc/04-panels-store与usePanels详解.md`。

**mini 已完成的部分（见 doc 07、08）**：

1. 已增加 `react`、`react-dom`（19.3.1）依赖，以及 `typescript`、`tsdown`、`vite` 构建工具；
2. 浏览器插件已改成 `client.tsx` / `client.ts`，用 JSX 写界面，由 tsdown 打包成 `lib/client.js` 闭包工厂；Web 外壳由 Vite 构建到 `dist/web/`；
3. `ui-react` 插件声明 `immediately: true`，通过共享模块表提供 `react` / `react-dom/client` / `react/jsx-runtime`；
4. `ui-renderer` 的 `mount(container)` 已经使用 `createRoot` 渲染 `root` 槽位，并由 `ctx.effect` 保存 `root.unmount()`。

**后续 mini 改动（hooks 绑定部分）**：

4. 实现 `observableHook(source)`：用 `useSyncExternalStoreWithSelector`（或基于 `useSyncExternalStore` 的等价实现）把 store 变成 `useXxx(selector)` 风格的 Hook；
5. 注册 `sidebar` 时支持 `inject: () => ({ hooks: { panels } })`，渲染器自动把 `hooks.panels` 转成 `usePanels` 传给组件；
6. `ui-sidebar` 的 `SidebarRoot` 里用 `usePanels(snapshot => snapshot)` 读取入口列表。

**验收**：

- 侧边栏仍是同样三个入口，但内部数据从 `panels` store 经 `usePanels` 读取；
- 切换/停用插件时侧边栏自动重渲染；
- 控制台或 React DevTools 能看到 `SidebarRoot` 的 props 里有 `usePanels`。

**产出文档**：`doc/13-mini实现hooks与useXxx绑定.md`（React 渲染与构建部分已在 07、08 完成）。

---

### 第 6 步：启动内核升级（对应真实 `boot.ts` / `boot-client.ts`）

**目的**：理解真实 DSH 启动页、插件状态和失败审计的工程化实现。

**真实 DSH 参考**：

- `packages/client/web/src/boot.ts`：`AppWebEntry`、启动页、等待 `__DSH_BOOT_READY__`；
- `packages/client/web/src/boot-client.ts`：`bootClient`、`assertEntriesActive`、必需插件集合；
- 说明文档：之前 `boot.ts` 对比可整理成 `doc/14-...`。

**mini 改动**：

1. `boot.ts` 维护每个插件的状态：`loading / active / failed / pending`；
2. 启动过程中在页面上显示一个简单的启动列表（插件名 + 状态）；
3. 插件 `apply` 抛错时记录错误信息，标为 `failed`；
4. 增加「必需插件」清单（例如 `ui-slots`、`ui-renderer`、`ui-layout`、`ui-sidebar`）：
   - 必需插件失败 → 页面显示启动失败并停止挂载；
   - 可选插件失败 → 只打印警告，继续挂载；
5. 如果插件等待的服务一直不存在，标为 `pending` 并提示缺少哪些服务。

**验收**：

- 故意改坏一个可选插件，页面仍能启动并在控制台看到警告；
- 故意改坏一个必需插件，页面显示启动失败原因；
- 启动页能看到各插件从 `loading` 到 `active` 的状态变化。

**产出文档**：`doc/14-mini升级启动内核与插件审计.md`。

---

## 四、不断更新的文档清单

| 编号 | 文档 | 内容 |
| --- | --- | --- |
| 01 | `01-scope与apply参数详解.md` | 插件专属 ctx 与 `apply(scope, meta)` |
| 02 | `02-dsh-mini整体架构.md` | mini 全景架构与读代码顺序 |
| 03 | `03-sidebar.panellist在真实项目的实现分析.md` | 真实 DSH 里槽位声明与读取位置 |
| 04 | `04-panels-store与usePanels详解.md` | store → hooks → usePanels 全链路 |
| 05 | `05-为什么真实项目要设计得这么复杂.md` | 复杂度背后的原因与取舍 |
| 06 | `06-dsh-mini学习路线与分步加功能计划.md` | 本文档：后续成长路线 |
| 07 | `07-mini改用React渲染.md` | React 改造第一阶段（历史记录）：原生 DOM → React、`SlotOutlet`、`useSyncExternalStore`、`createRoot` |
| 08 | `08-对齐真实DSH的构建方式.md` | 升级到 React 19 + TSX + tsdown 闭包工厂 + Vite 外壳 + `__ModuleLoader__` 共享模块表 + `ui-react` |
| 09+ | 后续按步骤补充 | 每完成一步写一篇，记录改了什么、对应真实项目哪里、怎么验证 |

以后每完成一步，就把对应文档补进这个表里，同时更新 `README.md` 和 `ARCHITECTURE.md` 的相关段落，让代码、文档和真实 DSH 的对照关系始终一致。
