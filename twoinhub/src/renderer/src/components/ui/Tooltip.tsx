import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { isValidElement, type ReactElement, type ReactNode } from 'react'

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={380} skipDelayDuration={160} disableHoverableContent>
      {children}
    </TooltipPrimitive.Provider>
  )
}

export interface TooltipProps {
  content?: ReactNode
  children: ReactElement
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  sideOffset?: number
}

/**
 * Unified dark-chip tooltip matching the monochrome design language.
 * Disabled buttons don't emit pointer events, so they are wrapped in a
 * `.ui-tooltip-anchor` span that carries the hover/focus listeners instead.
 */
export function Tooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  sideOffset = 8,
}: TooltipProps) {
  if (content === undefined || content === null || content === '') return children

  const disabled =
    isValidElement(children) && Boolean((children.props as { disabled?: boolean }).disabled)
  const trigger = disabled ? <span className="ui-tooltip-anchor">{children}</span> : children

  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{trigger}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          className="ui-tooltip"
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
