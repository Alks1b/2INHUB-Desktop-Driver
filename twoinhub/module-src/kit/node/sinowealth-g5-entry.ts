/**
 * Generic SinoWealth G5 `hid-host.cjs` entry — the ONE entry every G5-family
 * module calls. The module's own manifest supplies id, hidFilters and claims;
 * model JSON supplies UI/layout/macro data only, never ownership.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { G5Model } from './sinowealth-g5-device'
import type { G5HostManifest } from './sinowealth-g5-host' // exported type lives beside the host
import { G5Host, type G5HostDependencies } from './sinowealth-g5-host'
import { runJsonLineFamilyHost, runJsonLineHost } from './host-entry'

export interface RunG5JsonLineHostOptions {
  logPrefix: string
  /** Single-model module: model file under `../data/models`. */
  modelFile?: string
  /** Family module: one or more model files; the host selects a model by the runtime PSD token. */
  modelFiles?: string[]
  modelEnvVars?: string[]
  /** Production only: resolved from the bundle's own module directory. */
  manifestFile?: string
  deps?: G5HostDependencies
}

export function loadG5Manifest(manifestFile: string): G5HostManifest {
  const raw: unknown = JSON.parse(readFileSync(manifestFile, 'utf8'))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('module.json must be an object')
  const m = raw as Record<string, unknown>
  if (typeof m.id !== 'string' || !m.id.trim()) throw new Error('module.json id missing')
  if (!Array.isArray(m.hidFilters)) throw new Error('module.json hidFilters missing')
  const hidFilters: Array<{ vendorId: string; productId: string }> = []
  for (const item of m.hidFilters) {
    if (!item || typeof item !== 'object') continue
    const f = item as Record<string, unknown>
    if (typeof f.vendorId === 'string' && typeof f.productId === 'string') hidFilters.push({ vendorId: f.vendorId, productId: f.productId })
    else if (typeof f.vendorId === 'number' && typeof f.productId === 'number') hidFilters.push({ vendorId: '0x' + f.vendorId.toString(16), productId: '0x' + f.productId.toString(16) })
  }
  return {
    id: m.id,
    hidFilters,
    // The host refuses to claim unless the manifest genuinely declares an enabled keyboard.
    // Keep raw values (not coerced): missing/wrong types must fail closed in G5Host.
    ...(typeof m.kind === 'string' ? { kind: m.kind } : {}),
    ...(typeof m.enabled === 'boolean' ? { enabled: m.enabled } : {}),
    ...(Object.prototype.hasOwnProperty.call(m, 'identification') && m.identification !== undefined ? { identification: m.identification } : {}),
  }
}

export function runG5JsonLineHost(options: RunG5JsonLineHostOptions): void {
  const { logPrefix } = options
  const loadManifest = (): { manifest: G5HostManifest | undefined } => {
    try {
      // Compiled hid-host.cjs sits at <module>/backend/hid-host.cjs; module.json is one level up.
      const bundleDir = typeof __dirname === 'string' ? __dirname : process.cwd()
      return { manifest: loadG5Manifest(options.manifestFile ?? join(bundleDir, '..', 'module.json')) }
    } catch (error) {
      console.error(`[${logPrefix}] cannot load module manifest for identity: ${error instanceof Error ? error.message : String(error)}; refusing all claims.`)
      return { manifest: undefined }
    }
  }
  if (options.modelFiles && options.modelFiles.length > 0) {
    runJsonLineFamilyHost<G5Model>({
      logPrefix,
      modelFiles: options.modelFiles,
      modelEnvVars: options.modelEnvVars,
      onModelsLoaded: (models) => {
        console.error(`[${logPrefix}] G5 family models loaded: ${models.map((m) => `${m.displayName} (${m.id})`).join(', ')}; ownership comes only from module.json identification.`)
      },
      createHost: (models, emitEvent) => {
        const { manifest } = loadManifest()
        return new G5Host({ models, emitEvent, manifest, ...(options.deps ? { deps: options.deps } : {}) })
      },
    })
    return
  }
  if (!options.modelFile) throw new Error('runG5JsonLineHost requires modelFile or modelFiles')
  runJsonLineHost<G5Model>({
    logPrefix,
    modelFile: options.modelFile,
    modelEnvVars: options.modelEnvVars,
    onModelLoaded: (model) => {
      console.error(`[${logPrefix}] G5 model loaded: ${model.displayName} (${model.id}); model PSD is informational, ownership comes only from module.json identification.`)
    },
    createHost: (model, emitEvent) => {
      const { manifest } = loadManifest()
      return new G5Host({ model, emitEvent, manifest, ...(options.deps ? { deps: options.deps } : {}) })
    },
  })
}

export { G5Host } from './sinowealth-g5-host'
export { G5Device, type G5Model } from './sinowealth-g5-device'
