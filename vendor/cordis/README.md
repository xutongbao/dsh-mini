# @dsh-mini/cordis

迷你 Cordis：Host 和浏览器共用的轻量插件/服务框架（对应 DSH 的 `@deepseek-ai/cordis`）。

## 职责

用「共享服务 + 依赖注入」管理插件，插件之间不互相 import：

- `ctx.provide(name, value)`：提供一个服务，并唤醒等待这个服务的任务；
- `ctx.get(name)`：读取服务；
- `ctx.inject(deps, fn)`：等待依赖的服务就绪后执行 `fn`；
- `ctx.plugin(def)`：启动插件 `{ name, inject, apply }`，返回带 `dispose()` 的控制对象；
- `scope.effect(fn, label)`：登记收尾函数，插件停用时按相反顺序执行；
- `ctx.dispose()`：停用所有插件并清空服务表。

## 入口与产物

- `main` / `exports["."]` → `lib/index.js`，由 `src/index.ts` 构建。

## 单独构建

```bash
pnpm --filter @dsh-mini/cordis run build
```

## 依赖

无外部依赖（纯 TypeScript 实现）。

## 实现要点

- 服务表、等待列表和插件控制对象是 `createContext()` 闭包里的共享数据；
- `flush()` 用 `while + changed` 循环和 `flushing` 标记，处理「任务执行时又 provide 新服务」的连锁激活；
- 每个插件的清理函数保存在自己的 `cleanups` 数组里，停用时逐个 `pop()` 执行。

## 已知限制

- 只支持同步 `effect`，不支持 async、生成器、dispose 异步等待；
- 没有 DSH 真实 Cordis 的事件、生命周期钩子、realm/isolate 等能力。
