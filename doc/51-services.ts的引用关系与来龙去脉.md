# `services.ts` 的引用关系与来龙去脉

读 [packages/client/web/src/services.ts](../packages/client/web/src/services.ts) 时最容易疑惑的是：
**这个文件到底被谁引用？浏览器会加载它吗？`ctx.get('appRuntime')` 为什么会有类型？**

先给结论：

1. `services.ts` 是**纯类型文件**，里面只有 `interface` 和 `declare module`，没有任何运行时代码；
2. 仓库里只有 3 处**类型导入**引用它，编译成 JS 后这些 `import type` 会被完全删掉；
3. 浏览器运行时不会下载或执行 `services.ts`（`apps/web/dist` 里没有它）；
4. 真正提供 `pluginControl`、`appRuntime` 两个服务的是 `boot.ts`，它调用 `ctx.provide(...)` 把对象放进 Cordis；
5. `services.ts` 的作用是：在**编译/类型检查阶段**告诉 TypeScript「这两个服务长什么样」，让 `ctx.get('...')` 自动获得正确类型。

---

## 一、先分清「编译时」和「运行时」

普通 Vite/React 项目里，`import type` 也经常出现，但新手容易把「源码里写了 import」理解成「浏览器一定会加载这个文件」。
在 TypeScript 里：

```ts
import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'
```

这行只在**类型检查/编辑器提示**时有用；构建工具把它删掉，不会变成浏览器里的 `import` 请求。

可以对比：

| 写法 | 运行时会不会有 import | 作用 |
| --- | --- | --- |
| `import { createContext } from '@dsh-mini/cordis'` | 会 | 真正调用 `createContext()` |
| `import type { AppRuntimeService } from './services.ts'` | 不会，被删掉 | 只拿来标注变量/参数的类型 |
| `import type {} from '@dsh-mini/dsh-client-web/services'` | 不会，被删掉 | 空导入，只为让 TypeScript 看到这个文件的模块增强 |

---

## 二、直接引用 `services.ts` 的 3 个地方

用 grep 搜 `services`，源码里的直接引用只有下面三处，全部是 `import type`：

### 1. `packages/client/web/src/boot.ts`：用相对路径拿类型

```ts
// packages/client/web/src/boot.ts 第 33 行
import type { AppRuntimeService, PluginControlService } from './services.ts'
```

往下看 boot.ts 里的实际实现：

```ts
// 第 142 行左右：实现 pluginControl 服务，用 PluginControlService 标注类型
const pluginControl: PluginControlService = {
  list() { ... },
  disable(id) { ... },
  enable(id) { ... },
}

// 第 178 行：真正把服务放进 Cordis
ctx.provide('pluginControl', pluginControl)

// 第 226 行左右：实现 appRuntime 服务，用 AppRuntimeService 标注类型
const appRuntime: AppRuntimeService = {
  reloadPlugin(id, rev) { ... },
}

// 第 231 行：真正把服务放进 Cordis
ctx.provide('appRuntime', appRuntime)
```

这里 `services.ts` 的作用是给两个对象**标注类型**：
如果 `pluginControl` 少了 `list()`，或者 `reloadPlugin` 参数写错，`pnpm run typecheck` 会报错。

### 2. `packages/client/hmr/src/client/index.ts`：空导入触发模块增强

```ts
// 第 16 行
import type {} from '@dsh-mini/dsh-client-web/services'

// 第 29 行
const appRuntime = ctx.get('appRuntime')
appRuntime.reloadPlugin(message.id, message.rev)
```

`import type {}` 表示「不导入任何具体的名字，只把 `@dsh-mini/dsh-client-web/services` 这个模块的类型声明加载进来」。
加载进来后，`services.ts` 里的 `declare module '@dsh-mini/cordis' { interface ServiceMap { ... } }` 才会生效，
于是 `ctx.get('appRuntime')` 自动推导成 `AppRuntimeService`，才能直接调用 `reloadPlugin(...)`。

### 3. `packages/client/ui-plugin-manager/src/client/index.tsx`：导入 `PluginInfo`，顺带获得增强

```ts
// 第 17 行
import type { PluginInfo } from '@dsh-mini/dsh-client-web/services'

// 第 27 行
const pluginControl = ctx.get('pluginControl')
const plugins: PluginInfo[] = pluginControl.list()
```

这里既用到了具名类型 `PluginInfo`，也因为导入了同一个模块而一并获得 `ServiceMap` 增强，
所以 `ctx.get('pluginControl')` 自动是 `PluginControlService`。

除此之外，没有别的源码文件引用 `services.ts`。

---

## 三、`@dsh-mini/dsh-client-web/services` 这个包名怎么找到文件？

源码里写的是包名和子路径，不是相对路径，所以需要两层解析：

### 1. 仓库内开发 / 类型检查

根 [tsconfig.base.json](../tsconfig.base.json) 有一行 paths：

```json
"@dsh-mini/dsh-client-web/services": ["./packages/client/web/src/services.ts"]
```

所有浏览器包的 `tsconfig.json` 都继承 `tsconfig.base.json`，所以 `tsc` 和编辑器按这张表把包名子路径解析到
`packages/client/web/src/services.ts`。

### 2. 构建生成类型声明

`packages/client/web/tsconfig.json` 里：

```json
"include": ["src"],
"compilerOptions": {
  "outDir": "lib/types",
  "emitDeclarationOnly": true
}
```

`tsc -b` 会把 `src/services.ts` 编译成 `lib/types/services.d.ts`（只生成类型声明，不生成 JS）。
`lib/types/services.d.ts` 里保留了 `interface PluginInfo`、`PluginControlService`、`AppRuntimeService` 和那段 `declare module`。

### 3. 发布后的消费方（tarball / node_modules）

`packages/client/web/package.json` 的 `exports`：

```json
"./services": {
  "types": "./lib/types/services.d.ts"
}
```

消费者安装 `@dsh-mini/dsh-client-web` 后，`import type ... from '@dsh-mini/dsh-client-web/services'` 时，
TypeScript 按 `exports` 的 `types` 条件找到 `lib/types/services.d.ts`。

注意这里**没有 `default` 运行时条件**，因为 `services.ts` 根本没有运行时代码。

---

## 四、运行时到底发生了什么？

以页面加载后 `ctx.get('appRuntime')` 为例，完整链路是：

```text
浏览器打开页面
  ↓
apps/web/index.html 的 <script src="../../packages/client/web/src/boot.ts">
  ↓ Vite 构建时把 boot.ts 和它真正运行时要用的代码打进 apps/web/dist/assets/index-xxx.js
  ↓ services.ts 只被 import type，构建时被删掉，不会进 bundle
浏览器执行 index-xxx.js
  ↓
boot.ts 执行：
  1. createContext() 创建浏览器端的 ctx
  2. 创建 pluginControl 对象，ctx.provide('pluginControl', pluginControl)  ← 真正放入服务
  3. 创建 appRuntime 对象，ctx.provide('appRuntime', appRuntime)          ← 真正放入服务
  4. 读取 window.__DSH_BOOT__，动态 import('/plugins/<id>/client.js')
  ↓
浏览器加载 client-hmr 的 lib/client.js：
  const appRuntime = ctx.get('appRuntime')   ← 运行时只是按字符串 'appRuntime' 从 Map 里取值
  appRuntime.reloadPlugin(...)
  ↓
浏览器加载 ui-plugin-manager 的 lib/client.js：
  const pluginControl = ctx.get('pluginControl')
  pluginControl.list()
```

可以看构建后的 `packages/client/hmr/lib/client.js` 开头：

```js
const inject = ["appRuntime"];
function apply(ctx) {
  const appRuntime = ctx.get("appRuntime");
  // ...
}
```

原来源码里的 `import type {} from '@dsh-mini/dsh-client-web/services'` 已经完全消失，
构建产物里没有任何对 `services.js` 的运行时代码引用。

`ctx.get` 在 [vendor/cordis/src/index.ts](../vendor/cordis/src/index.ts) 里的运行时实现也只是：

```ts
const get = ((name: string) => services.get(name)) as unknown as ServiceGetter
```

`services.get('appRuntime')` 就是从一个 `Map<string, unknown>` 里按字符串取值，它不知道也不需要知道 `services.ts`。

---

## 五、为什么「删掉它」会报错？——三个文件各自的依赖

| 删掉哪一行 | 结果 |
| --- | --- |
| `boot.ts` 的 `import type { ... } from './services.ts'` | `PluginControlService`、`AppRuntimeService` 找不到，类型标注报错 |
| `hmr/index.ts` 的 `import type {} from '@dsh-mini/dsh-client-web/services'` | `ctx.get('appRuntime')` 可能变成 `unknown`，调用 `reloadPlugin` 报错 |
| `ui-plugin-manager/index.tsx` 的 `import type { PluginInfo } from ...` | `PluginInfo` 找不到；同时 `ctx.get('pluginControl')` 也失去自动推导 |

所以 `services.ts` 虽然「运行时不存在」，但它像一份**接口说明书**：
- `boot.ts` 照着它实现服务；
- 使用服务的插件通过 `import type` 读它，从而在写代码时获得类型提示和检查；
- 真正运行的时候，靠的是 `boot.ts` 里的 `ctx.provide('服务名', 对象)` 和 `ctx.get('服务名')` 这对按键名存取的操作。

模块增强的背景和语法原理见 [36-第24批-参考DSH用模块增强声明服务类型.md](36-第24批-参考DSH用模块增强声明服务类型.md)
以及 `packages/client/web/src/services.ts` 文件里的注释。
