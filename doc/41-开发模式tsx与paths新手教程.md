# 开发模式下 tsx 和 tsconfig paths 在做什么

这条笔记解释一句话：

> 给 tsx 用：开发模式运行源码时，`paths` 能把 `@dsh-mini/xxx` 解析到 `src` 文件。

## 一、先认识 tsx 是什么

Node.js 原生只能直接运行 `.js` 文件，不认识 `.ts` / `.tsx` 里的类型标注和 JSX。

`tsx` 是一个“让 Node 能直接运行 TypeScript 的工具”：

```bash
node --import tsx/esm apps/cli/src/bin.ts web
```

- `--import tsx/esm`：在应用代码执行之前，先加载 tsx；
- 之后 Node 遇到 `.ts` 文件时，tsx 会临时把它转成 JS 再执行（不会生成 `.js` 文件）；
- tsx 还顺手做了一件事：**拦截模块解析**，读取 tsconfig 里的 `paths` 表。

`pnpm run dev` 里的 nodemon 用的就是这条命令（见根目录 `nodemon.json` 的 `exec` 字段）。

## 二、为什么需要 paths 表

源码里写：

```ts
import { createContext } from '@dsh-mini/cordis'
```

或者迷你 Loader 里写：

```ts
import.meta.resolve('@dsh-mini/dsh-client-ui-sidebar')
```

`@dsh-mini/cordis`、`@dsh-mini/dsh-client-ui-sidebar` 都是 **包名**，不是文件路径。
Node 默认只认识一个规则：拿包名去 `node_modules` 里找对应目录，再读那个包的 `package.json` 的 `exports` / `main`。

在本项目里，这样找到的是：

```text
node_modules/@dsh-mini/cordis
  → package.json 的 exports["."]
  → lib/index.js（编译后的产物）
```

但开发模式希望直接运行源码，而不是编译后的 `lib/`；而且 Loader 要解析的插件包（如 `@dsh-mini/dsh-client-ui-sidebar`）并不是 `vendor/cordis` 的依赖，默认 Node 解析根本找不到。

所以需要有张对照表告诉解析器：

```text
@dsh-mini/cordis                          → ./vendor/cordis/src（目录，自动找 index.ts）
@dsh-mini/dsh-client-ui-sidebar          → ./packages/client/ui-sidebar/src（目录，自动找 index.ts）
@dsh-mini/dsh-client-ui-sidebar/client   → 由通配符 @dsh-mini/dsh-client-*/client
                                            映射到 ./packages/client/ui-sidebar/src/client
                                            （目录，自动找 index.tsx）
```

这张表就是 `tsconfig.base.json` 里的 `paths`。注意每个包只写一条根别名，浏览器 `/client` 子路径统一由通配符 `@dsh-mini/dsh-client-*/client` 映射到 `./packages/client/*/src/client`（和 DSH 的 `@deepseek-ai/dsh-client-*/client` 一致），所以 `ui-sidebar` 在 `paths` 里只有一行，不会为每个包重复写 `/client`。

## 三、连起来看整个流程

### 开发模式 `pnpm run dev`

```text
pnpm run dev
  → tsx scripts/dev.ts
  → nodemon 执行：node --import tsx/esm apps/cli/src/bin.ts web
      → tsx 先加载
      → 读到 tsconfig.json（根目录）
          → 它 extends tsconfig.base.json，所以拿到 paths 表
      → 执行 bin.ts / profile-boot.ts 里的 import：
          import '@dsh-mini/cordis'
          tsx 查 paths → ./vendor/cordis/src/index.ts
          tsx 现场转成 JS 交给 Node 执行
      → Loader 启动，执行 import.meta.resolve('@dsh-mini/dsh-client-ui-sidebar')
          tsx 查 paths → ./packages/client/ui-sidebar/src/index.ts
      → 每个插件都直接加载 src 源码，改了源码 nodemon 重启后立刻生效
```

要点：

- `paths` 只影响“包名对应到哪个文件”；
- 真正让 Node 能读 `.ts` 文件、并应用 `paths` 的是 **tsx**（通过 `--import tsx/esm` 加载）；
- tsx 只转换语法，**不做类型检查**（类型检查由 `pnpm run typecheck` 的 tsc 负责）。

### 生产模式 `pnpm start`

```text
pnpm run build 先产出各包的 lib/*.js
node apps/cli/lib/bin.js --profile web
  → 不经过 tsx，Node 不读 tsconfig 的 paths
  → 代码里的 import '@dsh-mini/cordis' 由 Node 按 node_modules 规则找到
     node_modules 里的 workspace 链接 → vendor/cordis/lib/index.js
  → Loader 用 createRequire(bundles/web-app/package.json).resolve(包名)
     同样按 node_modules 规则找到各插件包的 lib/index.js
```

## 四、为什么根 tsconfig.json 要 extends tsconfig.base.json？

根目录的 `tsconfig.json` 是给 `tsc -b` 用的 Solution 文件（`files: []`），但它同时写了：

```jsonc
"extends": "./tsconfig.base.json"
```

因为 tsx / 编辑器这类工具会从根目录的 `tsconfig.json` 读取配置；通过 `extends` 把
`tsconfig.base.json` 里的 `paths` 继承过来，它们才能拿到这张映射表。
`files: []` 只表示 tsc 不在这里检查源码，不影响 tsx 读取 paths。

## 五、一句话总结

- **tsx**：开发模式下让 Node 直接运行 `.ts` 源码，并按 tsconfig 的 `paths` 解析包名；
- **paths**：一张“包名 → 本仓库源码文件”的对照表，让 `@dsh-mini/xxx` 在开发时直接指向 `src`；
- **生产模式**：不用 tsx，也不读 paths，Node 按 `node_modules` 链接找到编译后的 `lib/*.js`。
