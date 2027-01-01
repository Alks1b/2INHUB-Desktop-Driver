import { useEffect, useRef, useState } from 'react'
import { Activity, Keyboard, Layers, Lightbulb, Settings } from 'lucide-react'

import { setWorkspaceSection, useSession, type WorkspaceSection } from '@/store/sessionStore'

import { AdvancedPage } from './AdvancedPage'
import { LightingPage } from './LightingPage'
import { MacroPage } from './MacroPage'
import { RemapPage } from './RemapPage'
import { SettingsPage } from './SettingsPage'

const SECTIONS = [
  { id: 'lighting', label: '灯光配置', icon: Lightbulb },
  { id: 'remap', label: '按键指派', icon: Keyboard },
  { id: 'advanced', label: '高级键', icon: Activity },
  { id: 'macro', label: '宏编辑', icon: Layers },
  { id: 'settings', label: '键盘设置', icon: Settings },
] as const

// 分区切换驱动底部编辑卡与 preview 区的出入场；普通页面之间键盘预览区保持不动。
// 缩放过渡页（键盘设置）统一遵循同一套逻辑：
//   切入：旧页下方卡片先切出 → 键盘预览缩放动画完成 → 新页下方卡片再出现
//   切出：键盘设置页下方卡片先切出 → 键盘缩小缩放完成 → 目标页入场
const PAGE_LEAVE_MS = 90
const PAGE_ENTER_MS = 420
// Keep in sync with .ws-page--settings-out transition in workspace.css.
const SETTINGS_OUT_MS = 380
// Safety net in case a zoom-page callback is missed (slow/late layer loading).
const ZOOM_FALLBACK_MS = 3200

type PagePhase = 'idle' | 'leaving' | 'zooming' | 'settings-out' | 'entering'

export function KeyboardWorkspace() {
  const session = useSession()
  const section = session.workspaceSection
  const [displaySection, setDisplaySection] = useState<WorkspaceSection>(section)
  const [pagePhase, setPagePhase] = useState<PagePhase>('idle')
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

  function showSection(next: WorkspaceSection) {
    displayedSectionRef.current = next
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
    const displayed = displayedSectionRef.current
    if (next === displayed) {
      // 用户在切出动画期间又点回当前页：让卡片与边栏重新淡入。
      clearTimers()
      startEnter()
      return
    }
    clearTimers()
    if (displayed === 'settings') {
      // 键盘设置 → 其他页：卡片先切出，再把预览从 724px 平滑放大回共用 924px。
      startSettingsZoomOut()
      return
    }
    showSection(next)
    if (next === 'settings') startZoomIn()
    else startEnter()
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
    showSection(next)
    startEnter()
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
      // 缩放途中又切走：设置页直接切到目标页。
      const next = pendingSectionRef.current
      showSection(next)
      if (next === 'settings') startZoomIn()
      else startEnter()
      return
    }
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
    if (phase === 'settings-out') {
      // Timer reads pendingSectionRef when the leave zoom finishes.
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
        showSection(section)
        if (section === 'settings') startZoomIn()
        else startEnter()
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
                : pagePhase === 'zooming'
                  ? ' ws-page--zooming'
                  : pagePhase === 'entering'
                    ? ' ws-page--entering'
                    : ''
          }`}
        >
          {displaySection === 'lighting' && <LightingPage />}
          {displaySection === 'remap' && <RemapPage />}
          {displaySection === 'advanced' && <AdvancedPage />}
          {displaySection === 'macro' && <MacroPage />}
          {displaySection === 'settings' && (
            <SettingsPage onZoomInEnd={handleZoomInEnd} />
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
