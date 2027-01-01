import { useEffect, useRef, useState } from 'react'
import { Keyboard, Layers, Lightbulb, Settings } from 'lucide-react'

import { catalogFor } from '@/data/catalog'
import { setWorkspaceSection, useSession, type WorkspaceSection } from '@/store/sessionStore'

import { LightingPage } from './LightingPage'
import { MacroPage } from './MacroPage'
import { RemapPage } from './RemapPage'
import { SettingsPage } from './SettingsPage'

const SECTIONS = [
  { id: 'lighting', label: '灯光配置', icon: Lightbulb },
  { id: 'remap', label: '按键指派', icon: Keyboard },
  { id: 'macro', label: '宏编辑', icon: Layers },
  { id: 'settings', label: '键盘设置', icon: Settings },
] as const

// 分区切换驱动底部编辑卡与预览侧栏的出入场；键盘预览区保持不动。
const PAGE_LEAVE_MS = 90
const PAGE_ENTER_MS = 420
// Keep in sync with .ws-page--settings-out transition in workspace.css.
const SETTINGS_OUT_MS = 380
// Safety net if the preview-settle callback is missed; mirrors the preview wait.
const SETTINGS_ZOOM_FALLBACK_MS = 3200

type PagePhase = 'idle' | 'leaving' | 'settings-out' | 'zooming' | 'entering'

export function KeyboardWorkspace() {
  const session = useSession()
  const section = session.workspaceSection
  const catalog = catalogFor(session.modelKey)
  // Board fill region inside .kb is fixed (94.02% x 86.44% of the frame); the frame
  // aspect is derived so the board matches the model's on-board unit proportions.
  const previewAspect = ((catalog.layoutWidth / catalog.layoutHeight) * (86.44 / 94.02)).toFixed(6)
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
    later(PAGE_ENTER_MS, () => {
      if (phaseRef.current !== 'entering') return
      if (pendingSectionRef.current !== displayedSectionRef.current) {
        clearTimers()
        beginLeave()
        return
      }
      setPhase('idle')
    })
  }

  function beginLeave() {
    setPhase('leaving')
    later(PAGE_LEAVE_MS, () => {
      if (phaseRef.current !== 'leaving') return
      const next = pendingSectionRef.current
      if (next === displayedSectionRef.current) {
        clearTimers()
        startEnter()
        return
      }
      clearTimers()
      // Zoom-out needs the settings page to remain mounted for its exit transition.
      if (displayedSectionRef.current === 'settings') {
        startSettingsZoomOut()
        return
      }
      if (next === 'settings') {
        showSection(next)
        startSettingsZoomIn()
        return
      }
      showSection(next)
      startEnter()
    })
  }

  // Enter settings like the original workspace: settle the smaller keyboard, then reveal the bottom card and battery together.
  function startSettingsZoomIn() {
    setPhase('zooming')
    later(SETTINGS_ZOOM_FALLBACK_MS, finishSettingsZoomIn)
  }

  function finishSettingsZoomIn() {
    if (phaseRef.current !== 'zooming') return
    clearTimers()
    const next = pendingSectionRef.current
    if (next !== displayedSectionRef.current) {
      showSection(next)
      startEnter()
      return
    }
    startEnter()
  }

  function startSettingsZoomOut() {
    setPhase('settings-out')
    later(SETTINGS_OUT_MS, () => {
      if (phaseRef.current !== 'settings-out') return
      clearTimers()
      const next = pendingSectionRef.current
      if (next === displayedSectionRef.current) {
        // Returning to the still-mounted settings page: restore only the card visibility.
        startEnter()
        return
      }
      showSection(next)
      startEnter()
    })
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
    if (section === displayedSectionRef.current) {
      if (phaseRef.current === 'leaving' || phaseRef.current === 'settings-out') {
        clearTimers()
        startEnter()
      }
      return
    }
    clearTimers()
    if (phaseRef.current === 'zooming') {
      finishSettingsZoomIn()
      return
    }
    beginLeave()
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
    <div className="workspace model-root" style={{ '--model-preview-aspect': previewAspect } as React.CSSProperties}>
      <div className="ws-body">
        <div
          key={displaySection}
          className={`ws-page${
            pagePhase === 'leaving' || pagePhase === 'settings-out' || pagePhase === 'zooming'
              ? pagePhase === 'leaving' ? ' ws-page--leaving' : pagePhase === 'zooming' ? ' ws-page--zooming' : ' ws-page--settings-out'
              : pagePhase === 'entering'
                ? ' ws-page--entering'
                : ''
          }`}
        >
          {displaySection === 'lighting' && <LightingPage />}
          {displaySection === 'remap' && <RemapPage />}
          {displaySection === 'macro' && <MacroPage />}
          {displaySection === 'settings' && <SettingsPage onZoomInEnd={finishSettingsZoomIn} />}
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
