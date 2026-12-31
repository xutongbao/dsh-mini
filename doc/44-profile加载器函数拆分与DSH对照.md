# profile.ts 函数拆分与 DSH 对照

读 `packages/boot/app-boot/src/profile.ts` 时容易有一个疑问：
「为什么拆了这么多函数？DSH 也是这么写的吗？」

答案是：**是，DSH 也是按职责拆成很多小函数，而且文件更长；mini 只是保留核心子集，并把实现压到初学者能读完的规模。**

- DSH：`packages/boot/app-boot/src/profile.ts` 大约 866 行；
- mini：`packages/boot/app-boot/src/profile.ts` 大约 273 行。

## 一、为什么拆这么多函数

每个函数只做一件事，读的时候可以一层层往下追：

| 函数 | 只负责什么 |
| --- | --- |
| `readProfileManifest` / `writeProfileManifest` | 读 / 写 `package.json`，做基本校验 |
| `bundlePatchFiles` | 把 `dsh.bundle.patch` 统一成字符串数组 |
| `readPatchFile`（mini 内部） | 读一个 YAML 补丁文件，确认它是数组 |
| `loadBundlePatches` | 读一个组合包声明的所有补丁文件 |
| `builtinBundleDir`（mini 内部） | 在仓库 `bundles/*` 里按包名找内置组合包 |
| `packageDirFromAnchor`（mini 内部） | 按 Node 的 `node_modules` 查找规则找包目录 |
| `resolveBundleDir` | 组合包解析入口：先内置 `bundles/*`，再 profile 的 `node_modules` |
| `loadProfile` | 串起整个流程：读 profile → 逐个组合包 → 读用户层补丁 |

拆开的好处：

1. **职责单一**：例如 `bundlePatchFiles` 只关心格式，不关心文件在哪；
2. **方便复用**：`resolveBundleDir`、`readProfileManifest`、`writeProfileManifest` 还会被 `apps/cli/src/plugin.ts` 用来同步 `dsh.profile.bundles`；
3. **方便测试和定位报错**：出问题能立刻判断是 JSON 读取、bundle 解析还是 YAML 解析。

## 二、和 DSH 的函数对应关系

| mini 的函数 | DSH 中的对应物 | 说明 |
| --- | --- | --- |
| `readProfileManifest` | `readProfileManifest(binName, dir)` | 同名；DSH 多一个报错前缀参数 |
| `writeProfileManifest` | `writeProfileManifest(dir, manifest)` | 同名，都是两空格 JSON + 结尾换行 |
| `bundlePatchFiles` | `bundlePatchFiles(bundle)` | 同名同职责 |
| `loadBundlePatches` | `bundlePatchPaths` + `loadOverlayPatches` | mini 把「拼路径」和「解析 YAML」合在一起 |
| `packageDirFromAnchor` | `packageDirFromAnchor(anchor, packageName)` | 同名同思路：用 `createRequire(anchor).resolve.paths(...)` 探测 `package.json` |
| `resolveBundleDir` | `resolveBundleDir(binName, packageName, installAnchor, profileDir)` | 同名；DSH 用安装锚点 + profile 两级，mini 先扫 `bundles/*` 再找 profile |
| `loadProfile` | `loadProfile(binName, name, installAnchor, home, options)` | 同名；mini 固定仓库根目录和 `profiles/<名字>` |
| `builtinBundleDir` | DSH 没有这个函数 | mini 用扫描 `bundles/*/package.json` 模拟 DSH 的「安装自带组合包」 |
| `readPatchFile` | DSH 的 `loadOverlayPatches` | DSH 支持更多 YAML 语义，mini 只要数组即可 |
| `PROFILE_PATCH_FILENAME` | 同名常量 | 都是 `cordis.patch.yml` |

## 三、DSH 还有、mini 没做的部分

DSH 的 `profile.ts` 里还有很多和「真实生产环境」有关的函数，mini 刻意省略了：

- `resolveProfileDir` / `initProfile`：解析 `$DSH_HOME/profiles/<名字>`、初始化 profile 模板文件；
- `reportSkippedBundles` / `reportBundlePluginWarnings`：统一打印跳过警告（mini 在 `main.ts` 直接打印）；
- `loadProfileDirectory`：从已有的 profile 目录加载（mini 只保留 `loadProfile`）；
- `composeEntries`：把多层补丁组合成最终行；
- 链接投影、runtime resolution、bundle 平台/版本兼容检查、退休 bundle 清理等。

所以 mini 的函数数量和文件长度都小很多，但**核心命名和拆分方式是对齐 DSH 的**。

## 四、建议阅读顺序

从 `loadProfile` 开始看主流程，遇到 helper 再跳过去：

1. `loadProfile`：看整体步骤；
2. `readProfileManifest`：看 profile 的 `package.json` 长什么样；
3. `resolveBundleDir` → `builtinBundleDir` / `packageDirFromAnchor`：看组合包从哪找；
4. `bundlePatchFiles` → `loadBundlePatches` → `readPatchFile`：看补丁怎么读出来；
5. 最后看 `loadProfile` 末尾如何返回 `layers`、`patches`、`skippedBundles`。

读完后可以对照 DSH 的 `packages/boot/app-boot/src/profile.ts`，重点看同名函数和 `loadProfile` / `loadProfileDirectory`。
