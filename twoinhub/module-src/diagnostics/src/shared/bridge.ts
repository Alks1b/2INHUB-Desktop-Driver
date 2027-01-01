import type { AppInfo } from '@shared/ipc'
import type { DeviceInfo } from '@shared/device'
import type { ModuleDescriptor, ModuleScanIssue } from '@shared/module'

import { DIAGNOSTICS_MODULE_ID } from '../module-meta'
import type {
  DiagExportResult,
  DiagKeyEvent,
  DiagListenResult,
  DiagLogEntry,
  DiagQueryResponse,
  DiagReport,
  DiagnosticsSnapshotInput,
} from '../../shared/types'

const core = window.twoinhub

function invoke<T>(method: string, ...args: unknown[]): Promise<T> {
  return core.module.invoke<T>(DIAGNOSTICS_MODULE_ID, method, ...args)
}

function on<T>(event: string, listener: (payload: T) => void): () => void {
  return core.module.on(DIAGNOSTICS_MODULE_ID, event, (payload) => listener(payload as T))
}

export interface DiagnosticsApi {
  collectSnapshot: () => Promise<DiagnosticsSnapshotInput>
  collect: (snapshot: DiagnosticsSnapshotInput) => Promise<DiagReport>
  query: () => Promise<DiagQueryResponse>
  exportReport: () => Promise<DiagExportResult>
  openDirectory: () => Promise<boolean>
  openLogDirectory: () => Promise<boolean>
  listenStart: () => Promise<DiagListenResult>
  listenStop: () => Promise<DiagListenResult>
  keyEvents: () => Promise<DiagKeyEvent[]>
  clearKeys: () => Promise<boolean>
  onKey: (listener: (event: DiagKeyEvent) => void) => () => void
}

export const api: DiagnosticsApi = {
  async collectSnapshot() {
    const [appInfo, modules, devices, scanIssues] = await Promise.all([
      core.app.info().catch(() => null) as Promise<AppInfo | null>,
      core.module.list().catch(() => [] as ModuleDescriptor[]),
      core.device.list().catch(() => [] as DeviceInfo[]),
      core.module.diagnostics().catch(() => [] as ModuleScanIssue[]),
    ])
    return {
      appInfo: appInfo ?? undefined,
      modules,
      devices,
      scanIssues,
    }
  },
  collect: (snapshot) => invoke<DiagReport>('diagnostics.collect', snapshot),
  query: () => invoke<DiagQueryResponse>('diagnostics.query'),
  exportReport: () => invoke<DiagExportResult>('diagnostics.export'),
  openDirectory: () => invoke<boolean>('diagnostics.openDirectory'),
  openLogDirectory: () => invoke<boolean>('diagnostics.openLogDirectory'),
  listenStart: () => invoke<DiagListenResult>('diagnostics.listenStart'),
  listenStop: () => invoke<DiagListenResult>('diagnostics.listenStop'),
  keyEvents: () => invoke<DiagKeyEvent[]>('diagnostics.keyEvents'),
  clearKeys: () => invoke<boolean>('diagnostics.clearKeys'),
  onKey: (listener) => on<DiagKeyEvent>('diagnostic.key', listener),
}

export function toast(message: string, tone: 'info' | 'success' | 'error' = 'info', durationMs = 2600): void {
  const bridge = (window as unknown as {
    __2INHUB_CORE__?: { toast?: (message: string, tone?: 'info' | 'success' | 'error', durationMs?: number) => number }
  }).__2INHUB_CORE__
  if (bridge?.toast) {
    bridge.toast(message, tone, durationMs)
    return
  }
  console.warn(`[diagnostics-module] ${tone}: ${message}`)
}

export type { DiagLogEntry }
