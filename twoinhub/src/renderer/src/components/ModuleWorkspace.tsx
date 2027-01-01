import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { flushSync } from 'react-dom'

import { api } from '@/shared/bridge'
import { PageBackButton } from '@/components/PageBackButton'
import { playCurtain, waitForCurtainIdle } from '@/shared/curtain'
import { ensureWorkspaceModule, peekWorkspaceModule, setModuleStyles } from '@/shared/moduleRuntime'
import { pickWorkspaceModuleForDevice, useModules } from '@/store/moduleStore'
import { syncSessionDevices, useSession } from '@/store/sessionStore'

type Loaded = { id: string; component: ComponentType }

/** Each keyboard module paints its own full-screen loading placeholder until its internal
 *  session is ready; wait until that placeholder is gone. */
function moduleUiReady(root: HTMLElement): boolean {
  if (root.querySelector('.home-state')) return false
  return Boolean(root.querySelector('.ws-body, .keyboard-workspace, .workspace > *'))
}

/** Resolve when the mounted element shows real module UI (or after a safety timeout). */
function waitForModuleReady(root: HTMLElement, timeoutMs = 1800): Promise<void> {
  const settle = () =>
    new Promise<void>((resolve) => {
      // Give the new module two frames to lay out with its own stylesheet before the
      // curtain reveals it (otherwise a single 100%-width, unstyled frame can peek through
      // the frosted curtain — e.g. the keyboard preview at full width).
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
    })
  if (moduleUiReady(root)) return settle()
  return new Promise((resolve) => {
    const start = performance.now()
    const check = () => {
      if (moduleUiReady(root) || performance.now() - start > timeoutMs) {
        void settle().then(resolve)
        return
      }
      window.requestAnimationFrame(check)
    }
    window.requestAnimationFrame(check)
  })
}

/**
 * Renders the workspace provided by the loaded keyboard feature module.
 * The driver shell knows nothing about lighting/remap/macro/screen/settings pages.
 *
 * Devices in the workspace may belong to different keyboard modules. Switching device
 * switches module: to keep it rock-solid (only ONE module mounted at a time, its
 * stylesheet active while mounted), the swap runs behind the shell's own frosted curtain:
 *   cover -> swap module (single synchronous commit) -> wait for real UI -> reveal.
 */
export function ModuleWorkspace() {
  const modulesState = useModules()
  const session = useSession()
  const module = pickWorkspaceModuleForDevice(modulesState.modules, session.device)

  // The shell owns the selected device; the mounted module (same module id for a family
  // of models) must show that exact unit. Publish the selection through a window event
  // and a DOM dataset attribute the module frontend can read at init and on change.
  useEffect(() => {
    const deviceId = session.device?.id ?? null
    window.dispatchEvent(
      new CustomEvent('twoinhub:selected-device', { detail: { deviceId, moduleId: module?.id ?? null } }),
    )
  }, [session.device?.id, module?.id])

  const [active, setActive] = useState<Loaded | null>(() => {
    const initial = module?.frontend ? peekWorkspaceModule(module.id) : null
    return initial?.Workspace ? { id: module!.id, component: initial.Workspace as ComponentType } : null
  })
  const [error, setError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const activeRef = useRef(active)
  activeRef.current = active

  // Load (first mount) or curtain-swap (module change) whenever the target module changes.
  useLayoutEffect(() => {
    setError(null)
    if (!module?.frontend) {
      setModuleStyles(null)
      api.device.setScope(null)
      setActive(null)
      return
    }
    const targetId = module.id
    if (activeRef.current?.id === targetId) {
      // Already mounted for this module (cached fast-path on first entry): make sure this
      // module's stylesheet and device scope are active even though no swap is needed.
      setModuleStyles(targetId)
      api.device.setScope(targetId)
      return
    }

    let cancelled = false
    const commit = (component: ComponentType) => {
      if (cancelled) return
      flushSync(() => {
        setModuleStyles(targetId)
        api.device.setScope(targetId)
        setActive({ id: targetId, component })
      })
    }

    const run = async (component: ComponentType) => {
      if (cancelled) return
      if (!activeRef.current) {
        // First mount: no curtain needed, just show the module and let it finish loading.
        commit(component)
        return
      }
      // Module change: swap behind the frosted curtain, wait for the new module's real UI
      // while the curtain covers the screen, then reveal.
      await waitForCurtainIdle()
      if (cancelled) return
      await playCurtain(
        () => commit(component),
        () => {
          const root = rootRef.current
          if (!root) return Promise.resolve()
          return waitForModuleReady(root)
        },
      )
    }

    const reportError = (loadError: unknown) => {
      if (!cancelled) {
        setError(loadError instanceof Error ? loadError.message : String(loadError))
      }
    }
    const cached = peekWorkspaceModule(targetId)
    if (cached?.Workspace) {
      void run(cached.Workspace as ComponentType).catch(reportError)
    } else {
      ensureWorkspaceModule(targetId, module.frontend.entryUrl, module.frontend.styleUrl)
        .then((exports) => {
          if (!exports.Workspace) return
          return run(exports.Workspace as ComponentType)
        })
        .catch(reportError)
    }
    return () => {
      cancelled = true
    }
  }, [module?.id, module?.frontend?.entryUrl, module?.frontend?.styleUrl])

  // Unmount cleanup: only the active module's stylesheet may stay enabled. Every keyboard
  // module ships global `.model-root .kb` sizing rules, so leaving sheets enabled makes
  // multiple modules cascade over each other and deform the keyboard preview; the
  // unstyled-frame flash on re-entry is handled by App.tsx's reveal gate instead.
  useEffect(() => {
    return () => {
      setModuleStyles(null)
      api.device.setScope(null)
      void syncSessionDevices()
    }
  }, [])

  if (error) {
    return (
      <div className="workspace">
        <div className="home-state">
          <div className="home-state__card">
            <div className="home-state__title">设备模块加载失败</div>
            <div className="home-state__desc">{error}</div>
          </div>
        </div>
      </div>
    )
  }

  if (!module) {
    return (
      <div className="workspace">
        <div className="home-state">
          <div className="home-state__card">
            <div className="home-state__title">未安装可用设备模块</div>
            <div className="home-state__desc">
              驱动本体已完成加载，但 modules 目录下没有与当前设备匹配且带前端入口的启用模块。
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!active) {
    return (
      <div className="workspace">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在加载设备模块…</span>
        </div>
      </div>
    )
  }

  const ActiveComponent = active.component
  return (
    <div
      ref={rootRef}
      className="workspace-root"
      data-selected-device-id={session.device?.id ?? ''}
    >
      <PageBackButton />
      <ActiveComponent key={active.id} />
    </div>
  )
}
