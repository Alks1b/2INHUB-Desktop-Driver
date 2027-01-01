import { useEffect, useRef, useState } from 'react'

import { CrossfadeWallpaper } from '@/components/CrossfadeWallpaper'
import { ModuleWorkspace } from '@/components/ModuleWorkspace'
import { RiskNoticeModal } from '@/components/RiskNoticeModal'
import {
  SettingsCenterNav,
  navTabForSettingsCategory,
  type SettingsCenterNavTab,
  type SettingsCenterTab,
} from '@/components/SettingsCenterNav'
import { ToastViewport } from '@/components/ToastViewport'
import { TooltipProvider } from '@/components/ui/Tooltip'
import { TopBar } from '@/components/TopBar'
import { DiagnosticsPage } from '@/pages/DiagnosticsPage'
import { HomePage } from '@/pages/HomePage'
import { ModulesPage } from '@/pages/ModulesPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { ThemePage } from '@/pages/ThemePage'
import { initGlobalSettings } from '@/store/globalSettingsStore'
import { initModules } from '@/store/moduleStore'
import { initSession, useSession, type AppPage } from '@/store/sessionStore'
import { getActiveWallpaper, initTheme, useTheme } from '@/store/themeStore'

const PAGE_COVER_MS = 240
const PAGE_REVEAL_MS = 460
const CENTER_LEAVE_MS = 90
const CENTER_ENTER_MS = 420

type PageTransitionPhase = 'idle' | 'cover' | 'reveal'
type PageTransitionDirection = 'forward' | 'back'
type CenterPhase = 'idle' | 'leaving' | 'entering'

function isSettingsCenterPage(page: AppPage): page is SettingsCenterTab {
  return page === 'settings' || page === 'theme' || page === 'modules'
}

/** Module stylesheets are <link> elements toggled with `disabled`; re-enabling one is applied
 *  asynchronously by Chromium, so the first frame after mounting can still be unstyled (the
 *  keyboard preview flashes at full width for one frame). Keep the frosted curtain fully closed
 *  until the module root actually carries its layout styles. */
function waitForModulePageStyled(page: AppPage, maxMs = 500): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now()
    const rootSelector = page === 'diagnostics' ? '.diagnostics-page-host .diag-panel' : '.workspace-root .workspace'
    const ready = () => {
      const root = document.querySelector<HTMLElement>(rootSelector)
      if (!root) return false
      const styles = window.getComputedStyle(root)
      if (styles.display !== 'flex' || styles.maxWidth !== '1300px') return false
      if (page === 'diagnostics') return true
      // The module stylesheet also carries the `.kb` geometry (`aspect-ratio` / capped width).
      // Until that Sheet applies, `.workspace` can already look right while the keyboard
      // preview is still an unstyled full-width block, so require the framed preview too.
      const kb = root.querySelector<HTMLElement>('.kb')
      if (!kb) return false
      const kbStyles = window.getComputedStyle(kb)
      return kbStyles.aspectRatio !== 'auto' && kb.getBoundingClientRect().width <= window.innerWidth * 0.9
    }
    const tick = () => {
      if (ready() || performance.now() - start > maxMs) {
        window.requestAnimationFrame(() => resolve())
        return
      }
      window.requestAnimationFrame(tick)
    }
    window.requestAnimationFrame(tick)
  })
}

export default function App() {
  const session = useSession()
  const theme = useTheme()
  const [displayedPage, setDisplayedPage] = useState(session.page)
  const [pagePhase, setPagePhase] = useState<PageTransitionPhase>('idle')
  const [pageDirection, setPageDirection] = useState<PageTransitionDirection>('forward')
  const [centerPhase, setCenterPhase] = useState<CenterPhase>('idle')
  const displayedPageRef = useRef(session.page)
  const phaseRef = useRef<PageTransitionPhase>('idle')
  const centerPhaseRef = useRef<CenterPhase>('idle')
  const timersRef = useRef<number[]>([])
  const centerTimersRef = useRef<number[]>([])
  const transitionSeqRef = useRef(0)

  useEffect(() => {
    initSession()
    initModules()
    initTheme()
    initGlobalSettings()
  }, [])

  useEffect(() => {
    const target = session.page
    const displayed = displayedPageRef.current

    function clearCenterTimers() {
      for (const timer of centerTimersRef.current) window.clearTimeout(timer)
      centerTimersRef.current = []
    }

    function setCenterState(next: CenterPhase) {
      centerPhaseRef.current = next
      setCenterPhase(next)
    }

    function startCenterEnter() {
      setCenterState('entering')
      const enterTimer = window.setTimeout(() => {
        centerTimersRef.current = centerTimersRef.current.filter((item) => item !== enterTimer)
        if (centerPhaseRef.current !== 'entering') return
        setCenterState('idle')
      }, CENTER_ENTER_MS)
      centerTimersRef.current.push(enterTimer)
    }

    if (target === displayed) {
      // Clicking back to the current tab during the 90ms leave should bring it back.
      if (centerPhaseRef.current === 'leaving') {
        clearCenterTimers()
        startCenterEnter()
      }
      return
    }

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reduceMotion || phaseRef.current !== 'idle') {
      clearCenterTimers()
      setCenterState('idle')
      for (const timer of timersRef.current) window.clearTimeout(timer)
      timersRef.current = []
      displayedPageRef.current = target
      setDisplayedPage(target)
      phaseRef.current = 'idle'
      setPagePhase('idle')
      return
    }

    if (isSettingsCenterPage(displayed) && isSettingsCenterPage(target)) {
      // Bottom-nav tabs stay mounted and slide their thumb while the upper card swaps.
      clearCenterTimers()
      setCenterState('leaving')
      const leaveTimer = window.setTimeout(() => {
        centerTimersRef.current = centerTimersRef.current.filter((item) => item !== leaveTimer)
        if (centerPhaseRef.current !== 'leaving') return
        displayedPageRef.current = target
        setDisplayedPage(target)
        startCenterEnter()
      }, CENTER_LEAVE_MS)
      centerTimersRef.current.push(leaveTimer)
      return
    }

    clearCenterTimers()
    setCenterState('idle')

    const from = displayed
    const to = target
    // Entering workspace/theme goes forward; returning home or leaving theme goes back.
    const forward = from !== 'theme' && to !== 'home'

    setPageDirection(forward ? 'forward' : 'back')
    phaseRef.current = 'cover'
    setPagePhase('cover')
    const seq = ++transitionSeqRef.current
    const beginReveal = () => {
      if (seq !== transitionSeqRef.current) return
      phaseRef.current = 'reveal'
      setPagePhase('reveal')
      const revealTimer = window.setTimeout(() => {
        phaseRef.current = 'idle'
        setPagePhase('idle')
        timersRef.current = []
      }, PAGE_REVEAL_MS)
      timersRef.current = [revealTimer]
    }
    const coverTimer = window.setTimeout(() => {
      displayedPageRef.current = to
      setDisplayedPage(to)
      if (to === 'workspace' || to === 'diagnostics') {
        void waitForModulePageStyled(to).then(beginReveal)
      } else {
        beginReveal()
      }
    }, PAGE_COVER_MS)
    timersRef.current = [coverTimer]
  }, [session.page])

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) window.clearTimeout(timer)
      for (const timer of centerTimersRef.current) window.clearTimeout(timer)
      timersRef.current = []
      centerTimersRef.current = []
    }
  }, [])

  const activeCenterTab: SettingsCenterNavTab = isSettingsCenterPage(session.page)
    ? session.page === 'settings'
      ? navTabForSettingsCategory(session.settingsCategory)
      : session.page
    : isSettingsCenterPage(displayedPage)
      ? displayedPage === 'settings'
        ? navTabForSettingsCategory(session.settingsCategory)
        : displayedPage
      : 'settings'

  return (
    <TooltipProvider>
      <div
        className="app-frame"
        data-theme={theme.resolved}
        data-page-phase={pagePhase}
        data-page-direction={pageDirection}
      >
        <CrossfadeWallpaper className="app-wallpaper" src={getActiveWallpaper()} />
        <TopBar activePage={displayedPage} />

        <main className="app-main">
          {isSettingsCenterPage(displayedPage) ? (
            <div
              className="settings-center-shell"
              data-center-page={displayedPage}
              data-center-phase={centerPhase}
            >
              <div className="settings-center-content">
                {displayedPage === 'theme' ? (
                  <ThemePage />
                ) : displayedPage === 'modules' ? (
                  <ModulesPage />
                ) : (
                  <SettingsPage />
                )}
              </div>
              <SettingsCenterNav active={activeCenterTab} />
            </div>
          ) : displayedPage === 'workspace' ? (
            <ModuleWorkspace />
          ) : displayedPage === 'diagnostics' ? (
            <DiagnosticsPage />
          ) : (
            <HomePage />
          )}
        </main>

        {pagePhase !== 'idle' && (
          <div
            className={`page-transition page-transition--${pagePhase}${
              pageDirection === 'back' ? ' page-transition--back' : ''
            }`}
            aria-hidden="true"
          />
        )}

        <ToastViewport />
        <RiskNoticeModal />
      </div>
    </TooltipProvider>
  )
}