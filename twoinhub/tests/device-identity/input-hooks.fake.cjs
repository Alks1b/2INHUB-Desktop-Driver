// Test-only InputHooks: the real module binds user32/kernel32 at import time. Hooks stay disabled in offline host tests.
class InputHooks {
  onCaptured() {}
  setWinLock() { return false; }
  startInputHook() { return false; }
  stopInputHook() {}
  dispose() {}
}
module.exports = { InputHooks };