import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import { BatteryMedium, Keyboard, RefreshCw, Usb, Wifi } from 'lucide-react'

import type { DeviceInfo } from '@shared/device'
import type { ModuleSkin } from '@shared/module'

import { Tooltip } from '@/components/ui/Tooltip'
import { api } from '@/shared/bridge'
import {
  displayNameForDevice,
  HOME_SKIN_EVENT,
  pickWorkspaceModuleForDevice,
  readCachedSkinIndex,
  skinsForDevice,
  useModules,
  writeCachedSkinIndex,
} from '@/store/moduleStore'
import {
  openWorkspace,
  refreshSession,
  selectDevice,
  setViewMode,
  useSession,
  type HomeViewMode,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'

const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='

const FALLBACK_SKINS: ModuleSkin[] = [
  { name: '默认', color: '#5b8def', img: TRANSPARENT_PIXEL, blurb: '模块未提供外观皮肤' },
]

const KIND_LABEL: Record<DeviceInfo['kind'], string> = {
  keyboard: '键盘',
  mouse: '鼠标',
  unknown: '设备',
}

function connectionText(device: DeviceInfo): string {
  if (!device.connected) return '未连接'
  if (device.connection === 'usb') return 'USB 有线'
  if (device.connection === 'wireless') return '2.4G 无线'
  return '未连接'
}

function batteryText(device: DeviceInfo): string {
  if (device.batteryPercent === null) return '电量不可用'
  return `${device.batteryPercent}%`
}

function ConnectionIcon({ device, size }: { device: DeviceInfo; size: number }) {
  if (device.connected && device.connection === 'wireless') {
    return <Wifi size={size} strokeWidth={2} />
  }
  return <Usb size={size} strokeWidth={2} />
}

/** Battery outline with an X inside for devices that do not expose a battery level. */
function BatteryUnavailableIcon({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="16" height="12" rx="2" />
      <path d="M22 14v-4" />
      <path d="m7 9 6 6" />
      <path d="m13 9-6 6" />
    </svg>
  )
}

function BatteryStatusIcon({ device, size }: { device: DeviceInfo; size: number }) {
  if (device.batteryPercent === null) return <BatteryUnavailableIcon size={size} />
  return <BatteryMedium size={size} strokeWidth={2} />
}

function openConfig(device: DeviceInfo): void {
  if (!device.connected) {
    toast('设备未连接，无法进入配置', 'error')
    return
  }
  selectDevice(device.id)
  openWorkspace()
}

function LargeTileIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" />
    </svg>
  )
}

function SmallTileIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4 3h5.5A1.5 1.5 0 0 1 11 4.5V10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 10V4.5A1.5 1.5 0 0 1 4 3ZM14.5 3H20a1.5 1.5 0 0 1 1.5 1.5V10a1.5 1.5 0 0 1-1.5 1.5h-5.5A1.5 1.5 0 0 1 13 10V4.5A1.5 1.5 0 0 1 14.5 3ZM4 12.5h5.5A1.5 1.5 0 0 1 11 14v5.5A1.5 1.5 0 0 1 9.5 21H4a1.5 1.5 0 0 1-1.5-1.5V14A1.5 1.5 0 0 1 4 12.5ZM14.5 12.5H20a1.5 1.5 0 0 1 1.5 1.5v5.5a1.5 1.5 0 0 1-1.5 1.5h-5.5A1.5 1.5 0 0 1 13 19.5V14a1.5 1.5 0 0 1 1.5-1.5Z" />
    </svg>
  )
}

function MetaChips({
  device,
  skin,
  showHealth = true,
}: {
  device: DeviceInfo
  skin: ModuleSkin | null
  showHealth?: boolean
}) {
  return (
    <>
      <span className="meta-chip">
        <ConnectionIcon device={device} size={13} />
        {connectionText(device)}
      </span>
      <span className="meta-chip">
        <BatteryStatusIcon device={device} size={14} />
        {batteryText(device)}
      </span>
      {skin && (
        <span className="meta-chip">
          <span className="meta-chip__skin-dot" style={{ background: skin.color }} />
          {skin.name}
        </span>
      )}
      {showHealth && (
        <span className={`meta-chip meta-chip--health${device.connected ? '' : ' is-offline'}`}>
          {device.connected ? '运行正常' : '未连接'}
        </span>
      )}
    </>
  )
}

function LargeTile({ device, skin }: { device: DeviceInfo; skin: ModuleSkin | null }) {
  const displayName = displayNameForDevice(device, skin)
  return (
    <section className="tile-card" aria-label={`${displayName} 设备卡片`}>
      <header className="tile-card__head">
        <div className="tile-card__title">
          <span className="kind-chip">{KIND_LABEL[device.kind]}</span>
          <h1 className="tile-card__name">{displayName}</h1>
        </div>
        <span className={`status-pill${device.connected ? '' : ' is-offline'}`}>
          {device.connected ? '运行正常' : '未连接'}
        </span>
      </header>

      <div className="tile-card__hero">
        <span className="tile-card__glow" aria-hidden="true" />
        <span className="tile-card__shadow" aria-hidden="true" />
        <img
          className="tile-card__img"
          src={skin?.img ?? FALLBACK_SKINS[0].img}
          alt={skin ? `${displayName} · ${skin.name}` : displayName}
          draggable={false}
          style={skin ? undefined : { visibility: 'hidden' }}
        />
      </div>

      <div className="tile-card__metrics">
        <MetaChips device={device} skin={skin} showHealth={false} />
      </div>

      <div className="tile-card__cta">
        <button
          className="btn btn--primary btn--lg"
          type="button"
          disabled={!device.connected}
          onClick={() => openConfig(device)}
        >
          进入配置
        </button>
      </div>
    </section>
  )
}

// Matches the rows' horizontal padding: at a page boundary the fade sits entirely in the empty
// gutter, so the fully visible tiles stay crisp and only peeking / clipped tiles soften.
const EDGE_FADE_PX = 34

/** Shared horizontal panning for a tile row: mouse drag, vertical-wheel-to-horizontal, and a
 *  soft edge fade that only appears on the side where more content is actually cut off. */
function useHorizontalDragScroll(itemCount: number) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startLeft: number; moved: boolean } | null>(
    null,
  )
  const suppressClickRef = useRef(false)
  const [dragging, setDragging] = useState(false)

  // Edge fade width follows the scroll offset: 0 at a hard end, growing up to EDGE_FADE_PX as
  // content slides under the edge — so the fade only appears where something is actually cut.
  // Applied per tile (mask on the tile itself, not on this scrolling container: a masked
  // ancestor becomes a backdrop root and would kill the tiles' frosted-glass backdrop-filter).
  const syncEdges = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    const max = Math.max(0, el.scrollWidth - el.clientWidth)
    const leftEdge = max <= 1 ? 0 : Math.max(0, Math.min(EDGE_FADE_PX, el.scrollLeft))
    const rightEdge = max <= 1 ? 0 : Math.max(0, Math.min(EDGE_FADE_PX, max - el.scrollLeft))
    el.dataset.scrollable = max > 1 ? 'true' : 'false'
    const box = el.getBoundingClientRect()
    const tiles = el.querySelectorAll<HTMLElement>('.tile-card, .small-tile')
    for (const tile of tiles) {
      const rect = tile.getBoundingClientRect()
      const fadeLeft =
        leftEdge === 0 ? 0 : Math.max(0, Math.min(rect.width, box.left + leftEdge - rect.left))
      const fadeRight =
        rightEdge === 0
          ? 0
          : Math.max(0, Math.min(rect.width, rightEdge - (box.right - rect.right)))
      tile.style.setProperty('--tile-fade-l', `${Math.round(fadeLeft)}px`)
      tile.style.setProperty('--tile-fade-r', `${Math.round(fadeRight)}px`)
      // The edge-fade mask clips the tile's own box-shadow, so only enable it while a
      // fade is actually visible; otherwise the card keeps its normal shadow.
      tile.dataset.edgeFade = fadeLeft > 0 || fadeRight > 0 ? 'true' : 'false'
    }
  }, [])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    syncEdges()
    const observer = new ResizeObserver(syncEdges)
    observer.observe(el)
    // Tiles resize (e.g. the selected small tile grows) — observe them so the fade keeps up.
    for (const child of Array.from(el.children)) observer.observe(child)
    // Vertical wheel scrolls the row horizontally (non-passive so the page never scrolls itself).
    const onWheel = (event: WheelEvent): void => {
      if (el.scrollWidth <= el.clientWidth) return
      const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (delta === 0) return
      event.preventDefault()
      const step =
        event.deltaMode === 1 ? delta * 32 : event.deltaMode === 2 ? delta * el.clientWidth : delta
      el.scrollLeft += step
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [syncEdges, itemCount])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const el = scrollerRef.current
    if (!el || event.pointerType !== 'mouse' || event.button !== 0) return
    if (el.scrollWidth <= el.clientWidth) return
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startLeft: el.scrollLeft,
      moved: false,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    const el = scrollerRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    if (!drag.moved) {
      // Small threshold so a sloppy click on a tile never turns into a drag.
      if (Math.abs(dx) <= 4) return
      drag.moved = true
      setDragging(true)
      el.setPointerCapture(event.pointerId)
      // Drop the focus mousedown gave a tile: a focused tile makes the browser scroll it back
      // into view on later layout changes, fighting the drag position.
      const focused = document.activeElement
      if (focused instanceof HTMLElement && el.contains(focused)) focused.blur()
    }
    el.scrollLeft = drag.startLeft - dx
  }

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    const el = scrollerRef.current
    if (!drag || !el || drag.pointerId !== event.pointerId) return
    if (drag.moved) {
      // Swallow the click that the browser synthesises after a drag (e.g. ending on a tile / CTA).
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 0)
    }
    dragRef.current = null
    setDragging(false)
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
  }

  const scrollProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onScroll: syncEdges,
    onClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!suppressClickRef.current) return
      suppressClickRef.current = false
      event.preventDefault()
      event.stopPropagation()
    },
  }

  return { scrollerRef, dragging, scrollProps }
}

function LargeHome({
  device,
  devices,
  skinsByDevice,
}: {
  device: DeviceInfo
  devices: DeviceInfo[]
  skinsByDevice: Record<string, ModuleSkin | null>
}) {
  const list = devices.length > 0 ? devices : [device]
  const { scrollerRef, dragging, scrollProps } = useHorizontalDragScroll(list.length)
  return (
    <div
      ref={scrollerRef}
      className={`home-large hscroll${dragging ? ' is-dragging' : ''}`}
      {...scrollProps}
    >
      <div className="home-large__track">
        {list.map((item) => (
          <LargeTile key={item.id} device={item} skin={skinsByDevice[item.id] ?? null} />
        ))}
      </div>
    </div>
  )
}

function SmallTile({
  device,
  skin,
  selected,
  onSelect,
}: {
  device: DeviceInfo
  skin: ModuleSkin | null
  selected: boolean
  onSelect: () => void
}) {
  const displayName = displayNameForDevice(device, skin)
  return (
    <button
      type="button"
      className={`small-tile${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="small-tile__img">
        <img
          src={skin?.img ?? FALLBACK_SKINS[0].img}
          alt=""
          draggable={false}
          style={skin ? undefined : { visibility: 'hidden' }}
        />
      </span>
      <span className="small-tile__name">{displayName}</span>
      <span className="small-tile__meta">
        <ConnectionIcon device={device} size={12} />
        {connectionText(device)}
        <span className="small-tile__meta-sep">·</span>
        <BatteryStatusIcon device={device} size={13} />
        {batteryText(device)}
      </span>
    </button>
  )
}

function CompactHome({
  device,
  devices,
  skinsByDevice,
  selectedDeviceId,
}: {
  device: DeviceInfo
  devices: DeviceInfo[]
  skinsByDevice: Record<string, ModuleSkin | null>
  selectedDeviceId: string | null
}) {
  const activeSkin = skinsByDevice[device.id] ?? null
  const displayName = displayNameForDevice(device, activeSkin)
  const list = devices.length > 0 ? devices : [device]
  const { scrollerRef, dragging, scrollProps } = useHorizontalDragScroll(list.length)

  // Selecting another small tile swaps the focused device with a soft cross-fade (opacity only,
  // MCHOSE-style, 柔滑淡化): the outgoing info block and hero image linger underneath and fade
  // out while the incoming ones fade in, so the hand-over reads as a slow even dissolve.
  const prevDeviceRef = useRef({ id: device.id, device, skin: activeSkin, name: displayName })
  const swapTimerRef = useRef<number | null>(null)
  const [swapOut, setSwapOut] = useState<{
    id: string
    device: DeviceInfo
    skin: ModuleSkin | null
    name: string
  } | null>(null)
  useLayoutEffect(() => {
    const previous = prevDeviceRef.current
    prevDeviceRef.current = { id: device.id, device, skin: activeSkin, name: displayName }
    if (previous.id === device.id) return
    setSwapOut(previous)
    if (swapTimerRef.current !== null) window.clearTimeout(swapTimerRef.current)
    // Outlast the fade (out 340ms / in 360ms) so the outgoing ghost is removed once both settle.
    swapTimerRef.current = window.setTimeout(() => {
      swapTimerRef.current = null
      setSwapOut(null)
    }, 400)
  }, [device, device.id, activeSkin, displayName])
  useEffect(
    () => () => {
      if (swapTimerRef.current !== null) window.clearTimeout(swapTimerRef.current)
    },
    [],
  )

  return (
    <div className={`home-compact${swapOut ? ' is-swapping' : ''}`}>
      <div className="compact-info">
        <div className="compact-info__text">
          {swapOut && (
            <div
              key={`ghost-${swapOut.id}`}
              className="compact-info__text-ghost"
              aria-hidden="true"
            >
              <h1 className="compact-info__name">{swapOut.name}</h1>
              <div className="compact-info__chips">
                <MetaChips device={swapOut.device} skin={swapOut.skin} />
              </div>
              <span className="btn btn--primary btn--lg compact-info__cta">进入配置</span>
            </div>
          )}
          <div className="compact-info__text-body" key={device.id}>
            <h1 className="compact-info__name">{displayName}</h1>
            <div className="compact-info__chips">
              <MetaChips device={device} skin={activeSkin} />
            </div>
            <button
              className="btn btn--primary btn--lg compact-info__cta"
              type="button"
              disabled={!device.connected}
              onClick={() => openConfig(device)}
            >
              进入配置
            </button>
          </div>
        </div>
        <div className="compact-info__hero">
          {swapOut && (
            <img
              key={`out-${swapOut.id}`}
              className="is-leaving"
              src={swapOut.skin?.img ?? FALLBACK_SKINS[0].img}
              alt=""
              aria-hidden="true"
              draggable={false}
              style={swapOut.skin ? undefined : { visibility: 'hidden' }}
            />
          )}
          <img
            key={device.id}
            src={activeSkin?.img ?? FALLBACK_SKINS[0].img}
            alt={activeSkin ? `${displayName} · ${activeSkin.name}` : displayName}
            draggable={false}
            style={activeSkin ? undefined : { visibility: 'hidden' }}
          />
        </div>
      </div>

      <div
        ref={scrollerRef}
        className={`compact-strip hscroll${dragging ? ' is-dragging' : ''}`}
        role="listbox"
        aria-label="设备列表"
        {...scrollProps}
      >
        {list.map((item) => (
          <SmallTile
            key={item.id}
            device={item}
            skin={skinsByDevice[item.id] ?? null}
            selected={item.id === (selectedDeviceId ?? device.id)}
            onSelect={() => selectDevice(item.id)}
          />
        ))}
      </div>
    </div>
  )
}

function HomeView({
  mode,
  device,
  devices,
  skinsByDevice,
  selectedDeviceId,
}: {
  mode: HomeViewMode
  device: DeviceInfo
  devices: DeviceInfo[]
  skinsByDevice: Record<string, ModuleSkin | null>
  selectedDeviceId: string | null
}) {
  if (mode === 'compact') {
    return (
      <CompactHome
        device={device}
        devices={devices}
        skinsByDevice={skinsByDevice}
        selectedDeviceId={selectedDeviceId}
      />
    )
  }
  return <LargeHome device={device} devices={devices} skinsByDevice={skinsByDevice} />
}

export function HomePage() {
  const session = useSession()

  // Large ↔ compact switch via the View Transitions API. The old approach faded a wrapper
  // layer with opacity, and an ancestor with opacity < 1 becomes a backdrop root — the tiles'
  // backdrop-filter could then only sample inside the layer, so the frosted glass flattened
  // out for the whole animation. View Transitions snapshots both views with their glass already
  // rendered and crossfades the snapshots on top, so the live DOM never drops opacity.
  const switchViewMode = (next: HomeViewMode): void => {
    if (next === session.viewMode) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown }
    if (reduce || typeof doc.startViewTransition !== 'function') {
      setViewMode(next)
      return
    }
    doc.startViewTransition(() => {
      flushSync(() => setViewMode(next))
    })
  }

  const modulesState = useModules()
  const [skinState, setSkinState] = useState<Record<string, number>>({})

  // The module page announces appearance-color changes before persisting them; keep the
  // matching home card in sync without touching other devices' skins.
  useEffect(() => {
    const onSkinChange = (event: Event): void => {
      const detail = (event as CustomEvent<{ deviceId?: unknown; skinIndex?: unknown }>).detail
      if (!detail || typeof detail.deviceId !== 'string' || typeof detail.skinIndex !== 'number') {
        return
      }
      const deviceId = detail.deviceId
      const skinIndex = detail.skinIndex
      writeCachedSkinIndex(deviceId, skinIndex)
      setSkinState((previous) =>
        previous[deviceId] === skinIndex ? previous : { ...previous, [deviceId]: skinIndex },
      )
    }
    window.addEventListener(HOME_SKIN_EVENT, onSkinChange)
    return () => window.removeEventListener(HOME_SKIN_EVENT, onSkinChange)
  }, [])

  useEffect(() => {
    const list =
      session.devices.length > 0 ? session.devices : session.device ? [session.device] : []
    if (list.length === 0) return
    let cancelled = false
    for (const item of list) {
      const owner = pickWorkspaceModuleForDevice(modulesState.modules, item)
      if (!owner) continue
      const resolved = skinsForDevice(owner, item)
      const skins = resolved.skins.length ? resolved.skins : FALLBACK_SKINS
      const defaultIndex = Math.max(0, Math.min(skins.length - 1, resolved.defaultSkinIndex ?? 0))
      const cached = readCachedSkinIndex(item.id)
      const applyIndex = (index: number): void => {
        writeCachedSkinIndex(item.id, index)
        setSkinState((previous) =>
          previous[item.id] === index ? previous : { ...previous, [item.id]: index },
        )
      }
      api.module
        .invoke<{ skinIndex?: number | null }>(owner.id, 'home.presentation', item.id)
        .then((result) => {
          if (cancelled) return
          const next = result?.skinIndex
          if (typeof next === 'number' && next >= 0 && next < skins.length) {
            applyIndex(next)
          } else if (cached === null) {
            applyIndex(defaultIndex)
          }
        })
        .catch(() => {
          if (cancelled || cached !== null) return
          applyIndex(defaultIndex)
        })
    }
    return () => {
      cancelled = true
    }
  }, [session.devices, modulesState.modules])

  if (!session.ready || session.loading) {
    return (
      <div className="home">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在识别设备…</span>
        </div>
      </div>
    )
  }

  if (!session.device) {
    return (
      <div className="home">
        <div className="home-state">
          <div className="home-state__card">
            <span className="home-state__icon">
              <Keyboard size={26} strokeWidth={1.8} />
            </span>
            <div className="home-state__title">没有找到目前支持的设备</div>
            <div className="home-state__desc">
              {session.error
                ? `读取设备失败：${session.error}`
                : '确认键盘已通过 USB 或 2.4G 连接，并检查顶栏「模块」里的插件状态。'}
            </div>
            <button className="btn btn--primary" type="button" onClick={() => refreshSession()}>
              重新扫描设备
            </button>
          </div>
        </div>
      </div>
    )
  }

  const device = session.device
  const skinsByDevice: Record<string, ModuleSkin | null> = {}
  for (const item of session.devices.length > 0 ? session.devices : [device]) {
    const owner = pickWorkspaceModuleForDevice(modulesState.modules, item)
    const resolved = skinsForDevice(owner, item)
    const skins = resolved.skins.length ? resolved.skins : FALLBACK_SKINS
    const defaultIndex = Math.max(0, Math.min(skins.length - 1, resolved.defaultSkinIndex ?? 0))
    const cached = readCachedSkinIndex(item.id)
    const resolvedIndex = skinState[item.id] ?? cached ?? defaultIndex
    skinsByDevice[item.id] =
      skins[Math.max(0, Math.min(skins.length - 1, resolvedIndex))] ?? FALLBACK_SKINS[0]
  }

  return (
    <div className="home">
      <div className="home__toolbar">
        <div className="home__tools">
          <Tooltip content={session.refreshing ? '正在刷新…' : '刷新设备'} side="bottom">
            <button
              className="refresh-btn"
              type="button"
              aria-label="刷新设备"
              disabled={session.refreshing}
              onClick={() => refreshSession()}
            >
              <RefreshCw size={17} strokeWidth={1.9} className={session.refreshing ? 'spin' : ''} />
            </button>
          </Tooltip>
          <div
            className={`view-toggle${session.viewMode === 'compact' ? ' view-toggle--compact' : ''}`}
            role="group"
            aria-label="主页视图"
          >
          <span className="view-toggle__thumb" aria-hidden="true" />
          <Tooltip content="大磁贴">
            <button
              type="button"
              className={`view-toggle__btn${session.viewMode === 'large' ? ' is-active' : ''}`}
              aria-label="大磁贴视图"
              aria-pressed={session.viewMode === 'large'}
              onClick={() => switchViewMode('large')}
            >
              <LargeTileIcon />
            </button>
          </Tooltip>
          <Tooltip content="小磁贴">
            <button
              type="button"
              className={`view-toggle__btn${session.viewMode === 'compact' ? ' is-active' : ''}`}
              aria-label="小磁贴视图"
              aria-pressed={session.viewMode === 'compact'}
              onClick={() => switchViewMode('compact')}
            >
              <SmallTileIcon />
            </button>
          </Tooltip>
          </div>
        </div>
      </div>

      <div className="home__stage">
        <HomeView
          mode={session.viewMode}
          device={device}
          devices={session.devices}
          skinsByDevice={skinsByDevice}
          selectedDeviceId={session.selectedDeviceId}
        />
      </div>
    </div>
  )
}