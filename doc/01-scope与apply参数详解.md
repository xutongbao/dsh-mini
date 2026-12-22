# 读懂 `def.apply(scope, def.meta)`：scope 是什么，meta 从哪来

> 对应代码：`src/shared/context.ts` 的 `plugin(def)` 部分。
> 这一行看起来平平无奇，其实是整个迷你 Cordis 最核心的一步：**把插件专属的小 `ctx` 交给插件使用。**

---

## 一、先把这行放回上下文

`context.ts` 的 `plugin(def)` 长这样（只保留主干）：

```js
plugin(def) {
  const cleanups = []   // 这个插件专属的清理清单
  let disposed = false

  const scope = {       // 给这个插件造的小 ctx
    provide: ctx.provide,
    get: ctx.get,
    inject: ctx.inject,
    plugin: ctx.plugin,
    effect(fn, label = '') {
      if (disposed) throw new Error(...)
      const cleanup = fn()
      if (typeof cleanup === 'function') {
        cleanups.push({ fn: cleanup, label: label || def.name })
      }
      return cleanup
    },
  }

  const handle = { /* dispose() 会按相反顺序执行 cleanups */ }
  handles.add(handle)

  // 等依赖齐了再激活插件
  const cancelWait = ctx.inject(def.inject ?? [], () => {
    if (disposed) return
    console.log(`[plugin] 激活：${def.name}`)
    try {
      def.apply(scope, def.meta)   // ← 就是这一行
    } catch (error) {
      console.error(`[plugin] 激活失败：${def.name}`, error)
    }
  })
  ...
}
```

依赖满足后，`ctx.inject` 的回调被调用，里面执行 `def.apply(scope, def.meta)`。

拆开看：

| 部分 | 含义 |
| --- | --- |
| `def` | 插件定义对象，至少有 `name`、`inject`、`apply`，可能带 `meta` |
| `def.apply` | 插件模块导出的启动函数，也就是 `export function apply(ctx) {...}` |
| `scope` | 第一个参数：这个插件专属的上下文 |
| `def.meta` | 第二个参数：加载器顺带塞给插件的附加信息 |

---

## 二、`def` 是从哪来的？

### 1. Host 端（Node）

`src/host/main.mjs` 里：

```js
const mod = await import(pathToFileURL(join(dir, meta.host)).href)
ctx.plugin({
  name: row.name,
  inject: mod.inject ?? [],
  apply: mod.apply,
  meta: { config: row.config ?? {}, rootDir },
})
```

所以 Host 插件的 `def` 长这样：

```js
{
  name: 'host-webserver',
  inject: ['browserManifest'],
  apply: [Function: apply],
  meta: {
    config: { port: 3100, title: '迷你版 DeepSeek Harness 666' },
    rootDir: 'D:/source/dsh-mini',
  },
}
```

`config` 来自 YAML 补丁叠加后的最终插件行；`rootDir` 是项目根目录，方便插件找文件。

### 2. 浏览器端

`src/web/boot.ts` 里：

```ts
await loadScript(item)                 // 先加载打包后的 /plugins/<id>/client.js bundle
const mod = moduleTable.import(id)     // 再从模块表执行工厂，拿到模块 exports
const def = { id: item.id, name: item.name, inject: mod.inject ?? [], apply: mod.apply }
```

浏览器插件的 `def` 只有四个字段，**没有 `meta`**。所以浏览器端 `def.meta` 是 `undefined`。

> 这也是为什么浏览器插件的 `apply` 都只写一个参数 `apply(ctx)`。
> 如果浏览器插件写 `apply(ctx, { config })` 就会报错：`undefined` 不能解构。
> （想让浏览器插件也拿配置，需要以后在 `boot.ts` 组装 `def` 时补一个 `meta` 字段。）

### 3. 千万别混淆两个 `meta`

`main.mjs` 里有两处叫 `meta` 的东西：

```js
const meta = JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8')) // ① plugin.json 的内容
if (!meta.host) continue

ctx.plugin({
  ...
  meta: { config: row.config ?? {}, rootDir }, // ② 传给 apply 的第二个参数
})
```

- ① 是磁盘上的 `plugin.json`（里面写了 `host`、`dsh.client`、`mini.toggleable`），Host 用它决定怎么加载插件；
- ② 是运行时组装的附加信息，插件 `apply` 里拿到的 `meta` 是它。

名字撞了，但两者不是同一个对象。

---

## 三、第一个参数 `scope` 详解

### 1. 它是什么

`scope` 是每个插件**独享**的上下文对象。插件代码里的 `ctx` 参数，接到的就是它：

```js
// src/plugins/ui-demo-a-panel/client.tsx
export function apply(ctx: PluginScope): void {   // 这里的 ctx === context.ts 里的 scope
  ctx.effect(...)              // 清理函数记到 ui-demo-a-panel 自己的清单
}
```

### 2. 它和根 `ctx` 有什么不同

| 能力 | 根 `ctx` | 插件 `scope` |
| --- | --- | --- |
| `provide(name, value)` | ✅ 全局服务表 | ✅ 同一个函数（共享） |
| `get(name)` | ✅ | ✅ 同一个函数（共享） |
| `inject(deps, fn)` | ✅ | ✅ 同一个函数（共享） |
| `plugin(def)` | ✅ 可以再激活子插件 | ✅ 同一个函数 |
| `dispose()` | ✅ 销毁整个上下文 | ❌ 没有，插件不能一键销毁全应用 |
| `effect(fn, label)` | ❌ 没有 | ✅ 只属于这个插件，记到自己的 `cleanups` |
| 私有状态 | `services` / `waiting` / `handles` | `cleanups` / `disposed` |

一句话：**服务是大家共享的，清理清单是各管各的。**

### 3. 为什么 `effect` 必须放在 `scope` 上

因为 `effect` 需要知道“这是谁登记的”。它定义在 `plugin(def)` 内部，闭包里能直接看到当前插件的 `cleanups` 和 `disposed`：

```js
const scope = {
  effect(fn, label = '') {
    if (disposed) throw new Error(`[${def.name}] 插件已销毁，不能再登记 effect`)
    const cleanup = fn()
    if (typeof cleanup === 'function') {
      cleanups.push({ fn: cleanup, label: label || def.name })
    }
    return cleanup
  },
}
```

插件 A 调用 `scopeA.effect(...)` → 进 `cleanupsA`；
插件 B 调用 `scopeB.effect(...)` → 进 `cleanupsB`。

如果把 `effect` 放在根 `ctx` 上，所有插件的清理函数就混进一个列表，停用 A 时可能误伤 B。

### 4. `scope` 的完整生命周期

```
ctx.plugin(def)
  │
  ├─ 创建 cleanups = []
  ├─ 创建 disposed = false
  ├─ 创建 scope = { provide, get, inject, plugin, effect }
  ├─ 创建 handle = { dispose() }
  ├─ handles.add(handle)
  ├─ ctx.inject(def.inject, 回调)          ← 依赖没齐就等着
  │
  ▼ 依赖齐了（flush 触发）
def.apply(scope, def.meta)
  │
  ├─ 插件里调 ctx.effect(...)  → 清理函数压入 cleanups
  ├─ 插件里调 ctx.get('slots') → 从共享 services 取
  └─ apply 执行完
  │
  ▼ 之后某刻 handle.dispose()
  ├─ disposed = true                       ← 再登记 effect 会抛错
  ├─ cleanups 倒序逐个执行
  └─ handles.delete(handle)
```

销毁后再调用 `scope.effect(...)` 会直接抛错：

```
Error: [ui-demo-a-panel] 插件已销毁，不能再登记 effect
```

这是为了防止异步回调里“插件已经死了还想登记清理函数”的 bug。

---

## 四、第二个参数 `def.meta` 详解

### 1. Host 插件怎么用它

`src/plugins/host-webserver/host.mjs`：

```js
export function apply(ctx, { config, rootDir }) {
  const manifest = ctx.get('browserManifest')
  const port = config.port ?? 3100
  const title = config.title ?? 'Mini Harness'
  ...
  const template = await readFile(join(rootDir, 'dist/web/index.html'), 'utf8')
  ...
}
```

这里第二个参数直接解构成了 `{ config, rootDir }`，然后：

- `config.port` → 监听哪个端口；
- `config.title` → 替换 HTML 里的 `{{SITE_TITLE}}`；
- `rootDir` → 找到 Vite 构建出来的 `dist/web/index.html`。

这些值正是 `bundles/web-app/cordis.patch.yml` 里配置的：

```yaml
- id: host-webserver
  config:
    port: 3100
    title: 迷你版 DeepSeek Harness 666
```

YAML 里的 `config` → `main.mjs` 的 `row.config` → `def.meta.config` → `apply` 第二个参数。

### 2. `host-modules` 只需要 `rootDir`

```js
export function apply(ctx, { rootDir }) {
  ...
  const dir = join(rootDir, 'src/plugins', row.name)
  ...
}
```

它不关心 `config`，只解构了自己需要的 `rootDir`。

### 3. 浏览器插件不用第二个参数

`src/plugins/ui-demo-a-panel/client.tsx`：

```ts
export function apply(ctx: PluginScope): void {
  const slots = ctx.get('slots')
  ...
}
```

因为浏览器端 `boot.ts` 没有给 `def` 加 `meta`，第二个参数是 `undefined`。插件只声明一个参数，就不会碰到它。

### 4. 如果插件不接第二个参数

```js
export function apply(ctx) { ... }
```

JavaScript 允许函数只声明需要的参数，调用时多传的 `def.meta` 被忽略，不会报错。

---

## 五、和真实 Cordis / DSH 的对应

| 迷你版 | 真实 Cordis / DSH |
| --- | --- |
| `def.apply(scope, def.meta)` | Cordis 激活插件时也是把插件专属的上下文（Fiber 的 ctx）交给 `apply`，第二个参数通常是插件配置 |
| `scope` 是普通对象，手写了 `effect` | 真实是 `Fiber` 上的 `effect`，支持异步、生成器、依赖变化重载等 |
| Host 的 `meta = { config, rootDir }` | 真实插件通过配置和上下文里的服务拿信息，`apply(ctx, config)` 的 `config` 就是配置本身 |
| 浏览器插件无 `meta` | 真实插件配置在构建/宿主侧注入，浏览器插件通过 `ctx` 获取需要的服务 |

所以这行代码想表达的设计是：

> **插件不直接碰全局世界。加载器把“你是谁、你能看到什么、你该怎么收摊”打包成一个 `scope` 交给你，再附上一张 `meta` 小纸条。**

---

## 六、自测三问

1. `ui-demo-a-panel` 的 `apply(ctx)` 里的 `ctx` 是根 `ctx` 还是 `scope`？为什么它调 `ctx.effect` 不会影响别的插件？
2. `host-webserver` 里的 `config.port`、`rootDir` 分别从哪来？
3. 如果在浏览器插件里写 `export function apply(ctx, { config })` 会发生什么？为什么？

答案：

1. 是 `scope`。每个插件的 `effect` 闭包各自绑定自己的 `cleanups`。
2. `config.port` 来自 YAML 插件行的 `config`，经 `main.mjs` 放进 `def.meta`；`rootDir` 是 `main.mjs` 计算的项目根目录，也在 `def.meta` 里。
3. 会报错。浏览器端 `boot.ts` 构造的 `def` 没有 `meta`，第二个参数是 `undefined`，解构会抛 `TypeError`；浏览器插件应只写 `apply(ctx)`。
