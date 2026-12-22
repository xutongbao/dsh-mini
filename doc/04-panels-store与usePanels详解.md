# `panels` 这个 store 是怎么变成 `SidebarRoot` 里的 `usePanels` 的？

> 对应上一篇文章 [03-sidebar.panellist在真实项目的实现分析.md](./03-sidebar.panellist在真实项目的实现分析.md) 里的这一段：
>
> > 通过 `injectProps().hooks.panels` 传给 `SidebarRoot.tsx`，
> > `SidebarRoot.tsx` 里通过 `usePanels(snapshot => snapshot)` 读取（第 167 行）。
>
> 看起来像是「传了一个 `panels` 对象，组件里却多出一个 `usePanels` 函数」。
> 这篇把中间这一步拆开讲清楚：**没有 React 的数据怎么进到 React 组件里，并且能触发重新渲染。**

---

## 一、先看完整链路

```
ui-sidebar/src/client/index.ts
  ① createSnapshotStore([])           创建 panels 数据仓库（普通 JS 对象，不是 React 状态）
  ② syncPanels()                      读 sidebar.panellist 槽位 → 算出新的面板列表
       panels.set(next)               把新列表放进仓库
  ③ injectProps() 返回
       { ...回调函数, hooks: { panels, shortcuts, entryPins, entryActions } }
  ④ ctx.slots.register({ ..., inject: injectProps }, SidebarRoot)
             │
             ▼
ui-renderer（渲染器）渲染 SidebarRoot 时：
  ⑤ 调用 inject 工厂 → 得到 injectProps() 的返回对象
  ⑥ 发现里面有 hooks 字段 → 把 hooks.panels 转换成一个函数 usePanels
       ⑦ 转换方式：usePanels = observableHook(panels)
            = bindSnapshotSelector(panels)
            = 内部用 useSyncExternalStoreWithSelector 订阅 panels
  ⑧ 把转换后的对象作为 props 展开传给 SidebarRoot：
       <SidebarRoot {...其他props} usePanels={...} useEntryPins={...} ... />
             │
             ▼
ui-sidebar/src/client/SidebarRoot.tsx
  ⑨ 第 158 行：从 props 里解构出 usePanels
  ⑩ 第 167 行：const panels = usePanels(snapshot => snapshot)
  ⑪ 第 395-427 行：panels.map(...) 渲染每个入口按钮
  ⑫ 当 panels.set(next) 时，usePanels 内部订阅被触发 → React 重新渲染 SidebarRoot
```

关键点一句话：

> **`injectProps` 返回的 `hooks.panels` 是一个普通数据仓库（有 `getSnapshot/subscribe`）；渲染器把它包成一个 React Hook `usePanels`；组件调用这个 Hook 读取并订阅数据。**

---

## 二、第 1 步：`panels` 是一个什么对象

`packages/client/ui-sidebar/src/client/index.ts` 第 56 行：

```ts
const panels = createSnapshotStore<readonly SidebarPanelMetadata[]>([])
```

`createSnapshotStore` 来自 `packages/client/store/src/client/index.ts`（第 132-165 行），
它返回的对象长这样：

```ts
{
  getSnapshot(): T,              // 读取当前保存的数据
  subscribe(fn): () => void,     // 注册监听函数；数据变化时调用 fn，返回取消监听函数
  update(mutator): void,         // 用 immer 草稿方式修改数据
  set(next): void,               // 直接替换成新数据
}
```

它**不是 React 的 state，也不是 React Hook**，就是一个普通 JS 对象。
外部不依赖 React 的代码也能用：调用 `getSnapshot()` 就能取数据，调用 `subscribe()` 就能监听变化。

`panels` 里的数据长这样（类型 `SidebarPanelMetadata`）：

```ts
[
  { id: 'plugins', order: 0, label: '插件' },
  { id: 'schedules', order: 10, label: '定时任务' },
  { id: 'demo', order: 20, label: '演示' },
]
```

---

## 三、第 2 步：谁负责往 `panels` 里写数据

还是 `ui-sidebar/src/client/index.ts` 第 57-71 行：

```ts
const syncPanels = (): void => {
  // 1. 从槽位里读出所有 sidebar.panellist 的注册项，只取 options
  const next = ctx.slots.entriesOfSlot('sidebar.panellist').map(({ options }) => {
    const id = options.id as MainPanelId
    return { id, order: options.order ?? 0, label: resolveSlotLabel(options.label) ?? id }
  }).sort((a, b) => a.order - b.order) // 2. 按 order 排序

  // 3. 和上次数据比较，完全相同就不更新
  const previous = panels.getSnapshot()
  if (previous.length === next.length && previous.every((panel, index) => {
    const candidate = next[index] as SidebarPanelMetadata
    return panel.id === candidate.id && panel.order === candidate.order && panel.label === candidate.label
  })) return

  // 4. 有变化才写入仓库
  panels.set(next)
}

// 订阅 sidebar.panellist 槽位：有人注册/注销入口时重新同步
ctx.effect(() => ctx.slots.subscribe('sidebar.panellist', syncPanels), 'ui-sidebar: panel entries')
// 订阅语言变化：切换语言后 label 结果会变，也要重新同步
ctx.effect(() => ctx.locale.subscribe(syncPanels), 'ui-sidebar: panel labels')

...

syncPanels() // apply 最后先同步一次
```

也就是说：

- 面板插件调用 `ctx.slots.register({ name: 'sidebar.panellist', ... })`；
- 槽位系统通知 `syncPanels`；
- `syncPanels` 调用 `entriesOfSlot`，把结果转换成 `panels` 需要的数据格式；
- 调用 `panels.set(next)` 更新仓库。

`panels` 是「槽位数据」和「React 界面」之间的**中间数据层**。

---

## 四、第 3 步：为什么把 `panels` 放进 `hooks` 里

`ui-sidebar/src/client/index.ts` 第 78-87 行：

```ts
const injectProps = (): SidebarRootInjected => ({
  startSession: (workspaceId) => { workspaceNavigation.startSession(workspaceId) },
  toggleSidebar: () => { ctx.layout.toggleSidebar() },
  selectPanel: (id) => { ctx.layout.selectPanel(id) },
  setPinned: panelPins.setPinned,
  trackEntryClick: (attributes) => { ctx.get('productAnalytics')?.track('sidebar_menu_click', attributes) },
  hooks: {
    panels,                         // ← 普通数据仓库
    shortcuts: ctx.shortcuts.catalog,
    entryPins: panelPins.unpinned,
    entryActions,
  },
})
```

然后注册 `sidebar` 槽位时把它作为 `inject` 传进去（第 97-111 行）：

```ts
ctx.slots.register({
  name: 'sidebar',
  locale: NS,
  children: { ... },
  inject: injectProps, // ← 渲染 SidebarRoot 前会调用这个函数
}, SidebarRoot)
```

`SidebarRootInjected` 类型定义在 `contract/slots.ts` 第 234-262 行：

```ts
export type SidebarRootInjected = {
  startSession: ...
  toggleSidebar: ...
  selectPanel: ...
  setPinned: ...
  trackEntryClick: ...
  /** Private reactive sources bound to framework selector hooks. */
  hooks: {
    panels: ObservableSnapshot<readonly SidebarPanelMetadata[]>
    shortcuts: ObservableSnapshot<readonly ShortcutCatalogEntry[]>
    entryPins: ObservableSnapshot<readonly string[]>
    entryActions: ObservableSnapshot<boolean>
  }
}
```

注释写得很清楚：这些是「响应式数据源」，会被框架绑定成 selector hooks。

**约定：`hooks` 是保留字段。**
放在 `hooks` 里的每一项 `xxx`，不会原样传给组件，而是被渲染器改造成 `useXxx` 函数。

---

## 五、第 4 步：渲染器把 `hooks.panels` 变成 `usePanels`

### 1. 调用 `inject` 工厂

`packages/client/ui-renderer/src/client/scoped-slots.tsx` 第 194-207 行：

```ts
function runInject(entry, binding, actions): InjectedProps {
  const inject = entry.inject
  if (!inject) return EMPTY_INJECTED_PROPS
  ...
  return bindInjectSources((inject as (...args: unknown[]) => InjectedProps)(...args))
}
```

渲染 `SidebarRoot` 之前，渲染器会执行 `injectProps()`，拿到它返回的对象，再交给 `bindInjectSources`。

### 2. 把 `hooks` 里的每一项转成 `useXxx`

`scoped-slots.tsx` 第 210-229 行：

```ts
function bindInjectSources(face: InjectedProps): InjectedProps {
  const sources = face['hooks']
  const keyedSources = face['keyedHooks']
  if (sources === undefined && keyedSources === undefined) return face

  const { hooks: _hooks, keyedHooks: _keyedHooks, ...rest } = face
  const bound: InjectedProps = rest

  for (const [name, source] of Object.entries(
    (sources ?? {}) as Record<string, HostObservable<unknown>>,
  )) {
    const hookName = standardHookPropName(name) // 'panels' → 'usePanels'
    bound[hookName] = observableHook(source)
  }
  ...
  return bound
}
```

`standardHookPropName` 在 `packages/client/ui-slots/src/client/renderer.ts` 第 42-44 行：

```ts
export function standardHookPropName(name: string): string {
  return `use${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`
}
```

所以：

| 原来的名字 | 转换后的 Hook 名 |
| --- | --- |
| `panels` | `usePanels` |
| `shortcuts` | `useShortcuts` |
| `entryPins` | `useEntryPins` |
| `entryActions` | `useEntryActions` |

### 3. `observableHook(source)` 做了什么

`packages/client/ui-renderer/src/client/bindings.tsx` 第 69-76 行：

```ts
export function observableHook<T>(source: HostObservable<T>): SnapshotSelectorHook<T> {
  let hook = hookCache.get(source)
  if (hook === undefined) {
    hook = bindSnapshotSelector(source)
    hookCache.set(source, hook)
  }
  return hook
}
```

`hookCache` 是一个 `WeakMap`：同一个 `panels` 对象只会生成一次 `usePanels` 函数，
每次渲染拿到的都是同一个 Hook 函数引用，避免无谓变化。

`bindSnapshotSelector` 在 `bindings.tsx` 同目录的 `bind.ts` 第 20-26 行：

```ts
export function bindSnapshotSelector<T>(w: HostObservable<T>): SnapshotSelectorHook<T> {
  const subscribe = (fn: () => void) => w.subscribe(fn)
  const getSnapshot = () => w.getSnapshot()
  return function useSelector<S>(sel: (s: T) => S, eq?: (a: S, b: S) => boolean): S {
    return useSyncExternalStoreWithSelector(subscribe, getSnapshot, undefined, sel, eq)
  }
}
```

它把仓库的 `subscribe` / `getSnapshot` 接到 React 官方提供的
`useSyncExternalStoreWithSelector`（来自 `use-sync-external-store` 包）上。

这个 Hook 的作用是：

1. 组件渲染时调用 `getSnapshot()` 读取当前数据；
2. 用 `sel` 函数从数据里**选**出组件关心的那部分；
3. 组件挂载时调用 `subscribe` 订阅数据变化，卸载时自动取消订阅；
4. 数据变化后，如果选出的值和上次不同，就通知 React 重新渲染组件；
5. 比较方式默认是 `Object.is`，也可以传第二个参数 `eq` 自定义比较函数。

### 4. 最终怎么变成组件的 props

`scoped-slots.tsx` 第 697-711 行：

```tsx
function renderEntry(slotKey, Comp, kit, standard, injected, slotInjected, ...) {
  if (slotInjected.slotHookFactories === undefined) {
    return <Comp {...kit} {...injected} {...slotInjected.props} {...ownerProps}>{children}</Comp>
  }
  ...
}
```

`injected` 就是上面 `bindInjectSources` 处理后的对象，长这样：

```js
{
  startSession: ...,
  toggleSidebar: ...,
  selectPanel: ...,
  setPinned: ...,
  trackEntryClick: ...,
  usePanels: [Function],
  useShortcuts: [Function],
  useEntryPins: [Function],
  useEntryActions: [Function],
}
```

通过 `{...injected}` 展开后，`SidebarRoot` 就收到了 `usePanels` 这个 prop。

### 5. 类型层面也做了同样的转换

`packages/client/ui-slots/src/client/index.ts` 第 605-629 行：

```ts
/** Selector-hook share synthesized from an entry inject hooks compartment. */
export type PropsHooks<HS extends HooksSources> = {
  [N in keyof HS & string as `use${Capitalize<N>}`]:
  SnapshotSelectorHook<HS[N] extends HostObservable<infer T> ? T : never>
}

export type InjectFace<I extends object> =
  I extends { hooks: infer HS extends HooksSources }
    ? Omit<I, 'hooks'> & PropsHooks<HS>
    : I
```

`SidebarRootComponentProps` 里有一个 `InjectFace<SidebarRootInjected>`，
所以 TypeScript 知道组件 props 里有 `usePanels`、`useShortcuts` 等，而不是 `hooks.panels`。

---

## 六、第 5 步：`SidebarRoot` 里怎么用 `usePanels`

`packages/client/ui-sidebar/src/client/SidebarRoot.tsx` 第 150-170 行（节选）：

```tsx
export function SidebarRoot({
  ...
  usePanels,
  useEntryPins,
  useEntryActions,
  useShortcuts,
  usePanelInfo,
  t,
  renderSlot,
  renderFactorySlot,
}: SidebarRootComponentProps) {
  const panels = usePanels(snapshot => snapshot)
  const unpinned = useEntryPins(ids => ids)
  const activePanelId = usePanelInfo(info => info.activePanelId)
  const hasEntryActions = useEntryActions(registered => registered)
  ...
}
```

### `usePanels(snapshot => snapshot)` 是什么意思

`usePanels` 接收一个函数 `selector`，意思是「从完整数据里选哪一部分」：

- 这里写的是 `snapshot => snapshot`，也就是「把整个数组原样返回」；
- 所以 `panels` 就是当前所有入口组成的数组；
- 另一种写法 `useEntryPins(ids => ids)` 同样是把整个数组取出来；
- 而 `usePanelInfo(info => info.activePanelId)` 只取当前选中面板的 id 这一个字符串。

如果只想让组件在某个字段变化时才重新渲染，可以把 selector 写得更有针对性，
例如 `usePanels(list => list.length)` 只在入口数量变化时重新渲染。

### 为什么 `panels.set(next)` 能让组件重新渲染

1. `syncPanels` 调 `panels.set(next)`，仓库内部用 zustand 的 `setState` 保存新数组并通知所有订阅者；
2. `usePanels` 内部的 `useSyncExternalStoreWithSelector` 收到通知；
3. 重新调用 `getSnapshot()` 拿到新数组，再执行 `snapshot => snapshot`；
4. 新数组和旧数组不是同一个引用，`Object.is` 比较结果为 `false`；
5. React 安排重新渲染 `SidebarRoot`；
6. `SidebarRoot` 再次执行，`usePanels(snapshot => snapshot)` 返回新的 `panels`；
7. 第 395-427 行根据新的 `panels` 列表画出导航按钮。

注意 `syncPanels` 里专门做了「新旧内容相同就不 `set`」的判断（第 63-67 行），
就是为了避免数据没变时 `panels.set` 生成新数组，导致多余的重渲染。

### 不会无限循环吗

不会。`SidebarRoot` 只是读取 `panels` 并渲染，不会在渲染过程中去改 `panels`；
只有槽位注册/注销和语言切换才会触发 `syncPanels` → `panels.set`。

### 卸载时怎么取消订阅

组件卸载（例如插件停用或整个页面销毁）时，`useSyncExternalStoreWithSelector` 会自动调用 `subscribe` 返回的取消订阅函数。
所以不需要在 `SidebarRoot` 里手写 `useEffect` 去取消订阅。

---

## 七、为什么绕这么一圈？直接传 `panels` 不行吗

不行，因为 `SidebarRoot` 是 React 组件，普通 JS 对象发生变化时 React 是不知道的。

假设直接把 `panels` 对象当 prop 传进去：

```tsx
function SidebarRoot({ panels }) {
  // 这里拿到的只是注册那一刻的数组引用
  // 之后 syncPanels 调用 panels.set(next) 时，组件不会自动重新渲染
}
```

要让 React 知道数据变了，只有几种方式：

| 方式 | 做法 | 本项目选不选 |
| --- | --- | --- |
| 把数据放进 `useState` | 在组件里维护状态，变化时 `setState` | 不选：数据产生在插件 apply 里，不在组件里，跨组件共享也不方便 |
| Context + Provider | 包一层 React Context，组件用 `useContext` | 不选：每个插件都要自己搭 Provider，样板代码多 |
| 外部 store + `useSyncExternalStore` | 数据放在 React 外面，组件通过 Hook 订阅 | ✅ 选这个：`createSnapshotStore` + `usePanels` |

`hooks` 这套约定的好处是：

1. **插件作者不用写 React 样板**：在 `injectProps` 里声明 `hooks: { panels }` 就行；
2. **数据源不依赖 React**：`createSnapshotStore` 是纯 JS，测试、非 React 代码也能直接读写；
3. **渲染器统一转换**：`hooks.panels` → `usePanels` 由 `ui-renderer` 自动完成，且按数据源缓存 Hook；
4. **组件只订阅自己关心的部分**：通过 selector 控制，减少不必要的重渲染。

---

## 八、和 dsh-mini 对照

mini 现在使用 React 19 + TypeScript/TSX 渲染（见 [07-mini改用React渲染.md](./07-mini改用React渲染.md) 和 [08-对齐真实DSH的构建方式.md](./08-对齐真实DSH的构建方式.md)），但**还没有** `createSnapshotStore`、`panels` store 和 `hooks` → `usePanels` 这一整套绑定；它直接用 React 自带的 `useSyncExternalStore` 订阅槽位和 `layout` 服务：

```tsx
// dsh-mini/src/plugins/ui-sidebar/client.tsx（节选）
const subscribePanels = (onChange: () => void) => slots.subscribe('sidebar.panellist', onChange)
const getPanels = () => slots.entriesOfSlot('sidebar.panellist')

function SidebarRoot() {
  // 订阅入口列表：槽位变化时 React 自动重新渲染
  const panels = useSyncExternalStore(subscribePanels, getPanels)
  // 订阅当前选中的面板
  const activePanelId = useSyncExternalStore(layout.subscribe, layout.getSnapshot)

  return (
    <div className="sidebar">
      <button className="brand" onClick={() => layout.selectPanel(null)}>迷你 Harness</button>
      <nav className="sidebar-nav">
        {panels.map(({ options }) => {
          const id = options.id ?? ''
          const label = options.label ?? id
          return (
            <button
              key={id}
              className={`panel-row${activePanelId === id ? ' active' : ''}`}
              onClick={() => layout.selectPanel(id)}
            >
              {label}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
```

对应关系：

| 真实 DSH | dsh-mini |
| --- | --- |
| `syncPanels()` 把槽位数据整理成 `panels` 数组 | `getPanels` 直接返回槽位快照，组件里再 `map` 取值 |
| `panels.set(next)` 写入快照 store | 槽位注册/注销时 `slots.tsx` 更新自己的快照数组 |
| `ctx.slots.subscribe(...)` 触发同步 | `useSyncExternalStore` 内部调用 `slots.subscribe('sidebar.panellist', ...)` |
| `hooks: { panels }` → 渲染器转成 `usePanels` | 没有自动转换，组件自己写 `useSyncExternalStore` |
| `SidebarRoot` 用 `usePanels(...)` 读数据并自动订阅 | `SidebarRoot` 用 `useSyncExternalStore(getSnapshot, subscribe)` 读数据并自动订阅 |
| 数据变化 → React 重新渲染 | 数据变化 → React 重新渲染 |

也就是说：

- mini 里的 `useSyncExternalStore(subscribePanels, getPanels)` 相当于真实版里「`panels` store + `usePanels`」在组件侧做的事；
- mini 里的 `entriesOfSlot(...)` 快照缓存相当于真实版 `createSnapshotStore` 最核心的「getSnapshot / subscribe」能力；
- 真实版多出来的 `createSnapshotStore` + `hooks` + `usePanels`，是为了让插件作者只声明数据源、渲染器统一生成 Hook，组件不用自己写订阅；这一步还没搬进 mini。

---

## 九、自测四问

1. `panels` 是 React 的 state 吗？它有哪些方法？
2. `injectProps` 里的 `hooks.panels` 为什么在 `SidebarRoot` 里变成了 `usePanels`？是哪两个函数完成转换的？
3. `usePanels(snapshot => snapshot)` 里的 `snapshot => snapshot` 有什么作用？如果写成 `usePanels(list => list.length)` 会怎样？
4. 为什么 `syncPanels` 在数据没变化时要提前 `return`，不调用 `panels.set(next)`？

参考答案：

1. 不是。`panels` 是 `createSnapshotStore` 创建的普通对象，提供 `getSnapshot`、`subscribe`、`update`、`set`。
2. 渲染器在 `bindInjectSources` 里遍历 `hooks` 的每一项，用 `standardHookPropName` 把 `panels` 转成 `usePanels`，再用 `observableHook(source)`（内部调用 `bindSnapshotSelector`）生成一个基于 `useSyncExternalStoreWithSelector` 的 Hook；类型层面 `InjectFace` 也做了 `hooks.panels` → `usePanels` 的映射。
3. `snapshot => snapshot` 表示返回仓库里的完整数组，任何数组内容变化都会让 `panels` 变成新数组并触发重新渲染。写成 `list => list.length` 时，组件只关心数量，数量不变就不会重新渲染（但渲染时拿到的 `panels` 也不再是完整数组，而是数字，需要按用途区分）。
4. `panels.set(next)` 每次都会生成新的数组引用并通知订阅者，进而触发 `SidebarRoot` 重新渲染；内容相同的时候跳过 `set`，避免无意义的重渲染。
