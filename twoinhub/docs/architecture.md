# 架构说明

## 总览

当前工程是「Electron 壳 + 模块化设备后端 + Node `utilityProcess` HID 宿主」结构。现有模块：凌豹 K98Pro、VGN S99、红龙 KS99、凌豹 G5（K98 / MK75 / K87 / K75 四型合并）、凌豹 K108Pro（半成品）、小米鼠标 X1、只读诊断模块。

所有硬件模块默认由本模块后端启动自己的 `backend/hid-host.cjs`，承载 HID 访问、设备协议和实时输出逻辑；所有模块均为 Node-only 传输，只有显式 `mock` 用于离线调试。每个模块拥有独立的后端进程边界、设备表和配置目录，共享的 `kit/node` 在构建时打进各自 bundle。离线契约验证不等于真机验收。

```text
┌──────────────────────────────────────────────────────────────┐
│ Renderer（React 19 + TS）                                    │
│  壳页面：主页 / 我的配置 / 功能中心 / 全局设置 / 主题 / 模块  │
│  模块前端：ModuleWorkspace 加载 features 模块的入口资源      │
│        │ 只通过 window.twoinhub（src/shared/ipc.ts 白名单）  │
└────────┼─────────────────────────────────────────────────────┘
         │ IPC invoke / event
┌────────▼─────────────────────────────────────────────────────┐
│ Preload（src/preload/index.ts）                              │
│  contextBridge 暴露设备、模块、主题、全局设置等窄 API        │
└────────┼─────────────────────────────────────────────────────┘
         │ ipcMain.handle / webContents.send
┌────────▼─────────────────────────────────────────────────────┐
│ Main（src/main）                                              │
│  ipc/               薄封装：校验 + 转调 service              │
│  services/          ModuleService / ThemeService /           │
│                     SettingsService / Tray / Notifications   │
│  window.ts          主窗口创建与安全配置                     │
│  frame-rate.ts      按显示器刷新率限制渲染帧率               │
└────────┬─────────────────────────────────────────────────────┘
         │ require(modules/<id>/backend/backend.cjs).activate()
┌────────▼─────────────────────────────────────────────────────┐
│ Feature Module Backend（运行在主进程）                        │
│  commands：config.* / lighting.* / settings.* / gif.* ...    │
│  device：list / refresh / setConnected                       │
│  transport：本型 Node HID 主机或显式 MockTransport          │
│  worker_threads：GIF 解码/对齐（gif-worker.cjs）             │
└────────┬─────────────────────────────────────────────────────┘
         │ 模块 → 本模块 utilityProcess postMessage（JSON-lines）
┌────────▼─────────────────────────────────────────────────────┐
│ 本模块 Node HID Host（backend/hid-host.cjs）                │
│  koffi: Win32 HID 枚举 / Feature Report / Overlapped IO      │
│  设备协议、灯光/逐键/改键/宏/屏幕、GIF 与音乐引擎            │
│  键盘宏钩子、WASAPI 环回（FFT）                              │
└────────┬─────────────────────────────────────────────────────┘
         │ 显式 TWOINHUB_TRANSPORT=mock（离线调试，禁止下发硬件）
┌────────▼─────────────────────────────────────────────────────┐
│ 本模块 MockTransport（虚拟设备按型号隔离，无需 hid-host.cjs）│
└──────────────────────────────────────────────────────────────┘
```

## 目录结构

```text
2InHub-Electron-Driver/
├─ twoinhub/                       # Electron 应用
│  ├─ src/main/                    # 主进程、IPC、应用服务
│  ├─ src/preload/                 # contextBridge 白名单 API
│  ├─ src/shared/                  # DTO、IPC 通道、模块/主题/设置类型
│  ├─ src/renderer/                # React 页面、模块工作区、样式与资源
│  ├─ module-src/                  # 设备模块前后端源码
│  │  ├─ keyboard-k98pro/          # 凌豹 K98Pro
│  │  ├─ keyboard-s99/             # VGN S99
│  │  ├─ keyboard-ks99/            # 红龙 KS99
│  │  ├─ keyboard-lingbao-g5/      # 凌豹 G5 系列合并模块（K75/K87/K98/MK75）
│  │  ├─ keyboard-k108pro/         # 凌豹 K108Pro（半成品）
│  │  ├─ mouse-xiaomi-x1/          # 小米鼠标 X1
│  │  ├─ diagnostics/              # 只读诊断模块
│  │  └─ kit/                      # 共享 Node 主机、音乐/键表库与主进程服务
│  ├─ resources/                   # 应用图标、内置 GIF 样本
│  ├─ docs/                        # 架构与模块开发文档
│  └─ out/                         # electron-vite 构建输出（不入库）
├─ modules/                        # 已部署模块 + .2inmod（目录名与 manifest 版本一致）
├─ user-data/                      # 便携运行数据（不入库）
└─ _work/                          # 本地临时资料（不入库）
```

## 各层规则

| 层 | 负责 | 禁止 |
|---|---|---|
| `src/shared` | DTO、IPC 通道名、事件名、`TwoInHubApi`、模块描述符 | 不 import Electron / Node / React |
| `src/main/ipc` | 参数校验、调用 service、返回纯对象 | 不写设备协议/业务逻辑 |
| `src/main/services` | 模块扫描/加载、主题、全局设置、窗口/托盘等应用服务 | 不直接操作 DOM 或 preload |
| `src/preload` | 将 `TwoInHubApi` 映射为 `ipcRenderer` 白名单方法 | 不暴露通用 `ipcRenderer` |
| `module backend` | 某设备的配置状态、传输、命令、GIF 解码 | 不直接操作页面 DOM |
| `module frontend` | 某设备的工作区页面 | 不直接 `require('electron')` |
| `src/renderer` | 壳页面、模块宿主、状态、样式 | 不直接碰 Node / HID |

## 模块机制

- **扫描**：`ModuleService` 扫描内置 `modules/`（开发态在仓库根目录，打包后在 `resources/modules`）和用户目录 `<userData>/modules`；同 ID 的用户模块覆盖内置模块。默认安装包只内置只读诊断模块，键盘/鼠标设备模块以 `.2inmod` 单独分发并从用户目录加载；内置模块的 `extraResources` 清单在 `electron-builder*.yml`，打包后的模块目录须与开发态目录结构一致。各模块均为独立 Node 后端，不携带 DLL。
- **清单**：每个模块目录提供 `module.json`，声明 `id`、`displayName`、`capabilities`、`frontend`、`backend`、`hidFilters`、`skins`、`openSource` 等。当前模块 ID 采用品牌命名空间 `twoinhub.keyboard.<brand>.<model>`，旧 ID 由 `LEGACY_MODULE_ID_ALIASES` 自动迁移。
- **启停**：启用/禁用状态保存在 `<userData>/modules-config.json` 的 `disabled` 列表；禁用后卸载后端命令与设备提供者。
- **后端入口**：模块 `backend/backend.cjs` 导出 `activate(context)`，返回 `{ commands, device, dispose }`；硬件模块各自还输出 `backend/hid-host.cjs` 作为 utilityProcess 入口（共享代码由各 bundle 携带）。`context` 提供 `moduleId`、`moduleDir`、`userDataDir`、`resourcesDir`、`modulesDir`、`repoRoot`、`isPackaged`、`emit`、`emitDeviceChanged`。
- **IPC**：页面通过 `window.twoinhub.module.invoke(moduleId, method, ...args)` 调模块命令，通过 `window.twoinhub.module.on(moduleId, event, listener)` 订阅事件。模块前端资源由主进程注册的 `2inhub-module://` 协议提供。
- **设备列表**：主进程汇总各模块后端的设备提供者；设备带 `moduleId`。工作区挂载时 preload 用 `device.setScope(moduleId)` 将设备列表/事件限定到当前模块。
- **Mock 过滤与选择**：`transport: 'mock'` 的模拟设备默认不显示；只有显式选择 `mock` 时进入离线调试，显示模拟设备且不向真实硬件下发。选择规则集中在 `kit/main/transport-mode.ts`：默认/`node` 固定用本模块 `backend/hid-host.cjs`，`mock` 不检查或加载主机，其他模式报错。
- **模块导入**：`module-archive.ts` 负责 `.2inmod` 模块包校验/解压/覆盖安装；模块管理页支持拖入 `.2inmod`、启用禁用、重载、打开目录和卸载用户模块。模块包是标准 ZIP 容器但只接受 `.2inmod` 后缀，`npm run pack:modules` 会把 `../modules/` 下的当前模块目录打包成 `.2inmod`。安装版通过 `electron-builder.yml` 的 `fileAssociations` 注册 `.2inmod` 文件关联；主进程从启动参数、`second-instance` 与 macOS `open-file` 收集 `.2inmod` 路径，校验并安装后导航到模块页，覆盖已有模块时使用原生确认框。

## 设备模块内部

设备模块由 `module-src/<module>/` 构建，输出到 `modules/<模块目录>/{frontend,backend,data,assets}`。

- `backend.ts` 根据 `moduleId` 得到型号目录：
  - `twoinhub.keyboard.lingbao.k98pro` → `lingbao-k98pro`
  - `twoinhub.keyboard.vgn.s99` → `vgn-s99`
  - `twoinhub.keyboard.redragon.ks99` → `redragon-ks99`
  - `twoinhub.keyboard.lingbao.k108pro` → `lingbao-k108pro`
  - `twoinhub.keyboard.lingbao.g5` 下的 K98 / MK75 / K87 / K75 → `lingbao-k98` / `lingbao-mk75` / `lingbao-k87` / `lingbao-k75`
  - `twoinhub.mouse.xiaomi.x1` → `xiaomi-x1`
- 每个模块后端把 `device-config.json`、`presets/perkey-presets.json`、`imports/`、`exports/` 放在自己的型号目录；主进程配置存储使用 v2 格式，每次按设备隔离并可由旧的单份配置回退迁移。GIF 素材库统一使用共享的 `<userData>/gif-library/`。
- `GifService` 每次从磁盘读取共享素材库索引，避免多个模块各自缓存导致不同步；旧的 `vgn-s99/gif-library/` 会在 S99 初始化时合并进共享库。
- 传输选择统一：各 `backend.ts` 先调用 `requireNodeKeyboardHost(context.moduleDir)` 再启动**本模块部署目录**的 `backend/hid-host.cjs`（Electron `utilityProcess`，通过 postMessage 收发 JSON-lines 协议）。传输类与文件名统一为 `NodeHostTransport` / `node-host-transport.ts`，设备 `transport` 字段只取 `node` 或 `mock`。环境变量在运行时读取；`TWOINHUB_TRANSPORT` 去空白且非空优先，否则取 `BECODING_TRANSPORT`，忽略大小写；仅 `node`、`mock` 合法，都空白时默认 `node`。显式非法值直接报错，不降级。`mock` 只走该型 `MockTransport`，不需要主机。Node 的路径缺失/空白 `moduleDir`/主机缺失或非普通文件在激活时拒绝，且不尝试其他主机、DLL 或 mock。G5（KS99、K98/MK75/K87/K75）通过环境注入 `TWOINHUB_MODULE_ID` 与该型 `<userData>/device-coordination`；K98Pro、S99 不注入身份变量。
- 各机型 Node HID 宿主位于 `module-src/<module>/main/node/`，共享的 Win32 HID 原生封装、流式输出、音乐/键位编解码位于 `module-src/kit/node/`。具体协议、灯光/逐键/改键/宏/屏幕、GIF/音乐、输入钩子与电量实现以源码为准；离线验证通过后再做真机验收。
- 原生模块由 electron-builder 自动解包到 `resources/app.asar.unpacked/node_modules/`（`koffi`/`@koromix/koffi-win32-x64`/`loopback-capture`），hid-host 通过 `TWOINHUB_APP_PATH` 用 `createRequire(app.asar/package.json)` 解析这些依赖。
- 共享代码在构建时打进各自的宿主。修改 `kit/node` 后，在 `twoinhub/` 运行 `npm run test:hid-native`、`npm run test:hid-virtual`、`npm run test:device-transport` 与 `npm run build:node-modules`。后者同时重建 K98Pro、VGN S99、红龙 KS99、凌豹 G5、K108Pro 的 `hid-host.cjs` 及诊断 `diag-worker.cjs`，不构建前端或外壳。已有 `.2inmod` 包、安装包和已安装目录必须重新打包或更新模块才会生效。
- K98Pro 与 KS99 后端有 `device-config.json` 旧位置迁移：首次启动会把根目录旧配置/预设移到 `lingbao-k98pro/`；更早的 `%APPDATA%` 数据由主进程 `migrateLegacyUserData` 迁入型号目录。

## 用户数据目录

开发态默认 `<仓库>/user-data/`，打包后为 `<exe 目录>/user-data/`；可用 `TWOINHUB_USER_DATA`（兼容 `BECODING_USER_DATA`）覆盖，用于隔离测试。

```text
user-data/
├─ gif-library/                 # 共享 GIF 素材 + index.json
├─ wallpapers/                  # 用户导入壁纸
├─ modules/                     # 用户导入模块
├─ settings.json                # 驱动全局设置
├─ theme.json                   # 主题/壁纸/毛玻璃配置
├─ modules-config.json          # 模块禁用列表
├─ lingbao-k98pro/
│  ├─ device-config.json        # 灯光/逐键/改键/宏/屏幕/设置
│  ├─ presets/perkey-presets.json
│  ├─ imports/
│  └─ exports/
├─ vgn-s99/
│  └─ ...
├─ redragon-ks99/
│  └─ ...
├─ lingbao-k108pro/
├─ xiaomi-x1/
├─ lingbao-k98/                  # 以下四型同结构，独立于 K98Pro
├─ lingbao-mk75/
├─ lingbao-k87/
└─ lingbao-k75/
```

`user-data/` 不提交到 Git；GIF、壁纸、主题、全局设置和模块目录属于应用级共享数据，键盘配置与预设按型号隔离。

## IPC 概览

通道名与类型见 `src/shared/ipc.ts`，主要分组：

- `app:*`：应用信息、打开数据目录、复制诊断信息；
- `window:*`：最小化/最大化/关闭；
- `device:*`：设备列表、刷新、模拟连接状态、`device:changed`；
- `module:*`：模块列表、命令调用、事件、启停、重载、导入 `.2inmod`、诊断、卸载、打开目录、`module:changed`；
- `theme:*`：主题读写、导入/删除壁纸；
- `settings:*`：全局设置读写、测试通知。

## 构建与运行

```bash
cd twoinhub
npm install

# 类型检查
npm run typecheck

# 构建壳 + 凌豹K98Pro 模块（typecheck + build:keyboard-k98pro + electron-vite build）
npm run build

# 其它模块前后端（输出到根目录 modules/<Name>-<version>/）
./node_modules/.bin/vite build --config module-src/keyboard-s99/vite.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-s99/vite.main.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-ks99/vite.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-ks99/vite.main.config.ts
npm run build:keyboard-lingbao-g5
npm run build:keyboard-k108pro
npm run build:diagnostics
# 仅重建各键盘模块目录的 Node 后端（共享脚本按型调用自己的 Vite main 配置）
npm run build:node-modules
# 重新打包全部 .2inmod
npm run pack:modules

# 启动（调试模拟）
TWOINHUB_TRANSPORT=mock npm run start
```

各模块的正式后端由各自的 `vite.main.config.ts` 生成，模块包 `modules/*.2inmod` 是分发产物，已在 `.gitignore` 中忽略，可用 `npm run pack:modules` 重新打包。

### 打包

```bash
cd twoinhub
# 默认打包（npm run build 后调用 electron-builder；仅内置只读诊断模块）
npm run package
npm run dist

# 无模块版本（只有壳、共享资源，不包含 modules/）
npm run package:nomodules
npm run dist:nomodules
```

- `electron-builder.yml` 的 `extraResources` 仅内置 Diagnostics 的 `module.json`、`frontend`、`backend`；键盘/鼠标设备模块（K98Pro、G5、小米鼠标 X1、S99、KS99、K108Pro）通过 `npm run pack:modules` 生成 `.2inmod` 单独分发，不随主程序打包。旧的 `electron-builder.s99.yml`、`electron-builder.g5-ks99.yml` 组合配置仍保留作备选；无模块配置仅带 `resources/`。共享后端定向构建为 `build:node-modules`（`build:g5-node` 保留为同实现别名）。
- `package.json` 的运行时依赖仅保留 `koffi` 与 `loopback-capture`（前端依赖由 Vite 打进渲染包，仍在 devDependencies）。
- `electronDist` 指向本地 `node_modules/electron/dist`，打包不依赖联网下载 Electron。
- 打包产物输出到 `release/` 或 `release-nomodules/`（已忽略，不入库）。无模块版本导入 `.2inmod` 后会放进 `<userData>/modules/`，各模块仍只走自身 Node 主机或显式 mock。

## 扩展一个新的设备模块

1. 选择权限链：新 Node 型号可复用 `kit/node`，统一复用 `kit/main/transport-mode.ts` 的 Node/mock 选择和本模块固定 `backend/hid-host.cjs` 约定。
2. 在 `twoinhub/module-src/` 复制现有模块源码或创建独立目录，替换键位布局、灯效目录、模型数据与皮肤；机型数据、预览参考和显示标签不要混为一份数据；
3. 在 `modules/<品牌-型号-版本>/module.json` 写入带品牌命名空间的模块 ID、HID 过滤、`openSource`、能力与详情；
4. 构建前端与后端（Node 主机由本型 `vite.main.config.ts` 产出）并部署到 `modules/`，用隔离 `TWOINHUB_USER_DATA` + 显式 `TWOINHUB_TRANSPORT=mock` 验证加载与页面；
5. 在真实硬件上逐项验证后再开启默认连接。

## 安全基线

- 渲染进程：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`；
- preload 只暴露 `TwoInHubApi`，不暴露 `ipcRenderer`；
- 主窗口拦截 `window.open`，仅允许 `http/https` 外链交给系统浏览器；
- CSP 见 `src/renderer/index.html`；
- `app.isPackaged` 时只加载本地 `out/renderer/index.html`，不加载远程内容；
- 模块后端是受信任的本地代码，由主进程加载；`.2inmod` 安装前需校验清单与路径，避免目录穿越。
