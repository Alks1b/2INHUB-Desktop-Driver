export type ToastTone = 'info' | 'success' | 'error'

interface CoreToastBridge {
  toast?: (message: string, tone?: ToastTone, durationMs?: number) => number
}

/** Uses the driver shell's single toast queue (`window.__2INHUB_CORE__.toast`). */
export function toast(message: string, tone: ToastTone = 'info', durationMs = 2600): number {
  const bridge = (window as unknown as { __2INHUB_CORE__?: CoreToastBridge }).__2INHUB_CORE__
  if (bridge?.toast) return bridge.toast(message, tone, durationMs)
  console.warn(`[mouse-x1-module] ${tone}: ${message}`)
  return 0
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  return String(error)
}
