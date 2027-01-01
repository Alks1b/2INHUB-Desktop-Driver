<div align="center">
  <p>
    <a href="README.md">简体中文</a> · <strong>English</strong>
  </p>

  <img src="assets/brand/2inhub-logo.png" width="380" alt="2InHub logo" />

  <h1>2InHub Desktop Driver</h1>

  <p><strong>Local-first, modular desktop driver workspace for keyboards &amp; mice</strong><br />
  <sub>Application UI currently Simplified Chinese only · English UI not supported yet</sub></p>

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
    <a href="#supported-devices">
      <img src="https://img.shields.io/badge/platform-Windows%20%C2%B7%20macOS%20%2F%20Linux%20%28planned%29-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Platform" />
    </a>
  </p>
</div>

---

**2InHub** is a local-first desktop peripheral driver workspace built with **Electron + React + TypeScript**. Device capabilities are organized as independent modules, each shipping its own frontend workspace, Node backend, and HID host. A unified interface manages keyboard lighting, per-key colors, key remapping, macro editing, and mouse settings. All configuration stays local — no cloud account is required.

> Current version: **`v0.1.1` (Alpha)**. The application UI is currently available in Simplified Chinese only; **English UI is not supported yet**. This English README is provided for documentation reference only. Some device modules are still undergoing hardware validation — see [Supported devices](#supported-devices).

## Screenshots

> Captured from the offline mock environment (`TWOINHUB_TRANSPORT=mock`), 1440×900, featuring both light and dark themes.

<p align="center">
  <img src="assets/screenshots/home.png" alt="2InHub device home" width="100%" />
</p>
<p align="center"><sub>Device home · large device cards, live connection status, and glassmorphism workspace</sub></p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/lighting.png" alt="Lighting settings" />
      <p align="center"><sub>Lighting · 14 effects, brightness/speed, and color controls</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/perkey.png" alt="Per-key coloring" />
      <p align="center"><sub>Per-key coloring · region selection, fill selection, and color presets</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/music.png" alt="Music sync" />
      <p align="center"><sub>Music sync · 13 spectrum patterns and gradient schemes</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/gif.png" alt="GIF lighting" />
      <p align="center"><sub>GIF lighting · asset library, alignment calibration, and static frame preview</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/remap.png" alt="Key remapping" />
      <p align="center"><sub>Key remapping · Default / FN1 / FN2 / Tap layers</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/macro.png" alt="Macro editor" />
      <p align="center"><sub>Macro editor · step timeline, loop modes, and recording</sub></p>
    </td>
  </tr>
</table>

**Mouse workspace · Xiaomi Mouse X1**

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/screenshots/x1-dpi.png" alt="Xiaomi Mouse X1 DPI settings" />
      <p align="center"><sub>DPI stages and X/Y sensitivity tuning</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/screenshots/x1-lighting.png" alt="Xiaomi Mouse X1 lighting settings" />
      <p align="center"><sub>DPI-stage indicator colors and brightness</sub></p>
    </td>
  </tr>
</table>

## Features

### Modular device architecture

- Every device is an independent module with a `module.json` manifest, frontend workspace, and Node backend (`backend.cjs` + `hid-host.cjs`)
- Enable/disable modules, rescan, drag-and-drop `.2inmod` packages, and double-click `.2inmod` file-association import in the installed build
- Module backends run in dedicated `utilityProcess` HID hosts; configuration, color presets, imports, and exports are isolated per device model
- Explicit `TWOINHUB_TRANSPORT=mock` enables an offline mock mode for development and UI verification without sending commands to real hardware

### Keyboard workspace

- **Lighting**: 10 tintable effects + 4 fixed-color effects with brightness, speed, color, and live preview
- **Per-key coloring**: region selection, fill selection, invert, undo/redo, brush/eraser/select tools, and color presets with JSON import/export
- **Music sync**: 13 spectrum patterns, input gain, responsiveness, transition smoothing, multi-color gradient schemes, and wired acceleration
- **GIF lighting**: built-in asset library, auto/manual alignment, horizontal/vertical offset, scaling, speed and frame duration, brightness, and loop playback
- **Key remapping**: Default, FN1, FN2, and Tap layers supporting keyboard, mouse, media, system commands, and macro bindings
- **Macro editor**: run-once, hold-to-loop, and any-key-stop modes with per-step delays, recording, and macro-table sync
- **Keyboard settings**: tap trigger and timing, keyboard sleep, key debounce, screen timeout, and restore-to-defaults

### Mouse workspace (Xiaomi Mouse X1)

- Multiple DPI stages with independent X/Y sensitivity and 400–26000 DPI adjustment
- Custom DPI-stage indicator colors, color presets, and saved colors
- Key remapping, macro editing, parameter tuning, and mouse settings

### Desktop experience

- Light/dark themes, wallpapers, glassmorphism effects, UI scale, and performance mode
- Global settings use a draft + **Apply settings** flow with an unsaved-changes prompt when leaving
- System tray and background running, notification center with Do Not Disturb rules, profile management, feature center, module management, and read-only diagnostics
- First-launch risk notice, in-app open-source license viewer, and a custom Tooltip component system

## Supported devices

| Type | Model | Module package | Status |
| :--- | :--- | :--- | :--- |
| Keyboard | Lingbao K98Pro | `Lingbao-K98Pro-0.1.0` | Reference implementation, hardware-verified |
| Keyboard | VGN S99 | `VGN-S99-0.1.2` | Hardware-verified; OC calibration pending |
| Keyboard | Redragon KS99 | `Redragon-KS99-0.1.1` | Hardware-verified |
| Keyboard | Lingbao G5 Series (K98 / MK75 / K87 / K75) | `Lingbao-G5-0.1.0` | Module and offline tests complete; hardware validation in progress |
| Keyboard | Lingbao K108Pro | `Lingbao-K108Pro-0.1.0` | Work in progress |
| Mouse | Xiaomi Mouse X1 | `Xiaomi-X1-0.1.0` | Hardware-verified |
| Tool | 2InHub Diagnostics | `TwoInHub-Diagnostics-0.1.0` | Read-only diagnostics module |

> Hardware validation status may vary with device batch and firmware version. Back up your current configuration before writing to a device.

## Current Limitations / Status

- **Alpha stage**: current version `v0.1.1`; features and module interfaces may still change
- **Windows only for now**: HID access and audio capture layers are currently Win32 implementations; the Electron + Node module architecture and packaging configs are theoretically portable to macOS / Linux, but cross-platform support would require dedicated backends for those systems
- **Simplified Chinese UI only**: the English README is documentation reference only; English UI is not supported yet
- **Device validation**: K98Pro / VGN S99 / Redragon KS99 / Xiaomi Mouse X1 are hardware-verified; G5 series hardware validation is in progress; K108Pro is a work in progress; S99 OC calibration is pending
- **Model-specific capabilities**: realtime streaming features such as GIF/music output, battery meter, and light zones are not available on every model; refer to each module's capabilities and hardware validation status

## Architecture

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

- **Renderer**: shell pages (Home / Profiles / Feature Center / Global Settings / Theme & Appearance / Modules) and module workspaces
- **Preload**: exposes the whitelisted `window.twoinhub` API through `contextBridge`; never exposes `ipcRenderer`
- **Main**: thin IPC wrappers plus module, theme, settings, notification, and tray services
- **Module Backend**: device configuration state, transport, commands, GIF decoding, and realtime output logic
- **Node HID Host**: dedicated `utilityProcess` accessing Win32 HID through `koffi`; native dependencies are `koffi` and `loopback-capture`
- **MockTransport**: offline stand-in used only in explicit `mock` mode and never touches real hardware

For full layering rules, directory conventions, and the module mechanism, see [Architecture](twoinhub/docs/architecture.md) (Simplified Chinese).

## Quick Start

Download the latest installer from [Releases](https://github.com/Alks1b/2INHUB-Desktop-Driver/releases) and run it.

- A risk notice is shown on first launch; back up existing device settings before writing
- The main installer bundles only the read-only diagnostics module; keyboard and mouse device modules are distributed separately as `.2inmod` packages and can be imported from Module Management
- For building from source, testing, and offline mock debugging, see the [Development & build guide](twoinhub/README.md) (Simplified Chinese)

## Documentation

- [Architecture](twoinhub/docs/architecture.md) — process layers, module mechanism, data directories, and IPC
- [Module development guide](twoinhub/docs/keyboard-plugin-dev-guide.md) — module manifest, frontend/backend contract, Node host, and validation checklist
- [Virtual HID pipe bench](twoinhub/docs/hid-virtual-bench.md) — hardware-free verification with `tests/hid-virtual/`
- [Development & build guide](twoinhub/README.md) — full commands, debugging, and FAQ

> The linked documentation is currently available in Simplified Chinese. Internal handoff notes and historical research documents are not distributed with this repository.

## Security Baseline

- Renderer runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`
- Preload exposes only the `window.twoinhub` whitelist API, never `ipcRenderer`
- Main window blocks `window.open`; only `http/https` external links are handed to the system browser
- CSP is set on the page; ASAR is enabled for packaging; packaged builds load only local pages
- `.2inmod` packages are validated for manifest and paths before installation to prevent directory traversal
- Configuration, presets, GIF assets, and theme data are stored locally under `user-data/`

## AI Development Statement

AI coding assistants were used to support the development of this project's code, UI, test scripts, and documentation. In order of contribution, the models involved were:

- DeepSeek V4.1 Flash 1214
- Kimi K3.2 Flash
- DeepSeek V4.1 Flash 1017
- MiniMax M4

Project requirements, technical decisions, hardware testing, and final acceptance are the responsibility of the author.

## License

This project is licensed under the [MIT + No Capture License (MITNC-1.1)](LICENSE) (SPDX: `LicenseRef-MITNC-1.1`).

- MIT-style permissions for non-excluded entities: use, copy, modify, merge, publish, distribute, sublicense, and sell
- No rights are granted to an Excluded Party as defined by MITNC-1.1 (entities training general-purpose AI models on publicly available works while restricting public research or VIP-gating frontier models)
- Position of this project: **Anthropic and its affiliates are not granted any rights** to use, copy, train on, evaluate, or distribute this project's code or documentation; the license text uses general conduct-based terms without naming specific companies
- Third-party dependencies remain under their respective licenses

## Disclaimer

2InHub is a third-party local peripheral driver tool and is not affiliated with any device manufacturer. Device protocols, firmware behavior, and available features may vary by model, batch, or firmware version. Lighting, key mappings, macros, and device settings are written directly to the device; back up existing configuration before writing. Use at your own risk.

---

<div align="center">
  <sub>2InHub Desktop Driver · Local-first · Modular device workspace</sub>
</div>
