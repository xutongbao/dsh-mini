# 对齐 DSH 发布能力的分批实施计划

目标：让 `dsh-mini` 在「npm 发布」和「发布后别人安装可运行」两方面逐步对齐 DSH，
同时保持学习节奏：**每次只做一小批，能独立构建、验证、写学习笔记。**

约束（所有批次都必须遵守）：

1. **不修改 `D:\source\deepseek-harness`**，只在 `D:\source\dsh-mini` 里开发；
2. **不使用 `dsh` 作为命令名、目录名或环境变量名**，避免和真实 DSH 冲突：
   - 命令：`dsh-mini`（例如 `pnpm dsh-mini ...`、安装后的 `dsh-mini --profile web`）；
   - npm scope：`@dsh-mini/*`（已确定）；
   - 用户目录：`~/.dsh-mini/`（Windows 为 `C:\Users\86136\.dsh-mini`），绝不读写 `~/.dsh/`；
   - 环境变量：`DSH_MINI_HOME`，不使用 `DSH_HOME`；
   - 测试统一使用临时目录作为 `DSH_MINI_HOME`，不污染用户目录。
3. `package.json` 里的 `dsh.profile`、`dsh.bundle`、`dsh.client` 字段**保留原名**：
   这些是 DSH 的插件协议字段，属于「学习并对齐 DSH」的部分，不是操作系统里的命令或目录，不会冲突。
4. 不执行真正的 `npm publish`；发布演练只做 `pack` / `--dry-run`，真正上传必须另行明确确认。

当前起点（来自 `doc/46`、`doc/47`）：

- 包清单、`workspace:* / workspace:~` 改写、类型声明、`pnpm pack` 基础已具备；
- 缺包元数据（`license`、`repository`、`engines`、README）、发布脚本；
- 缺 CLI `bin`、profile 初始化、安装锚点解析、运行时路径改造；
- 运行时仍假设自己在仓库根目录执行，直接发布到 npm 后不能正常运行。

---

## 一、批次总览

| 批次 | 主题 | 主要对齐的 DSH 内容 | 改动量 |
| --- | --- | --- | --- |
| 第 28 批 | 命令与目录隔离（`dsh-mini`） | CLI 名称、用户目录命名隔离 | 小 |
| 第 29 批 | 包元数据与 tarball 校验 | npm 清单元数据、`files/exports`、pack 检查 | 小到中 |
| 第 30 批 | 统一 `bin` 入口与 `--profile` 参数 | DSH `bin.ts` + `args.ts` + `profile-boot.ts` 拆分 | 中 |
| 第 31 批 | profile 家目录、初始化模板 | DSH `resolveProfileDir` + `initProfile` + `$DSH_HOME` 模式 | 中 |
| 第 32 批 | 安装锚点与运行时路径（含 plugin-manager 拆包） | DSH 安装锚点解析、内置 bundle 依赖、前端静态资源定位、`packages/boot/plugin-manager` 目录对齐 | 中到大 |
| 第 33 批 | `--patch`、诊断与兼容检查 | DSH `--patch` overlay、`--dump-config`、`bundle.platforms`、原子写 | 小到中 |
| 第 34 批 | 开发自动重启与 reconcile 边界 | nodemon 监听 profile、插件列表同步边界 | 小 |
| 第 35 批 | 发布流程与演练 | DSH release 脚本/顺序/打包门禁 | 中 |

建议严格按顺序做：第 28、29 批可以独立做；第 30 批之后每一步都建立在前一步上。

---

## 二、各批次详细计划

### 第 28 批：命令与目录隔离（`dsh-mini`）

**学习目标**：先解决「mini 和真实 DSH 在同一台电脑上会不会互相干扰」。

**改动内容**：

1. 根 `package.json` 脚本 `"dsh": "tsx apps/cli/src/cli.ts"` 改为 `"dsh-mini": "tsx apps/cli/src/cli.ts"`；
2. 当前 README / ARCHITECTURE / `apps/cli/README.md` / doc 中使用 `pnpm dsh ...` 的地方改为 `pnpm dsh-mini ...`；
3. 检查代码里没有硬编码 `~/.dsh`、`.dsh/profile`、`DSH_HOME` 等真实 DSH 路径或环境变量；
4. 在文档里明确命名约定：命令/目录/环境变量用 dsh-mini，协议字段 `dsh.*` 保留。

**涉及文件**：

- `package.json`
- `README.md`、`ARCHITECTURE.md`、`apps/cli/README.md`、`bundles/web-app/README.md`
- `apps/cli/src/*.ts` 注释中的示例命令

**验收**：

- `pnpm dsh-mini plugin --profile web add ./examples/third-party-panel` 和 `remove` 正常；
- 根目录不再提供 `pnpm dsh` 命令；
- 全仓 grep 不到 `~/.dsh` / `DSH_HOME`；
- 运行 mini 不触碰 `D:\source\deepseek-harness` 和 `C:\Users\86136\.dsh`。

**学习笔记**：`49-第28批-命令与目录隔离.md`。

---

### 第 29 批：包元数据与 tarball 校验

**学习目标**：理解一个包从「本地 workspace 包」变成「npm tarball」需要哪些字段和检查。

**改动内容**：

1. 根目录新增 `LICENSE`（MIT），所有 `@dsh-mini/*` 包补 `"license": "MIT"`；
2. 所有包补 `"repository"`（实际 GitHub 地址 + `directory`）；
3. 根和 `apps/cli/package.json` 补 `"engines": { "node": "..." }`；
4. 给 `bundles/base`、`examples/third-party-panel` 补 README；示例包补 `files`、`publishConfig`、`license`；
5. 修复 `@dsh-mini/dsh-client-web` 的 `./services` 导出（不再把 `src/services.ts` 作为运行时 `default`）；
6. 各 `ui-*` 包 `files` 显式补上 `lib/index.js`；
7. 新增脚本：
   - `pnpm run clean`：清理 `lib/`、`apps/web/dist/`、`*.tsbuildinfo`；
   - `pnpm run pack:all`：构建后把所有包打进统一目录；
   - `pnpm run verify:packs`：检查 tarball 内 `main`/`types`/`exports`/`bin` 目标存在、`workspace:` 已改写、`license`/README 存在；
8. 可选：决定是否开启 sourcemap 并加入 `files`（和 DSH 一致，但不是硬性要求）。

**涉及文件**：

- `LICENSE`、根 `package.json`、所有包 `package.json`
- 新增 `scripts/pack-all.ts`、`scripts/verify-packs.ts`（或放在 `scripts/release/`）
- `bundles/base/README.md`、`examples/third-party-panel/README.md`

**验收**：

- `pnpm run clean && pnpm run build && pnpm run check:versions` 通过；
- `pnpm run pack:all && pnpm run verify:packs` 通过；
- 把若干 tarball 装进临时工程，`import` 和类型检查通过；
- 还没有修改运行时行为，`pnpm run dev` / `pnpm start` 不受影响。

**学习笔记**：`50-第29批-npm包元数据与tarball校验.md`。

---

### 第 30 批：统一 `bin` 入口与 `--profile` 参数

**学习目标**：理解 DSH 为什么有 `bin.ts`、`args.ts`、`profile-boot.ts`，以及可执行命令行包如何构建和声明。

**改动内容**：

1. 新增 `apps/cli/src/bin.ts`：
   - 第一行 `#!/usr/bin/env node`；
   - 导出 `runCli()` 供其他入口复用；
   - `if (import.meta.main)` 时才自执行；
2. 新增精简版 `apps/cli/src/args.ts`（对应 DSH `args.ts`）：
   - 支持 `dsh-mini --profile <name>` / `dsh-mini <name>`（启动 Host）；
   - 支持 `dsh-mini plugin --profile <name> add/remove ...`；
   - `--profile` 必须写在 pnpm 参数前，保持和 DSH 相同规则；
3. 把现在 `apps/cli/src/main.ts` 的 Host 启动逻辑抽成可调用函数（例如 `profile-boot.ts` 的 `runProfile()`），
   避免 import 时自动启动；
4. `apps/cli/tsdown.config.ts` 增加 `bin` 入口，构建出 `lib/bin.js`；
5. `apps/cli/package.json` 增加：
   ```json
   "bin": {
     "dsh-mini": "lib/bin.js"
   }
   ```
   注意命令名是 `dsh-mini`，不是 `dsh`；
6. 根脚本改为 `"dsh-mini": "tsx apps/cli/src/bin.ts"`（开发用）；
7. `scripts/dev.ts`、`nodemon.json` 的 Host 启动命令改为运行 `bin.ts`（带参数）或保持运行 `profile-boot` 入口；
8. 更新 `doc/45` 对应的现状说明和 CLI README。

**涉及文件**：

- `apps/cli/src/bin.ts`、`args.ts`、`profile-boot.ts`（或保留 `main.ts` 作为兼容包装）
- `apps/cli/package.json`、`apps/cli/tsdown.config.ts`
- 根 `package.json`、`scripts/dev.ts`、`nodemon.json`、相关 README/doc

**验收**：

- `node apps/cli/lib/bin.js --profile web` 可以启动 Host；
- `pnpm dsh-mini --profile web` 可以启动 Host；
- `pnpm dsh-mini plugin --profile web add/remove` 仍然正常；
- `pnpm run typecheck`、`pnpm run build`、`pnpm run dev`、`pnpm start` 通过；
- 此时 profile 仍使用仓库内 `profiles/web`，路径改造放到下一批。

**学习笔记**：`53-第30批-统一bin入口与参数解析.md`。

---

### 第 31 批：profile 家目录、初始化模板

**学习目标**：理解 DSH 的 profile 生命周期：目录在哪、首次运行如何初始化、模板如何生成三个配置文件。

**改动内容**：

1. `packages/boot/app-boot/src/profile.ts` 新增：
   - `resolveProfileDir(name, home)`：校验名字并返回 `<home>/profiles/<name>`；
   - `initProfile(dir, bundles)`：仅在文件不存在时创建 `package.json`、`cordis.patch.yml`、`pnpm-workspace.yaml`；
2. 确定 mini 的 home 规则：
   - 环境变量 `DSH_MINI_HOME` 优先；
   - 默认 `~/.dsh-mini`（用户目录下的 `.dsh-mini`，不是 `.dsh`）；
   - 绝不读写 `~/.dsh`；
3. 提供 `web` 默认模板：`dsh.profile.bundles` 初始为 `["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]`；
4. `loadProfile` 在 profile 不存在时按模板自动初始化（或提供显式 `--from-default-profile web` 选项，二选一，建议自动初始化 + 可选重置）；
5. `plugin.ts` 的 `runPluginCommand` 改用 `resolveProfileDir` 得到的目录，不再用 `rootDir/profiles`；
6. 仓库里的 `profiles/web` 迁移方案：
   - 推荐把仓库 `profiles/` 作为开发夹具删除/移出默认运行路径；
   - 测试和开发用 `DSH_MINI_HOME` 指向临时/仓库内 `.dsh-mini` 目录；
   - 真实默认运行使用 `~/.dsh-mini/profiles/web`；
7. 保留并更新文档，说明 `dsh-mini` 的 profile 位置和 DSH `$DSH_HOME/profiles` 的对应关系。

**涉及文件**：

- `packages/boot/app-boot/src/profile.ts`、`packages/boot/app-boot/README.md`
- `apps/cli/src/bin.ts`、`args.ts`、`profile-boot.ts`、`plugin.ts`
- `profiles/`（迁移/删除）、README/ARCHITECTURE/doc

**验收**：

- 使用临时 `DSH_MINI_HOME`（如 `/tmp/dsh-mini-home`）启动 `dsh-mini --profile web`，自动生成完整 profile 并启动；
- `dsh-mini plugin --profile demo add ./examples/third-party-panel` 可以为新 profile 初始化并安装；
- 不传 `DSH_MINI_HOME` 时使用 `~/.dsh-mini`，`~/.dsh` 不被创建或修改；
- 已有 profile 再次启动不会被初始化覆盖。

**学习笔记**：`54-第31批-profile家目录与初始化模板.md`。

---

### 第 32 批：安装锚点与运行时路径（可安装运行的关键）

**学习目标**：理解 DSH 的「安装锚点 + profile」两级解析，为什么发布后的包不能按仓库目录找文件。

**改动内容**：

1. `profile.ts` 的 `resolveBundleDir` 对齐 DSH 两级顺序：
   - 先按「安装锚点」（`apps/cli/package.json` 对应安装后的 `node_modules/@dsh-mini/dsh/package.json`）解析内置 bundle；
   - 再从 profile 目录的 `node_modules` 解析第三方 bundle；
   - 仓库开发模式的 `bundles/*` 扫描只作为源码开发兜底；
2. 完善依赖图：
   - `apps/cli/package.json` 增加 `@dsh-mini/dsh-base`、`@dsh-mini/dsh-web-app` 依赖；
   - `bundles/web-app/package.json` 增加 `@dsh-mini/dsh-web-frontend` 依赖（如果由 web-app 负责提供前端）；
3. Locate 运行时资源：
   - `apps/cli` 启动时传入正确的 install anchor，不再用向上三级仓库根目录假设；
   - Loader 的第二个 `baseUrl` 改为解析到的 `@dsh-mini/dsh-web-app/package.json` 路径；
   - `host-webserver` 的 `apps/web/dist/index.html`、`/assets/*` 改为按 `@dsh-mini/dsh-web-frontend` 包目录查找；
   - `/shared/store.js` 改为按 `@dsh-mini/dsh-client-ui-slots` 包目录查找，而不是 `rootDir/packages/client/ui-slots/lib`；
4. 开发模式保留 tsx + tsconfig paths 的源码解析；生产/发布模式完全按已安装 node_modules 解析；
5. 新增端到端验证脚本：打包 tarball → 临时工程安装 → 设置临时 `DSH_MINI_HOME` → 启动 `dsh-mini --profile web` → 检查 `/`、`/plugins/.../client.js` 和第三方插件安装流程；
6. 把插件安装/卸载管理逻辑拆成独立的 workspace 包，对齐 DSH 的目录结构：
   - 新增 `packages/boot/plugin-manager/src/operations.ts`（包名 `@dsh-mini/dsh-plugin-manager`），承接现在 `apps/cli/src/plugin.ts` 里的 profile 定位、自动初始化、执行 pnpm、同步 `dsh.profile.bundles`、提示重启等逻辑；
   - `apps/cli/src/plugin.ts` 只保留 CLI 子命令胶水：接收 `--profile` 与转发参数，调用 plugin-manager，返回退出码；
   - `apps/cli/package.json` 增加 `@dsh-mini/dsh-plugin-manager` 依赖；根 `pnpm-workspace.yaml` 的 `packages/*/*` 会自动包含新包；
   - 本批只拆最小可用部分，不引入 DSH 的版本兼容检查、文件锁、Git/远程安装等能力。

**涉及文件**：

- `packages/boot/app-boot/src/profile.ts`
- `apps/cli/src/profile-boot.ts`（原 main）、`args.ts`
- `vendor/cordis/src/loader.ts`
- `packages/host/webserver/src/index.ts`
- `apps/cli/package.json`、`bundles/web-app/package.json`
- 新增 `packages/boot/plugin-manager/`（`src/operations.ts`、`package.json`、`README.md` 等）与 `apps/cli/src/plugin.ts` 拆分调整
- 新增打包安装验证脚本

**验收**：

- 从干净 tarball 在临时工程安装后，不依赖 dsh-mini 仓库源码即可运行 `dsh-mini --profile web`；
- 页面 `/`、`/assets/*`、`/shared/store.js`、`/plugins/<id>/client.js` 全部正常；
- `pnpm dsh-mini plugin --profile web add ./examples/third-party-panel` 后在临时 home 的 profile 中生效；
- plugin 逻辑拆分后 `add/remove` 行为与拆分前一致，`tsc` 类型检查和 `pack:all` / `verify:packs` 包含新包且通过；
- 原有仓库内 `pnpm run dev` / `pnpm start` 仍正常。

**学习笔记**：`55-第32批-安装锚点与运行时路径.md`。

---

### 第 33 批：`--patch`、诊断与兼容检查

**学习目标**：对齐 DSH 启动参数里的 overlay 与诊断能力，以及组合包平台约束。

**改动内容**：

1. `loadProfile` 支持额外的 `--patch <file>` 文件列表（可重复），应用顺序：
   组合包层 → profile 用户层 → 每个 `--patch` 文件（按命令行顺序）；
2. `--patch` 文件不存在或 YAML 非数组时直接启动失败；
3. 可选加 `--dump-config`：打印最终插件行后退出，不启动 HTTP 服务（方便学习调试 profile）；
4. `loadProfile` 加载组合包时校验 `dsh.bundle.platforms`（简化版：不在列表里就跳过并记录 `skippedBundles`，不做 WSL 判断）；
5. `writeProfileManifest` 改为原子写（同目录临时文件 + rename），`initProfile` 也复用；
6. 如果前面没做 `--from-default-profile`，可在这里补一个重置模板选项。

**涉及文件**：

- `packages/boot/app-boot/src/profile.ts`
- `apps/cli/src/args.ts`、`profile-boot.ts`
- 测试与文档

**验收**：

- `dsh-mini --profile web --patch ./extra.yml` 生效；
- 多层顺序正确，错误 patch 明确报错；
- `--dump-config` 输出与真实启动一致；
- 平台不匹配的组合包被跳过并打印警告。

**学习笔记**：`56-第33批-patch覆盖与兼容检查.md`。

---

### 第 34 批：开发自动重启与 reconcile 边界

**学习目标**：补齐开发体验和插件列表同步细节，不引入完整进程内热重载。

**改动内容**：

1. 让开发模式监听 profile 的 `package.json`、`cordis.patch.yml` 和 bundle 补丁文件：
   - 修改 `nodemon.json` / `scripts/dev.ts`（注意 `DSH_MINI_HOME` 可能在用户目录或仓库内，需按实际路径配置）；
   - 忽略 `node_modules`、`pnpm-lock.yaml`；
   - 安装/卸载插件后 Host 自动重启，浏览器刷新即可；
2. 修复/补充 `reconcileProfileBundles` 边界：
   - 原本是普通依赖、`update` 后新版本才声明 `dsh.bundle` 的包；
   - 别名安装等边界行为写测试；
3. 更新「安装后需要手动重启」的文档说明（开发模式自动、生产模式手动）。

**验收**：

- 开发模式下修改 profile 的 `package.json` 或补丁文件后 Host 自动重启；
- `dsh-mini plugin add/remove` 后无需重跑整个 `pnpm run dev`；
- 生产模式 `dsh-mini --profile web` 仍不自动重载。

**学习笔记**：`57-第34批-开发自动重启与reconcile边界.md`。

---

### 第 35 批：发布流程与演练

**学习目标**：把前面的包元数据、构建、打包串成可重复的发布流程，对齐 DSH 的发布门禁。

**改动内容**：

1. 确认版本策略：建议 mini 继续所有包统一版本（`0.1.0`），与 `check:versions` 一致；
   - 文档说明与 DSH 的差别（DSH vendor 是独立版本线，mini 暂不拆）；
2. 新增/完善根脚本：
   - `clean`、`build`、`pack:all`、`verify:packs`；
   - 可选 `publish:all` 或发布顺序脚本（按依赖顺序：`@dsh-mini/cordis` → `dsh-app-boot` → 各插件包 → `dsh-web-app` → `dsh-web-frontend` → `dsh`）；
   - 发布前自动执行 `verify:packs`、`--dry-run`；
3. 补打包后的消费者验证：
   - 临时工程安装全部 tarball；
   - 运行 `dsh-mini --profile web` 的最小冒烟测试；
   - 第三方插件安装流程测试；
4. 补文档：
   - npm token 只从环境变量/本机安全配置读取，绝不写进仓库；
   - 首次发布 scope 确认和手动发布步骤；
   - 真正发布前必须人工确认；
5. 可选：增加 GitHub Actions 无凭证 pack 检查（只做 pack/verify，不放 npm token）。

**验收**：

- `pnpm run clean && pnpm run build && pnpm run check:versions && pnpm run pack:all && pnpm run verify:packs` 全通过；
- 临时工程安装 tarball 并启动 Host 成功；
- `npm publish --dry-run` 只做演练，不真正上传；
- 文档完整说明发布顺序、命令、失败排查。

**学习笔记**：`58-第35批-发布流程与演练.md`。

---

## 三、每批统一的工作方式

每批执行时按同一套流程：

1. 先阅读对应 DSH 源码（只读 `D:\source\deepseek-harness`，不修改）；
2. 在 `D:\source\dsh-mini` 改代码和注释，注释用新手能理解的语言并给真实参数示例；
3. 更新当前文档（README/ARCHITECTURE/包 README），新增一篇编号学习笔记；
4. 运行验证：`pnpm run typecheck`、必要的 build/pack/临时工程测试、`git diff --check`；
5. 不提交、不推送、不发布，除非用户明确要求「合并代码」或「发布」。

## 四、暂缓、不放进近期批次的内容

- 在 Web 插件管理页里安装插件（需要 Host API 和安全设计，范围大）；
- 进程内热重载（profile 变化重启进程即可）；
- `engines.dsh` semver 范围检查（需要引入 `semver`，可以以后单独一批）；
- 文件锁（本地单进程场景收益低）；
- WSL 平台判断、完整 DSH release 的 integrity/重试逻辑（mini 可以后补最小版）；
- 真正把包上传到 npm（等第 35 批演练通过后再单独确认）。

## 五、里程碑

- **里程碑 1（第 28–29 批后）**：`dsh-mini` 命名隔离完成，所有包能干净打包并通过 tarball 自检；
- **里程碑 2（第 30–32 批后）**：有 `dsh-mini` 可执行命令、profile 在 `~/.dsh-mini` 自动初始化、发布后的包能在临时工程真正启动 Host；
- **里程碑 3（第 33–35 批后）**：支持 `--patch`、开发自动重启、完整发布演练流程，可以按步骤人工发布到 npm。
