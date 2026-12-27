# 第23批：大修包查找——用迷你 Loader 按包名加载插件

这一批把之前「自己写 `findPackage` 查包」的做法彻底换掉，改成和 DSH 一致的思路：

> **加载插件就是按包名解析并 import 模块；包目录和 package.json 是从实际加载的模块位置反推出来的，`loader.entries()` 是唯一事实来源。**

这次改动比较大，但目标只有一个：把「找包」这件事从各个插件里收回到 Loader 里，让 Host 启动和浏览器名单都只看 Loader 的结果。

---

## 一、为什么之前的方式「诡异」

之前 `packages/boot/app-boot/src/packages.ts` 里有个 `findPackage(rootDir, name)`：

```ts
createRequire(join(rootDir, 'bundles/web-app/package.json')).resolve(`${name}/package.json`)
```

它能跑，但有几个别扭的地方：

1. **DSH 里没有 `findPackage`**：DSH 没有单独「查包」的函数，包是 Cordis Loader 按 `row.name` 加载模块时顺带解析出来的；`client-modules` 遍历的是 `ctx.loader.entries()`，再用模块 URL 向上找 `package.json`（`nearestPackage`）。
2. **依赖 `<包名>/package.json` 这个导出**：要求每个包的 `exports` 都导出 `./package.json`，这不是 Node 模块解析的主路径。
3. **解析起点写死、`rootDir` 到处传**：`bundles/web-app/package.json` 被硬编码在 helper 里；DSH 的起点是 Loader tree 的 `baseUrl`（profile 目录）。
4. **同一件事做两遍**：`apps/cli/src/main.ts` 调一次 `findPackage` 找 Host 入口，`packages/client/modules/src/index.ts` 又调一次 `findPackage` 找浏览器名单，两者都依赖 `hostRows` 这份原始行数据。
5. **手写入口路径改写**：`hostEntryOf` 用字符串把 `lib/index.js` 替换成 `src/index.ts`；DSH 开发时靠 tsx + `tsconfig` 的 `paths` 直接按包名解析到源码，不需要在运行时代码里改路径。
6. **浏览器插件没有 Host 入口**：之前浏览器插件 `package.json` 没有 `main`，CLI 只能跳过它们，`client-modules` 再回头按 `row.name` 二次找包。DSH 的浏览器插件包（例如 `packages/client/ui-layout`）也有 `main: lib/index.js` 和一个空的 `apply`，所以每个插件都走同一个 Loader。

---

## 二、DSH 实际怎么找包

| 用途 | DSH 的位置 | 机制 |
| --- | --- | --- |
| 插件加载、模块解析 | Cordis Loader | `ctx.loader.entries()`、`internal.resolveSync(name, baseUrl)` |
| 浏览器插件读 package.json | `packages/client/modules/src/index.ts` | `resolveSource(entry)` → `resolveMeta` → `locatePkgJson` → `resolveSync` 得模块 URL → `nearestPackage(moduleUrl, 包名)` 向上找 `package.json` |
| 拿不到内部解析器时的兜底 | 同上 | `createRequire(baseUrl).resolve('<包名>/package.json')` |
| app-boot 查包内资源 | `packages/boot/app-boot/src/package-meta.ts` | `resolvePluginResource()` → `ModuleLoader.fromInternal().resolveSync(...)` |
| profile 解析拦截 | `packages/boot/app-boot/src/profile-resolution/resolver.ts` | profile 的 `node_modules` 层 + workspace 源码映射 |

关键点：**先解析/加载模块，再从模块文件位置找包目录**；不是先查 `package.json` 再自己拼入口文件路径。

---

## 三、这次改了什么

### 1. 新增迷你 Loader：`vendor/cordis/src/loader.ts`

作为 `@dsh-mini/cordis/loader` 子路径导出（单独构建成 `lib/loader.js`，不放进 `src/index.ts`，避免浏览器的 `boot.ts` 把 Node 的 `fs` / `module` / `path` 带进浏览器包）。

它做四件事：

1. **解析包名成模块 URL**（`resolveModuleUrl`）：
   - 源码模式（`pnpm run dev`，tsx 运行）：`import.meta.resolve(name)`；tsx 会读取根 `tsconfig.json` 的 `paths`，把 `@dsh-mini/*` 直接映射到各包 `src/index.ts`；
   - 产物模式（`pnpm start`，Node 运行）：`createRequire(baseUrl).resolve(name)`；`baseUrl` 是 `bundles/web-app/package.json`，Node 从它所在目录按 `node_modules` 找到依赖包的 `lib/index.js`。
2. **`import` 模块**，拿到 `inject` 和 `apply`。
3. **从模块文件向上找最近的 `package.json`**（`findNearestPackage`），校验 `name` 等于包名，记录 `packageDir` 和 `packageJson`（对应 DSH 的 `nearestPackage`）。
4. **分两阶段加载**（`loader.load(rows)`）：
   - 第一阶段：遍历插件行，禁用行跳过；逐行解析、import、生成 entry，先不启动任何插件；
   - 第二阶段：把所有 entry 按 YAML 顺序交给 `ctx.plugin()` 启动。

   为什么要分两阶段？`client-modules` 激活时遍历 `loader.entries()` 生成浏览器名单，必须保证它看到的是完整名单（包括排在它后面的浏览器插件），所以先把所有插件行都放进 entries，再开始启动插件。

Loader 对外提供：

```ts
const loader = createLoader(ctx, {
  baseUrl: join(rootDir, 'bundles/web-app/package.json'),
  rootDir,
  source: fromSource, // 开发模式 .ts 入口为 true；生产 .js 为 false
})
ctx.provide('loader', loader)
await loader.load(rows)
```

`loader.entries()` 里的每个 entry：

```ts
{
  id,                 // 插件行 id，例如 'ui-layout'
  options: { name, config }, // name 是包名，config 来自 YAML
  baseUrl,            // bundles/web-app/package.json
  moduleUrl,          // 实际加载的模块文件 URL
  packageDir,         // 包真实目录
  packageJson,        // 读出来的 package.json
  handle,             // 迷你 Cordis 的插件控制对象
}
```

### 2. `apps/cli/src/main.ts` 变简单

- 删掉 `findPackage`、`hostEntryOf`、`hostRows` 服务、`pathToFileURL` 和逐行 `import`；
- 改为创建 `ctx` 和 `loader`，`ctx.provide('loader', loader)`，`await loader.load(rows)`；
- 仍然用入口扩展名（`.ts` / `.js`）判断源码模式，但只用来设置 `source` 选项，不再手动改入口路径。

### 3. `client-modules` 只读 Loader 条目

- `inject = ['loader']`；
- 遍历 `loader.entries()`，直接从 `entry.packageJson` 读 `dsh.client` / `mini.toggleable`，从 `entry.packageDir` 拼浏览器文件路径；
- `clientEntryOf` 移到 `client-modules` 自己这里（对应 DSH 的 `clientExportOf`）；
- 不再依赖 `@dsh-mini/dsh-app-boot`；Loader 已经跳过禁用行和加载失败的行。

### 4. 浏览器插件补上空 Host 入口

8 个只有浏览器半边的包各自新增 `src/index.ts`：

```ts
export function apply(): void {}
```

并更新它们的 `package.json`：加 `main`、`types`、`exports["."]` 和 `files` 里的 `lib/index.js`。这样每个插件行都能被迷你 Loader 按包名加载，和 DSH 的 `packages/client/ui-layout/src/index.ts`（空 `apply`）一致。

### 5. 构建与 tsconfig

- `vendor/cordis/package.json` 新增 `exports["./loader"]`，`files` 加 `lib/loader.js`；
- `vendor/cordis/tsdown.config.ts` 和根 `tsdown.host.config.ts` 新增 `lib/loader.js`，以及 8 个浏览器插件的 Host 空入口（`lib/index.js`）；
- 8 个浏览器插件的 `tsdown.config.ts` 同时构建 Host 空入口和浏览器半边；
- 根 `tsconfig.json` 的 `paths` 增加 `@dsh-mini/cordis/loader` 和所有插件包的映射（tsc、tsx 都按包名解析到源码）；
- `packages/boot/app-boot` 删除 `src/packages.ts`，只保留 `patch.ts`；
- `packages/client/modules` 去掉对 `app-boot` 的依赖，`pnpm-lock.yaml` 随之更新。

---

## 四、改动后的启动流程

```text
apps/cli/src/main.ts
  ├─ 读取 bundles/base → bundles/web-app → profiles/web 的 YAML，得到 rows
  ├─ createContext() → ctx
  ├─ createLoader(ctx, { baseUrl: bundles/web-app/package.json, rootDir, source })
  ├─ ctx.provide('loader', loader)
  └─ await loader.load(rows)
        ├─ 第一阶段：对每个启用的 row
        │    ├─ 开发：import.meta.resolve(name) → packages/.../src/index.ts
        │    ├─ 生产：createRequire(bundles/web-app/package.json).resolve(name) → packages/.../lib/index.js
        │    ├─ import(moduleUrl)
        │    └─ 从模块文件向上找最近的 package.json → 生成 entry
        └─ 第二阶段：按 YAML 顺序 ctx.plugin(entry)
              ├─ host-webserver 等 browserManifest
              ├─ client-modules 立即激活：遍历 loader.entries() → 生成 browserManifest
              ├─ host-webserver 激活：启动 HTTP，注入 window.__DSH_BOOT__
              ├─ client-hmr 激活：监听插件文件，注册 /__hmr
              └─ ui-* 浏览器插件的空 apply 依次激活（Host 端不做事）
```

可以看到：`client-modules` 和 CLI 都不再各自找包，**只解析一次，结果都在 `loader.entries()` 里**。

---

## 五、改动的文件清单

| 文件 | 改动 |
| --- | --- |
| `vendor/cordis/src/loader.ts` | 新增迷你 Loader |
| `vendor/cordis/package.json` | 新增 `exports["./loader"]`、`files` |
| `vendor/cordis/tsdown.config.ts` | 同时构建 `index.js` 和 `loader.js` |
| `vendor/cordis/README.md` | 补充 Loader 说明 |
| `apps/cli/src/main.ts` | 改用 `createLoader` + `loader.load(rows)`，移除 `findPackage` / `hostEntryOf` / `hostRows` |
| `apps/cli/README.md` | 更新启动步骤和依赖说明 |
| `packages/client/modules/src/index.ts` | 改为遍历 `loader.entries()`，内置 `clientEntryOf` |
| `packages/client/modules/package.json`、`tsconfig.types.json` | 去掉 `app-boot` 依赖，更新描述 |
| `packages/client/modules/README.md` | 更新职责和实现说明 |
| 8 个 `packages/client/ui-*/src/index.ts` | 新增空的 Host 入口 `apply` |
| 8 个 `packages/client/ui-*/package.json` | 新增 `main`、`types`、`exports["."]`、`lib/index.js` |
| 8 个 `packages/client/ui-*/tsdown.config.ts` | 同时构建 Host 空入口和浏览器半边 |
| 8 个 `packages/client/ui-*/README.md` | 更新入口与产物说明 |
| `packages/boot/app-boot/src/packages.ts` | 删除 |
| `packages/boot/app-boot/src/index.ts`、`package.json`、`README.md` | 只保留补丁算法 |
| `tsconfig.json` | `paths` 增加 `@dsh-mini/cordis/loader` 和全部插件包 |
| `tsdown.host.config.ts` | 新增 loader 和 8 个 Host 空入口的构建 |
| `pnpm-lock.yaml` | 同步 `modules` 去掉 `app-boot` 依赖 |
| `README.md`、`ARCHITECTURE.md`、`packages/README.md`、`bundles/web-app/README.md` | 更新架构与包查找说明 |
| `doc/35-第23批-迷你Loader按包名加载插件.md` | 本文档 |

---

## 六、怎么验证

```bash
pnpm run typecheck
pnpm run build
node apps/cli/lib/main.js        # 生产模式：Loader 从 bundles/web-app 按 node_modules 解析到 lib/index.js
```

另开终端验证：

```bash
curl -I http://127.0.0.1:3100/
curl -I http://127.0.0.1:3100/plugins/ui-layout/client.js
```

开发模式：

```bash
node --import tsx/esm apps/cli/src/main.ts   # 源码模式：tsx + tsconfig paths 解析到 src/index.ts
```

本次已验证：

- `pnpm run typecheck` 通过；
- `pnpm run build`（build:plugins / build:host / build:types / build:web）通过；
- 生产模式启动日志显示所有 11 个插件都被 Loader 激活，`client-modules` 生成 9 个浏览器插件名单，HTTP 请求 `/`、`/plugins/*/client.js`、`/shared/store.js`、`/assets/react.js` 都返回 200；
- 源码模式（`node --import tsx/esm apps/cli/src/main.ts`）同样启动成功，HTTP 返回 200；
- 单独构建 `ui-layout` 同时产出 `lib/index.js` + `lib/client.js`，单独构建 `cordis` 同时产出 `lib/index.js` + `lib/loader.js`；
- `pnpm run check:versions` 通过（18 个包都是 0.1.0）。

---

## 七、还剩哪些简化（和 DSH 的差距）

- mini 的 Loader 没有 DSH 的模块解析钩子（`profile-resolution`）：源码模式靠 tsx + `tsconfig` 的 `paths`，产物模式靠 `createRequire(baseUrl).resolve(name)`，两者分支由 CLI 的 `fromSource` 传入；
- Loader 只在启动时加载一次，不支持运行时热增删插件；改 YAML 或新增插件仍需重启；
- 解析基准固定为 `bundles/web-app/package.json`，还没有 DSH 的 profile 目录和动态 bundle 组合；
- 没有 DSH Loader 的 group、entry fiber、reload/importFailed 等状态管理；加载失败时打印警告并跳过该插件行。

这些简化不影响学习主线：**按包名加载 → 从模块位置反推 package.json → `loader.entries()` 作为唯一事实来源**，这一点已经和 DSH 对齐。
