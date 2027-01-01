import { useEffect, useState, type ComponentType } from 'react'

import { ensureDiagnosticsModule, setModuleStyles } from '@/shared/moduleRuntime'
import { PageBackButton } from '@/components/PageBackButton'
import { pickDiagnosticModule, useModules } from '@/store/moduleStore'
import { openModulesPage } from '@/store/sessionStore'

/**
 * Hosts the diagnostics feature module (kind: 'diagnostic'). The shell knows
 * nothing about probes; the module registers a `Diagnostics` component.
 */
export function DiagnosticsPage() {
  const modulesState = useModules()
  const module = pickDiagnosticModule(modulesState.modules)
  const [Component, setComponent] = useState<ComponentType | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!module?.frontend) {
      setModuleStyles(null)
      setComponent(null)
      setError(null)
      return
    }
    setModuleStyles(module.id)
    let cancelled = false
    setError(null)
    setComponent(null)
    ensureDiagnosticsModule(module.id, module.frontend.entryUrl, module.frontend.styleUrl)
      .then((Loaded) => {
        if (!cancelled) setComponent(() => Loaded)
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : String(loadError))
      })
    return () => {
      cancelled = true
      // Only the active module's stylesheet may stay enabled; leaving others enabled makes
      // module CSS (global class names) cascade over shell pages.
      setModuleStyles(null)
    }
  }, [module?.id, module?.frontend?.entryUrl, module?.frontend?.styleUrl])

  if (!modulesState.loaded && !modulesState.error) {
    return (
      <div className="workspace">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在加载诊断模块…</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="workspace">
        <div className="home-state">
          <div className="home-state__card">
            <div className="home-state__title">诊断模块加载失败</div>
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
            <div className="home-state__title">未启用诊断模块</div>
            <div className="home-state__desc">
              请到「模块配置」启用「2InHub 诊断」模块，或导入诊断模块压缩包；该模块只读采集环境、HID 与身份信息，不写入键盘。
            </div>
            <button className="btn btn--primary btn--lg" type="button" onClick={() => openModulesPage()}>
              前往模块配置
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!Component) {
    return (
      <div className="workspace">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在加载诊断模块…</span>
        </div>
      </div>
    )
  }

  return (
    <div className="diagnostics-page-host">
      <PageBackButton />
      <Component />
    </div>
  )
}
