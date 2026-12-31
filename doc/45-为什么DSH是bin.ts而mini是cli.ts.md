# 为什么 DSH 是 `bin.ts`，而 mini 是 `cli.ts`

结论先说：**文件名本身不是架构规定，取决于这个文件在包里扮演什么角色。**
DSH 的 `bin.ts` 是「发布到 npm 后的可执行命令入口」，mini 的 `cli.ts` 只是「仓库里用 pnpm 脚本临时启动的命令行脚本」，两者职责不同，所以名字不同。

## 一、DSH 为什么叫 `bin.ts`

DSH 的 CLI 包 `@deepseek-ai/dsh` 会发布到 npm，它的 `apps/cli/package.json` 里写着：

```json
{
  "name": "@deepseek-ai/dsh",
  "type": "module",
  "bin": {
    "dsh": "lib/bin.js"
  }
}
```

`bin` 字段的意思是：**别人安装这个 npm 包时，npm 会生成一个叫 `dsh` 的命令，指向 `lib/bin.js`。**
这个 `lib/bin.js` 就是从 `src/bin.ts` 构建出来的（见 `apps/cli/tsdown.config.ts`）。
所以 `bin.ts` 这个名字对应的是 Node/npm 世界里的约定：**bin = 可执行命令入口**。

`apps/cli/src/bin.ts` 里有三个关键点：

1. **第一行 Shebang**

   ```ts
   #!/usr/bin/env node
   ```

   告诉操作系统：直接执行这个文件时，用 `node` 来运行它。用户敲 `dsh` 时，npm 生成的命令就相当于直接运行 `lib/bin.js`，需要这行声明。

2. **导出一个可以给别人复用的 `runCli()`**

   ```ts
   export async function runCli(options: RunCliOptions = {}): Promise<void> { ... }
   ```

   桌面端（Desktop）或打包后的启动器可以 import 这个函数来复用同一套命令行逻辑，而不是重新写一遍。

3. **只有被直接执行时才自动运行**

   ```ts
   if (import.meta.main) {
     await runCli()
   }
   ```

   `import.meta.main` 表示「当前文件是不是被直接当作入口运行」。
   如果是被别的文件 import，就只导出函数、不自动执行，避免一 import 就启动整个 CLI。

另外，DSH 的 `bin.ts` 是一个**总调度入口**，根据参数进入不同模式：

- `profile`：加载 profile，启动 Host（默认行为，mini 里对应 `main.ts` 做的事）；
- `plugin`：管理 profile 里的插件（mini 里对应 `cli.ts` + `plugin.ts` 做的事）；
- `dump-config` / `dump-config-schema`：输出配置和 schema；
- `exit`：例如 `--help`、`--version` 直接结束。

参数解析拆在 `args.ts`，各模式实现拆在 `profile-boot.ts`、`plugin.ts` 等文件里，`bin.ts` 只负责「看模式 → 调对应函数」。

## 二、mini 为什么叫 `cli.ts`

mini 是学习用的仓库，根 `package.json` 里写着 `"private": true`，**不会发布到 npm，也没有 `bin` 字段**。
它通过根目录的 pnpm 脚本运行：

```json
{
  "scripts": {
    "dsh": "tsx apps/cli/src/cli.ts"
  }
}
```

也就是说，mini 里的 `pnpm dsh-mini ...` 本质是：

```
tsx apps/cli/src/cli.ts ...
```

具体文件叫什么名字完全由我们自己决定。当前 mini 的 `apps/cli/src/cli.ts` 只做一件事：

- 解析 `plugin` 子命令和 `--profile` 参数；
- 检查参数是否合法；
- 调用 `plugin.ts` 里的 `runPluginCommand()`；
- 用 `process.exitCode = main()` 返回退出码。

因为它不是 npm 可执行文件，所以：

- 不需要 `#!/usr/bin/env node`；
- 不需要处理「被 import 还是被直接执行」（mini 直接把它当入口运行）；
- 不需要兼容桌面端复用。

mini 目前拆成两个入口文件：

| 文件 | 负责什么 | 对应 DSH 的哪部分 |
| --- | --- | --- |
| `apps/cli/src/main.ts` | 加载 profile、创建 Host 和 Loader、启动服务 | `bin.ts` 里的 `profile` 模式 + `profile-boot.ts` |
| `apps/cli/src/cli.ts` | `pnpm dsh-mini plugin ...` 插件管理命令 | `bin.ts` 里的 `plugin` 模式 + `args.ts` |
| `apps/cli/src/plugin.ts` | 转发 pnpm、同步 `dsh.profile.bundles` | 同名 `plugin.ts`（精简版） |

## 三、DSH 和 mini 对照表

| 对比项 | DSH `bin.ts` | mini `cli.ts` |
| --- | --- | --- |
| 包是否发布 npm | 是，有 `"bin": { "dsh": "lib/bin.js" }` | 否，`private: true` |
| 启动方式 | 安装后直接敲 `dsh` | 根目录 `pnpm dsh-mini` → `tsx apps/cli/src/cli.ts` |
| 是否需要 Shebang | 需要 | 不需要 |
| 是否导出函数给外部复用 | 导出 `runCli()` | 没有 |
| 是否区分「直接执行 / 被 import」 | 用 `import.meta.main` | 不区分，直接运行 `main()` |
| 承担的命令 | `profile`、`plugin`、`dump-config` 等全部 | 目前只有 `plugin` |
| Host 启动在哪 | 也在 `bin.ts` 调度 | 单独在 `main.ts` |

> 补充：早期文档 `doc/22`、`doc/25` 里出现过 `apps/cli/src/bin.ts` 的写法，那是当时为了对齐目录命名写的记录；后来把「启动 Host」和「插件管理命令」拆成了 `main.ts` 和 `cli.ts`，当前代码以本文件为准。

## 四、如果想让 mini 更贴近 DSH

有两种改法，改动量不同：

1. **只改名字（小改动）**
   把 `apps/cli/src/cli.ts` 改名为 `apps/cli/src/bin.ts`，同时更新根 `package.json` 的 `"dsh-mini"` 脚本和相关文档。
   这样命名和 DSH 一致，但 `main.ts` 依然是独立入口，职责拆分没变。

2. **合并成统一入口（更贴近 DSH，改动大一些）**
   让 `apps/cli/src/bin.ts` 像 DSH 一样做总调度：
   - 不带参数或 `dsh-mini web` → 进入 `profile` 模式，做现在 `main.ts` 做的事；
   - `dsh-mini plugin ...` → 进入 `plugin` 模式；
   - 可能再补 `args.ts` 做参数解析。
   这会改动 `package.json` 的启动脚本、`scripts/dev.ts`、tsdown 构建入口和多个文档，适合作为单独一次对齐任务来做。

当前 mini 保持 `main.ts`（启动 Host）+ `cli.ts`（插件管理）的拆分，是为了让每个文件更短、更好读；这是学习项目阶段的有意简化。
