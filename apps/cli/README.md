# @dsh-mini/dsh（apps/cli）

Host 进程的启动入口：读取 YAML 补丁得到最终插件行，再用迷你 Cordis 和迷你 Loader 按包名启动所有插件。

## 职责

1. 读取 `bundles/base/cordis.patch.yml` → `bundles/web-app/cordis.patch.yml` → `profiles/web/cordis.patch.yml`，按层应用补丁（`insert` 插入行、按 `id` 覆盖配置、`disabled` 禁用）；
2. 通过工作区包 `@dsh-mini/dsh-app-boot` 使用迷你补丁算法（`packages/boot/app-boot/src/patch.ts`）；
3. 创建 `ctx` 和迷你 Loader（`createLoader`，来自 `@dsh-mini/cordis/loader`）：
   - 解析基准 `baseUrl` 为 `bundles/web-app/package.json`（声明了所有 Web 插件依赖，且都是 `"workspace:*"`，由 pnpm install 链接到本仓库的包，不是从 npm 下载的；普通 SPA 则是 Vite 在构建时解析 `import` 并打包）；
   - 提供 `loader` 服务，再 `await loader.load(rows)` 按包名加载每个插件包；
   - Host 插件执行自己的 Host 半边；只有浏览器半边的插件加载空的 Host 入口（`apply` 什么也不做）。
4. `client-modules` 从 `loader.entries()` 读取已加载插件和 `package.json`，生成浏览器名单交给 `host-webserver`。

## 入口与产物

- `main` / `exports["."]` → `lib/main.js`，由 `src/main.ts` 构建（生产模式 `node apps/cli/lib/main.js`）；
- 开发模式不运行这个产物，而是用 tsx 直接运行源码：`node --import tsx/esm apps/cli/src/main.ts`；迷你 Loader 通过 tsx + `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承）把插件包名解析到各包的 `src/index.ts`。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh run build
```

## 依赖

- `dependencies`：`@dsh-mini/cordis`（`workspace:~`，和 DSH 一样把 vendor 包当成独立版本节奏，发布时会改写成 `~0.1.0` 这样的范围）、`@dsh-mini/dsh-app-boot`（`workspace:*`，发布时改写成精确版本）、`yaml`；`@dsh-mini/cordis/loader` 属于 `@dsh-mini/cordis` 包的子路径导出；workspace 协议详见 [doc/37-pnpm-workspace协议新手教程.md](../../doc/37-pnpm-workspace协议新手教程.md)；
- Node 内置模块：`node:fs`、`node:path`、`node:url`。

## 已知限制

- 还没有 `bin` 字段和 profile 启动器，只支持本仓库默认的三层 YAML 路径；
- 解析基准固定为 `bundles/web-app/package.json`，还没有 DSH 的 profile 目录和动态 bundle 组合；
- 用入口扩展名（`.ts` / `.js`）判断源码模式还是产物模式，DSH 是通过 tsx/profile-resolution 的模块解析钩子统一处理的。
