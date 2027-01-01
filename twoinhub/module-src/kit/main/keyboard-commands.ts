import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { dialog } from 'electron'

import type { MacroSlot, PerKeyPreset } from '@shared/config'
import type {
  ConfigApplyRequest,
  GifEngineStartRequest,
  GifEngineUpdateRequest,
  KeymapApplyRequest,
  LightingApplyRequest,
  LightingFrameRequest,
  MacroFileItem,
  MusicEngineStartRequest,
  ScreenSendRequest,
  SettingsApplyRequest,
} from '@shared/device'
import type { GifPrepareRequest } from '@shared/gif'
import { buildMacroFile, normalizeMacroFile } from '@shared/macro-file'
import { BACKGROUND_STATE_COMMAND, BACKGROUND_STOP_COMMAND } from '@shared/module'

import type { G5ZoneWriteRequest } from './transport'
import type { DeviceService } from './device-service'
import type { GifService } from './gif-service'
import { pickScreenImage } from './screen-import'

type CommandHandler = (...args: unknown[]) => unknown

export interface KeyboardModuleDeps {
  deviceService: DeviceService
  gifService: GifService
  dataDir: string
  /** Max LED index accepted in per-key presets (defaults to 凌豹K98Pro's 119 LEDs). */
  ledCount?: number
  /** Max macro slots written to the firmware (defaults to 15; S99 supports 16). */
  macroSlots?: number
}

function normalizePresets(value: unknown, maxLed: number): PerKeyPreset[] {
  if (!Array.isArray(value)) return []
  const result: PerKeyPreset[] = []
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue
    const item = raw as { name?: unknown; Name?: unknown; colors?: unknown; Colors?: unknown }
    const rawName = item.name ?? item.Name
    const name = typeof rawName === 'string' ? rawName.trim() : ''
    const colorsRaw = item.colors ?? item.Colors
    if (!name || typeof colorsRaw !== 'object' || colorsRaw === null) continue
    const colors: Record<number, string> = {}
    for (const [ledText, color] of Object.entries(colorsRaw as Record<string, unknown>)) {
      const led = Number(ledText)
      if (!Number.isInteger(led) || led < 0 || led >= maxLed) continue
      if (typeof color !== 'string') continue
      if (!/^#[0-9a-fA-F]{6}$/.test(color)) continue
      colors[led] = color.toUpperCase()
    }
    if (Object.keys(colors).length === 0) continue
    result.push({ name, colors })
  }
  return result
}

function perKeyPresetsPath(dataDir: string): string {
  return join(dataDir, 'presets', 'perkey-presets.json')
}

async function loadPerKeyPresets(dataDir: string, maxLed: number): Promise<PerKeyPreset[]> {
  try {
    const raw = await readFile(perKeyPresetsPath(dataDir), 'utf8')
    return normalizePresets(JSON.parse(raw), maxLed)
  } catch {
    return []
  }
}

async function savePerKeyPresets(dataDir: string, presets: PerKeyPreset[], maxLed: number): Promise<void> {
  const clean = normalizePresets(presets, maxLed)
  const file = perKeyPresetsPath(dataDir)
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(clean, null, 2), 'utf8')
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
}

async function importPerKeyPresetsDialog(dataDir: string, maxLed: number): Promise<PerKeyPreset[] | null> {
  const importsDir = join(dataDir, 'imports')
  await mkdir(importsDir, { recursive: true })
  const result = await dialog.showOpenDialog({
    title: '导入配色预设',
    defaultPath: importsDir,
    filters: [{ name: '2InHub 配色预设 (*.json)', extensions: ['json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const raw = await readFile(result.filePaths[0], 'utf8')
  const parsed: unknown = JSON.parse(raw)
  const incoming = normalizePresets(Array.isArray(parsed) ? parsed : [parsed], maxLed)
  if (incoming.length === 0) throw new Error('文件中没有可用的配色预设')
  return incoming
}

async function exportPerKeyPresetsDialog(dataDir: string, presets: PerKeyPreset[], maxLed: number): Promise<string | null> {
  const clean = normalizePresets(presets, maxLed)
  if (clean.length === 0) throw new Error('当前没有可导出的配色预设')
  const exportsDir = join(dataDir, 'exports')
  await mkdir(exportsDir, { recursive: true })
  const result = await dialog.showSaveDialog({
    title: '导出配色预设',
    defaultPath: join(exportsDir, '2inhub-perkey-colors.json'),
    filters: [{ name: '2InHub 配色预设 (*.json)', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  // Keep the same JSON shape as 旧版「配色预设」exports: [{ "Name": "...", "Colors": { led: "#RRGGBB" } }]
  const wpfShape = clean.map((preset) => ({ Name: preset.name, Colors: preset.colors }))
  await writeFile(result.filePath, JSON.stringify(wpfShape, null, 2), 'utf8')
  return result.filePath
}

async function exportMacrosDialog(dataDir: string, macro: MacroSlot, macroSlots: number): Promise<string | null> {
  if (!macro || typeof macro !== 'object') throw new Error('未选择要导出的宏')
  const file = buildMacroFile([macro])
  if (file.macros.length === 0) throw new Error('未选择要导出的宏')
  const macroIndex = typeof macro.id === 'string' && /^M\d+$/.test(macro.id) ? Number(macro.id.slice(1)) : 0
  const slotId = macroIndex >= 1 && macroIndex <= macroSlots ? macro.id : 'macro'
  const rawName = typeof macro.name === 'string' && macro.name.trim() ? macro.name.trim() : slotId
  const safeName = rawName.replace(/[<>:"/\\|?*]/g, '-').slice(0, 20) || slotId
  const exportsDir = join(dataDir, 'exports')
  await mkdir(exportsDir, { recursive: true })
  const result = await dialog.showSaveDialog({
    title: '导出当前宏',
    defaultPath: join(exportsDir, `2inhub-macro-${safeName}.json`),
    filters: [{ name: '2InHub 宏配置 (*.json)', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, JSON.stringify(file, null, 2), 'utf8')
  return result.filePath
}

async function importMacrosDialog(dataDir: string): Promise<MacroFileItem[] | null> {
  const importsDir = join(dataDir, 'imports')
  await mkdir(importsDir, { recursive: true })
  const result = await dialog.showOpenDialog({
    title: '导入宏',
    defaultPath: importsDir,
    filters: [
      { name: '2InHub 宏配置 (*.json)', extensions: ['json'] },
      { name: '所有文件 (*.*)', extensions: ['*'] },
    ],
    properties: ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const raw = await readFile(result.filePaths[0], 'utf8')
  const parsed: unknown = JSON.parse(raw)
  const incoming = normalizeMacroFile(parsed)
  if (incoming.length === 0) throw new Error('文件中没有可用的宏')
  return incoming
}

/**
 * Keyboard feature-module command map.
 * The driver shell only knows `module.invoke(moduleId, method, ...args)`; all keyboard
 * protocol/config/dialog commands live behind this module boundary.
 */
export function createKeyboardModuleCommands(deps: KeyboardModuleDeps): Record<string, CommandHandler> {
  const { deviceService, gifService, dataDir } = deps
  const maxLed = Math.max(1, Math.min(256, deps.ledCount ?? 119))
  const macroSlots = Math.max(1, Math.min(99, deps.macroSlots ?? 15))
  const importsDir = join(dataDir, 'imports')

  return {
    'home.presentation': async (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) return { skinIndex: null }
      try {
        const config = await deviceService.readConfig(deviceId)
        return { skinIndex: config.settings.productColor ?? null }
      } catch {
        return { skinIndex: null }
      }
    },

    'lighting.apply': (payload) => deviceService.applyLighting(payload as LightingApplyRequest),
    'lighting.frame': (payload) => {
      const request = payload as LightingFrameRequest
      if (
        request &&
        typeof request.deviceId === 'string' &&
        request.colors &&
        typeof request.colors === 'object'
      ) {
        deviceService.sendFrame(request.deviceId, request.colors)
      }
    },
    'lighting.streamStop': (deviceId) => {
      if (typeof deviceId === 'string') deviceService.stopStream(deviceId)
    },
    'lighting.streamStatus': (deviceId) => deviceService.streamStatus(String(deviceId ?? '')),
    'lighting.musicStart': (payload) => {
      const request = payload as MusicEngineStartRequest
      if (!request || typeof request.deviceId !== 'string' || !request.config) {
        return Promise.resolve({ success: false, message: '无效的音乐律动请求' })
      }
      return deviceService.musicStart(request.deviceId, request.config)
    },
    'lighting.musicStop': (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) {
        return Promise.resolve({ success: false, message: '无效的设备 ID' })
      }
      return deviceService.musicStop(deviceId)
    },
    'lighting.musicStatus': (deviceId) =>
      deviceService.musicStatus(typeof deviceId === 'string' ? deviceId : ''),
    'lighting.gifStart': (payload) => {
      const request = payload as GifEngineStartRequest
      if (
        !request ||
        typeof request.deviceId !== 'string' ||
        !request.config ||
        !request.data ||
        !Array.isArray(request.data.frames) ||
        !Array.isArray(request.data.leds) ||
        !Array.isArray(request.data.delays)
      ) {
        return Promise.resolve({ success: false, message: '无效的 GIF 灯效请求' })
      }
      return deviceService.gifStart(request.deviceId, request.config, request.data)
    },
    'lighting.gifUpdate': (payload) => {
      const request = payload as GifEngineUpdateRequest
      if (!request || typeof request.deviceId !== 'string' || !request.config) {
        return Promise.resolve({ success: false, message: '无效的 GIF 灯效请求' })
      }
      const seekFrame =
        typeof request.seekFrame === 'number' && Number.isFinite(request.seekFrame)
          ? Math.max(0, Math.round(request.seekFrame))
          : undefined
      return deviceService.gifUpdate(request.deviceId, request.config, seekFrame)
    },
    'lighting.gifStop': (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) {
        return Promise.resolve({ success: false, message: '无效的设备 ID' })
      }
      return deviceService.gifStop(deviceId)
    },
    'lighting.gifStatus': (deviceId) =>
      deviceService.gifStatus(typeof deviceId === 'string' ? deviceId : ''),
    [BACKGROUND_STATE_COMMAND]: async (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) {
        return { musicRunning: false, gifRunning: false }
      }
      const [music, gif] = await Promise.all([
        deviceService.musicStatus(deviceId).catch(() => null),
        deviceService.gifStatus(deviceId).catch(() => null),
      ])
      return {
        musicRunning: Boolean(music?.running),
        gifRunning: Boolean(gif?.running),
      }
    },
    [BACKGROUND_STOP_COMMAND]: async (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) {
        return { success: false, message: '无效的设备 ID' }
      }
      const [music, gif] = await Promise.all([
        deviceService.musicStop(deviceId).catch(() => null),
        deviceService.gifStop(deviceId).catch(() => null),
      ])
      const ok = Boolean(music?.success || gif?.success)
      return {
        success: ok,
        message: ok ? '已停止后台输出' : music?.message || gif?.message || '停止后台输出失败',
      }
    },

    'screen.pickImage': (filePath, gifRange) => {
      const range =
        gifRange && typeof gifRange === 'object'
          ? {
              start: Number((gifRange as { start?: unknown }).start) || 0,
              count: Number((gifRange as { count?: unknown }).count) || 40,
            }
          : undefined
      return pickScreenImage(
        typeof filePath === 'string' && filePath.length > 0 ? filePath : undefined,
        range,
        importsDir,
      )
    },
    'screen.send': (payload) => {
      const request = payload as ScreenSendRequest
      if (
        !request ||
        typeof request.deviceId !== 'string' ||
        !Array.isArray(request.frames) ||
        request.frames.some((frame) => typeof frame !== 'string')
      ) {
        return Promise.resolve({ success: false, message: '无效的屏幕下发请求' })
      }
      return deviceService.sendScreen(
        request.deviceId,
        request.frames,
        Number(request.intervalMs) || 100,
      )
    },

    'config.read': (deviceId) => deviceService.readConfig(String(deviceId ?? '')),
    'config.apply': (payload) => deviceService.applyConfig(payload as ConfigApplyRequest),
    'config.save': (payload) => deviceService.persistConfig(payload as ConfigApplyRequest),

    'settings.apply': (payload) => deviceService.applySettings(payload as SettingsApplyRequest),
    'settings.syncClock': (deviceId) => deviceService.syncClock(String(deviceId ?? '')),
    'settings.setWinLock': (deviceId, enabled) =>
      deviceService.setWinLock(String(deviceId ?? ''), Boolean(enabled)),
    'settings.factoryReset': (deviceId) =>
      deviceService.factoryReset(String(deviceId ?? '')),
    'device.readBattery': (deviceId) => deviceService.readBattery(String(deviceId ?? '')),
    'device.g5PowerInfo': (deviceId) => deviceService.readG5PowerInfo(String(deviceId ?? '')),
    'lighting.g5ZonesRead': (deviceId) => deviceService.readG5Zones(String(deviceId ?? '')),
    'lighting.g5ZonesApply': (payload) => deviceService.applyG5Zones(payload as G5ZoneWriteRequest),

    'keymap.apply': (payload) => deviceService.applyKeymap(payload as KeymapApplyRequest),
    'keymap.read': (deviceId, layers) =>
      deviceService.readKeymap(String(deviceId ?? ''), layers as number[] | undefined),
    'keymap.restoreLayer': (deviceId, layer) =>
      deviceService.restoreKeymapLayer(String(deviceId ?? ''), Number(layer) || 0),
    'keymap.restoreAll': (deviceId) => deviceService.restoreKeymaps(String(deviceId ?? '')),

    'input.recordStart': () => deviceService.recordStart(),
    'input.recordStop': () => deviceService.recordStop(),

    'gif.list': () => gifService.list(),
    'gif.import': () => gifService.importFromDialog(),
    'gif.importPath': (filePath) => gifService.importPath(String(filePath ?? '')),
    'gif.prepare': (request) => gifService.prepare(request as GifPrepareRequest),
    'gif.remove': (gifId) => gifService.remove(String(gifId ?? '')),
    'gif.rename': (gifId, name) => gifService.rename(String(gifId ?? ''), String(name ?? '')),

    'perkey.listPresets': () => loadPerKeyPresets(dataDir, maxLed),
    'perkey.savePresets': (presets) => savePerKeyPresets(dataDir, presets as PerKeyPreset[], maxLed),
    'perkey.importDialog': () => importPerKeyPresetsDialog(dataDir, maxLed),
    'perkey.exportDialog': (presets) => exportPerKeyPresetsDialog(dataDir, presets as PerKeyPreset[], maxLed),

    'macro.exportDialog': (macro) => exportMacrosDialog(dataDir, macro as MacroSlot, macroSlots),
    'macro.importDialog': () => importMacrosDialog(dataDir),
  }
}