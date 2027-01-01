import type { BatteryReadResult } from '@shared/device'

import { cleanErrorMessage } from '@/lib/error'
import { api } from '@/shared/bridge'

/** VGN S99 exposes battery status through its own cmd 26 path; no G5 power gating. */
export function isBatteryDevice(device: { model?: string } | null | undefined): boolean {
  return !!device && device.model === 'vgn-s99'
}

export async function readPowerBattery(deviceId: string): Promise<BatteryReadResult> {
  try {
    const reply = await api.device.readBattery(deviceId)
    const validPercent =
      typeof reply.percent === 'number' &&
      Number.isInteger(reply.percent) &&
      reply.percent >= 0 &&
      reply.percent <= 100
    // A failed or out-of-range reply must never be clamped into a plausible battery value.
    const accepted = reply.success === true && validPercent
    return {
      ...reply,
      success: accepted,
      percent: accepted ? reply.percent : null,
      charging: accepted && reply.charging === true,
    }
  } catch (error) {
    return {
      success: false,
      percent: null,
      charging: false,
      message: `读取电量失败：${cleanErrorMessage(error)}`,
    }
  }
}
