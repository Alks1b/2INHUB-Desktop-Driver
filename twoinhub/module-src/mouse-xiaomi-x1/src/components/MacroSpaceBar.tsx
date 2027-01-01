import { Tooltip } from '@/components/ui/Tooltip'
import { macroSpaceUsage, type MouseMacro } from '@shared/macros'

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`
}

/**
 * Remaining macro storage indicator (top-right of the macro editor and the macro assign panel).
 * Bar width shows the free share of the device macro storage budget (`06:87` total 49792 bytes).
 */
export function MacroSpaceBar({ macros }: { macros: MouseMacro[] }) {
  const usage = macroSpaceUsage(macros)
  const freePct = usage.total > 0 ? Math.max(0, Math.min(100, Math.round((usage.free / usage.total) * 100))) : 0
  const tight = usage.free < 1024
  const content = `宏存储空间：已用 ${kb(usage.used)} / 共 ${kb(usage.total)}，剩余 ${kb(usage.free)} · 槽位 ${usage.slots}/${usage.slotLimit}`
  return (
    <Tooltip content={content}>
      <span
        className={`mouse-macro-space${tight ? ' is-tight' : ''}`}
        data-testid="macro-space-bar"
        data-free-bytes={usage.free}
        data-used-bytes={usage.used}
        role="img"
        aria-label={content}
      >
        <span className="mouse-macro-space__label">剩余 {kb(usage.free)}</span>
        <span className="mouse-macro-space__track" aria-hidden="true">
          <span className="mouse-macro-space__fill" style={{ width: `${freePct}%` }} />
        </span>
      </span>
    </Tooltip>
  )
}
