import { FadeModal } from './FadeModal'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  /** Info / notice dialogs show only the primary action button. */
  showCancel?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Secondary confirmation dialog (mirrors 旧版 ConfirmDialog.Ask): Esc / backdrop / 取消
 * cancel safely, the destructive action only runs after an explicit click on 确定.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确定',
  cancelLabel = '取消',
  danger = false,
  busy = false,
  showCancel = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancel = () => {
    if (busy) return
    onCancel()
  }
  return (
    <FadeModal open={open} label={title} onClose={busy ? undefined : cancel}>
      <div className="ui-modal__card" role="document" data-confirm-dialog>
        <h4>{title}</h4>
        <p className="ui-modal__message">{message}</p>
        <div className="ui-modal__actions">
          {showCancel && (
            <button type="button" className="mini-btn" autoFocus disabled={busy} onClick={cancel}>
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            className={`mini-btn ${danger ? 'mini-btn--danger' : 'mini-btn--primary'}`}
            autoFocus={!showCancel}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? '处理中…' : confirmLabel}
          </button>
        </div>
      </div>
    </FadeModal>
  )
}
