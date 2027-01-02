# 为什么 DSH 是 `bin.ts`，而 mini 是 `cli.ts`

结论先说：**文件名本身不是架构规定，取决于这个文件在包里扮演什么角色。**
DSH 的 `bin.ts` 是「发布到 npm 后的可执行命令入口」；mini 早期是 `cli.ts`（只做 `plugin` 子命令）加 `main.ts`（直接启动 Host）两个文件。
现在 mini 已经对齐成统一的 `apps/cli/src/bin.ts`：既处理 `plugin` 子命令，也负责启动指定 profile 的 Host，
并且和 DSH 一样移除了 `main.ts` / `lib/main.js` 兼容入口，只保留 `bin.ts` 这一个入口。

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

- `profile`：加载 profile，启动 Host（默认行为）；
- `plugin`：管理 profile 里的插件；
- `dump-config` / `dump-config-schema`：输出配置和 schema；
- `exit`：例如 `--help`、`--version` 直接结束。

参数解析拆在 `args.ts`，各模式实现拆在 `profile-boot.ts`、`plugin.ts` 等文件里，`bin.ts` 只负责「看模式 → 调对应函数」。

## 二、mini 现在的入口结构

mini 也已经按 DSH 的方式拆好：

```text
pnpm dsh-mini ...
  ↓ 根脚本 "dsh-mini": "tsx apps/cli/src/bin.ts"
apps/cli/src/bin.ts（统一入口，第一行 Shebang，导出 runCli，import.meta.main 才自执行）
  ↓ 调用
apps/cli/src/args.ts（解析 argv → profile / plugin / exit）
  ├─ mode: "profile" → profile-boot.ts 的 runProfile()
  ├─ mode: "plugin"  → plugin.ts 的 runPluginCommand()
  └─ mode: "exit"    → 设置 process.exitCode（帮助、版本、参数错误）
```

根 `package.json` 里写着：

```json
{
  "scripts": {
    "dsh-mini": "tsx apps/cli/src/bin.ts",
    "start": "pnpm run build && node apps/cli/lib/bin.js --profile web"
  }
}
```

`apps/cli/package.json` 里也声明了命令名：

```json
{
  "bin": {
    "dsh-mini": "lib/bin.js"
  }
}
```

注意命令名是 **`dsh-mini`**，不是 `dsh`，避免和真实 DSH 的全局命令冲突。

### 支持的命令

```bash
pnpm dsh-mini web                         # 启动 web profile（简写）
pnpm dsh-mini --profile web               # 完整写法
pnpm dsh-mini --profile=web               # 等号写法
pnpm dsh-mini --help                      # 打印用法
pnpm dsh-mini --version                   # 打印版本号
pnpm dsh-mini plugin --profile web add ./examples/third-party-panel
pnpm dsh-mini plugin --profile web remove dsh-mini-example-panel
```

规则和 DSH 一致：`--profile` 必须写在 pnpm 参数（`add` / `remove`）前面；
遇到第一个不是启动器参数的参数后，剩余参数原样留给应用或 pnpm。

当前 mini 的各个文件：

| 文件 | 负责什么 | 对应 DSH 的哪部分 |
| --- | --- | --- |
| `apps/cli/src/bin.ts` | 统一入口：Shebang、`runCli()`、`import.meta.main`、按 mode 分派 | `apps/cli/src/bin.ts` |
| `apps/cli/src/args.ts` | 用 commander 解析 `--profile`、简写 profile 名、`plugin` 子命令、`--help`、`--version` | `apps/cli/src/args.ts`（commander 适配版，只注册 mini 支持的选项） |
| `apps/cli/src/profile-boot.ts` | `runProfile()`：读取 profile、叠加补丁、创建 ctx/Loader、加载 Host 插件 | `apps/cli/src/profile-boot.ts` 的 `runProfile()` |
| `apps/cli/src/plugin.ts` | 转发 pnpm、同步 `dsh.profile.bundles` | `plugin.ts`（精简版） |

构建后 `apps/cli/lib/` 下只有一份 JS：

- `lib/bin.js`：唯一的命令行入口，`bin` 字段指向它（和 DSH 一样没有 `main` 兼容入口）。

## 三、DSH 和 mini 对照表

| 对比项 | DSH `bin.ts` | mini `bin.ts` |
| --- | --- | --- |
| 包是否发布 npm | 是，`"bin": { "dsh": "lib/bin.js" }` | 是（`publishConfig.access: public`），`"bin": { "dsh-mini": "lib/bin.js" }` |
| 启动方式 | 安装后直接敲 `dsh` | 仓库里 `pnpm dsh-mini` → `tsx apps/cli/src/bin.ts`；构建后 `node apps/cli/lib/bin.js` |
| 是否需要 Shebang | 需要 | 需要，构建后的 `lib/bin.js` 第一行保留 `#!/usr/bin/env node` |
| 是否导出函数给外部复用 | 导出 `runCli()` | 导出 `runCli()` |
| 是否区分「直接执行 / 被 import」 | 用 `import.meta.main` | 用 `import.meta.main` |
| 参数解析 | commander（`args.ts`） | commander（`args.ts`，只注册 mini 支持的选项） |
| 承担的命令 | `profile`、`plugin`、`dump-config` 等全部 | `profile`、`plugin`、`--help`、`--version` |
| Host 启动在哪 | `profile-boot.ts` | `profile-boot.ts` |
| 兼容旧入口 | 无 | 无（mini 也已移除 `main.ts` / `lib/main.js`，只保留 `bin.ts`） |

> 历史说明：早期 mini 没有发布 npm 的 `bin` 字段，只用 `pnpm dsh` 脚本运行 `apps/cli/src/cli.ts` 处理 `plugin`，Host 则由 `main.ts` 直接启动。
> 第 30 批完成统一入口改造、并移除 `main.ts` 兼容入口后，当前代码以本文件描述为准；更早的 `doc/22`、`doc/25` 等记录的是当时的状态。

## 四、还没对齐的部分

- mini 的 `args.ts` 还没有 `--patch`、`--dump-config`、`--from-default-profile` 等参数（后续批次）；
- profile 目前仍从仓库里的 `profiles/<名字>/` 读取，还没有 `~/.dsh-mini` / `DSH_MINI_HOME` 和首次运行时自动初始化模板；
- 运行时路径解析仍假设在仓库目录内执行，发布后的安装锚点解析在后续批次改造。
