import { useEffect, useRef, useState } from 'react'
import { Keyboard, Layers, Lightbulb, Settings } from 'lucide-react'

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

type PagePhase = 'idle' | 'leaving' | 'entering'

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
      if (phaseRef.current === 'leaving') {
        clearTimers()
        startEnter()
      }
      return
    }
    clearTimers()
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
    <div className="workspace ks99-root">
      <div className="ws-body">
        <div
          key={displaySection}
          className={`ws-page${
            pagePhase === 'leaving'
              ? ' ws-page--leaving'
              : pagePhase === 'entering'
                ? ' ws-page--entering'
                : ''
          }`}
        >
          {displaySection === 'lighting' && <LightingPage />}
          {displaySection === 'remap' && <RemapPage />}
          {displaySection === 'macro' && <MacroPage />}
          {displaySection === 'settings' && <SettingsPage />}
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
