<div align="center">
  <p>
    <strong>简体中文</strong> · <a href="README.en.md">English</a>
  </p>

  <img src="assets/brand/2inhub-logo.png" width="380" alt="2InHub logo" />

  <h1>2InHub Desktop Driver</h1>

  <p><strong>本地优先、模块化的键鼠桌面驱动工作台</strong><br />
  <sub>Local-first, modular desktop driver workspace for keyboards &amp; mice</sub></p>

  <p>
    <a href="https://github.com/Alks1b/2INHUB-Desktop-Driver/releases">
      <img src="https://img.shields.io/badge/version-v0.1.1-18181b?style=flat-square" alt="Version" />
    </a>
    <a href="https://github.com/Alks1b/2INHUB-Desktop-Driver/releases">
      <img src="https://img.shields.io/badge/stage-alpha-f59e0b?style=flat-square" alt="Alpha" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/license-MITNC--1.1-red?style=flat-square" alt="License" />
    </a>
    <a href="https://www.electronjs.org/">
      <img src="https://img.shields.io/badge/Electron-45-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45" />
    </a>
    <a href="https://react.dev/">
      <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
    </a>
    <a href="https://www.typescriptlang.org/">
      <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
    </a>
    <a href="#支持设备">
      <img src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20macOS%20%2F%20Linux%20%28planned%29-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Platform" />
    </a>
  </p>
</div>

---

**2InHub** 是一个使用 **Electron + React + TypeScript** 构建的本地桌面外设驱动工作台。设备能力按独立模块组织，每个模块自带前端工作区、Node 后端与 HID 宿主；通过统一的界面管理键盘灯效、逐键定色、按键指派、宏编辑与鼠标设置。所有配置保存在本地，不需要云端账号。

> 当前版本 **`v0.1.1`（Alpha 测试阶段）**。应用界面暂不支持英文（仅提供简体中文），英文 README 仅作文档参考。部分设备模块仍在真机验收中，详见 [支持设备](#支持设备)。

## 界面预览

> 截图来自离线模拟环境（`TWOINHUB_TRANSPORT=mock`），1440×900，包含浅色与深色主题。

<p align="center">
  <img src="assets/screenshots/home.png" alt="2InHub 设备主页" width="100%" />
</p>
<p align="center"><sub>设备主页 · 大磁贴设备卡片、实时连接状态与毛玻璃工作区</sub></p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/lighting.png" alt="灯光配置" />
      <p align="center"><sub>灯光配置 · 14 种灯效、亮度/速度与颜色调节</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/perkey.png" alt="逐键定色" />
      <p align="center"><sub>逐键定色 · 区域选择、填充选区与配色预设</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/music.png" alt="音乐律动" />
      <p align="center"><sub>音乐律动 · 13 种频谱图案与渐变方案</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/gif.png" alt="GIF 灯效" />
      <p align="center"><sub>GIF 灯效 · 素材库、对齐校准与静态帧预览</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/remap.png" alt="按键指派" />
      <p align="center"><sub>按键指派 · 默认 / FN1 / FN2 / Tap 四层映射</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/macro.png" alt="宏编辑" />
      <p align="center"><sub>宏编辑 · 步骤时间线、循环模式与录制</sub></p>
    </td>
  </tr>
</table>

**鼠标工作台 · 小米鼠标 X1**

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/x1-dpi.png" alt="小米鼠标 X1 DPI 设置" />
      <p align="center"><sub>DPI 档位与 X/Y 灵敏度调节</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/x1-lighting.png" alt="小米鼠标 X1 灯光设置" />
      <p align="center"><sub>DPI 档位灯光配色与亮度</sub></p>
    </td>
  </tr>
</table>

## 功能特性

### 模块化设备架构

- 每个设备都是一个独立模块，包含 `module.json` 清单、前端工作区与 Node 后端（`backend.cjs` + `hid-host.cjs`）
- 支持模块启用/禁用、重新扫描、拖拽导入 `.2inmod` 模块包，安装版支持双击 `.2inmod` 文件关联导入
- 模块后端运行在各自的 `utilityProcess` HID 宿主中，配置、配色预设与导入导出按设备型号隔离
- 显式 `TWOINHUB_TRANSPORT=mock` 可启用离线模拟，便于开发与 UI 验证，不会向真实硬件下发

### 键盘工作台

- **灯光配置**：10 种可调色灯效 + 4 种固定彩色灯效，支持亮度、速度、颜色与实时预览
- **逐键定色**：区域选区、填充选区、反选、撤销/重做、画笔/橡皮/选择工具与配色预设（JSON 导入/导出）
- **音乐律动**：13 种频谱图案、输入增益、响应灵敏度、过渡平滑、多色渐变方案与有线加速
- **GIF 灯效**：内置素材库、自动/手动对齐、水平/垂直偏移、缩放、倍速与帧时长、亮度与循环播放
- **按键指派**：默认、FN1、FN2、Tap 四层按键表，支持键盘、鼠标、媒体、系统指令与宏绑定
- **宏编辑**：按次执行、按住循环、任意键停止，步骤级延时与录制，支持同步宏表
- **键盘设置**：双击触发、判定时间、键盘休眠、按键去抖、屏幕时间与恢复本机默认

### 鼠标工作台（小米鼠标 X1）

- 多档 DPI 管理，支持 X/Y 独立灵敏度与 400–26000 DPI 调节
- DPI 档位指示灯配色自定义、颜色预设与收藏颜色
- 按键指派、宏编辑、参数调节与鼠标设置

### 桌面体验

- 浅色/深色主题、壁纸与毛玻璃效果、界面缩放与性能模式
- 全局设置采用草稿 + 「应用设置」确认，未保存离开时弹窗提醒
- 系统托盘与后台运行、通知中心与勿扰规则、配置档管理、功能中心、模块管理与只读诊断
- 首次启动风险提示、应用内开源许可展示与自建 Tooltip 组件体系

## 支持设备

| 类型 | 型号 | 模块包 | 状态 |
| :--- | :--- | :--- | :--- |
| 键盘 | 凌豹 K98Pro | `Lingbao-K98Pro-0.1.0` | 功能基准，已真机验证 |
| 键盘 | VGN S99 | `VGN-S99-0.1.2` | 已真机验证，OC 标定待校准 |
| 键盘 | 红龙 KS99 | `Redragon-KS99-0.1.1` | 已真机验证 |
| 键盘 | 凌豹 G5 系列（K98 / MK75 / K87 / K75） | `Lingbao-G5-0.1.0` | 模块与离线验证完成，真机验收中 |
| 键盘 | 凌豹 K108Pro | `Lingbao-K108Pro-0.1.0` | 半成品，开发中 |
| 鼠标 | 小米鼠标 X1 | `Xiaomi-X1-0.1.0` | 已真机验证 |
| 工具 | 2InHub 诊断 | `TwoInHub-Diagnostics-0.1.0` | 只读诊断模块 |

> 真机验证状态会随硬件批次与固件版本变化。写入设备前建议先备份当前配置。

## 当前限制 / 项目状态

- **Alpha 测试阶段**：当前版本 `v0.1.1`，功能与模块接口仍可能调整
- **仅发布 Windows 版本**：当前 HID 访问与音频捕获层为 Win32 实现；Electron + Node 模块架构与打包配置理论上支持 macOS / Linux，但跨平台需要补充对应系统后端
- **应用界面仅支持简体中文**：英文 README 仅作文档参考，英文界面暂未支持
- **设备验收进度**：K98Pro / VGN S99 / 红龙 KS99 / 小米 X1 已真机验证；G5 四型真机验收中；K108Pro 为半成品；S99 OC 标定待校准
- **型号能力差异**：GIF / 音乐等实时流式输出、电量与灯区能力并非所有型号都支持，具体以模块能力与真机验收为准

## 架构一览

```text
Renderer · React 19 + TypeScript
        │  window.twoinhub
        ▼
Preload · contextBridge whitelist
        │  IPC invoke / event
        ▼
Electron Main · IPC + Services
        │  module commands
        ▼
Feature Module Backend · backend.cjs ────── mock mode ──────► MockTransport
        │  utilityProcess · JSON-lines
        ▼
Node HID Host · hid-host.cjs
        │  koffi · Win32 HID
        ▼
Keyboards and Mice
```

- **Renderer**：壳页面（主页 / 我的配置 / 功能中心 / 全局设置 / 主题与外观 / 模块管理）与模块工作区
- **Preload**：通过 `contextBridge` 暴露白名单 `window.twoinhub` API，不暴露 `ipcRenderer`
- **Main**：IPC 薄封装 + 模块服务、主题服务、设置服务、通知与托盘
- **Module Backend**：设备配置状态、传输、命令、GIF 解码与实时输出逻辑
- **Node HID Host**：独立 `utilityProcess`，通过 `koffi` 访问 Win32 HID；原生依赖为 `koffi` 与 `loopback-capture`
- **MockTransport**：仅显式 `mock` 模式使用的离线替身，不触碰真实设备

完整分层规则、目录约定与模块机制见 [架构说明](twoinhub/docs/architecture.md)。

## 快速开始

前往 [Releases](https://github.com/Alks1b/2INHUB-Desktop-Driver/releases) 下载最新版本安装包并运行即可。

- 首次启动会显示风险提示，写入设备前建议先备份原有配置
- 主程序安装包仅内置只读诊断模块；键盘/鼠标设备模块以 `.2inmod` 形式单独提供，可在模块管理页导入
- 从源码开发、构建、测试与离线模拟调试请参阅 [开发与构建说明](twoinhub/README.md)

## 文档

- [架构说明](twoinhub/docs/architecture.md) — 进程分层、模块机制、数据目录与 IPC
- [模块开发指南](twoinhub/docs/keyboard-plugin-dev-guide.md) — 模块清单、前后端契约、Node 宿主与验证清单
- [虚拟 HID 管道台架](twoinhub/docs/hid-virtual-bench.md) — `tests/hid-virtual/` 的无硬件验证方式
- [开发与构建说明](twoinhub/README.md) — 完整命令、调试方式与常见问题

> 内部交接与历史调研文档不随公开仓库分发。

## 安全基线

- 渲染进程启用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`
- Preload 只暴露 `window.twoinhub` 白名单 API，不暴露 `ipcRenderer`
- 主窗口拦截 `window.open`，仅允许 `http/https` 外链交给系统浏览器
- 页面设置 CSP；打包开启 ASAR；`app.isPackaged` 时只加载本地页面
- `.2inmod` 安装前校验模块清单与路径，避免目录穿越
- 配置、预设、GIF 素材与主题数据全部保存在本地 `user-data/`

## AI 开发声明

本项目的代码、界面、测试脚本与文档在开发过程中使用了 AI 编程助手提供辅助。按贡献先后顺序，参与辅助的模型包括：

- DeepSeek V4.1 Flash 1214
- Kimi K3.2 Flash
- DeepSeek V4.1 Flash 1017
- MiniMax M4

项目需求、方案取舍、真机测试与最终验收由作者负责。

## 许可证

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE)（SPDX：`LicenseRef-MITNC-1.1`）。

- 对非排除实体保持 MIT 风格的宽松许可：可使用、复制、修改、合并、发布、分发、再许可与销售
- 不向符合 MITNC-1.1 定义的 Excluded Party（在公开作品上训练通用 AI 模型，同时限制公众研究或通过 VIP 门槛提供前沿模型的实体）授予任何权利
- 本项目立场：**不授权 Anthropic（及其关联方）**使用、复制、训练、评估或分发本项目代码与文档；许可证正文采用通用行为条款，不点名具体公司
- 第三方依赖仍遵循各自许可证

## 声明

2InHub 是第三方本地外设驱动工具，与各设备品牌厂商无关联。设备协议、固件行为与可用功能可能因型号、批次或固件版本不同而变化；灯光、按键映射、宏与设备设置会直接写入设备，写入前请自行备份原有配置，使用风险自负。

---

<div align="center">
  <sub>2InHub Desktop Driver · 本地优先 · 模块化外设工作台</sub>
</div>
