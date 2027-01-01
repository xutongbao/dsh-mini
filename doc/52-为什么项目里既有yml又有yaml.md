# 为什么项目里既有 `.yml` 又有 `.yaml`

在 dsh-mini 里能看到：

```text
bundles/base/cordis.patch.yml
bundles/web-app/cordis.patch.yml
examples/third-party-panel/cordis.patch.yml
profiles/web/cordis.patch.yml

pnpm-workspace.yaml
pnpm-lock.yaml
profiles/web/pnpm-workspace.yaml
profiles/web/pnpm-lock.yaml
```

看起来一个项目用了两种后缀，其实 **`.yml` 和 `.yaml` 是同一种 YAML 格式**，
文件内容语法完全一样；后缀只是历史习惯和工具约定，并不影响解析。

---

## 一、`.yml` 和 `.yaml` 有什么区别？

- YAML 官方文档（YAML FAQ）主推 `.yaml`；
- 但 `.yml` 很早就被大量工具采用，很多项目、CI、配置文件都习惯用 `.yml`；
- 对 YAML 解析器（例如本项目 `app-boot` 使用的 `yaml` 包、pnpm 内置的 YAML 解析器）来说，
  它们只关心文件内容，不关心扩展名是 3 个字母还是 4 个字母。

真正决定文件名的是：**使用这个文件的工具或协议规定了什么名字**。

---

## 二、mini 里的 `.yml` 来自 DSH 协议

下面这些文件的文件名是 DSH 约定好的：

```text
cordis.patch.yml
```

依据：

1. `packages/boot/app-boot/src/profile.ts` 里写死了用户层文件名：

   ```ts
   export const PROFILE_PATCH_FILENAME = 'cordis.patch.yml'
   ```

2. 组合包的 `package.json` 用 `dsh.bundle.patch` 指向补丁文件：

   ```json
   "dsh": {
     "bundle": {
       "patch": "./cordis.patch.yml"
     }
   }
   ```

3. DSH 源码里同样是 `cordis.patch.yml`，例如：
   - `packages/boot/app-boot/src/profile.ts`：`PROFILE_PATCH_FILENAME = 'cordis.patch.yml'`；
   - DSH 仓库里还有大量 `cordis.yml`、`cordis.snapshot.yml`、`runtime.cordis.yml` 等 `.yml` 配置。

mini 的目标是对齐 DSH 的机制，所以这类文件沿用 `.yml`，不能随便改成 `.yaml`，
否则 DSH 的 profile 加载逻辑、组合包路径约定就对不上了。

---

## 三、mini 里的 `.yaml` 来自 pnpm 工具

下面这些是 pnpm 的工具文件名：

```text
pnpm-workspace.yaml   ← 声明 pnpm workspace 有哪些目录
pnpm-lock.yaml        ← pnpm install 生成的锁文件
```

pnpm 默认按这些**固定文件名**查找，所以必须保持 `.yaml`。
另外 `profiles/web/` 也是一个独立的小 pnpm 项目，所以里面也有自己的 `pnpm-workspace.yaml`，
安装第三方插件后会生成 `profiles/web/pnpm-lock.yaml`。

`node_modules` 里的这些文件也是 pnpm 自动生成的，不属于仓库源码：

```text
profiles/web/node_modules/.modules.yaml
profiles/web/node_modules/.pnpm/lock.yaml
```

---

## 四、什么时候该用哪一个？

在本项目里可以按「是谁规定的」来判断：

| 文件 | 文件名由谁决定 | 后缀 |
| --- | --- | --- |
| `pnpm-workspace.yaml`、`pnpm-lock.yaml` | pnpm 工具 | `.yaml`（固定） |
| `cordis.patch.yml` | DSH 协议 / `package.json` 的 `dsh.bundle.patch` | `.yml`（对齐 DSH，固定） |
| 新建其他 YAML 配置（假设没有工具硬性要求） | 自己选一个，保持同一类文件统一即可 | `.yml` 或 `.yaml` 都行 |

最重要的原则：**已有的工具固定文件名不要改后缀**；
如果是自定义的配置文件，只要配置里引用的路径和实际文件名一致，
YAML 解析器不会因为 `.yml` / `.yaml` 不同而解析失败。
