import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  FolderOpen,
  Info,
  Keyboard,
  Monitor,
  Mouse,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react'

import {
  PROFILE_COMMANDS,
  parseProfileDeviceKey,
  profileDeviceKey,
  type ProfileBindingsDoc,
  type ProfileRunningApp,
  type ProfileShellState,
} from '@shared/profiles'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { SelectMenu } from '@/components/ui/SelectMenu'
import { Tooltip } from '@/components/ui/Tooltip'
import { useSession } from '@/store/sessionStore'
import { toast } from '@/store/toast'

/* ==========================================================================
   My Profiles (我的配置) — per-model config library + default selection +
   app binding cards. Config libraries live in each module's userData folder,
   app rules / defaults live in the main-process ProfileService; this page
   talks to both through `window.twoinhub.profiles.*`.
   ========================================================================== */

type DeviceKind = 'mouse' | 'keyboard'
type AppKind = 'game' | 'normal'
type Tier = 'basic' | 'full'

interface ProfileConfig {
  id: string
  name: string
  /** Onboard slot this config was captured on (mouse only): applying it switches to this slot. */
  slotId?: number
}

interface ProfileDevice {
  id: string
  kind: DeviceKind
  name: string
  conn: string
  online: boolean
  baseMs?: number
  basicMs?: number
  fullMs?: number
  configs: ProfileConfig[]
  /** Currently active onboard slot + available slots (mouse only). */
  slotId?: number
  slotIds?: number[]
}

/**
 * 板载档显示序号：固件 profileId 可能跳号（如真机解出 [1, 3]），UI 一律按
 * slotIds 中的位置显示为 板载1/板载2/板载3…；切档、写按键仍用真实 slotId。
 */
function slotDisplayNo(device: ProfileDevice, slotId: number | undefined): number | null {
  if (typeof slotId !== 'number') return null
  if (Array.isArray(device.slotIds)) {
    const index = device.slotIds.indexOf(slotId)
    if (index >= 0) return index + 1
  }
  return slotId
}

interface ProfileApp {
  id: string
  name: string
  exe: string
  kind: AppKind
  color: string
  glyph: string
  custom?: boolean
}

interface AppRule {
  appId: string
  bindings: Record<string, string>
  forcedFull: boolean
}

interface ProfilesState {
  devices: ProfileDevice[]
  apps: ProfileApp[]
  rules: AppRule[]
  /** Config id currently selected as the default config for each device model (null = opted out). */
  defaults: Record<string, string | null>
}

interface DragPayload {
  deviceId: string
  configId: string
}

type ModalState =
  | { type: 'info'; deviceId: string }
  | { type: 'rename-config'; deviceId: string; configId: string }
  | { type: 'delete-config'; deviceId: string; configId: string }
  | { type: 'add-app' }
  | { type: 'app-detail'; appId: string }

/** 键盘等型号的配置数量上限；鼠标按板载档走（配置 ↔ 板载档一一对应，最多 16 档）。 */
const MAX_CONFIGS_PER_MODEL = 8
const MAX_CONFIGS_PER_MOUSE_MODEL = 16

function maxConfigsFor(device: ProfileDevice): number {
  return device.kind === 'mouse' ? MAX_CONFIGS_PER_MOUSE_MODEL : MAX_CONFIGS_PER_MODEL
}

/** Built-in app presets shown in the 「添加应用」 dialog. */
const APP_CATALOG: ProfileApp[] = [
  { id: 'cs2', name: 'Counter-Strike 2', exe: 'cs2.exe', kind: 'game', color: '#e08a2e', glyph: 'CS' },
  { id: 'lol', name: '英雄联盟', exe: 'League of Legends.exe', kind: 'game', color: '#2f6bd8', glyph: 'L' },
  { id: 'valorant', name: '无畏契约', exe: 'VALORANT-Win64-Shipping.exe', kind: 'game', color: '#e2556b', glyph: 'V' },
  { id: 'figma', name: 'Figma', exe: 'Figma.exe', kind: 'normal', color: '#8b5cf6', glyph: 'F' },
  { id: 'word', name: 'Microsoft Word', exe: 'WINWORD.EXE', kind: 'normal', color: '#2b579a', glyph: 'W' },
  { id: 'code', name: 'Visual Studio Code', exe: 'Code.exe', kind: 'normal', color: '#3b82f6', glyph: 'VS' },
  { id: 'chrome', name: 'Google Chrome', exe: 'chrome.exe', kind: 'normal', color: '#e2a52e', glyph: 'C' },
  { id: 'notion', name: 'Notion', exe: 'Notion.exe', kind: 'normal', color: '#3b4252', glyph: 'N' },
]

const EMPTY_STATE: ProfilesState = { devices: [], apps: APP_CATALOG, rules: [], defaults: {} }

/** Shell state (module summaries + binding doc) -> what this page renders. */
function toUiState(shell: ProfileShellState): ProfilesState {
  const devices: ProfileDevice[] = shell.models.map((model) => {
    const id = profileDeviceKey(model.moduleId, model.modelKey)
    return {
      id,
      kind: model.kind,
      name: model.modelName,
      conn: model.connected ? '已连接' : '未连接',
      online: model.connected,
      configs: model.configs.map((config) => ({
        id: config.id,
        name: config.name,
        ...(typeof config.slotId === 'number' ? { slotId: config.slotId } : {}),
      })),
      ...(typeof model.slotId === 'number' ? { slotId: model.slotId } : {}),
      ...(Array.isArray(model.slotIds) ? { slotIds: model.slotIds } : {}),
    }
  })
  const apps: ProfileApp[] = [...APP_CATALOG]
  const rules: AppRule[] = shell.bindings.rules.map((rule) => {
    if (!apps.some((app) => app.id === rule.appId)) {
      apps.push({
        id: rule.appId,
        name: rule.name || rule.exe,
        exe: rule.exe,
        kind: rule.kind === 'game' ? 'game' : 'normal',
        color: rule.kind === 'game' ? '#8b5cf6' : '#64748b',
        glyph: (rule.name || rule.exe).slice(0, 2).toUpperCase(),
        custom: true,
      })
    }
    return { appId: rule.appId, bindings: { ...rule.bindings }, forcedFull: rule.forcedFull === true }
  })
  // Keep explicit nulls ("this model takes no part in default switching") instead of
  // dropping them: dropping them makes the shell auto-pick the first config again.
  const defaults: Record<string, string | null> = {}
  for (const [deviceKey, configId] of Object.entries(shell.bindings.defaults)) {
    defaults[deviceKey] = configId ?? null
  }
  return { devices, apps, rules, defaults }
}

/** What this page renders -> the binding doc persisted by the main process. */
function toBindingsDoc(state: ProfilesState): ProfileBindingsDoc {
  // Keep defaults for models that are not listed right now (module temporarily unavailable)
  // so saving an unrelated binding change never wipes another model's choice.
  const defaults: Record<string, string | null> = { ...state.defaults }
  for (const device of state.devices) {
    // Explicit null = this model takes no part in the default config; absence means
    // "never chosen" and the shell auto-picks the model's first config.
    defaults[device.id] = state.defaults[device.id] ?? null
  }
  return {
    version: 1,
    defaults,
    rules: state.rules.map((rule) => {
      const app = state.apps.find((item) => item.id === rule.appId)
      return {
        appId: rule.appId,
        name: app?.name ?? rule.appId,
        exe: app?.exe ?? `${rule.appId}.exe`,
        kind: app?.kind === 'game' ? ('game' as const) : ('app' as const),
        forcedFull: rule.forcedFull,
        bindings: { ...rule.bindings },
      }
    }),
  }
}

function invokeProfileModule<T = unknown>(
  deviceKey: string,
  command: string,
  args: Record<string, unknown>,
): Promise<T> {
  const parsed = parseProfileDeviceKey(deviceKey)
  if (!parsed) return Promise.reject(new Error('无效的型号标识'))
  // `modelKey` lets family modules (Lingbao G5: K75/K87/K98/MK75) pick the right model.
  return window.twoinhub.module.invoke<T>(parsed.moduleId, command, {
    ...args,
    modelKey: parsed.modelKey,
  })
}

function tierLabel(tier: Tier): string {
  return tier === 'basic' ? '基础档' : '全量档'
}

function nextConfigName(device: ProfileDevice): string {
  let n = 1
  while (device.configs.some((c) => c.name === `配置${n}`)) n++
  return `配置${n}`
}

function getConfig(device: ProfileDevice | undefined, configId: string): ProfileConfig | null {
  if (!device) return null
  return device.configs.find((c) => c.id === configId) ?? null
}

function bindingsOf(state: ProfilesState, rule: AppRule | null) {
  if (!rule) return []
  return state.devices
    .map((device) => {
      const cfg = rule.bindings[device.id] ? getConfig(device, rule.bindings[device.id]) : null
      return cfg ? { device, cfg } : null
    })
    .filter((item): item is { device: ProfileDevice; cfg: ProfileConfig } => item !== null)
}

/* ── Rail with horizontal scroll + arrow ── */

function TileRail({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const [hasOverflow, setHasOverflow] = useState(false)
  const [atEnd, setAtEnd] = useState(false)

  const update = useCallback(() => {
    const rail = railRef.current
    if (!rail) return
    const overflow = rail.scrollWidth > rail.clientWidth + 4
    setHasOverflow(overflow)
    setAtEnd(rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4)
  }, [])

  useEffect(() => {
    update()
  })

  useEffect(() => {
    const rail = railRef.current
    if (!rail) return
    rail.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(rail)
    return () => {
      rail.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [update])

  const scrollRail = () => {
    const rail = railRef.current
    if (!rail) return
    if (atEnd) rail.scrollTo({ left: 0, behavior: 'smooth' })
    else rail.scrollBy({ left: Math.max(220, rail.clientWidth * 0.72), behavior: 'smooth' })
  }

  return (
    <div ref={wrapRef} className={`pf-rail-wrap${hasOverflow ? ' has-overflow' : ''}`}>
      <div ref={railRef} className={`pf-tile-rail${className ? ` ${className}` : ''}`}>
        {children}
      </div>
      <Tooltip content="向右查看更多" side="top">
        <button
          type="button"
          className={`pf-rail-arrow${atEnd ? ' is-end' : ''}`}
          aria-label="向右查看更多"
          onClick={scrollRail}
        >
          <ChevronRight size={15} strokeWidth={2} />
        </button>
      </Tooltip>
    </div>
  )
}

/* ── Modals ── */

const MODAL_FOCUSABLE =
  'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

function ModalShell({
  title,
  onClose,
  className,
  children,
}: {
  title: string
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const modalRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const root = modalRef.current
    if (!root) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const frame = document.querySelector<HTMLElement>('.app-frame')
    if (frame) frame.inert = true
    const focusables = (): HTMLElement[] =>
      [...root.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
    const raf = window.requestAnimationFrame(() => {
      if (root.contains(document.activeElement)) return
      ;(focusables()[0] ?? root).focus()
    })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        root.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey, true)
      if (frame) frame.inert = false
      if (previous && previous.isConnected) previous.focus()
    }
  }, [])
  return (
    <div
      className="pf-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        className={`pf-modal${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="pf-modal__head">
          <div className="pf-modal__title">{title}</div>
          <button className="pf-icon-btn" type="button" onClick={onClose} aria-label="关闭">
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function RenameConfigModal({
  device,
  config,
  onCancel,
  onSubmit,
}: {
  device: ProfileDevice
  config: ProfileConfig
  onCancel: () => void
  onSubmit: (name: string) => void
}) {
  const [name, setName] = useState(config.name)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }, 30)
    return () => window.clearTimeout(timer)
  }, [])

  const submit = () => {
    const value = name.trim()
    if (!value) {
      toast('请填写配置名称', 'error')
      inputRef.current?.focus()
      return
    }
    if (device.configs.some((c) => c.id !== config.id && c.name === value)) {
      toast('该型号下已有同名配置，请换一个名称', 'error')
      inputRef.current?.focus()
      return
    }
    onSubmit(value)
  }

  return (
    <ModalShell title={`重命名配置 · ${device.name}`} onClose={onCancel}>
      <div className="pf-modal__desc">
        只改名称，不写设备；绑定该配置的应用卡片会同步显示新名称。
      </div>
      <div className="pf-field">
        <label htmlFor="pfCfgRenameInput">配置名称</label>
        <input
          ref={inputRef}
          className="pf-input"
          id="pfCfgRenameInput"
          type="text"
          maxLength={16}
          value={name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </div>
      <div className="pf-modal__actions">
        <button className="pf-btn pf-btn--ghost" type="button" onClick={onCancel}>
          取消
        </button>
        <button className="pf-btn pf-btn--primary" type="button" onClick={submit}>
          保存名称
        </button>
      </div>
    </ModalShell>
  )
}

function DeleteConfigModal({
  device,
  config,
  slotNo,
  usedByDefault,
  appNames,
  busy,
  onCancel,
  onConfirm,
}: {
  device: ProfileDevice
  config: ProfileConfig
  slotNo: number | null
  usedByDefault: boolean
  appNames: string[]
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const extras: string[] = []
  if (device.kind === 'mouse' && typeof config.slotId === 'number') {
    extras.push(`鼠标上的板载档 ${slotNo ?? config.slotId} 会被一并删除（该档位在设备上被移除）`)
  }
  if (usedByDefault) extras.push('一键应用时不再包含此配置（原已选中）')
  if (appNames.length) extras.push(`解除 ${appNames.length} 个应用绑定（${appNames.join('、')}）`)
  return (
    <ModalShell title={`删除配置 · ${device.name}`} onClose={onCancel}>
      <div className="pf-modal__desc">
        确定要删除配置「{config.name}」吗？{extras.length ? `${extras.join('；')}。` : ''}此操作不可撤销。
      </div>
      <div className="pf-modal__actions">
        <button className="pf-btn pf-btn--ghost" type="button" onClick={onCancel}>
          取消
        </button>
        <button className="pf-btn pf-btn--danger" type="button" disabled={busy} onClick={onConfirm}>
          删除
        </button>
      </div>
    </ModalShell>
  )
}

function InfoModal({
  device,
  onClose,
}: {
  device: ProfileDevice
  onClose: () => void
}) {
  const isMouse = device.kind === 'mouse'
  const hasScreen = device.kind === 'keyboard' && /k98pro|k108pro/i.test(device.id)
  return (
    <ModalShell title={`配置保存什么 · ${device.name}`} onClose={onClose}>
      <div className="pf-modal__desc">
        每套配置只属于这个型号，不跨型号复用；应用时只写有差异的区块。
      </div>
      <div className="pf-snap-grid">
        {isMouse ? (
          <div className="pf-snap-block">
            <h4>
              <Mouse size={15} strokeWidth={1.8} />
              {device.name}
            </h4>
            <p>
              配置与鼠标板载档一一对应：配置1 ↔ 板载1、配置2 ↔ 板载2……应用某套配置时自动切到它的板载档并写入。每套保存该板载档的 6 键绑定、宏库（M1..M24 动态槽）、DPI 数值与当前 DPI 档位、DPI 档位灯色、回报率；灯效开关/亮度/颜色等设置全局共用，应用时一并写回。新建板载档时会把配置名称写入该档位，已有档位改名只改本机显示。
            </p>
          </div>
        ) : (
          <>
            <div className="pf-snap-block">
              <h4>
                <Keyboard size={15} strokeWidth={1.8} />
                {device.name}
              </h4>
              <table className="pf-tier-table">
                <thead>
                  <tr>
                    <th>区块</th>
                    <th>游戏 · 基础档</th>
                    <th>普通应用 · 全量档</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>按键指派</td>
                    <td>全部层（只写差异层）</td>
                    <td>全部层（只写差异层）</td>
                  </tr>
                  <tr>
                    <td>宏</td>
                    <td>全部槽（只写变化槽）</td>
                    <td>全部槽（只写变化槽）</td>
                  </tr>
                  <tr>
                    <td>灯效</td>
                    <td>单一基础灯效</td>
                    <td>全部：逐键 / 自定义 / 灯区</td>
                  </tr>
                  <tr>
                    <td>键盘设置</td>
                    <td>Win 锁 / 防抖 / 回报率</td>
                    <td>全部 settings</td>
                  </tr>
                  {hasScreen ? (
                    <tr>
                      <td>屏幕</td>
                      <td>不切换</td>
                      <td>不切换</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="pf-snap-block pf-excluded">
              <h4>
                <Monitor size={15} strokeWidth={1.8} />
                不随配置切换
              </h4>
              <p>
                {hasScreen ? '屏幕（模式 / 参数 / 图片帧）、' : ''}
                GIF 灯效帧数据、音乐律动与 GIF 的实时流、外部图片素材、单键配色预设。灯光里的音乐 / GIF 模式只恢复模式选择与参数。
              </p>
            </div>
          </>
        )}
      </div>
      <div className="pf-modal__actions">
        <button className="pf-btn pf-btn--ghost" type="button" onClick={onClose}>
          知道了
        </button>
      </div>
    </ModalShell>
  )
}

function AddAppModal({
  apps,
  addedIds,
  foregroundExe,
  onAddPreset,
  onAddCustom,
  onCancel,
}: {
  apps: ProfileApp[]
  addedIds: Set<string>
  /** Executable currently owning the foreground window, if the monitor has seen one. */
  foregroundExe: string | null
  onAddPreset: (appId: string) => void
  onAddCustom: (exeName: string, kind: AppKind, displayName?: string) => void
  onCancel: () => void
}) {
  const [exe, setExe] = useState('')
  const [kind, setKind] = useState<AppKind>('game')
  const [picking, setPicking] = useState(false)
  const [running, setRunning] = useState<ProfileRunningApp[] | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30)
    return () => window.clearTimeout(timer)
  }, [])

  // Live list of real running windowed apps; refresh while the dialog stays open.
  useEffect(() => {
    let cancelled = false
    const load = () => {
      window.twoinhub.profiles
        .listProcesses()
        .then((list) => {
          if (!cancelled) setRunning(list)
        })
        .catch(() => {
          if (!cancelled) setRunning((prev) => prev ?? [])
        })
    }
    load()
    const timer = window.setInterval(load, 2500)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  const submitCustom = () => {
    const value = exe.trim()
    if (!value) {
      toast('请填写 exe 文件名', 'error')
      inputRef.current?.focus()
      return
    }
    onAddCustom(value, kind)
  }

  const pickExeFile = async () => {
    if (picking) return
    setPicking(true)
    try {
      const result = await window.twoinhub.profiles.pickExe()
      if (result.canceled || !result.exe) return
      setExe(result.exe)
      inputRef.current?.focus()
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setPicking(false)
    }
  }

  const foregroundReady =
    !!foregroundExe &&
    !apps.some((app) => app.exe.toLowerCase() === foregroundExe.toLowerCase())

  const addRunning = (item: ProfileRunningApp, existing: ProfileApp | undefined) => {
    if (existing) onAddPreset(existing.id)
    else onAddCustom(item.exe, kind)
  }

  return (
    <ModalShell title="添加应用卡片" onClose={onCancel} className="pf-modal--addapp">
      <div className="pf-modal__scroll">
        <div className="pf-modal__desc">
          只按前台窗口进程的 exe 匹配，不读内存、不注入进程。添加后把配置卡片拖到它上面即可绑定。
        </div>
        <div className="pf-run-head">
          <span>正在运行的应用</span>
          <span className="pf-run-count">{running ? `${running.length} 个` : '读取中…'}</span>
        </div>
        <div className="pf-run-list">
          {running === null ? (
            <div className="pf-run-empty">正在读取当前运行的应用…</div>
          ) : running.length === 0 ? (
            <div className="pf-run-empty">没有检测到带窗口的应用，可用下方「浏览 exe 文件…」选择</div>
          ) : (
            running.map((item) => {
              const existing = apps.find((app) => app.exe.toLowerCase() === item.exe.toLowerCase())
              const isAdded = existing ? addedIds.has(existing.id) : false
              const base = existing?.name ?? item.exe.replace(/\.exe$/i, '')
              return (
                <div className="pf-run-row" key={`${item.exe}-${item.pid}`}>
                  <div className="pf-app-icon" style={{ background: existing?.color ?? '#64748b' }}>
                    {existing?.glyph ?? (base.slice(0, 2) || '?').toUpperCase()}
                  </div>
                  <div className="pf-preset-row__info">
                    <div className="pf-preset-row__name">
                      {base}
                      {existing ? (
                        <span
                          className={`pf-tag ${existing.kind === 'game' ? 'pf-tag--game' : 'pf-tag--normal'}`}
                        >
                          {existing.kind === 'game' ? '游戏' : '普通应用'}
                        </span>
                      ) : null}
                    </div>
                    <div className="pf-preset-row__exe">
                      {item.exe}
                      {item.title ? ` · ${item.title}` : ''}
                      {isAdded ? ' · 已在应用卡片中' : ''}
                    </div>
                  </div>
                  <button
                    className="pf-btn pf-btn--ghost pf-btn--sm"
                    type="button"
                    disabled={isAdded}
                    onClick={() => addRunning(item, existing)}
                  >
                    {isAdded ? '已添加' : '添加'}
                  </button>
                </div>
              )
            })
          )}
        </div>
        <div className="pf-divider">常见游戏与软件</div>
        <div className="pf-preset-list">
          {apps.map((app) => {
            const isAdded = addedIds.has(app.id)
            return (
              <div className="pf-preset-row" key={app.id}>
                <div className="pf-app-icon" style={{ background: app.color }}>
                  {app.glyph}
                </div>
                <div className="pf-preset-row__info">
                  <div className="pf-preset-row__name">
                    {app.name}
                    <span className={`pf-tag ${app.kind === 'game' ? 'pf-tag--game' : 'pf-tag--normal'}`}>
                      {app.kind === 'game' ? '游戏' : '普通应用'}
                    </span>
                  </div>
                  <div className="pf-preset-row__exe">
                    {app.exe}
                    {isAdded ? ' · 已在应用卡片中' : ''}
                  </div>
                </div>
                <button
                  className="pf-btn pf-btn--ghost pf-btn--sm"
                  type="button"
                  disabled={isAdded}
                  onClick={() => onAddPreset(app.id)}
                >
                  {isAdded ? '已添加' : '添加'}
                </button>
              </div>
            )
          })}
        </div>
      </div>
      <div className="pf-addapp-foot">
        <div className="pf-custom-row pf-pick-row">
          <button
            className="pf-btn pf-btn--ghost pf-btn--sm"
            type="button"
            disabled={picking}
            onClick={() => {
              void pickExeFile()
            }}
          >
            <FolderOpen size={13} strokeWidth={1.9} />
            {picking ? '正在选择…' : '浏览 exe 文件…'}
          </button>
          {foregroundExe ? (
            <button
              className="pf-btn pf-btn--ghost pf-btn--sm pf-fg-btn"
              type="button"
              disabled={!foregroundReady}
              onClick={() => {
                if (!foregroundReady) return
                setExe(foregroundExe)
                inputRef.current?.focus()
              }}
            >
              <Monitor size={13} strokeWidth={1.9} />
              <span className="pf-fg-btn__text">
                {foregroundReady ? `当前前台：${foregroundExe}` : `${foregroundExe}（已在列表）`}
              </span>
            </button>
          ) : null}
        </div>
        <div className="pf-divider">或手动填写 exe</div>
        <div className="pf-custom-row">
          <input
            ref={inputRef}
            className="pf-input"
            id="pfCustomExe"
            type="text"
            placeholder="例如 game.exe"
            maxLength={80}
            value={exe}
            autoComplete="off"
            onChange={(event) => setExe(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitCustom()
            }}
          />
          <select
            className="pf-input"
            value={kind}
            aria-label="应用类型"
            onChange={(event) => setKind(event.target.value === 'game' ? 'game' : 'normal')}
          >
            <option value="game">游戏</option>
            <option value="normal">普通应用</option>
          </select>
          <button className="pf-btn pf-btn--primary pf-btn--sm" type="button" onClick={submitCustom}>
            添加
          </button>
        </div>
        <div className="pf-modal__actions">
          <button className="pf-btn pf-btn--ghost" type="button" onClick={onCancel}>
            取消
          </button>
        </div>
      </div>
    </ModalShell>
  )
}

function AppDetailModal({
  app,
  rule,
  devices,
  applying,
  onBind,
  onUnbind,
  onRemove,
  onClose,
}: {
  app: ProfileApp
  rule: AppRule
  devices: ProfileDevice[]
  applying: boolean
  onBind: (deviceId: string, configId: string) => void
  onUnbind: (deviceId: string) => void
  onRemove: () => void
  onClose: () => void
}) {
  const [bindChoice, setBindChoice] = useState<Record<string, string>>({})
  const tier = app.kind === 'game' && !rule.forcedFull ? 'basic' : 'full'
  const bound = devices
    .map((device) => ({ device, cfg: getConfig(device, rule.bindings[device.id] ?? '') }))
    .filter((item): item is { device: ProfileDevice; cfg: ProfileConfig } => item.cfg !== null)
  const bindable = devices.filter(
    (device) => device.online && device.configs.length > 0 && !rule.bindings[device.id],
  )
  return (
    <ModalShell title={`应用详情 · ${app.name}`} onClose={onClose}>
      <div className="pf-modal__desc">
        {app.exe} · {app.kind === 'game' ? '游戏' : '普通应用'} · {tierLabel(tier)}
        {app.kind === 'game' ? '（右上角闪电可切全量）' : ''}。
        {bound.length
          ? '启动时只切换已绑定的设备，退出后回退到选中配置。'
          : '尚未绑定配置，启动时保持当前不变；把上方配置卡片拖到应用卡片上即可绑定。'}
      </div>
      {bound.length ? (
        <div className="pf-bind-list">
          {bound.map(({ device, cfg }) => (
            <div className="pf-bind-row" key={device.id}>
              <span className="pf-bind-pill">
                {device.kind === 'mouse' ? (
                  <Mouse size={14} strokeWidth={1.8} />
                ) : (
                  <Keyboard size={14} strokeWidth={1.8} />
                )}
                <span className="pf-bind-label">
                  {device.name} · {cfg.name}
                </span>
              </span>
              <Tooltip content="解除绑定">
                <button
                  type="button"
                  className="pf-bind-remove"
                  aria-label={`解除 ${device.name} 绑定`}
                  disabled={applying}
                  onClick={() => onUnbind(device.id)}
                >
                  <Trash2 size={15} strokeWidth={1.8} />
                </button>
              </Tooltip>
            </div>
          ))}
        </div>
      ) : null}
      {bindable.length > 0 ? (
        <div className="pf-bind-list" data-pf-bind-controls="true">
          <div className="pf-modal__desc">直接选择设备与配置进行绑定（无需拖拽）：</div>
          {bindable.map((device) => {
            const chosen = bindChoice[device.id] ?? device.configs[0]?.id ?? ''
            return (
              <div className="pf-bind-row" key={`bind-${device.id}`}>
                <span className="pf-bind-label">{device.name}</span>
                <SelectMenu
                  ariaLabel={`选择 ${device.name} 要绑定的配置`}
                  value={chosen}
                  options={device.configs.map((cfg) => ({ value: cfg.id, label: cfg.name }))}
                  onChange={(value) =>
                    setBindChoice((prev) => ({ ...prev, [device.id]: String(value) }))
                  }
                  disabled={applying}
                />
                <button
                  type="button"
                  className="pf-btn pf-btn--primary pf-btn--sm"
                  disabled={applying || !chosen}
                  onClick={() => {
                    if (!chosen) return
                    onBind(device.id, chosen)
                    setBindChoice((prev) => {
                      const next = { ...prev }
                      delete next[device.id]
                      return next
                    })
                  }}
                >
                  绑定
                </button>
              </div>
            )
          })}
        </div>
      ) : null}
      <div className="pf-modal__actions">
        <button
          className="pf-btn pf-btn--danger-ghost"
          type="button"
          disabled={applying}
          onClick={onRemove}
        >
          <Trash2 size={14} strokeWidth={1.8} />
          移除应用卡片
        </button>
        <button className="pf-btn pf-btn--primary" type="button" onClick={onClose}>
          完成
        </button>
      </div>
    </ModalShell>
  )
}

/* ── Page ── */

/* ── Shell cache ──
   profiles.get() fans out to every module (and the mouse additionally reads its onboard slot
   state), so without a cache the overlay paints an empty page (no device cards, only the app
   dock) for a moment before the models arrive — the 「白屏一下」 on open. Keep the last shell in
   memory + localStorage so the overlay opens with its full content on the first frame and the
   fresh read replaces it in the background. */

const SHELL_CACHE_KEY = 'twoinhub.profiles.lastShell.v1'

let shellCache: ProfileShellState | null | undefined
let shellPrimeStarted = false

function isProfileShellState(value: unknown): value is ProfileShellState {
  if (!value || typeof value !== 'object') return false
  const shell = value as {
    models?: unknown
    bindings?: { rules?: unknown; defaults?: unknown }
    activeApp?: unknown
    foreground?: unknown
  }
  if (!Array.isArray(shell.models)) return false
  if (!shell.bindings || typeof shell.bindings !== 'object') return false
  if (!Array.isArray(shell.bindings.rules)) return false
  if (!shell.bindings.defaults || typeof shell.bindings.defaults !== 'object') return false
  return true
}

function getCachedShell(): ProfileShellState | null {
  if (shellCache === undefined) {
    try {
      const raw = window.localStorage.getItem(SHELL_CACHE_KEY)
      const parsed: unknown = raw ? JSON.parse(raw) : null
      shellCache = isProfileShellState(parsed) ? parsed : null
    } catch {
      shellCache = null
    }
  }
  return shellCache ?? null
}

function setCachedShell(shell: ProfileShellState): void {
  shellCache = shell
  try {
    window.localStorage.setItem(SHELL_CACHE_KEY, JSON.stringify(shell))
  } catch {
    // storage unavailable / quota — the in-memory copy still covers re-opens this session
  }
}

/**
 * Warm the shell cache once after startup so even the first open paints complete content.
 * Module backends activate asynchronously right after launch: a read that races ahead of them
 * comes back with fewer (or zero) models. Never let such a partial answer overwrite a richer
 * cached shell — retry a few times instead.
 */
export function primeProfilesShell(): void {
  if (shellPrimeStarted) return
  shellPrimeStarted = true
  let attempts = 0
  const attempt = (): void => {
    attempts += 1
    void window.twoinhub.profiles
      .get()
      .then((next) => {
        const cachedCount = getCachedShell()?.models.length ?? 0
        const tooFew = next.models.length < cachedCount || (cachedCount === 0 && next.models.length === 0)
        if (tooFew && attempts < 6) {
          window.setTimeout(attempt, 700)
          return
        }
        setCachedShell(next)
      })
      .catch(() => {
        if (attempts < 6) window.setTimeout(attempt, 700)
        else shellPrimeStarted = false
      })
  }
  attempt()
}

export function ProfilesPage({
  onClose,
  closing = false,
}: {
  onClose: () => void
  closing?: boolean
}) {
  const session = useSession()
  const mockMode = session.devices.some((device) => device.transport === 'mock')
  // Full-screen frosted overlay stacked on top of the current page (same layer as 功能中心),
  // so closing it reveals whatever was underneath — module workspace, settings or home.
  return (
    <div
      id="profilesOverlay"
      className={`profiles-overlay${closing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="我的配置"
    >
      {session.ready ? (
        // Separate localStorage namespaces: the sample app cards / bindings exist only in mock mode.
        <ProfilesPageInner key={mockMode ? 'mock' : 'real'} mockMode={mockMode} onClose={onClose} />
      ) : (
        <div className="profiles-page" data-page="profiles" />
      )}
    </div>
  )
}

function ProfilesPageInner({
  mockMode,
  onClose,
}: {
  mockMode: boolean
  onClose: () => void
}) {
  // Hydrate from the last shell so the first frame already has the device cards; the fetch
  // below still runs and replaces it with fresh data (online state, new configs, ...).
  const [shell, setShell] = useState<ProfileShellState | null>(() => getCachedShell())
  const state = useMemo<ProfilesState>(() => (shell ? toUiState(shell) : EMPTY_STATE), [shell])

  const applyShell = useCallback((next: ProfileShellState) => {
    setCachedShell(next)
    setShell(next)
  }, [])
  const patchShell = useCallback((updater: (prev: ProfileShellState) => ProfileShellState) => {
    setShell((prev) => {
      if (!prev) return prev
      const next = updater(prev)
      setCachedShell(next)
      return next
    })
  }, [])
  const stateRef = useRef(state)
  stateRef.current = state

  const [applying, setApplying] = useState(false)
  const applyingRef = useRef(false)
  const bindingSaveRef = useRef(false)
  const [applyTarget, setApplyTarget] = useState<string | null>(null)
  const [capturePending, setCapturePending] = useState<string | null>(null)
  const captureRef = useRef<string | null>(null)
  const [modal, setModal] = useState<ModalState | null>(null)
  const [removeAppConfirm, setRemoveAppConfirm] = useState<string | null>(null)
  const [dragging, setDragging] = useState<DragPayload | null>(null)
  const draggingRef = useRef<DragPayload | null>(null)
  const [dropOverApp, setDropOverApp] = useState<string | null>(null)
  const timersRef = useRef<number[]>([])

  const appMap = useMemo(() => new Map(state.apps.map((app) => [app.id, app])), [state.apps])
  const deviceMap = useMemo(
    () => new Map(state.devices.map((device) => [device.id, device])),
    [state.devices],
  )

  const refresh = useCallback(async () => {
    const next = await window.twoinhub.profiles.get()
    applyShell(next)
    return next
  }, [applyShell])

  // Apply progress is rendered by the main-process notification service in the global bottom-right
  // overlay window; this page only owns the local busy state while its own apply call is in flight.
  useEffect(() => {
    let cancelled = false
    void window.twoinhub.profiles
      .get()
      .then((next) => {
        if (cancelled) return
        applyShell(next)
      })
      .catch((error) => {
        if (!cancelled) toast(error instanceof Error ? error.message : String(error), 'error')
      })
    const offChanged = window.twoinhub.profiles.onChanged((doc) => {
      patchShell((prev) => ({ ...prev, bindings: doc }))
    })
    const offForeground = window.twoinhub.profiles.onForeground((info) => {
      patchShell((prev) => ({ ...prev, foreground: info }))
    })
    // Plug / unplug: reload models so the device list (which only shows connected models)
    // and their online state follow the hardware without reopening the page.
    let deviceTimer: number | null = null
    const offDevices = window.twoinhub.device.onChangedAll(() => {
      if (deviceTimer !== null) window.clearTimeout(deviceTimer)
      deviceTimer = window.setTimeout(() => {
        deviceTimer = null
        if (cancelled) return
        void refresh().catch(() => undefined)
      }, 400)
    })
    return () => {
      cancelled = true
      if (deviceTimer !== null) window.clearTimeout(deviceTimer)
      offDevices()
      offChanged()
      offForeground()
    }
  }, [mockMode, applyShell, patchShell])

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) window.clearTimeout(timer)
      timersRef.current = []
    }
  }, [])

  useEffect(() => {
    if (!modal) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal])

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !modal) onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal])

  const busy = () =>
    applyingRef.current || captureRef.current !== null || bindingSaveRef.current

  /**
   * Persist the binding doc derived from `next`; the saved doc becomes the new shell state.
   * Serialized: a second mutation waits until the first save has returned so an older
   * snapshot can never overwrite a newer binding table.
   */
  const saveBindings = async (next: ProfilesState): Promise<void> => {
    bindingSaveRef.current = true
    try {
      const saved = await window.twoinhub.profiles.saveBindings(toBindingsDoc(next))
      patchShell((prev) => ({ ...prev, bindings: saved }))
    } finally {
      bindingSaveRef.current = false
    }
  }

  /* ── Device configs ── */

  const chooseConfig = (deviceKey: string, configId: string) => {
    if (busy()) return
    const current = stateRef.current
    const device = current.devices.find((d) => d.id === deviceKey)
    const cfg = getConfig(device, configId)
    if (!device || !cfg || current.defaults[deviceKey] === configId) return
    void saveBindings({ ...current, defaults: { ...current.defaults, [deviceKey]: configId } })
      .then(() => toast(`「默认」改用 ${device.name} · ${cfg.name}`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const toggleConfigSelection = (deviceKey: string, configId: string) => {
    if (busy()) return
    const current = stateRef.current
    const device = current.devices.find((d) => d.id === deviceKey)
    const cfg = getConfig(device, configId)
    if (!device || !cfg) return
    if (current.defaults[deviceKey] === configId) {
      const defaults = { ...current.defaults }
      delete defaults[deviceKey]
      void saveBindings({ ...current, defaults })
        .then(() => toast(`「默认」不再使用 ${device.name}`))
        .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
      return
    }
    chooseConfig(deviceKey, configId)
  }

  const captureNewConfig = (deviceKey: string) => {
    if (busy()) return
    const current = stateRef.current
    const device = current.devices.find((d) => d.id === deviceKey)
    if (!device || !device.online) {
      toast('设备未连接，无法读取当前配置', 'error')
      return
    }
    const configCap = maxConfigsFor(device)
    if (device.configs.length >= configCap) {
      toast(
        device.kind === 'mouse'
          ? `鼠标板载配置档已达上限（最多 ${configCap} 档），请先删除不用的配置`
          : `该型号自定义配置数量已达上限（最多 ${configCap} 套）`,
        'error',
      )
      return
    }
    // Mouse: one config per onboard slot — reuse the first free slot, or create a new slot (max 16).
    if (device.kind === 'mouse' && (device.slotIds?.length ?? 0) > 0) {
      const slotIds = device.slotIds!
      const bound = new Set(device.configs.map((c) => c.slotId).filter((v): v is number => typeof v === 'number'))
      const hasFree = slotIds.some((id) => !bound.has(id))
      if (!hasFree && Math.max(...slotIds) + 1 > 16) {
        toast('鼠标板载配置档已达上限（16 档），请先删除不用的配置', 'error')
        return
      }
    }
    const name = nextConfigName(device)
    setCapturePending(deviceKey)
    captureRef.current = deviceKey
    void invokeProfileModule<{ config?: { id: string; name?: string; slotId?: number } }>(
      deviceKey,
      PROFILE_COMMANDS.capture,
      { name },
    )
      .then(async (result) => {
        const next = await refresh()
        const configId = result?.config?.id
        if (configId) {
          const ui = toUiState(next)
          await saveBindings({ ...ui, defaults: { ...ui.defaults, [deviceKey]: configId } })
        }
        const savedName = result?.config?.name ?? name
        const nextDevice = toUiState(next).devices.find((d) => d.id === deviceKey)
        const slotNo = nextDevice ? slotDisplayNo(nextDevice, result?.config?.slotId) : null
        toast(
          device.kind === 'mouse'
            ? `已新建配置「${savedName}」${slotNo ? `，对应板载档 ${slotNo}` : ''}，并在「默认」中启用`
            : `已把 ${device.name} 当前配置保存为「${savedName}」，并在「默认」中启用`,
        )
      })
      .catch((error) =>
        toast(error instanceof Error ? error.message : String(error), 'error'),
      )
      .finally(() => {
        setCapturePending(null)
        captureRef.current = null
      })
  }

  const recaptureConfig = (deviceKey: string, configId: string) => {
    if (busy()) return
    const device = stateRef.current.devices.find((d) => d.id === deviceKey)
    const cfg = getConfig(device, configId)
    if (!device || !cfg) return
    if (!device.online) {
      toast('设备离线，无法读取当前配置', 'error')
      return
    }
    setCapturePending(deviceKey)
    captureRef.current = deviceKey
    void invokeProfileModule(deviceKey, PROFILE_COMMANDS.overwrite, { configId })
      .then(() => refresh())
      .then(() => toast(`已用 ${device.name} 当前配置覆盖「${cfg.name}」`))
      .catch((error) =>
        toast(error instanceof Error ? error.message : String(error), 'error'),
      )
      .finally(() => {
        setCapturePending(null)
        captureRef.current = null
      })
  }

  const deleteConfig = (deviceKey: string, configId: string) => {
    if (busy()) return
    const current = stateRef.current
    const device = current.devices.find((d) => d.id === deviceKey)
    const cfg = getConfig(device, configId)
    if (!device || !cfg) return
    const usedByDefault = current.defaults[deviceKey] === configId
    const usedByApps = current.rules.filter((rule) => rule.bindings[deviceKey] === configId)
    void invokeProfileModule(deviceKey, PROFILE_COMMANDS.remove, { configId })
      .then(async () => {
        // Re-read the shell after removing the config: getState() cleans stale default/app
        // references against the current model list, avoiding a stale snapshot overwrite.
        await refresh()
        const extra: string[] = []
        if (device.kind === 'mouse' && typeof cfg.slotId === 'number') extra.push('删除对应板载档')
        if (usedByDefault) extra.push('取消选中')
        if (usedByApps.length) extra.push(`解除 ${usedByApps.length} 个应用绑定`)
        toast(
          `已删除 ${device.name} 的配置「${cfg.name}」${extra.length ? `，并${extra.join('、')}` : ''}`,
        )
      })
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const renameConfig = (deviceKey: string, configId: string, name: string) => {
    if (busy()) return
    setModal(null)
    void invokeProfileModule(deviceKey, PROFILE_COMMANDS.rename, { configId, name })
      .then(() => refresh())
      .then(() => toast(`已重命名为「${name}」`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  /* ── Apps ── */

  const addAppRule = (appId: string) => {
    if (busy()) return
    const app = appMap.get(appId)
    if (!app) return
    setModal(null)
    if (stateRef.current.rules.some((rule) => rule.appId === appId)) return
    void saveBindings({
      ...stateRef.current,
      rules: [...stateRef.current.rules, { appId, bindings: {}, forcedFull: false }],
    })
      .then(() => toast(`已添加「${app.name}」应用卡片，把上方配置卡片拖到它上面即可绑定`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const addCustomApp = (rawExe: string, kind: AppKind) => {
    if (busy()) return
    let exe = rawExe.trim()
    if (!/\.exe$/i.test(exe)) exe += '.exe'
    if (stateRef.current.apps.some((app) => app.exe.toLowerCase() === exe.toLowerCase())) {
      toast('该 exe 已在列表中，直接选择即可', 'error')
      return
    }
    const base = exe.replace(/\.exe$/i, '')
    const app: ProfileApp = {
      id: `custom-${Date.now()}`,
      name: base || exe,
      exe,
      kind,
      color: kind === 'game' ? '#8b5cf6' : '#64748b',
      glyph: (base || '?').slice(0, 2).toUpperCase(),
      custom: true,
    }
    setModal(null)
    void saveBindings({
      ...stateRef.current,
      apps: [...stateRef.current.apps, app],
      rules: [...stateRef.current.rules, { appId: app.id, bindings: {}, forcedFull: false }],
    })
      .then(() => toast(`已添加「${app.name}」应用卡片，把上方配置卡片拖到它上面即可绑定`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const requestRemoveApp = (appId: string) => {
    if (busy()) return
    setRemoveAppConfirm(appId)
  }

  const confirmRemoveApp = () => {
    const appId = removeAppConfirm
    setRemoveAppConfirm(null)
    if (!appId || busy()) return
    const app = appMap.get(appId)
    setModal(null)
    void saveBindings({
      ...stateRef.current,
      rules: stateRef.current.rules.filter((rule) => rule.appId !== appId),
    })
      .then(() => toast(`已移除 ${app ? app.name : appId} 的应用卡片`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const toggleForcedFull = (appId: string) => {
    if (busy()) return
    const current = stateRef.current
    const rule = current.rules.find((item) => item.appId === appId)
    if (!rule) return
    const next = !rule.forcedFull
    void saveBindings({
      ...current,
      rules: current.rules.map((item) =>
        item.appId === appId ? { ...item, forcedFull: next } : item,
      ),
    })
      .then(() =>
        toast(
          next
            ? '已改为全量档：下次应用含逐键灯效与全部设置'
            : '已改回基础档：仅按键指派 + 宏 + 基础灯效 + 游戏相关设置',
        ),
      )
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const bindConfigToApp = (appId: string, deviceKey: string, configId: string) => {
    if (busy()) return
    const current = stateRef.current
    const rule = current.rules.find((item) => item.appId === appId)
    const app = current.apps.find((item) => item.id === appId)
    const device = current.devices.find((item) => item.id === deviceKey)
    const cfg = getConfig(device, configId)
    if (!rule || !app || !device || !cfg) return
    void saveBindings({
      ...current,
      rules: current.rules.map((item) =>
        item.appId === appId
          ? { ...item, bindings: { ...item.bindings, [deviceKey]: configId } }
          : item,
      ),
    })
      .then(() => toast(`已把「${device.name} · ${cfg.name}」绑定到「${app.name}」`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  const unbindConfigFromApp = (appId: string, deviceKey: string) => {
    if (busy()) return
    const current = stateRef.current
    const app = current.apps.find((item) => item.id === appId)
    const device = current.devices.find((item) => item.id === deviceKey)
    if (!app || !device) return
    void saveBindings({
      ...current,
      rules: current.rules.map((rule) => {
        if (rule.appId !== appId) return rule
        const bindings = { ...rule.bindings }
        delete bindings[deviceKey]
        return { ...rule, bindings }
      }),
    })
      .then(() => toast(`「${app.name}」已解除 ${device.name} 的绑定`))
      .catch((error) => toast(error instanceof Error ? error.message : String(error), 'error'))
  }

  /* ── Apply ── */

  const defaultEntries = () => {
    const current = stateRef.current
    return current.devices
      .map((device) => ({ device, cfg: getConfig(device, current.defaults[device.id] ?? '') }))
      .filter((entry): entry is { device: ProfileDevice; cfg: ProfileConfig } => entry.cfg !== null)
  }

  const runApplyDefault = async () => {
    if (applyingRef.current) {
      toast('正在应用配置，请稍候…')
      return
    }
    if (captureRef.current !== null) {
      toast('正在读取设备当前配置，请稍候…')
      return
    }
    const entries = defaultEntries()
    if (!entries.length) {
      toast('还没有选中任何配置：点击设备卡片上的复选框，勾选要一键下发的配置', 'error')
      return
    }
    applyingRef.current = true
    setApplying(true)
    setDragging(null)
    draggingRef.current = null
    try {
      await window.twoinhub.profiles.applyDefault('manual')
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      applyingRef.current = false
      setApplying(false)
    }
  }

  /** Single-card 下发: push just this config to its device right away. */
  const runApplyConfig = async (device: ProfileDevice, cfg: ProfileConfig) => {
    if (applyingRef.current) {
      toast('正在应用配置，请稍候…')
      return
    }
    if (captureRef.current !== null) {
      toast('正在读取设备当前配置，请稍候…')
      return
    }
    if (!device.online) {
      toast(`${device.name} 未连接，无法下发`, 'error')
      return
    }
    applyingRef.current = true
    setApplying(true)
    setApplyTarget(`${device.id}|${cfg.id}`)
    setDragging(null)
    draggingRef.current = null
    try {
      await window.twoinhub.profiles.applyConfig(device.id, cfg.id, 'manual')
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      applyingRef.current = false
      setApplying(false)
      setApplyTarget(null)
    }
  }

  /* ── Import / export ── */

  const exportProfiles = async () => {
    if (busy()) {
      toast('正在处理配置，请稍候…')
      return
    }
    try {
      const result = await window.twoinhub.profiles.exportBundle()
      if (result.canceled) return
      toast(`已导出 ${result.moduleCount} 个模块、${result.configCount} 套配置`)
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const importProfiles = async () => {
    if (busy()) {
      toast('正在处理配置，请稍候…')
      return
    }
    try {
      const result = await window.twoinhub.profiles.importBundle()
      if (result.canceled) return
      await refresh()
      if (result.failedModules.length > 0) {
        toast(
          `导入完成，但有 ${result.failedModules.length} 个模块失败：${result.failedModules[0].message}`,
          'error',
        )
      } else if (result.importedModules.length === 0) {
        toast('备份里没有可导入的模块配置', 'error')
      } else {
        toast(
          `已导入 ${result.importedModules.length} 个模块的配置${
            result.skippedModules.length ? `（${result.skippedModules.length} 个未安装模块已跳过）` : ''
          }`,
        )
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  /* ── Drag & drop ── */

  const onTileDragStart = (
    event: ReactDragEvent<HTMLDivElement>,
    device: ProfileDevice,
    cfg: ProfileConfig,
  ) => {
    const busyNow = applying || capturePending !== null
    if (busyNow || (event.target as HTMLElement).closest('button')) {
      event.preventDefault()
      return
    }
    const payload: DragPayload = { deviceId: device.id, configId: cfg.id }
    draggingRef.current = payload
    setDragging(payload)
    try {
      event.dataTransfer.effectAllowed = 'copy'
      event.dataTransfer.setData('text/plain', `${device.id}|${cfg.id}`)
    } catch {
      // ignore
    }
    const ghost = event.currentTarget.cloneNode(true) as HTMLElement
    ghost.classList.add('pf-drag-ghost')
    ghost.classList.remove('is-selected')
    document.body.appendChild(ghost)
    try {
      event.dataTransfer.setDragImage(ghost, 78, 62)
    } catch {
      // ignore
    }
    window.setTimeout(() => ghost.remove(), 0)
  }

  const endDrag = () => {
    draggingRef.current = null
    setDragging(null)
    setDropOverApp(null)
  }

  /* ── Render helpers ── */

  const renderPlusTile = (device: ProfileDevice) => {
    const pending = capturePending === device.id
    const busyNow = applying || capturePending !== null
    if (!device.online) {
      return (
        <Tooltip content={`${device.name} 未连接，无法读取当前配置`}>
          <div className="pf-tile pf-tile--plus pf-tile--offline">
            <span className="pf-tile-plus pf-tile-plus--offline">
              <Monitor size={21} strokeWidth={1.6} />
            </span>
            <span className="pf-tile-sub">未连接，无法读取</span>
          </div>
        </Tooltip>
      )
    }
    return (
      <Tooltip content={device.kind === 'mouse' ? `把 ${device.name} 当前设置保存为一个新配置，并写入鼠标板载档` : `读取 ${device.name} 当前配置，另存为新配置`}>
        <button
          type="button"
          className="pf-tile pf-tile--plus"
          disabled={busyNow}
          onClick={() => {
            if (!busy()) captureNewConfig(device.id)
          }}
        >
          <span className="pf-tile-plus">
            {pending ? <i className="pf-spinner" /> : <Plus size={26} strokeWidth={1.5} />}
          </span>
          <span className="pf-tile-sub">{pending ? '正在读取…' : device.kind === 'mouse' ? '新建配置' : '保存为新配置'}</span>
        </button>
      </Tooltip>
    )
  }

  const renderDeviceTile = (device: ProfileDevice, cfg: ProfileConfig) => {
    const selected = state.defaults[device.id] === cfg.id
    const pending = capturePending === device.id
    const busyNow = applying || pending
    /** 顺序档号（板载1/板载2…），真实 slotId 只用于底层切档。 */
    const slotNo = slotDisplayNo(device, cfg.slotId)
    return (
        <div
          key={cfg.id}
          className={`pf-tile pf-tile--config${selected ? ' is-selected' : ''}${
            device.online ? '' : ' is-offline'
          }${pending ? ' is-pending' : ''}${dragging?.configId === cfg.id ? ' is-dragging' : ''}`}
          draggable={!busyNow}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('button')) return
            chooseConfig(device.id, cfg.id)
          }}
          onDragStart={(event) => onTileDragStart(event, device, cfg)}
          onDragEnd={endDrag}
        >
          <Tooltip content={selected ? '取消选中：一键应用不再下发此配置' : '勾选选中：一键应用时下发此配置'}>
            <button
              type="button"
              className="pf-tile-check"
              role="checkbox"
              aria-checked={selected}
              aria-label={selected ? `取消选中 ${cfg.name}` : `选中 ${cfg.name}`}
              disabled={busyNow}
              onClick={(event) => {
                event.stopPropagation()
                toggleConfigSelection(device.id, cfg.id)
              }}
            >
              <Check size={11} strokeWidth={2.8} />
            </button>
          </Tooltip>
          <Tooltip
            content={`${cfg.name}${selected ? '（已选中，一键应用时下发）' : '（点击选中）'}${
              slotNo ? `；对应鼠标板载档 ${slotNo}，应用时自动切换到该档` : ''
            }；可拖到下方应用卡片绑定`}
          >
            <div className="pf-tile-center">
              <div className="pf-tile-name">{pending ? '正在读取…' : cfg.name}</div>
              {slotNo ? (
                <Tooltip content={`对应鼠标板载档 ${slotNo}，应用这套配置时自动切换到该档`}>
                  <span className="pf-tile-slot">板载 {slotNo}</span>
                </Tooltip>
              ) : null}
            </div>
          </Tooltip>
          <div className="pf-tile-foot">
            <Tooltip
              content={
                device.online
                  ? `立即把「${cfg.name}」下发到 ${device.name}`
                  : `${device.name} 未连接，无法下发`
              }
            >
              <button
                type="button"
                className="pf-mini-pill"
                data-testid="pf-push-config"
                aria-label={`下发 ${cfg.name} 到 ${device.name}`}
                disabled={busyNow || !device.online}
                onClick={(event) => {
                  event.stopPropagation()
                  void runApplyConfig(device, cfg)
                }}
              >
                {applyTarget === `${device.id}|${cfg.id}` ? (
                  <i className="pf-spinner pf-spinner--mini" />
                ) : (
                  '下发'
                )}
              </button>
            </Tooltip>
            <span className="pf-tile-actions">
              <Tooltip content="重命名配置">
                <button
                  type="button"
                  className="pf-mini-round"
                  aria-label={`重命名 ${cfg.name}`}
                  disabled={busyNow}
                  onClick={(event) => {
                    event.stopPropagation()
                    if (!busy()) {
                      setModal({ type: 'rename-config', deviceId: device.id, configId: cfg.id })
                    }
                  }}
                >
                  <Pencil size={12} strokeWidth={1.9} />
                </button>
              </Tooltip>
              <Tooltip content={device.online ? '用设备当前配置覆盖' : '设备离线，无法覆盖'}>
                <button
                  type="button"
                  className="pf-mini-round"
                  aria-label={`覆盖 ${cfg.name}`}
                  disabled={busyNow || !device.online}
                  onClick={(event) => {
                    event.stopPropagation()
                    recaptureConfig(device.id, cfg.id)
                  }}
                >
                  <RefreshCw size={12} strokeWidth={1.9} />
                </button>
              </Tooltip>
              <Tooltip content="删除配置">
                <button
                  type="button"
                  className="pf-mini-round"
                  aria-label={`删除 ${cfg.name}`}
                  disabled={busyNow}
                  onClick={(event) => {
                    event.stopPropagation()
                    if (!busy()) {
                      setModal({ type: 'delete-config', deviceId: device.id, configId: cfg.id })
                    }
                  }}
                >
                  <Trash2 size={12} strokeWidth={1.9} />
                </button>
              </Tooltip>
            </span>
          </div>
        </div>
    )
  }

  const renderModelBlock = (device: ProfileDevice) => (
      <div className="pf-model-block" key={device.id}>
        <div className="pf-model-head">
          <span className="pf-model-name">{device.name}</span>
          <span className="pf-model-conn">
            <i className="pf-conn-dot" />
            {device.conn}
          </span>
          <Tooltip content="配置保存什么">
            <button
              type="button"
              className="pf-model-info"
              aria-label={`${device.name} 配置保存什么`}
              onClick={() => setModal({ type: 'info', deviceId: device.id })}
            >
              <Info size={14} strokeWidth={1.8} />
            </button>
          </Tooltip>
        </div>
        <TileRail>
          {renderPlusTile(device)}
          {device.configs.map((config) => renderDeviceTile(device, config))}
        </TileRail>
      </div>
  )

  const renderDeviceSection = (title: string, list: ProfileDevice[]) => {
    if (list.length === 0) return null
    return (
      <section className="pf-row-section">
        <div className="pf-row-head">
          <h3>{title}</h3>
        </div>
        {list.map(renderModelBlock)}
      </section>
    )
  }

  const renderAppCover = (rule: AppRule) => {
    const app = appMap.get(rule.appId)
    if (!app) return null
    const binds = bindingsOf(state, rule)
    const bg = `radial-gradient(circle at 28% 16%, rgba(255,255,255,.34), rgba(255,255,255,0) 52%), linear-gradient(152deg, ${app.color}, rgba(18,24,38,.66))`
    const tip = `${app.exe}${
      binds.length
        ? ` · 已绑定：${binds.map(({ device, cfg }) => `${device.name} ${cfg.name}`).join('；')}`
        : ' · 未绑定配置'
    }`
    return (
      <div
        key={app.id}
        className={`pf-app-cover${binds.length ? ' has-binds' : ''}${
          dropOverApp === app.id ? ' is-drop-over' : ''
        }`}
        style={{ background: bg }}
        role="button"
        tabIndex={0}
        aria-label={`应用详情：${app.name}`}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button') || applying) return
          setModal({ type: 'app-detail', appId: app.id })
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          if ((event.target as HTMLElement).closest('button')) return
          event.preventDefault()
          if (!busy()) setModal({ type: 'app-detail', appId: app.id })
        }}
        onDragOver={(event) => {
          if (!draggingRef.current || applying) return
          event.preventDefault()
          try {
            event.dataTransfer.dropEffect = 'copy'
          } catch {
            // ignore
          }
          if (dropOverApp !== app.id) setDropOverApp(app.id)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropOverApp((prev) => (prev === app.id ? null : prev))
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDropOverApp(null)
          let payload = draggingRef.current
          if (!payload) {
            try {
              const raw = event.dataTransfer.getData('text/plain') || ''
              const [deviceId, configId] = raw.split('|')
              if (deviceId && configId) payload = { deviceId, configId }
            } catch {
              // ignore
            }
          }
          draggingRef.current = null
          setDragging(null)
          if (payload) bindConfigToApp(app.id, payload.deviceId, payload.configId)
        }}
      >
        <div className="pf-cover-art" aria-hidden="true">
          {app.glyph}
        </div>
        <div className="pf-cover-top">
          <span className="pf-cover-actions">
            {app.kind === 'game' ? (
              <Tooltip content={rule.forcedFull ? '已开启强制全量，点击改回基础档' : '游戏默认基础档，点击改为全量档'}>
                <button
                  type="button"
                  className={`pf-cover-btn${rule.forcedFull ? ' is-on' : ''}`}
                  aria-label="强制全量"
                  aria-pressed={!!rule.forcedFull}
                  disabled={applying}
                  onClick={(event) => {
                    event.stopPropagation()
                    toggleForcedFull(app.id)
                  }}
                >
                  <Zap size={12} strokeWidth={1.9} />
                </button>
              </Tooltip>
            ) : null}
            <Tooltip content="移除应用卡片">
              <button
                type="button"
                className="pf-cover-btn"
                aria-label={`移除 ${app.name}`}
                disabled={applying}
                onClick={(event) => {
                  event.stopPropagation()
                  requestRemoveApp(app.id)
                }}
              >
                <Trash2 size={12} strokeWidth={1.9} />
              </button>
            </Tooltip>
          </span>
        </div>
        <Tooltip content={tip}>
          <div className="pf-cover-bottom">
            <div className="pf-cover-name">{app.name}</div>
            <div className="pf-cover-meta">
              <span className="pf-cover-bind">
                {binds.length ? `已绑 ${binds.length} 个配置` : '拖入配置绑定'}
              </span>
            </div>
          </div>
        </Tooltip>
      </div>
    )
  }

  const renderAppSection = () => (
    <section className="pf-row-section pf-apps-section">
      <div className="pf-row-head">
        <h3>游戏与应用程序</h3>
        <button
          type="button"
          className="pf-add-app-btn"
          disabled={pageBusy}
          onClick={() => {
            if (!busy()) setModal({ type: 'add-app' })
          }}
        >
          <Plus size={12} strokeWidth={2.2} />
          添加
        </button>
      </div>
      <TileRail className="pf-app-rail">
        {state.rules.length ? (
          state.rules.map(renderAppCover)
        ) : (
          <button
            type="button"
            className="pf-app-cover is-empty"
            onClick={() => {
              if (!applyingRef.current) setModal({ type: 'add-app' })
            }}
          >
            <span className="pf-tile-plus">
              <Plus size={26} strokeWidth={1.5} />
            </span>
            添加应用
          </button>
        )}
      </TileRail>
    </section>
  )

  // Hidden models (unplugged devices) stay in `state.devices` so their bindings/defaults are
  // preserved; the device list itself only shows models that are actually connected.
  const pageBusy = applying || capturePending !== null
  const connectedDevices = state.devices.filter((d) => d.online)
  const mouseDevices = connectedDevices.filter((d) => d.kind === 'mouse')
  const keyboardDevices = connectedDevices.filter((d) => d.kind === 'keyboard')
  const addedIds = new Set(state.rules.map((rule) => rule.appId))

  const renderModal = () => {
    if (!modal) return null
    if (modal.type === 'info') {
      const device = deviceMap.get(modal.deviceId)
      if (!device) return null
      return <InfoModal device={device} onClose={() => setModal(null)} />
    }
    if (modal.type === 'rename-config') {
      const device = deviceMap.get(modal.deviceId)
      const cfg = getConfig(device, modal.configId)
      if (!device || !cfg) return null
      return (
        <RenameConfigModal
          device={device}
          config={cfg}
          onCancel={() => setModal(null)}
          onSubmit={(name) => renameConfig(device.id, cfg.id, name)}
        />
      )
    }
    if (modal.type === 'delete-config') {
      const device = deviceMap.get(modal.deviceId)
      const cfg = getConfig(device, modal.configId)
      if (!device || !cfg) return null
      const appNames = state.rules
        .filter((rule) => rule.bindings[device.id] === cfg.id)
        .map((rule) => appMap.get(rule.appId)?.name ?? rule.appId)
      return (
        <DeleteConfigModal
          device={device}
          config={cfg}
          slotNo={slotDisplayNo(device, cfg.slotId)}
          usedByDefault={state.defaults[device.id] === cfg.id}
          appNames={appNames}
          busy={applying}
          onCancel={() => setModal(null)}
          onConfirm={() => {
            setModal(null)
            deleteConfig(device.id, cfg.id)
          }}
        />
      )
    }
    if (modal.type === 'add-app') {
      return (
        <AddAppModal
          apps={state.apps}
          addedIds={addedIds}
          foregroundExe={shell?.foreground?.exe ?? null}
          onAddPreset={addAppRule}
          onAddCustom={addCustomApp}
          onCancel={() => setModal(null)}
        />
      )
    }
    const app = appMap.get(modal.appId)
    const rule = state.rules.find((item) => item.appId === modal.appId)
    if (!app || !rule) return null
    return (
      <AppDetailModal
        app={app}
        rule={rule}
        devices={state.devices}
        applying={applying}
        onBind={(deviceId, configId) => bindConfigToApp(app.id, deviceId, configId)}
        onUnbind={(deviceId) => unbindConfigFromApp(app.id, deviceId)}
        onRemove={() => requestRemoveApp(app.id)}
        onClose={() => setModal(null)}
      />
    )
  }

  return (
    <div className="profiles-page" data-page="profiles">
      <header className="pf-header">
        <button type="button" className="page-back-btn" aria-label="返回" onClick={onClose}>
          <ArrowLeft size={18} strokeWidth={2} />
        </button>
        <div className="pf-heading">
          <h1>我的配置</h1>
          <p>每个型号可保存多套配置，拖到应用卡片绑定后自动切换</p>
        </div>
        <div className="pf-head-actions">
          <Tooltip content="把全部设备配置与应用绑定导出为备份文件">
            <button
              type="button"
              className="pf-btn pf-btn--ghost pf-btn--sm"
              disabled={pageBusy}
              onClick={() => {
                void exportProfiles()
              }}
            >
              <Download size={13} strokeWidth={1.9} />
              导出
            </button>
          </Tooltip>
          <Tooltip content="从备份文件恢复设备配置与应用绑定">
            <button
              type="button"
              className="pf-btn pf-btn--ghost pf-btn--sm"
              disabled={pageBusy}
              onClick={() => {
                void importProfiles()
              }}
            >
              <Upload size={13} strokeWidth={1.9} />
              导入
            </button>
          </Tooltip>
          <button
            type="button"
            className="pf-btn pf-btn--primary pf-btn--sm pf-apply-btn"
            disabled={pageBusy}
            onClick={() => {
              void runApplyDefault()
            }}
          >
            <Zap size={14} strokeWidth={1.9} />
            {applying ? '正在应用…' : '一键应用选中配置'}
          </button>
        </div>
      </header>

      <main className={`pf-panel${dragging ? ' is-dragging-config' : ''}`}>
        <div className="pf-panel-body">
          <div className="pf-upper">
            {shell ? (
              <>
                {renderDeviceSection('鼠标', mouseDevices)}
                {renderDeviceSection('键盘', keyboardDevices)}
                {mouseDevices.length === 0 && keyboardDevices.length === 0 ? (
                  <div className="pf-devices-empty">
                    <div className="pf-devices-empty__title">未检测到已连接的设备</div>
                    <div className="pf-devices-empty__sub">连接键盘或鼠标后会自动出现在这里</div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="pf-devices-empty">
                <div className="pf-devices-empty__title">正在读取配置…</div>
              </div>
            )}
          </div>
          {shell ? <div className="pf-apps-dock">{renderAppSection()}</div> : null}
        </div>
      </main>

      {modal ? createPortal(renderModal(), document.body) : null}
      <ConfirmDialog
        open={removeAppConfirm !== null}
        title="移除应用卡片"
        message={`确定移除「${appMap.get(removeAppConfirm ?? '')?.name ?? removeAppConfirm ?? ''}」？它上面的配置绑定会一并解除。`}
        confirmLabel="移除"
        danger
        busy={applying}
        onConfirm={confirmRemoveApp}
        onCancel={() => setRemoveAppConfirm(null)}
      />
    </div>
  )
}
