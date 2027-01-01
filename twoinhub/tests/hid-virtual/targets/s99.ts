// Single-bundle entry for the virtual HID bench: one copy of hid-native avoids
// duplicate Koffi type registration when loading protocol/device together.
export { HidConnection } from '../../../module-src/kit/node/hid-native'
export { S99Protocol, defaultS99Timing } from '../../../module-src/keyboard-s99/main/node/s99-protocol'
export { S99Lighting } from '../../../module-src/keyboard-s99/main/node/s99-device'
