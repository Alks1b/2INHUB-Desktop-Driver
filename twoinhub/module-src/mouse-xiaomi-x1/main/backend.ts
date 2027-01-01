import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { dialog } from 'electron'

import type {
  ModuleBackendContext,
  ModuleBackendExports,
  ModuleCommandHandler,
} from '@shared/module'
import { PROFILE_CHANGED_EVENT, type ProfileConfigMeta, type ProfileModelSummary } from '@shared/profiles'
import {
  HOST_EVENT_BACKGROUND_ERROR,
  HOST_EVENT_DPI_CHANGED,
  MODULE_EVENT_BACKGROUND_ERROR,
  MODULE_EVENT_DPI_CHANGED,
} from '@shared/notifications'
import {
  MOUSE_DISPLAY_NAME,
  MOUSE_MODEL,
  MOUSE_VENDOR_ID,
  MOUSE_WIRELESS_PID,
} from '../shared/module'
import { DEFAULT_BUTTON_TUPLES, MOUSE_BUTTON_SLOTS } from '../shared/config'
import type {
  ButtonBinding,
  MouseConfigPatch,
  MouseConfigSnapshot,
  MouseLinkStatus,
  MouseParams,
} from '../shared/config'
import {
  describeBinding,
  isMacroTupleType,
  macroSlotNumberFromTuple,
  validateHardwareButtonTuple,
} from '../shared/bindings'
import {
  buildMacroFile,
  isMacroSendable,
  macroBindingsFromButtons,
  macroDisplayName,
  macroHardwareSyncIssues,
  macroSlotIndex,
  macroTupleForMacro,
  macrosFromDeviceTable,
  normalizeMacro,
  parseMacroFile,
  type MacroBindingMap,
  type MacroPlayMode,
  type MouseMacro, macroContentSignature} from '../shared/macros'
import type { MacroFile, MacroSyncResult } from '../shared/macros'
import { MouseStateStore } from './config-store'
import {
  MouseProfileLibrary,
  normalizeMouseProfileLibraryDoc,
  type ProfileSnapshotRecord,
} from './profile-library'
import type { MacroRemoveUsageResult, MouseTransport } from './transport/mouse-transport'
import { NodeMouseTransport } from './transport/node-transport'
import { MockMouseTransport } from './transport/mock-transport'

function selectTransportMode(): 'mock' | 'node' {
  const runtimeProcess = Reflect.get(globalThis, 'process') as
    | { env?: Record<string, string | undefined> }
    | undefined
  const env = runtimeProcess?.env ?? {}
  const raw = env['TWOINHUB_TRANSPORT'] ?? env['BECODING_TRANSPORT'] ?? ''
  if (raw === 'mock') return 'mock'
  if (raw.trim() === '') return 'node'
  const lower = raw.trim().toLowerCase()
  if (lower === 'mock' || lower === 'node') return lower
  throw new Error(`不支持的鼠标传输模式：${raw}（仅支持 node 或 mock）`)
}

function buildButtonsFromDefaults(profileId: number): ButtonBinding[] {
  return MOUSE_BUTTON_SLOTS.map(({ id }) => {
    const def = DEFAULT_BUTTON_TUPLES[id] ?? { type: 1, code: id }
    return {
      profileId,
      buttonId: id,
      type: def.type,
      code: def.code,
      param1: 0,
      param2: 0,
      label: describeBinding(def.type, def.code),
    }
  })
}

/** Exported pure helper used by tests to sanity-check default tuple formatting. */
export function describeDefaultButtons(profileId: number): string[] {
  return buildButtonsFromDefaults(profileId).map((b) => b.label)
}

export async function activate(context: ModuleBackendContext): Promise<ModuleBackendExports> {
  const mode = selectTransportMode()
  const store = new MouseStateStore(context.userDataDir)
  const profiles = new MouseProfileLibrary(context.userDataDir)
  await profiles.load()
  const transport: MouseTransport = mode === 'mock' ? new MockMouseTransport() : new NodeMouseTransport(context.moduleDir)
  await transport.start()

  const offTransportEvents = transport.onEvent((event, payload) => {
    if (event === HOST_EVENT_DPI_CHANGED) {
      const stageId = typeof payload.stageId === 'number' && payload.stageId > 0 ? Math.round(payload.stageId) : 1
      context.emit(MODULE_EVENT_DPI_CHANGED, {
        deviceId: typeof payload.deviceId === 'string' ? payload.deviceId : 'xiaomi-x1:primary',
        deviceName: typeof payload.deviceName === 'string' ? payload.deviceName : MOUSE_DISPLAY_NAME,
        stageId,
        ...(typeof payload.stageCount === 'number' && payload.stageCount > 0
          ? { stageCount: payload.stageCount }
          : {}),
        x: typeof payload.x === 'number' ? payload.x : 0,
        y: typeof payload.y === 'number' ? payload.y : 0,
      })
      return
    }
    if (event === HOST_EVENT_BACKGROUND_ERROR) {
      context.emit(MODULE_EVENT_BACKGROUND_ERROR, {
        title: typeof payload.title === 'string' && payload.title ? payload.title : '鼠标后台错误',
        message: typeof payload.message === 'string' && payload.message ? payload.message : '鼠标后台任务失败',
        ...(typeof payload.detail === 'string' && payload.detail ? { detail: payload.detail } : {}),
      })
    }
  })

  const configMeta = (record: ProfileSnapshotRecord): ProfileConfigMeta => {
    const slotId = (record.payload ?? {}) as { config?: { profileId?: unknown } }
    const rawSlot = slotId.config?.profileId
    return {
      id: record.id,
      name: record.name,
      capturedAt: record.capturedAt,
      ...(typeof rawSlot === 'number' && rawSlot > 0 ? { slotId: Math.round(rawSlot) } : {}),
    }
  }

  const emitProfilesChanged = (configs: ProfileSnapshotRecord[]): void => {
    context.emit(PROFILE_CHANGED_EVENT, { modelKey: MOUSE_MODEL, configs: configs.map(configMeta) })
  }

  const nextProfileName = (configs: ProfileSnapshotRecord[]): string => {
    const used = new Set(configs.map((item) => item.name))
    for (let index = 1; index < 100; index++) {
      const candidate = `配置${index}`
      if (!used.has(candidate)) return candidate
    }
    return `配置${configs.length + 1}`
  }

  const pickDeviceId = async (explicit?: unknown): Promise<string> => {
    if (typeof explicit === 'string' && explicit) return explicit
    const list = await transport.listDevices()
    return list[0]?.id ?? 'xiaomi-x1:primary'
  }

  const buildLinkStatus = async (deviceId: string): Promise<MouseLinkStatus> => {
    const list = await transport.listDevices()
    const dev = list.find((d) => d.id === deviceId) ?? list[0]
    const meta = transport.linkMeta()
    return {
      batteryPercent: dev?.batteryPercent ?? null,
      charging: dev?.charging ?? false,
      firmware: dev?.firmware || '未知',
      connection: dev?.connection ?? 'offline',
      connected: dev?.connected ?? false,
      productId: dev?.productId ?? MOUSE_WIRELESS_PID,
      linkWarning: meta.linkWarning,
      latencyMs: meta.latencyMs,
    }
  }

  const readSnapshot = async (deviceIdArg?: unknown): Promise<MouseConfigSnapshot> => {
    const deviceId = await pickDeviceId(deviceIdArg)
    const config = await transport.readParams(deviceId, store.getStageColors())
    const link = await buildLinkStatus(deviceId)
    return { deviceId, config, link }
  }

  const notify = (snapshot: MouseConfigSnapshot): void => {
    context.emit('mouse.changed', snapshot)
  }

  const onDevicesChanged = transport.onDevicesChanged(() => {
    void transport.listDevices().then((d) => context.emitDeviceChanged(d))
  })

  const openSystemMouseProperties = (): { ok: boolean } => {
    if (process.platform !== 'win32') return { ok: false }
    try {
      const child = spawn('rundll32.exe', ['user32.dll,MouseProperties'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
      child.on('error', () => undefined)
      child.unref()
      return { ok: true }
    } catch {
      return { ok: false }
    }
  }

  const localMacroForSlotNumber = (macros: MouseMacro[], slotNum: number): MouseMacro | undefined =>
    macros.find((m) => macroSlotIndex(m.id) === slotNum)

  /** Ensure macro library slots referenced by button tuples exist on device before writing macro bindings. */
  const preSyncMacrosForButtonPatch = async (deviceId: string, buttons: NonNullable<MouseConfigPatch['buttons']>): Promise<void> => {
    const macroButtons = buttons.filter((b) => isMacroTupleType(b.type))
    if (macroButtons.length === 0) return
    const local = store.getMacros()
    const neededLocalIds = new Set<string>()
    for (const b of macroButtons) {
      const slotNum = macroSlotNumberFromTuple(b.type, b.code, b.param1 ?? 0)
      if (!slotNum) throw new Error(`按键 ${b.buttonId} 的宏编号超出有效范围`)
      const macro = localMacroForSlotNumber(local, slotNum)
      const label = macro ? macroDisplayName(macro) : `宏 ${slotNum}`
      if (!macro || macro.entries.length === 0) {
        throw new Error(`无法绑定「${label}」：该宏槽位为空，请先在「宏编辑」中录制动作`)
      }
      if (!isMacroSendable(macro)) {
        throw new Error(`无法绑定「${label}」：宏不可发送（需至少一个按下动作且全部按键可识别）`)
      }
      const hwIssues = macroHardwareSyncIssues(macro)
      if (hwIssues.length > 0) {
        throw new Error(`无法绑定「${label}」：包含设备不支持的动作 — ${hwIssues.join('；')}`)
      }
      neededLocalIds.add(macro.id)
    }
    const res = await transport.syncMacros(deviceId, local)
    const blocked = res.skipped.filter((s) => neededLocalIds.has(s.id))
    if (blocked.length > 0) {
      throw new Error(`宏同步到设备失败，未执行绑定：${blocked.map((s) => `${s.id}（${s.reason}）`).join('；')}`)
    }
  }

  const computeMacroBindingUsage = async (deviceId: string, macroId: string, activeProfileHint?: number) => {
    const slotNum = macroSlotIndex(macroId)
    if (slotNum === null) throw new Error(`无效宏槽位：${macroId}`)
    const all = await transport.readAllButtons(deviceId)
    const perProfile: Record<number, number> = {}
    let allProfilesCount = 0
    for (const [pk, buttons] of Object.entries(all)) {
      const pid = Number(pk)
      const count = buttons.filter(
        (b) => isMacroTupleType(b.type) && macroSlotNumberFromTuple(b.type, b.code, b.param1) === slotNum,
      ).length
      perProfile[pid] = count
      allProfilesCount += count
    }
    let currentProfileId = activeProfileHint ?? 0
    if (!currentProfileId) {
      currentProfileId = (await transport.readParams(deviceId, store.getStageColors())).profileId
    }
    return {
      macroId,
      currentProfileId,
      currentProfileCount: perProfile[currentProfileId] ?? 0,
      allProfilesCount,
      perProfile,
    }
  }

  const commands: Record<string, ModuleCommandHandler> = {
    'home.presentation': async (deviceId) => {
      if (typeof deviceId !== 'string' || !deviceId) return { skinIndex: null }
      return { skinIndex: store.getSkinIndex(deviceId) }
    },
    'presentation.saveSkin': async (deviceId, skinIndex) => {
      if (typeof deviceId !== 'string' || !deviceId || typeof skinIndex !== 'number') {
        return { ok: false, skinIndex: null }
      }
      await store.setSkinIndex(deviceId, skinIndex)
      return { ok: true, skinIndex }
    },
    'params.read': async (deviceId) => readSnapshot(deviceId),
    'config.apply': async (payload) => {
      const body = (payload ?? {}) as { deviceId?: string; patch?: MouseConfigPatch }
      const patch = body.patch ?? (payload as MouseConfigPatch) ?? {}
      const deviceId = await pickDeviceId(body.deviceId ?? deviceIdArgFrom(payload))
      for (const b of patch.buttons ?? []) {
        const reason = validateHardwareButtonTuple(b)
        if (reason) throw new Error(`按键 ${b.buttonId} 配置未通过验证：${reason}`)
      }
      await preSyncMacrosForButtonPatch(deviceId, patch.buttons ?? [])
      await store.updateStageColorsFromStages(patch.stages, patch.profileId)
      const config = await transport.applyParams(deviceId, patch, store.getStageColors(patch.profileId))
      const link = await buildLinkStatus(deviceId)
      const snapshot: MouseConfigSnapshot = { deviceId, config, link }
      notify(snapshot)
      return snapshot
    },
    'profile.set': async (profileOrPayload, maybeProfileId) => {
      let deviceIdArg: string | undefined
      let profileId: number | undefined
      if (typeof profileOrPayload === 'number') profileId = profileOrPayload
      else if (profileOrPayload && typeof profileOrPayload === 'object') {
        const p = profileOrPayload as { profileId?: number; deviceId?: string }
        profileId = p.profileId
        deviceIdArg = p.deviceId
      } else if (typeof profileOrPayload === 'string' && typeof maybeProfileId === 'number') {
        deviceIdArg = profileOrPayload
        profileId = maybeProfileId
      }
      if (typeof profileId !== 'number') throw new Error('缺少要切换的配置档编号')
      return commands['config.apply']({ deviceId: deviceIdArg, patch: { profileId } })
    },
    'buttons.reset': async (deviceId) => {
      const id = await pickDeviceId(deviceId)
      const before = await transport.readProfileState(id).catch(() => null)
      const ids = before ? [...before.profileIds].sort((a, b) => a - b) : []
      const keepId = ids[0] ?? 1
      // Device side: delete every onboard slot except the first, switch to it, device reset (02:05).
      const config = await transport.resetButtons(id, keepId, store.getStageColors(keepId))
      // Config library is one-to-one with onboard slots: drop cards bound to the deleted slots.
      if (ids.length > 1) {
        const existing = profiles.configs(MOUSE_MODEL)
        const kept = existing.filter((record) => {
          const raw = ((record.payload ?? {}) as { config?: { profileId?: unknown } }).config?.profileId
          const pid = typeof raw === 'number' ? Math.round(raw) : null
          return pid === null || !ids.includes(pid) || pid === keepId
        })
        if (kept.length !== existing.length) {
          await profiles.setConfigs(MOUSE_MODEL, kept)
          emitProfilesChanged(kept)
        }
      }
      const link = await buildLinkStatus(id)
      const snapshot: MouseConfigSnapshot = { deviceId: id, config, link }
      notify(snapshot)
      return snapshot
    },
    'profile.resetCurrent': async (deviceId) => {
      const id = await pickDeviceId(deviceId)
      const current = await transport.readParams(id, store.getStageColors())
      const pid = current.profileId
      // Device reset (02:05) on the active onboard slot only: other slots stay untouched,
      // slot name is kept, saved config cards in the library are not overwritten.
      const config = await transport.resetProfile(id, pid, store.getStageColors(pid))
      const link = await buildLinkStatus(id)
      const snapshot: MouseConfigSnapshot = { deviceId: id, config, link }
      notify(snapshot)
      return snapshot
    },
    'battery.read': async (deviceId) => {
      const id = await pickDeviceId(deviceId)
      const result = await transport.readBattery(id)
      const list = await transport.listDevices()
      context.emitDeviceChanged(list)
      return result
    },
    'device.readBattery': async (deviceId) => {
      const id = await pickDeviceId(deviceId)
      return transport.readBattery(id)
    },
    'settings.openMouseProperties': async () => openSystemMouseProperties(),
    'macros.list': async () => ({ macros: store.getMacros(), lastSyncedSignature: store.getMacroLastSyncedSignature() }),
    'macros.save': async (payload) => {
      const body = (payload ?? {}) as { macros?: unknown }
      const list = Array.isArray(body.macros) ? body.macros : Array.isArray(payload) ? payload : []
      const saved = await store.saveMacros(list)
      return { macros: saved }
    },
    'macros.sync': async (payload) => {
      const body = (payload ?? {}) as { macros?: unknown; deviceId?: string }
      const list = Array.isArray(body.macros) ? body.macros : store.getMacros()
      const deviceId = await pickDeviceId(body.deviceId)
      const saved = await store.saveMacros(list)
      const syncRes: MacroSyncResult = await transport.syncMacros(deviceId, saved)
      const syncSignature = syncRes.skipped.length === 0 ? macroContentSignature(saved) : null
      await store.setMacroLastSyncedSignature(syncSignature)

      // Update hardware macro trigger tuples on active profile so latest playMode/count take effect.
      const currentParams = await transport.readParams(deviceId, store.getStageColors())
      const triggerUpdates: NonNullable<MouseConfigPatch['buttons']> = []
      for (const b of currentParams.buttons) {
        if (!isMacroTupleType(b.type)) continue
        const slotNum = macroSlotNumberFromTuple(b.type, b.code, b.param1)
        if (!slotNum) continue
        const macro = localMacroForSlotNumber(saved, slotNum)
        if (!macro || macro.entries.length === 0 || !isMacroSendable(macro) || macroHardwareSyncIssues(macro).length > 0) continue
        const desired = macroTupleForMacro(macro)
        if (!desired) continue
        if (b.type !== desired.type || b.code !== desired.code || b.param1 !== desired.param1 || b.param2 !== desired.param2) {
          triggerUpdates.push({ buttonId: b.buttonId, ...desired })
        }
      }
      let config = currentParams
      if (triggerUpdates.length > 0) {
        config = await transport.applyParams(deviceId, { buttons: triggerUpdates }, store.getStageColors(currentParams.profileId))
      }
      const link = await buildLinkStatus(deviceId)
      const snapshot: MouseConfigSnapshot = { deviceId, config, link }
      notify(snapshot)
      const summaryBits: string[] = []
      if (syncRes.synced.length) summaryBits.push(`写入 ${syncRes.synced.length} 个宏槽`)
      if (syncRes.unchanged.length) summaryBits.push(`${syncRes.unchanged.length} 个槽未变化`)
      if (triggerUpdates.length) summaryBits.push(`更新 ${triggerUpdates.length} 个宏按键触发方式`)
      if (syncRes.skipped.length) summaryBits.push(`${syncRes.skipped.length} 个宏未下发（含不支持动作）`)
      return {
        ...syncRes,
        updatedButtonCount: triggerUpdates.length,
        macros: saved,
        snapshot,
        message: summaryBits.join(' · ') || '宏库已保存到本机',
        lastSyncedSignature: syncSignature,
      }
    },
    // 读取鼠标内宏表并以鼠标为准同步到本机宏库（设备 → 本机单向，不写入鼠标）。
    'macros.readDevice': async (payload) => {
      const body = (payload ?? {}) as { deviceId?: string }
      const deviceId = await pickDeviceId(body.deviceId)
      const table = await transport.readMacros(deviceId)
      const config = await transport.readParams(deviceId, store.getStageColors())
      // Trigger info (playMode/count) lives in onboard button tuples; prefer the active profile.
      const triggers: Record<string, { playMode: MacroPlayMode; count: number }> = {}
      for (const binding of Object.values(macroBindingsFromButtons(config.profileId, config.buttons))) {
        if (!triggers[binding.macroId]) triggers[binding.macroId] = { playMode: binding.playMode, count: binding.count }
      }
      const { macros: fresh, imported, skipped } = macrosFromDeviceTable(table, {
        triggers,
        fallback: store.getMacros(),
      })
      const saved = await store.saveMacros(fresh)
      const syncedSignature = skipped.length === 0 ? macroContentSignature(saved) : null
      await store.setMacroLastSyncedSignature(syncedSignature)
      const link = await buildLinkStatus(deviceId)
      const snapshot: MouseConfigSnapshot = { deviceId, config, link }
      notify(snapshot)
      const bits: string[] = [`${imported.length} 个槽已读取`]
      if (skipped.length) bits.push(`${skipped.length} 个槽未导入`)
      return {
        ok: true,
        synced: [],
        unchanged: [],
        skipped,
        updatedButtonCount: 0,
        macros: saved,
        snapshot,
        message: `已从鼠标同步宏表：${bits.join('，')}（以鼠标为准，已覆盖本机宏库）`,
        lastSyncedSignature: syncedSignature,
        imported,
      }
    },
    'macros.bindingUsage': async (payload) => {
      const body = (payload ?? {}) as { macroId?: string; activeProfileId?: number }
      if (typeof body.macroId !== 'string' || !body.macroId) throw new Error('缺少宏编号')
      const deviceId = await pickDeviceId()
      return computeMacroBindingUsage(deviceId, body.macroId, body.activeProfileId)
    },
    'macros.remove': async (payload) => {
      const body = (payload ?? {}) as { macroId?: string; deviceId?: string }
      if (typeof body.macroId !== 'string') throw new Error('缺少要删除的宏编号')
      const slotNum = macroSlotIndex(body.macroId)
      if (slotNum === null || !body.macroId) throw new Error(`无效宏槽位`)
      const targetMacroId = body.macroId.toUpperCase()
      const deviceId = await pickDeviceId(body.deviceId)
      const cleared: MacroRemoveUsageResult = await transport.removeMacroBindings(deviceId, slotNum)
      const next = store.getMacros().filter((m) => m.id.toUpperCase() !== targetMacroId)
      const saved = await store.saveMacros(next)
      await store.removeMacroFromBindings(targetMacroId)
      const rmSync: MacroSyncResult = await transport.syncMacros(deviceId, saved)
      const rmSig = rmSync.skipped.length === 0 ? macroContentSignature(saved) : null
      await store.setMacroLastSyncedSignature(rmSig)
      const snapshot = await readSnapshot(deviceId)
      notify(snapshot)
      return { macros: saved, snapshot, cleared, lastSyncedSignature: rmSig }
    },
    'macros.importDialog': async () => {
      const importsDir = join(context.userDataDir, 'mouse-xiaomi-x1', 'imports')
      await mkdir(importsDir, { recursive: true })
      const result = await dialog.showOpenDialog({
        title: '导入宏',
        defaultPath: importsDir,
        filters: [
          { name: '2InHub 鼠标宏 (*.json)', extensions: ['json'] },
          { name: '所有文件 (*.*)', extensions: ['*'] },
        ],
        properties: ['openFile'],
      })
      if (result.canceled || result.filePaths.length === 0) return { canceled: true, macros: [] }
      const raw = await readFile(result.filePaths[0], 'utf8')
      const parsed: unknown = JSON.parse(raw)
      const macros = parseMacroFile(parsed)
      if (macros.length === 0) throw new Error('文件中没有可用的宏')
      return { canceled: false, macros }
    },
    'macros.bindings.read': async () => {
      const deviceId = await pickDeviceId()
      try {
        const all = await transport.readAllButtons(deviceId)
        const derived: MacroBindingMap = {}
        for (const [pk, buttons] of Object.entries(all)) {
          const per = macroBindingsFromButtons(Number(pk), buttons)
          if (Object.keys(per).length > 0) derived[pk] = per
        }
        await store.setMacroBindings(derived)
        return { bindings: derived }
      } catch {
        return { bindings: store.getMacroBindings() }
      }
    },
    'macros.bindings.save': async (payload) => {
      const body = (payload ?? {}) as { bindings?: unknown }
      return { bindings: await store.setMacroBindings(body.bindings) }
    },
    'macros.exportDialog': async (payload) => {
      const body = (payload ?? {}) as { macros?: MouseMacro[]; macroId?: string }
      const all = store.getMacros()
      const selected = Array.isArray(body.macros)
        ? body.macros
            .map((raw, i) => normalizeMacro(raw, `M${(i % 8) + 1}`))
            .filter((m): m is MouseMacro => m !== null)
        : body.macroId
          ? all.filter((m) => m.id === body.macroId)
          : all
      if (selected.length === 0) throw new Error('当前没有可导出的宏')
      const exportsDir = join(context.userDataDir, 'mouse-xiaomi-x1', 'exports')
      await mkdir(exportsDir, { recursive: true })
      const singleName = selected.length === 1 ? selected[0] : null
      const safeName = (singleName?.name.trim() || singleName?.id || 'macros').replace(/[<>:"/\|?*]/g, '-').slice(0, 20)
      const result = await dialog.showSaveDialog({
        title: singleName ? '导出当前宏' : '导出宏库',
        defaultPath: join(exportsDir, singleName ? `2inhub-x1-macro-${safeName}.json` : '2inhub-x1-macros.json'),
        filters: [{ name: '2InHub 鼠标宏 (*.json)', extensions: ['json'] }],
      })
      if (result.canceled || !result.filePath) return { canceled: true, filePath: null }
      const file: MacroFile = buildMacroFile(selected)
      await writeFile(result.filePath, JSON.stringify(file, null, 2), 'utf8')
      return { canceled: false, filePath: result.filePath }
    },
    'profiles.list': async (): Promise<ProfileModelSummary[]> => {
      const devices = await transport.listDevices()
      const connectedDevice = devices.find((item) => item.connected)
      const connected = Boolean(connectedDevice)
      let configs = profiles.configs(MOUSE_MODEL)
      // First sight of a connected mouse: capture its current state as the starter 配置1.
      if (configs.length === 0) {
        const device = devices.find((item) => item.connected)
        if (device) {
          try {
            const snapshot = await readSnapshot(device.id)
            const record: ProfileSnapshotRecord = {
              id: `${MOUSE_MODEL}-default`,
              name: '配置1',
              capturedAt: Date.now(),
              payload: { config: snapshot.config, macros: store.getMacros() },
            }
            await profiles.setConfigs(MOUSE_MODEL, [record])
            configs = [record]
          } catch {
            // Device read failed: leave the library empty.
          }
        }
      }
      // Onboard slot state (light two-command read; absent when the device is offline).
      let slots: { slotId: number; slotIds: number[] } | null = null
      if (connectedDevice) {
        try {
          const state = await transport.readProfileState(connectedDevice.id)
          slots = { slotId: state.profileId, slotIds: state.profileIds }
        } catch {
          slots = null
        }
      }
      // Config ↔ onboard slot are one-to-one (配置1 ↔ 板载1, 配置2 ↔ 板载2 …): realign each
      // config's bound slot to its list index whenever the device reports its slot list.
      if (slots && configs.length > 0) {
        let changed = false
        const aligned = configs.map((record, index) => {
          if (index >= slots.slotIds.length) return record
          const payload = (record.payload ?? {}) as { config?: { profileId?: unknown } }
          if (!payload.config || typeof payload.config !== 'object') return record
          const want = slots.slotIds[index]
          if (payload.config.profileId === want) return record
          changed = true
          return {
            ...record,
            payload: { ...payload, config: { ...payload.config, profileId: want } },
          }
        })
        if (changed) {
          await profiles.setConfigs(MOUSE_MODEL, aligned)
          configs = aligned
        }
      }
      return [
        {
          moduleId: context.moduleId,
          modelKey: MOUSE_MODEL,
          modelName: MOUSE_DISPLAY_NAME,
          kind: 'mouse',
          connected,
          configs: configs.map(configMeta),
          ...(slots ?? {}),
        },
      ]
    },
    'profiles.slot': async (payload) => {
      const body = (payload ?? {}) as { slotId?: unknown; deviceId?: unknown }
      const slotId = Math.round(Number(body.slotId))
      if (!Number.isFinite(slotId) || slotId < 1 || slotId > 16) {
        throw new Error('无效的板载配置档编号')
      }
      const deviceId = await pickDeviceId(body.deviceId)
      const devices = await transport.listDevices()
      const device = devices.find((item) => item.id === deviceId) ?? devices[0]
      if (!device?.connected) throw new Error('鼠标未连接，无法切换板载配置档')
      const config = await transport.applyParams(deviceId, { profileId: slotId }, store.getStageColors(slotId))
      if (config.profileId !== slotId) {
        throw new Error(`设备未切换到板载档 ${slotId}（当前档 ${config.profileId}）`)
      }
      return { slotId: config.profileId, slotIds: config.profileIds }
    },
    'profiles.capture': async (payload) => {
      const body = (payload ?? {}) as { name?: unknown; deviceId?: unknown }
      const deviceId = await pickDeviceId(body.deviceId)
      const existing = profiles.configs(MOUSE_MODEL)
      const requestedName =
        typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 24) : null
      const name = requestedName ?? nextProfileName(existing)
      // One config per onboard slot: this new config takes the first slot not bound to an
      // existing config. When every onboard slot is taken, create a new slot on the device
      // (02:07 name block, same as the device firmware; max 16) instead of reusing a slot.
      // 新建配置 = 绑定一个空闲板载档；没有空闲档就在鼠标上新建板载档（02:07 名称块，上限 16）。
      // 16 档全被占用时直接报错，不会复用已绑定的档位。
      let target: number | null = null
      let state: { profileId: number; profileIds: number[] } | null = null
      try {
        state = await transport.readProfileState(deviceId)
      } catch {
        state = null
      }
      if (state) {
        const bound = new Set<number>()
        for (const record of existing) {
          const pid = ((record.payload ?? {}) as { config?: { profileId?: unknown } }).config?.profileId
          if (typeof pid === 'number') bound.add(pid)
        }
        target = state.profileIds.find((id) => !bound.has(id)) ?? null
        if (target === null) {
          const maxId = state.profileIds.reduce((m, id) => Math.max(m, id), 0)
          const newId = maxId + 1
          if (newId > 16) throw new Error('鼠标板载配置档已达上限（16 档），请先删除不用的配置')
          const created = await transport.createProfileSlot(deviceId, newId, name)
          if (!created.profileIds.includes(newId)) {
            throw new Error(`在鼠标上新建板载档 ${newId} 失败`)
          }
          target = newId
        }
      }
      let config: MouseParams | null = null
      if (target !== null) {
        try {
          config = await transport.applyParams(
            deviceId,
            { profileId: target },
            store.getStageColors(target),
          )
        } catch {
          config = null
        }
      }
      if (!config) config = (await readSnapshot(deviceId)).config
      const record: ProfileSnapshotRecord = {
        id: `x1-${Date.now().toString(36)}`,
        name,
        capturedAt: Date.now(),
        payload: { config, macros: store.getMacros() },
      }
      const next = [...existing, record]
      await profiles.setConfigs(MOUSE_MODEL, next)
      emitProfilesChanged(next)
      return { config: configMeta(record), configs: next.map(configMeta) }
    },
    'profiles.overwrite': async (payload) => {
      const body = (payload ?? {}) as { configId?: unknown; deviceId?: unknown }
      const existing = profiles.configs(MOUSE_MODEL)
      const target = existing.find((item) => item.id === body.configId)
      if (!target) throw new Error('配置不存在')
      const deviceId = await pickDeviceId(body.deviceId)
      // Keep config ↔ onboard slot one-to-one: re-capture on the config's bound slot instead
      // of whatever slot happens to be active right now.
      const boundSlotRaw = ((target.payload ?? {}) as { config?: { profileId?: unknown } }).config
        ?.profileId
      const boundSlot = typeof boundSlotRaw === 'number' ? Math.round(boundSlotRaw) : null
      let config: MouseParams
      if (boundSlot && boundSlot >= 1 && boundSlot <= 16) {
        config = await transport.applyParams(
          deviceId,
          { profileId: boundSlot },
          store.getStageColors(boundSlot),
        )
      } else {
        config = (await readSnapshot(deviceId)).config
      }
      const next = existing.map((item) =>
        item.id === target.id
          ? {
              ...item,
              capturedAt: Date.now(),
              payload: { config, macros: store.getMacros() },
            }
          : item,
      )
      await profiles.setConfigs(MOUSE_MODEL, next)
      emitProfilesChanged(next)
      return { config: configMeta(next.find((item) => item.id === target.id)!), configs: next.map(configMeta) }
    },
    'profiles.rename': async (payload) => {
      const body = (payload ?? {}) as { configId?: unknown; name?: unknown }
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 24) : ''
      if (!name) throw new Error('名称不能为空')
      const existing = profiles.configs(MOUSE_MODEL)
      if (!existing.some((item) => item.id === body.configId)) throw new Error('配置不存在')
      const next = existing.map((item) => (item.id === body.configId ? { ...item, name } : item))
      await profiles.setConfigs(MOUSE_MODEL, next)
      emitProfilesChanged(next)
      return { configs: next.map(configMeta) }
    },
    'profiles.remove': async (payload) => {
      const body = (payload ?? {}) as { configId?: unknown }
      const existing = profiles.configs(MOUSE_MODEL)
      const target = existing.find((item) => item.id === body.configId)
      if (!target) throw new Error('配置不存在')
      // Keep config ↔ slot one-to-one: also delete the config's onboard slot when the mouse is
      // connected (02:04). Offline / device errors don't block removing the local entry.
      try {
        const slotId = ((target.payload ?? {}) as { config?: { profileId?: unknown } }).config
          ?.profileId
        if (typeof slotId === 'number' && slotId >= 1 && slotId <= 16) {
          const device = (await transport.listDevices()).find((item) => item.connected)
          if (device) await transport.deleteProfileSlot(device.id, slotId)
        }
      } catch {
        // Device offline or slot delete rejected: still remove the library entry.
      }
      const next = existing.filter((item) => item.id !== body.configId)
      await profiles.setConfigs(MOUSE_MODEL, next)
      emitProfilesChanged(next)
      return { configs: next.map(configMeta) }
    },
    'profiles.apply': async (payload) => {
      const body = (payload ?? {}) as { configId?: unknown; deviceId?: unknown }
      const record = profiles.configs(MOUSE_MODEL).find((item) => item.id === body.configId)
      if (!record) throw new Error('配置不存在')
      const deviceId = await pickDeviceId(body.deviceId)
      const devices = await transport.listDevices()
      const device = devices.find((item) => item.id === deviceId) ?? devices[0]
      if (!device?.connected) return { ok: false, skipped: true, reason: '未连接' }
      const startedAt = Date.now()
      const stored = (record.payload ?? {}) as { config?: MouseParams; macros?: MouseMacro[] }
      const macros = Array.isArray(stored.macros) ? stored.macros : []
      if (macros.length > 0) {
        await commands['macros.sync']({ macros, deviceId })
      }
      const config = stored.config
      if (config) {
        const patch: MouseConfigPatch = {
          profileId: config.profileId,
          activeStageId: config.activeStageId,
          xyLinked: config.xyLinked,
          stages: config.stages,
          stageCount: config.stageCount,
          pollingRate: config.pollingRate,
          lod: config.lod,
          motionSync: config.motionSync,
          rippleControl: config.rippleControl,
          angleSnap: config.angleSnap,
          autoSleepEnabled: config.autoSleepEnabled,
          sleepTimeSeconds: config.sleepTimeSeconds,
          lowBatteryThreshold: config.lowBatteryThreshold,
          lighting: config.lighting,
          buttons: config.buttons.map((button) => ({
            buttonId: button.buttonId,
            type: button.type,
            code: button.code,
            param1: button.param1,
            param2: button.param2,
          })),
        }
        await commands['config.apply']({ deviceId, patch })
      }
      return { ok: true, durationMs: Date.now() - startedAt }
    },
    'profiles.export': async () => {
      const doc = profiles.exportDoc()
      return { version: 1, models: doc.models }
    },
    'profiles.import': async (payload) => {
      const body = (payload ?? {}) as { doc?: unknown }
      const doc = normalizeMouseProfileLibraryDoc(body.doc)
      const models: typeof doc.models = {}
      if (doc.models[MOUSE_MODEL]) models[MOUSE_MODEL] = doc.models[MOUSE_MODEL]
      await profiles.replaceDoc({ version: 1, models })
      emitProfilesChanged(profiles.configs(MOUSE_MODEL))
      return { ok: true, models: Object.keys(models) }
    },
    'device.debugInfo': async () => {
      let profiles = [1, 2, 3]
      try {
        const snap = await readSnapshot()
        profiles = snap.config.profileIds
      } catch {
        // Keep default list when device offline.
      }
      return {
        mode,
        displayName: MOUSE_DISPLAY_NAME,
        model: MOUSE_MODEL,
        vendorId: MOUSE_VENDOR_ID,
        profiles,
      }
    },
  }

  const device: NonNullable<ModuleBackendExports['device']> = {
    list: () => transport.listDevices(),
    refresh: () => transport.refreshDevices(),
    setConnected: async (deviceId, connected) => {
      if (transport instanceof MockMouseTransport) return transport.setConnected(connected)
      void deviceId
      return transport.refreshDevices()
    },
  }

  if (mode === 'mock') {
    // Mock-only probe hooks: exercise the shell notification pipeline without real hardware.
    commands['test.emitDpiChanged'] = async (payload) => {
      const body = (payload ?? {}) as { stageId?: unknown; x?: unknown; y?: unknown }
      const stageId = typeof body.stageId === 'number' && body.stageId > 0 ? Math.round(body.stageId) : 3
      const x = typeof body.x === 'number' ? Math.round(body.x) : 1600
      const y = typeof body.y === 'number' ? Math.round(body.y) : x
      context.emit(MODULE_EVENT_DPI_CHANGED, {
        deviceId: 'xiaomi-x1:mock',
        deviceName: MOUSE_DISPLAY_NAME,
        stageId,
        stageCount: 5,
        x,
        y,
      })
      return { ok: true }
    }
    commands['test.emitBackgroundError'] = async (payload) => {
      const body = (payload ?? {}) as { title?: unknown; message?: unknown }
      context.emit(MODULE_EVENT_BACKGROUND_ERROR, {
        title: typeof body.title === 'string' && body.title ? body.title : '鼠标后台错误',
        message: typeof body.message === 'string' && body.message ? body.message : '模拟后台错误',
      })
      return { ok: true }
    }
  }

  return {
    commands,
    device,
    dispose: async () => {
      offTransportEvents()
      onDevicesChanged()
      await transport.dispose()
    },
  }
}

function deviceIdArgFrom(payload: unknown): unknown {
  if (payload && typeof payload === 'object' && 'deviceId' in payload) {
    return (payload as { deviceId?: unknown }).deviceId
  }
  return undefined
}

export default { activate }
