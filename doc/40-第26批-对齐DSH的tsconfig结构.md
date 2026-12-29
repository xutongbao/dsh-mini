# 第 26 批：对齐 DSH 的 tsconfig 结构

这一批把 mini 原来「一个根 `tsconfig.json` + 每个包 `tsconfig.types.json`」的配置，
改成了和 DSH 一样的结构：

- 根 `tsconfig.json` 变成 **Solution 文件**，只负责 `references`；
- 公共编译选项和 `paths` 抽到 `tsconfig.base.json`；
- 浏览器侧公共配置抽到 `tsconfig.base.client.json`；
- 拆出 Host / Client 两个**聚合工程** `tsconfig.host.json`、`tsconfig.client.json`；
- 每个包有自己的 `tsconfig.json` 工程，通过 `references` 声明依赖；
- 双半边包 `client-hmr` 拆成 `tsconfig.host.json` + `tsconfig.client.json`；
- `tsconfig.base.json` 的路径别名按 DSH 的分工：手写区 + `pnpm run gen:tsconfig-paths` 生成的包根别名（浏览器 `/client` 子路径由通配符统一映射）。

## 零、先看命令和文件的关系（小白必读）

可以把每个 `tsconfig.json` 理解成一份「检查说明书」：告诉 `tsc` 检查哪些文件、用什么规则。

### 1. “总入口 / Solution 文件”是什么意思？

- **总入口**：`tsc` 做整仓检查时，第一个打开哪个配置文件，它就是总入口。**它不是程序启动入口**（程序启动入口是 `apps/cli/src/main.ts` → `apps/cli/lib/main.js`）。
- **Solution 文件**：TypeScript 对这种根配置的叫法，特点是 `files: []`（自己没有代码）+ `references`（只列出子配置）。像书的目录页，只负责指路。
- `tsc` 有两种常用跑法：
  - `tsc -p 某配置.json`：按这一份配置检查；
  - `tsc -b 某配置.json`：build 模式，按这份配置**以及它 `references` 的所有配置**一起检查。

### 2. 哪个命令用哪个文件？

| 命令 | 实际执行的 tsc 命令 | 用到的文件 |
| --- | --- | --- |
| `pnpm run typecheck` | `tsc -b tsconfig.json` | 根 `tsconfig.json`（总入口）→ `tsconfig.host.json` + `tsconfig.client.json` → 各包 `tsconfig.json` |
| `pnpm run build:types` | `tsc -b tsconfig.host.json tsconfig.client.json` | 两个聚合入口 → 各包 `tsconfig.json`，生成 `lib/types/*.d.ts` |
| `pnpm run dev` 的类型监听 | `tsc -b tsconfig.host.json tsconfig.client.json --watch --preserveWatchOutput` | 两个聚合入口 → 各包 `tsconfig.json` |
| `pnpm --filter <包名> run build` | 在包目录执行 `tsc -b tsconfig.json && tsdown` | 这个包自己的 `tsconfig.json`（以及它 `references` 的包） |
| `pnpm run gen:tsconfig-paths` / `verify:tsconfig-paths` | `tsx scripts/gen-tsconfig-paths.ts` | 读写 `tsconfig.base.json` 的 `paths` |
| `pnpm run dev` / `tsx` 启动源码 | 不走 `tsc` | 读取根 `tsconfig.json` → `extends` 拿到 `tsconfig.base.json` 的 `paths`，把 `@dsh-mini/*` 解析到 `src` |

### 3. tsc 和 tsdown 是什么关系？

它们是两份工作，不是同一个工具：

| | tsc（TypeScript 编译器） | tsdown（打包工具） |
| --- | --- | --- |
| 读取的配置文件 | `tsconfig.json` / `tsconfig.*.json` | `tsdown.config.ts`（各包的 `tsdown.config.ts` 调用 preset） |
| 干的事 | 类型检查，生成 `lib/types/*.d.ts` 类型声明 | 把 `.ts` / `.tsx` 转成 `lib/client.js`、`lib/index.js` 等运行用 JS |
| 会不会检查类型 | 会，类型写错会报错 | 不会，只转换语法（JSX、TS 类型会被删掉） |
| 对应命令 | `pnpm run typecheck`、`pnpm run build:types`、`pnpm run dev` 的类型监听 | `pnpm run build:plugins`、`pnpm run build:host`、`pnpm --filter <包> run build` 里的 tsdown 部分 |

所以：

- `tsconfig.json` 只是 tsc 的配置说明书，本身不会执行；
- `pnpm run typecheck` 跑的是 tsc，只做类型检查；
- `pnpm run build:types` 跑的是 tsc，生成 `.d.ts`；
- tsdown 负责生成真正运行的 JS，它不替代类型检查；类型错误要在 `pnpm run typecheck` 里发现。

可以类比普通 webpack 项目：webpack + loader 负责打包，另外单独跑 `tsc --noEmit` 做类型检查。这里把“打包”换成了 tsdown。

### 4. 常用词小抄

| 词 | 一句话解释 |
| --- | --- |
| `extends` | 复制另一份配置里的设置（例如继承 `tsconfig.base.json`），不是去检查另一个工程 |
| `references` | 告诉 `tsc`“还要去检查这个配置/这个包”；`path` 写目录会自动找该目录的 `tsconfig.json` |
| `include` / `files` | 这个配置自己要检查哪些文件；`files: []` 表示自己一个文件都不检查 |
| `compilerOptions` | 检查规则和输出设置（JS 版本、严格模式、输出目录等） |
| `paths` | 包名 → 源码文件的对照表；只有 TypeScript/tsx 会看，Node 运行时不看 |
| `noEmit` | 只检查，不生成文件 |
| `rootDir` / `outDir` | 源码目录 / 输出目录 |
| `emitDeclarationOnly` | 只生成 `.d.ts` 类型声明，不生成 JS |
| `composite` | 允许被别的配置通过 `references` 引用 |
| `incremental` / `tsBuildInfoFile` | 记录上次检查进度，下次只检查改过的文件 |

## 一、先理解 DSH 为什么要这么拆

### 1. 普通 SPA 的 tsconfig

普通 SPA 通常只有一个 `tsconfig.json`：

```jsonc
{
  "include": ["src"],
  "compilerOptions": { "jsx": "react-jsx", "paths": { "@/*": ["./src/*"] } }
}
```

一个 `src` 目录对应一个 TypeScript program，简单直接。

### 2. DSH 为什么不用一个大 program

DSH 是 monorepo，有上百个包；而且同一个包可能同时有 Host（Node）和 Client（浏览器）代码。
如果全部塞进一个 program，会有几个问题：

1. **类型环境混在一起**：Host 可以用 Node 类型（`fs`、`process`），浏览器不能用 Node，只能用 DOM；放在一起容易写出「浏览器代码误用 Node API」却检查通过的情况；
2. **服务类型增强会冲突**：DSH 的 Host 和 Client 两边都会给 Cordis 的 `Context` 做模块增强，部分服务名相同但类型不同（例如 `sessions`、`loader`）；放进同一个 program，声明会合并冲突；
3. **编译边界不清**：很难知道 A 包有没有漏声明对 B 包的依赖；
4. **改一个文件重编全部**：大项目检查很慢。

DSH 的解决办法是 **TypeScript Project References（项目引用）**：

- 每个包是一个独立工程，`tsconfig.json` 只 `include` 自己的 `src`，并通过 `references` 列出依赖的包；
- 根目录用两个**聚合工程**按 Host / Client 分组：`tsconfig.host.json`、`tsconfig.client.json`；
- 最外层根 `tsconfig.json` 只作为 Solution（总目录），不包含文件，只引用两个聚合工程；
- `paths` 仍然保留在 `tsconfig.base.json`，负责把包名解析到源码；真正的编译边界由 Project References 决定。

## 二、mini 改成了什么样

### 文件结构

```text
.
├── tsconfig.json             # Solution：files: []，只 references 两个聚合工程
├── tsconfig.base.json        # 公共 compilerOptions + paths（含生成区域标记）
├── tsconfig.base.client.json # 浏览器侧公共配置（DOM、JSX，不带 Node 全局类型）
├── tsconfig.host.json        # Host 侧聚合工程（构建脚本 + Host 包工程 references）
├── tsconfig.client.json      # 浏览器侧聚合工程（浏览器包工程 references）
├── scripts/
│   └── gen-tsconfig-paths.ts # 生成 tsconfig.base.json 里的标准路径别名
├── apps/cli/tsconfig.json    # 每个包自己的工程配置
├── packages/boot/app-boot/tsconfig.json
├── packages/client/hmr/
│   ├── tsconfig.json         # 双半边包的 solution
│   ├── tsconfig.host.json    # Host 半边工程
│   └── tsconfig.client.json  # 浏览器半边工程
├── packages/client/ui-*/tsconfig.json
├── packages/client/modules/tsconfig.json
├── packages/client/web/tsconfig.json
├── packages/host/webserver/tsconfig.json
└── vendor/cordis/tsconfig.json
```

原来的 `tsconfig.types.json` 全部删除，包的 `build` 脚本改成 `tsc -b tsconfig.json`。

### 1. 根 `tsconfig.json`：Solution

[tsconfig.json](../tsconfig.json) 只做两件事：

```jsonc
{
  "extends": "./tsconfig.base.json",
  "files": [],
  "references": [
    { "path": "./tsconfig.host.json" },
    { "path": "./tsconfig.client.json" }
  ]
}
```

- `files: []`：自己不包含任何源码，避免把 Host/Client 合并成一个大 program；
- `references`：指向 Host / Client 两个聚合工程；
- `extends: ./tsconfig.base.json`：让 tsx、编辑器（get-tsconfig）通过根 `tsconfig.json` 读到 `paths`（tsx 启动源码时靠它把 `@dsh-mini/*` 解析到 `src/index.ts`）；同时不会带入任何文件。

### 2. `tsconfig.base.json`：公共选项 + paths

[tsconfig.base.json](../tsconfig.base.json) 是所有配置的父配置：

- 公共编译选项：`target`、`module`、`moduleResolution: bundler`、`allowImportingTsExtensions`、`strict`、`composite`、`declaration`、`incremental` 等；
- `types: ["node"]`：默认 Node 类型（Host / 脚本 / 构建配置需要）；
- `paths`：把 `@dsh-mini/*` 包名映射到本仓库的 `src/*.ts`。

文件里没有 `include` / `files`，因此 extends 它的每个工程仍然只检查自己的文件。

### 3. `tsconfig.base.client.json`：浏览器侧公共配置

[tsconfig.base.client.json](../tsconfig.base.client.json) 在 base 基础上覆盖浏览器侧的配置：

```jsonc
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": []
  }
}
```

- `jsx: react-jsx`：按 React 自动 JSX 运行时检查 JSX 类型（对应 DSH）；实际运行时仍是 tsdown 按经典 `React.createElement` 转换，两者互不影响；
- `lib` 加 DOM：浏览器代码可以使用 `window`、`document`、`HTMLElement`；
- `types: []`：不自动加载 `@types/node`，防止浏览器代码误用 Node API；
- React 类型通过源码里的 `import type ... from 'react'` 按模块加载，不依赖全局 types。

### 4. 两个聚合工程

#### `tsconfig.host.json`

```jsonc
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": { "noEmit": true },
  "include": [
    "tsdown.config.ts",
    "apps/*/tsdown.config.ts",
    "apps/web/vite.config.ts",
    "packages/*/*/tsdown.config.ts",
    "vendor/cordis/tsdown.config.ts",
    "scripts/**/*.ts"
  ],
  "references": [
    { "path": "./vendor/cordis" },
    { "path": "./packages/boot/app-boot" },
    { "path": "./packages/host/webserver" },
    { "path": "./packages/client/modules" },
    { "path": "./packages/client/hmr/tsconfig.host.json" },
    { "path": "./apps/cli" }
  ]
}
```

- `noEmit: true`：聚合工程自己不生成文件；
- `include`：放不属于包 `src` 的脚本和构建配置文件；
- `references`：Host 侧的包工程；`client-hmr` 引用它的 `tsconfig.host.json`。

#### `tsconfig.client.json`

```jsonc
{
  "extends": "./tsconfig.base.client.json",
  "compilerOptions": { "noEmit": true },
  "references": [
    { "path": "./packages/client/ui-react" },
    { "path": "./packages/client/ui-slots" },
    { "path": "./packages/client/ui-renderer" },
    { "path": "./packages/client/ui-layout" },
    { "path": "./packages/client/ui-sidebar" },
    { "path": "./packages/client/ui-demo-panel" },
    { "path": "./packages/client/ui-demo-a-panel" },
    { "path": "./packages/client/ui-plugin-manager" },
    { "path": "./packages/client/web" },
    { "path": "./packages/client/hmr/tsconfig.client.json" },
    { "path": "./vendor/cordis" }
  ]
}
```

mini 没有测试/benchmark 文件要额外 include，所以这里只通过 `references` 检查浏览器包。
对应 DSH 的 `tsconfig.client.json` 还 include 了 client 侧测试、benchmark 和 `scripts/` 下的客户端脚本。

### 5. 每个包的 `tsconfig.json`

以 [packages/client/ui-sidebar/tsconfig.json](../packages/client/ui-sidebar/tsconfig.json) 为例：

```jsonc
{
  "extends": "../../../tsconfig.base.client.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "lib/types",
    "emitDeclarationOnly": true,
    "tsBuildInfoFile": "lib/tsconfig.tsbuildinfo"
  },
  "include": ["src"],
  "references": [
    { "path": "../../../vendor/cordis" },
    { "path": "../ui-slots" },
    { "path": "../ui-layout" },
    { "path": "../ui-react" }
  ]
}
```

- `extends` 决定这个包属于 Host 还是浏览器类型环境；
- `include: ["src"]` 只检查自己的源码；
- `outDir: "lib/types"`、`emitDeclarationOnly: true` 生成 `.d.ts`（JS 仍由 tsdown 从 `src` 打包）；
- `references` 列出它 `import type` 或运行时依赖的包，保证编译顺序和依赖边界。

Host 侧包（`apps/cli`、`packages/boot/app-boot`、`packages/host/webserver`、`packages/client/modules`、`vendor/cordis`）继承 `tsconfig.base.json`；浏览器侧包继承 `tsconfig.base.client.json`。

### 6. 双半边包 `client-hmr` 的拆分

`packages/client/hmr` 同时有 Host 半边（`src/index.ts`，用 `node:fs`、`node:http`）和浏览器半边（`src/client/index.ts`，用浏览器环境）：

- `tsconfig.host.json`：继承 `tsconfig.base.json`，`include: ["src/index.ts"]`，引用 `vendor/cordis`；
- `tsconfig.client.json`：继承 `tsconfig.base.client.json`，`include: ["src/client"]`，引用 `vendor/cordis` 和 `../web`；
- `tsconfig.json`：solution，`files: []`，只引用上面两个。

这和 DSH 的 `packages/client/hmr/tsconfig.host.json` / `tsconfig.client.json` 做法一致。

## 三、常用命令的流程

| 命令 | 实际发生的事 |
| --- | --- |
| `pnpm run typecheck` | `tsc -b tsconfig.json` → 根 solution → 两个聚合工程 → 各包工程；按 references 顺序检查并生成声明/增量缓存 |
| `pnpm run build:types` | `tsc -b tsconfig.host.json tsconfig.client.json` → 生成所有包的 `lib/types/**/*.d.ts` |
| `pnpm --filter <包> run build` | 在该包目录执行 `tsc -b tsconfig.json && tsdown`，只处理这个包和它 references 的包 |
| `pnpm run dev` 的类型监听 | `tsc -b tsconfig.host.json tsconfig.client.json --watch --preserveWatchOutput`，源码变化时增量重建 |
| `pnpm run build:plugins` / `build:host` | tsdown 按 `tsdown.config.ts` 的 workspace 模式构建 JS，和 tsconfig 项目引用互不依赖 |

## 四、paths 自动生成

### 为什么还要 paths？

TypeScript 的 Project References 管的是「编译边界和构建顺序」，但源码里写

```ts
import type {} from '@dsh-mini/dsh-client-ui-slots/client'
```

时，TypeScript 和 tsx 仍然需要知道 `@dsh-mini/dsh-client-ui-slots/client` 对应磁盘上哪个文件。
这个「模块说明符 → 源码文件」的映射就是 `tsconfig.base.json` 的 `paths`。

DSH 的注释里也说明了这两者的分工：

> Source-level resolution for every repo-local graph. Project references, not declaration path aliases, keep each package/vendor source compiled under its own tsconfig boundary.

### 生成规则（和 DSH 一致）

DSH 的 `paths` 表采用“手写区 + 生成区”的分工（mini 已经按同样方式对齐）：

1. **每个包的根入口只有一条，目标是 `src` 目录**（TypeScript / tsx 会自动找目录里的 `index.ts` / `index.tsx`）：
   - `"@dsh-mini/dsh-client-ui-sidebar": ["./packages/client/ui-sidebar/src"]`
   - `"@dsh-mini/cordis": ["./vendor/cordis/src"]`
2. **浏览器 `/client` 子路径用一条通配符统一映射**（对应 DSH 的 `@deepseek-ai/dsh-client-*/client`）：
   - `"@dsh-mini/dsh-client-*/client": ["./packages/client/*/src/client"]`
   - 因此 `@dsh-mini/dsh-client-ui-sidebar/client` 不需要单独写一行，`ui-sidebar` 在 `paths` 里也就只有一条根别名。
3. **其他特殊子路径手写**：`@dsh-mini/cordis/loader` → `./vendor/cordis/src/loader.ts`，`@dsh-mini/dsh-client-web/services` → `./packages/client/web/src/services.ts`。

[scripts/gen-tsconfig-paths.ts](../scripts/gen-tsconfig-paths.ts) 只生成第 1 类里的“标准包名”：

- 只扫描 `packages/*/*`（不扫描 `vendor/` 和 `apps/`）；
- 只生成包名恰好等于 `@dsh-mini/dsh-<目录名>` 的包根别名（mini 目前只有 `@dsh-mini/dsh-app-boot`）；
- 包名带 `client-` / `host-` 等前缀的包（如 `@dsh-mini/dsh-client-ui-sidebar`）和 `vendor/cordis` 一样，根别名手写在 `tsconfig.base.json` 里；
- 如果新包漏写了根别名，`verify:tsconfig-paths` 会报错（对应 DSH 的 `uncoveredPackages` 检查），避免 TypeScript 悄悄回退到 `node_modules` 里的 `lib/` 产物。

生成结果写在 `tsconfig.base.json` 的 `// BEGIN generated package aliases` 和 `// END generated package aliases` 之间；手写区（包根别名、通配符、特殊子路径）在标记区域外，生成器不会覆盖它们。

```bash
pnpm run gen:tsconfig-paths     # 重新生成
pnpm run verify:tsconfig-paths  # 只检查，不写文件（过期或漏包时退出码 1）
```

对应 DSH 的 `gen-tsconfig-paths` / `verify-tsconfig-paths` 脚本。

## 五、新增包时要改哪些地方

假设复制 `packages/client/ui-demo-panel` 为 `packages/client/ui-my-panel`：

1. 改 `package.json` 的 `name`；
2. 新包目录里已有 `tsconfig.json`（模板已写好 `extends`、`include`、`references`）；如果它依赖了新的包，补到 `references`；
3. 在 `tsconfig.client.json` 的 `references` 加上 `{ "path": "./packages/client/ui-my-panel" }`（Host 侧新包则加到 `tsconfig.host.json`）；
4. 在 `tsconfig.base.json` 的 `paths` 手写区加一条根别名 `"@dsh-mini/dsh-client-ui-my-panel": ["./packages/client/ui-my-panel/src"]`（包名带 `client-` 前缀，生成器不能由目录名推导；标准包名 `@dsh-mini/dsh-<目录名>` 才由 `pnpm run gen:tsconfig-paths` 自动生成）。`/client` 子路径已被通配符 `@dsh-mini/dsh-client-*/client` 覆盖，不需要单独写；运行 `pnpm run verify:tsconfig-paths` 可以检查有没有漏写根别名；
5. 如果它有特殊子路径导出（像 `@dsh-mini/cordis/loader`），再手写到 `tsconfig.base.json` 的标记区域外。

## 六、和 DSH 还保留的差别

- DSH 的包工程由 tsc 产出 `lib/types/*.js`，再交给 tsdown 从 JS 打包；mini 的包工程用 `emitDeclarationOnly: true` 只产出 `.d.ts`，tsdown 仍直接从 `src/*.ts` 打包。
- DSH 的 `tsconfig.client.json` / `tsconfig.host.json` 还 include 大量测试、benchmark、构建脚本；mini 还没有测试体系，所以 aggregates 里的 include 主要是根配置和 `scripts/`。
- DSH 有 `scripts/project-reference-faces.ts` 校验 Host/Client 引用不能串面；mini 目前靠人工维护，后续如果需要可以补类似校验。
- DSH 的 `paths` 手写区还包含 `@deepseek-ai/dsh-desktop-publisher/*` 等更复杂的子路径规则；mini 只保留了自己实际用到的 `vendor` 包、带 `client-`/`host-` 前缀的包根别名、`/client` 通配符和两个特殊子路径，但分工方式与 DSH 一致（生成区只生成能由目录名推导的标准包根别名，其余手写）。

## 七、验证

```bash
pnpm run typecheck
pnpm run build:types
pnpm run verify:tsconfig-paths
pnpm run build
```

另外可以故意在某个浏览器包里写 `import { readFileSync } from 'node:fs'`，运行 `pnpm run typecheck` 会报错——这说明 Client 工程已经不再带上 Node 全局类型，Host / Client 的边界真正生效了。
