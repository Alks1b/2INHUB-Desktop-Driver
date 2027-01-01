// Test-only alias for kit/node/hid-native and kit/node/node-module. Never loads koffi or a real HID handle.
function denied() { throw new Error('offline test: native HID is not available'); }
class HidConnection { constructor() { denied(); } }
function enumerateHidInterfaces() { denied(); }
const koffi = undefined;
const loadKoffi = () => denied();
const loadAppModule = (name) => { throw new Error('offline test: native module load denied: ' + name); };
const { createHash } = require('node:crypto');
function hidIdentityHash(identity) { return createHash('sha256').update(identity, 'utf8').digest('hex').slice(0, 12).toUpperCase(); }
module.exports = { HidConnection, enumerateHidInterfaces, hidIdentityHash, koffi, loadKoffi, loadAppModule };