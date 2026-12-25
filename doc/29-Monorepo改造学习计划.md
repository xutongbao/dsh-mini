# 29 - Monorepo 改造简化版计划

> 目标只有一件事：把 `dsh-mini` 改成 pnpm monorepo，和 DSH 一样每个包有自己的 `package.json`、`README.md`，能单独构建、具备打包发布的基本条件。
> **不新增任何功能，不改运行时行为**；`/shared/store.js`、`/assets/react.js`、槽位、HMR、dev 体验都照旧。
> 分 4 批，每批做完都能正常 `typecheck` / `build` / `dev` / `start`；不自动提交，等你说「合并一下代码」。

---

## 目标形态

只加必要的东西：

```text
dsh-mini/
├─ package.json            # private 根包：packageManager: pnpm@11.28.5 + 公共脚本 + 公共 devDependencies
├─ pnpm-workspace.yaml     # packages/*/*、apps/*、vendor/*
├─ pnpm-lock.yaml          # 替换 package-lock.json
├─ tsconfig.json           # 仍是一份，加 paths 把 @dsh-mini/* 映射到各包 src
├─ tsdown.config.ts        # 浏览器包构建（可继续扫描目录，或改成 workspace 模式）
├─ tsdown.host.config.ts   # Host 包构建
├─ apps/
│  ├─ cli/                 # 新增 package.json
│  └─ web/                 # 新增 package.json
├─ packages/
│  ├─ README.md            # 包地图（可选但建议，很简单）
│  ├─ client/*/            # 每个包：package.json + README.md + tsdown.config.ts（或共享 preset）
│  ├─ host/webserver/
│  └─ util/plugin-types/
├─ vendor/cordis/
└─ scripts/dev.ts          # 基本不动，只适配 pnpm
```

**不做**：Host/Client 双 aggregate、Project References、约束门禁脚本、publint 全家桶、`app-boot` 新包、组合包 workspace 化、CI 发布流水线——这些以后有兴趣再加。

---

## 第 1 批：pnpm workspace 化

**做什么**

1. 根 `package.json`：加 `"packageManager": "pnpm@11.28.5"`、`"workspaces"`，保留 `private: true`。
2. 新增 `pnpm-workspace.yaml`：
   ```yaml
   packages:
     - packages/*/*
     - apps/*
     - vendor/*
   ```
   依赖安装脚本需要的放行（如 esbuild 等）写在同文件的 `allowBuilds` 里。
3. 给 `apps/cli`、`apps/web` 补 `package.json`（`name`、`version: "0.1.0"`、`type: "module"`）。
4. 现有 14 个包的 `package.json` 补上 `version: "0.1.0"`、`description`、`license`、`type: "module"`（已有的保留）。
5. 删除 `package-lock.json`，执行 `pnpm install` 生成 `pnpm-lock.yaml`。
6. pnpm 是严格 `node_modules`：哪个包真正 import 了某个依赖，就在那个包的 `package.json` 里声明（例如 `yaml` → `apps/cli`，`react`/`react-dom` 类型 → `ui-react` 等；工具类 `tsdown`/`vite`/`typescript`/`tsx` 先留在根 `devDependencies`）。
7. 根脚本和文档里的 `npm run` 改成 `pnpm run`。

**验收**：`pnpm install` 成功；`pnpm run typecheck`、`pnpm start`、`pnpm run dev -- --skip-build` 和之前一样；没有 `package-lock.json`。

---

## 第 2 批：包清单补齐 + 包名引用

**做什么**

1. **每个包的 `package.json` 补成可发布的形态**（照着 DSH 包的样子）：
   - `exports` / `main` / `types`：Host 包 `main: "lib/index.js"`、`types: "lib/types/index.d.ts"`；浏览器包 `exports["./client"]: "./lib/client.js"`，有类型声明的加 `types`；
   - `files`：`lib/index.js`、`lib/client.js`、`lib/store.js`（按包实际产物）、`lib/types/**/*.d.ts`、`src`、`README.md` 等；
   - `license`、`description`、`publishConfig: { "access": "public" }`；
   - 保留并确认 `dsh.client` 字段。
2. **跨包引用改成包名**（只改现有的三类）：
   - `packages/client/*` 引用 `plugin-types`、`vendor/cordis`，以及 Host 插件引用 cordis；
   - 在根 `tsconfig.json` 加 `paths`：`"@dsh-mini/*": ["packages/.../src/index.ts"]` 这种精确映射，让 tsc / tsx / Vite 不用先构建就能按包名找到源码；
   - 用到的包在 `package.json` 声明 `"workspace:*"`（`cordis` 按 DSH 习惯放 `peerDependencies` + `devDependencies`；只当类型的放 `devDependencies`）；
   - tsdown 配置里把 `@dsh-mini/*` 设为外部依赖，产物里保留包名，运行时由 pnpm 的 `node_modules` 软链接加载。
   - `packages/client/modules` 目前引用了 `apps/cli/src/packages.ts` 和 `patch.ts`：**先不动**（tsdown 会把它们打进 `modules/lib/index.js`，不影响独立打包）；以后想更干净再挪出去。
3. 确认 `pnpm install` 后 `node_modules/@dsh-mini/*` 是指向各包目录的软链接。

**验收**：`pnpm run typecheck`、`pnpm start` 冒烟（`/`、`/plugins/.../client.js`、`/shared/store.js`、`/assets/react.js` 都是 200）、`pnpm run dev -- --skip-build` 热更新都正常；产物里没有跨包的 `../../` 相对 import（除了 modules 里打进的那两个）。

---

## 第 3 批：每包独立构建 + 每包 README

**做什么**

1. **每个包能单独构建**：
   - 每个包加自己的 `tsdown.config.ts`（浏览器包和 Host 包可以各抽一个共享 preset 函数，避免复制粘贴；`ui-slots` 额外产出 `store.js`）；
   - 每个包在 `package.json` 写 `"scripts": { "build": "tsdown" }`（`apps/web` 用 `vite build`，`apps/cli` 构建 `main.js`）；
   - 根脚本继续可用：`pnpm run build:plugins`、`build:host`、`build:web`、`start`；根构建可以继续用现有扫描配置，也可以改成 `pnpm -r run build`，以改动最小为准；
   - `scripts/dev.ts` 适配 pnpm 运行方式，行为不变（首次构建 + 4 个监听 + tsx 源码 Host + Host 自动重启）。
2. **每个包一个 README.md**（简单中文，够用就行）：
   - 模板：这个包负责什么、入口与产物（`main` / `exports["./client"]` / `dsh.client`）、怎么单独构建（`pnpm --filter 包名 run build`）、依赖哪些包、已知限制；
   - 再加一个 `packages/README.md` 列出所有包的一句话说明（可选）。
3. 给每个包加 `typecheck` 可选（根 `typecheck` 已经覆盖全部源码，非必须）。

**验收**：
- 删掉任意一个包的 `lib/`，执行 `pnpm --filter <包名> run build` 能重新生成产物；
- 根 `pnpm run build` / `pnpm start` / `pnpm run dev -- --skip-build` 全部正常；
- 每个包目录都有 `README.md`。

---

## 第 4 批：打包与发布准备（只演练，不上传）

**做什么**

1. 所有包版本与根一致（`0.1.0`）。
2. 挑一个浏览器包和一个 Host 包跑 `pnpm --filter <包名> pack`，检查 tarball：
   - 只包含该有的文件（`package.json`、`README.md`、`lib/`、`lib/types/`、`src/`）；
   - tarball 里的 `package.json` 中 `workspace:*` 已改写成实际版本号 `0.1.0`；
   - `exports` 指向的文件都在 tarball 里。
3. 在系统临时目录建一个最小工程，安装这些 tarball，确认包能被 import、类型能找到。
4. 写一段发布说明（需要 npm 账号和 `@dsh-mini` 作用域；默认只做 `pack` 和 `publish --dry-run`，真正上传要你明确要求）。

**验收**：tarball 内容正确，临时工程能安装并引用。

---

## 每批的协作方式

1. 每批开始前说清要改哪些文件；
2. 改完跑验收命令；
3. 写一篇 `doc/<编号>-第N批-xxx.md` 学习笔记（代码注释里不写「第 N 批」）；
4. 你确认后继续下一批；提交推送仍等你说「合并一下代码」。

## 已知要留意的小点

- pnpm 版本已升级到 11.28.5，和 DSH 一致。
- pnpm 严格模式会暴露「用到但没声明」的依赖，这是正常现象，按报错补到对应包的 `package.json`。
- 如果某个包的内容需要被 Vite 直接打进 `apps/web/dist`（如 `ui-react/src/react-entry.ts`），按现状保留，只是让对应包多一个构建或继续由 `apps/web` 的 Vite 产出。
- 运行时地址 `/shared/store.js`、`/assets/react.js` 的映射关系保持不变。
