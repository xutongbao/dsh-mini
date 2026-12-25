# 30 - 第 19 批：引入 pnpm workspace，把 mini 变成单仓多包

对应计划：`29-Monorepo改造学习计划.md` 第 1 批。
这一批只做「基础设置」：把安装依赖的工具从 npm 换成 pnpm，并把仓库目录声明成 workspace；**运行逻辑、构建逻辑都不变**。

## 一、学了 DSH 的什么

DSH 根目录里有三样东西：

1. `package.json` 的 `"packageManager"`：写明整个仓库用哪个 pnpm 版本；
2. `pnpm-workspace.yaml` 的 `packages:`：告诉 pnpm 哪些目录下的文件夹是「包」；
3. 根 `package.json` 是 `"private": true`，自己不发布，只放公共脚本和公共开发依赖。

pnpm 和 npm 最大的区别是 **node_modules 很严格（没有幽灵依赖）**：

- npm 会把所有依赖尽量提升到根 `node_modules`，一个包就算没在 `package.json` 里声明某依赖，也能碰巧 import 到；
- pnpm 只把「该包自己声明的依赖」链接到该包的 `node_modules` 里，没声明的直接用不了。

另外 pnpm 10/11 默认**拦截依赖的安装脚本**（postinstall），必须显式放行。

## 二、mini 这一批做了什么

### 1. 根 `package.json`

- 加 `"packageManager": "pnpm@11.28.5"`（和 DSH 一样固定版本）；
- 加 `"workspaces": ["packages/*/*", "apps/*", "vendor/*"]`（给 npm 兼容和 IDE 识别的声明，pnpm 实际读 yaml）；
- `start` 里的 `npm run ...` 改成 `pnpm run ...`；
- 原来的 3 个 `dependencies`（`react`、`react-dom`、`yaml`）移出根，下沉到真正使用它们的包：
  - `react`、`react-dom` → `packages/client/ui-react/package.json`（`react-entry.ts` 用到）；
  - `yaml` → `apps/cli/package.json`（`main.ts` 用到）；
- 根只保留公共 `devDependencies`：`@types/node`、`@types/react`、`@types/react-dom`、`tsdown`、`tsx`、`typescript`、`vite`。

### 2. `pnpm-workspace.yaml`

```yaml
packages:
  - packages/*/*
  - apps/*
  - vendor/*

allowBuilds:
  esbuild: true
```

- 第一层 `packages/<组>/<包>` 正好对应 pnpm 的 `packages/*/*`；
- `apps/*`（cli、web）和 `vendor/*`（cordis）也是顶层目录，各占一行；
- `allowBuilds` 放行 esbuild 的安装脚本（`tsx`、`vite` 间接依赖它，需要下载平台二进制），安装时看到 `esbuild postinstall` 执行成功。

### 3. 补齐 workspace 成员的 `package.json`

- 新增 `apps/cli/package.json`：

  ```json
  {
    "name": "@dsh-mini/dsh",
    "version": "0.1.0",
    "type": "module",
    "description": "Host 启动入口：读取插件清单、加载 Host 插件并启动服务",
    "dependencies": {
      "yaml": "^2.8.1"
    }
  }
  ```

- 新增 `apps/web/package.json`：

  ```json
  {
    "name": "@dsh-mini/dsh-web-frontend",
    "version": "0.1.0",
    "type": "module",
    "description": "网页外壳前端工程：Vite 配置与 index.html"
  }
  ```

- 原有 14 个包（11 个浏览器包、host/webserver、util/plugin-types、vendor/cordis）都补上了 `version: "0.1.0"`、`type: "module"`、`description`，版本和根保持一致。

### 4. 切换锁文件

- 删除 `package-lock.json`；
- 删除原来的 `node_modules/`（避免 npm 留下的扁平目录掩盖 pnpm 的严格检查）；
- 执行 `pnpm install`，生成 `pnpm-lock.yaml`。

安装结果：

```text
Scope: all 17 workspace projects
...
.../esbuild@0.28.2/node_modules/esbuild postinstall: Done
.../esbuild@0.25.12/node_modules/esbuild postinstall: Done
...
devDependencies:
+ @types/node 26.6.12
+ @types/react 19.3.4
+ @types/react-dom 19.3.0
+ tsdown 0.22.14
+ tsx 4.23.16
+ typescript 7.1.2
+ vite 6.4.6
Done in 10.2s using pnpm v11.28.5
```

### 5. 两个小细节

- `tsdown.host.config.ts` 加了 `deps: { neverBundle: ['yaml'] }`：
  `yaml` 原来写在根 `package.json`，tsdown 会当成外部依赖不打进 `apps/cli/lib/main.js`；现在 `yaml` 下沉到 `apps/cli` 后，根配置不再自动识别它，于是它被打进了产物（244 KB）。加 `neverBundle` 后重新变回外部依赖（产物 10.68 KB），运行时 Node 从 `apps/cli/node_modules/yaml` 加载。
- `README.md`、`ARCHITECTURE.md`、`.gitignore` 注释里的 `npm run` / `npm start` / `npm install` 改成 `pnpm` 对应命令，并把 README 里「本项目仍然是单仓单包」的旧描述更新为「已经是 pnpm workspace」。

## 三、验收结果

| 检查 | 结果 |
| --- | --- |
| `pnpm install` | 成功，17 个 workspace 项目（根 + 16 个包），生成 `pnpm-lock.yaml` |
| `pnpm run typecheck` | 通过 |
| `pnpm run build:plugins` | 通过（9 个 `client.js` + `store.js`） |
| `pnpm run build:host` | 通过（5 个 Host 产物，`yaml` 保持外部依赖） |
| `pnpm run build:web` | 通过（`dist/index.html`、`assets/react.js` 等） |
| 生产启动冒烟 | `/`、`/plugins/ui-slots/client.js`、`/shared/store.js`、`/assets/react.js` 全部 200 |
| `pnpm run dev -- --skip-build` | 启动成功，`http://127.0.0.1:3100/` 返回 200 |

## 四、观察到的一个警告

`pnpm peers check` 报：

```text
✕ unmet peer typescript
  Installed: 7.1.2
  Wanted: ^5.0.0 || ^6.0.0 || ~7.0.0 (rolldown-plugin-dts@0.27.14)
```

这是 tsdown 的间接依赖 `rolldown-plugin-dts` 对 TypeScript 版本范围的声明，之前用 npm 时也存在，不影响当前构建和类型检查，先保持现状。

## 五、这一批之后的现状

- 16 个包都已经加入 workspace，每个都有自己的 `package.json`；
- 但包之间还在用相对路径 import（`../../../../vendor/cordis/src/index.ts` 这种），还没有 `workspace:*` 依赖，所以 `node_modules/@dsh-mini/*` 目前还没有软链接；
- 每个包还不能单独构建，没有自己的 README；
- 下一步（第 2 批）：补齐可发布的包清单，把跨包 import 改成包名，声明 `workspace:*`，并让 pnpm 在 `node_modules` 里建立指向各包的软链接。
