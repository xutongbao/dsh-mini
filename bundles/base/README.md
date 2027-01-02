# @dsh-mini/dsh-base（bundles/base）

基础组合包（对应 DSH 的 `packages/bundle/base`）。

## 职责

- `cordis.patch.yml`：最底层的插件清单补丁，用 `insert` 往空列表里放入所有界面共用的基础插件行（目前是 `host-webserver`，默认监听 `3100` 端口）；
- `package.json` 的 `dsh.bundle.patch` 指向 `./cordis.patch.yml`。
  profile 的 `dsh.profile.bundles` 里写的是包名 `@dsh-mini/dsh-base`，
  启动时 mini 会按包名找到这个包目录，再读取这里声明的补丁文件。

## 在启动流程里的位置

profile 的 `package.json`（默认 `~/.dsh-mini/profiles/web/package.json`）里的 `dsh.profile.bundles` 通常是：

```json
{
  "dsh": {
    "profile": {
      "bundles": ["@dsh-mini/dsh-base", "@dsh-mini/dsh-web-app"]
    }
  }
}
```

启动顺序就是数组顺序：

1. 先应用本包的 `cordis.patch.yml`（第一层，建立 `host-webserver` 基础行）；
2. 再应用 `@dsh-mini/dsh-web-app` 的 `cordis.patch.yml`（覆盖基础配置并插入 Host / 浏览器插件）；
3. 最后应用 profile 自己的 `cordis.patch.yml` 用户层。

完整说明见 [doc/44-profile加载器函数拆分与DSH对照.md](../../doc/44-profile加载器函数拆分与DSH对照.md)。
