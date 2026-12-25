# 19 - 单仓多包对比：DSH 与 dsh-mini

> 注：本文写于 mini 目录对齐之前。mini 现在已经按 DSH 的包目录布局整理，当前目录结构见 `20-第11批-对齐DSH目录与文件名.md`。

## 一句话区别

**「单仓多包」指的是：一个 Git 仓库里放着很多个 npm 包（每个包都有自己的 package.json），它们靠 pnpm workspace 互相链接，并各自独立构建、独立发布。**

DSH 是这种做法；dsh-mini 是**单仓单包**：整个项目只有根目录一个 `package.json`，`src/plugins/` 下的每个插件只是一个普通文件夹，而不是一个 npm 包。

---

## 一、DSH 具体是什么样

### 1. 仓库结构

```
deepseek-harness/
├─ package.json          ← 根包：private，只提供公共脚本和依赖，不发布
├─ pnpm-workspace.yaml   ← 告诉 pnpm：这些目录下的文件夹都是「包」
├─ tsconfig.json         ← 只是个「总目录」，用 references 指向 host/client 两套配置
├─ tsdown.config.ts      ← 根构建配置，用 workspace 一次构建所有包
├─ packages/
│  ├─ host/webserver/    ← 一个包：@deepseek-ai/dsh-host-webserver
│  ├─ client/hmr/        ← 一个包：@deepseek-ai/dsh-client-hmr
│  ├─ client/modules/    ← 一个包：@deepseek-ai/dsh-client-modules
│  └─ ... 数百个包
├─ apps/                 ← cli、desktop 等产品入口，也是包
├─ vendor/               ← cordis 等内置的第三方库，也是包
└─ website/              ← 网站，也是包
```

在 `packages/*/*/package.json` 下统计到约 446 个 `package.json`，也就是数百个目录各自都是一个独立的 npm 包。

### 2. 每个包都有自己的 `package.json`

以 `packages/client/hmr/package.json` 为例：

```json
{
  "name": "@deepseek-ai/dsh-client-hmr",
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/types/index.d.ts",
  "exports": {
    ".":        { "default": "./lib/index.js" },     // Node 端入口
    "./client": { "default": "./lib/client.js" },     // 浏览器端入口
    "./src/*":  "./src/*"
  },
  "dsh": {
    "client": {
      "platform": "web",
      "inject": ["@deepseek-ai/dsh-client-modules"]
    }
  },
  "dependencies": {
    "@deepseek-ai/dsh-deque": "workspace:*",
    "@deepseek-ai/schemastery": "workspace:~"
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": "workspace:~"
  }
}
```

这里一份 `package.json` 同时承担两种作用：既是 **npm 包清单**（name / exports / dependencies），又是 **插件清单**（`dsh.client` 那段）。

### 3. 包之间通过包名互相引用，不通过相对路径引用

在 `packages/client/hmr/src/plugin-events.ts` 里写的是：

```ts
import type { Context } from '@deepseek-ai/cordis'
import { Deque } from '@deepseek-ai/dsh-deque'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { WebBootGraph } from '@deepseek-ai/dsh-client-modules/types'
```

pnpm 依靠 `pnpm-workspace.yaml` 中的 `packages/*/*` 和 `workspace:*`，在 `node_modules` 里建立软链接，把 `@deepseek-ai/dsh-deque` 指向另一个目录 `packages/util/deque`。这样：

- 一个包只需要在 `package.json` 里声明依赖，就能 import 另一个包
- 不需要写 `../../util/deque/src/index.ts` 这种相对路径
- 发布到 npm 时，`workspace:*` 会被替换成实际版本号

### 4. 每个包有自己的 tsconfig 和构建配置

- 根 `tsconfig.json` 只是 `files: []` + `references`，分别指向 `tsconfig.host.json` 和 `tsconfig.client.json`，自己不编译任何文件。
- 每个包目录里都有自己的 `tsconfig.json`、`tsconfig.client.json`、`tsconfig.host.json` 和 `tsdown.config.ts`。
- 根 `tsdown.config.ts` 用 `workspace: [...]` 一次驱动所有包的构建；浏览器端入口再由各包自己的 tsdown 配置（或根配置的 client 那一轮）输出。
- 根 `package.json` 的脚本再通过 `pnpm --filter <包名> run <脚本>` 或 `tsx scripts/build.ts` 来编排整个仓库的构建。

### 5. 浏览器端如何找到插件的 `lib/client.js`

DSH 的 host-modules 扫描依赖包 `package.json` 里的 `dsh.client` 字段，再按 `exports["./client"]` 找到该包输出的 `lib/client.js`，交给 webserver 返回。也就是说，**包名 ↔ 产物路径**由 `exports` 做映射。

---

## 二、dsh-mini 具体是什么样

```
dsh-mini/
├─ package.json        ← 唯一的 package.json，name: "dsh-mini"，private
├─ tsconfig.json       ← 唯一一份，include 了 web / plugins / shared 所有 .ts .tsx
├─ tsdown.config.ts    ← 唯一一份，扫描 src/plugins 给每个插件各生成一个构建任务
├─ vite.config.js
└─ src/
   ├─ plugins/
   │  ├─ host-hmr/
   │  │  ├─ plugin.json   ← 只是个插件清单，不是 npm 包清单
   │  │  ├─ host.mjs
   │  │  ├─ client.ts
   │  │  └─ lib/client.js ← 构建产物
   │  ├─ ui-layout/
   │  │  ├─ plugin.json
   │  │  ├─ client.tsx
   │  │  └─ lib/client.js
   │  └─ ...
   ├─ shared/           ← 公共代码 context.js / slots.js / plugin-types.ts
   ├─ host/             ← Host 端 main.mjs 和三个 host 插件
   └─ web/              ← 浏览器外壳 boot.ts
```

具体特点：

1. **只有一个 npm 包**：根 `package.json`，没有 `workspaces` 字段，也没有 `pnpm-workspace.yaml`。
2. **`src/plugins/*` 只是普通目录，不是 npm 包**：
   - 没有 `package.json`，只有 `plugin.json`
   - 没有自己的 `node_modules`
   - 没有 `exports`、`main`、`types`
   - `plugin.json` 只是给扫描用的数据：

     ```json
     { "name": "ui-layout", "dsh": { "client": { "platform": "web", "entry": "lib/client.js" } } }
     ```

3. **插件之间不能互相用包名 import**：只能用相对路径 `../../shared/plugin-types.js`，或浏览器运行时地址 `/shared/slots.js`、`/assets/react.js`。后者在 tsdown 里配置了 `neverBundle`，当成外部地址。
4. **类型检查只有一份配置**：根 `tsconfig.json` 一次性 include 了 `src/web/**/*.ts`、`src/plugins/**/*.ts(x)`、`src/shared/**/*.ts`。
5. **构建只有一份配置**：根 `tsdown.config.ts` 扫描 `src/plugins`，给每个有 `client.ts` / `client.tsx` 的目录生成一份配置，统一输出到 `lib/client.js`。
6. **浏览器端如何找到插件**：host-modules 扫描 `src/plugins/*/plugin.json`，直接读 `dsh.client.entry` 指出的相对路径。

---

## 三、对照表

| 对比项 | DSH | dsh-mini |
|---|---|---|
| 根 `package.json` | 存在，`private: true`，只做编排 | 存在，并且是**唯一**的包 |
| 工作区声明 | `pnpm-workspace.yaml` + `workspaces` | 无 |
| 一个「插件」是什么 | 一个完整的 npm 包（`packages/host/webserver`） | 一个普通文件夹（`src/plugins/ui-layout`） |
| 插件清单文件 | `package.json` 的 `dsh` 字段 + `exports` | `plugin.json` |
| 插件名 | `@deepseek-ai/dsh-client-hmr` | `"host-hmr"`（只是一个字符串名） |
| 插件互相依赖 | 用包名 import，`workspace:*` 软链接解析 | 不能用包名，只有相对路径或 `/shared/...` |
| 依赖管理 | 每个包自己的 `node_modules`（pnpm 软链） | 全部装在根 `node_modules` |
| TypeScript 配置 | 根为 solution，每个包各自一份 tsconfig | 全仓库一份 `tsconfig.json` |
| 构建 | 根 tsdown 用 workspace 驱动各包，各包也可以有自己的 tsdown 配置 | 根 tsdown 扫描目录，为每个插件生成一个配置 |
| 浏览器入口定位 | 包 `exports["./client"]` → `lib/client.js` | `plugin.json` 的 `dsh.client.entry` → `lib/client.js` |
| 能否独立发布到 npm | 能，每个包有 name/version/exports/files | 不能，整个项目 private |

---

## 四、为什么 mini 这样设计，以及这样理解 DSH

DSH 之所以拆成多包，是因为它要做的事比较多：

- 不同模块（sandbox、llm、mcp、terminal、ui-chat……）由不同的人和周期维护，有独立版本和独立发布需求
- 包边界清楚：一个包只能 import 它声明过的依赖，依赖关系是写在 `package.json` 里的
- 可以只重编某个包：`pnpm --filter @deepseek-ai/dsh-client-hmr run bundle`
- 代价是：需要 pnpm workspace、tsconfig project references、构建编排，而且每个包有十几个配置文件

mini 是为了学习核心机制而写的，所以把所有「包管理」的复杂度都去掉了，只保留最关键的运行时机制：**plugin.json 清单 + host-modules 扫描 + webserver 返回 + boot.ts 动态 import + 槽位渲染**。因此 mini 里的一个插件文件夹，相当于 DSH 里一个 package 的**简化版**：同样的双半边结构（host.mjs + client.ts），只是不需要再套一层 npm 包。

以后如果想让 mini 也变成多包，大致是三步：加 `pnpm-workspace.yaml`、把每个插件的名字写成 `@dsh-mini/xxx` 并加一份带 `exports` 和 `dsh` 字段的 `package.json`、让 tsdown 用 `workspace` 模式接管构建。这只是一个可选方向，目前不急。
