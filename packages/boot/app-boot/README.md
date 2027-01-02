# @dsh-mini/dsh-app-boot

Host 启动辅助包（对应 DSH `packages/boot/app-boot` 的精简版）。把原来写在 `apps/cli` 里的补丁算法抽出来，让 `apps/cli` 按包名依赖它。

## 职责

- `src/patch.ts`：迷你补丁算法 `applyPatches(rows, patches, warn)`
  - `insert`：把新插件行追加到列表；
  - `id`：按 id 找到已有行并覆盖字段（`config` 整块替换）；
  - 找不到 id 时调用 `warn` 警告并跳过。
- `src/profile.ts`：精简版 profile 加载器（对应 DSH `packages/boot/app-boot/src/profile.ts`）
  - home 规则：`resolveDshMiniHome()` 按「显式参数 → `DSH_MINI_HOME` → 默认 `~/.dsh-mini`」解析 dsh-mini home（不会读写真实 DSH 的 `~/.dsh`）；`resolveProfileDir(name, home)` 校验 profile 名字并返回 `<home>/profiles/<name>`；
  - `initProfile(dir, bundles)`：只在文件不存在时创建 `package.json`、`cordis.patch.yml`、`pnpm-workspace.yaml`，已有文件绝不覆盖；
  - `PROFILE_TEMPLATES`：首次启动自动初始化的模板（目前只有 `web` → `@dsh-mini/dsh-base` + `@dsh-mini/dsh-web-app`）；`DEFAULT_PROFILE_BUNDLES`：`plugin` 命令初始化自定义 profile 时默认只启用 `@dsh-mini/dsh-base`；
  - `loadProfile(profileName, rootDir, { home, userLayer })`：读取 `<home>/profiles/<名字>/package.json` 的 `dsh.profile.bundles`；首次启动 `web` 且 `package.json` 不存在时自动按模板初始化；按顺序找组合包（先仓库的 `bundles/*`，再 profile 的 `node_modules`），读取每个组合包 `dsh.bundle.patch` 指向的 YAML，最后读取 profile 自己的 `cordis.patch.yml`；
  - `resolveBundleDir` / `bundlePatchFiles` / `loadBundlePatches` / `readProfileManifest` / `writeProfileManifest` 也导出给 `pnpm dsh-mini plugin` 用来在安装后同步 `dsh.profile.bundles`；
  - 组合包缺失或补丁损坏会记到 `skippedBundles` 由启动器打印警告并跳过；profile 自己的 JSON/YAML 写错会直接抛错。
- `src/index.ts`：重新导出 `patch.ts` 和 `profile.ts`。

按包名加载插件、查找插件包 `package.json` 的职责在迷你 Loader（`@dsh-mini/cordis/loader`，见 `vendor/cordis/src/loader.ts`）。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建；
- `types` / `exports["."].types` → `lib/types/index.d.ts`（`tsc -b tsconfig.json` 生成）。

## 单独构建

```bash
pnpm --filter @dsh-mini/dsh-app-boot run build
```

依次执行 `tsc -b tsconfig.json`（生成类型声明）和 `tsdown`（生成 `lib/index.js`）。

## 依赖

- Node 内置模块：`node:fs`、`node:module`、`node:os`、`node:path`；
- `yaml`：解析组合包和 profile 的 `cordis.patch.yml`；
- 不依赖任何工作区包，避免和 CLI 形成环。

## 已知限制

- 补丁规则只覆盖 `insert` 和按 `id` 覆盖两种，DSH 还有更多层配置语义；
- 没有 DSH 的 profile 版本兼容检查、`dsh.bundle.platforms` 平台检查、文件锁和原子写；
- 组合包解析只扫描仓库内含 `package.json` 的 `bundles/*`，再从 profile 的 `node_modules` 找，不模拟 DSH 完整的运行时模块解析表。
