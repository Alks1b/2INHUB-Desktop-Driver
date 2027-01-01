# 2InHub

Electron + React + TypeScript 桌面驱动，当前版本 `0.1.1`（Alpha 测试阶段）；应用界面暂不支持英文。

> 项目总览、界面预览与功能特性见仓库根目录 [README.md](../README.md)；本文档保留完整开发与构建说明。

> 采用「Electron 壳 + 模块化设备后端 + Node `utilityProcess` HID 宿主」结构，仓库只保留 Electron 应用（旧 .NET 参考工程已删除）。现有模块：凌豹 K98Pro、凌豹 K108Pro（半成品）、VGN S99、红龙 KS99、凌豹 G5（一个包覆盖 K98 / MK75 / K87 / K75）、小米鼠标 X1、只读诊断模块。所有模块默认启动各自模块目录的 Node HID 宿主（`backend/hid-host.cjs`），只有显式 `TWOINHUB_TRANSPORT=mock` 用于离线调试；模块包只接受 `.2inmod`，目录名与 manifest 版本一致。**仅 K98Pro、S99、KS99、X1 等做过真机验证；S99 OC 标定、G5 / K108Pro 真机验收及部分参考布局仍未完成；本轮改动以离线验证为主。**

## 当前能力

- 设备模块（包名 = 目录名，版本与 `module.json` 一致）：
  - 键盘：`Lingbao-K98Pro-0.1.0`（功能基准）、`VGN-S99-0.1.2`、`Redragon-KS99-0.1.1`、`Lingbao-G5-0.1.0`（K98 / MK75 / K87 / K75 四型合并，K98 101 可见键 / MK75 81 / K87 87 / K75 82）、`Lingbao-K108Pro-0.1.0`（半成品）
  - 鼠标：`Xiaomi-X1-0.1.0`（小米鼠标 X1：配置、DPI、按键指派等）
  - 诊断：`TwoInHub-Diagnostics-0.1.0`（只读诊断模块）
  - G5 / K108Pro 的真机状态仍在持续验收中；G5 四型使用各自机型键表与显式 FN1、独立配置，皮肤资源归一化后随模块分发。
- 模块管理：启用/禁用、重新扫描、`.2inmod` 导入/覆盖安装、拖拽安装、双击 `.2inmod` 文件关联导入（安装版）、卸载用户模块、引用开源内容展示
- 键鼠工作台：灯效、逐键定色、按键改键、宏、键盘设置；鼠标模块提供对应鼠标工作台；G5 四型的按键指派按各自布局显示小棋盘，FN1 是本型显式表的只读参考解码。GIF 等高级流式输出仅作代码与 mock 层验证，不代表四型真机可用。
- **凌豹 G5 电量与灯区**：K98/MK75/K87/K75 使用合并后的 `Lingbao-G5-0.1.0` 模块，灯光页提供“灯条与侧灯”视图，键盘设置页预览右侧提供只读电量仪表卡（固定 236×214px，需点击“刷新电量”显式读取）。电量/灯区仅在离线模拟环境验证，**未在四型真机验收**；**K98Pro 不提供该能力**。
- GIF 灯效素材库共享；设备配置与配色预设按型号分别保存
- 主题与外观：壁纸/毛玻璃/深浅模式；全局设置：启动/关闭行为、界面缩放、性能模式、托盘、通知与备份等（设置页草稿 + 右上角「应用设置」，离开有未应用修改时弹窗确认）
- 首次启动风险提示弹窗（确认后可勾选不再显示）
- 关于页软件框架开源许可（可展开完整协议文本）
- 深色/浅色界面、自建 Tooltip 与 Radix UI 无头组件

## 技术栈

- **壳**：Electron 45（主进程/预加载 TypeScript，electron-vite 构建）
- **前端**：React 19 + Vite 8 + UnoCSS + lucide-react
- **设备链路**：所有模块默认走各自 Node `utilityProcess` HID 宿主（`module-src/*/main/node` 与共享 `kit/node`；原生依赖 koffi / loopback-capture）。模块传输类统一命名为 `NodeHostTransport`，设备 `transport` 字段只取 `node` 或 `mock`。S99 静态控制采用保守时序，有线 OC 当前实际固定 62 ms，**待 S99 真机按 `lastFrameSendMs` 校准**。后端只允许 Node 或显式 mock：默认/`node` 使用本模块的 `backend/hid-host.cjs`，禁止跨模块、DLL 或 mock 回退；`sidecar`、`auto`、未知值报错。所有模块都以独立的后端 bundle 部署，不交付 DLL
- **打包**：electron-builder（Windows NSIS / macOS DMG / Linux AppImage + deb）

## 目录

```text
2InHub-Electron-Driver/
├─ twoinhub/                       # Electron 应用
│  ├─ src/main/                    # 主进程、IPC、主题/设置/模块服务
│  ├─ src/preload/                 # contextBridge 白名单 API
│  ├─ src/shared/                  # IPC 契约、模块/主题/设备类型
│  ├─ src/renderer/                # 页面、模块宿主、样式与静态资源
│  ├─ module-src/                  # 键盘模块前后端源码
│  │  ├─ keyboard-k98pro/          # 凌豹K98Pro（main/node 为 Node HID 宿主）
│  │  ├─ keyboard-s99/             # VGN S99（默认 Node；有线 OC 待真机校准）
│  │  ├─ keyboard-ks99/            # 红龙 KS99（默认 Node）
│  │  ├─ keyboard-lingbao-g5/      # 凌豹 G5 系列合并模块（K75/K87/K98/MK75，无真机验收）
│  │  ├─ keyboard-k108pro/         # 凌豹 K108Pro（半成品）
│  │  ├─ mouse-xiaomi-x1/          # 小米鼠标 X1
│  │  ├─ diagnostics/              # 只读诊断模块
│  │  └─ kit/                      # 构建期共享 Node 宿主、音乐/键表库与主进程服务
│  ├─ resources/                   # 应用图标、内置 GIF 样本
│  ├─ docs/                        # 架构与模块开发文档
│  └─ out/                         # 构建输出（不入库）
├─ modules/                        # 已部署模块 + 打包产物（目录名与 manifest 版本一致）
│  ├─ Lingbao-K98Pro-0.1.0/        # 及 Lingbao-K98Pro-0.1.0.2inmod
│  ├─ Lingbao-G5-0.1.0/            # 及对应 .2inmod（覆盖 K98/MK75/K87/K75）
│  ├─ Lingbao-K108Pro-0.1.0/       # 及对应 .2inmod
│  ├─ VGN-S99-0.1.2/               # 及对应 .2inmod
│  ├─ Redragon-KS99-0.1.1/         # 及对应 .2inmod
│  ├─ Xiaomi-X1-0.1.0/             # 及对应 .2inmod
│  └─ TwoInHub-Diagnostics-0.1.0/  # 及对应 .2inmod
├─ user-data/                      # 便携运行数据（不入库）
└─ _work/                          # 本地临时资料（不入库）
```

## 环境要求

- Node.js ≥ 22（当前 v22）
- 运行与构建均不需要 .NET SDK：旧 C# 参考工程已删除，电脑端不需要安装 .NET，也没有 sidecar 可执行文件。
- Windows 打包/运行无需 Rust/MSVC Build Tools；`koffi` 与 `loopback-capture` 均带预编译二进制，会随生产依赖打进安装包
- `resources/icon.*` 为打包图标；开发构建不需要替换

## 常用命令

```bash
cd twoinhub
npm install

# 类型检查
npm run typecheck

# 类型检查 + 构建壳 + K98Pro + 小米鼠标 X1 模块前端/后端
npm run build

# 其它模块前后端（输出到 ../modules/<Name>-<version>/）
./node_modules/.bin/vite build --config module-src/keyboard-s99/vite.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-s99/vite.main.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-ks99/vite.config.ts
./node_modules/.bin/vite build --config module-src/keyboard-ks99/vite.main.config.ts
npm run build:keyboard-lingbao-g5
npm run build:keyboard-k108pro
npm run build:diagnostics

# 只重建各键盘模块的 Node 后端（backend.cjs、hid-host.cjs、gif-worker.cjs）
npm run build:node-modules

# 把 modules/ 下全部模块重新打成 .2inmod（输出到 ../modules/*.2inmod）
npm run pack:modules

# 以构建产物启动
npm run start

# 打包未装目录 / 安装包（默认仅内置只读诊断模块）
npm run package
npm run dist

# 无模块版本（不含任何 modules/）
npm run package:nomodules
npm run dist:nomodules
```

- 打包脚本只做 `npm run build && electron-builder …`，不执行 .NET 发布；`build:node-modules` 与兼容别名 `build:g5-node` 共用定向后端构建脚本（`kit/node/build-g5-enhanced.mjs`，文件名是历史名称），已包含 K98Pro / S99 / KS99 / G5 / K108Pro，随后再构建诊断模块主进程。
- 默认安装包只内置 `TwoInHub-Diagnostics`；键盘/鼠标设备模块不随主程序分发，用 `npm run pack:modules` 生成 `../modules/*.2inmod` 后单独提供，用户通过模块管理页或双击 `.2inmod` 导入。`electron-builder.s99.yml`、`electron-builder.g5-ks99.yml` 等旧组合配置仍保留作备选。
- 离线验证：
  - `npm run typecheck`（壳 node/web + K98Pro 模块）
  - `npm run test:device-transport`（10 项）、`npm run test:device-identity`（55 项）
  - `npm run test:hid-native`（9 项）、`npm run test:hid-virtual`（虚拟 HID 管道台架，5 场景）
  - `npm run test:mouse-x1`（26 项）
  - S99 协议：`node tests/s99/run.mjs tests/s99/s99-protocol.test.mjs`（30 项）
  - 其它模块类型检查：`npm run typecheck:module:lingbao-g5`、`npm run typecheck:module:k108pro`、`npm run typecheck:module:mouse-xiaomi-x1`、`npm run typecheck:diagnostics`、`npm run typecheck:device-identity`
  - 以上均为离线替身/合成主机/虚拟管道，不启动真实 HID 写入。
- 默认安装包输出到 `release/2InHub-<version>-win-x64.exe`；无模块安装包输出到 `release-nomodules/2InHub-<version>-win-x64-nomodules.exe`。

## 调试与运行

- 所有模块默认走各自真实设备链路（Node `utilityProcess` HID 宿主），无其他传输回退。传输环境变量取去空白、忽略大小写后的值；`TWOINHUB_TRANSPORT` 非空时优先，否则沿用 `BECODING_TRANSPORT`；仅 `node`、`mock` 合法（空白用默认 `node`），`sidecar`、`auto`、未知值直接报错。离线模拟调试必须显式使用：

```bash
TWOINHUB_TRANSPORT=mock npm run start
```

- 模拟模式下显示 `transport: 'mock'` 的虚拟设备，不向硬件下发，也不要求本机存在 `hid-host.cjs`；正常模式会自动过滤模拟设备。
- Node 模式要求本模块部署目录存在普通文件 `backend/hid-host.cjs`，缺失或类型不对会报错且不启动传输；若主机已存在但 Electron `utilityProcess.fork` 启动失败/退出，设备列表走既有 Node 传输边界返回空，不会回退到其他主机、DLL 或 mock。
- 模块目录只含 Node 后端；`koffi`/`loopback-capture` 原生依赖随打包配置携带，目标电脑不需要 .NET。`.2inmod` 是唯一接受的模块包格式，可拖入/选择导入，安装版注册 `.2inmod` 文件关联后可双击导入；导入后放到 `user-data/modules/` 使用真实设备。
- 隔离测试可指定独立数据目录：

```bash
TWOINHUB_TRANSPORT=mock TWOINHUB_USER_DATA=/path/to/test-profile npm run start
```

- 开发态默认用户数据目录为仓库根部的 `user-data/`；打包后为 `<exe 目录>/user-data/`。
- 用户数据按型号分目录保存（`lingbao-k98pro/`、`lingbao-k108pro/`、`vgn-s99/`、`redragon-ks99/`、`lingbao-k98/`、`lingbao-mk75/`、`lingbao-k87/`、`lingbao-k75/`、`xiaomi-x1/` 等），GIF 素材库 `gif-library/` 共享；配置存储按设备隔离（v2）。
- S99 有线 OC 仅代码、纯逻辑/主机测试与构建完成；模式只影响有线 OC。注意当前 `S99_WIRED_PACKET_DELAY_MS` 等于 200 ms，`S99_WIRED_OC_FLOOR_MS = 9 × (200 + 1) + 8 = 1817 ms`，`resolveS99WiredOcPeriodMs()` 恒被 62 ms 上限截断，即**目前实际固定 62 ms**（旧的 53–62 ms 推导已过时），**待 S99 真机按 `lastFrameSendMs` / pump 校准并修正公式**。真实 HID 标定需已授权硬件和人工确认。

## 文档
- [docs/architecture.md](docs/architecture.md)：进程分层、模块机制、数据目录、构建流程
- [docs/keyboard-plugin-dev-guide.md](docs/keyboard-plugin-dev-guide.md)：模块开发规范：清单、前后端契约、Node 宿主、验证清单
- [docs/hid-virtual-bench.md](docs/hid-virtual-bench.md)：虚拟 HID 命名管道验证台架（`tests/hid-virtual/`）

> 内部交接、历史调研和机型适配记录不随公开仓库分发。

## 常见问题

- **`Error: Electron uninstall` / 启动时找不到 Electron 可执行文件**  
  Electron 45 的二进制为懒下载，执行：
  ```bash
  npm run electron:install
  # 国内网络可先设置镜像：
  # PowerShell: $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
  # bash:       export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
  ```
  若仍失败，可下载 `electron-v<version>-win32-x64.zip` 解压到 `node_modules/electron/dist`，并写入 `node_modules/electron/path.txt` 为 `electron.exe`。

- **模块包是否提交？**  
  `.2inmod` 为分发产物，已在 `.gitignore` 中忽略，不随源码入库；需要时运行 `npm run pack:modules` 重新生成。

## 安全基线

- 渲染进程：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`
- preload 只暴露 `window.twoinhub` 白名单 API，不暴露 `ipcRenderer`
- 主窗口拦截 `window.open`，仅允许 `http/https` 外链交给系统浏览器
- `index.html` 设置 CSP；打包开启 ASAR
- 模块后端为受信任本地代码；`.2inmod` 安装前校验清单与路径