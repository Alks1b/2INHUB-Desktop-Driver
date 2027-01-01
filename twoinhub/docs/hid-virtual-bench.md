# 虚拟 HID 管道台架（hid-virtual）

用于在没有真实键盘/鼠标硬件时，验证 Windows HID 底层、Electron/Koffi 生命周期和完整协议流程的开发台架。它不替代真机验收：只覆盖命名管道能模拟的 Win32 OVERLAPPED 读写、协议分页/回包校验、流式帧内容和故障注入；不覆盖 USB 枚举、报告描述符、固件处理速度、无线射频时序。

## 用法

在 `twoinhub/` 目录运行：

```bash
npm run test:hid-virtual          # 跑全部目标
npm run test:hid-virtual -- s99   # 只跑 s99
```

Windows-only。脚本会自动用本仓库 `node_modules/electron/dist/electron.exe` 以 `ELECTRON_RUN_AS_NODE=1` 重新执行自己，因此 Koffi/Win32 行为与发布版应用一致；输出首行会打印 Electron / Node / Koffi 版本，例如：

```text
[hid-virtual] Electron 45.7.0 · Node v24.23.0 · Koffi 3.5.1
  PASS s99: delayed Win32 reads (version, FunctionInfo, power) (728ms)
  PASS s99: dropped read reply retries and succeeds over real OVERLAPPED (340ms)
  PASS s99: per-key apply writes table + reads back (numpad led 110) (1832ms)
  PASS s99: wired frame is 131 slots / 8 pages & includes numpad (1755ms)
  PASS s99: 2.4G frame is 131 slots, dedupes identical frame, restores mode (1524ms)
[hid-virtual] 5 passed, 0 failed
```

非 Windows 会直接跳过；找不到 `electron.exe` 时回退到当前 Node 并打印 warning。

## 结构

```text
tests/hid-virtual/
├─ run.mjs                 # Electron 自举 + rolldown 打包 + 场景执行
├─ bench.mjs               # 双命名管道虚拟 HID 传输 + 真实 HidConnection 对象
├─ targets/
│  └─ s99.ts               # 单入口导出 HidConnection/S99Protocol/S99Lighting
└─ scenarios/
   └─ s99.mjs              # 虚拟 S99 设备 + 场景断言
```

### bench.mjs

- 建立两条本地命名管道：
  - **write 管道**：被测代码用真实 `HidConnection.write()` 发包，台架按 `reportSize`（默认 64B）拆包后回调 `onPacket(report)`；
  - **read 管道**：台架调用 `vhid.sendReport(bytes, delayMs)` 把回包送进被测代码的真实 `HidConnection.read()`。
- 管道是字节流，不是消息模式，台架内部做 64 字节重组（`rx` 缓冲），可以覆盖真实写入的拆包/粘包。
- `vhid.createConnection(HidConnection)` 构造一个真实的 `HidConnection` 实例（同一套 `readOverlapped` / `writeOverlapped` / 队列 / `healthy` 逻辑），只替换句柄来源。
- 读写句柄都以 `FILE_FLAG_OVERLAPPED` 打开，走生产版的 `ReadFile`/`WriteFile` + `koffi.alloc` + `CancelIoEx` 路径；写超时默认 1500ms，可在 `VirtualHid.create({ writeTimeoutMs })` 覆盖。
- 场景结束时用 `await vhid.close()`：先让 `HidConnection.close()` 等队列 settle 再关句柄，然后销毁管道和 server。

### 打包方式

`run.mjs` 用 `rolldown` 把 `targets/<name>.ts` 打成**单个 CJS 包**放进临时目录再加载。一个目标只打一个包，避免 `hid-native` 被重复打包导致 Koffi 重复注册 `TWOINHUB_GUID` 等结构体类型。

## 当前场景

- 延迟回包下的版本 / 设备信息 / 电量读取。
- 丢包重试与 OVERLAPPED 取消后的队列恢复。
- 逐键写入与回读校验。
- 有线 / 2.4G 流式推流、停止恢复模式、重复帧处理。

## 增加新设备/目标

1. 在 `tests/hid-virtual/targets/<name>.ts` 导出 `HidConnection` 和该设备需要的协议/设备类；直接把多个源放进同一个入口，保持单包。
2. 在 `tests/hid-virtual/scenarios/<name>.mjs` 写：
   - 虚拟设备类：解析 `onPacket` 收到的报告、维护模拟设备状态、调用 `vhid.sendReport(report, delayMs)`；
   - `export const scenarios = [{ name, async run({ target }) { ... } }]`；
   - 每个场景用 `try/finally { await vhid.close() }`。
3. 在 `run.mjs` 的 `TARGETS` 里登记 `{ entry, scenarios }`。
4. 可用的故障注入方式：在虚拟设备里控制是否回包（丢包）、延迟 `sendReport(..., ms)`、返回 `0xff` NACK、任意改写状态表后让读回不一致等。

## 边界与约定

- 这是**测试工具**，不进入 `modules/` 发布包，也不应被业务代码引用。
- 修完具体问题后，先把能复现的最小场景固化进对应 `scenarios/`；需要真机才能确认的结论仍要回真机验证并保留日志。
- 改动共享 `hid-native.ts` 或协议时，先跑本台架，再跑对应模块的离线单测/类型检查。
