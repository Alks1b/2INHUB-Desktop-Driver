export type ToastTone = 'info' | 'success' | 'error'

export interface ToastItem {
  id: number
  message: string
  tone: ToastTone
}

let toasts: ToastItem[] = []
let sequence = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

export function toast(message: string, tone: ToastTone = 'info', durationMs = 2600): number {
  const id = ++sequence
  toasts = [...toasts, { id, message, tone }]
  emit()
  window.setTimeout(() => dismissToast(id), durationMs)
  return id
}

export function dismissToast(id: number): void {
  const next = toasts.filter((item) => item.id !== id)
  if (next.length === toasts.length) return
  toasts = next
  emit()
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getToasts(): ToastItem[] {
  return toasts
}