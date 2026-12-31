# 发布到 npm 还需要和 DSH 对齐哪些

本文基于当前 `dsh-mini` 代码，对照 DSH 的 npm 发布方式，列出「真正发布到 npm」还差的项。
分两个层次看：

1. **能把包打包并上传到 npm**：主要差清单元数据、发布脚本和打包检查；
2. **发上去以后别人安装能真正运行**：还差 CLI 的 `bin`、profile 初始化、运行时路径解析、依赖图等结构性改动。

当前已经具备的基础：

- 18 个 workspace 包版本统一为 `0.1.0`（`pnpm run check:versions` 通过）；
- 各包都有 `publishConfig.access: "public"`；
- `workspace:*` / `workspace:~` 在 `pnpm pack` 时会被改写成真实版本（已用 `dsh-app-boot` 验证）；
- 每个包都有类型声明产物 `lib/types/**/*.d.ts` 和 `src`；
- 已检查 npm 侧：用 `.env` 里的 npm token 查询 `@dsh-mini` 组织返回 HTTP 200（当前组织下没有包），`@dsh-mini/dsh` 在 registry 上返回 404，说明这个名字还没有被占用。

---

## 一、只发布包：清单元数据还差什么

### 1. `license` 和 `LICENSE` 文件（所有包都缺）

DSH 每个包的 `package.json` 都有：

```json
"license": "MIT"
```

根目录也有 `LICENSE` 文件。
mini 目前 18 个包的 `package.json` 都没有 `license`，仓库根目录也没有 `LICENSE` 文件。

需要做：

- 在根目录添加 `LICENSE`（例如 MIT）；
- 给所有要发布的包补上 `"license": "MIT"`（examples 里的示例包如果也要发布也补上）。

### 2. `repository` 字段（所有包都缺）

DSH 每个包的 `package.json` 都有类似：

```json
"repository": {
  "type": "git",
  "url": "git+https://github.com/deepseek-ai/deepseek-harness.git",
  "directory": "packages/client/ui-sidebar"
}
```

这样 npm 页面能显示源码仓库链接，也方便 npm provenance 等流程定位源码目录。
mini 所有包都没有 `repository` 字段，需要按实际 GitHub 仓库地址和每个包的目录补上。

### 3. `engines.node`（根和 CLI 包缺）

DSH 在根 `package.json` 和 CLI 包 `apps/cli/package.json` 里声明了：

```json
"engines": {
  "node": "^24.22.3 || >=26.13.1"
}
```

mini 目前没有任何 `engines` 字段（README 写的是 Node.js 22.18+）。
至少应该给根包和发布后的 CLI 包补上 `engines.node`，告诉用户需要什么 Node 版本。

### 4. README

DSH 要求每个包有 README，并作为发布门禁的一部分。
mini 的 `bundles/base/` 和 `examples/third-party-panel/` 还没有 `README.md`，其余包基本都有。
如果这两个包也发布，需要补 README。

### 5. `files` 显式包含 `lib/index.js`

例如 `packages/client/ui-sidebar/package.json`：

```json
"files": [
  "lib/client.js",
  "lib/types/**/*.d.ts",
  "src"
]
```

`main` 和 `exports["."]` 指向 `lib/index.js`，但 `files` 里没有写它。
`pnpm pack --dry-run` 目前能看到 `lib/index.js`，是因为 npm 会强制包含 `main` 指向的文件，但这是隐式行为。
DSH 会显式写成：

```json
"files": [
  "lib/index.js",
  "lib/client.js",
  "lib/types/**/*.d.ts",
  "src"
]
```

建议对齐，避免以后修改 `main` 或打包工具行为时出现漏文件。

### 6. `@dsh-mini/dsh-client-web` 的 `./services` 导出了源码 `.ts`

当前 `packages/client/web/package.json`：

```json
"./services": {
  "types": "./lib/types/services.d.ts",
  "default": "./src/services.ts"
}
```

`default` 指向的是 TypeScript 源文件。`services.ts` 实际上只有类型，没有运行时代码：
TypeScript 类型导入能正常工作，但如果运行时真的 `import '@dsh-mini/dsh-client-web/services'`，普通 Node 无法直接执行 `.ts`。

DSH 的 `packages/client/web` 会编译出 `lib/apply-injections.js`，`default` 指向编译后的 JS。
mini 有两种对齐方式：

- 简单方案：`./services` 只保留 `types` 条件，或新增一个空的编译产物指向 `./lib/services.js`；
- 更彻底：像 DSH 一样让该包有真正的 JS 产物和 `main`/`exports["."]`。

### 7. 源码 map（可选）

DSH 发布包里包含：

```json
"lib/**/*.js.map",
"lib/types/**/*.d.ts.map"
```

mini 目前没有开启 sourcemap。它不是发布的硬性条件，但属于 DSH 发布包的一部分，后续可以按需对齐。

### 8. `examples/third-party-panel` 没有发布字段

它目前：

- 没有 `files`（npm 会把目录里所有文件都打进去）；
- 没有 `publishConfig`、`license`、`repository`；
- 名字是不带 scope 的 `dsh-mini-example-panel`。

如果只是仓库内示例，可以保持现状；如果想作为 npm 上的第三方插件模板发布，需要补齐这些字段并确认包名是否可用。

---

## 二、运行时结构：发布后真正能跑还差什么

这部分比补 `license` 大得多，是 `dsh-mini` 从「仓库内学习项目」变成「npm 上可安装产品」的核心差距。

### 1. CLI 没有 `bin`，也没有可发布的命令行入口

DSH `apps/cli/package.json`：

```json
"bin": {
  "dsh": "lib/bin.js"
}
```

`src/bin.ts` 有 `#!/usr/bin/env node`，支持 `dsh web`、`dsh --profile <name>`、`dsh plugin ...` 等模式，桌面端还可以 import 它的 `runCli()`。
mini 目前：

- 根脚本 `"dsh": "tsx apps/cli/src/cli.ts"`，依赖仓库里的 tsx；
- `cli.ts` 只有 `plugin` 子命令；
- `apps/cli/package.json` 没有 `bin`；
- 发布包里只有 `lib/main.js`，没有 `lib/cli.js`。

要让 `npm i -g @dsh-mini/dsh` 或 `npx @dsh-mini/dsh` 可用，需要：

- 把 CLI 入口构建成 `lib/bin.js`（或 `lib/cli.js`），加 Shebang；
- 在 `apps/cli/package.json` 里声明 `bin`；
- 统一 `plugin` 和启动 Host 的命令调度（这也是 `doc/46` 里说的阶段 2 入口形态问题）；
- 把 `@dsh-mini/dsh-web-app`、`@dsh-mini/dsh-base` 等运行所需包加入 CLI 的 `dependencies`。目前 `@dsh-mini/dsh` 只依赖 `@dsh-mini/cordis`、`@dsh-mini/dsh-app-boot` 和 `yaml`，单独安装它不会带来任何内置插件。

DSH 的 CLI 依赖列表里直接包含 `@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app` 等，这是安装 CLI 后能启动完整 web profile 的前提。

### 2. 运行时大量路径假设「在仓库根目录运行」

mini 当前大量代码按仓库目录结构找文件：

| 位置 | 当前假设的路径 | 发布后的问题 |
| --- | --- | --- |
| `apps/cli/src/main.ts` | `rootDir = ../../..`，即仓库根 | 安装到 `node_modules/@dsh-mini/dsh/lib/main.js` 后，向上三级不是 dsh 仓库根，而是用户项目/全局 node_modules 上级目录 |
| `apps/cli/src/cli.ts`、`plugin.ts` | `profiles/<name>` 位于仓库根 | 发布包不包含 `profiles/`，用户机器上也没有这个目录 |
| `packages/boot/app-boot/src/profile.ts` | `resolveBundleDir` 先扫描仓库 `bundles/*/package.json` | npm 安装后没有 `bundles/` 源码目录，内置 bundle 实际在 `node_modules/@dsh-mini/dsh-*` |
| `apps/cli/src/main.ts` Loader `baseUrls` | 第二项是 `rootDir/bundles/web-app/package.json` | 发布后这个路径不存在，需要改成安装目录/解析到的 bundle package.json |
| `packages/host/webserver/src/index.ts` | 读取 `rootDir/apps/web/dist/index.html`、`rootDir/apps/web/dist/assets`、`rootDir/packages/client/ui-slots/lib` | 发布后应改为从已安装的 `@dsh-mini/dsh-web-frontend` 和 `@dsh-mini/dsh-client-ui-slots` 包目录定位 |
| `vendor/cordis/src/loader.ts` | 开发模式读取 `rootDir/tsconfig.base.json` 的 paths | 发布运行时只有构建后的 JS；开发源码兜底可以保留为仓库开发专用，但生产路径必须不依赖它 |

DSH 的对应做法：

- profile 放在 `$DSH_HOME/profiles/<name>`（用户主目录下），启动时如果不存在可以用内置模板 `initProfile` 初始化；
- 内置 bundle 通过 CLI 安装包自身的依赖（`installAnchor`）解析，找不到再找 profile 的 `node_modules`；
- 前端静态资源通过已安装的 `@deepseek-ai/dsh-web-frontend` 包定位，不依赖仓库根目录；
- CLI 和插件运行时都基于「安装锚点 + profile 目录」两级解析，而不是仓库目录布局。

所以如果目标是「发布到 npm 后别人能安装并运行」，需要先做 `doc/46` 里阶段 2 的 profile/安装锚点改造，并把 `profiles/`、`bundles/*`、`apps/web/dist` 的读取方式改成从 npm 包路径解析。

### 3. 缺少 profile 初始化和默认模板的发布

DSH 的 `loadProfile` 在 profile 目录不存在时，会根据 `PROFILE_TEMPLATES` 自动 `initProfile`，生成：

- `package.json`（含默认 `dsh.profile.bundles`）
- `cordis.patch.yml`
- `pnpm-workspace.yaml`

mini 目前 `profiles/web/` 是仓库里手工提交的目录，`profile.ts` 没有 `initProfile`，`plugin.ts` 要求 profile 目录和 `pnpm-workspace.yaml` 已经存在。
发布后用户第一次运行不能依赖仓库里这个目录，需要补初始化逻辑或让 CLI 自动创建 profile。

### 4. 没有发布流程和打包门禁

DSH 有完整的发布链：

- `scripts/build.ts` / release 相关脚本负责干净构建和打包；
- 打包所有 tarball 后检查依赖布局、npm 安装布局；
- 按依赖顺序发布（被依赖的包先发）；
- 发布前查询 registry：同版本同 integrity 跳过，同版本不同内容报错；
- 处理临时 registry 错误重试、dist-tag；
- GitHub Actions：PR/push 时无凭证 pack 演练，手动 workflow 才真正发布。

mini 目前只有：

- `pnpm run check:versions`；
- `doc/33` 里手工执行 `pnpm --filter <包> pack/publish` 的步骤；
- 没有任何 `clean`、`pack:all`、`verify:packs`、`publish:all` 脚本，也没有 CI。

如果准备真正发布一批包，建议至少补：

1. `pnpm run clean`：清掉所有 `lib/`、`apps/web/dist/`、`*.tsbuildinfo`，避免旧文件混进 tarball（例如目前 `ui-sidebar/lib/types` 里出现过不在源码中的旧 `__boundary_test.d.ts`）；
2. `pnpm run pack:all`：按固定顺序生成所有 tarball 到统一目录；
3. `pnpm run verify:packs`：
   - 检查每个 tarball 的 `package.json` 中 `main`/`types`/`exports`/`bin` 指向的文件都存在；
   - 检查 `workspace:` 已全部改写为版本号；
   - 检查 `license`、`README.md` 存在；
   - 用临时目录安装 tarball 做一次 import / 类型检查；
4. `pnpm run publish:all`（或至少文档化的发布顺序）：先发 `@dsh-mini/cordis`、`dsh-app-boot`，再发插件包，最后发 `@dsh-mini/dsh-web-app`、`@dsh-mini/dsh-web-frontend`、`@dsh-mini/dsh`；发布前 `--dry-run`；
5. CI 里加 typecheck + build + pack 检查（不带 npm 凭证），真正发布放在手动 workflow 或本地人工执行。

### 5. 版本系列

DSH 把包分成多个 release family：

- `dsh` 系列（packages + apps）同一版本号，例如 `0.3.0-rc.3`；
- `vendor/cordis` 单独版本线（当前 `4.2.1`）；
- native 等还有单独发布流程。

mini 目前 `scripts/check-versions.ts` 强制所有 18 个包（包括 `vendor/cordis`）版本都是 `0.1.0`。
作为学习项目这最简单也够用，但要和 DSH 完全对齐，需要决定：

- 保持所有包同版本（推荐 mini 继续这样，发布最省事）；
- 还是把 `@dsh-mini/cordis` 拆成独立版本线（更贴近 DSH，但发布脚本和检查脚本要支持多组版本）。

---

## 三、建议的对齐顺序

### 如果只是想先验证「能把包发上 npm」

1. 补 `license`（根 `LICENSE` + 每个包字段）；
2. 补 `repository`、`engines.node`；
3. 给 `bundles/base`、`examples/third-party-panel` 补 README（示例包再补 `files`、`publishConfig`）；
4. 修 `@dsh-mini/dsh-client-web` 的 `./services` 导出；
5. 各 UI 包 `files` 显式加上 `lib/index.js`；
6. 写一个 `clean + build + pack:all + verify:packs` 脚本，先本地 pack 验证，再挑一个包 `publish --dry-run`；
7. 用 `.env` 的 npm token 通过环境变量/临时 `.npmrc` 登录，先发 `@dsh-mini/cordis`、`@dsh-mini/dsh-app-boot` 这类底层包试水，确认 scope 权限。

### 如果目标是「别人 `npm install` 后能正常运行 mini」

在上面基础上，还需要先完成 `doc/46` 描述的阶段 2：

8. 加 `bin` 和统一的 Host/plugin CLI 入口（对应 DSH `bin.ts` + `args.ts`）；
9. 实现 `resolveProfileDir` / `initProfile`，把 profile 从仓库 `profiles/web` 迁移到用户目录或可配置目录；
10. 把内置 bundle、前端静态资源的解析从仓库路径改为安装包路径 + profile 解析（对应 DSH 的 `installAnchor` 与 `$DSH_HOME`）；
11. 让 `@dsh-mini/dsh` 依赖 `@dsh-mini/dsh-base`、`@dsh-mini/dsh-web-app` 等运行所需包，保证 `npm i` 后依赖图完整；
12. 做一次真正的「临时工程安装 tarball 并启动 Host」端到端验证。

---

## 四、和 DSH 的差距一览

| 项目 | DSH | mini 现状 | 优先级 |
| --- | --- | --- | --- |
| `license` / `LICENSE` | 每个包 MIT，根有 LICENSE | 全部缺失 | 发布前必补 |
| `repository` | 每个包有，带 directory | 全部缺失 | 发布前必补 |
| `engines.node` | 根 + CLI 声明 | 无 | 发布前补 |
| CLI `bin` | `bin: { dsh: "lib/bin.js" }` | 无 | 能运行产品必做 |
| CLI 依赖内置 bundle | 依赖 `dsh-base`、`dsh-web-app` 等 | CLI 不依赖它们 | 能运行产品必做 |
| profile 位置和初始化 | `$DSH_HOME/profiles` + `initProfile` | 仓库 `profiles/web` 手写 | 能运行产品必做 |
| 运行时路径 | 安装锚点 + 包内解析 | 大量 `rootDir` 仓库路径 | 能运行产品必做 |
| 前端静态资源 | 从已安装 `dsh-web-frontend` 读 | 读 `rootDir/apps/web/dist` | 能运行产品必做 |
| `./services` 导出 | 指向编译后的 JS | 指向 `src/services.ts` | 发布前修 |
| `files` 显式列入口 | 显式列 `lib/index.js` | 部分包依赖 npm 自动包含 `main` | 建议对齐 |
| clean / pack / verify 脚本 | 完整 release 脚本 + 工作流 | 只有 `check:versions` | 建议补 |
| 发布顺序 / 重试 / integrity 检查 | 完整实现 | 无，手工按文档发 | 建议补最小版 |
| 版本系列 | dsh 系列 + vendor 独立 | 全部同版本 `0.1.0` | 可保持简单 |
| sourcemap | 发布包含 `.map` | 未开启 | 可选 |
| CI | PR pack 演练 + 手动发布 | 无 | 可选 |

结论：**清单层面缺的是 `license`、`repository`、`engines`、`./services` 导出和发布脚本；真正「发布后可用」缺的是 CLI `bin`、profile 初始化、安装锚点路径解析和 CLI 依赖图。** 前者是小改动，后者是结构性改动，建议分两步走。
