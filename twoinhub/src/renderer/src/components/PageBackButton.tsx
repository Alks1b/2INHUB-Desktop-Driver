import { ArrowLeft } from 'lucide-react'

import { Tooltip } from '@/components/ui/Tooltip'
import { goBack } from '@/store/sessionStore'

/**
 * Frosted circular back button anchored at the top-left of every non-home page
 * (theme / modules / settings / diagnostics / keyboard workspace).
 * Defaults to "back to home"; pages that were opened from a module workspace can
 * pass their own handler + label to return inside that module instead.
 */
export function PageBackButton({
  onBack = goBack,
  tooltip = '返回',
}: {
  onBack?: () => void
  tooltip?: string
} = {}) {
  return (
    <Tooltip content={tooltip} side="bottom">
      <button
        type="button"
        className="page-back-btn"
        aria-label={tooltip}
        onClick={onBack}
      >
        <ArrowLeft size={18} strokeWidth={2} />
      </button>
    </Tooltip>
  )
}
