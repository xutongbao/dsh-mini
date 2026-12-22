# `sidebar.panellist` 在真实 DSH 里在哪里声明、在哪里读取？

> 对应问题：dsh-mini 的 `src/plugins/ui-sidebar/client.tsx` 里有两行：
>
> ```js
> slots.declare('sidebar.panellist', 'list')      // 第 21 行：声明入口列表槽位
> slots.entriesOfSlot('sidebar.panellist')        // 第 35 行：读出所有入口
> ```
>
> 在真实的 `D:\source\deepseek-harness` 项目里，这两件事分别写在哪里？这篇就是对照分析。

---

## 一、先看结论

| 迷你版 dsh-mini | 真实 DSH | 说明 |
| --- | --- | --- |
| `slots.declare('sidebar.panellist', 'list')` | `packages/client/ui-sidebar/src/client/index.ts` 第 88-96 行的 `ctx.slots.registerFactory(...)`，通过 `children` 声明 `sidebar.panellist` | 真实项目没有单独的 `declare` 方法，而是在注册一个槽位/工厂时，用 `children` 把子槽位一起声明出来 |
| 同上（类型约束） | `packages/client/ui-sidebar/src/client/contract/slots.ts` 第 20-101 行，第 53 行 | TypeScript 类型声明，告诉编辑器和编译期：`sidebar.panellist` 是 `list` 类型、属于 `sidebar` 的契约 |
| `slots.entriesOfSlot('sidebar.panellist')` | `packages/client/ui-sidebar/src/client/index.ts` 第 56-70 行 `syncPanels()` | 读出所有入口的 `id/order/label`，排序后放进 `panels` 快照 |
| `SidebarRoot` 也是 React 组件，用 `useSyncExternalStore` 直接订阅槽位并 `map` 成按钮 | 真实版先 `syncPanels()` 写入 `panels` 快照 store，再通过 `hooks: { panels }` → `usePanels` 交给 `SidebarRoot.tsx`，第 395-427 行渲染 `PanelRow` | 两边都用 React；真实版多了一层 store + hooks 绑定，还有图标工厂、固定/更多菜单等能力 |
| `register` 存的是 `id/order/label`，没有组件 | 真实版 `register` 存的是 `id/order/label` + 一个图标组件（如 `PluginsPanelIcon`） | 真实版 `sidebar.panellist` 的组件是「图标」，按钮本身仍由 `ui-sidebar` 画 |

一句话总结：

> mini 里 `declare` 和 `entriesOfSlot` 都在 `ui-sidebar/client.tsx` 一个文件里；
> 真实项目里，**声明**在 `ui-sidebar/src/client/index.ts` 的 `registerFactory`/`children` 里，**类型契约**在 `contract/slots.ts`，**读取**在 `index.ts` 的 `syncPanels` 里，**渲染**在 `SidebarRoot.tsx` 里。

---

## 二、`declare('sidebar.panellist', 'list')` 在真实项目的位置

### 1. 运行时声明：`ui-sidebar/src/client/index.ts`

真实 `ui-sidebar` 的 `apply(ctx)` 里有一段（第 88-112 行，简化后）：

```ts
ctx.slots.inject('sidebar', function* () {
  // ① 注册图标工厂，同时声明它的子槽位 sidebar.panellist
  yield ctx.slots.registerFactory({
    name: 'sidebar.panel.icon', scope: 'root', inline: true,
    children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } }, // ← 这里声明
  }, PanelIcon)

  // ② 注册 trailing 工厂，声明 sidebar.panellist.trailing
  yield ctx.slots.registerFactory({
    name: 'sidebar.panel.trailing', scope: 'root', inline: true,
    children: { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
  }, PanelTrailing)

  // ③ 注册 sidebar 本体，并声明它下面的其他子槽位
  yield ctx.slots.register({
    name: 'sidebar',
    locale: NS,
    children: {
      'sidebar.brand.mark': { kind: 'single', scope: 'root' },
      'sidebar.brand.name': { kind: 'single', scope: 'root' },
      'sidebar.toggle.badge': { kind: 'single', scope: 'root' },
      'sidebar.panellist.actions': { kind: 'list', scope: 'root' },
      'sidebar.workspaces': { kind: 'single', scope: 'root', inject: SIDEBAR_SECTION_INJECT },
      'sidebar.settings': { kind: 'single', scope: 'root' },
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'sidebar.session.action': { kind: 'hoc', scope: 'root' },
    },
    inject: injectProps,
  }, SidebarRoot)
})
```

重点看第 89-92 行：

```ts
children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } }
```

这一行就等价于 mini 里的：

```js
slots.declare('sidebar.panellist', 'list')
```

区别是：

- **mini**：`declare(name, kind)` 是一个独立方法，直接声明槽位；
- **真实版**：没有公开的 `declare` 方法，而是在 `register` 或 `registerFactory` 的 `children` 里声明。
  这时 `ui-sidebar` 注册了 `sidebar.panel.icon` 这个图标工厂，`PanelIcon` 内部需要渲染
  `sidebar.panellist` 槽位，所以这个工厂把 `sidebar.panellist` 作为子槽位一起声明出来。

> 为什么放在 `sidebar.panel.icon` 工厂的 `children` 里？
> 因为 `ui-sidebar/src/client/PanelIcon.tsx` 第 10-12 行是：
>
> ```tsx
> export function PanelIcon({ id, size, active, renderSlot }) {
>   return renderSlot('sidebar.panellist', { size, active }, { only: id })
> }
> ```
>
> `PanelIcon` 需要用 `renderSlot` 渲染 `sidebar.panellist` 里的图标组件，
> 所以它所在的工厂负责声明这个子槽位。

### 2. `children` 是怎么完成「声明」的

真实槽位系统在 `packages/client/ui-slots/src/client/index.ts` 里处理 `children`：

- `register` 第 1316-1323 行：检查要声明的子槽位是否已经被别人声明过，重复就报错；
- `register` 第 1364-1382 行：给每个子槽位写入 `spec`（类型、作用域等），标记声明者，
  然后通知正在等待这个槽位声明的插件；
- `registerFactory` 第 1095-1100 行、第 1125-1135 行：工厂声明子槽位的逻辑一样；
- 注销时 `releaseEntry` / `releaseChildren`（第 1668-1691 行）：注册项被移除时，
  它声明的子槽位也会一起清除。

所以真实版的「声明」是和「注册」绑在一起的：
**谁注册了一个带 `children` 的槽位或工厂，谁就顺便声明了这些子槽位；注销时子槽位也跟着消失。**

### 3. 还有一个父槽位 `sidebar` 是谁声明的

`sidebar` 本身不在 `ui-sidebar` 里声明，而是 `ui-layout` 注册根槽位时声明（`packages/client/ui-layout/src/client/index.ts` 第 205-218 行）：

```ts
ctx.slots.register({
  name: 'root',
  locale: 'common',
  children: {
    'sidebar': { kind: 'single', scope: 'root' },
    'main': { kind: 'keyed', scope: 'root' },
    'rightbar': { kind: 'single', scope: 'root' },
    'shell.bottom': { kind: 'single', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'shell.leading': { kind: 'single', scope: 'root' },
  },
  ...
}, AppFrame)
```

这对应 mini 里 `ui-layout/client.tsx` 的：

```js
slots.declare('root', 'single')
slots.declare('sidebar', 'single')
slots.declare('main', 'keyed')
```

所以 `ui-sidebar` 启动时也要 `ctx.slots.inject('sidebar', ...)` 等 `sidebar` 槽位声明后再注册，
这一点和 mini 的 `slots.inject('sidebar', ...)` 思路完全一致。

### 4. 类型层面的声明：`contract/slots.ts`

除了运行时声明，真实项目还有一个 TypeScript 类型契约文件：

`packages/client/ui-sidebar/src/client/contract/slots.ts` 第 20-101 行，
用 `declare module '@deepseek-ai/dsh-client-ui-slots/client'` 扩展 `SlotMap`，
其中第 53 行：

```ts
/**
 * Global panel icons. Each list id addresses the matching main panel;
 * the sidebar owns the button and resolves its label from list metadata.
 */
'sidebar.panellist': { kind: 'list'; scope: 'root'; owner: SidebarPanelIconOwnerProps }
```

它的作用：

- 告诉 TypeScript：`sidebar.panellist` 是一个 `list` 类型的槽位；
- 限定谁可以往里面注册、组件能收到哪些 props（`size`、`active` 等）；
- 如果写错了槽位名、`kind` 不对、缺少 `id`，编译期就会报错。

mini 没有 TypeScript，所以只有运行时 `slots.declare` 这一层。

---

## 三、`entriesOfSlot('sidebar.panellist')` 在真实项目的位置

### 1. 读取位置：`ui-sidebar/src/client/index.ts` 第 56-70 行

真实项目的读取逻辑在 `apply(ctx)` 开头：

```ts
const panels = createSnapshotStore<readonly SidebarPanelMetadata[]>([])

const syncPanels = (): void => {
  const next = ctx.slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
    const id = options.id as MainPanelId
    return { id, order: options.order ?? 0, label: resolveSlotLabel(options.label) ?? id }
  }).sort((a, b) => a.order - b.order)

  const previous = panels.getSnapshot()
  if (previous.length === next.length && previous.every((panel, index) => {
    const candidate = next[index] as SidebarPanelMetadata
    return panel.id === candidate.id && panel.order === candidate.order && panel.label === candidate.label
  })) return

  panels.set(next)
}

ctx.effect(() => ctx.slots.subscribe('sidebar.panellist', syncPanels), 'ui-sidebar: panel entries')
ctx.effect(() => ctx.locale.subscribe(syncPanels), 'ui-sidebar: panel labels')
```

拆开看它做的事：

1. 调用 `ctx.slots.entriesOfSlot('sidebar.panellist')` 取出所有注册项；
2. 只取每个注册项里的 `options.id`、`options.order`、`options.label`；
3. 按 `order` 从小到大排序；
4. 和上一次的列表比较，如果没变化就不更新（避免 React 无意义重渲染）；
5. 有变化就写入 `panels` 这个 snapshot store；
6. 用 `ctx.effect` 订阅槽位变化：有新插件注册/注销入口时重新执行 `syncPanels`；
7. 同时订阅语言变化：切换语言时 `label` 函数的结果变了，也要重新同步。

这对应 mini 里这两行：

```js
// ui-sidebar/client.tsx
ctx.effect(() => slots.subscribe('sidebar.panellist', render), 'ui-sidebar: 订阅入口列表变化')
...
...slots.entriesOfSlot('sidebar.panellist').map(({ options }) => { ... })
```

mini 是「槽位变化 → 直接重新画 DOM」；
真实版是「槽位变化 → 更新 `panels` 数据 → React 根据新数据重新渲染」。

### 2. 数据怎么传到界面：`injectProps` → `SidebarRoot`

`ui-sidebar/src/client/index.ts` 第 78-87 行：

```ts
const injectProps = (): SidebarRootInjected => ({
  startSession: (workspaceId) => { workspaceNavigation.startSession(workspaceId) },
  toggleSidebar: () => { ctx.layout.toggleSidebar() },
  selectPanel: (id) => { ctx.layout.selectPanel(id) },
  setPinned: panelPins.setPinned,
  trackEntryClick: (attributes) => { ctx.get('productAnalytics')?.track('sidebar_menu_click', attributes) },
  hooks: { panels, shortcuts: ctx.shortcuts.catalog, entryPins: panelPins.unpinned, entryActions },
})
```

这里把 `panels` 这个 store 放进 `hooks` 传给 `SidebarRoot`。
`SidebarRoot.tsx` 里通过 `usePanels(snapshot => snapshot)` 读取（第 167 行），
然后在第 395-427 行渲染导航：

```tsx
{/* sidebar.panellist：全局面板入口（Plugins、定时任务）排这儿 */}
{panels.length > 0 && (
  <nav className={css.panelList} aria-label={t('panels.label')}>
    {panels.filter(({ id }) => id === FIXED_PANEL_ID || !hasEntryActions || !unpinned.includes(id))
      .map(({ id, label }) => (
        <PanelRow
          key={id}
          id={id}
          label={label}
          wide={wide}
          ...
        />
      ))}
    ...
  </nav>
)}
```

每个入口是一个 `PanelRow`（第 66-110 行）：

- 按钮外面包一层 `Tooltip`；
- 点击按钮执行 `selectPanel(id)` 切换主区域页面；
- 按钮里显示图标：`renderFactorySlot('sidebar.panel.icon', { id, size, active })`；
- 展开时显示文字 `label`；
- 选中状态由 `usePanelInfo(info => info.activePanelId === id)` 控制。

所以真实版的分工是：

- `ui-sidebar` 画按钮外壳、处理点击、高亮；
- 每个面板插件注册到 `sidebar.panellist` 的内容是**图标组件**（例如 `PluginsPanelIcon`），
  以及 `id/order/label` 这些文字信息；
- 按钮里的图标通过 `PanelIcon` 工厂 → `renderSlot('sidebar.panellist', { size, active }, { only: id })`
  单独渲染出来（`PanelIcon.tsx` 第 11 行）。

mini 同样用 React 组件渲染侧边栏，但简化掉了图标、快照 store 和 `hooks` 绑定：`SidebarRoot` 直接用 `useSyncExternalStore` 订阅 `slots`，再读 `options.id / options.label` 画文字按钮。改造过程见 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 和 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)。

### 3. 真实 `entriesOfSlot` 的内部逻辑：`ui-slots/src/client/index.ts` 第 1430-1449 行

```ts
entriesOfSlot(key: string): readonly StoredEntry[] {
  const rec = this.records.get(key)
  if (!rec?.spec) return NO_ENTRIES
  const kind = rec.spec.kind
  if (kind === 'chain') return rec.entries
  const heads: StoredEntry[] = []
  const seenCells = new Set<string | undefined>()
  for (const entry of rec.entries) {
    if (this.abdicated.has(entry)) continue
    // single-kind entries all share the one undefined cell.
    const cell = kind === 'keyed' ? entry.options.key
      : kind === 'list' ? entry.options.id
        : kind === 'hoc' ? hocCell(entry)
          : undefined
    if (seenCells.has(cell)) continue
    seenCells.add(cell)
    heads.push(entry)
  }
  return heads
}
```

对于 `list` 槽位：

- 每个 `id` 算一个位置（cell），同一个 `id` 只保留第一个；
- 返回结果的顺序就是注册时排好的顺序（`register` 会按 `priority` 和 `order` 排序，见第 1359-1361 行）。

mini 的实现更简单：`entriesOfSlot` 直接返回数组副本，排序在 `register` 里用 `order` 做了一次。

---

## 四、谁往 `sidebar.panellist` 里注册？（真实版 vs 迷你版）

真实版注册示例：

```ts
// packages/client/ui-plugin-manager/src/client/index.ts 第 186-192 行
yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist',
  id: PANEL_ID,                // 'plugins'
  order: 0,
  label: () => t('panel'),
  locale: NS,
}, PluginsPanelIcon))
```

```ts
// packages/client/ui-schedule/src/client/index.ts 第 246-252 行
yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist',
  id: PANEL_ID,                // 'schedules'
  order: 10,
  locale: MANAGER_NS,
  label: () => t('panel'),
}, TaskManagerIcon))
```

```ts
// packages/client/ui-demo-panel/src/client/index.ts 第 40-46 行
ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
  name: 'sidebar.panellist',
  id: PANEL_ID,                // 'demo'
  order: 20,
  label: () => t('panel'),
  locale: NS,
}, DemoPanelIcon))
```

对应 mini 里的三个入口：

| 插件 | id / key | order | label | 组件 |
| --- | --- | --- | --- | --- |
| `ui-plugin-manager` | `plugins` | 0 | 插件 | `PluginManagerPage`（main）+ 无（panellist） |
| `ui-demo-panel` | `demo` | 10 | 我的演示 | `DemoPage`（main）+ 无（panellist） |
| `ui-demo-a-panel` | `demo-a` | 20 | 我的演示a | `DemoPage`（main）+ 无（panellist） |

真实版多传了一个图标组件；mini 省掉了图标，所以 panellist 注册只传 `options`。

---

## 五、完整流程对照

真实 DSH：

```
ui-layout 注册 root（children 声明 sidebar / main ...）
        ↓
ui-sidebar inject('sidebar') 等 sidebar 声明完成
        ↓
ui-sidebar apply 里注册 sidebar.panel.icon 工厂
  children 里声明 sidebar.panellist（kind: list）
        ↓
各面板插件 inject('sidebar.panellist') 后 register：
  { id, order, label, locale } + 图标组件
        ↓
register 把条目放进记录、排序，并通知订阅者
        ↓
ui-sidebar 的 syncPanels 被触发
  ctx.slots.entriesOfSlot('sidebar.panellist')
  → 取 id/order/label，排序，更新 panels store
        ↓
React 重新渲染 SidebarRoot
  panels.map → PanelRow → 显示按钮和文字
  图标：PanelIcon 工厂 → renderSlot('sidebar.panellist', { size, active }, { only: id })
```

dsh-mini：

```
ui-layout declare('root'/'sidebar'/'main')
        ↓
ui-sidebar inject('sidebar') 后 register 到 sidebar 槽位
  并且 declare('sidebar.panellist', 'list')
        ↓
各面板插件 slots.inject('sidebar.panellist') 后 register：
  { id, order, label }（无图标）
        ↓
slots.register 放入列表、按 order 排序、更新快照、notify
        ↓
SidebarRoot 里 useSyncExternalStore 的订阅被触发
  → React 重新执行 SidebarRoot
  → slots.entriesOfSlot('sidebar.panellist') 取出最新快照
  → map 成 <button> 交给 React 渲染
```

两种实现的思路完全一样：
**声明槽位 → 面板插件注册 → 槽位通知 → 侧边栏读取条目并由 React 重新渲染。**

区别只是真实版用了 TypeScript 类型契约、`children` 连带声明、图标工厂、`panels` 快照 store 和 `hooks` → `usePanels` 绑定；mini 用最少的代码把这些环节压缩成一个文件，React 订阅直接用 `useSyncExternalStore`。

---

## 六、自测三问

1. 真实项目里，`sidebar.panellist` 的「运行时声明」具体在哪个文件、哪一行？为什么写在一个 `registerFactory` 里？
2. 真实项目里，`entriesOfSlot('sidebar.panellist')` 在哪里被调用？读出来的数据之后交给了谁？
3. 为什么真实版的 `sidebar.panellist` 注册要传一个图标组件，而 mini 不需要？

参考答案：

1. `packages/client/ui-sidebar/src/client/index.ts` 第 89-92 行，`registerFactory({ name: 'sidebar.panel.icon', children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } } }, PanelIcon)`。因为 `PanelIcon` 需要 `renderSlot('sidebar.panellist', ..., { only: id })`，声明和真正使用它的工厂绑定在一起。类型契约在 `contract/slots.ts` 第 53 行。
2. 在 `ui-sidebar/src/client/index.ts` 第 58 行 `syncPanels()` 里调用，取出 `id/order/label` 排序后写入 `panels` 快照 store，再通过 `injectProps().hooks.panels` 传给 `SidebarRoot.tsx`，由 React 渲染成 `PanelRow`。
3. 真实版按钮的图标由各插件自己提供（`PluginsPanelIcon`、`TaskManagerIcon`、`DemoPanelIcon`），`ui-sidebar` 只负责按钮外壳和文字；mini 为了精简去掉了图标，只需要 `id/order/label` 就能画出文字按钮。
