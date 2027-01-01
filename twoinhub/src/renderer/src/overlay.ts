import {
  DEFAULT_NOTIFICATION_SETTINGS,
  normalizeNotificationSettings,
  type AppNotification,
  type NotificationSettings,
} from '@shared/notifications'
import { DEFAULT_THEME_SETTINGS, normalizeThemeSettings, resolveThemeMode } from '@shared/theme'

import './styles/tokens.css'
import './styles/notifications.css'

const THEME_STORAGE_KEY = 'twoinhub.theme.v1'

function applyOverlayTheme(): void {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    const settings = raw ? normalizeThemeSettings(JSON.parse(raw)) : DEFAULT_THEME_SETTINGS
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const resolved = resolveThemeMode(settings.mode, prefersDark)
    const root = document.documentElement
    root.setAttribute('data-theme', resolved)
    root.style.colorScheme = resolved === 'dark' ? 'dark' : 'light'
  } catch {
    // Theme is cosmetic for the overlay; keep the default light surface on failure.
  }
}

const ICON_PATHS: Record<string, string> = {
  check: '<polyline points="20 6 9 17 4 12"/>',
  alert:
    '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  unplug:
    '<path d="m19 5 3-3"/><path d="m2 22 3-3"/><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="M7.5 13.5 10 11"/><path d="M10.5 16.5 13 14"/><path d="m18 6-3 3"/><path d="m15 3 6 6"/>',
  crosshair:
    '<circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
}

function iconKey(item: AppNotification): keyof typeof ICON_PATHS {
  if (item.tone === 'error') return 'alert'
  if (item.category === 'device-connect') return 'plug'
  if (item.category === 'device-disconnect') return 'unplug'
  if (item.category === 'dpi') return 'crosshair'
  if (item.category === 'switch') return 'refresh'
  if (item.category === 'apply-success') return 'check'
  if (item.category === 'apply-failure') return 'zap'
  return 'info'
}

function iconSvg(key: keyof typeof ICON_PATHS, strokeWidth = 2): string {
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[key] ?? ICON_PATHS.info}</svg>`
}

const root = document.getElementById('gn-root')!
const stack = document.createElement('div')
stack.className = 'gn-stack gn-stack--overlay'
root.appendChild(stack)

let overlayConfig: NotificationSettings = { ...DEFAULT_NOTIFICATION_SETTINGS }

function applyOverlayConfig(raw: unknown): void {
  const config = normalizeNotificationSettings(raw)
  overlayConfig = config
  const el = document.documentElement
  el.style.setProperty('--gn-width', `${config.width}px`)
  el.style.setProperty('--gn-gap', `${config.gap}px`)
  el.style.setProperty('--gn-radius', `${config.radius}px`)
  el.style.setProperty('--gn-bg-alpha', (config.opacity / 100).toFixed(2))
  el.classList.toggle('gn-overlay--compact', config.density === 'compact')
  el.classList.toggle('gn-overlay--no-anim', !config.animation)
  scheduleSizeReport()
}

interface CardNodes {
  el: HTMLDivElement
  icon: HTMLSpanElement
  title: HTMLDivElement
  body: HTMLDivElement | null
  detail: HTMLDivElement | null
  close: HTMLButtonElement
}

const cards = new Map<number, CardNodes>()
const playedSoundIds = new Set<number>()
let audioContext: AudioContext | null = null
const SOUND_TONES: ReadonlySet<string> = new Set(['info', 'success', 'warning', 'error'])

function asNoticeTone(value: unknown, fallback: AppNotification['tone'] = 'success'): AppNotification['tone'] {
  return typeof value === 'string' && SOUND_TONES.has(value)
    ? (value as AppNotification['tone'])
    : fallback
}

interface SoundNote {
  freq: number
  at: number
  dur: number
  type?: OscillatorType
  level?: number
  bendTo?: number
  bendTime?: number
}

type SoundTone = AppNotification['tone']
type SoundStyle = NotificationSettings['soundStyle']

const SOUND_PATTERNS: Record<SoundStyle, Record<SoundTone, SoundNote[]>> = {
  classic: {
    success: [
      { freq: 659.25, at: 0, dur: 0.22 },
      { freq: 880, at: 0.11, dur: 0.22 },
    ],
    warning: [{ freq: 523.25, at: 0, dur: 0.22 }],
    error: [
      { freq: 392, at: 0, dur: 0.22 },
      { freq: 311.13, at: 0.11, dur: 0.22 },
    ],
    info: [{ freq: 739.99, at: 0, dur: 0.22 }],
  },
  bell: {
    success: [
      { freq: 1046.5, at: 0, dur: 0.55 },
      { freq: 2093, at: 0, dur: 0.34, level: 0.22 },
      { freq: 1567.98, at: 0.16, dur: 0.62 },
      { freq: 3135.96, at: 0.16, dur: 0.34, level: 0.16 },
    ],
    warning: [
      { freq: 987.77, at: 0, dur: 0.55 },
      { freq: 1975.53, at: 0, dur: 0.32, level: 0.2 },
    ],
    error: [
      { freq: 783.99, at: 0, dur: 0.48 },
      { freq: 1567.98, at: 0, dur: 0.3, level: 0.18 },
      { freq: 622.25, at: 0.16, dur: 0.62 },
      { freq: 1244.51, at: 0.16, dur: 0.36, level: 0.14 },
    ],
    info: [
      { freq: 1174.66, at: 0, dur: 0.52 },
      { freq: 2349.32, at: 0, dur: 0.3, level: 0.2 },
    ],
  },
  wood: {
    success: [
      { freq: 523.25, at: 0, dur: 0.2, type: 'triangle' },
      { freq: 659.25, at: 0.1, dur: 0.22, type: 'triangle' },
    ],
    warning: [{ freq: 440, at: 0, dur: 0.22, type: 'triangle' }],
    error: [
      { freq: 349.23, at: 0, dur: 0.22, type: 'triangle' },
      { freq: 293.66, at: 0.11, dur: 0.25, type: 'triangle' },
    ],
    info: [{ freq: 587.33, at: 0, dur: 0.22, type: 'triangle' }],
  },
  pulse: {
    success: [
      { freq: 587.33, at: 0, dur: 0.14, type: 'triangle' },
      { freq: 880, at: 0.09, dur: 0.18, type: 'triangle' },
    ],
    warning: [{ freq: 493.88, at: 0, dur: 0.16, type: 'triangle' }],
    error: [
      { freq: 329.63, at: 0, dur: 0.16, type: 'triangle' },
      { freq: 246.94, at: 0.1, dur: 0.2, type: 'triangle' },
    ],
    info: [{ freq: 698.46, at: 0, dur: 0.15, type: 'triangle' }],
  },
  drop: {
    success: [
      { freq: 880, at: 0, dur: 0.24, bendTo: 1320, bendTime: 0.12 },
      { freq: 1046.5, at: 0.16, dur: 0.22, bendTo: 1568, bendTime: 0.1 },
    ],
    warning: [{ freq: 783.99, at: 0, dur: 0.25, bendTo: 1046.5, bendTime: 0.12 }],
    error: [
      { freq: 659.25, at: 0, dur: 0.24, bendTo: 493.88, bendTime: 0.14 },
      { freq: 587.33, at: 0.17, dur: 0.26, bendTo: 392, bendTime: 0.14 },
    ],
    info: [{ freq: 987.77, at: 0, dur: 0.24, bendTo: 1318.51, bendTime: 0.12 }],
  },
}

function playChime(tone: SoundTone, force = false): void {
  if (!force && !overlayConfig.sound) return
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    if (!audioContext) audioContext = new Ctor()
    const ctx = audioContext
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const volume = Math.min(100, Math.max(0, overlayConfig.soundVolume))
    const peak = Math.max(0.0001, 0.12 * (volume / 100))
    const style = SOUND_PATTERNS[overlayConfig.soundStyle] ?? SOUND_PATTERNS.classic
    const notes = style[tone] ?? style.info
    const start = ctx.currentTime + 0.01
    notes.forEach((note) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = note.type ?? 'sine'
      const t0 = start + note.at
      osc.frequency.setValueAtTime(note.freq, t0)
      if (note.bendTo) {
        osc.frequency.exponentialRampToValueAtTime(
          note.bendTo,
          t0 + (note.bendTime ?? 0.12),
        )
      }
      const level = Math.max(0.0001, peak * (note.level ?? 1))
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.linearRampToValueAtTime(level, t0 + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + note.dur + 0.05)
    })
  } catch {
    // Audio is best-effort; notification cards must still show when audio fails.
  }
}

function createCard(item: AppNotification): CardNodes {
  const el = document.createElement('div')
  el.dataset.category = item.category
  el.dataset.notificationId = String(item.id)
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', item.tone === 'error' ? 'assertive' : 'polite')

  const icon = document.createElement('span')
  icon.className = 'gn-item__icon'
  icon.setAttribute('aria-hidden', 'true')
  icon.innerHTML = iconSvg(iconKey(item))

  const content = document.createElement('div')
  content.className = 'gn-item__content'
  const title = document.createElement('div')
  title.className = 'gn-item__title'
  content.appendChild(title)
  let body: HTMLDivElement | null = null
  let detail: HTMLDivElement | null = null
  if (item.body) {
    body = document.createElement('div')
    body.className = 'gn-item__body'
    content.appendChild(body)
  }
  if (item.detail) {
    detail = document.createElement('div')
    detail.className = 'gn-item__detail'
    content.appendChild(detail)
  }

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'gn-item__close'
  close.setAttribute('aria-label', '关闭通知')
  close.innerHTML = iconSvg('close', 2.2)
  close.addEventListener('click', (event) => {
    event.stopPropagation()
    window.twoinhub.notifications.dismiss(item.id)
  })

  el.addEventListener('mouseenter', () => {
    if (overlayConfig.hoverPause) window.twoinhub.notifications.pause(item.id)
  })
  el.addEventListener('mouseleave', () => {
    if (overlayConfig.hoverPause) window.twoinhub.notifications.resume(item.id)
  })
  el.addEventListener('click', () => {
    if (overlayConfig.clickToOpen) window.twoinhub.notifications.activate(item.id)
  })

  el.append(icon, content, close)
  return { el, icon, title, body, detail, close }
}

function syncCard(nodes: CardNodes, item: AppNotification): void {
  const className = `gn-item gn-item--${item.tone}${item.leaving ? ' is-leaving' : ''}`
  if (nodes.el.className !== className) nodes.el.className = className
  if (nodes.icon.dataset.iconKey !== iconKey(item)) {
    nodes.icon.dataset.iconKey = iconKey(item)
    nodes.icon.innerHTML = iconSvg(iconKey(item))
  }
  if (nodes.title.textContent !== item.title) nodes.title.textContent = item.title
  if (item.body !== undefined) {
    if (nodes.body) {
      if (nodes.body.textContent !== item.body) nodes.body.textContent = item.body
    } else {
      const body = document.createElement('div')
      body.className = 'gn-item__body'
      body.textContent = item.body
      nodes.el.querySelector('.gn-item__content')?.appendChild(body)
      nodes.body = body
    }
  } else if (nodes.body) {
    nodes.body.remove()
    nodes.body = null
  }
  if (item.detail !== undefined) {
    if (nodes.detail) {
      if (nodes.detail.textContent !== item.detail) nodes.detail.textContent = item.detail
    } else {
      const detail = document.createElement('div')
      detail.className = 'gn-item__detail'
      detail.textContent = item.detail
      nodes.el.querySelector('.gn-item__content')?.appendChild(detail)
      nodes.detail = detail
    }
  } else if (nodes.detail) {
    nodes.detail.remove()
    nodes.detail = null
  }
}

function renderItems(items: AppNotification[]): void {
  const alive = new Set(items.map((item) => item.id))
  for (const [id, nodes] of cards) {
    if (!alive.has(id)) {
      nodes.el.remove()
      cards.delete(id)
    }
  }
  for (const item of items) {
    let nodes = cards.get(item.id)
    if (!nodes) {
      nodes = createCard(item)
      cards.set(item.id, nodes)
    }
    syncCard(nodes, item)
    if (stack.children[items.indexOf(item)] !== nodes.el) {
      stack.insertBefore(nodes.el, stack.children[items.indexOf(item)] ?? null)
    }
    if (!playedSoundIds.has(item.id)) {
      playedSoundIds.add(item.id)
      if (!item.leaving) playChime(item.tone)
    }
  }
  const liveIds = new Set(items.map((item) => item.id))
  for (const id of playedSoundIds) {
    if (!liveIds.has(id)) playedSoundIds.delete(id)
  }
  scheduleSizeReport()
}

let lastHeight = -1
let sizeRaf = 0
function scheduleSizeReport(): void {
  if (sizeRaf) return
  sizeRaf = window.requestAnimationFrame(() => {
    sizeRaf = 0
    const height = Math.ceil(stack.getBoundingClientRect().height)
    if (height === lastHeight) return
    lastHeight = height
    window.twoinhub.notifications.setSize(height)
  })
}

const observer = new ResizeObserver(scheduleSizeReport)
observer.observe(stack)

applyOverlayTheme()
applyOverlayConfig(DEFAULT_NOTIFICATION_SETTINGS)
const onStorage = (event: StorageEvent) => {
  if (event.key === THEME_STORAGE_KEY || event.key === null) applyOverlayTheme()
}
const media = window.matchMedia('(prefers-color-scheme: dark)')
window.addEventListener('storage', onStorage)
media.addEventListener('change', applyOverlayTheme)

let cancelled = false
let receivedLiveUpdate = false
void window.twoinhub.notifications
  .get()
  .then((snapshot) => {
    if (!cancelled && !receivedLiveUpdate && Array.isArray(snapshot)) renderItems(snapshot)
  })
  .catch(() => undefined)
const off = window.twoinhub.notifications.onUpdate((snapshot) => {
  if (!Array.isArray(snapshot)) return
  receivedLiveUpdate = true
  renderItems(snapshot)
})
const offConfig = window.twoinhub.notifications.onConfig((config) => {
  applyOverlayConfig(config)
})
const offPlaySound = window.twoinhub.notifications.onPlaySound((tone) => {
  playChime(asNoticeTone(tone, 'success'), true)
})
window.addEventListener('beforeunload', () => {
  cancelled = true
  off()
  offConfig()
  offPlaySound()
  observer.disconnect()
  window.removeEventListener('storage', onStorage)
  media.removeEventListener('change', applyOverlayTheme)
})
