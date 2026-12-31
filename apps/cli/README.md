# @dsh-mini/dsh（apps/cli）

Host 进程的启动入口：读取 YAML 补丁得到最终插件行，再用迷你 Cordis 和迷你 Loader 按包名启动所有插件。

## 职责

1. 读取 `profiles/web/package.json` 的 `dsh.profile.bundles`，按顺序加载各组合包的 `cordis.patch.yml`（`@dsh-mini/dsh-base` → `@dsh-mini/dsh-web-app` → 已安装的第三方组合包），再应用 `profiles/web/cordis.patch.yml` 用户层（`insert` 插入行、按 `id` 覆盖配置、`disabled` 禁用）；
2. 通过工作区包 `@dsh-mini/dsh-app-boot` 使用迷你补丁算法（`packages/boot/app-boot/src/patch.ts`）和 profile 加载器（`packages/boot/app-boot/src/profile.ts`）；
3. 创建 `ctx` 和迷你 Loader（`createLoader`，来自 `@dsh-mini/cordis/loader`）：
   - 解析基准 `baseUrls` 为 `[profiles/web/package.json, bundles/web-app/package.json]`：先找 profile `node_modules` 里安装的第三方包，再找 `bundles/web-app` 依赖的仓库内置插件；
   - 提供 `loader` 服务，再 `await loader.load(rows)` 按包名加载每个插件包；
   - Host 插件执行自己的 Host 半边；只有浏览器半边的插件加载空的 Host 入口（`apply` 什么也不做）。
4. `client-modules` 从 `loader.entries()` 读取已加载插件和 `package.json`，生成浏览器名单交给 `host-webserver`。
5. 另外提供 `src/cli.ts`（`pnpm dsh-mini` 入口）和 `src/plugin.ts`：`pnpm dsh-mini plugin --profile web add/remove ...` 在 `profiles/web/` 目录里调用 pnpm，并同步 `dsh.profile.bundles`。

## 入口与产物

- `main` / `exports["."]` → `lib/main.js`，由 `src/main.ts` 构建（生产模式 `node apps/cli/lib/main.js`）；
- 开发模式不运行这个产物，而是用 tsx 直接运行源码：`node --import tsx/esm apps/cli/src/main.ts`；迷你 Loader 通过 tsx + `tsconfig.base.json` 的 `paths`（根 `tsconfig.json` 通过 `extends` 继承）把内置插件包名解析到各包的 `src/index.ts`，第三方插件不在 `paths` 里时会回退到按 `node_modules` 加载其 `lib/index.js`；
- `pnpm dsh-mini ...` 由根脚本 `"dsh-mini": "tsx apps/cli/src/cli.ts"` 启动，用于执行 `plugin` 子命令（`src/cli.ts`、`src/plugin.ts`）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh run build
```

## 依赖

- `dependencies`：`@dsh-mini/cordis`（`workspace:~`，和 DSH 一样把 vendor 包当成独立版本节奏，发布时会改写成 `~0.1.0` 这样的范围）、`@dsh-mini/dsh-app-boot`（`workspace:*`，发布时改写成精确版本）、`yaml`；`@dsh-mini/cordis/loader` 属于 `@dsh-mini/cordis` 包的子路径导出；workspace 协议详见 [doc/37-pnpm-workspace协议新手教程.md](../../doc/37-pnpm-workspace协议新手教程.md)；
- Node 内置模块：`node:fs`、`node:path`、`node:url`。

## 已知限制

- 还没有 `bin` 字段、`dsh-mini --profile <名字>` 启动参数和 profile 初始化模板；启动时固定使用 `profiles/web`；
- 安装/卸载第三方插件后需要重启 Host，运行中不会自动重读 profile；
- 用入口扩展名（`.ts` / `.js`）判断源码模式还是产物模式，DSH 是通过 tsx/profile-resolution 的模块解析钩子统一处理的。
