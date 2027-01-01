import * as SwitchPrimitive from '@radix-ui/react-switch'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  ariaLabel?: string
}

export function Switch({ checked, onChange, label, disabled = false, ariaLabel }: SwitchProps) {
  return (
    <label className={`ui-switch${disabled ? ' is-disabled' : ''}`}>
      {label && <span className="ui-switch__label">{label}</span>}
      <SwitchPrimitive.Root
        className="ui-switch__root"
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel ?? label ?? '开关'}
      >
        <SwitchPrimitive.Thumb className="ui-switch__thumb" />
      </SwitchPrimitive.Root>
    </label>
  )
}