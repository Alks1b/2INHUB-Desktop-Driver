import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { AlertTriangle, Check, ShieldAlert } from 'lucide-react'

export interface ScreenSendParams {
  kind: 'animation' | 'testBars'
  deviceName: string
  framesCount: number
  timelineCount: number
  intervalMs: number
  playbackLabel: string
  estimatedMs: number
  warnings: string[]
}

export interface ScreenSendProgressSnapshot {
  progress: number
  frameIndex: number
  frameCount: number
}

export type ScreenSendPhase = 'confirm' | 'sending' | 'done'

export interface SendScreenModalProps {
  open: boolean
  params: ScreenSendParams
  phase: ScreenSendPhase
  success?: boolean
  message?: string
  progress: ScreenSendProgressSnapshot | null
  startedAt: number | null
  durationMs?: number
  onCancel: () => void
  onConfirm: () => void
  onClose: () => void
}

export function formatSendDuration(ms: number): string {
  if (ms > 0 && ms < 1000) return '不足 1 秒'
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  if (totalSeconds < 60) return `${totalSeconds} 秒`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60)
    const restMinutes = minutes % 60
    return `${hours} 小时 ${restMinutes} 分`
  }
  return seconds > 0 ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分钟`
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/**
 * 屏幕下发弹窗：从确认、下发中到完成始终置顶（Radix modal，背景不可编辑），
 * 显示完整下发参数、预计耗时、实时进度和结果。
 */
export function SendScreenModal({
  open,
  params,
  phase,
  success = false,
  message,
  progress,
  startedAt,
  durationMs,
  onCancel,
  onConfirm,
  onClose,
}: SendScreenModalProps) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!open || phase !== 'sending') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [open, phase])

  const percentRaw = progress ? Math.round(Math.max(0, Math.min(1, progress.progress)) * 100) : 0
  const percent = phase === 'done' && success ? 100 : percentRaw
  const elapsed = phase === 'sending' && startedAt ? Math.max(0, now - startedAt) : 0
  const remaining =
    phase === 'sending'
      ? progress && progress.progress > 0.01
        ? Math.max(0, (elapsed * (1 - Math.min(1, progress.progress))) / progress.progress)
        : params.estimatedMs
      : 0

  const title =
    phase === 'done'
      ? success
        ? params.kind === 'testBars'
          ? '色条测试完成'
          : '下发到屏幕完成'
        : params.kind === 'testBars'
          ? '色条测试失败'
          : '下发到屏幕失败'
      : phase === 'sending'
        ? params.kind === 'testBars'
          ? '正在执行色条测试'
          : '正在下发到屏幕'
        : params.kind === 'testBars'
          ? '确认色条测试'
          : '确认下发到屏幕'
  const hint =
    phase === 'confirm'
      ? '请确认下发参数。确认后弹窗会一直置顶显示进度，原编辑界面将锁定，直到下发结束。'
      : phase === 'sending'
        ? '正在向键盘屏幕写入，请勿拔线、切换 2.4G/有线模式或关闭键盘。'
        : success
          ? '下发已完成，键盘屏幕将按上述参数播放。'
          : '下发未完成，请检查连接后重试。'

  const interactive = phase !== 'sending'

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) return
        if (phase === 'confirm') onCancel()
        else if (phase === 'done') onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="screen-dialog-overlay" data-screen-send-overlay />
        <Dialog.Content
          className="screen-dialog-card screen-send-dialog"
          aria-describedby="screen-send-desc"
          data-screen-send-modal
          data-phase={phase}
          data-success={phase === 'done' ? String(success) : undefined}
          onEscapeKeyDown={(event) => {
            if (!interactive) event.preventDefault()
          }}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <Dialog.Title className="screen-dialog__title">{title}</Dialog.Title>
          <Dialog.Description id="screen-send-desc" className="screen-dialog__hint">
            {hint}
          </Dialog.Description>

          <div className="screen-send-params" data-send-params>
            <div className="screen-send-param">
              <span>设备</span>
              <strong>{params.deviceName} · USB 有线</strong>
            </div>
            {params.kind === 'animation' ? (
              <>
                <div className="screen-send-param">
                  <span>实际下发</span>
                  <strong data-param="frames">{params.framesCount} 帧</strong>
                </div>
                <div className="screen-send-param">
                  <span>时间轴</span>
                  <strong data-param="timeline">{params.timelineCount} 帧</strong>
                </div>
                <div className="screen-send-param">
                  <span>播放方式</span>
                  <strong data-param="playback">{params.playbackLabel}</strong>
                </div>
              </>
            ) : (
              <div className="screen-send-param">
                <span>下发内容</span>
                <strong data-param="frames">色条测试帧（左红 / 中绿 / 右蓝）</strong>
              </div>
            )}
            <div className="screen-send-param">
              <span>帧间隔</span>
              <strong data-param="interval">{params.intervalMs} ms</strong>
            </div>
            <div className="screen-send-param">
              <span>预计耗时</span>
              <strong data-param="estimate">约 {formatSendDuration(params.estimatedMs)}</strong>
            </div>
          </div>

          {params.warnings.length > 0 && (
            <ul className="screen-send-warnings" data-send-warnings>
              {params.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}

          {(phase === 'sending' || phase === 'done') && (
            <div className="screen-send-progress" data-send-progress>
              <div className="screen-send-progress__head">
                <span>
                  {phase === 'done'
                    ? success
                      ? '下发完成'
                      : '下发失败'
                    : progress
                      ? `下发中 ${percent}%`
                      : '准备下发…'}
                </span>
                {phase === 'sending' && progress && progress.frameCount > 0 && (
                  <span>
                    第 {Math.max(1, Math.min(progress.frameCount, progress.frameIndex))} /{' '}
                    {progress.frameCount} 帧
                  </span>
                )}
              </div>
              <div
                className="screen-send-progress__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
              >
                <span style={{ width: `${percent}%` }} />
              </div>
              {phase === 'sending' && (
                <div className="screen-send-progress__meta">
                  <span>已用 {formatClock(elapsed)}</span>
                  <span>
                    {progress
                      ? `预计剩余约 ${formatSendDuration(remaining)}`
                      : `预计总耗时约 ${formatSendDuration(params.estimatedMs)}`}
                  </span>
                </div>
              )}
              {phase === 'done' && (
                <div className={`screen-send-result${success ? ' is-success' : ' is-error'}`}>
                  {success ? <Check size={14} strokeWidth={2.2} /> : <AlertTriangle size={14} strokeWidth={2.2} />}
                  <span className="screen-send-result__text">{message}</span>
                  {durationMs !== undefined && (
                    <span className="screen-send-result__time">耗时 {formatClock(durationMs)}</span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="screen-dialog__actions">
            {phase === 'confirm' && (
              <>
                <button
                  type="button"
                  className="screen-dialog__btn"
                  data-action="screen-send-cancel"
                  onClick={onCancel}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="screen-dialog__btn screen-dialog__btn--primary"
                  data-action="screen-send-confirm"
                  onClick={onConfirm}
                  autoFocus
                >
                  确认下发
                </button>
              </>
            )}
            {phase === 'sending' && (
              <span className="screen-send-lockhint" data-send-lockhint>
                <ShieldAlert size={13} strokeWidth={2} />
                下发进行中，原编辑界面已锁定
              </span>
            )}
            {phase === 'done' && (
              <button
                type="button"
                className="screen-dialog__btn screen-dialog__btn--primary"
                data-action="screen-send-close"
                onClick={onClose}
                autoFocus
              >
                关闭
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}