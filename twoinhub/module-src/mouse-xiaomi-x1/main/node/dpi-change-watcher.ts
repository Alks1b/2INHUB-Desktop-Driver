export interface ActiveDpiSnapshot {
  stageId: number
  x: number
  y: number
  stageCount: number
}

export interface DpiWatcherDevice {
  readActiveDpiStageId(): Promise<number>
  readActiveDpiSnapshot(): Promise<ActiveDpiSnapshot>
}

const ERROR_BACKOFF_MS = 3000

/**
 * Polls the mouse's active DPI stage and reports changes made on the device itself (e.g. the
 * bottom DPI button). Our own params reads/writes call `observeActiveStage()` so UI-driven
 * stage changes never fire background notices. While the 2.4G link is asleep every read answers
 * status 0x05 quickly; the watcher backs off briefly so the radio stays quiet.
 */
export class X1DpiChangeWatcher {
  private lastStageId: number | null = null
  private backoffUntil = 0

  constructor(
    private readonly device: DpiWatcherDevice,
    private readonly onChanged: (payload: ActiveDpiSnapshot) => void,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Forget the baseline (device closed / reconnected / profile switched). */
  reset(): void {
    this.lastStageId = null
    this.backoffUntil = 0
  }

  /** Update the baseline after our own hardware read/write returned the active stage. */
  observeActiveStage(stageId: number): void {
    if (Number.isFinite(stageId) && stageId > 0) this.lastStageId = Math.round(stageId)
    this.backoffUntil = 0
  }

  /** Returns true when the active stage could be read; failures set a short backoff. */
  async poll(): Promise<boolean> {
    if (this.now() < this.backoffUntil) return false
    try {
      const stageId = await this.device.readActiveDpiStageId()
      if (!Number.isFinite(stageId) || stageId <= 0) {
        this.backoffUntil = this.now() + ERROR_BACKOFF_MS
        return false
      }
      if (this.lastStageId === null) {
        this.lastStageId = stageId
        return true
      }
      if (stageId === this.lastStageId) return true
      this.lastStageId = stageId
      try {
        const snapshot = await this.device.readActiveDpiSnapshot()
        if (Number.isFinite(snapshot.stageId) && snapshot.stageId > 0) this.lastStageId = snapshot.stageId
        this.onChanged(snapshot)
      } catch {
        // Stage read succeeded, value read failed: still announce the stage number.
        this.onChanged({ stageId, x: 0, y: 0, stageCount: 0 })
      }
      return true
    } catch {
      this.backoffUntil = this.now() + ERROR_BACKOFF_MS
      return false
    }
  }
}
