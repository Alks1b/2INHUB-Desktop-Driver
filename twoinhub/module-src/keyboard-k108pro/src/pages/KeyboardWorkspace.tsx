import { useEffect, useRef, useState } from 'react'
import { Keyboard, Layers, Lightbulb, MonitorPlay, Settings } from 'lucide-react'

import { setWorkspaceSection, useSession, type WorkspaceSection } from '@/store/sessionStore'

import { LightingPage } from './LightingPage'
import { MacroPage } from './MacroPage'
import { RemapPage } from './RemapPage'
import { ScreenPage } from './ScreenPage'
import { SettingsPage } from './SettingsPage'

const SECTIONS = [
  { id: 'lighting', label: '灯光配置', icon: Lightbulb },
  { id: 'remap', label: '按键指派', icon: Keyboard },
  { id: 'macro', label: '宏编辑', icon: Layers },
  { id: 'screen', label: '屏幕动画', icon: MonitorPlay },
  { id: 'settings', label: '键盘设置', icon: Settings },
] as const

// 分区切换驱动底部编辑卡与 preview 区的出入场；普通页面之间键盘预览区保持不动。
// 缩放过渡页（屏幕动画 / 键盘设置）统一遵循同一套逻辑：
//   切入：旧页下方卡片先切出 → 键盘预览缩放动画完成 → 新页下方卡片再出现
//   切出：屏幕动画页下方卡片先切出 → 键盘缩小缩放完成 → 目标页按各自方式进入
// 键盘设置页另按来源区分两套预览缩放动画（屏幕动画 / 其他页面）。
const PAGE_LEAVE_MS = 90
const PAGE_ENTER_MS = 420
// Keep in sync with .ws-page--settings-out / --settings-to-screen transitions in settings.css.
const SETTINGS_OUT_MS = 380
const SETTINGS_TO_SCREEN_MS = 580
// Safety net in case a zoom-page callback is missed (slow/late layer loading).
const ZOOM_FALLBACK_MS = 3200

type PagePhase =
  | 'idle'
  | 'leaving'
  | 'zooming'
  | 'zooming-out'
  | 'settings-out'
  | 'settings-to-screen'
  | 'entering'

export function KeyboardWorkspace() {
  const session = useSession()
  const section = session.workspaceSection
  const [displaySection, setDisplaySection] = useState<WorkspaceSection>(section)
  const [pagePhase, setPagePhase] = useState<PagePhase>('idle')
  const [settingsEnterFrom, setSettingsEnterFrom] = useState<'screen' | 'page'>('page')
  const [screenStartFocused, setScreenStartFocused] = useState(false)
  const pendingSectionRef = useRef<WorkspaceSection>(section)
  const displayedSectionRef = useRef<WorkspaceSection>(section)
  const phaseRef = useRef<PagePhase>('idle')
  const timersRef = useRef<number[]>([])

  const activeSectionIndex = Math.max(
    0,
    SECTIONS.findIndex((item) => item.id === section),
  )

  function setPhase(phase: PagePhase) {
    phaseRef.current = phase
    setPagePhase(phase)
  }

  function clearTimers() {
    for (const timer of timersRef.current) window.clearTimeout(timer)
    timersRef.current = []
  }

  function later(ms: number, run: () => void) {
    const timer = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== timer)
      run()
    }, ms)
    timersRef.current.push(timer)
    return timer
  }

  function showSection(
    next: WorkspaceSection,
    from: WorkspaceSection | 'page',
    options?: { screenFocused?: boolean },
  ) {
    displayedSectionRef.current = next
    if (next === 'settings') setSettingsEnterFrom(from === 'screen' ? 'screen' : 'page')
    if (next === 'screen') setScreenStartFocused(Boolean(options?.screenFocused))
    setDisplaySection(next)
  }

  function startEnter() {
    setPhase('entering')
    later(PAGE_ENTER_MS, finishEnter)
  }

  function finishEnter() {
    if (phaseRef.current !== 'entering') return
    if (pendingSectionRef.current !== displayedSectionRef.current) {
      clearTimers()
      beginLeave()
      return
    }
    setPhase('idle')
  }

  function beginLeave() {
    setPhase('leaving')
    later(PAGE_LEAVE_MS, afterLeave)
  }

  function afterLeave() {
    if (phaseRef.current !== 'leaving') return
    const next = pendingSectionRef.current
    if (next === displayedSectionRef.current) {
      // 用户在切出动画期间又点回当前页：让卡片与边栏重新淡入。
      clearTimers()
      startEnter()
      return
    }
    clearTimers()
    const displayed = displayedSectionRef.current
    if (displayed === 'screen') {
      if (next === 'settings') {
        // 屏幕动画 → 键盘设置：不做“先缩回普通尺寸再缩放”的两段式过渡。
        // 直接把设置页预览挂到屏幕聚焦视角的起始状态，用一段连续缩放落到设置尺寸。
        showSection(next, 'screen')
        startZoomIn()
        return
      }
      // 屏幕页 → 其他页：下方卡片/边栏先切出，再开始键盘缩回。
      startZoomOut()
      return
    }
    if (displayed === 'settings') {
      if (next === 'screen') {
        // 键盘设置 → 屏幕动画：一段式连续聚焦，直接把设置预览放大到屏幕聚焦视角，
        // 完成后无跳变地挂载已在聚焦视角的屏幕页。
        startSettingsToScreen()
        return
      }
      // 键盘设置 → 其他页：卡片先切出，再把预览从 760px 平滑放大回共用 924px。
      startSettingsZoomOut()
      return
    }
    showSection(next, displayed)
    if (next === 'screen' || next === 'settings') startZoomIn()
    else startEnter()
  }

  function startSettingsToScreen() {
    setPhase('settings-to-screen')
    later(SETTINGS_TO_SCREEN_MS, afterSettingsToScreen)
  }

  function afterSettingsToScreen() {
    if (phaseRef.current !== 'settings-to-screen') return
    clearTimers()
    const next = pendingSectionRef.current
    const displayed = displayedSectionRef.current
    if (next === displayed) {
      // 聚焦途中又点回键盘设置：恢复卡片显示并缩回设置预览。
      startEnter()
      return
    }
    if (next !== 'screen') {
      showSection(next, displayed)
      startEnter()
      return
    }
    showSection('screen', displayed, { screenFocused: true })
    startZoomIn()
  }

  function startSettingsZoomOut() {
    setPhase('settings-out')
    later(SETTINGS_OUT_MS, afterSettingsZoomOut)
  }

  function afterSettingsZoomOut() {
    if (phaseRef.current !== 'settings-out') return
    clearTimers()
    const next = pendingSectionRef.current
    const displayed = displayedSectionRef.current
    if (next === displayed) {
      // 离场途中又点回键盘设置：恢复卡片显示即可。
      startEnter()
      return
    }
    showSection(next, displayed)
    if (next === 'screen') startZoomIn()
    else startEnter()
  }

  function startZoomIn() {
    setPhase('zooming')
    later(ZOOM_FALLBACK_MS, handleZoomInEnd)
  }

  function handleZoomInEnd() {
    if (phaseRef.current !== 'zooming') return
    clearTimers()
    const displayed = displayedSectionRef.current
    if (pendingSectionRef.current !== displayed) {
      // 缩放途中又切走：屏幕动画页缩回；设置页直接切到目标页。
      if (displayed === 'screen') {
        startZoomOut()
        return
      }
      const next = pendingSectionRef.current
      showSection(next, displayed)
      if (next === 'screen' || next === 'settings') startZoomIn()
      else startEnter()
      return
    }
    startEnter()
  }

  function startZoomOut() {
    setPhase('zooming-out')
    later(ZOOM_FALLBACK_MS, onScreenZoomOutEnd)
  }

  function onScreenZoomOutEnd() {
    if (phaseRef.current !== 'zooming-out') return
    clearTimers()
    const next = pendingSectionRef.current
    if (next === 'screen') {
      // 缩回途中又点回屏幕动画：重新放大。
      startZoomIn()
      return
    }
    const from = displayedSectionRef.current
    if (next === 'settings') {
      // 这里是屏幕页已经在做缩回（例如中途打断聚焦），缩回结束是普通 924px，
      // 因此设置页从共用尺寸的入场动画接手，而不是从聚焦视角开始。
      showSection(next, 'page')
      startZoomIn()
      return
    }
    showSection(next, from)
    startEnter()
  }

  useEffect(() => {
    pendingSectionRef.current = section
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion) {
      clearTimers()
      displayedSectionRef.current = section
      setDisplaySection(section)
      setPhase('idle')
      return
    }
    const phase = phaseRef.current
    if (phase === 'idle') {
      if (section === displayedSectionRef.current) return
      clearTimers()
      beginLeave()
      return
    }
    if (phase === 'leaving') {
      // Timer reads pendingSectionRef when the card/bar exit finishes.
      return
    }
    if (phase === 'settings-out' || phase === 'settings-to-screen') {
      // Timer reads pendingSectionRef when the leave/handoff zoom finishes.
      return
    }
    if (phase === 'entering') {
      if (section === displayedSectionRef.current) return
      clearTimers()
      beginLeave()
      return
    }
    if (phase === 'zooming') {
      const displayed = displayedSectionRef.current
      if (section !== displayed) {
        clearTimers()
        if (displayed === 'screen') {
          startZoomOut()
          return
        }
        showSection(section, displayed)
        if (section === 'screen' || section === 'settings') startZoomIn()
        else startEnter()
      }
      return
    }
    if (phase === 'zooming-out') {
      if (section === 'screen') {
        clearTimers()
        startZoomIn()
      }
      return
    }
  }, [section])

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) window.clearTimeout(timer)
      timersRef.current = []
    }
  }, [])

  // Allow pages to navigate between workspace sections via a custom event.
  useEffect(() => {
    const onGoto = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail
      if (SECTIONS.some((item) => item.id === detail)) {
        setWorkspaceSection(detail as WorkspaceSection)
      }
    }
    window.addEventListener('twoinhub:goto-section', onGoto)
    return () => window.removeEventListener('twoinhub:goto-section', onGoto)
  }, [])

  return (
    <div className="workspace">
      <div className="ws-body">
        <div
          key={displaySection}
          className={`ws-page${
            pagePhase === 'leaving'
              ? ' ws-page--leaving'
              : pagePhase === 'settings-out'
                ? ' ws-page--settings-out'
                : pagePhase === 'settings-to-screen'
                  ? ' ws-page--settings-to-screen'
                  : pagePhase === 'zooming'
                    ? ' ws-page--zooming'
                    : pagePhase === 'zooming-out'
                      ? ' ws-page--zooming-out'
                      : pagePhase === 'entering'
                        ? ' ws-page--entering'
                        : ''
          }`}
        >
          {displaySection === 'lighting' && <LightingPage />}
          {displaySection === 'remap' && <RemapPage />}
          {displaySection === 'macro' && <MacroPage />}
          {displaySection === 'screen' && (
            <ScreenPage
              leaving={pagePhase === 'zooming-out'}
              startFocused={screenStartFocused}
              onZoomInEnd={handleZoomInEnd}
              onZoomOutEnd={onScreenZoomOutEnd}
            />
          )}
          {displaySection === 'settings' && (
            <SettingsPage enterFrom={settingsEnterFrom} onZoomInEnd={handleZoomInEnd} />
          )}
        </div>
      </div>

      <footer className="ws-bottom">
        <nav
          className="ws-bottom__nav"
          aria-label="配置分区"
          style={{ '--ws-active-index': activeSectionIndex } as React.CSSProperties}
        >
          <span className="ws-bottom__thumb" aria-hidden="true" />
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`ws-tab${section === id ? ' is-active' : ''}`}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => setWorkspaceSection(id)}
            >
              <Icon size={15} strokeWidth={2} />
              {label}
            </button>
          ))}
        </nav>
      </footer>
    </div>
  )
}
