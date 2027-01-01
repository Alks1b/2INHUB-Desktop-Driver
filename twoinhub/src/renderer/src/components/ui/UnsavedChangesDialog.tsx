import { FadeModal } from './FadeModal'

export interface UnsavedChangesDialogProps {
  open: boolean
  title?: string
  message?: string
  busy?: boolean
  onCancel: () => void
  onDiscard: () => void
  onSave: () => void
}

/** Three-way exit prompt for pages with staged settings: cancel, discard edits, or save + apply. */
export function UnsavedChangesDialog({
  open,
  title = '有未应用的设置',
  message = '当前修改还没有应用，是否保存后再离开？',
  busy = false,
  onCancel,
  onDiscard,
  onSave,
}: UnsavedChangesDialogProps) {
  const cancel = () => {
    if (busy) return
    onCancel()
  }
  return (
    <FadeModal open={open} label={title} onClose={busy ? undefined : cancel}>
      <div className="ui-modal__card" role="document" data-unsaved-dialog>
        <h4>{title}</h4>
        <p className="ui-modal__message">{message}</p>
        <div className="ui-modal__actions">
          <button type="button" className="mini-btn" disabled={busy} onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className="mini-btn"
            data-unsaved-discard="true"
            disabled={busy}
            onClick={onDiscard}
          >
            放弃修改
          </button>
          <button
            type="button"
            className="mini-btn mini-btn--primary"
            data-unsaved-save="true"
            disabled={busy}
            onClick={onSave}
          >
            {busy ? '保存中…' : '保存并应用'}
          </button>
        </div>
      </div>
    </FadeModal>
  )
}
