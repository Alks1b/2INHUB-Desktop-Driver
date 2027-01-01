export type ToastTone = 'info' | 'success' | 'error'

interface CoreToastBridge {
  toast?: (message: string, tone?: ToastTone, durationMs?: number) => number
}

/**
 * Module toasts are rendered by the driver shell's single ToastViewport so stacked
 * notifications share one queue. The shell exposes its toast function on `__2INHUB_CORE__`.
 */
export function toast(message: string, tone: ToastTone = 'info', durationMs = 2600): number {
  const bridge = (window as unknown as { __2INHUB_CORE__?: CoreToastBridge }).__2INHUB_CORE__
  if (bridge?.toast) return bridge.toast(message, tone, durationMs)
  console.warn(`[keyboard-module] ${tone}: ${message}`)
  return 0
}