# pnpm workspace 协议新手教程

这份笔记解释 dsh-mini 和 DSH 的 `package.json` 里经常出现的：

```json
"@dsh-mini/dsh-client-ui-slots": "workspace:*"
"@dsh-mini/cordis": "workspace:~"
```

`workspace:` 开头的东西叫 **pnpm 的 workspace 协议（workspace protocol）**。它只在 pnpm 的 monorepo（workspace）里使用，不是 npm registry 上的版本号写法。

## 一句话结论

| 写法 | 本地开发时（pnpm install） | 发布/打包到 npm 时（pnpm pack / publish） |
| --- | --- | --- |
| `workspace:*` | 链接到 workspace 里的那个包 | 改写成**精确版本**，例如 `"0.1.0"` |
| `workspace:~` | 链接到 workspace 里的那个包 | 改写成**波浪范围**，例如 `"~0.1.0"` |
| `workspace:^` | 链接到 workspace 里的那个包 | 改写成**插入符范围**，例如 `"^0.1.0"` |
| `workspace:^1.2.3` | 只有本地包版本满足 `^1.2.3` 才链接 | 原样保留为 `"^1.2.3"` |

本地开发时，这几种写法**效果一样**：都指向本仓库里的包，不会去 npm 下载。真正的区别只在**打包/发布时怎么写进发布包的 package.json**。

## 1. 为什么需要 workspace 协议？

假设 monorepo 里有两个包：

- `packages/client/ui-sidebar`（包名 `@dsh-mini/dsh-client-ui-sidebar`）
- `packages/client/ui-slots`（包名 `@dsh-mini/dsh-client-ui-slots`）

`ui-sidebar` 要使用 `ui-slots` 的类型或代码。如果没有 workspace 协议，常见办法有：

1. 先发布 `ui-slots` 到 npm，再在 `ui-sidebar` 里写 `"@dsh-mini/dsh-client-ui-slots": "0.1.0"`；
   - 问题：本地改了 `ui-slots`，`ui-sidebar` 不会马上用到新代码，得反复发版。
2. 写 `"file:../ui-slots"`；
   - 问题：发布时 `file:` 地址对外部使用者没意义，npm 上装不到。
3. 手动 `pnpm link`；
   - 问题：每个人都要手动操作，容易忘，CI 上也不好复现。

workspace 协议把「本地链接」和「发布后的正常版本范围」合在一行里：

- 本地：pnpm 知道它在同一个 workspace，直接链接本仓库的包，改代码立即生效；
- 发布：pnpm 自动把 `workspace:*` / `workspace:~` 改写成普通 semver 版本号，外部用户能正常 `npm install`。

## 2. 先在 pnpm-workspace.yaml 里声明哪些目录是 workspace 包

mini 的 [pnpm-workspace.yaml](../pnpm-workspace.yaml)：

```yaml
packages:
  - packages/*/*
  - apps/*
  - vendor/*
  - bundles/*
```

意思是这些目录下的每个文件夹都算一个 workspace 包。pnpm 会读取它们的 `package.json`，建立「包名 ↔ 目录」的对应关系。

只有被这里匹配到的包，才能用 `workspace:` 协议互相引用。DSH 的 `pnpm-workspace.yaml` 也是同样思路，只是成员更多（包括 `vendor/im/*`、`native` 等）。

## 3. mini 里的真实例子

看 [packages/client/ui-sidebar/package.json](../packages/client/ui-sidebar/package.json)（省略了和本节无关的字段）：

```json
{
  "name": "@dsh-mini/dsh-client-ui-sidebar",
  "version": "0.1.0",
  "peerDependencies": {
    "@dsh-mini/cordis": "workspace:~"
  },
  "devDependencies": {
    "@dsh-mini/cordis": "workspace:~",
    "@dsh-mini/dsh-client-ui-slots": "workspace:*",
    "@dsh-mini/dsh-client-ui-react": "workspace:*",
    "@dsh-mini/dsh-client-ui-layout": "workspace:*"
  }
}
```

- `@dsh-mini/cordis` 写在 `peerDependencies` 和 `devDependencies` 里，用 `workspace:~`；
- 其他 `@dsh-mini/dsh-*` 包写在 `devDependencies` 里，用 `workspace:*`；
- 在源码里可以 `import type { SlotsService } from '@dsh-mini/dsh-client-ui-slots/client'`，pnpm 会把 `node_modules` 里这个包名链接到 `packages/client/ui-slots`。

再看 [bundles/web-app/package.json](../bundles/web-app/package.json)：

```json
{
  "dependencies": {
    "@dsh-mini/dsh-host-webserver": "workspace:*",
    "@dsh-mini/dsh-client-modules": "workspace:*",
    "@dsh-mini/dsh-client-ui-layout": "workspace:*"
  }
}
```

这些包都用 `workspace:*`。迷你 Loader 在产物模式下从 `bundles/web-app/package.json` 出发解析插件包，实际解析到的就是这些链接到本仓库的包（详见根 [README.md](../README.md) 的「新手对照」）。

## 4. 本地 `pnpm install` 到底做了什么？

运行 `pnpm install` 时：

1. pnpm 读取 `pnpm-workspace.yaml`，找出所有 workspace 包；
2. 读取每个包的 `package.json`，遇到 `workspace:*`、`workspace:~` 这类依赖：
   - 按包名在 workspace 里找到对应的包目录；
   - 在依赖方的 `node_modules` 里创建**符号链接**（Windows 上是 junction/符号链接），指向那个包目录；
   - 不会去 npm registry 下载这个包；
3. `pnpm-lock.yaml` 里会记录：

   ```yaml
   packages/client/ui-sidebar:
     devDependencies:
       '@dsh-mini/dsh-client-ui-slots':
         specifier: workspace:*
         version: link:../ui-slots
   ```

   - `specifier` 是你在 `package.json` 里写的原始写法；
   - `version: link:...` 表示它链接到了哪个相对目录。

4. pnpm 默认使用严格的 `node_modules`：一个包只有在自己的 `package.json` 里声明了某个依赖，才能 `import` 它。如果只靠根 `tsconfig.json` 的 `paths` 在开发时能通过类型检查，但 `package.json` 没写依赖，生产模式下 Node 可能就找不到这个包。新增跨包依赖时不要忘记写进 `package.json`，然后执行 `pnpm install`。

### 怎么自己观察链接？

在项目根目录执行（Windows PowerShell / Git Bash 都可以）：

```bash
# 看 bundles/web-app 的 node_modules 里有哪些 @dsh-mini 包
ls bundles/web-app/node_modules/@dsh-mini

# 看某个包对 @dsh-mini/cordis 的依赖（输出里 link:... 表示它是指向本仓库的链接）
pnpm list @dsh-mini/cordis --filter @dsh-mini/dsh-client-ui-sidebar --depth 0
```

在 `bundles/web-app/node_modules/@dsh-mini/` 下看到的不是从 npm 下载的副本，而是指向 `packages/...` 的链接。

## 5. 打包/发布时会变成什么？

当执行 `pnpm pack` 或 `pnpm publish` 时，pnpm 会生成一份新的 `package.json` 放进 tarball，把 workspace 协议改写成普通版本号：

| 源文件写法 | 打包/发布后的 package.json |
| --- | --- |
| `"pkg": "workspace:*"` | `"pkg": "0.1.0"`（精确版本，等于被依赖包当前的 version） |
| `"pkg": "workspace:~"` | `"pkg": "~0.1.0"` |
| `"pkg": "workspace:^"` | `"pkg": "^0.1.0"` |

所以 workspace 协议只存在于源码的 `package.json` 里，npm 上的包不会包含 `workspace:` 字样。

### 波浪号 `~` 和插入符 `^` 复习

Semver（语义化版本 `主版本.次版本.补丁版本`）里：

- `~1.2.3`：允许 `1.2.x` 的补丁更新（`>=1.2.3 <1.3.0`）；
- `^1.2.3`：允许不改变主版本的更新（`>=1.2.3 <2.0.0`）；
- 对 `0.x` 版本，`^0.1.0` 只允许 `0.1.x`（`>=0.1.0 <0.2.0`）。

例如 `"~0.1.0"` 允许以后用 `0.1.1`、`0.1.2`，但不会自动跨到 `0.2.0`。

## 6. DSH 为什么混用 `workspace:*` 和 `workspace:~`？

DSH 仓库里有两类包，各自有独立的发布节奏：

- **dsh 系列**：`packages/**`、`apps/**`，版本统一（例如全是 `0.3.0-rc.3`），一起发布；
- **vendor 系列**：`vendor/**`（例如 `@deepseek-ai/cordis` 4.2.1），有自己的版本号。

所以：

- dsh 系列内部包互相依赖用 `workspace:*`，发布后变成精确版本 `"0.3.0-rc.3"`，保证同一批发布的包版本完全一致；
- 依赖 vendor 系列的 cordis 用 `workspace:~`，发布后变成 `"~4.2.1"`，允许兼容的 4.2.x 补丁版本，不把 cordis 的版本和 dsh 的版本绑死；
- `peerDependencies` 也用 `workspace:~`，表示宿主提供的 cordis 只要在 `~4.2.1` 范围内即可。

可以用 npm 上的已发布包验证（这里只列出相关字段）：

```bash
npm view @deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.3 devDependencies peerDependencies
```

会看到 cordis 是 `"~4.2.1"`，而 dsh 系列包是精确的 `"0.3.0-rc.3"`。

### mini 的对齐方式

mini 目前所有包版本都是 `0.1.0`（`pnpm run check:versions` 会检查），还没有真正发布到 npm，但已经按 DSH 的分类写法对齐：

- `@dsh-mini/cordis` 是 vendor 包，所有对它的引用都写 `workspace:~`；
- 其他 `@dsh-mini/dsh-*` 是 dsh 系列包，互相引用写 `workspace:*`；
- 如果以后真的发布，`workspace:~` 会变成 `"~0.1.0"`，`workspace:*` 会变成精确的 `"0.1.0"`。

## 7. 常见问题

**Q：改成 `workspace:~` 后本地会不会装到别的版本？**
A：不会。本地开发时 `workspace:*` 和 `workspace:~` 都链接到 workspace 里的同一个包，区别只在打包/发布时转换出来的范围。

**Q：`workspace:*` 是让 pnpm 从 npm 下载最新的包吗？**
A：不是。它明确表示「使用 workspace 里的本地包」，不会访问 npm。而且如果 workspace 里找不到这个名字的包，`pnpm install` 会报错。

**Q：为什么 `package.json` 里不能写注释解释这些？**
A：JSON 不支持注释。所以协议说明写在本文档和项目的 README（如 [packages/README.md](../packages/README.md)、[bundles/web-app/README.md](../bundles/web-app/README.md)）里；`pnpm-workspace.yaml` 支持注释，也在里面写了提示。

**Q：我只改了某个包的版本，为什么 `check:versions` 报错？**
A：mini 和 DSH 都采用统一版本策略：所有 workspace 包共用根 `package.json` 的版本号，一次发布全部升级。版本不一致时，`workspace:*` 发布出来的精确版本也会指向不同版本，容易造成依赖组合错乱。检查脚本见 [scripts/check-versions.ts](../scripts/check-versions.ts)。

**Q：新增一个跨包依赖要做什么？**
A：在依赖方 `package.json` 的对应字段里加一行，例如：

```json
"@dsh-mini/dsh-client-ui-slots": "workspace:*"
```

然后执行 `pnpm install`。如果要在 TypeScript 里按包名直接解析到源码，同时按根 README 的「新增一个插件」步骤在 `tsconfig.json` 的 `paths` 里加映射。

## 8. 动手练习

1. 打开 `packages/client/ui-sidebar/package.json`，找出哪一行用了 `workspace:~`，哪几行用了 `workspace:*`；
2. 打开 `bundles/web-app/package.json`，观察它依赖的所有插件包都是什么写法；
3. 运行 `pnpm install`，然后查看 `bundles/web-app/node_modules/@dsh-mini/` 下的链接；
4. 运行 `pnpm run check:versions`，理解统一版本策略；
5. 想看真实发布结果时，可以运行：

   ```bash
   npm view @deepseek-ai/dsh-client-ui-sidebar@0.3.0-rc.3 peerDependencies --json
   ```

   对照上面第 6 节理解 `workspace:~` 发布后的样子。

## 9. 一句话总结

- **本地开发**：`workspace:*` / `workspace:~` 都是「用本仓库这个包」，pnpm 用链接实现，不下载 npm 包；
- **对外发布**：`workspace:*` 变精确版本，`workspace:~` 变 `~` 兼容范围；dsh 系列内部用精确锁版本，独立版本节奏的 vendor 包（cordis）用 `~`。
