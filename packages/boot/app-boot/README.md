# @dsh-mini/dsh-app-boot

Host 启动辅助包（对应 DSH `packages/boot/app-boot` 的精简版）。把原来写在 `apps/cli` 里的补丁算法抽出来，让 `apps/cli` 按包名依赖它。

## 职责

- `src/patch.ts`：迷你补丁算法 `applyPatches(rows, patches, warn)`
  - `insert`：把新插件行追加到列表；
  - `id`：按 id 找到已有行并覆盖字段（`config` 整块替换）；
  - 找不到 id 时调用 `warn` 警告并跳过。
- `src/index.ts`：重新导出 `patch.ts`。

按包名加载插件、查找插件包 `package.json` 的职责在迷你 Loader（`@dsh-mini/cordis/loader`，见 `vendor/cordis/src/loader.ts`）。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建；
- `types` / `exports["."].types` → `lib/types/index.d.ts`（`tsc -b tsconfig.types.json` 生成）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-app-boot run build
```

依次执行 `tsc -b tsconfig.types.json`（生成类型声明）和 `tsdown`（生成 `lib/index.js`）。

## 依赖

- 不依赖任何 Node 内置模块和工作区包，避免和 CLI 形成环。

## 已知限制

- 补丁规则只覆盖 `insert` 和按 `id` 覆盖两种，DSH 还有更多层配置语义；
- YAML 路径和层组合由 `apps/cli` 直接列出，还没有 DSH 的 profile 目录和动态 bundle 组合。
