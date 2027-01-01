import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

import { getToasts, subscribeToasts } from '@/store/toast'

export function ToastViewport() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (toasts.length <= 1 && expanded) setExpanded(false)
  }, [toasts.length, expanded])

  if (toasts.length === 0) return null

  // Default view shows only the newest toast; older ones stay folded until expanded.
  const ordered = [...toasts].reverse()
  const visible = expanded ? ordered : ordered.slice(0, 1)
  const foldedCount = toasts.length - 1

  return (
    <div className="toast-viewport">
      <div className="toast-list" role="status" aria-live="polite">
        {visible.map((item) => (
          <div key={item.id} className={`toast toast--${item.tone}`}>
            <span className="toast__dot" />
            <span className="toast__text">{item.message}</span>
          </div>
        ))}
      </div>
      {toasts.length > 1 && (
        <button
          className="toast-toggle"
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? '收起提示' : `展开全部 ${toasts.length} 条提示`}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? <ChevronUp size={12} strokeWidth={2} /> : <ChevronDown size={12} strokeWidth={2} />}
          <span>{expanded ? '收起提示' : `另有 ${foldedCount} 条提示`}</span>
        </button>
      )}
    </div>
  )
}