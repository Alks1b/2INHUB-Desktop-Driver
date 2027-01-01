import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { DEFAULT_STAGE_COLORS } from '../shared/config'
import {
  normalizeMacroBindingMap,
  normalizeMacroList,
  removeMacroFromBindingMap,
  type MacroBindingMap,
  type MouseMacro,
} from '../shared/macros'

interface PersistedMouseState {
  /** Legacy fallback stage color list. */
  stageColors: string[]
  /** Stage colors cached per profile id (hardware reads from 05:85 take precedence on live devices). */
  stageColorsByProfile: Record<string, string[]>
  skinIndexByDevice: Record<string, number>
  macros: MouseMacro[]
  macroBindings: MacroBindingMap
  macroLastSyncedSignature: string | null
}

function sanitizeColors(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [...DEFAULT_STAGE_COLORS]
  return raw.slice(0, 8).map((c, i) =>
    typeof c === 'string' && /^#?[0-9a-f]{6}$/i.test(c.trim()) ? c.trim() : DEFAULT_STAGE_COLORS[i % DEFAULT_STAGE_COLORS.length],
  )
}

/**
 * Module-scoped persisted metadata (stage color fallback, Home skin choice and the local
 * macro library). Device parameters themselves are read from the mouse hardware.
 * All disk writes are serialized and atomic (`.tmp` + rename).
 */
export class MouseStateStore {
  private state: PersistedMouseState
  private writeQueue: Promise<void> = Promise.resolve()
  private readonly file: string

  constructor(userDataDir: string) {
    const dir = join(userDataDir, 'mouse-xiaomi-x1')
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'state.json')
    this.state = this.load()
  }

  private load(): PersistedMouseState {
    try {
      if (existsSync(this.file)) {
        const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<PersistedMouseState> & { stageColors?: unknown }
        const legacyColors = sanitizeColors(raw.stageColors)
        const byProfile: Record<string, string[]> = {}
        if (raw.stageColorsByProfile && typeof raw.stageColorsByProfile === 'object') {
          for (const [k, v] of Object.entries(raw.stageColorsByProfile)) {
            if (Array.isArray(v) && v.length > 0) byProfile[k] = sanitizeColors(v)
          }
        }
        // Migrate legacy `stageColors` into known profile keys when per-profile map is absent.
        if (Object.keys(byProfile).length === 0 && Array.isArray(raw.stageColors) && raw.stageColors.length > 0) {
          for (const pid of [1, 2, 3, 4]) byProfile[String(pid)] = [...legacyColors]
        }
        return {
          stageColors: legacyColors,
          stageColorsByProfile: byProfile,
          skinIndexByDevice: raw.skinIndexByDevice && typeof raw.skinIndexByDevice === 'object' ? { ...raw.skinIndexByDevice } : {},
          macros: normalizeMacroList(raw.macros),
          macroBindings: normalizeMacroBindingMap(raw.macroBindings),
          macroLastSyncedSignature: typeof raw.macroLastSyncedSignature === 'string' ? raw.macroLastSyncedSignature : null,
        }
      }
    } catch {
      // fall through to defaults
    }
    return {
      stageColors: [...DEFAULT_STAGE_COLORS],
      stageColorsByProfile: {},
      skinIndexByDevice: {},
      macros: [],
      macroBindings: {},
      macroLastSyncedSignature: null,
    }
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state, null, 2)
    const file = this.file
    const write = this.writeQueue.then(() => {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, snapshot, 'utf8')
      renameSync(tmp, file)
    })
    this.writeQueue = write.catch(() => undefined)
    return write
  }

  getStageColors(profileId?: number): string[] {
    if (profileId !== undefined) {
      const perProfile = this.state.stageColorsByProfile[String(profileId)]
      if (perProfile && perProfile.length > 0) return [...perProfile]
    }
    return [...this.state.stageColors]
  }

  getAllStageColorsByProfile(): Record<string, string[]> {
    return JSON.parse(JSON.stringify(this.state.stageColorsByProfile)) as Record<string, string[]>
  }

  async updateStageColorsFromStages(stages?: Array<{ id?: number; color?: string }>, profileId?: number): Promise<void> {
    if (!stages || stages.length === 0) return
    const previousStageColors = [...this.state.stageColors]
    const previousByProfile = JSON.parse(JSON.stringify(this.state.stageColorsByProfile)) as Record<string, string[]>
    const next = profileId !== undefined ? this.getStageColors(profileId) : [...this.state.stageColors]
    stages.forEach((stage, index) => {
      if (!stage || typeof stage.color !== 'string' || !stage.color) return
      const slotIndex = typeof stage.id === 'number' && stage.id >= 1 && stage.id <= 8 ? stage.id - 1 : index
      next[slotIndex] = stage.color
    })
    this.state.stageColors = [...next]
    if (profileId !== undefined) this.state.stageColorsByProfile[String(profileId)] = [...next]
    try {
      await this.persist()
    } catch (error) {
      this.state.stageColors = previousStageColors
      this.state.stageColorsByProfile = previousByProfile
      throw error
    }
  }

  getSkinIndex(deviceId: string): number | null {
    const v = this.state.skinIndexByDevice[deviceId]
    return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null
  }

  setSkinIndex(deviceId: string, skinIndex: number): Promise<void> {
    this.state.skinIndexByDevice[deviceId] = skinIndex
    return this.persist()
  }

  getMacros(): MouseMacro[] {
    return normalizeMacroList(this.state.macros).map((m) => ({ ...m, entries: m.entries.map((e) => ({ ...e })) }))
  }

  async setMacros(macros: unknown): Promise<MouseMacro[]> {
    const previous = this.state.macros
    this.state.macros = normalizeMacroList(macros)
    try {
      await this.persist()
    } catch (error) {
      this.state.macros = previous
      throw error
    }
    return this.getMacros()
  }

  getMacroLastSyncedSignature(): string | null {
    return this.state.macroLastSyncedSignature ?? null
  }

  async setMacroLastSyncedSignature(sig: string | null): Promise<void> {
    const previous = this.state.macroLastSyncedSignature
    this.state.macroLastSyncedSignature = sig
    try {
      await this.persist()
    } catch (error) {
      this.state.macroLastSyncedSignature = previous
      throw error
    }
  }

  async saveMacros(macros: unknown): Promise<MouseMacro[]> {
    const previous = this.state.macros
    this.state.macros = normalizeMacroList(macros)
    try {
      await this.persist()
    } catch (error) {
      this.state.macros = previous
      throw error
    }
    return this.getMacros()
  }

  getMacroBindings(): MacroBindingMap {
    return JSON.parse(JSON.stringify(this.state.macroBindings)) as MacroBindingMap
  }

  async setMacroBindings(map: unknown): Promise<MacroBindingMap> {
    const previous = this.state.macroBindings
    this.state.macroBindings = normalizeMacroBindingMap(map)
    try {
      await this.persist()
    } catch (error) {
      this.state.macroBindings = previous
      throw error
    }
    return this.getMacroBindings()
  }

  async removeMacroFromBindings(macroId: string): Promise<MacroBindingMap> {
    const previous = this.state.macroBindings
    this.state.macroBindings = removeMacroFromBindingMap(this.state.macroBindings, macroId)
    try {
      await this.persist()
    } catch (error) {
      this.state.macroBindings = previous
      throw error
    }
    return this.getMacroBindings()
  }
}
