# @dsh-mini/dsh-app-boot

Host 启动辅助包（对应 DSH `packages/boot/app-boot` 的精简版）。把原来写在 `apps/cli` 里的「补丁算法」和「插件包查找」抽出来，让 `apps/cli` 和 `packages/client/modules` 都能按包名依赖它。

## 职责

- `src/patch.ts`：迷你补丁算法 `applyPatches(rows, patches, warn)`
  - `insert`：把新插件行追加到列表；
  - `id`：按 id 找到已有行并覆盖字段（`config` 整块替换）；
  - 找不到 id 时调用 `warn` 警告并跳过。
- `src/packages.ts`：插件包查找工具
  - `findPackage(rootDir, name)`：以 `bundles/web-app/package.json` 为解析起点，通过 Node 的 `createRequire(...).resolve('<包名>/package.json')` 找到插件包的真实目录和 `package.json`；
  - `clientEntryOf(pkg)`：读取 `exports["./client"]` 得到浏览器半边入口；
  - `hostEntryOf(pkg, fromSource)`：源码模式把 `lib/index.js` 还原成 `src/index.ts`，产物模式直接用 `main`。
- `src/index.ts`：重新导出以上两个模块。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建；
- `types` / `exports["."].types` → `lib/types/index.d.ts`（`tsc -b tsconfig.types.json` 生成）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-app-boot run build
```

依次执行 `tsc -b tsconfig.types.json`（生成类型声明）和 `tsdown`（生成 `lib/index.js`）。

## 依赖

- 只使用 Node 内置模块 `node:fs`、`node:module`、`node:path`；
- 不依赖任何工作区包，避免和 CLI / client-modules 形成环。

## 已知限制

- 补丁规则只覆盖 `insert` 和按 `id` 覆盖两种，DSH 还有更多层配置语义；
- 解析起点固定为 `bundles/web-app/package.json`，还没有 DSH 的 profile 目录和动态 bundle 组合。
