import type { ComponentType } from 'react'

export interface ModuleExports {
  Workspace?: ComponentType
  Diagnostics?: ComponentType
}

interface ModuleGlobals {
  __2INHUB_REGISTER_MODULE__?: (id: string, exports: ModuleExports) => void
  __2INHUB_LOADED_MODULES__?: Map<string, ModuleExports>
}

const globals = window as unknown as ModuleGlobals
if (!globals.__2INHUB_LOADED_MODULES__) {
  const loaded = new Map<string, ModuleExports>()
  globals.__2INHUB_LOADED_MODULES__ = loaded
  globals.__2INHUB_REGISTER_MODULE__ = (id, exports) => {
    loaded.set(id, exports)
  }
}

const moduleLoads = new Map<string, Promise<ModuleExports>>()
let activeStyleModule: string | null = null

function applyLinkActive(link: HTMLLinkElement, active: boolean): void {
  // `disabled` alone can be unreliable on prefetched links in Chromium; `media = "not all"`
  // guarantees the stylesheet is skipped while still keeping the link cached and parsed.
  link.disabled = !active
  link.media = active ? 'all' : 'not all'
}

function syncModuleStyles(): void {
  document.querySelectorAll<HTMLLinkElement>('link[data-module-style]').forEach((link) => {
    const id = link.dataset.moduleStyle
    applyLinkActive(link, id === activeStyleModule)
  })
}

/** Only the currently mounted module's stylesheet stays enabled. */
export function setModuleStyles(activeModule: string | null): void {
  activeStyleModule = activeModule
  syncModuleStyles()
}

export function loadModuleStyle(url: string, moduleId: string): Promise<void> {
  if (document.querySelector(`link[data-module-style="${CSS.escape(moduleId)}"]`)) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = url
    link.dataset.moduleStyle = moduleId
    link.onload = () => {
      syncModuleStyles()
      resolve()
    }
    link.onerror = () => {
      // Remove the failed <link> so a later retry does not resolve against a broken sheet.
      link.remove()
      reject(new Error(`模块样式加载失败：${url}`))
    }
    document.head.appendChild(link)
  })
}

function loadScript(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url
    script.async = true
    script.dataset.moduleScript = url
    script.onload = () => resolve()
    script.onerror = () => reject(new Error(`模块脚本加载失败：${url}`))
    document.head.appendChild(script)
  })
}

/**
 * Load a module frontend bundle once (single-flight, retry on failure) and
 * return its registered exports. Callers then pick `Workspace` or `Diagnostics`.
 */
export function ensureModuleScript(moduleId: string, entryUrl: string): Promise<ModuleExports> {
  const existing = globals.__2INHUB_LOADED_MODULES__?.get(moduleId)
  if (existing && (existing.Workspace || existing.Diagnostics)) return Promise.resolve(existing)
  const pending = moduleLoads.get(moduleId)
  if (pending) return pending

  const load = (async () => {
    await loadScript(entryUrl)
    const exports = globals.__2INHUB_LOADED_MODULES__?.get(moduleId)
    if (!exports?.Workspace && !exports?.Diagnostics) {
      throw new Error(`模块 ${moduleId} 未注册入口`)
    }
    return exports
  })()
  moduleLoads.set(moduleId, load)
  load.catch(() => {
    moduleLoads.delete(moduleId)
  })
  return load
}

/** Synchronous lookup: returns the exports if the module script is already loaded. */
export function peekWorkspaceModule(moduleId: string): ModuleExports | null {
  const existing = globals.__2INHUB_LOADED_MODULES__?.get(moduleId)
  return existing?.Workspace ? existing : null
}

export function ensureWorkspaceModule(
  moduleId: string,
  entryUrl: string,
  styleUrl: string | null,
): Promise<ModuleExports> {
  const existing = globals.__2INHUB_LOADED_MODULES__?.get(moduleId)
  if (existing?.Workspace) return Promise.resolve(existing)
  const pending = moduleLoads.get(moduleId)
  if (pending) {
    return pending.then((exports) => {
      if (!exports.Workspace) throw new Error(`模块 ${moduleId} 未注册 Workspace 入口`)
      return exports
    })
  }
  const load = (async () => {
    await Promise.all([
      styleUrl ? loadModuleStyle(styleUrl, moduleId) : Promise.resolve(),
      loadScript(entryUrl),
    ])
    const exports = globals.__2INHUB_LOADED_MODULES__?.get(moduleId)
    if (!exports?.Workspace) throw new Error(`模块 ${moduleId} 未注册 Workspace 入口`)
    return exports
  })()
  moduleLoads.set(moduleId, load)
  load.catch(() => {
    moduleLoads.delete(moduleId)
  })
  return load
}

export function ensureDiagnosticsModule(
  moduleId: string,
  entryUrl: string,
  styleUrl: string | null,
): Promise<ComponentType> {
  return ensureModuleScript(moduleId, entryUrl).then(async (exports) => {
    if (styleUrl) await loadModuleStyle(styleUrl, moduleId).catch(() => undefined)
    if (!exports.Diagnostics) throw new Error(`模块 ${moduleId} 未注册 Diagnostics 入口`)
    return exports.Diagnostics
  })
}
