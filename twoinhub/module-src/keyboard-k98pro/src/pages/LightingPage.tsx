import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import {
  Activity,
  ArrowLeftRight,
  AudioWaveform,
  Calculator,
  CaseSensitive,
  Check,
  Droplet,
  Fan,
  Flower2,
  Gamepad2,
  Hash,
  Keyboard,
  Move,
  Music,
  PaintBucket,
  Radar,
  Rainbow,
  Palette,
  Pencil,
  Power,
  Redo2,
  Sparkles,
  SquareDashed,
  Star,
  Sun,
  Trash2,
  Undo2,
  Waves,
  Wind,
  Zap,
} from 'lucide-react'

import type {
  BasicLightingConfig,
  FirmwareLightingConfig,
  GifLightingConfig,
  LightingConfig,
  MusicLightingConfig,
  PerKeyPreset,
  StripLightingConfig,
} from '@shared/config'
import type { GifEngineConfig, MusicEngineConfig } from '@shared/device'
import type { GifPreparedFrames } from '@shared/gif'

import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { GifFramePreview } from '@/components/gif/GifFramePreview'
import { ColorPicker } from '@/components/ui/ColorPicker'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Segmented } from '@/components/ui/Segmented'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { FadeModal } from '@/components/ui/FadeModal'
import { SwapStage } from '@/components/ui/SwapStage'
import { Tooltip } from '@/components/ui/Tooltip'
import {
  COLOR_SCHEMES,
  FIXED_EFFECTS,
  KEY_BY_ID,
  KEYS,
  LED_COUNT,
  MUSIC_PATTERNS,
  TINTABLE_EFFECTS,
  type EffectIconName,
  type KeyDef,
} from '@/data/catalog'
import {
  effectSpeedScale,
  renderBasicColors,
  renderFixedColors,
  renderMusicColors,
  type PressPulse,
} from '@/data/effects'
import { clamp, hexToRgb, mixHex, scaleHex } from '@/lib/color'
import { api } from '@/shared/bridge'
import {
  getGifState,
  importGifDialog,
  prepareGif,
  refreshGifLibrary,
  renameGif,
  removeGif,
  useGifStore,
} from '@/store/gifStore'
import {
  getSessionState,
  saveConfigDraft,
  saveConfigDraftDebounced,
  updateLighting,
  useSession,
  writeConfigToDevice,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'
import { readBackgroundOutput, setForegroundLiveOutput, writeBackgroundOutput } from '@shared/live-output'

type LightingTab = 'basic' | 'firmware' | 'perkey' | 'music' | 'gif' | 'strips'
type StripTarget = 'ambient' | 'side'

const MODE_TABS: { id: LightingTab; label: string }[] = [
  { id: 'basic', label: '普通灯效' },
  { id: 'firmware', label: '恒彩灯效' },
  { id: 'perkey', label: '逐键定色' },
  { id: 'music', label: '音乐律动' },
  { id: 'gif', label: 'GIF 灯效' },
  { id: 'strips', label: '灯条与侧灯' },
]

const STRIP_DEFAULT: StripLightingConfig = { mode: 0, color: 0, brightness: 4, speed: 4 }

const STRIP_MODES: { id: number; name: string; desc: string; icon: typeof Power }[] = [
  { id: 0, name: '关闭', desc: '关闭灯条与侧灯', icon: Power },
  { id: 1, name: '彩虹渐变', desc: '水平方向平滑流动的彩虹渐变，色彩沿灯条缓缓过渡', icon: Waves },
  { id: 2, name: '整体彩虹', desc: '整条灯条同步变化的彩虹渐变，色彩循环柔和连贯', icon: Rainbow },
  { id: 3, name: '纯色', desc: '整条灯条以单一颜色稳定常亮', icon: Sun },
  { id: 4, name: '纯色呼吸', desc: '整条灯条以单一颜色柔和地明暗起伏', icon: Sparkles },
]

const STRIP_COLORS: { id: number; name: string; hex: string }[] = [
  { id: 0, name: '红色', hex: '#FF0000' },
  { id: 1, name: '绿色', hex: '#00FF00' },
  { id: 2, name: '蓝色', hex: '#0000FF' },
  { id: 3, name: '黄色', hex: '#FFFF00' },
  { id: 4, name: '品红色', hex: '#FF00FF' },
  { id: 5, name: '青色', hex: '#00FFFF' },
  { id: 6, name: '白色', hex: '#FFFFFF' },
]

function stripConfigOf(lighting: LightingConfig, target: StripTarget): StripLightingConfig {
  return { ...STRIP_DEFAULT, ...(lighting.strips?.[target] ?? {}) }
}

const EFFECT_ICONS: Record<EffectIconName, typeof Sun> = {
  sun: Sun,
  wind: Wind,
  zap: Zap,
  droplet: Droplet,
  radar: Radar,
  star: Star,
  waves: Waves,
  ripple: AudioWaveform,
  sparkles: Sparkles,
  activity: Activity,
  rainbow: Rainbow,
  fan: Fan,
  flower: Flower2,
}

const GIF_ALIGN_OPTIONS: {
  id: GifLightingConfig['alignMode']
  label: string
  title: string
}[] = [
  { id: 'auto', label: '自动', title: '自动识别对齐' },
  { id: 'fill', label: '铺满', title: '整图铺满全部按键' },
  { id: 'manual', label: '手动', title: '手动校准' },
]

const GIF_NUMPAD_OPTIONS: {
  id: GifLightingConfig['numpad']
  label: string
  title: string
}[] = [
  { id: 'auto', label: '自动', title: '小键盘自动' },
  { id: 'skip', label: '跳过', title: '跳过小键盘' },
  { id: 'keep', label: '保留', title: '保留小键盘' },
]

const CUSTOM_SCHEME_ID = COLOR_SCHEMES.length

function schemeGradient(hue0: number, hue1: number, sat: number): string {
  const s = Math.round(clamp(sat, 0.3, 1) * 100)
  const stops = Array.from({ length: 5 }, (_, i) => {
    const raw = hue0 + (hue1 - hue0) * (i / 4)
    const h = ((raw % 1) + 1) % 1
    return `hsl(${Math.round(h * 360)} ${s}% ${i === 0 || i === 4 ? 58 : 53}%)`
  })
  return `linear-gradient(135deg, ${stops.join(', ')})`
}

type PerkeyTool = 'brush' | 'eraser' | 'select'

const PERKEY_TOOLS: { id: PerkeyTool; label: string; title: string }[] = [
  { id: 'brush', label: '画笔', title: '左键上色 · 拖动连涂 · 右键擦除 · Shift 多选' },
  { id: 'eraser', label: '橡皮', title: '左键擦除 · 拖动连擦 · 右键擦除' },
  { id: 'select', label: '选择', title: '点击选中 · 选色批量换色 · Esc 清空' },
]

const PERKEY_REGION_ICONS: Record<string, typeof Sun> = {
  all: Keyboard,
  letters: CaseSensitive,
  digits: Hash,
  wasd: Gamepad2,
  arrows: Move,
  numpad: Calculator,
}

const PERKEY_REGIONS: { id: string; label: string; match: (raw: string) => boolean }[] = [
  { id: 'all', label: '整盘', match: () => true },
  { id: 'letters', label: '字母区', match: (raw) => /^[A-Z]$/.test(raw) },
  { id: 'digits', label: '数字行', match: (raw) => /^[0-9]$/.test(raw) },
  { id: 'wasd', label: 'WASD', match: (raw) => ['W', 'A', 'S', 'D'].includes(raw) },
  { id: 'arrows', label: '方向键', match: (raw) => ['Up', 'Down', 'Left', 'Right'].includes(raw) },
  { id: 'numpad', label: '小键盘', match: (raw) => raw.startsWith('Num') },
]

function formatSigned(value: number, digits: number): string {
  const text = value.toFixed(digits)
  return value > 0 ? `+${text}` : text
}

function keyRawFromEvent(event: KeyboardEvent): string | null {
  const code = event.code
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) {
    const n = code.slice(6)
    if (n === 'Enter') return 'Enter'
    if (n === 'Add') return 'Num+'
    if (n === 'Subtract') return 'Num-'
    if (n === 'Multiply') return 'Num*'
    if (n === 'Divide') return 'Num /'
    if (n === 'Decimal') return 'Num .'
    if (n === '0') return 'Num0'
    return `Num${n}`
  }
  const map: Record<string, string> = {
    Escape: 'Esc',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    Backspace: 'Backspace',
    Tab: 'Tab',
    CapsLock: 'CapsLock',
    Enter: 'Enter',
    ShiftLeft: 'LShift',
    ShiftRight: 'RShift',
    ControlLeft: 'LCtrl',
    ControlRight: 'RCtrl',
    AltLeft: 'LAlt',
    AltRight: 'RAlt',
    MetaLeft: 'LWin',
    MetaRight: 'RWin',
    Space: 'Space',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    Insert: 'Insert',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    PageUp: 'PgUp',
    PageDown: 'PgDn',
    NumLock: 'NumLock',
  }
  return map[code] ?? null
}

function gifStorePreparingSkip(activeId: string | null, targetId: string, preparing: boolean): boolean {
  return preparing && activeId === targetId
}

function gifEngineConfig(
  g: GifLightingConfig,
  gifId: string,
  startFrame?: number,
): GifEngineConfig {
  return {
    gifId: gifId || g.gifId,
    brightness: g.brightness,
    speed: g.speed,
    loop: g.loop,
    nativeTiming: g.nativeTiming,
    frameMs: g.frameMs,
    ...(startFrame !== undefined ? { startFrame } : {}),
  }
}

function musicConfigPayload(m: MusicLightingConfig): MusicEngineConfig {
  return {
    patternId: m.patternId,
    brightness: m.brightness,
    speed: m.speed,
    smooth: m.smooth,
    gain: m.gain,
    sensitivity: m.sensitivity,
    chromatic: m.chromatic,
    ocMode: m.ocMode,
    schemeId: m.schemeId,
    customScheme: {
      hue0: m.customScheme?.hue0 ?? 0,
      hue1: m.customScheme?.hue1 ?? 1,
      sat: m.customScheme?.sat ?? 1,
    },
    color: m.color,
  }
}

export function LightingPage() {
  const session = useSession()
  const lighting = session.config?.lighting ?? null
  const gifState = useGifStore()
  const gifStateRef = useRef(gifState)
  gifStateRef.current = gifState

  const [tab, setTab] = useState<LightingTab>(() => {
    const mode = session.config?.lighting.mode
    return MODE_TABS.some((item) => item.id === mode) ? (mode as LightingTab) : 'basic'
  })
  // The action panel (lighting right sidebar) stays mounted briefly on exit so it can fade out
  // when switching between tabs that show/hide it.
  const [actionPanelTab, setActionPanelTab] = useState<LightingTab>(tab)
  const [actionPanelPhase, setActionPanelPhase] = useState<'idle' | 'leaving' | 'entering'>('idle')
  const [perkeyTool, setPerkeyTool] = useState<PerkeyTool>('brush')
  const [stripTarget, setStripTarget] = useState<StripTarget>('ambient')
  const [selectedKeyIds, setSelectedKeyIds] = useState<Set<string>>(() => new Set())
  const [paintUndo, setPaintUndo] = useState<Record<number, string>[]>([])
  const [paintRedo, setPaintRedo] = useState<Record<number, string>[]>([])
  const [musicRunning, setMusicRunning] = useState(false)
  const [gifRunning, setGifRunning] = useState(false)
  const [backgroundOutput, setBackgroundOutput] = useState<boolean>(() =>
    session.device?.id ? readBackgroundOutput(session.device.id) : false,
  )
  const [perkeyPanel, setPerkeyPanel] = useState<'overview' | 'presets'>('overview')
  const [perkeyPresets, setPerkeyPresets] = useState<PerKeyPreset[]>([])
  const [presetDialog, setPresetDialog] = useState<null | { mode: 'save' | 'rename'; target?: string }>(null)
  const [presetName, setPresetName] = useState('')
  const [presetBusy, setPresetBusy] = useState(false)
  const [gifDialog, setGifDialog] = useState<null | { mode: 'rename'; gifId: string; name: string }>(null)
  const [gifName, setGifName] = useState('')
  const [gifDeleteDialog, setGifDeleteDialog] = useState<null | { id: string; name: string }>(null)
  const [gifDeleteBusy, setGifDeleteBusy] = useState(false)

  const lightingRef = useRef<LightingConfig | null>(lighting)
  lightingRef.current = lighting
  const deviceRef = useRef(session.device)
  deviceRef.current = session.device
  const perkeyToolRef = useRef<PerkeyTool>(perkeyTool)
  perkeyToolRef.current = perkeyTool
  const paintingRef = useRef(false)
  const lastColorUndoRef = useRef(0)
  const perkeyShortcutRef = useRef<{ undo: () => void; redo: () => void }>({
    undo: () => {},
    redo: () => {},
  })
  const musicRunningRef = useRef(false)
  const gifRunningRef = useRef(false)
  // Device the currently running live stream was started on (needed when the page
  // unmounts after a device switch; deviceRef may already point at the next device).
  const liveDeviceRef = useRef<string | null>(null)
  const musicLastFrameRef = useRef<Record<number, string> | null>(null)
  const musicBackendRef = useRef(true)
  const musicBackendFrameRef = useRef<Record<number, string>>({})
  const musicBusyRef = useRef(false)
  const gifBackendRef = useRef(true)
  const gifBackendFrameRef = useRef<Record<number, string>>({})
  const gifBackendHasFrameRef = useRef(false)
  const gifBackendGifIdRef = useRef('')
  const gifBackendPreparedRef = useRef<GifPreparedFrames | null>(null)
  const gifBusyRef = useRef(false)
  const animStart = useRef(performance.now())
  const autoWriteTimer = useRef<number | null>(null)
  const musicSmoothRef = useRef<{ prev: Record<number, string> | null; last: number }>({
    prev: null,
    last: 0,
  })
  const gifPlayRef = useRef<{ frame: number; accum: number; last: number; gifId: string }>({
    frame: 0,
    accum: 0,
    last: 0,
    gifId: '',
  })
  // Key-press pulses for key-triggered effects (一触即发 / 涟漪扩散 / 如影随形).
  const pressPulsesRef = useRef<{ led: number; x: number; y: number; born: number }[]>([])
  const tabRef = useRef<LightingTab>(tab)
  tabRef.current = tab
  const actionPanelTabRef = useRef<LightingTab>(tab)
  actionPanelTabRef.current = actionPanelTab
  const tabSwitchingRef = useRef(false)
  const pendingTabRef = useRef<LightingTab | null>(null)
  const tabSwitchTimerRef = useRef<number | null>(null)
  const actionPanelPhaseRef = useRef<'idle' | 'leaving' | 'entering'>('idle')
  const actionPanelLeaveTimerRef = useRef<number | null>(null)
  const actionPanelEnterTimerRef = useRef<number | null>(null)
  const perkeyPanelRef = useRef<'overview' | 'presets'>('overview')
  perkeyPanelRef.current = perkeyPanel

  // Load persisted per-key presets once and persist on every change.
  const perkeyPresetsLoadedRef = useRef(false)
  useEffect(() => {
    void api.perkey
      .listPresets()
      .then((list) => {
        perkeyPresetsLoadedRef.current = true
        if (list.length > 0) setPerkeyPresets(list)
      })
      .catch(() => {
        perkeyPresetsLoadedRef.current = true
      })
  }, [])
  useEffect(() => {
    if (!perkeyPresetsLoadedRef.current) return
    void api.perkey.savePresets(perkeyPresets).catch(() => {})
  }, [perkeyPresets])

  // Let the top-bar orb popover tell which device id is controlled by this mounted page.
  useEffect(() => {
    const frame = document.documentElement
    frame.setAttribute('data-lighting-page-device', session.device?.id ?? '')
    return () => frame.removeAttribute('data-lighting-page-device')
  }, [session.device?.id])

  // 后台输出 preference is per device and shared with the top-bar orb popover: re-read it
  // when the device changes and listen for popover-side toggles.
  const activeDeviceIdForBg = session.device?.id ?? ''
  useEffect(() => {
    setBackgroundOutput(activeDeviceIdForBg ? readBackgroundOutput(activeDeviceIdForBg) : false)
  }, [activeDeviceIdForBg])
  useEffect(() => {
    const onPref = (event: Event) => {
      const detail = (event as CustomEvent<{ deviceId?: string; enabled?: boolean }>).detail
      if (!detail || detail.deviceId !== deviceRef.current?.id) return
      setBackgroundOutput(Boolean(detail.enabled))
    }
    window.addEventListener('twoinhub:background-output', onPref)
    return () => window.removeEventListener('twoinhub:background-output', onPref)
  }, [])
  const changeBackgroundOutput = (enabled: boolean) => {
    const deviceId = deviceRef.current?.id
    if (!deviceId) return
    writeBackgroundOutput(deviceId, enabled)
    setBackgroundOutput(enabled)
  }

  // Leaving the page flushes any pending silent write.
  useEffect(() => {
    return () => {
      if (autoWriteTimer.current !== null) {
        window.clearTimeout(autoWriteTimer.current)
        autoWriteTimer.current = null
        void writeConfigToDevice({ silent: true })
      }
    }
  }, [])

  // Cancel any in-flight tab switch fade when leaving the page.
  useEffect(() => {
    return () => {
      if (tabSwitchTimerRef.current !== null) {
        window.clearTimeout(tabSwitchTimerRef.current)
        tabSwitchTimerRef.current = null
      }
      if (actionPanelLeaveTimerRef.current !== null) {
        window.clearTimeout(actionPanelLeaveTimerRef.current)
        actionPanelLeaveTimerRef.current = null
      }
      if (actionPanelEnterTimerRef.current !== null) {
        window.clearTimeout(actionPanelEnterTimerRef.current)
        actionPanelEnterTimerRef.current = null
      }
      actionPanelPhaseRef.current = 'idle'
    }
  }, [])

  // Physical keyboard -> preview press pulses for key-triggered effects.
  useEffect(() => {
    if (tab !== 'basic' || !lighting) return
    const effectId = lighting.basic.effectId
    if (effectId !== '4' && effectId !== '7' && effectId !== '12') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const raw = keyRawFromEvent(event)
      const key = raw ? KEYS.find((item) => item.raw === raw) : undefined
      if (!key) return
      const now = performance.now()
      pressPulsesRef.current = pressPulsesRef.current.filter((p) => now - p.born < 2600)
      pressPulsesRef.current.push({
        led: key.led,
        x: key.x + key.w / 2,
        y: key.y + key.h / 2,
        born: now,
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab, lighting])

  // Stop drag-painting when the pointer is released anywhere.
  useEffect(() => {
    const stopPainting = () => {
      paintingRef.current = false
    }
    window.addEventListener('pointerup', stopPainting)
    window.addEventListener('pointercancel', stopPainting)
    return () => {
      window.removeEventListener('pointerup', stopPainting)
      window.removeEventListener('pointercancel', stopPainting)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'perkey') return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) perkeyShortcutRef.current.redo()
        else perkeyShortcutRef.current.undo()
      } else if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        perkeyShortcutRef.current.redo()
      } else if (event.key === 'Escape') {
        setSelectedKeyIds((prev) => (prev.size > 0 ? new Set() : prev))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab])

  useEffect(() => {
    musicSmoothRef.current.prev = null
  }, [
    lighting?.music.patternId,
    lighting?.music.chromatic,
    lighting?.music.schemeId,
    lighting?.music.color,
    lighting?.music.customScheme?.hue0,
    lighting?.music.customScheme?.hue1,
    lighting?.music.customScheme?.sat,
  ])

  useEffect(() => {
    const gifId = gifState.activeId ?? lighting?.gif.gifId ?? ''
    if (gifPlayRef.current.gifId !== gifId) {
      gifPlayRef.current = { frame: 0, accum: 0, last: 0, gifId }
    }
  }, [gifState.activeId, lighting?.gif.gifId])

  // Ensure the GIF library is loaded and the current config points to a real library item.
  useEffect(() => {
    if (tab !== 'gif' || !lighting) return
    if (!gifState.libraryLoaded) {
      void refreshGifLibrary()
      return
    }
    if (gifState.library.length === 0) return
    const current = gifState.library.find((item) => item.id === lighting.gif.gifId)
    if (!current) {
      const fallback = gifState.library[0]
      if (fallback) {
        updateLighting((l) => ({ ...l, gif: { ...l.gif, gifId: fallback.id } }))
        // Persist the fallback so a reload does not point at a missing library item again.
        saveConfigDraftDebounced()
      }
    }
  }, [tab, lighting, gifState.libraryLoaded, gifState.library])

  // All GIF parsing/decoding/alignment happens in the main process; the renderer asks for
  // prepared LED frames whenever the active GIF or calibration changes.
  useEffect(() => {
    if (tab !== 'gif' || !lighting) return
    const library = gifState.library
    if (!gifState.libraryLoaded || library.length === 0) return
    const current =
      library.find((item) => item.id === lighting.gif.gifId) ?? library[0]
    if (!current) return
    if (gifStorePreparingSkip(gifState.activeId, current.id, gifState.preparing)) return
    const g = lighting.gif
    const timer = window.setTimeout(() => {
      void prepareGif(current.id, {
        alignMode: g.alignMode,
        numpad: g.numpad,
        offsetX: g.offsetX,
        offsetRows: g.offsetRows,
        scaleX: g.scaleX,
      })
    }, 100)
    return () => window.clearTimeout(timer)
  }, [
    tab,
    lighting,
    gifState.libraryLoaded,
    gifState.library,
  ])

  const triggerPreviewPulse = useCallback((key: KeyDef) => {
    const now = performance.now()
    pressPulsesRef.current = pressPulsesRef.current.filter((p) => now - p.born < 2600)
    pressPulsesRef.current.push({
      led: key.led,
      x: key.x + key.w / 2,
      y: key.y + key.h / 2,
      born: now,
    })
  }, [])

  const basicColorSource = useCallback(() => {
    const l = lightingRef.current
    if (!l) return {}
    const now = performance.now()
    const speed = effectSpeedScale(l.basic.speed)
    const t = ((now - animStart.current) / 1000) * speed
    const presses: PressPulse[] = pressPulsesRef.current.map((p) => ({
      led: p.led,
      x: p.x,
      y: p.y,
      age: ((now - p.born) / 1000) * speed,
    }))
    return renderBasicColors(l.basic.effectId, t, {
      color: l.basic.color,
      rainbow: l.basic.rainbow,
      brightness: l.basic.brightness / 100,
      presses,
    })
  }, [])

  const fixedColorSource = useCallback(() => {
    const l = lightingRef.current
    if (!l) return {}
    const t = ((performance.now() - animStart.current) / 1000) * effectSpeedScale(l.firmware.speed)
    return renderFixedColors(l.firmware.effectId, t, {
      brightness: l.firmware.brightness / 100,
    })
  }, [])

  const musicColorSource = useCallback(() => {
    const l = lightingRef.current
    if (!l) return {}
    if (!musicRunningRef.current) return musicLastFrameRef.current ?? {}
    // Real path: frames are rendered in the native Node backend from captured system audio.
    if (musicBackendRef.current) return musicBackendFrameRef.current
    // Mock transport fallback (no Node backend / audio capture): keep the simulated preview.
    const m = l.music
    const now = performance.now()
    const ocScale = m.ocMode && deviceRef.current?.connection === 'usb' ? 1.25 : 1
    const t = ((now - animStart.current) / 1000) * m.speed * ocScale
    const custom = m.customScheme ?? { hue0: 0, hue1: 1, sat: 1 }
    const scheme =
      m.schemeId === CUSTOM_SCHEME_ID
        ? custom
        : COLOR_SCHEMES[clamp(Math.round(m.schemeId), 0, COLOR_SCHEMES.length - 1)]
    const raw = renderMusicColors(m.patternId, t, {
      color: m.color,
      chromatic: m.chromatic,
      scheme,
      gain: m.gain,
      sensitivity: m.sensitivity,
      brightness: clamp(m.brightness / 100, 0, 1),
    })
    const state = musicSmoothRef.current
    let out = raw
    if (m.smooth > 0.025) {
      const dt = clamp((now - (state.last || now)) / 1000, 0.001, 0.25)
      const alpha = clamp(1 - Math.exp(-dt / (m.smooth * 0.75)), 0.12, 1)
      if (state.prev) {
        const mixed: Record<number, string> = {}
        const leds = new Set<number>([
          ...Object.keys(state.prev).map(Number),
          ...Object.keys(raw).map(Number),
        ])
        for (const led of leds) {
          const next = mixHex(state.prev[led] ?? '#000000', raw[led] ?? '#000000', alpha)
          const rgb = hexToRgb(next)
          if (rgb.r + rgb.g + rgb.b > 10) mixed[led] = next
        }
        out = mixed
      }
      state.prev = out
    } else {
      state.prev = raw
    }
    state.last = now
    musicLastFrameRef.current = out
    return out
  }, [])

  const gifColorSource = useCallback(() => {
    const l = lightingRef.current
    const gs = gifStateRef.current
    if (!l || gs.frames.length === 0) return {}
    const g = l.gif
    const frames = gs.frames
    const delays = gs.delays
    const state = gifPlayRef.current
    const activeId = gs.activeId ?? ''
    if (state.gifId !== activeId) {
      state.gifId = activeId
      state.frame = 0
      state.accum = 0
    }

    // Real path: frame scheduling and streaming happen in the native Node backend GIF engine.
    // The renderer only mirrors the latest backend frame for the keyboard preview.
    const backendControlled = gifRunningRef.current && gifBackendRef.current
    if (backendControlled) {
      if (gifBackendHasFrameRef.current && gifBackendGifIdRef.current === activeId) {
        return gifBackendFrameRef.current
      }
      // Wait for the first backend frame without advancing the local clock.
      state.last = performance.now()
    } else {
      const now = performance.now()
      const dt = Math.min(0.25, Math.max(0, (now - (state.last || now)) / 1000))
      state.last = now
      if (gifRunningRef.current && frames.length > 1) {
        state.accum += dt * 1000
        let guard = 0
        while (guard++ < 8) {
          const nativeDelay = delays[state.frame] ?? 0
          const delay =
            g.nativeTiming && nativeDelay > 0
              ? clamp(Math.round(nativeDelay / Math.max(0.25, g.speed)), 20, 500)
              : clamp(Math.round(g.frameMs || 80), 20, 500)
          if (state.accum < delay) break
          state.accum -= delay
          if (state.frame + 1 >= frames.length) {
            if (g.loop) {
              state.frame = 0
            } else {
              state.frame = frames.length - 1
              state.accum = 0
              gifRunningRef.current = false
              setGifRunning(false)
              break
            }
          } else {
            state.frame += 1
          }
        }
      }
    }

    const frame = frames[Math.min(state.frame, frames.length - 1)] ?? {}
    if (g.brightness >= 100) return frame
    const out: Record<number, string> = {}
    const k = Math.max(0, g.brightness) / 100
    for (const [led, hex] of Object.entries(frame)) {
      const scaled = scaleHex(hex, k)
      if (scaled && scaled !== '#000000') out[Number(led)] = scaled
    }
    return out
  }, [])

  // GIF playback runs in the native Node backend (same architecture as music rhythm):
  // the backend engine schedules frames and feeds the stream pump; the renderer
  // polls the latest frame (~20fps) only to drive the keyboard preview. The mock
  // transport reports engine='mock' and falls back to the local simulated playback.
  useEffect(() => {
    if (!gifRunning || tab !== 'gif') return
    const deviceId = session.device?.id
    if (!deviceId) return
    let cancelled = false
    let timer = 0
    const poll = async () => {
      if (document.hidden) {
        timer = window.setTimeout(poll, 250)
        return
      }
      try {
        const status = await api.lighting.gifStatus(deviceId)
        if (cancelled) return
        if (status.engine === 'mock') {
          gifBackendRef.current = false
        } else {
          gifBackendRef.current = true
          if (status.gifId) gifBackendGifIdRef.current = status.gifId
          if (status.frameCount > 0) {
            gifPlayRef.current.frame = Math.max(
              0,
              Math.min(status.frameIndex, status.frameCount - 1),
            )
          }
          if (!status.running) {
            // Natural end (non-loop finished) or stopped elsewhere: freeze the last
            // frame locally and clear the backend's shared stream slots.
            gifRunningRef.current = false
            setGifRunning(false)
            void api.lighting.gifStop(deviceId).catch(() => {})
            return
          }
          if (status.framesRendered > 0) {
            gifBackendFrameRef.current = status.frame ?? {}
            gifBackendHasFrameRef.current = true
          }
        }
      } catch {
        // Keep the last frame; the next poll retries.
      }
      if (!cancelled) timer = window.setTimeout(poll, 50)
    }
    void poll()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [gifRunning, tab, session.device?.id])

  // Keep the backend GIF engine tuning/config in sync while live output is running.
  // If the prepared frames change (calibration/alignment re-prepared), replace them
  // in the running engine and resume from the current frame.
  useEffect(() => {
    if (!gifRunning || tab !== 'gif') return
    const deviceId = session.device?.id
    const g = lighting?.gif
    if (!deviceId || !g) return
    const gs = gifState
    const prepared = gs.prepared
    const gifId = gs.activeId ?? g.gifId
    const framesChanged = Boolean(
      prepared && gifBackendPreparedRef.current !== prepared && prepared.id === gifId,
    )
    const timer = window.setTimeout(() => {
      if (!gifRunningRef.current || !gifBackendRef.current) return
      if (framesChanged && prepared) {
        const startFrame = Math.max(
          0,
          Math.min(gifPlayRef.current.frame, Math.max(0, prepared.frames.length - 1)),
        )
        gifBackendPreparedRef.current = prepared
        gifBackendGifIdRef.current = gifId
        gifBackendHasFrameRef.current = false
        gifBackendFrameRef.current = {}
        void api.lighting
          .gifStart({
            deviceId,
            config: gifEngineConfig(g, gifId, startFrame),
            data: { leds: prepared.leds, frames: prepared.frames, delays: prepared.delays },
          })
          .then((result) => {
            if (!result.success) toast(result.message || '更新 GIF 播放帧失败', 'error')
          })
          .catch(() => {})
      } else {
        void api.lighting
          .gifUpdate({ deviceId, config: gifEngineConfig(g, gifId) })
          .catch(() => {})
      }
    }, framesChanged ? 80 : 60)
    return () => window.clearTimeout(timer)
  }, [gifRunning, tab, session.device?.id, lighting?.gif, gifState.prepared, gifState.activeId])

  // Music rhythm runs in the native Node backend (real WASAPI loopback + MusicVisualRenderer).
  // Poll the latest backend frame (~20fps) to drive the keyboard preview; the mock
  // transport reports engine='mock' and falls back to the local simulated renderer.
  useEffect(() => {
    if (!musicRunning || tab !== 'music') return
    const deviceId = session.device?.id
    if (!deviceId) return
    let cancelled = false
    let timer = 0
    const poll = async () => {
      if (document.hidden) {
        timer = window.setTimeout(poll, 250)
        return
      }
      try {
        const status = await api.lighting.musicStatus(deviceId)
        if (cancelled) return
        if (status.engine === 'mock') {
          musicBackendRef.current = false
        } else {
          musicBackendRef.current = true
          if (!status.running) {
            musicRunningRef.current = false
            setMusicRunning(false)
            return
          }
          musicBackendFrameRef.current = status.frame ?? {}
          musicLastFrameRef.current = status.frame ?? {}
        }
      } catch {
        // Keep the last frame; the next poll retries.
      }
      if (!cancelled) timer = window.setTimeout(poll, 50)
    }
    void poll()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [musicRunning, tab, session.device?.id])

  // Keep the backend music engine tuning/config in sync with the UI while live output is running.
  useEffect(() => {
    if (!musicRunning || tab !== 'music') return
    const deviceId = session.device?.id
    const music = lighting?.music
    if (!deviceId || !music) return
    const timer = window.setTimeout(() => {
      if (!musicBackendRef.current) return
      void api.lighting.musicStart({ deviceId, config: musicConfigPayload(music) }).catch(() => {})
    }, 60)
    return () => window.clearTimeout(timer)
  }, [musicRunning, tab, session.device?.id, lighting?.music])

  // Track which live stream is being shown in the foreground by this mounted LightingPage.
  useEffect(() => {
    const deviceId = session.device?.id ?? ''
    if (tab === 'music' && musicRunning) setForegroundLiveOutput(deviceId, 'music')
    else if (tab === 'gif' && gifRunning) setForegroundLiveOutput(deviceId, 'gif')
    else setForegroundLiveOutput(deviceId, null)
    return () => {
      // Leaving the tab/page ends foreground ownership (backend may still run in background).
      if (deviceId) {
        if (tab === 'music' && musicRunning) setForegroundLiveOutput(deviceId, null)
        if (tab === 'gif' && gifRunning) setForegroundLiveOutput(deviceId, null)
      }
    }
  }, [tab, musicRunning, gifRunning, session.device?.id])

  // Resume the live UI when returning to the music / GIF tab while the backend stream is
  // still running in the background (「后台输出」 enabled and the page/tab was left mid-stream).
  useEffect(() => {
    if (tab !== 'music' || musicRunningRef.current) return
    const deviceId = session.device?.id
    if (!deviceId) return
    let cancelled = false
    void api.lighting
      .musicStatus(deviceId)
      .then((status) => {
        if (cancelled || musicRunningRef.current || !status.running) return
        musicBackendRef.current = status.engine !== 'mock'
        musicBackendFrameRef.current = status.frame ?? {}
        musicLastFrameRef.current = status.frame ?? {}
        musicSmoothRef.current = { prev: null, last: 0 }
        liveDeviceRef.current = deviceId
        musicRunningRef.current = true
        setMusicRunning(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [tab, session.device?.id])
  useEffect(() => {
    if (tab !== 'gif' || gifRunningRef.current) return
    const deviceId = session.device?.id
    if (!deviceId) return
    let cancelled = false
    void api.lighting
      .gifStatus(deviceId)
      .then((status) => {
        if (cancelled || gifRunningRef.current || !status.running) return
        gifBackendRef.current = status.engine !== 'mock'
        if (status.gifId) gifBackendGifIdRef.current = status.gifId
        if (status.frameCount > 0) {
          gifPlayRef.current.frame = Math.max(
            0,
            Math.min(status.frameIndex, status.frameCount - 1),
          )
        }
        // Keep the prepared-frames reference so the running GIF is not re-uploaded as a
        // "changed" frame set just because the UI was remounted.
        const preparedNow = gifStateRef.current.prepared
        if (
          preparedNow &&
          preparedNow.id === gifBackendGifIdRef.current &&
          gifBackendPreparedRef.current !== preparedNow
        ) {
          gifBackendPreparedRef.current = preparedNow
        }
        gifBackendHasFrameRef.current = false
        gifBackendFrameRef.current = {}
        liveDeviceRef.current = deviceId
        gifRunningRef.current = true
        setGifRunning(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [tab, session.device?.id])

  // Stop the backend music/GIF engines if the page unmounts while live output is active —
  // unless 「后台输出」 is enabled for the device, in which case the stream keeps running.
  useEffect(() => {
    return () => {
      const deviceId = liveDeviceRef.current ?? deviceRef.current?.id
      const keepRunning = Boolean(deviceId) && readBackgroundOutput(deviceId!)
      if (!keepRunning) {
        if (musicRunningRef.current) {
          musicRunningRef.current = false
          if (deviceId) void api.lighting.musicStop(deviceId)
        }
        if (gifRunningRef.current) {
          gifRunningRef.current = false
          if (deviceId) void api.lighting.gifStop(deviceId)
        }
      } else {
        musicRunningRef.current = false
        gifRunningRef.current = false
      }
    }
  }, [])

  if (!lighting) {
    return (
      <div className="lighting lighting--empty">
        <span>正在读取灯光配置…</span>
      </div>
    )
  }

  const active = lighting.mode !== 'off'
  const strip = stripConfigOf(lighting, stripTarget)
  const previewTab: LightingTab =
    tab === 'strips'
      ? lighting.mode === 'firmware' ||
        lighting.mode === 'perkey' ||
        lighting.mode === 'music' ||
        lighting.mode === 'gif'
        ? lighting.mode
        : 'basic'
      : tab
  const kbSmoothsColors =
    previewTab === 'perkey' ||
    (previewTab === 'basic' &&
      (lighting.basic.effectId === '1' ||
        lighting.basic.effectId === '4' ||
        lighting.basic.effectId === '7' ||
        lighting.basic.effectId === '12')) ||
    (previewTab === 'firmware' && lighting.firmware.effectId === '17')
  const usb = session.device?.connection === 'usb'
  const activeGifId = gifState.library.some((item) => item.id === lighting.gif.gifId)
    ? lighting.gif.gifId
    : (gifState.library[0]?.id ?? '')
  const activeGif = gifState.library.find((item) => item.id === activeGifId) ?? null
  const gifFrameCount =
    gifState.activeId === activeGifId && gifState.frames.length > 0
      ? gifState.frames.length
      : (activeGif?.frameCount ?? 0)
  const customScheme = lighting.music.customScheme ?? { hue0: 0, hue1: 1, sat: 1 }
  const customSchemeActive = lighting.music.schemeId === CUSTOM_SCHEME_ID

  let colorSource: (() => Record<number, string>) | null = null
  let ledColors: Record<number, string> | null = null
  if (active) {
    if (previewTab === 'basic') colorSource = basicColorSource
    else if (previewTab === 'firmware') colorSource = fixedColorSource
    else if (previewTab === 'perkey') ledColors = lighting.perKey.colors
    else if (previewTab === 'music') colorSource = musicColorSource
    else if (previewTab === 'gif') colorSource = gifColorSource
  }

  const cancelAutoWrite = () => {
    if (autoWriteTimer.current !== null) {
      window.clearTimeout(autoWriteTimer.current)
      autoWriteTimer.current = null
    }
  }

  const scheduleAutoWrite = () => {
    cancelAutoWrite()
    autoWriteTimer.current = window.setTimeout(() => {
      autoWriteTimer.current = null
      void writeConfigToDevice({ silent: true })
    }, 480)
  }

  const applyTabSwitch = (next: LightingTab) => {
    // Flush any pending 480ms auto-write before changing mode, so the queued silent write uses
    // the tab's original mode/effect rather than the target tab's (e.g. basic -> firmware).
    if (autoWriteTimer.current !== null) {
      cancelAutoWrite()
      void writeConfigToDevice({ silent: true })
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const nextShow = next === 'perkey' || next === 'music' || next === 'gif'
    // Whether the floating action panel is actually on screen right now. Do not rely on
    // actionPanelTabRef alone: after it has faded out it keeps the last panel tab, which
    // would otherwise re-trigger a phantom fade-out flash on basic <-> firmware switches.
    const prevTab = tabRef.current
    const prevPanelShown =
      prevTab === 'perkey' ||
      prevTab === 'music' ||
      prevTab === 'gif' ||
      actionPanelPhaseRef.current !== 'idle'
    if (actionPanelLeaveTimerRef.current !== null) {
      window.clearTimeout(actionPanelLeaveTimerRef.current)
      actionPanelLeaveTimerRef.current = null
    }
    if (actionPanelEnterTimerRef.current !== null) {
      window.clearTimeout(actionPanelEnterTimerRef.current)
      actionPanelEnterTimerRef.current = null
    }
    if (nextShow) {
      // Show the sidebar once (entering) or swap its inner content in place.
      const wasLeaving = actionPanelPhaseRef.current === 'leaving'
      actionPanelTabRef.current = next
      setActionPanelTab(next)
      if (!prevPanelShown || wasLeaving) {
        if (reduceMotion) {
          actionPanelPhaseRef.current = 'idle'
          setActionPanelPhase('idle')
        } else {
          actionPanelPhaseRef.current = 'entering'
          setActionPanelPhase('entering')
          actionPanelEnterTimerRef.current = window.setTimeout(() => {
            actionPanelEnterTimerRef.current = null
            if (actionPanelPhaseRef.current === 'entering') {
              actionPanelPhaseRef.current = 'idle'
              setActionPanelPhase('idle')
            }
          }, 215)
        }
      }
    } else if (prevPanelShown) {
      // Sidebar is about to disappear: keep the old content mounted for the fade-out.
      if (reduceMotion) {
        actionPanelPhaseRef.current = 'idle'
        actionPanelTabRef.current = next
        setActionPanelTab(next)
        setActionPanelPhase('idle')
      } else {
        actionPanelPhaseRef.current = 'leaving'
        setActionPanelPhase('leaving')
        actionPanelLeaveTimerRef.current = window.setTimeout(() => {
          actionPanelLeaveTimerRef.current = null
          actionPanelPhaseRef.current = 'idle'
          // Park the panel tab on the currently active non-panel tab so later
          // basic <-> firmware switches never re-render the faded-out panel.
          actionPanelTabRef.current = tabRef.current
          setActionPanelTab(tabRef.current)
          setActionPanelPhase('idle')
        }, 90)
      }
    }
    const wasMusicRunning = musicRunningRef.current
    const wasGifRunning = gifRunningRef.current
    pressPulsesRef.current = []
    musicRunningRef.current = false
    gifRunningRef.current = false
    setMusicRunning(false)
    setGifRunning(false)
    if (wasMusicRunning || wasGifRunning) {
      const activeDeviceId = liveDeviceRef.current ?? deviceRef.current?.id
      const keepRunning = Boolean(activeDeviceId) && readBackgroundOutput(activeDeviceId!)
      if (activeDeviceId && !keepRunning) {
        if (wasMusicRunning) void api.lighting.musicStop(activeDeviceId)
        if (wasGifRunning) void api.lighting.gifStop(activeDeviceId)
      }
      if (!keepRunning) liveDeviceRef.current = null
    }
    if (next === 'music') {
      musicLastFrameRef.current = null
      musicBackendFrameRef.current = {}
      musicBackendRef.current = true
      musicSmoothRef.current = { prev: null, last: 0 }
    }
    if (next === 'gif') {
      gifBackendRef.current = true
      gifBackendFrameRef.current = {}
      gifBackendHasFrameRef.current = false
      gifBackendGifIdRef.current = ''
      gifBackendPreparedRef.current = null
      gifPlayRef.current = {
        frame: 0,
        accum: 0,
        last: 0,
        gifId: gifStateRef.current.activeId ?? lighting.gif.gifId,
      }
    }
    tabRef.current = next
    setTab(next)
    setPerkeyTool('brush')
    setSelectedKeyIds(new Set())
    lastColorUndoRef.current = 0
    // While the lights are off, tab switching only navigates the UI; keep `mode: 'off'` so the
    // preview stays dark and effect tiles stay unhighlighted until the user explicitly turns on.
    // 灯条与侧灯是独立于主灯效的硬件设置，不占用 lighting.mode。
    updateLighting((l) => {
      if (l.mode === 'off' || next === 'strips') return l
      return { ...l, mode: next }
    })
  }

  const selectTab = (next: LightingTab) => {
    if (next === tabRef.current) return
    // Switch immediately: each column's SwapStage cross-fades its own content and the
    // action panel cross-fades within the card, so there is no card-level blank frame.
    pendingTabRef.current = null
    tabSwitchingRef.current = false
    if (tabSwitchTimerRef.current !== null) {
      window.clearTimeout(tabSwitchTimerRef.current)
      tabSwitchTimerRef.current = null
    }
    applyTabSwitch(next)
  }

  /* ------------------------------------------------------------ basic */
  const patchBasic = (patch: Partial<BasicLightingConfig>) => {
    // Parameter edits must not turn lights back on while off; the explicit effect/power
    // controls are what change the mode.
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'basic',
      basic: { ...l.basic, ...patch },
    }))
    scheduleAutoWrite()
  }

  const selectTintableEffect = (effect: { id: string; name: string }) => {
    cancelAutoWrite()
    pressPulsesRef.current = []
    updateLighting((l) => ({ ...l, mode: 'basic', basic: { ...l.basic, effectId: effect.id } }))
    void writeConfigToDevice({ successMessage: `已写入键盘 · ${effect.name}` })
  }

  /* --------------------------------------------------------- firmware */
  const patchFirmware = (patch: Partial<FirmwareLightingConfig>) => {
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'firmware',
      firmware: { ...l.firmware, ...patch },
    }))
    scheduleAutoWrite()
  }

  const selectFixedEffect = (effect: { id: string; name: string }) => {
    cancelAutoWrite()
    updateLighting((l) => ({ ...l, mode: 'firmware', firmware: { ...l.firmware, effectId: effect.id } }))
    void writeConfigToDevice({ successMessage: `已写入键盘 · ${effect.name}` })
  }

  /* ------------------------------------------------------------ strips */
  const updateStrip = (patch: Partial<StripLightingConfig>) => {
    updateLighting((l) => {
      const ambient = { ...STRIP_DEFAULT, ...(l.strips?.ambient ?? {}) }
      const side = { ...STRIP_DEFAULT, ...(l.strips?.side ?? {}) }
      if (stripTarget === 'ambient') Object.assign(ambient, patch)
      else Object.assign(side, patch)
      return { ...l, strips: { ambient, side } }
    })
  }

  const patchStrip = (patch: Partial<StripLightingConfig>) => {
    updateStrip(patch)
    scheduleAutoWrite()
  }

  const selectStripMode = (mode: number) => {
    cancelAutoWrite()
    updateStrip({ mode })
    const label = stripTarget === 'ambient' ? '灯条' : '侧灯'
    const name = STRIP_MODES.find((item) => item.id === mode)?.name ?? ''
    void writeConfigToDevice({ successMessage: `已写入键盘 · ${label}${name}` })
  }

  /* ----------------------------------------------------- power toggle */
  const togglePower = () => {
    const turningOn = lighting.mode === 'off'
    if (!turningOn) {
      if (tab === 'music') {
        if (musicRunningRef.current) {
          const activeDeviceId = deviceRef.current?.id
          if (activeDeviceId) void api.lighting.musicStop(activeDeviceId)
          musicRunningRef.current = false
          setMusicRunning(false)
        }
      } else if (tab === 'gif') {
        if (gifRunningRef.current) {
          gifRunningRef.current = false
          setGifRunning(false)
          const activeDeviceId = deviceRef.current?.id
          if (activeDeviceId) void api.lighting.gifStop(activeDeviceId)
        }
      }
    }
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? (tab === 'strips' ? 'basic' : tab) : 'off',
    }))
    cancelAutoWrite()
    const name =
      tab === 'basic'
        ? (TINTABLE_EFFECTS.find((item) => item.id === lighting.basic.effectId)?.name ?? '灯效')
        : tab === 'firmware'
          ? (FIXED_EFFECTS.find((item) => item.id === lighting.firmware.effectId)?.name ?? '灯效')
          : tab === 'perkey'
            ? `${Object.keys(lighting.perKey.colors).length} 个键`
            : tab === 'music'
              ? '音乐律动'
              : 'GIF 灯效'
    void writeConfigToDevice({
      successMessage: turningOn ? `已写入键盘 · ${name}` : '已写入键盘 · 灯效已关闭',
    })
  }

  /* ----------------------------------------------------------- perkey */
  const currentPerKey = () => {
    const latest = getSessionState().config?.lighting.perKey
    return latest ?? lighting.perKey
  }

  const pushUndo = (colors: Record<number, string>) => {
    setPaintUndo((prev) => [...prev.slice(-49), { ...colors }])
    setPaintRedo([])
  }

  const paintKey = (key: KeyDef, erase: boolean, recordHistory: boolean) => {
    const perKey = currentPerKey()
    const colors = perKey.colors
    if (erase) {
      if (!(key.led in colors)) return
      if (recordHistory) pushUndo(colors)
      const next = { ...colors }
      delete next[key.led]
      updateLighting((l) => ({
        ...l,
        mode: l.mode === 'off' ? 'off' : 'perkey',
        perKey: { ...l.perKey, colors: next },
      }))
      saveConfigDraftDebounced()
    } else {
      if (colors[key.led] === perKey.brush) return
      if (recordHistory) pushUndo(colors)
      updateLighting((l) => ({
        ...l,
        mode: l.mode === 'off' ? 'off' : 'perkey',
        perKey: { ...l.perKey, colors: { ...colors, [key.led]: perKey.brush } },
      }))
      saveConfigDraftDebounced()
    }
  }

  const toggleKeySelection = (key: KeyDef) => {
    lastColorUndoRef.current = 0
    setSelectedKeyIds((prev) => {
      const next = new Set(prev)
      if (next.has(key.id)) next.delete(key.id)
      else next.add(key.id)
      return next
    })
  }

  const selectRegion = (match: (raw: string) => boolean) => {
    lastColorUndoRef.current = 0
    const next = new Set<string>()
    for (const key of KEYS) if (match(key.raw)) next.add(key.id)
    setSelectedKeyIds(next)
  }

  const invertSelection = () => {
    lastColorUndoRef.current = 0
    setSelectedKeyIds((prev) => {
      const next = new Set<string>()
      for (const key of KEYS) if (!prev.has(key.id)) next.add(key.id)
      return next
    })
  }

  const clearSelection = () => {
    lastColorUndoRef.current = 0
    setSelectedKeyIds((prev) => (prev.size > 0 ? new Set() : prev))
  }

  const choosePerkeyTool = (next: PerkeyTool) => {
    if (next === perkeyTool) return
    if (perkeyTool === 'select' && next !== 'select') {
      lastColorUndoRef.current = 0
      setSelectedKeyIds(new Set())
    }
    paintingRef.current = false
    setPerkeyTool(next)
  }

  const onPerKeyPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    key: KeyDef,
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    const tool = perkeyToolRef.current
    if (tool === 'select' || event.shiftKey) {
      paintingRef.current = false
      toggleKeySelection(key)
      return
    }
    lastColorUndoRef.current = 0
    setSelectedKeyIds((prev) => (prev.size > 0 ? new Set() : prev))
    paintingRef.current = true
    paintKey(key, tool === 'eraser', true)
  }

  const onPerKeyPointerEnter = (
    _event: ReactPointerEvent<HTMLButtonElement>,
    key: KeyDef,
  ) => {
    if (!paintingRef.current) return
    paintKey(key, perkeyToolRef.current === 'eraser', false)
  }

  const eraseKey = (_event: unknown, key: KeyDef) => {
    paintKey(key, true, true)
  }

  const fillSelection = () => {
    const ids = [...selectedKeyIds]
    if (ids.length === 0) return
    const perKey = currentPerKey()
    const next = { ...perKey.colors }
    let changed = 0
    for (const id of ids) {
      const key = KEY_BY_ID[id]
      if (!key) continue
      if (next[key.led] !== perKey.brush) {
        next[key.led] = perKey.brush
        changed += 1
      }
    }
    if (changed === 0) {
      toast('选区已是当前画笔颜色', 'info')
      return
    }
    lastColorUndoRef.current = 0
    pushUndo(perKey.colors)
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'perkey',
      perKey: { ...l.perKey, colors: next },
    }))
    saveConfigDraftDebounced()
    toast(`已填充 ${changed} 个键 · ${perKey.brush.toUpperCase()}`, 'success')
  }

  const handlePerKeyColor = (hex: string) => {
    const perKey = currentPerKey()
    const ids = [...selectedKeyIds]
    if (ids.length > 0 && perkeyToolRef.current !== 'eraser') {
      const next = { ...perKey.colors }
      let changed = 0
      for (const id of ids) {
        const key = KEY_BY_ID[id]
        if (!key) continue
        if (next[key.led] !== hex) {
          next[key.led] = hex
          changed += 1
        }
      }
      if (changed > 0) {
        const now = performance.now()
        if (now - lastColorUndoRef.current > 500) {
          pushUndo(perKey.colors)
          lastColorUndoRef.current = now
        }
        updateLighting((l) => ({
          ...l,
          mode: l.mode === 'off' ? 'off' : 'perkey',
          perKey: { ...l.perKey, brush: hex, colors: next },
        }))
        saveConfigDraftDebounced()
        return
      }
    }
    updateLighting((l) => ({ ...l, perKey: { ...l.perKey, brush: hex } }))
    saveConfigDraftDebounced()
  }

  const clearPerKey = () => {
    const perKey = currentPerKey()
    if (Object.keys(perKey.colors).length === 0) return
    lastColorUndoRef.current = 0
    pushUndo(perKey.colors)
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'perkey',
      perKey: { ...l.perKey, colors: {} },
    }))
    saveConfigDraftDebounced()
    toast('已清空全部上色 · 可撤销', 'info')
  }

  const undoPaint = () => {
    if (paintUndo.length === 0) return
    const prev = paintUndo[paintUndo.length - 1]
    const current = { ...currentPerKey().colors }
    setPaintUndo((list) => list.slice(0, -1))
    setPaintRedo((list) => [...list.slice(-49), current])
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'perkey',
      perKey: { ...l.perKey, colors: prev },
    }))
    saveConfigDraftDebounced()
    lastColorUndoRef.current = 0
    toast('已撤销', 'info')
  }

  const redoPaint = () => {
    if (paintRedo.length === 0) return
    const next = paintRedo[paintRedo.length - 1]
    const current = { ...currentPerKey().colors }
    setPaintRedo((list) => list.slice(0, -1))
    setPaintUndo((list) => [...list.slice(-49), current])
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'perkey',
      perKey: { ...l.perKey, colors: next },
    }))
    saveConfigDraftDebounced()
    lastColorUndoRef.current = 0
    toast('已重做', 'info')
  }

  perkeyShortcutRef.current.undo = undoPaint
  perkeyShortcutRef.current.redo = redoPaint

  /* ------------------------------------------------------------ music */
  const patchMusic = (patch: Partial<MusicLightingConfig>) => {
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'music',
      music: { ...l.music, ...patch },
    }))
    saveConfigDraftDebounced()
  }

  const selectMusicPattern = (pattern: { id: string; name: string }) => {
    musicSmoothRef.current.prev = null
    if (!musicRunningRef.current) musicLastFrameRef.current = null
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'music',
      music: { ...l.music, patternId: pattern.id },
    }))
    saveConfigDraftDebounced()
  }

  const toggleMusicOutput = () => {
    if (musicBusyRef.current) return
    if (musicRunningRef.current) {
      musicRunningRef.current = false
      setMusicRunning(false)
      const activeDeviceId = liveDeviceRef.current ?? deviceRef.current?.id
      liveDeviceRef.current = null
      if (activeDeviceId) void api.lighting.musicStop(activeDeviceId)
      return
    }
    const activeDeviceId = deviceRef.current?.id
    const music = lightingRef.current?.music
    if (!activeDeviceId || !music) return
    musicBusyRef.current = true
    void api.lighting
      .musicStart({ deviceId: activeDeviceId, config: musicConfigPayload(music) })
      .then((result) => {
        musicBusyRef.current = false
        if (!result.success) {
          toast(result.message || '启动音乐律动失败', 'error')
          return
        }
        if (lightingRef.current?.mode === 'off') {
          updateLighting((l) => ({ ...l, mode: 'music' }))
          saveConfigDraftDebounced()
        }
        musicBackendRef.current = true
        musicBackendFrameRef.current = {}
        musicLastFrameRef.current = null
        musicSmoothRef.current = { prev: null, last: 0 }
        liveDeviceRef.current = activeDeviceId
        musicRunningRef.current = true
        setMusicRunning(true)
      })
      .catch((error) => {
        musicBusyRef.current = false
        toast(`启动音乐律动失败：${error instanceof Error ? error.message : String(error)}`, 'error')
      })
  }

  /* -------------------------------------------------------------- gif */
  const patchGif = (patch: Partial<GifLightingConfig>) => {
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'gif',
      gif: { ...l.gif, ...patch },
    }))
    saveConfigDraftDebounced()
  }

  const selectGif = (item: { id: string; name: string }) => {
    if (gifRunningRef.current) {
      gifRunningRef.current = false
      setGifRunning(false)
      const activeDeviceId = deviceRef.current?.id
      if (activeDeviceId) void api.lighting.gifStop(activeDeviceId)
    }
    gifBackendFrameRef.current = {}
    gifBackendHasFrameRef.current = false
    gifBackendGifIdRef.current = ''
    gifBackendPreparedRef.current = null
    gifPlayRef.current = { frame: 0, accum: 0, last: 0, gifId: item.id }
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'gif',
      gif: { ...l.gif, gifId: item.id },
    }))
    saveConfigDraftDebounced()
  }

  const handleImportGif = async () => {
    try {
      const item = await importGifDialog()
      if (!item) return
      toast(`已导入 GIF · ${item.name}`, 'success')
      selectGif(item)
    } catch (error) {
      toast(`导入失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
  }

  const openGifRename = (item: { id: string; name: string }) => {
    setGifName(item.name)
    setGifDialog({ mode: 'rename', gifId: item.id, name: item.name })
  }

  const confirmGifRename = async () => {
    if (!gifDialog) return
    const next = gifName.trim()
    if (!next) {
      toast('名称不能为空', 'error')
      return
    }
    try {
      await renameGif(gifDialog.gifId, next)
      setGifDialog(null)
      toast(`已重命名 GIF · ${next}`, 'success')
    } catch (error) {
      toast(`重命名失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    }
  }

  const openRemoveGif = (item: { id: string; name: string }) => {
    setGifDeleteDialog({ id: item.id, name: item.name })
  }

  const confirmRemoveGif = async () => {
    if (!gifDeleteDialog || gifDeleteBusy) return
    const target = gifDeleteDialog
    setGifDeleteBusy(true)
    try {
      if (gifRunningRef.current) {
        gifRunningRef.current = false
        setGifRunning(false)
        const activeDeviceId = deviceRef.current?.id
        if (activeDeviceId) void api.lighting.gifStop(activeDeviceId)
      }
      gifBackendFrameRef.current = {}
      gifBackendHasFrameRef.current = false
      gifBackendGifIdRef.current = ''
      gifBackendPreparedRef.current = null
      gifPlayRef.current = { frame: 0, accum: 0, last: 0, gifId: '' }
      await removeGif(target.id)
      const remaining = getGifState().library
      const currentGifId = getSessionState().config?.lighting.gif.gifId ?? ''
      if (currentGifId === target.id) {
        const fallback = remaining[0]?.id ?? ''
        updateLighting((l) => ({ ...l, gif: { ...l.gif, gifId: fallback } }))
      }
      const saved = await saveConfigDraft({ silent: true })
      if (!saved) toast('本机配置保存失败', 'error')
      toast(`已删除 GIF · ${target.name}`, 'success')
    } catch (error) {
      toast(`删除失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setGifDeleteBusy(false)
      setGifDeleteDialog(null)
    }
  }

  /* ------------------------------------------------------- perkey presets */
  const perkeyExportPresets = (): PerKeyPreset[] => {
    const colors = currentPerKey().colors
    const current: PerKeyPreset | null =
      Object.keys(colors).length > 0
        ? {
            name: '当前配色',
            colors: Object.fromEntries(
              Object.entries(colors).map(([led, hex]) => [Number(led), hex.toUpperCase()]),
            ),
          }
        : null
    return current ? [current, ...perkeyPresets] : perkeyPresets
  }

  const openSavePreset = () => {
    setPresetName(`方案 ${perkeyPresets.length + 1}`)
    setPresetDialog({ mode: 'save' })
  }

  const openRenamePreset = (preset: PerKeyPreset) => {
    setPresetName(preset.name)
    setPresetDialog({ mode: 'rename', target: preset.name })
  }

  const confirmPresetDialog = (event?: FormEvent) => {
    event?.preventDefault()
    if (!presetDialog) return
    const name = presetName.trim()
    if (!name) {
      toast('请输入预设名称', 'error')
      return
    }
    if (presetDialog.mode === 'save') {
      const colors = currentPerKey().colors
      if (Object.keys(colors).length === 0) {
        toast('当前没有已上色的键', 'info')
        return
      }
      const upper = Object.fromEntries(
        Object.entries(colors).map(([led, hex]) => [Number(led), hex.toUpperCase()]),
      )
      setPerkeyPresets((prev) => {
        const idx = prev.findIndex((item) => item.name === name)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = { name, colors: upper }
          return next
        }
        return [...prev, { name, colors: upper }]
      })
      setPresetDialog(null)
      toast(`已保存配色预设「${name}」`, 'success')
      return
    }
    const target = presetDialog.target
    if (!target) return
    setPerkeyPresets((prev) => {
      if (target === name) return prev
      if (prev.some((item) => item.name === name)) {
        toast(`已存在同名预设「${name}」`, 'error')
        return prev
      }
      return prev.map((item) => (item.name === target ? { ...item, name } : item))
    })
    setPresetDialog(null)
  }

  const applyPerkeyPreset = (preset: PerKeyPreset) => {
    const target = currentPerKey()
    pushUndo(target.colors)
    const colors: Record<number, string> = {}
    for (const [led, hex] of Object.entries(preset.colors)) {
      const idx = Number(led)
      if (Number.isInteger(idx) && idx >= 0 && idx < LED_COUNT) colors[idx] = hex.toUpperCase()
    }
    updateLighting((l) => ({
      ...l,
      mode: l.mode === 'off' ? 'off' : 'perkey',
      perKey: { ...l.perKey, colors },
    }))
    saveConfigDraftDebounced()
    toast(`已载入配色预设「${preset.name}」· 可点「写入键盘」下发`, 'success')
  }

  const deletePerkeyPreset = (preset: PerKeyPreset) => {
    setPerkeyPresets((prev) => prev.filter((item) => item.name !== preset.name))
    toast(`已删除配色预设「${preset.name}」`, 'info')
  }

  const handleImportPerkeyPresets = async () => {
    if (presetBusy) return
    setPresetBusy(true)
    try {
      const incoming = await api.perkey.importDialog()
      if (!incoming || incoming.length === 0) return
      let added = 0
      setPerkeyPresets((prev) => {
        const next = [...prev]
        for (const preset of incoming) {
          const idx = next.findIndex((item) => item.name === preset.name)
          if (idx >= 0) next[idx] = { ...next[idx], colors: preset.colors }
          else {
            next.push(preset)
            added++
          }
        }
        return next
      })
      toast(
        added > 0
          ? `已导入 ${incoming.length} 个配色预设（新增 ${added} 个）`
          : `已导入 ${incoming.length} 个配色预设（同名已覆盖）`,
        'success',
      )
    } catch (error) {
      toast(`导入失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setPresetBusy(false)
    }
  }

  const handleExportPerkeyPresets = async () => {
    if (presetBusy) return
    setPresetBusy(true)
    try {
      const path = await api.perkey.exportDialog(perkeyExportPresets())
      if (path) toast('已导出配色预设', 'success')
    } catch (error) {
      toast(`导出失败：${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      setPresetBusy(false)
    }
  }

  const toggleGifOutput = () => {
    if (gifBusyRef.current) return
    if (gifRunningRef.current) {
      gifRunningRef.current = false
      setGifRunning(false)
      const activeDeviceId = liveDeviceRef.current ?? deviceRef.current?.id
      liveDeviceRef.current = null
      if (activeDeviceId) void api.lighting.gifStop(activeDeviceId).catch(() => {})
      return
    }
    const gs = gifStateRef.current
    if (gs.frames.length === 0) {
      toast(gs.preparing ? 'GIF 正在解码，请稍候' : '请先导入或选择 GIF 素材', 'info')
      return
    }
    const activeDeviceId = deviceRef.current?.id
    const g = lightingRef.current?.gif
    const prepared = gs.prepared
    if (!activeDeviceId || !g) return
    if (!prepared || prepared.frames.length === 0) {
      toast(gs.preparing ? 'GIF 正在解码，请稍候' : '请先导入或选择 GIF 素材', 'info')
      return
    }
    const gifId = gs.activeId ?? g.gifId
    if (prepared.id !== gifId) {
      toast('GIF 正在准备播放帧，请稍候', 'info')
      return
    }
    if (gifPlayRef.current.gifId !== gifId) {
      gifPlayRef.current = { frame: 0, accum: 0, last: 0, gifId }
    }
    const startFrame = Math.max(
      0,
      Math.min(gifPlayRef.current.frame, Math.max(0, prepared.frames.length - 1)),
    )
    gifBusyRef.current = true
    void api.lighting
      .gifStart({
        deviceId: activeDeviceId,
        config: gifEngineConfig(g, gifId, startFrame),
        data: { leds: prepared.leds, frames: prepared.frames, delays: prepared.delays },
      })
      .then((result) => {
        gifBusyRef.current = false
        if (!result.success) {
          toast(result.message || '启动 GIF 灯效失败', 'error')
          return
        }
        const currentGifId =
          gifStateRef.current.activeId ?? lightingRef.current?.gif.gifId ?? ''
        if (tabRef.current !== 'gif' || currentGifId !== gifId) {
          void api.lighting.gifStop(activeDeviceId).catch(() => {})
          return
        }
        if (lightingRef.current?.mode === 'off') {
          updateLighting((l) => ({ ...l, mode: 'gif' }))
          saveConfigDraftDebounced()
        }
        gifBackendRef.current = true
        gifBackendFrameRef.current = {}
        gifBackendHasFrameRef.current = false
        gifBackendGifIdRef.current = gifId
        gifBackendPreparedRef.current = prepared
        gifPlayRef.current.frame = startFrame
        gifPlayRef.current.accum = 0
        gifPlayRef.current.last = 0
        liveDeviceRef.current = activeDeviceId
        gifRunningRef.current = true
        setGifRunning(true)
      })
      .catch((error) => {
        gifBusyRef.current = false
        toast(`启动 GIF 灯效失败：${error instanceof Error ? error.message : String(error)}`, 'error')
      })
  }

  const resetGifCalibration = () => {
    patchGif({ numpad: 'auto', offsetX: 0, offsetRows: 0, scaleX: 1 })
  }

  const seekGifFrame = useCallback((index: number) => {
    const gs = gifStateRef.current
    if (gs.frames.length === 0) return
    const max = gs.frames.length - 1
    const next = Math.max(0, Math.min(index, max))
    const state = gifPlayRef.current
    const activeId = gs.activeId ?? ''
    if (state.gifId === activeId) state.frame = next
    else {
      state.gifId = activeId
      state.frame = next
    }
    state.accum = 0
    state.last = 0
    if (gifRunningRef.current && gifBackendRef.current) {
      const deviceId = deviceRef.current?.id
      const g = lightingRef.current?.gif
      if (deviceId && g) {
        gifBackendFrameRef.current = {}
        gifBackendHasFrameRef.current = false
        void api.lighting
          .gifUpdate({ deviceId, config: gifEngineConfig(g, activeId), seekFrame: next })
          .catch(() => {})
      }
    }
  }, [])

  const selectPerkeyPanel = (next: 'overview' | 'presets') => {
    if (next === perkeyPanelRef.current) return
    setPerkeyPanel(next)
  }

  const litCount = Object.keys(lighting.perKey.colors).length
  const activePresetName = (() => {
    const current = lighting.perKey.colors
    const currentKeys = Object.keys(current)
    for (const preset of perkeyPresets) {
      const keys = Object.keys(preset.colors)
      if (keys.length !== currentKeys.length) continue
      let same = true
      for (const key of keys) {
        if ((current[Number(key)] ?? '').toUpperCase() !== preset.colors[Number(key)].toUpperCase()) {
          same = false
          break
        }
      }
      if (same) return preset.name
    }
    return null
  })()
  const selectedCount = selectedKeyIds.size
  const activeRegionId = (() => {
    if (tab !== 'perkey' || selectedCount === 0) return null
    for (const region of PERKEY_REGIONS) {
      const keys = KEYS.filter((key) => region.match(key.raw))
      if (keys.length === selectedCount && keys.every((key) => selectedKeyIds.has(key.id))) {
        return region.id
      }
    }
    return null
  })()

  const isRealtimeTab = tab === 'music' || tab === 'gif'
  const showPreviewAction = tab === 'perkey' || isRealtimeTab

  // Right sidebar action panel:
  // - hidden on basic/firmware;
  // - fades in once when entering perkey/music/gif;
  // - stays mounted while switching within perkey/music/gif and cross-fades only its inner
  //   content so the card never blinks out between tabs;
  // - fades out for 90ms when switching back to basic/firmware.
  const showActionPanel = showPreviewAction || actionPanelPhase !== 'idle'
  const panelLeaving = actionPanelPhase === 'leaving'
  const panelTab = panelLeaving ? actionPanelTab : tab
  const panelLiveRunning =
    panelTab === tab
      ? panelTab === 'music'
        ? musicRunning
        : panelTab === 'gif'
          ? gifRunning
          : false
      : false
  // Keyed by panelTab (which equals tab during normal switches and stays on the old tab
  // while leaving), so the inner cross-fade starts on the same frame as a tab click but
  // never re-triggers while the whole panel fades out toward basic/firmware.
  const panelContentKey =
    panelTab === 'music' ? 'music' : panelTab === 'gif' ? 'gif' : 'perkey'
  const panelPrimaryAction =
    panelTab === 'perkey' ? (
      <button
        type="button"
        className="lighting-action-panel__btn"
        data-action="lighting-write"
        disabled={session.writing || !session.device?.connected}
        onClick={() => {
          // 显式「写入键盘」视为要输出当前逐键配色：若当前是关灯状态则同时开启。
          if (lightingRef.current?.mode === 'off') {
            updateLighting((l) => ({ ...l, mode: 'perkey' }))
          }
          void writeConfigToDevice({
            successMessage: `已写入键盘 · ${litCount} 个键点亮`,
          })
        }}
      >
        {session.writing ? '写入中…' : '写入键盘'}
      </button>
    ) : panelTab === 'music' || panelTab === 'gif' ? (
      <button
        type="button"
        className={`lighting-action-panel__btn${panelLiveRunning ? ' is-live' : ''}`}
        data-action="lighting-live"
        disabled={!session.device?.connected || panelLeaving}
        onClick={panelTab === 'music' ? toggleMusicOutput : toggleGifOutput}
      >
        {panelLiveRunning ? '停止实时输出' : '开始实时输出'}
      </button>
    ) : null
  const previewActionPanel = showActionPanel ? (
    <aside
      className={`lighting-action-panel${panelLeaving ? ' lighting-action-panel--leaving' : ''}${
        actionPanelPhase === 'entering' ? ' lighting-action-panel--entering' : ''
      }`}
      data-action-panel={panelTab}
      aria-label="灯效操作"
      aria-hidden={panelLeaving ? true : undefined}
    >
      <SwapStage
        className="lighting-action-panel__swap"
        contentKey={panelContentKey}
        leavingMs={60}
        enteringMs={130}
        soft
      >
        <div className="lighting-action-panel__head">
          <span className="lighting-action-panel__title">
            {panelTab === 'perkey' ? '逐键定色' : panelTab === 'music' ? '音乐律动' : 'GIF 灯效'}
          </span>
          <span
            className={`lighting-action-panel__dot${panelLiveRunning ? ' is-live' : ''}`}
            aria-hidden="true"
          />
        </div>
        <span className="lighting-action-panel__meta">
          {panelTab === 'perkey'
            ? litCount > 0
              ? `已上色 ${litCount} 键`
              : '尚未上色'
            : panelLiveRunning
              ? '实时输出中'
              : panelTab === 'gif'
                ? gifFrameCount > 0
                  ? `${gifFrameCount} 帧 · 待输出`
                  : '待选择素材'
                : '待开始输出'}
        </span>
        {panelPrimaryAction}
        {panelTab === 'music' || panelTab === 'gif' ? (
          <Tooltip content="离开灯光页后继续输出" side="left">
            <span className="lighting-action-panel__bg">
              <Switch
                checked={backgroundOutput}
                onChange={changeBackgroundOutput}
                label="后台灯效输出"
                ariaLabel="后台灯效输出"
                disabled={panelLeaving}
              />
            </span>
          </Tooltip>
        ) : null}
      </SwapStage>
    </aside>
  ) : null

  const col3SubKey =
    tab === 'music'
      ? lighting.music.chromatic
        ? 'scheme'
        : 'color'
      : tab === 'gif'
        ? lighting.gif.alignMode === 'manual'
          ? 'manual'
          : 'preview'
        : 'static'

  const manualDisabled = lighting.gif.alignMode !== 'manual'
  const colorHeading =
    tab === 'basic'
      ? '颜色'
      : tab === 'firmware'
        ? '固定颜色'
        : tab === 'perkey'
          ? '画笔颜色'
          : tab === 'strips'
            ? '颜色'
            : tab === 'music'
              ? lighting.music.chromatic
                ? '渐变方案'
                : '颜色'
              : lighting.gif.alignMode === 'manual'
                ? '校准参数'
                : '帧预览'

  const gifTotalDuration = gifState.delays.reduce((sum, d) => sum + (d > 0 ? d : 0), 0)
  const gifTimingText =
    gifState.frames.length > 0 && gifTotalDuration > 0
      ? `原速 ${gifTotalDuration} ms · 当前 ${Math.round(
          gifTotalDuration / Math.max(0.25, lighting.gif.speed),
        )} ms`
      : '原速 — ms · 当前 — ms'

  const activeModeIndex = Math.max(
    0,
    MODE_TABS.findIndex((item) => item.id === tab),
  )

  return (
    <div className="lighting">
      <div className="lighting__preview">
        <KeyboardBoard
          stripPreview={{
            ambient: stripConfigOf(lighting, 'ambient'),
            side: stripConfigOf(lighting, 'side'),
          }}
          stripVisible={tab === 'strips'}
          colorSource={colorSource}
          ledColors={ledColors}
          smoothColors={kbSmoothsColors}
          selectedKeyIds={tab === 'perkey' ? selectedKeyIds : undefined}
          className={tab === 'perkey' ? `kb--perkey kb--${perkeyTool}` : undefined}
          connection={session.device?.connection === 'wireless' ? 'wireless' : 'usb'}
          onKeyPointerDown={tab === 'perkey' ? onPerKeyPointerDown : undefined}
          onKeyPointerEnter={tab === 'perkey' ? onPerKeyPointerEnter : undefined}
          onKeyContextMenu={tab === 'perkey' ? eraseKey : undefined}
          onKeyClick={
            tab === 'basic' &&
            (lighting.basic.effectId === '4' ||
              lighting.basic.effectId === '7' ||
              lighting.basic.effectId === '12')
              ? triggerPreviewPulse
              : undefined
          }
        />
        {previewActionPanel}
      </div>

      <div
        className="lighting__modes"
        role="tablist"
        aria-label="灯光模式"
        style={{ '--mode-active-index': activeModeIndex } as React.CSSProperties}
      >
        <span className="mode-thumb" aria-hidden="true" />
        {MODE_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`mode-tab${tab === item.id ? ' is-active' : ''}`}
            onClick={() => selectTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className="lighting__editor" aria-label="灯光编辑">
        <div className="editor-grid">
          {/* ---------- Column 1: effects / regions / pattern library ---------- */}
          {/* ---------- Column 1: effects / regions / pattern library ---------- */}
          <div className="editor-col editor-col--effects">
            <SwapStage className="editor-col__swap" contentKey={`col1:${tab}`} variant="lift">
              <div className="editor-col__title">
                <h3>
                  {tab === 'perkey'
                    ? '区域选择'
                    : tab === 'music'
                      ? '律动效果'
                      : tab === 'gif'
                        ? 'GIF 素材'
                        : tab === 'strips'
                          ? stripTarget === 'ambient'
                            ? '灯条模式'
                            : '侧灯模式'
                          : '灯光效果'}
                </h3>
                {tab === 'strips' && (
                  <Segmented
                    className="perkey-view-tabs strip-target-tabs"
                    role="tablist"
                    ariaLabel="灯条与侧灯"
                    activeIndex={stripTarget === 'ambient' ? 0 : 1}
                    count={2}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={stripTarget === 'ambient'}
                      className={`segmented__btn${stripTarget === 'ambient' ? ' is-active' : ''}`}
                      onClick={() => setStripTarget('ambient')}
                    >
                      灯条
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={stripTarget === 'side'}
                      className={`segmented__btn${stripTarget === 'side' ? ' is-active' : ''}`}
                      onClick={() => setStripTarget('side')}
                    >
                      侧灯
                    </button>
                  </Segmented>
                )}
                {tab === 'perkey' && <span className="mini-pill">已选 {selectedCount}</span>}
                {tab === 'gif' && (
                  <div className="gif-head-actions">
                    <span className="mini-pill">
                      {gifState.preparing && gifFrameCount === 0
                        ? '解码中…'
                        : gifFrameCount > 0
                          ? `${gifFrameCount} 帧`
                          : '—'}
                    </span>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => void handleImportGif()}
                    >
                      导入
                    </button>
                  </div>
                )}
              </div>

              {tab === 'basic' && (
                <div className="effect-grid">
                  {TINTABLE_EFFECTS.map((effect) => {
                    const Icon = EFFECT_ICONS[effect.icon]
                    const selected = lighting.basic.effectId === effect.id && active
                    return (
                      <Tooltip key={effect.id} content={effect.desc}>
                        <button
                          type="button"
                          className={`effect-btn${selected ? ' is-active' : ''}`}
                          onClick={() => selectTintableEffect(effect)}
                        >
                          <Icon size={15} strokeWidth={2} />
                          <span className="effect-btn__text">{effect.name}</span>
                        </button>
                      </Tooltip>
                    )
                  })}
                  <Tooltip content={active ? '关闭键盘灯光' : '点击重新开启灯光'}>
                    <button
                      type="button"
                      className={`effect-btn lighting-off-card${!active ? ' is-active' : ''}`}
                      data-lighting-off
                      aria-pressed={!active}
                      onClick={togglePower}
                    >
                      <Power size={15} strokeWidth={2} />
                      <span className="effect-btn__text">关闭灯光</span>
                    </button>
                  </Tooltip>
                </div>
              )}

              {tab === 'firmware' && (
                <div className="effect-grid">
                  {FIXED_EFFECTS.map((effect) => {
                    const Icon = EFFECT_ICONS[effect.icon]
                    const selected = lighting.firmware.effectId === effect.id && active
                    return (
                      <Tooltip key={effect.id} content={effect.desc}>
                        <button
                          type="button"
                          className={`effect-btn${selected ? ' is-active' : ''}`}
                          onClick={() => selectFixedEffect(effect)}
                        >
                          <Icon size={15} strokeWidth={2} />
                          <span className="effect-btn__text">{effect.name}</span>
                        </button>
                      </Tooltip>
                    )
                  })}
                </div>
              )}

              {tab === 'strips' && (
                <div className="effect-grid">
                  {STRIP_MODES.map((mode) => {
                    const Icon = mode.icon
                    const selected = strip.mode === mode.id
                    return (
                      <Tooltip key={mode.id} content={mode.desc}>
                        <button
                          type="button"
                          className={`effect-btn${selected ? ' is-active' : ''}`}
                          onClick={() => selectStripMode(mode.id)}
                        >
                          <Icon size={15} strokeWidth={2} />
                          <span className="effect-btn__text">{mode.name}</span>
                        </button>
                      </Tooltip>
                    )
                  })}
                </div>
              )}

              {tab === 'perkey' && (
                <div className="perkey-groups">
                  <div className="effect-grid">
                    {PERKEY_REGIONS.map((region) => {
                      const Icon = PERKEY_REGION_ICONS[region.id] ?? Keyboard
                      return (
                        <Tooltip key={region.id} content={`选中${region.label}`}>
                          <button
                            type="button"
                            className={`effect-btn${activeRegionId === region.id ? ' is-active' : ''}`}
                            onClick={() => selectRegion(region.match)}
                          >
                            <Icon size={15} strokeWidth={2} />
                            <span className="effect-btn__text">{region.label}</span>
                          </button>
                        </Tooltip>
                      )
                    })}
                  </div>

                  <Tooltip content="用当前颜色填充选区">
                    <button
                      type="button"
                      className="effect-btn effect-btn--primary perkey-fill-btn"
                      disabled={selectedCount === 0}
                      onClick={fillSelection}
                    >
                      <PaintBucket size={15} strokeWidth={2} />
                      <span className="effect-btn__text">填充选区</span>
                    </button>
                  </Tooltip>

                  <div className="effect-grid perkey-tool-row">
                    <Tooltip content="撤销 (Ctrl+Z)">
                      <button
                        type="button"
                        className="effect-btn effect-btn--icon"
                        disabled={paintUndo.length === 0}
                        aria-label="撤销"
                        onClick={undoPaint}
                      >
                        <Undo2 size={16} strokeWidth={2} />
                      </button>
                    </Tooltip>
                    <Tooltip content="重做 (Ctrl+Y)">
                      <button
                        type="button"
                        className="effect-btn effect-btn--icon"
                        disabled={paintRedo.length === 0}
                        aria-label="重做"
                        onClick={redoPaint}
                      >
                        <Redo2 size={16} strokeWidth={2} />
                      </button>
                    </Tooltip>
                    <Tooltip content="反选键位">
                      <button
                        type="button"
                        className="effect-btn effect-btn--icon"
                        aria-label="反选"
                        onClick={invertSelection}
                      >
                        <ArrowLeftRight size={16} strokeWidth={2} />
                      </button>
                    </Tooltip>
                    <Tooltip content="清空选区 (Esc)">
                      <button
                        type="button"
                        className="effect-btn effect-btn--icon"
                        disabled={selectedCount === 0}
                        aria-label="清空选区"
                        onClick={clearSelection}
                      >
                        <SquareDashed size={16} strokeWidth={2} />
                      </button>
                    </Tooltip>
                    <Tooltip content="清空全部上色（可撤销）">
                      <button
                        type="button"
                        className="effect-btn effect-btn--icon"
                        disabled={litCount === 0}
                        aria-label="清空全部上色"
                        onClick={clearPerKey}
                      >
                        <Trash2 size={16} strokeWidth={2} />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )}

              {tab === 'music' && (
                <div className="effect-grid effect-grid--scroll">
                  {MUSIC_PATTERNS.map((pattern) => {
                    const selected = lighting.music.patternId === pattern.id && active
                    return (
                      <Tooltip key={pattern.id} content={pattern.desc}>
                        <button
                          type="button"
                          className={`effect-btn${selected ? ' is-active' : ''}`}
                          onClick={() => selectMusicPattern(pattern)}
                        >
                          <Music size={15} strokeWidth={2} />
                          <span className="effect-btn__text">{pattern.name}</span>
                        </button>
                      </Tooltip>
                    )
                  })}
                </div>
              )}

              {tab === 'gif' && (
                <div className="gif-left">
                  {gifState.error ? (
                    <div className="gif-empty">
                      <span className="gif-empty__title">GIF 解码失败</span>
                      <span className="gif-empty__desc">{gifState.error}</span>
                    </div>
                  ) : gifState.library.length === 0 ? (
                    <div className="gif-empty">
                      <span className="gif-empty__title">
                        {gifState.libraryLoaded ? '还没有 GIF 素材' : '正在读取素材库…'}
                      </span>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => void handleImportGif()}
                      >
                        导入 GIF
                      </button>
                    </div>
                  ) : (
                    <div className="gif-grid gif-grid--scroll">
                      {gifState.library.map((item) => {
                        const selected = activeGifId === item.id && active
                        const count =
                          item.id === activeGifId && gifState.frames.length > 0
                            ? gifState.frames.length
                            : item.frameCount
                        return (
                          <div key={item.id} className="gif-tile-wrap">
                            <Tooltip content={`${item.name}${count ? ` · ${count} 帧` : ''}`}>
                              <button
                                type="button"
                                className={`gif-tile${selected ? ' is-active' : ''}`}
                                onClick={() => selectGif(item)}
                              >
                                <Sparkles size={15} strokeWidth={2} />
                                <span className="gif-tile__name">{item.name}</span>
                                <span className="gif-tile__meta">
                                  {item.id === activeGifId && gifState.preparing && !count
                                    ? '解码中…'
                                    : count
                                      ? `${count} 帧`
                                      : '—'}
                                </span>
                              </button>
                            </Tooltip>
                            <div className="gif-tile__actions">
                              <Tooltip content="重命名">
                                <button
                                  type="button"
                                  className="gif-tile__action"
                                  aria-label={`重命名 ${item.name}`}
                                  onClick={() => openGifRename(item)}
                                >
                                  <Pencil size={12} strokeWidth={2} />
                                </button>
                              </Tooltip>
                              <Tooltip content="删除">
                                <button
                                  type="button"
                                  className="gif-tile__action gif-tile__action--danger"
                                  aria-label={`删除 ${item.name}`}
                                  onClick={() => openRemoveGif(item)}
                                >
                                  <Trash2 size={12} strokeWidth={2} />
                                </button>
                              </Tooltip>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <div className="seg-row">
                    <span className="seg-row__label">对齐</span>
                    <Segmented
                      ariaLabel="对齐方式"
                      activeIndex={Math.max(
                        0,
                        GIF_ALIGN_OPTIONS.findIndex((option) => option.id === lighting.gif.alignMode),
                      )}
                      count={GIF_ALIGN_OPTIONS.length}
                    >
                      {GIF_ALIGN_OPTIONS.map((option) => (
                        <Tooltip key={option.id} content={option.title}>
                          <button
                            type="button"
                            className={`segmented__btn${lighting.gif.alignMode === option.id ? ' is-active' : ''}`}
                            onClick={() => patchGif({ alignMode: option.id })}
                          >
                            {option.label}
                          </button>
                        </Tooltip>
                      ))}
                    </Segmented>
                  </div>
                  <div className="seg-row">
                    <span className="seg-row__label">小键盘</span>
                    <Segmented
                      ariaLabel="小键盘模式"
                      activeIndex={Math.max(
                        0,
                        GIF_NUMPAD_OPTIONS.findIndex((option) => option.id === lighting.gif.numpad),
                      )}
                      count={GIF_NUMPAD_OPTIONS.length}
                    >
                      {GIF_NUMPAD_OPTIONS.map((option) => (
                        <Tooltip key={option.id} content={option.title}>
                          <button
                            type="button"
                            className={`segmented__btn${lighting.gif.numpad === option.id ? ' is-active' : ''}`}
                            disabled={manualDisabled}
                            onClick={() => patchGif({ numpad: option.id })}
                          >
                            {option.label}
                          </button>
                        </Tooltip>
                      ))}
                    </Segmented>
                  </div>
                </div>
              )}
            </SwapStage>
          </div>

          {/* ---------- Column 2: speed, brightness & parameters ---------- */}
          {/* ---------- Column 2: speed, brightness & parameters ---------- */}
          <div className="editor-col editor-col--tuning">
            <SwapStage className="editor-col__swap" contentKey={`col2:${tab}`} variant="lift">
              <div className="editor-col__title">
                {tab === 'perkey' ? (
                  <SwapStage className="perkey-title-swap" contentKey={perkeyPanel} variant="cross">
                    <h3>{perkeyPanel === 'overview' ? '上色概况' : '配色预设'}</h3>
                  </SwapStage>
                ) : (
                  <h3>灯效参数</h3>
                )}
                {tab === 'perkey' && (
                  <Segmented
                    className="perkey-view-tabs"
                    role="tablist"
                    ariaLabel="逐键定色面板"
                    activeIndex={perkeyPanel === 'overview' ? 0 : 1}
                    count={2}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={perkeyPanel === 'overview'}
                      className={`segmented__btn${perkeyPanel === 'overview' ? ' is-active' : ''}`}
                      onClick={() => selectPerkeyPanel('overview')}
                    >
                      上色概况
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={perkeyPanel === 'presets'}
                      className={`segmented__btn${perkeyPanel === 'presets' ? ' is-active' : ''}`}
                      onClick={() => selectPerkeyPanel('presets')}
                    >
                      配色预设
                    </button>
                  </Segmented>
                )}
                {tab === 'music' && (
                  <Tooltip content={usb ? undefined : '有线加速仅 USB 有线连接可用'}>
                    <span className="switch-wrap">
                      <Switch
                        checked={lighting.music.ocMode && usb}
                        onChange={(checked) => patchMusic({ ocMode: checked })}
                        label="有线加速"
                        ariaLabel="有线加速模式"
                        disabled={!usb}
                      />
                    </span>
                  </Tooltip>
                )}
              </div>

              {tab === 'basic' && (
                <div className="tuning-stack">
                  <Slider
                    label="灯光亮度"
                    display={`${lighting.basic.brightness}%`}
                    minLabel="0%"
                    maxLabel="100%"
                    value={lighting.basic.brightness}
                    min={0}
                    max={100}
                    step={20}
                    onChange={(value) => patchBasic({ brightness: value })}
                  />
                  <Slider
                    label="动画速度"
                    display={`${Math.round(lighting.basic.speed / 20)} / 5 档`}
                    minLabel="0 档"
                    maxLabel="5 档"
                    value={lighting.basic.speed}
                    min={0}
                    max={100}
                    step={20}
                    onChange={(value) => patchBasic({ speed: value })}
                  />
                </div>
              )}

              {tab === 'firmware' && (
                <div className="tuning-stack">
                  <Slider
                    label="灯光亮度"
                    display={`${lighting.firmware.brightness}%`}
                    minLabel="0%"
                    maxLabel="100%"
                    value={lighting.firmware.brightness}
                    min={0}
                    max={100}
                    step={20}
                    onChange={(value) => patchFirmware({ brightness: value })}
                  />
                  <Slider
                    label="动画速度"
                    display={`${Math.round(lighting.firmware.speed / 20)} / 5 档`}
                    minLabel="0 档"
                    maxLabel="5 档"
                    value={lighting.firmware.speed}
                    min={0}
                    max={100}
                    step={20}
                    onChange={(value) => patchFirmware({ speed: value })}
                  />
                </div>
              )}

              {tab === 'strips' && (
                <div className="tuning-stack">
                  <Slider
                    label="亮度"
                    display={`${Math.round(strip.brightness * 25)}%`}
                    minLabel="0%"
                    maxLabel="100%"
                    value={strip.brightness}
                    min={0}
                    max={4}
                    step={1}
                    onChange={(value) => patchStrip({ brightness: value })}
                  />
                  <Slider
                    label="速度"
                    display={`${strip.speed} / 4 档`}
                    minLabel="0 档"
                    maxLabel="4 档"
                    value={strip.speed}
                    min={0}
                    max={4}
                    step={1}
                    onChange={(value) => patchStrip({ speed: value })}
                  />
                </div>
              )}

              {tab === 'perkey' && (
                <SwapStage className="perkey-panel-swap" contentKey={perkeyPanel} variant="cross">
                  {perkeyPanel === 'overview' ? (
                    <div className="perkey-overview">
                      <div className="perkey-card perkey-card--lit">
                        <span className="perkey-card__label">已上色</span>
                        <div className="perkey-stat__value">
                          <strong>{litCount}</strong>
                          <span>/ {KEYS.length} 键</span>
                        </div>
                        <div className="perkey-stat__bar" aria-hidden="true">
                          <span style={{ width: `${(litCount / KEYS.length) * 100}%` }} />
                        </div>
                      </div>
                      <div className="perkey-overview__row">
                        <div className="perkey-card perkey-card--mini">
                          <span className="perkey-card__label">已选键位</span>
                          <span className="perkey-card__num">
                            {selectedCount}
                            <em>键</em>
                          </span>
                        </div>
                        <div className="perkey-card perkey-card--mini">
                          <span className="perkey-card__label">当前画笔</span>
                          <span className="perkey-card__brush">
                            <i style={{ background: lighting.perKey.brush }} />
                            {lighting.perKey.brush.toUpperCase()}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="perkey-presets">
                      <div className="perkey-presets__toolbar">
                        <span className="mini-pill">{perkeyPresets.length} 个</span>
                        <div className="gif-head-actions">
                          <Tooltip content="把当前配色保存为预设">
                            <button type="button" className="mini-btn" onClick={openSavePreset}>
                              保存
                            </button>
                          </Tooltip>
                          <Tooltip content="导入配色预设（JSON）">
                            <button
                              type="button"
                              className="mini-btn"
                              disabled={presetBusy}
                              onClick={() => void handleImportPerkeyPresets()}
                            >
                              导入
                            </button>
                          </Tooltip>
                          <Tooltip content="导出配色预设（JSON）">
                            <button
                              type="button"
                              className="mini-btn"
                              disabled={presetBusy}
                              onClick={() => void handleExportPerkeyPresets()}
                            >
                              导出
                            </button>
                          </Tooltip>
                        </div>
                      </div>
                      {perkeyPresets.length === 0 ? (
                        <div className="gif-empty">
                          <span className="gif-empty__title">
                            {lighting.perKey.colors && litCount > 0
                              ? '还没有配色预设'
                              : '还没有配色预设'}
                          </span>
                          <button type="button" className="mini-btn" onClick={openSavePreset}>
                            保存当前配色
                          </button>
                        </div>
                      ) : (
                        <div className="gif-grid gif-grid--scroll perkey-preset-grid">
                          {perkeyPresets.map((preset) => {
                            const keyCount = Object.keys(preset.colors).length
                            const activePreset = activePresetName === preset.name
                            return (
                              <div key={preset.name} className="gif-tile-wrap">
                                <Tooltip content={`${preset.name} · ${keyCount} 键`}>
                                  <button
                                    type="button"
                                    className={`gif-tile${activePreset ? ' is-active' : ''}`}
                                    onClick={() => applyPerkeyPreset(preset)}
                                  >
                                    <Palette size={15} strokeWidth={2} />
                                    <span className="gif-tile__name">{preset.name}</span>
                                    <span className="gif-tile__meta">{keyCount} 键</span>
                                  </button>
                                </Tooltip>
                                <div className="gif-tile__actions">
                                  <Tooltip content="重命名">
                                    <button
                                      type="button"
                                      className="gif-tile__action"
                                      aria-label={`重命名 ${preset.name}`}
                                      onClick={() => openRenamePreset(preset)}
                                    >
                                      <Pencil size={12} strokeWidth={2} />
                                    </button>
                                  </Tooltip>
                                  <Tooltip content="删除">
                                    <button
                                      type="button"
                                      className="gif-tile__action gif-tile__action--danger"
                                      aria-label={`删除 ${preset.name}`}
                                      onClick={() => deletePerkeyPreset(preset)}
                                    >
                                      <Trash2 size={12} strokeWidth={2} />
                                    </button>
                                  </Tooltip>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </SwapStage>
              )}

              {tab === 'music' && (
                <div className="tuning-music">
                  <div className="tuning-music__grid">
                    <Slider
                      label="动画速度"
                      display={`${Math.round((lighting.music.speed / 1.2) * 100)}%`}
                      minLabel="50%"
                      maxLabel="170%"
                      value={lighting.music.speed}
                      min={0.6}
                      max={2.04}
                      step={0.12}
                      onChange={(value) => patchMusic({ speed: value })}
                    />
                    <Slider
                      label="亮度"
                      display={`${Math.round(lighting.music.brightness)}%`}
                      minLabel="0%"
                      maxLabel="100%"
                      value={lighting.music.brightness}
                      min={0}
                      max={100}
                      step={20}
                      onChange={(value) => patchMusic({ brightness: value })}
                    />
                    <Slider
                      label="输入增益"
                      display={`${lighting.music.gain.toFixed(1)}×`}
                      minLabel="0.4×"
                      maxLabel="2.0×"
                      value={lighting.music.gain}
                      min={0.4}
                      max={2}
                      step={0.1}
                      onChange={(value) => patchMusic({ gain: value })}
                    />
                    <Slider
                      label="响应灵敏度"
                      display={`${lighting.music.sensitivity.toFixed(1)}×`}
                      minLabel="0.5×"
                      maxLabel="2.5×"
                      value={lighting.music.sensitivity}
                      min={0.5}
                      max={2.5}
                      step={0.1}
                      onChange={(value) => patchMusic({ sensitivity: value })}
                    />
                  </div>
                  <Slider
                    label="过渡平滑"
                    display={`${lighting.music.smooth.toFixed(2)}s`}
                    minLabel="0.02s"
                    maxLabel="0.30s"
                    value={lighting.music.smooth}
                    min={0.02}
                    max={0.3}
                    step={0.02}
                    onChange={(value) => patchMusic({ smooth: value })}
                  />
                </div>
              )}

              {tab === 'gif' && (
                <div className="tuning-stack">
                  {lighting.gif.nativeTiming ? (
                    <Slider
                      label="倍速"
                      display={`${lighting.gif.speed.toFixed(2)}×`}
                      minLabel="0.25×"
                      maxLabel="4.0×"
                      value={lighting.gif.speed}
                      min={0.25}
                      max={4}
                      step={0.25}
                      onChange={(value) => patchGif({ speed: value })}
                    />
                  ) : (
                    <Slider
                      label="固定帧间隔"
                      display={`${lighting.gif.frameMs} ms`}
                      minLabel="20 ms"
                      maxLabel="500 ms"
                      value={lighting.gif.frameMs}
                      min={20}
                      max={500}
                      step={20}
                      onChange={(value) => patchGif({ frameMs: value })}
                    />
                  )}
                  <Slider
                    label="亮度"
                    display={`${lighting.gif.brightness}%`}
                    minLabel="0%"
                    maxLabel="100%"
                    value={lighting.gif.brightness}
                    min={0}
                    max={100}
                    step={20}
                    onChange={(value) => patchGif({ brightness: value })}
                  />
                  <div className="option-row">
                    <Switch
                      checked={lighting.gif.nativeTiming}
                      onChange={(checked) => patchGif({ nativeTiming: checked })}
                      label="按原始帧时长"
                      ariaLabel="按原始帧时长"
                    />
                    <Switch
                      checked={lighting.gif.loop}
                      onChange={(checked) => patchGif({ loop: checked })}
                      label="循环播放"
                      ariaLabel="循环播放"
                    />
                  </div>
                </div>
              )}
            </SwapStage>
          </div>

          {/* ---------- Column 3: color / calibration + actions ---------- */}
          <div className="editor-col editor-col--color">
            <SwapStage className="editor-col__swap" contentKey={`col3:${tab}`} variant="lift">
              <SwapStage key={tab} className="editor-col__swap" contentKey={col3SubKey} leavingMs={70} enteringMs={140}>

                <div className="editor-col__title">
                  <h3>{colorHeading}</h3>
                  {tab === 'basic' && (
                    <Switch
                      checked={lighting.basic.rainbow}
                      onChange={(checked) => patchBasic({ rainbow: checked })}
                      label="七彩"
                      ariaLabel="七彩流光"
                    />
                  )}
                  {tab === 'perkey' && (
                    <div
                      className="tool-tabs"
                      role="group"
                      aria-label="绘制工具"
                      style={
                        {
                          '--tool-active-index': Math.max(
                            0,
                            PERKEY_TOOLS.findIndex((tool) => tool.id === perkeyTool),
                          ),
                        } as React.CSSProperties
                      }
                    >
                      <span className="tool-tabs__thumb" aria-hidden="true" />
                      {PERKEY_TOOLS.map((tool) => (
                        <Tooltip key={tool.id} content={tool.title}>
                          <button
                            type="button"
                            className={`tool-tabs__btn${perkeyTool === tool.id ? ' is-active' : ''}`}
                            aria-pressed={perkeyTool === tool.id}
                            onClick={() => choosePerkeyTool(tool.id)}
                          >
                            {tool.label}
                          </button>
                        </Tooltip>
                      ))}
                    </div>
                  )}
                  {tab === 'music' && (
                    <div className="editor-col__title-actions">
                      {lighting.music.chromatic && (
                        <Tooltip content="重置自定义渐变参数">
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() =>
                              patchMusic({
                                schemeId: CUSTOM_SCHEME_ID,
                                customScheme: { hue0: 0, hue1: 1, sat: 1 },
                              })
                            }
                          >
                            重置配色
                          </button>
                        </Tooltip>
                      )}
                      <Switch
                        checked={lighting.music.chromatic}
                        onChange={(checked) => patchMusic({ chromatic: checked })}
                        label="多色渐变"
                        ariaLabel="多色渐变模式"
                      />
                    </div>
                  )}
                  {tab === 'gif' && !manualDisabled && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={resetGifCalibration}
                    >
                      重置校准
                    </button>
                  )}
                </div>

                {tab === 'basic' && (
                  <ColorPicker
                    value={lighting.basic.color}
                    disabled={lighting.basic.rainbow}
                    onChange={(hex) => patchBasic({ color: hex })}
                  />
                )}

                {tab === 'firmware' && (
                  <ColorPicker
                    value="#DADADA"
                    onChange={() => {}}
                    disabled
                  />
                )}

                {tab === 'perkey' && (
                  <ColorPicker
                    value={lighting.perKey.brush}
                    disabled={perkeyTool === 'eraser'}
                    onChange={handlePerKeyColor}
                  />
                )}

                {tab === 'strips' && (
                  <div className={`strip-colors${strip.mode < 3 ? ' is-muted' : ''}`}>
                    <div
                      className="strip-color-tray"
                      role="group"
                      aria-label={`${stripTarget === 'ambient' ? '灯条' : '侧灯'}颜色`}
                    >
                      {STRIP_COLORS.map((color) => {
                        const selected = strip.color === color.id
                        const darkCheck = color.id === 3 || color.id === 5 || color.id === 6
                        return (
                          <button
                            key={color.id}
                            type="button"
                            className={`strip-color-item${selected ? ' is-active' : ''}`}
                            aria-label={color.name}
                            aria-pressed={selected}
                            disabled={strip.mode < 3}
                            onClick={() => patchStrip({ color: color.id })}
                          >
                            <span
                              className="strip-color-disc"
                              style={{ background: color.hex }}
                              aria-hidden="true"
                            >
                              {selected && (
                                <Check
                                  className="strip-color-check"
                                  size={13}
                                  strokeWidth={2.8}
                                  color={darkCheck ? '#18191a' : '#ffffff'}
                                />
                              )}
                            </span>
                            <span className="strip-color-name">{color.name}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {tab === 'music' &&
                  (lighting.music.chromatic ? (
                    <div className="scheme-panel">
                      <div className="scheme-swatches" role="group" aria-label="渐变方案">
                        {COLOR_SCHEMES.map((scheme, index) => {
                          const selected = lighting.music.schemeId === index
                          const swatch =
                            index === 0
                              ? 'conic-gradient(from 210deg, #ff3b30, #ffd43b, #32d583, #22d3ee, #4c8dff, #9b6bff, #ff4d8d, #ff3b30)'
                              : schemeGradient(scheme.hue0, scheme.hue1, scheme.sat)
                          return (
                            <Tooltip key={scheme.name} content={scheme.name}>
                              <button
                                type="button"
                                className={`scheme-swatch${selected ? ' is-active' : ''}`}
                                style={{ background: swatch }}
                                aria-label={scheme.name}
                                aria-pressed={selected}
                                onClick={() => patchMusic({ schemeId: index })}
                              />
                            </Tooltip>
                          )
                        })}
                        <Tooltip content="自定义渐变">
                          <button
                            type="button"
                            className={`scheme-swatch scheme-swatch--custom${customSchemeActive ? ' is-active' : ''}`}
                            style={{
                              background: schemeGradient(
                                customScheme.hue0,
                                customScheme.hue1,
                                customScheme.sat,
                              ),
                            }}
                            aria-label="自定义渐变"
                            aria-pressed={customSchemeActive}
                            onClick={() => patchMusic({ schemeId: CUSTOM_SCHEME_ID })}
                          />
                        </Tooltip>
                      </div>

                      <div className="tuning-grid scheme-tuning">
                        <Slider
                          label="起始色相"
                          display={`${Math.round(customScheme.hue0 * 360)}°`}
                          minLabel="0°"
                          maxLabel="360°"
                          value={Math.round(customScheme.hue0 * 360)}
                          min={0}
                          max={360}
                          step={15}
                          onChange={(value) =>
                            patchMusic({
                              schemeId: CUSTOM_SCHEME_ID,
                              customScheme: { ...customScheme, hue0: value / 360 },
                            })
                          }
                        />
                        <Slider
                          label="结束色相"
                          display={`${Math.round(customScheme.hue1 * 360)}°`}
                          minLabel="0°"
                          maxLabel="360°"
                          value={Math.round(customScheme.hue1 * 360)}
                          min={0}
                          max={360}
                          step={15}
                          onChange={(value) =>
                            patchMusic({
                              schemeId: CUSTOM_SCHEME_ID,
                              customScheme: { ...customScheme, hue1: value / 360 },
                            })
                          }
                        />
                        <Slider
                          label="饱和度"
                          display={`${Math.round(customScheme.sat * 100)}%`}
                          minLabel="20%"
                          maxLabel="100%"
                          value={Math.round(customScheme.sat * 100)}
                          min={20}
                          max={100}
                          step={10}
                          onChange={(value) =>
                            patchMusic({
                              schemeId: CUSTOM_SCHEME_ID,
                              customScheme: { ...customScheme, sat: value / 100 },
                            })
                          }
                        />
                      </div>

                    </div>
                  ) : (
                    <ColorPicker
                      value={lighting.music.color}
                      onChange={(hex) => patchMusic({ color: hex })}
                    />
                  ))}

                {tab === 'gif' && (
                  <div className="gif-calibration">
                    {lighting.gif.alignMode === 'manual' ? (
                      <div className="tuning-grid">
                        <Slider
                          label="水平偏移"
                          display={formatSigned(lighting.gif.offsetX, 2)}
                          minLabel="-1.5"
                          maxLabel="+1.5"
                          value={lighting.gif.offsetX}
                          min={-1.5}
                          max={1.5}
                          step={0.25}
                          onChange={(value) => patchGif({ offsetX: value })}
                        />
                        <Slider
                          label="垂直偏移"
                          display={formatSigned(lighting.gif.offsetRows, 0)}
                          minLabel="-3"
                          maxLabel="+3"
                          value={lighting.gif.offsetRows}
                          min={-3}
                          max={3}
                          step={1}
                          onChange={(value) => patchGif({ offsetRows: value })}
                        />
                        <Slider
                          label="横向缩放"
                          display={`${Math.round(lighting.gif.scaleX * 100)}%`}
                          minLabel="50%"
                          maxLabel="150%"
                          value={lighting.gif.scaleX}
                          min={0.5}
                          max={1.5}
                          step={0.1}
                          onChange={(value) => patchGif({ scaleX: value })}
                        />
                      </div>
                    ) : (
                      <GifFramePreview
                        frames={gifState.frames}
                        activeId={gifState.activeId ?? ''}
                        preparing={gifState.preparing}
                        error={gifState.error}
                        onSeek={seekGifFrame}
                        timingText={gifTimingText}
                      />
                    )}
                  </div>
                )}
              </SwapStage>
            </SwapStage>
          </div>

        </div>
      </section>

      <FadeModal
        open={Boolean(presetDialog)}
        label="配色预设"
        onClose={() => setPresetDialog(null)}
      >
        {presetDialog && (
          <form className="ui-modal__card" onSubmit={confirmPresetDialog}>
            <h4>{presetDialog.mode === 'save' ? '保存配色预设' : '重命名配色预设'}</h4>
            <input
              className="ui-modal__input"
              autoFocus
              value={presetName}
              maxLength={40}
              placeholder="预设名称"
              onChange={(event) => setPresetName(event.target.value)}
            />
            <div className="ui-modal__actions">
              <button type="button" className="mini-btn" onClick={() => setPresetDialog(null)}>
                取消
              </button>
              <button type="submit" className="mini-btn mini-btn--primary">
                确定
              </button>
            </div>
          </form>
        )}
      </FadeModal>

      <FadeModal
        open={Boolean(gifDialog)}
        label="重命名 GIF"
        onClose={() => setGifDialog(null)}
      >
        {gifDialog && (
          <form
            className="ui-modal__card"
            onSubmit={(event) => {
              event.preventDefault()
              void confirmGifRename()
            }}
          >
            <h4>重命名 GIF 素材</h4>
            <input
              className="ui-modal__input"
              autoFocus
              value={gifName}
              maxLength={60}
              placeholder="素材名称"
              onChange={(event) => setGifName(event.target.value)}
            />
            <div className="ui-modal__actions">
              <button type="button" className="mini-btn" onClick={() => setGifDialog(null)}>
                取消
              </button>
              <button type="submit" className="mini-btn mini-btn--primary">
                确定
              </button>
            </div>
          </form>
        )}
      </FadeModal>

      <ConfirmDialog
        open={Boolean(gifDeleteDialog)}
        title="删除 GIF 素材"
        message={
          gifDeleteDialog
            ? `确定要删除「${gifDeleteDialog.name}」吗？\n\n素材文件会从素材库中永久删除，无法恢复。`
            : ''
        }
        confirmLabel="删除"
        danger
        busy={gifDeleteBusy}
        onConfirm={() => void confirmRemoveGif()}
        onCancel={() => setGifDeleteDialog(null)}
      />
    </div>
  )
}