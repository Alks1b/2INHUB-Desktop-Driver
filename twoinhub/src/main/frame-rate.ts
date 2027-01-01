export const MAX_FRAME_RATE = 90

export interface FrameRatePolicy {
  refreshRate: number
  vsyncDivisor: number
  targetFps: number
  /** Chromium's fake-vsync timer rounds to whole milliseconds (+1ms); null means native vsync already matches. */
  fakeVsyncRate: number | null
}

/**
 * Keep the compositor synced to the display by dividing its refresh rate down to
 * a cadence no higher than 90fps: 180Hz -> 90fps, 144Hz -> 72fps, 120Hz -> 60fps,
 * 60/75/90Hz -> native. Chromium's fake-vsync timer adds roughly 1ms, so compensate
 * with a slightly higher requested rate.
 */
export function computeFrameRatePolicy(displayFrequency: number): FrameRatePolicy {
  const refreshRate =
    Number.isFinite(displayFrequency) && displayFrequency > 0 ? displayFrequency : 60
  const vsyncDivisor = Math.max(1, Math.ceil(refreshRate / MAX_FRAME_RATE - 1e-6))
  const targetFps = Math.max(1, Math.round(refreshRate / vsyncDivisor))
  if (targetFps >= refreshRate - 0.5) {
    return { refreshRate, vsyncDivisor, targetFps, fakeVsyncRate: null }
  }
  const targetIntervalMs = Math.max(2, Math.round(1000 / targetFps))
  const baseMs = Math.max(1, targetIntervalMs - 1)
  const fakeVsyncRate = Math.ceil(1000 / baseMs)
  return { refreshRate, vsyncDivisor, targetFps, fakeVsyncRate }
}