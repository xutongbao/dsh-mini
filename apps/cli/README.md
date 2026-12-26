# @dsh-mini/dsh（apps/cli）

Host 进程的启动入口：读取 YAML 补丁得到最终插件行，再用迷你 Cordis 启动所有 Host 插件。

## 职责

1. 读取 `bundles/base/cordis.patch.yml` → `bundles/web-app/cordis.patch.yml` → `profiles/web/cordis.patch.yml`，按层应用补丁（`insert` 插入行、按 `id` 覆盖配置、`disabled` 禁用）；
2. 通过工作区包 `@dsh-mini/dsh-app-boot` 使用迷你补丁算法（`packages/boot/app-boot/src/patch.ts`）和按包名解析插件包（`packages/boot/app-boot/src/packages.ts`，解析起点为 `bundles/web-app/package.json`）；
3. 创建 `ctx`，提供 `hostRows` 服务，加载每个带有 `main` 字段的 Host 插件（`host-webserver`、`client-modules`、`client-hmr`）。

## 入口与产物

- `main` / `exports["."]` → `lib/main.js`，由 `src/main.ts` 构建（生产模式 `node apps/cli/lib/main.js`）；
- 开发模式不运行这个产物，而是用 tsx 直接运行源码：`node --import tsx/esm apps/cli/src/main.ts`，脚本会按入口扩展名判断当前是源码模式还是产物模式。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh run build
```

## 依赖

- `dependencies`：`@dsh-mini/cordis`（`workspace:*`）、`@dsh-mini/dsh-app-boot`（`workspace:*`）、`yaml`；
- Node 内置模块：`node:fs`、`node:path`、`node:url`。

## 已知限制

- 还没有 `bin` 字段和 profile 启动器，只支持本仓库默认的三层 YAML 路径；
- 插件解析起点固定为 `bundles/web-app/package.json`，还没有 DSH 的 profile 目录和动态 bundle 组合。
