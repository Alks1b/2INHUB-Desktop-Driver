import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Gamepad2,
  LayoutGrid,
  Minus,
  Moon,
  Package,
  Settings,
  Square,
  Stethoscope,
  Sun,
  X,
} from 'lucide-react'

import { api } from '@/shared/bridge'
import type { DeviceInfo } from '@shared/device'
import type { ModuleSkin } from '@shared/module'
import { Tooltip } from '@/components/ui/Tooltip'
import { ProfilesPage, primeProfilesShell } from '@/pages/ProfilesPage'
import { DeviceOrb } from '@/components/DeviceOrb'
import { DevicePopover } from '@/components/DevicePopover'
import {
  goHome,
  openDiagnosticsPage,
  openModulesPage,
  openSettingsCategory,
  openSettingsPage,
  openThemePage,
  selectDevice,
  useSession,
  type AppPage,
} from '@/store/sessionStore'
import {
  displayNameForDevice,
  HOME_SKIN_EVENT,
  pickWorkspaceModuleForDevice,
  readCachedSkinIndex,
  skinsForDevice,
  useModules,
  writeCachedSkinIndex,
} from '@/store/moduleStore'
import { supportsBackgroundOutput } from '@shared/live-output'
import { useGlobalSettings } from '@/store/globalSettingsStore'
import { setThemeMode, useTheme } from '@/store/themeStore'
import { toast } from '@/store/toast'

const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const FALLBACK_SKIN: ModuleSkin = { name: '默认', color: '#5b8def', img: TRANSPARENT_PIXEL, blurb: '' }

export function TopBar({ activePage }: { activePage?: AppPage }) {
  const session = useSession()
  const globalSettings = useGlobalSettings()
  const theme = useTheme()
  const modules = useModules()
  const page = activePage ?? session.page
  const dark = theme.resolved === 'dark'
  const themeToggleLabel = dark ? '切换到浅色模式' : '切换到深色模式'
  const themeLongPressTimer = useRef<number | null>(null)
  const themeLongPressClearTimer = useRef<number | null>(null)
  const themeLongPressHandled = useRef(false)
  const closeLabel = globalSettings.settings.closeBehavior === 'exit' ? '退出程序' : '关闭到托盘'
  const inWorkspace = page === 'workspace'

  // Full-screen 功能中心 (Win8-style start screen) — local shell state, closed by Esc / route change.
  const [funcCenterOpen, setFuncCenterOpen] = useState(false)
  const [funcCenterClosing, setFuncCenterClosing] = useState(false)
  const funcCenterTimer = useRef<number | null>(null)

  const closeFuncCenter = () => {
    setFuncCenterOpen(false)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setFuncCenterClosing(false)
      return
    }
    setFuncCenterClosing(true)
    if (funcCenterTimer.current) window.clearTimeout(funcCenterTimer.current)
    funcCenterTimer.current = window.setTimeout(() => {
      funcCenterTimer.current = null
      setFuncCenterClosing(false)
    }, 300)
  }
  const openFuncCenter = () => {
    if (funcCenterTimer.current) {
      window.clearTimeout(funcCenterTimer.current)
      funcCenterTimer.current = null
    }
    // Only one full-screen overlay at a time.
    setProfilesOpen(false)
    setProfilesClosing(false)
    setFuncCenterClosing(false)
    setFuncCenterOpen(true)
  }

  // My Profiles overlay (same layer pattern as 功能中心): sits above the current page,
  // so closing it returns to whatever was underneath (module workspace, settings, home…).
  const [profilesOpen, setProfilesOpen] = useState(false)
  const [profilesClosing, setProfilesClosing] = useState(false)
  const profilesTimer = useRef<number | null>(null)

  const openProfiles = () => {
    if (profilesTimer.current) {
      window.clearTimeout(profilesTimer.current)
      profilesTimer.current = null
    }
    setFuncCenterOpen(false)
    setFuncCenterClosing(false)
    setProfilesClosing(false)
    setProfilesOpen(true)
  }

  useEffect(() => {
    const off = api.app.onNavigate((target) => {
      switch (target) {
        case 'profiles':
          openProfiles()
          break
        case 'theme':
          openThemePage()
          break
        case 'settings':
          openSettingsPage()
          break
        case 'modules':
          openModulesPage()
          break
        case 'notifications':
          openSettingsCategory('notifications')
          break
        case 'about':
          openSettingsCategory('about')
          break
        case 'diagnostics':
          openDiagnosticsPage()
          break
        case 'home':
        default:
          goHome()
          break
      }
    })
    return off
    // Navigation handlers are stable store actions / local state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const closeProfiles = () => {
    setProfilesOpen(false)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setProfilesClosing(false)
      return
    }
    setProfilesClosing(true)
    if (profilesTimer.current) window.clearTimeout(profilesTimer.current)
    profilesTimer.current = window.setTimeout(() => {
      profilesTimer.current = null
      setProfilesClosing(false)
    }, 260)
  }

  // Device detail popover anchored to an orb.
  const [popover, setPopover] = useState<{ id: string; pinned: boolean } | null>(null)
  const hoverTimer = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  const pointerInPopover = useRef(false)
  const focusInPopover = useRef(false)
  const funcCenterRef = useRef<HTMLDivElement>(null)
  const trayRef = useRef<HTMLDivElement>(null)

  const devices = useMemo(
    () => (session.devices.length > 0 ? session.devices : session.device ? [session.device] : []),
    [session.devices, session.device],
  )
  const [skinState, setSkinState] = useState<Record<string, number>>({})

  // Keep the selected device island visible when the tray scrolls at narrow widths
  // (entering a workspace expands the selected orb; re-check after the width transition).
  useEffect(() => {
    if (!inWorkspace) return
    const reveal = () => {
      const tray = trayRef.current
      if (!tray) return
      const slot = tray.querySelector<HTMLElement>('.orb-slot.is-selected')
      if (!slot || tray.scrollWidth <= tray.clientWidth + 1) return
      const trayRect = tray.getBoundingClientRect()
      const slotRect = slot.getBoundingClientRect()
      const slotLeft = slotRect.left - trayRect.left + tray.scrollLeft
      const target = slotLeft - (tray.clientWidth - slotRect.width) / 2
      tray.scrollTo({ left: Math.max(0, Math.min(target, tray.scrollWidth - tray.clientWidth)) })
    }
    const raf = window.requestAnimationFrame(reveal)
    const timer = window.setTimeout(reveal, 620)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [inWorkspace, session.selectedDeviceId, devices.length])

  useEffect(() => {
    const onSkinChange = (event: Event): void => {
      const detail = (event as CustomEvent<{ deviceId?: unknown; skinIndex?: unknown }>).detail
      if (!detail || typeof detail.deviceId !== 'string' || typeof detail.skinIndex !== 'number') return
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

  const skinsByDevice = useMemo(() => {
    const map: Record<string, ModuleSkin> = {}
    for (const device of devices) {
      const owner = pickWorkspaceModuleForDevice(modules.modules, device)
      const resolved = skinsForDevice(owner, device)
      const skins = resolved.skins.length ? resolved.skins : [FALLBACK_SKIN]
      const rawIndex =
        skinState[device.id] ?? readCachedSkinIndex(device.id) ?? resolved.defaultSkinIndex ?? 0
      const index = Math.max(0, Math.min(skins.length - 1, rawIndex))
      map[device.id] = skins[index] ?? FALLBACK_SKIN
    }
    return map
  }, [devices, modules.modules, skinState])

  const popoverDevice: DeviceInfo | null = popover
    ? devices.find((item) => item.id === popover.id) ?? null
    : null
  const popoverAnchor: HTMLElement | null = popoverDevice
    ? document.querySelector<HTMLElement>(`[data-orb-id="${CSS.escape(popoverDevice.id)}"]`)
    : null
  const popoverModule = popoverDevice
    ? pickWorkspaceModuleForDevice(modules.modules, popoverDevice)
    : null

  const clearTimers = () => {
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const scheduleClose = () => {
    if (popover?.pinned || pointerInPopover.current || focusInPopover.current) return
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setPopover(null), 150)
  }

  useEffect(() => {
    if (!funcCenterOpen) return
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusables = (): HTMLElement[] => {
      const root = funcCenterRef.current
      if (!root) return []
      return [...root.querySelectorAll<HTMLElement>('button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      )
    }
    const raf = window.requestAnimationFrame(() => {
      const root = funcCenterRef.current
      if (root && !root.contains(document.activeElement)) (focusables()[0] ?? root).focus()
    })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeFuncCenter()
        return
      }
      if (event.key !== 'Tab') return
      const root = funcCenterRef.current
      if (!root) return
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
      if (previous && previous.isConnected) previous.focus()
    }
  }, [funcCenterOpen])

  // While a full-screen overlay is open: hide the page body underneath and make it inert,
  // keeping the top bar visible with the matching pill highlighted.
  const funcCenterVisible = funcCenterOpen || funcCenterClosing
  const profilesVisible = profilesOpen || profilesClosing
  const overlayOpen = funcCenterOpen || profilesOpen
  useEffect(() => {
    const frame = document.querySelector<HTMLElement>('.app-frame')
    const main = document.querySelector<HTMLElement>('.app-main')
    if (!frame || !main) return
    // During the exit animation the main content is revealed right away so the frosted
    // overlay fades off it (like win8 start screen closing).
    frame.classList.toggle('has-func-center', overlayOpen)
    if (overlayOpen) {
      main.setAttribute('aria-hidden', 'true')
      main.inert = true
    } else {
      main.removeAttribute('aria-hidden')
      main.inert = false
    }
    return () => {
      frame.classList.remove('has-func-center')
      main.removeAttribute('aria-hidden')
      main.inert = false
    }
  }, [overlayOpen])

  // Close overlays / popover when navigation changes page.
  useEffect(() => {
    if (funcCenterTimer.current) {
      window.clearTimeout(funcCenterTimer.current)
      funcCenterTimer.current = null
    }
    if (profilesTimer.current) {
      window.clearTimeout(profilesTimer.current)
      profilesTimer.current = null
    }
    setFuncCenterOpen(false)
    setFuncCenterClosing(false)
    setProfilesOpen(false)
    setProfilesClosing(false)
    setPopover(null)
  }, [page])

  useEffect(() => () => clearTimers(), [])

  useEffect(
    () => () => {
      if (themeLongPressTimer.current) {
        window.clearTimeout(themeLongPressTimer.current)
        themeLongPressTimer.current = null
      }
      if (themeLongPressClearTimer.current) {
        window.clearTimeout(themeLongPressClearTimer.current)
        themeLongPressClearTimer.current = null
      }
    },
    [],
  )

  const cancelThemeLongPress = () => {
    if (themeLongPressTimer.current) {
      window.clearTimeout(themeLongPressTimer.current)
      themeLongPressTimer.current = null
    }
  }

  const handleThemePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    themeLongPressHandled.current = false
    cancelThemeLongPress()
    themeLongPressTimer.current = window.setTimeout(() => {
      themeLongPressTimer.current = null
      themeLongPressHandled.current = true
      openThemePage()
    }, 500)
  }

  const handleThemePointerEnd = () => {
    cancelThemeLongPress()
    if (!themeLongPressHandled.current) return
    if (themeLongPressClearTimer.current) {
      window.clearTimeout(themeLongPressClearTimer.current)
    }
    themeLongPressClearTimer.current = window.setTimeout(() => {
      themeLongPressClearTimer.current = null
      themeLongPressHandled.current = false
    }, 150)
  }

  const handleThemeClick = () => {
    if (themeLongPressHandled.current) {
      themeLongPressHandled.current = false
      return
    }
    const next = dark ? 'light' : 'dark'
    setThemeMode(next)
    toast(next === 'dark' ? '已切换为深色外观' : '已切换为浅色外观', 'success')
  }

  // Warm the 我的配置 shell cache shortly after startup so the first open is fully painted
  // (device cards included) instead of flashing an empty page while profiles.get() runs.
  useEffect(() => {
    if (!session.ready) return
    const timer = window.setTimeout(() => primeProfilesShell(), 600)
    return () => window.clearTimeout(timer)
  }, [session.ready])

  // Close the popover on an outside click or Esc; pin keeps it open until such a click.
  useEffect(() => {
    if (!popover) {
      pointerInPopover.current = false
      focusInPopover.current = false
      return
    }
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target) return
      if (target.closest('.device-popover') || target.closest('[data-orb-id]')) return
      setPopover(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopover(null)
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      pointerInPopover.current = false
      focusInPopover.current = false
    }
  }, [popover])

  // Close popover when device list changes and its subject disappears.
  useEffect(() => {
    if (popover && !devices.some((item) => item.id === popover.id)) setPopover(null)
  }, [devices, popover])

  const handleOrbHover = (device: DeviceInfo) => {
    clearTimers()
    if (popover?.pinned) return
    hoverTimer.current = window.setTimeout(
      () => setPopover({ id: device.id, pinned: false }),
      110,
    )
  }

  const handleOrbLeave = () => {
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current)
      hoverTimer.current = null
    }
    scheduleClose()
  }

  const handleOrbSelect = (device: DeviceInfo) => {
    const isCurrent = device.id === session.selectedDeviceId
    if (isCurrent) {
      // Toggle pin / unpin detail
      if (popover?.id === device.id && popover.pinned) setPopover(null)
      else setPopover({ id: device.id, pinned: true })
      return
    }
    setPopover(null)
    selectDevice(device.id)
    if (!inWorkspace) setPopover({ id: device.id, pinned: false })
  }

  return (
    <header className="topbar">
      <div className="topbar__group">
        <div className="pill-group pill-group--nav">
          <Tooltip content="返回设备主页" side="bottom">
            <button
              className={`brand-inline${page === 'home' ? ' is-active' : ''}`}
              type="button"
              onClick={() => goHome()}
              aria-label="2IN HUB · 返回设备主页"
            >
              <img src="./assets/brand/brand-2inhub-pill.png" alt="2IN HUB" draggable={false} />
            </button>
          </Tooltip>
          <span className="nav-sep" aria-hidden="true" />
          <Tooltip content="我的配置 · 按型号保存多套配置，绑定应用自动切换" side="bottom">
            <button
              className={`pill-link${profilesOpen ? ' is-active' : ''}`}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={profilesOpen}
              aria-controls="profilesOverlay"
              onClick={() => (profilesOpen ? closeProfiles() : openProfiles())}
            >
              <Gamepad2 size={15} strokeWidth={1.9} />
              我的配置
            </button>
          </Tooltip>
          <button
            className={`pill-link${funcCenterOpen ? ' is-active' : ''}`}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={funcCenterOpen}
            aria-controls="funcCenterPage"
            onClick={() => (funcCenterOpen ? closeFuncCenter() : openFuncCenter())}
          >
            <LayoutGrid size={15} strokeWidth={1.9} />
            功能中心
          </button>
        </div>
      </div>

      <div
        ref={trayRef}
        className="orb-tray"
        role="group"
        aria-label="设备切换"
        data-tray-mode={inWorkspace ? 'workspace' : 'home'}
      >
        <span className="sr-only">设备切换</span>
        {devices.map((device) => {
          const selected = device.id === session.selectedDeviceId
          return (
            <DeviceOrb
              key={device.id}
              device={device}
              displayName={displayNameForDevice(device, skinsByDevice[device.id])}
              selected={selected}
              island={inWorkspace && selected}
              expanded={popover?.id === device.id}
              onSelect={() => handleOrbSelect(device)}
              onHover={() => handleOrbHover(device)}
              onHoverEnd={handleOrbLeave}
            />
          )
        })}
      </div>

      <div className="topbar__group topbar__group--right">
        <div className="pill-group">
          <Tooltip content="模块配置" side="bottom">
            <button
              className={`icon-btn${page === 'modules' ? ' is-active' : ''}`}
              type="button"
              aria-label="模块配置"
              aria-pressed={page === 'modules'}
              onClick={() => openModulesPage()}
            >
              <Package size={18} strokeWidth={1.9} />
            </button>
          </Tooltip>
          <Tooltip content={`${themeToggleLabel}（长按打开主题与外观）`} side="bottom">
            <button
              className="icon-btn"
              type="button"
              aria-label={themeToggleLabel}
              aria-pressed={dark}
              data-theme-toggle="true"
              onPointerDown={handleThemePointerDown}
              onPointerUp={handleThemePointerEnd}
              onPointerLeave={handleThemePointerEnd}
              onPointerCancel={handleThemePointerEnd}
              onClick={handleThemeClick}
            >
              {dark ? <Sun size={18} strokeWidth={1.9} /> : <Moon size={18} strokeWidth={1.9} />}
            </button>
          </Tooltip>
          <Tooltip content="全局设置" side="bottom">
            <button
              className={`icon-btn${page === 'settings' ? ' is-active' : ''}`}
              type="button"
              aria-label="全局设置"
              aria-pressed={page === 'settings'}
              onClick={() => openSettingsPage()}
            >
              <Settings size={18} strokeWidth={1.9} />
            </button>
          </Tooltip>
        </div>

        <div className="window-controls">
          <Tooltip content="最小化" side="bottom">
            <button
              className="window-btn"
              type="button"
              aria-label="最小化"
              onClick={() => api.window.minimize()}
            >
              <Minus size={17} strokeWidth={2} />
            </button>
          </Tooltip>
          <Tooltip content="最大化 / 还原" side="bottom">
            <button
              className="window-btn"
              type="button"
              aria-label="最大化 / 还原"
              onClick={() => api.window.toggleMaximize()}
            >
              <Square size={13} strokeWidth={2} />
            </button>
          </Tooltip>
          <Tooltip content={closeLabel} side="bottom">
            <button
              className="window-btn window-btn--close"
              type="button"
              aria-label={closeLabel}
              onClick={() => api.window.close()}
            >
              <X size={17} strokeWidth={2} />
            </button>
          </Tooltip>
        </div>
      </div>

      {popoverDevice ? (
        <DevicePopover
          device={popoverDevice}
          skin={skinsByDevice[popoverDevice.id] ?? null}
          anchor={popoverAnchor}
          pinned={Boolean(popover?.pinned)}
          backgroundOutputSupported={supportsBackgroundOutput(popoverModule)}
          onPointerEnter={() => {
            pointerInPopover.current = true
            clearTimers()
          }}
          onPointerLeave={() => {
            pointerInPopover.current = false
            scheduleClose()
          }}
          onFocusEnter={() => {
            focusInPopover.current = true
            clearTimers()
          }}
          onFocusLeave={() => {
            focusInPopover.current = false
            scheduleClose()
          }}
        />
      ) : null}

      {funcCenterVisible
        ? createPortal(
        (<div
          ref={funcCenterRef}
          id="funcCenterPage"
          tabIndex={-1}
          className={`func-center-page${funcCenterClosing ? ' is-closing' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label="功能中心"
        >
          <div className="func-center-page__inner">
            <header className="func-center-page__head">
              <button
                type="button"
                className="page-back-btn"
                aria-label="返回"
                onClick={() => closeFuncCenter()}
              >
                <ArrowLeft size={18} strokeWidth={2} />
              </button>
              <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                <h2 className="func-center-page__title">功能中心</h2>
                <p className="func-center-page__sub">选择要打开的功能模块</p>
              </div>
            </header>
            <div className="func-center-page__tiles" role="list">
              <button
                type="button"
                className="func-tile"
                role="listitem"
                onClick={() => {
                  closeFuncCenter()
                  openDiagnosticsPage()
                }}
              >
                <span className="func-tile__icon">
                  <Stethoscope size={20} strokeWidth={1.85} />
                </span>
                <span className="func-tile__title">设备诊断</span>
                <span className="func-tile__desc">检查连接与 HID 通信状态</span>
              </button>
            </div>
          </div>
        </div>),
        document.body
      )
        : null}

      {profilesVisible
        ? createPortal(
            <ProfilesPage onClose={closeProfiles} closing={profilesClosing} />,
            document.body,
          )
        : null}
    </header>
  )
}
