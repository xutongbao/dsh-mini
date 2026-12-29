# 28 - DSH 的 monorepo：一个仓库里放了几百个 npm 包

> 本文是概念介绍，不涉及 mini 改动。mini 和 DSH 在「单仓单包 vs 单仓多包」上的逐项对比见 `19-单仓多包对比-DSH与mini.md`；那篇写于 mini 目录对齐之前，目录以 `20` 号文档为准。

## 一句话理解

**monorepo（单仓多包）= 一个 Git 仓库里放着很多个独立 npm 包，用 pnpm workspace 把它们连起来。**

DSH（`D:\source\deepseek-harness`）就是这样：

- 只有一个 Git 仓库、一份 `pnpm-lock.yaml`；
- 仓库里有 **450 多个 package.json**，每个都是能单独构建、单独发布的 npm 包；
- 包和包之间不写相对路径，而是写包名 `@deepseek-ai/dsh-xxx`，由 pnpm 在 `node_modules` 里建软链接指到对应目录；
- 根目录的 `package.json` 是 `private: true`，自己不发布，只负责公共脚本和统一依赖版本。

---

## 一、仓库地图

```text
deepseek-harness/
├─ package.json            # 根包：private，227 个公共脚本
├─ pnpm-workspace.yaml     # 告诉 pnpm 哪些目录里是「包」
├─ pnpm-lock.yaml          # 全仓库唯一一份锁文件
├─ tsconfig.json           # solution 根：files: []，只 references 下面两个 aggregate
├─ tsconfig.base.json      # 公共编译选项 + 自动生成的源码 paths 映射
├─ tsconfig.host.json      # Host 半边聚合工程
├─ tsconfig.client.json    # 浏览器半边聚合工程
├─ tsdown.config.ts        # 根构建配置：workspace 模式，一次驱动所有包
├─ scripts/                # 构建、检查、生成、CI 门禁脚本（tsx 运行）
├─ docs/                   # 架构、开发、cookbook 等文档
├─ packages/               # 主体：按「能力组」两层放，packages/<组>/<包>
│  ├─ core/                #   会话、提示词、工具、agent 循环
│  ├─ llm/                 #   大模型适配器
│  ├─ shell/ fs/ sandbox/  #   执行与文件系统能力
│  ├─ host/                #   宿主侧插件（webserver 等）
│  ├─ client/              #   浏览器侧包（84 个，ui-* 界面插件最多）
│  ├─ util/                #   公共工具
│  └─ ...（共 56 个组，446 个包）
├─ apps/                   # 产品入口：cli、web、desktop、desktop-host 等 6 个包
├─ vendor/                 # 内置并发布的框架库：cordis、cosmokit、schemastery 等 18 个包
├─ native/                 # 原生启动器/系统包（Rust/C 等 + 6 个 npm 包）
├─ python/sdk-runtime/     # 单文件可执行程序的部署根
├─ benchmarks/ website/    # 基准测试、官网（也是 workspace 成员）
└─ patches/                # pnpm patch：给第三方依赖打补丁
```

`pnpm-workspace.yaml` 里的 `packages:` 就是这张地图：

```yaml
packages:
  - vendor/*
  - vendor/im/*
  - packages/*/*
  - native/system
  - native/system/packages/*
  - apps/*
  - benchmarks
  - website
  - python/sdk-runtime
```

几个特点：

- **命名统一**：主体包都叫 `@deepseek-ai/dsh-<名字>`，目录是 `packages/<组>/<包名>/`。
- **两层层级**：第一层「组」只是纯容器（没有 package.json），表示能力分类；第二层才是真正的包。
- **版本统一**：所有包都是同一个版本号（当前 `0.3.0-rc.3`），一次发布全部一起升级。
- **每个包的自有文件**：`package.json`、`src/`、`tsconfig*.json`、`tsdown.config.ts`、`README.md`、`locale/`（中英文界面文案）、`tests/`。

mini 现在的 `packages/client/ui-slots`、`packages/host/webserver`、`vendor/cordis` 就是照着这个地图缩小的版本：每个目录已经有 `package.json`（`name`、`exports`、`dsh` 字段都对齐了），但还没有 pnpm workspace，包之间也没用 `workspace:` 软链接互相引用。

---

## 二、每个包有自己完整的 package.json

以 `packages/client/hmr/package.json` 为例，一份 `package.json` 同时扮演三种角色：

### 1. npm 包清单

```json
{
  "name": "@deepseek-ai/dsh-client-hmr",
  "version": "0.3.0-rc.3",
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".":        { "types": "./lib/types/index.d.ts", "default": "./lib/index.js" },
    "./client": { "types": "./lib/types/client/index.d.ts", "default": "./lib/client.js" },
    "./types":  { "types": "./lib/types/types.d.ts" },
    "./src/*":  "./src/*"
  },
  "dependencies": {
    "@deepseek-ai/dsh-deque": "workspace:*",
    "@deepseek-ai/dsh-typert-protocol": "workspace:*",
    "@deepseek-ai/schemastery": "workspace:~",
    "zod": "4.6.6"
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": "workspace:~"
  }
}
```

- `exports["."]` 是 **Host 半边**入口：`lib/index.js`（Node 运行）。
- `exports["./client"]` 是 **浏览器半边**入口：`lib/client.js`。
- `exports["./src/*"]` 把源码也开放出来，插件作者和编辑器可以直接读到实现。
- 依赖写的是 **包名**，不是 `../../` 相对路径。

### 2. 插件清单

```json
{
  "dsh": {
    "client": {
      "platform": "web",
      "inject": ["@deepseek-ai/dsh-api-gateway", "@deepseek-ai/dsh-client-modules"],
      "external": ["@deepseek-ai/dsh-api-gateway/client"],
      "immediately": true
    }
  }
}
```

这就是 mini `plugin.json` 里 `dsh.client` 的真实来源。DSH 没有单独的插件清单文件，**插件身份就是 npm 包身份**：

- `dsh.client`：浏览器插件声明（平台、依赖哪些服务、哪些模块运行时外部加载、是否立即加载）；
- `dsh.bundle`：组合包声明（patch 文件路径、支持的平台等）；
- `dsh.profile`：profile 声明（叠放哪些组合包）；
- `dsh.manifestVersion`：清单格式版本。

这个结构由 `packages/util/package-manifest` 里的 `DshPackageManifest` / `DshManifest` 类型统一定义，一个包可以同时声明多种角色。

### 3. 模块边界声明

包只能 import 自己 `dependencies` / `peerDependencies` 里写过的包。没写就会在约束检查里报错，防止「悄悄依赖」。这条规则由 `scripts/check-workspace-constraints.ts` 强制执行。

---

## 三、包与包怎么连起来

### 1. `workspace:` 协议 + pnpm 软链接

```json
"@deepseek-ai/dsh-deque": "workspace:*"
```

pnpm 安装时看到 `workspace:*`，不会去 npm 下载，而是在 `node_modules/@deepseek-ai/dsh-deque` 建一个软链接，指向仓库里的 `packages/util/deque`。

- 改 `packages/util/deque/src/*.ts`，所有引用它的包立刻看到最新源码，不需要重新发版；
- 发布到 npm 时，pnpm 自动把 `workspace:*` 换成真实版本号（如 `0.3.0-rc.3`）；
- 约定：DSH 自己的包用 `workspace:*`，vendor（cordis 等框架库）和 native 用 `workspace:~`，区分「产品包」和「独立演进的基础库」。

### 2. 统一治理放在 `pnpm-workspace.yaml`

除了 `packages:`，DSH 把全仓库的依赖治理都写在根上：

| 配置 | 作用 |
| --- | --- |
| `overrides` | 强制所有包用同一版本，例如把各处的 `undici` 固定到安全版本 |
| `patchedDependencies` + `patches/` | 给第三方依赖打补丁，补丁随仓库管理 |
| `allowBuilds` | pnpm 10+ 默认拦截依赖的安装脚本，必须逐个审核放行（esbuild、node-pty 等），未列入就装不上 |
| `minimumReleaseAgeExclude` | 供应链策略：新发布的包要等一段时间才能被安装，这里列出白名单（审核过的版本） |
| `peerDependencyRules` | 约束 peer 依赖的版本范围 |

这些规则在「一个仓库一个锁文件」下只需维护一份；如果是 450 个独立仓库，就要每个仓库都配一遍。

---

## 四、TypeScript 与构建怎么组织

### 1. 根 `tsconfig.json` 只是「目录页」

```json
{
  "extends": "./tsconfig.base.json",
  "files": [],
  "references": [
    { "path": "./tsconfig.host.json" },
    { "path": "./tsconfig.client.json" }
  ]
}
```

- `files: []` 表示根自己不编译任何文件；
- `references` 指向两个聚合工程：Host 半边、浏览器半边；
- 真正的公共选项在 `tsconfig.base.json`，其中有一份自动生成的 `paths` 映射（`pnpm run gen-tsconfig-paths` 生成，`verify-tsconfig-paths` 检查是否最新），把每个 `@deepseek-ai/dsh-*` 包名直接映射到源码 `src/`。

**为什么要拆 Host / Client 两个 aggregate？**
Host 和浏览器两侧都会给 Cordis 的 `Context` 接口做同名 key 的 TypeScript 声明合并，但两侧同名服务类型不同。如果放进同一个 `ts.Program` 会直接报类型冲突，所以必须分成两个工程。

**源码映射的好处**：编辑器、类型检查、单元测试、`tsx` 跑脚本时都直接从 `src/` 解析工作区包，不需要先构建。文档把这一层叫「源码平面（source plane）」，消费 `lib/` 的检查叫「产物平面（artifact plane）」，两者不混用。

### 2. 每个包有自己的 tsconfig，引用它的依赖

```json
{
  "extends": "../../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "lib/types",
    "paths": { ... }
  },
  "references": [
    { "path": "../../../vendor/cordis" },
    { "path": "../../util/deque" },
    { "path": "../../typert/protocol" }
  ]
}
```

这就是 TypeScript 的 **Project References**：声明「我依赖哪些工程」，`tsc -b` 可以只重编改过的包，并且按依赖顺序编。

### 3. 构建分 Host 和 Client 两面

根 `package.json` 的主要构建脚本：

```text
build:lib:host   → 编译 Host 源码（tsc 输出 lib/types/*.js），根 tsdown 把 lib/types 入口打包成 lib/index.js
build:lib:client → tsc -b tsconfig.client.json 编译类型与 JS，tsdown --env.DSH_BUILD_FACE client 产出各包的 lib/client.js
build:web        → pnpm --filter @deepseek-ai/dsh-web-frontend run build（Vite）
build:desktop    → pnpm --filter @deepseek-ai/dsh-desktop run build
build / typecheck / lint / test → 由 tsx scripts/build.ts、scripts/run-gates.ts 统一编排
```

根 `tsdown.config.ts` 用 `workspace: [...]` 一次性驱动所有包（`vendor/*`、`packages/*/*`、`apps/cli` 等），每个包的本地配置只处理特殊部分（比如浏览器插件的 `./client` 产物）。

### 4. 只编 / 只跑某一个包

```bash
pnpm --filter @deepseek-ai/dsh-client-hmr run bundle
pnpm --filter @deepseek-ai/dsh-web-frontend run build
```

`--filter` 按包名选中某个包，是 monorepo 里最常用的精准操作。

---

## 五、monorepo 带来的优势

### 1. 边界清晰，依赖关系写在脸上

- 一个目录就是一个包，一个包负责一件事（一个 Cordis 插件、一个服务接口、一个提供方或一个界面功能）；
- 想用别的包必须在 `package.json` 声明，`check-workspace-constraints.ts` 会检查未声明的依赖、错误的依赖段、版本不一致等；
- 架构上的 **seam（能力缝）** 才能落地：接口包、提供方包、消费方包拆成不同包，替换一个提供方只换一个包。mini 里 `ui-slots` 提供槽位、`ui-renderer` 消费槽位就是这个思想的简化版。

### 2. 改一次处处生效，没有版本漂移

- 改公共类型（比如 `@deepseek-ai/dsh-core/session` 的事件定义），所有引用它的包在同一次提交里一起改；
- 不像多仓库那样要先发一个 `@deepseek-ai/dsh-tt` 新版本、再去各个仓库升级依赖；
- 所有包同版本发布，用户装到的整套包天然互相匹配。

### 3. 一个需求可以原子提交

例如「新增一个工具」会同时改：核心类型包（加事件/接口）、工具包（实现）、Host 注册（挂到 `ctx.tools`）、浏览器界面包（展示）、测试。monorepo 里这是一个 PR、一次 CI、一次回滚；多仓库就要协调多个 PR 的发布顺序。

### 4. 复用成本低，共享基础设施集中

- `packages/util/*`（deque、typert 协议、manifest 类型等）被大量包复用；
- 只要包没有私有依赖，直接 `import` 就行，不需要抽成 npm 包再等发布；
- `typert`（类型图生成）、测试工具（`test-support`）、本地化、构建脚本都只有一份，不在几百个仓库里复制粘贴。

### 5. 工具链与质量门禁统一

- 根 `package.json` 有 227 个脚本，统一提供 `build`、`typecheck`、`lint`、`test`、`test:web`、`constraints`、`hygiene`、`publint`、`duplication`（jscpd 查重复代码）等；
- 根 `tsconfig.base.json` 的 `paths` 分成手写区（带 `client-`/`host-` 前缀的包根别名、`/client` 通配符、特殊子路径）和自动生成区（标准包名 `@deepseek-ai/dsh-<目录名>` 的包根别名，跑生成脚本即可）；
- oxlint、vitest（unit / web / e2e / snapshot / bench 多套配置）、CI gate 调度（`scripts/run-gates.ts`）都是全仓一份；
- 依赖版本、安全补丁、供应链白名单在一处统一管理。

### 6. 可以独立构建、测试、发布

「单仓」不等于「必须整仓构建」：

- `pnpm --filter <包名>` 只操作单个包；
- `tsc -b` + Project References 只重编受影响的包；
- 每个包都有 `name` / `version` / `exports` / `files`，可以单独发到 npm；`publint` 检查包能否被正确消费；
- 内部包和外部插件用同一套包格式：插件就是一个 npm 包，装进 profile 就生效，这和 DSH「一切皆插件」的设计是配套的。

### 7. 对大团队和新人友好

- 组目录即目录索引：`packages/README.zh.md` 是一张「哪类能力去哪个组」的地图；
- 每个包有自己的 README（带统一的 frontmatter 和「已知限制」章节）、`AGENTS.md` 约定，AI 和人都能按包找到上下文；
- 职责按包切分，不同人或不同周期维护不同包，合并冲突少；
- 约束脚本 + cookbook（`docs/cookbook/adding-a-package.zh.md`）把「新包该有哪些文件、哪些字段」写成固定清单，避免风格漂移。

---

## 六、代价：为什么 mini 没有一步学到位

monorepo 不是免费的：

| 代价 | 具体表现 |
| --- | --- |
| 配置文件数量爆炸 | 全仓 550 多个 tsconfig 文件；新包要按清单建 10 来个文件 |
| 构建链更长 | Host 要 tsc 到 `lib/types` 再 tsdown 打包；Client 另一套；还有 web/desktop 各自构建 |
| 需要理解工具 | pnpm workspace、`workspace:` 协议、`--filter`、Project References、源码平面/产物平面 |
| 类型冲突需要刻意隔离 | Host / Client 必须拆两个 aggregate，依赖方向靠脚本检查 |
| 仓库体量大 | 全量 `pnpm install`、全量 typecheck 都很重，所以 DSH 用许多增量脚本和分片测试 |

mini 的目标是「用尽量少的代码讲清运行时机制」，所以目前是**单仓单包**：

- 只有**根目录**一个 `package.json` 声明依赖、只有一个 `tsconfig.json`、一份根 `tsdown.config.ts`（用脚本扫描目录给每个插件生成配置）；
- 插件目录里虽然也有 `package.json`（带 `name`、`main`、`exports`、`dsh` 字段），但那是给迷你 Host 扫描用的清单，不参与 npm 依赖解析：没有 `workspaces`、没有 `workspace:` 协议、没有 `node_modules` 软链接，依赖全部装在根 `node_modules`；
- 想要体验 monorepo 时，可以先挑最小的几步做：加 `pnpm-workspace.yaml` 和 `workspace:*`、把包名改成 `@dsh-mini/xxx`、让构建按包名过滤——这就是 `19` 号文档最后说的升级方向。

一句话总结：**DSH 的 monorepo 是用「包」当插件、当模块边界、当构建单元和发布单元；好处是边界清晰、改动原子化、复用和治理统一，代价是配置和构建复杂度大幅上升。**
