/** Generic device metadata shared between the driver shell and feature modules. */

export type DeviceKind = 'keyboard' | 'mouse' | 'unknown'

export type DeviceConnection = 'usb' | 'wireless' | 'offline'

export interface DeviceInfo {
  id: string
  name: string
  model: string
  kind: DeviceKind
  vendorId: number
  productId: number
  connected: boolean
  capabilities: string[]
  batteryPercent: number | null
  charging?: boolean
  firmware: string
  connection: DeviceConnection
  ledCount: number
  /** Which transport produced this device (mock simulation vs native Node HID host). */
  transport?: 'node' | 'mock'
  /** Feature module backend that owns and reported this device. */
  moduleId?: string
}
