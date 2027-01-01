# 键盘模块（插件）开发规范

> 日期：2026-12-25
> 适用范围：`D:\2In HUB\2InHub-Electron-Driver`
> 读者：给 2InHub 新增/修改键盘模块（`module-src/keyboard-k98pro*` + `modules/<模块目录>`）的开发者和 AI 代理。
> 本文只写**硬性约定与实操步骤**；进程分层、模块机制见 [architecture.md](architecture.md)，K98Pro Node 后端细节见 [k98pro-node-handoff.md](k98pro-node-handoff.md)。

---

## 1. 模块是什么

一个键盘模块 = 一个部署目录 `modules/<ModuleDir>/`，由 `ModuleService` 扫描、加载，被壳页面按 `moduleId` 调用。

```text
modules/<ModuleDir>/
├─ module.json              # 清单（id / 能力 / 前端 / 后端 / HID 过滤 / 皮肤 / 开源声明）
├─ frontend/
│  ├─ keyboard.js           # IIFE，由壳用 <script> 加载，向 __2INHUB_REGISTER_MODULE__ 注册 Workspace
│  └─ keyboard.css          # 模块样式（可无）
├─ backend/
│  ├─ backend.cjs           # Main 进程 require 的模块后端，导出 activate(context)
│  ├─ hid-host.cjs          # 可选：Node utilityProcess HID 宿主（仅 Node 路线）
│  ├─ gif-worker.cjs        # GIF 解码/对齐 worker_threads 入口
│  └─ chunks/               # Vite 拆出的共享 chunk
├─ data/models/<model>.json # 机型数据（键位 / LED / 布局 / HID 过滤）
├─ assets/skins/*.webp      # 首页皮肤图（由 module.json 引用）
```

**硬规则**

1. **一个键盘一个独立模块**：独立 `moduleId`、独立后端 bundle、独立 `device-config.json` 目录、独立 HID 宿主进程。禁止两个型号共享同一个后端进程或同一份配置目录。
2. **壳不认识键盘协议**：壳只认 `module.invoke(moduleId, method, ...args)`、`module.on(moduleId, event, cb)` 和 `device.list()`。键盘业务逻辑必须留在模块后端，不能加进 `src/main/ipc` 或壳页面。
3. **共享实现下沉 `module-src/kit`**：`kit` 是源码级共享（Vite 构建时打进各自 bundle），不是运行时共享库，不跨模块 import 另一个`keyboard-*` 目录。
4. **跨进程边界只用 JSON**：Main ↔ 后端（IPC 结构化克隆）、Main ↔ 本模块 Node HID 宿主（JSON-lines）之间的数据必须是可 JSON 序列化的 plain object；不要传函数、类实例、Buffer（二进制走 base64）。所有模块均不启动 .NET sidecar（旧 .NET 工程已删除），部署目录不含 DLL。
5. **模块包是分发产物**：`modules/*.2inmod` 已在 `.gitignore` 中忽略，不要提交。源码修改后重新构建即可；需要分发时运行 `npm run pack:modules`，会把 `../modules/` 下的当前模块目录全部打包成专属 `.2inmod`（内部仍是标准 ZIP）。导入器只接受 `.2inmod` 后缀，不再兼容旧版 `.zip`；只校验 ZIP 结构与模块清单/路径安全，不做签名校验（项目开源，欢迎第三方模块自行打包）。安装版另注册 `.2inmod` 系统文件关联，可双击导入。

---

## 2. 命名与目录约定

| 项 | 规则 | 示例 |
|---|---|---|
| 模块 ID | `twoinhub.keyboard.<brand>.<model>`（小写、点分隔） | `twoinhub.keyboard.lingbao.k98pro`、`twoinhub.keyboard.vgn.s99` |
| 模块目录 | `<Brand>-<Model>-<Version>`，必须与 manifest 版本一致 | `Lingbao-K98Pro-0.1.0`、`VGN-S99-0.1.2`、`Redragon-KS99-0.1.1` |
| 源码目录 | `twoinhub/module-src/keyboard-k98pro`（K98Pro）或 `keyboard-<family>` | `keyboard-s99`、`keyboard-ks99`、`keyboard-lingbao-g5`（凌豹 K75/K87/K98/MK75 家族合并模块）、`keyboard-k108pro`、`mouse-xiaomi-x1`、`diagnostics` |
| 用户数据目录 | `user-data/<brand>-<model>/`，由 `moduleDataDir()` 从 `moduleId` 推导 | `lingbao-k98pro/`、`vgn-s99/` |
| 显示名 | 中文用产品名（`凌豹K98Pro`），英文用 `Lingbao K98 Pro`；`module.json` 的 `displayName` 支持 `{zh,en}` | — |
| 代码标识符 | 保持 ASCII：`K98Protocol`、`K98Device`、`K98Host`、`K98MusicEngine`；**不要把中文产品名拼进标识符/路径** | — |
| 数据文件名 | `data/models/<model>.json`，与 `host-entry.ts` 的 `modelFile` 一致 | `k98pro.json`、`s99.json`、`ks99.json` |
| 主题色/皮肤 | `assets/skins/N.webp`（建议 WebP，控制体积），`module.json` `presentation.skins` 按序引用 | — |

命名一旦发布不要改 `id`；确需迁移时在 `module-service.ts` 的 `LEGACY_MODULE_ID_ALIASES` 加映射。

---

## 3. `module.json` 规范

完整示例可参考 `modules/Lingbao-K98Pro-0.1.0/module.json`。

**必填字段**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 必须匹配 `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`，且与前端注册、后端目录一致 |
| `displayName` | string \| `{zh,en}` | 首页/模块页展示名 |
| `description` | string \| `{zh,en}` | 一句话说明 |
| `version` | string | 语义化版本；zip 覆盖安装时用于提示新旧版本 |
| `kind` | `"keyboard"` | 壳按此判断是否作为工作区提供者（`pickWorkspaceModule`） |
| `capabilities` | string[] | 见下方枚举 |
| `frontend.entry` / `frontend.style` | 相对路径 | 必须存在且不能越出模块目录（`safeRelativeFile` 校验） |
| `backend.entry` | 相对路径 | 必须存在；Node 路线下额外的 `hid-host.cjs` 不写进清单，由 `backend.ts` 拼路径 |
| `enabled` | boolean | 清单默认启停；用户启停状态存 `user-data/modules-config.json` 并覆盖此值 |
| `permissions` | string[] | `hid.read` / `hid.write` / `storage.self`（目前用于模块页展示与声明，不做运行时拦截） |
| `hidFilters` | 对象数组 | 每项 `{vendorId, productId, usagePage?, usage?, role?, required}`，见第 4 节 |

**能力枚举（当前壳内置标签）**

`lighting`（灯光控制）、`perkey`（逐键定色）、`remap`（按键改键）、`macro`（宏编辑）、`screen`（屏幕动画）、`settings`（键盘设置）。

只声明本机型真正实现的能力；前端对应页签是否出现由模块自身决定，但模块页徽标读的是 `capabilities`。`screen` 能力还要求设备 `DeviceInfo.capabilities` 带上 `'screen'`（前端 `ScreenPage` 会检查）。

**展示字段（非必填但建议填）**

- `capabilityDetails` / `details`：模块页卡片里的 `{label, value, tags?}` 列表；`label` 与 `value` 都不能为空否则会被丢弃。
- `openSource`：模块引用到的开源项目 `{name, license, copyright?, note?, url?}`，关于页会展开完整协议文本。**用了就写**，不要把第三方代码/图标/协议实现藏在「原创」里。
- `presentation.skins`：`[{name, color, img, blurb}]`，`img` 走 `twoinhub-module://<id>/<path>`；`defaultSkinIndex` 从 0 开始，越界无硬校验但会显示空白，务必自测。
- `sdk`、`entryAssembly`、`entryType`：旧 .NET 清单字段，壳描述符仍可兼容读取但现行模块不用它们；现行部署清单已移除这些字段。新模块只写 Node 后端入口 `backend.entry: "backend/backend.cjs"`，不要添加 DLL 或把这个字段当回退开关。

**HID 过滤与冲突**

- `hidFilters` 用于模块页的 HID 冲突检测（`attachConflicts`）：两个启用模块只要 `vendorId:productId` 集合有交集就会互报冲突。
- 一个键盘的多个接口（有线命令/无线命令/事件/屏幕）都列出来，用 `role` 区分（`command` / `events` / `screen`），`required` 标出必需接口。
- **不允许**为了绕过冲突而省略 `hidFilters`；同一 `VID:PID` 只应归属一个启用模块。

---

## 4. 前端规范

### 4.1 入口与注册

- Vite 配置保留 `build.lib` + `formats: ['iife']`、`fileName: 'keyboard.js'`、`cssFileName: 'keyboard'`，输出到 `modules/<ModuleDir>/frontend`。
- `react` / `react-dom` / `react/jsx-runtime` 必须 external，由壳注入全局 `React` / `ReactDOM` / `ReactJSXRuntime`；**模块内不要自带第二份 React**。
- 入口 `src/entry.tsx` 在模块加载时调用一次：

```ts
registry.__2INHUB_REGISTER_MODULE__?.(MODULE_ID, { Workspace })
```

- `Workspace` 是模块根组件：内部自己 `initSession()` / `initGifStore()`，处理加载态、未连接态、错误态，再渲染 `KeyboardWorkspace`。
- `MODULE_ID` 必须与 `module.json` 的 `id` **逐字符一致**（S99 用 `shared/module.ts` 的 `KEYBOARD_MODULE_ID`，KS99 系列用 `src/module-meta.ts` 的 `KS99_MODULE_ID`，K98 用壳共享常量）。写错时表现为「模块加载成功但 Workspace 抛未注册」或调不到命令。

### 4.2 API 边界

- 前端只能用 `window.twoinhub` 的窄 API（`app` / `device` / `module` / `theme` / `settings` 白名单）。**禁止** `require('electron')`、`node:` 模块、`ipcRenderer`、`fetch` 访问本地文件。
- 键盘业务命令统一走 `src/shared/bridge.ts` 的 `invoke(method, ...args)` → `window.twoinhub.module.invoke(MODULE_ID, method, ...args)`；事件走 `on(event, cb)`。新增命令先加 `kit/main/keyboard-commands.ts`（通用）或模块 `backend.ts` 的 `extraCommands`（机型专属），再在 `bridge.ts` 声明类型化方法，不要在页面里手写 `invoke('xxx')`。
- 模块设备列表已由壳按 `device.setScope(moduleId)` 限定；模块内直接 `api.device.list()` 即可，不要再过滤 `moduleId`。
- 模块页面之间跳转用 `sessionStore.setWorkspaceSection()` 或自定义事件（见 `KeyboardWorkspace.tsx`），不要直接操作壳路由。
- 图片/皮肤等模块资源一律用 `twoinhub-module://<encodeURIComponent(moduleId)>/<relative>` 或相对 import；不要写绝对路径或 `file://`。

### 4.3 状态与交互约定

- 配置读写遵守「草稿 / 写入」语义：只有用户明确点「写入键盘」才 `config.apply`；页面挂载和编辑中的变更走本地 draft 或 `config.save`（仅持久化，不下发硬件）。实时效果（音乐/GIF）走 `lighting.musicStart` / `lighting.gifStart` + `lighting.*Status` 轮询，不走 `config.apply`。
- 设备 `deviceId` 一律从 `session.device.id` 取并显式传给每个命令；**不要**假设只有一个设备，也不要把 `deviceId` 存成模块级单例（配置按 `deviceId` 分节）。
- 长耗时/可取消的轮询（音乐/GIF 状态）和动画循环必须带 `document.hidden` 守卫，避免窗口在托盘/后台时继续刷 DOM；预览 rAF 也不要每帧触发 React 重渲染，直接改 CSS 变量/DOM 属性。
- 键盘预览的键帽色统一用 CSS 变量（`--led` / `--keycap-lit-text`）；不要在 `.kb-key__cap` 基础规则上写每帧会重启的 `transition`（需要平滑的页面用 `.kb--smooth-colors` opt-in）。
- 原生 `title` 禁用，悬停提示用 `@/components/ui/Tooltip`（`TooltipProvider` 已在 Workspace 外层提供）。
- 文案/命名的用户确认项不要擅自「统一改名」：灯效名、页签名、音乐图案名等以现有 `data/catalog.ts` 为准，改名前先确认。

### 4.4 样式与布局

- 模块 CSS 以 `.kb` / `.kb-*` / `.ws-*` 等模块前缀命名，避免污染壳全局；复用 `src/renderer/src/components/ui`（通过 `@/components/ui` 别名）和壳的 CSS 变量（`--accent`、`--ease-soft`、`--led` 等）。
- 不要在模块里定义与壳同名的全局选择器（`body`、`.app`、`.toolbar` 等）。
- 桌面端固定窗口（1440×900，min 1120×720）：优先保证这两个尺寸不溢出、不裁剪；不专门做竖屏适配。
- 遵守 `prefers-reduced-motion`：所有自定义动画/过渡在 reduce 下关闭或即时完成。

### 4.5 构建配置

每个模块目录下两份 Vite 配置：

- `vite.config.ts`：前端 IIFE → `modules/<ModuleDir>/frontend`。
  - 别名至少包含：`@` → `src`、`@/components/ui` → 壳 UI、`@shared/*` → 模块 `shared/*.ts`（缺失的用壳 `src/shared` 兜底）、`@shared` → 壳 `src/shared`。
  - `emptyOutDir: true`（会清空目标 frontend 目录，构建前确认路径正确）。
- `vite.main.config.ts`：后端 CJS → `modules/<ModuleDir>/backend`。
  - `input` 至少 `backend: main/backend.ts`、`gif-worker: main/gif/gif-worker.ts`；走 Node 路线再加 `'hid-host': main/node/host-entry.ts`，并在 `external` 列出 `koffi`、`loopback-capture`。
  - `external` 必含 `electron` 和 `/^node:/`；`format: 'cjs'`、`entryFileNames: '[name].cjs'`。
  - `minify: false`，便于线上排查与错误堆栈定位。

---

## 5. 后端规范

### 5.1 `activate(context)` 契约

`backend/backend.cjs` 必须导出 `activate(context: ModuleBackendContext): Promise<ModuleBackendExports>`，返回：

```ts
{
  commands: Record<string, (...args: unknown[]) => unknown>, // 供 module.invoke 调用
  device: { list, refresh, setConnected },                    // 设备列表提供者（壳首页/模块页用）
  dispose: () => Promise<void> | void                         // 释放 worker/宿主进程/定时器
}
```

- 新键盘模块直接复用 kit：

```ts
export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  return activateKeyboardModule(context, {
    createTransport,        // 本模块专属：调用 kit 统一选择 Node host 或显式 Mock
    ledCount,               // 本机型 LED 槽位数（逐键预设校验用）
    macroSlots,             // 固件宏槽位数
    migrateRootConfig?,     // 是否把旧根目录配置搬进型号目录
    legacyGifLibraryDirs?,  // 旧 GIF 库合并来源
    legacyGifSampleFiles?,  // 启动时从旧库清理的样本名
    extraCommands?,         // 机型专属命令（可选）
  })
}
```

- `context` 字段（`moduleId`、`moduleDir`、`userDataDir`、`appPath`、`resourcesDir`、`modulesDir`、`repoRoot`、`isPackaged`、`emit`、`emitDeviceChanged`）只读使用；**不得**把 `moduleDir` 当可写数据目录，模块目录在打包版是只读/可更新的。
- `emit(event, payload)` 只能发 JSON 可序列化对象；当前壳桥接的事件名：`screen.progress`、`input.captured`。新增事件要同时在模块 `bridge.ts` 里加订阅。
- `dispose()` 必须幂等，且要 `await` 后端 worker/transport 释放；壳在禁用、重载、导入覆盖、退出时都会调用。

### 5.2 传输层（`DeviceTransport`）

`kit/main/transport.ts` 定义了 Main 进程与设备层的唯一边界。实现必须遵守：

- **所有方法以 `deviceId` 为第一参数**（`listDevices` / `refreshDevices` 除外），不得在 transport 内缓存「当前设备」。
- 可选能力用 `?` 方法声明（`persistConfig`、`applySettings`、`syncClock`、`setWinLock`、`applyKeymap`、`readKeymap`、`restoreKeymapLayer`、`restoreKeymaps`、`factoryReset`、`readBattery`、`recordStart/Stop`、`onInputCaptured`、`sendFrame`、`stopStream`、`streamStatus`、`musicStart/Stop/Status`、`gifStart/Update/Stop/Status`、`sendScreen`、`onScreenProgress`、`setConnected`）。未实现某能力时 `DeviceService` 返回 `{success:false, message:'当前传输不支持…'}` 或跳过，不要抛未捕获异常。
- `apply*` 返回 `ApplyResult { success, message, readAt?, durationMs? }`；失败必须 `success:false` 并给出中文可读 `message`，不要抛到 IPC（`invoke` 抛出的错误在页面上会变成 unhandled rejection）。
- 事件 via `onChange(listener)` 返回取消订阅函数；设备热插拔/有线↔无线切换由 transport 推 `devices_changed` 并重新枚举。
- `applyConfig` 语义 = 持久化该 `deviceId` 的配置 + 把 lighting 节下发硬件；`persistConfig` 只持久化不下发；`readConfig` 对未知 `deviceId` 返回默认配置（或 legacy 拷贝），**不要**返回同一个共享对象引用。
- Mock transport 只用于无硬件离线联调：必须显式选择 `mock`，此时 `transport: 'mock'` 的模拟设备才会显示；默认/Node 模式由壳过滤掉。Mock 也要遵守 per-device 配置与同样的 `ApplyResult` 形状。
- 所有模块统一从 `kit/main/transport-mode.ts` 选传输：运行时读取 `TWOINHUB_TRANSPORT`（去空白、非空优先）与兼容旧名 `BECODING_TRANSPORT`，均忽略大小写；仅 `node`、`mock` 合法，全空白默认 `node`。显式非法值（包括 `sidecar`/`auto`/未知值和带合法旧值的非法新值）必须在创建传输前报错。不要直接写 `process.env.X`；不要把统一选择替换回静态 `process.env` 或自己恢复 fallback。
- Node 路径固定为 `<context.moduleDir>/backend/hid-host.cjs` 的普通文件；`moduleDir` 缺失/主机缺失或不是普通文件时拒绝，不探测别的主机、DLL 或模拟传输。`mock` 不要求主机存在。当前只做存在/普通文件检查，不保证脚本可执行或签名。
- 若主机文件存在但 Electron `utilityProcess.fork` 失败/启动后退出，既有 `listDevices` 错误边界可能返回空 Node 快照而非整体 reject；测试应区分“激活前明确拒绝”和“启动失败返回空设备”。两条路径都禁止回退其他传输。

### 5.3 配置存储

- 统一使用 `kit/main/config-store.ts` 的 `ParsedConfigStore` 格式：

```json
{ "version": 2, "devices": { "<deviceId>": DeviceConfig }, "legacy"?: DeviceConfig }
```

- 不要自己另起一份 `device-config.json` 结构；新增字段必须同时更新 `@shared/config` 的类型、`createDefaultConfig()` 和旧配置迁移（`normalizeLoadedConfig`），保证老用户升级不丢配置。
- 机型目录结构：

```text
user-data/<brand>-<model>/
├─ device-config.json          # v2 按设备分节
├─ presets/perkey-presets.json
├─ imports/
└─ exports/
```

- 共享 GIF 素材库固定为 `user-data/gif-library/`（跨模块共享），不要在模块目录里再维护一份库；历史遗留库通过 `legacyGifLibraryDirs` 一次性合并。
- 文件写入要合并/原子（临时文件 + rename 或串行化），避免多 IPC 并发写坏 JSON；配置读写期间如有缓存，要保证 `apply`/`save`/`read` 一致。

### 5.4 命令表

通用键盘命令由 `kit/main/keyboard-commands.ts` 提供，**所有键盘模块共享同一套方法名**；页面和探针脚本都按这套名字调用：

| 分组 | 命令 |
|---|---|
| 首页 | `home.presentation` |
| 灯光 | `lighting.apply` / `lighting.frame` / `lighting.streamStop` / `lighting.streamStatus` / `lighting.musicStart` / `lighting.musicStop` / `lighting.musicStatus` / `lighting.gifStart` / `lighting.gifUpdate` / `lighting.gifStop` / `lighting.gifStatus` |
| 配置 | `config.read` / `config.apply` / `config.save` |
| 设置 | `settings.apply` / `settings.syncClock` / `settings.setWinLock` / `settings.factoryReset` / `device.readBattery` |
| 按键指派 | `keymap.apply` / `keymap.read` / `keymap.restoreLayer` / `keymap.restoreAll` |
| 输入 | `input.recordStart` / `input.recordStop` |
| GIF 素材库 | `gif.list` / `gif.import` / `gif.importPath` / `gif.prepare` / `gif.remove` / `gif.rename` |
| 逐键预设 | `perkey.listPresets` / `perkey.savePresets` / `perkey.importDialog` / `perkey.exportDialog` |
| 宏文件 | `macro.exportDialog` / `macro.importDialog` |

- 机型专属能力（例如 K98 的灯条 `strips`）通过 `extraCommands` 追加，方法名带模块前缀（如 `strip.*`），避免和通用命令冲突。
- 每个命令入口做参数校验：`deviceId` 为空/非字符串返回 `{success:false,message:'无效的设备 ID'}`（会抛错的查询类命令抛 `Error('无效的设备 ID')`）；payload 结构不对直接拒绝，不要半途修改状态。
- 长时间命令（键位写入、恢复出厂、屏幕发送）要有合理超时，transport 层的超时时间与宿主/侧车端命令开销匹配。
- 命令实现不直接触碰 Electron 窗口/托盘；需要对话框（导入/导出 JSON）用 `electron` 的 `dialog` 且默认目录落在模块的 `imports/` / `exports/`。

### 5.5 Node HID 宿主（`utilityProcess` 路线）

新机型推荐沿用 K98Pro 的 Node 路线（`module-src/keyboard-k98pro/main/node/`）：

- 宿主入口用 `kit/node/host-entry.ts` 的 `runJsonLineHost({logPrefix, modelFile, modelEnvVars, createHost})`，只提供自己的 `createHost` 和 `modelFile`；模型数据固定从 `backend/../data/models/<modelFile>` 读，支持 `--model` 和环境变量覆盖（仅调试用）。
- 通信协议：Main → 宿主发 `{id?, cmd, ...}` JSON 行；宿主通过 `parentPort.postMessage` / stdout 回 `{id, ok, message, ...}` 或事件 `{event, payload}`。新增命令要同时在宿主 `dispatch` 和 transport 里加处理，**既有命令名 / 参数名保持兼容**（如 `effect` / `static` / `perkey` / `stream_stop` / `music_start`），以便现有模块与测试保持可用。
- 设备身份规则（`K98Device.identityFor`）：序列号优先 → 无序列号时单有线+单无线按型号合并 → 同连接类别多把键盘按接口 path 消歧；`deviceId` 必须稳定（重启后仍能对上配置），格式 `kb:<hash>` 或 mock 的固定字面量。
- 机型配置（`DeviceModel`）：`data/models/<model>.json` 至少含 `id`、`displayName`、`wiredVid`、`wiredPid`、`wirelessVid`、`wirelessPid`、`layoutWidth`、`layoutHeight`、`ledCount`、`keys[]`（`code/label/x/y/w/h/ledIndex/hidUsage/layer`，屏幕机型加 `screen: {width,height,maxFrames,wirelessSupported}`）。`ledCount` 是协议/颜色/逐键校验的统一上限；`layoutWidth/Height` 与 `keys` 的坐标系一致。
- 流式输出统一走 `kit/node/stream-sink.ts`：每个 `deviceId` 独立帧槽与泵，`publish(deviceId, frame)` 由音乐/GIF 等生产者调用，`wiredPeriodMs()` 可覆盖有线泵周期；**不要**在机型代码里自起 `setInterval` 推 HID 帧。
- 协议细节集中到 `<model>-protocol.ts` / `<model>-device.ts`：常量帧、Report ID、Feature/Output 长度、延时与重试策略都放协议文件，transport/host 不散落魔法数。所有 Feature 写入要处理 Windows `error 121` 超时重试。
- 实时流（音乐、GIF）与静态/固件灯效互斥：启动任一生产者前停掉其它生产者并 `stream.clear()`；停止输出时恢复设备默认 `pageDelayMs` 并清空有线泵周期覆盖。
- 原生依赖（`koffi`、`loopback-capture`）通过宿主启动时的 `TWOINHUB_APP_PATH`/`NODE_PATH` 解析，别在 bundle 里打包原生二进制；`vite.main.config.ts` 里把二者列为 external。
- 输入钩子（宏录制、Win 键锁定）用 `kit/node/input-hooks.ts`；音频采集用 `kit/node/audio-capture.ts`（18ms tick / 23 段 FFT / 静音重启会话）；音乐渲染优先复用 `kit/node/music-tuning.ts` + `music-patterns.ts` + `music-visual.ts`，机型只提供 `LedKey` 坐标与图案子集。

### 5.6 Node HID 传输的现行约定（历史文件名保留）

- 传输文件与导出类已统一命名为 `main/transport/node-host-transport.ts` 与 `NodeHostTransport`，只接线 Node `utilityProcess` 主机或显式 `MockTransport`。设备字段 `transport` 只取 `node` / `mock`；不要再写回 `sidecar`。
- 选择只经 `kit/main/transport-mode.ts`：`selectKeyboardTransport()` 只接受 `node`、`mock`，`requireNodeKeyboardHost()` 只接受本模块普通文件 `backend/hid-host.cjs`；运行时用 `process.env` 读取模式快照，避免 Vite 静态替换。默认/`node` 不会因主机不存在而改用 mock 或 DLL；非法值直接报错。
- `mock` 是唯一离线模拟入口；无硬件验证前端/草稿/持久化时显式设置 `TWOINHUB_TRANSPORT=mock` 并使用隔离 `TWOINHUB_USER_DATA`，不要向真实主机发消息。只有 `node` 会 fork 且只 fork 当前模块自己的主机。
- 五型 G5（KS99、K98/MK75/K87/K75）的 Node 链路继续注入 `TWOINHUB_MODULE_ID` 与 `TWOINHUB_DEVICE_COORDINATION_DIR=<userDataDir>/device-coordination`，不要移除或替换成别的目录。K98Pro、S99 不注入这两个值，不要给它们添加身份环境。
- 旧 `.NET` 参考工程（`plugins/`、`src/` 等）已从仓库删除；不要新增 `.csproj` 或用 `dotnet build` 部署。模块清单用 `backend.entry: "backend/backend.cjs"`，不再交付 DLL。

---

## 6. 新增一个键盘模块的步骤

1. **收集机型数据**：确认有线/无线 `VID:PID`、UsagePage/Usage（命令、事件、屏幕）、`ledCount`、键位坐标与 `ledIndex`、HID 报告长度、屏幕规格、宏槽位数。写到 `modules/<ModuleDir>/data/models/<model>.json`。
2. **建源码目录** `twoinhub/module-src/keyboard-<model>/`：复制 `keyboard-k98pro`（K98Pro Node 路线）作为脚手架，并接入 `transport-mode.ts` 与该型固定 `backend/hid-host.cjs`；不要复制旧 .NET 插件作为运行依赖。然后改：
   - `shared/module.ts`（或 `src/module-meta.ts`）里的 `MODULE_ID`；
   - `shared/keyboard-layout.ts` / `src/data/catalog.ts` 的布局、LED 数、能力；
   - `main/backend.ts` 的 `createTransport`（Node 路线加 `hid-host` 入口）、`ledCount`、`macroSlots`、迁移选项；
   - 两份 `vite.config.ts` / `vite.main.config.ts` 的 `outDir` 到新模块目录。
3. **写 `module.json`**：`id`、`displayName`、`description`、`version`、`kind: "keyboard"`、`capabilities`、`frontend`、`backend`、`permissions`、`hidFilters`、`presentation.skins`、`openSource`。
4. **接协议**：实现/移植 `<model>-protocol.ts`、`<model>-device.ts`、`<model>-host.ts`（仅 Node 路线），在 `vite.main.config.ts` 输出 `backend.cjs`、`hid-host.cjs`、`gif-worker.cjs` 到该型模块目录。只暴露通用命令表里已有语义，机型特有能力走 `extraCommands`。
5. **构建**：前端与后端分别用该型 `vite.config.ts`、`vite.main.config.ts` 构建到 `modules/<ModuleDir>/{frontend,backend}`；不要用 `dotnet build` 部署。`npm run build:node-modules` 只定向重建各键盘模块 main 后端（K98Pro / S99 / KS99 / G5 / K108Pro）与诊断主进程，不包含前端或正式打包；打包模块用 `npm run pack:modules` 生成 `.2inmod`（仅接受 `.2inmod`）。
6. **验证**（见第 7 节）：先 `TWOINHUB_TRANSPORT=mock` 走 UI 全流程，再真机验证读写；跑隔离探针脚本回归。
7. **更新文档**：`twoinhub/README.md`、`docs/architecture.md` 的模块列表与适配说明；明确 Node/显式 mock 两种模式、禁止的回退路径与已知缺口。离线测试、遥测与契约验证不得写成真机验收。

---

## 7. 验证规范

- **不碰已安装版**：自动化/调试一律用隔离实例（独立 `TWOINHUB_USER_DATA` + 独立调试端口，例如 `_work/twoinhub/launch_node_probe.ps1` 的 9372），不要杀/抢已安装的 `D:\Program Files\2InHub`。
- **Mock 先行**：无硬件时 `TWOINHUB_TRANSPORT=mock`，检查前端页面、草稿/写入流程、配置持久化（确认没有发出真实 HID 帧）。
- **真机最小回归清单**：
  1. `device.list` 能看到设备（`id/name/connection/ledCount/transport/moduleId` 正确，mock 设备在正常模式被隐藏）；
  2. 基础/固件灯效点击即写、亮度/速度滑块防抖写；
  3. 逐键定色只本地草稿，点「写入键盘」才下发且回读一致；
  4. 音乐律动启停（OC/普通节奏、图案可切换、停止后冻结末帧/恢复默认）；GIF 启停（首帧静态、循环/非循环自然结束）；
  5. 按 `deviceId` 写入假设备后真实设备配置不变（配置隔离）；
  6. 切页/关闭页面后音乐/GIF 输出停止，无残留 `setInterval`/rAF；
  7. 按键指派写入/恢复、宏录制/写入、屏幕发送（如机型支持）、键盘设置（Tap/休眠/去抖/Win 锁/时钟同步，如机型支持）。
- **性能基线**：预览页静态/动画灯效不得出现每帧重启的 CSS transition；隐藏到托盘后预览 rAF 与状态轮询应停止或降到最小；用 `Performance.getMetrics` / 进程 CPU 采样确认。
- **类型与构建**：`tsc --noEmit -p module-src/<module>/tsconfig.json`、前端 `vite build`、后端 `vite main build` 全部通过；提交前 `git status` 确认没有把 `_work/`、`user-data/`、模块 zip 或私有测试数据带进来。
- **探针脚本**放在 `_work/twoinhub/`，用 CDP 调 `window.twoinhub.module.invoke(...)`；脚本里写清使用的端口和 userData，避免误连正式环境。

---

## 8. 常见坑（务必避免）

| 坑 | 后果 | 正确做法 |
|---|---|---|
| 前端 bundle 自带 React | 模块 hooks 异常 / 双实例 | `external: ['react','react-dom','react/jsx-runtime']` + globals |
| `process.env.X` 直接写进 backend | Vite 替换成 `{}`，环境变量读不到 | `Reflect.get(globalThis,'process')?.env` 或 `import { env } from 'node:process'` |
| `module.json` 的 `id` 与前端注册常量不一致 | Workspace 注册到错误 key，页面空白/报未注册 | 单一来源常量，构建前 grep 核对 |
| 模块目录当数据目录写 | 打包版只读/覆盖更新时丢数据 | 数据只写 `context.userDataDir` 下的型号目录或共享库 |
| 只有一份全局配置 / 在 transport 里存「当前 deviceId」 | 两把同型号键盘互相覆盖配置、串帧 | 配置按 `deviceId` 分节；每设备独立 StreamSink 泵 |
| `applyConfig` 里抛异常而不是返回 `ApplyResult` | 页面 unhandled rejection、状态不同步 | 校验失败返回 `{success:false,message}` |
| `.kb-key__cap` 基础样式带 `border-color` transition | 预览每帧重启数百个 transition，CPU 飙高 | 基础规则无 transition，平滑页面用 `.kb--smooth-colors` opt-in |
| 音乐/GIF 轮询和 rAF 无 `document.hidden` 守卫 | 隐藏到托盘仍持续消耗 CPU | 轮询与预览加隐藏守卫，隐藏时降频/停止 |
| 在模块里 `require('electron')` 或调壳 IPC | 违反 sandbox/边界，打包后不可用 | 只走 `window.twoinhub` 白名单或 `backend` 命令 |
| 改完源码不重新构建 `modules/` | 运行的是旧 bundle，改动「不生效」 | 改完按型运行对应 `vite build`，后端可定向 `npm run build:node-modules`，核对产物并跑离线回归 |
| 为 Node 模块填 `TWOINHUB_TRANSPORT=sidecar`/`auto`，或期待缺主机自动回退 mock/DLL | 现行契约会报错，不会静默降级 | 默认或显式 `node`；离线调试只能显式 `mock`；缺主机/类型不对先修复部署 |
| 未经确认改名灯效/页签/图案名 | 用户确认过的命名被破坏 | 现有 `catalog.ts` 文案为准；改名先问 |

---

## 9. 提交前检查清单

- [ ] `module.json` 字段齐全，`id` 与前端注册常量、部署目录名一致
- [ ] `capabilities`、`permissions`、`hidFilters`、`openSource` 与实际实现一致；没有为了绕过冲突删 `hidFilters`
- [ ] 前端只走 `window.twoinhub` / `bridge.ts`，没有 Node/Electron 直接依赖；React 外部化
- [ ] 后端只通过 `deviceId` 操作设备与配置；`ApplyResult` 失败不抛异常
- [ ] 新命令已在 `keyboard-commands.ts` 或 `extraCommands` 注册，并在 `bridge.ts` 声明
- [ ] 前后端 tsc + vite build 通过，`modules/<ModuleDir>` 产物已更新
- [ ] 隔离实例（mock 或独立 userData）验证通过；真机改动至少跑第 7 节最小清单
- [ ] 文档（README / architecture / 机型协议记录）已同步
