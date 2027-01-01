import { loadKoffi } from './node-module'

/**
 * Global low-level keyboard/mouse hooks (macro recording + Win key lock).
 * Installed on the utilityProcess main thread and pumped with a short PeekMessage
 * loop; koffi invokes the JS callback synchronously during the pump, mirroring
 * the .NET thread + GetMessage loop used by InputHook/WinKeyBlocker.
 *
 * Model-independent: key names come from the Windows virtual-key table, not from
 * any keyboard's keymap.
 */

const koffi = loadKoffi()

const WH_KEYBOARD_LL = 13
const WH_MOUSE_LL = 14

const WM_KEYDOWN = 0x0100
const WM_KEYUP = 0x0101
const WM_SYSKEYDOWN = 0x0104
const WM_SYSKEYUP = 0x0105
const WM_LBUTTONDOWN = 0x0201
const WM_LBUTTONUP = 0x0202
const WM_RBUTTONDOWN = 0x0204
const WM_RBUTTONUP = 0x0205
const WM_MBUTTONDOWN = 0x0207
const WM_MBUTTONUP = 0x0208
const WM_XBUTTONDOWN = 0x020b
const WM_XBUTTONUP = 0x020c
const PM_REMOVE = 1

const VK_LWIN = 0x5b
const VK_RWIN = 0x5c

koffi.struct('TWOINHUB_HOOK_MSG', {
  hwnd: 'uintptr',
  message: 'uint32',
  wParam: 'uintptr',
  lParam: 'uintptr',
  time: 'uint32',
  ptX: 'int32',
  ptY: 'int32',
})

koffi.struct('TWOINHUB_HOOK_POINT', {
  x: 'int32',
  y: 'int32',
})

const LowLevelProc = koffi.proto(
  'intptr __stdcall TwoInHubLowLevelProc(int nCode, uintptr wParam, uintptr lParam)',
)

const user32 = koffi.load('user32.dll')
const kernel = koffi.load('kernel32.dll')

const SetWindowsHookExW = user32.func(
  'void * __stdcall SetWindowsHookExW(int idHook, TwoInHubLowLevelProc *lpfn, void *hMod, uint32 dwThreadId)',
)
const CallNextHookEx = user32.func(
  'intptr __stdcall CallNextHookEx(void *hhk, int nCode, uintptr wParam, uintptr lParam)',
)
const UnhookWindowsHookEx = user32.func('bool __stdcall UnhookWindowsHookEx(void *hhk)')
const PeekMessageW = user32.func(
  'bool __stdcall PeekMessageW(_Out_ TWOINHUB_HOOK_MSG *lpMsg, void *hWnd, uint32 wMsgFilterMin, uint32 wMsgFilterMax, uint32 wRemoveMsg)',
)
const TranslateMessage = user32.func('bool __stdcall TranslateMessage(TWOINHUB_HOOK_MSG *lpMsg)')
const DispatchMessageW = user32.func('intptr __stdcall DispatchMessageW(TWOINHUB_HOOK_MSG *lpMsg)')
const GetModuleHandleW = kernel.func('void * __stdcall GetModuleHandleW(str16 lpModuleName)')
const GetCursorPos = user32.func('bool __stdcall GetCursorPos(_Out_ TWOINHUB_HOOK_POINT *lpPoint)')
const WindowFromPoint = user32.func(
  'void * __stdcall WindowFromPoint(TWOINHUB_HOOK_POINT point)',
)
const GetAncestor = user32.func('void * __stdcall GetAncestor(void *hwnd, uint32 gaFlags)')
const GetWindowThreadProcessId = user32.func(
  'uint32 __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32 *lpdwProcessId)',
)

function keyName(vk: number): string | null {
  if (vk >= 0x30 && vk <= 0x39) return String.fromCharCode(vk)
  if (vk >= 0x41 && vk <= 0x5a) return String.fromCharCode(vk)
  if (vk >= 0x70 && vk <= 0x7b) return `F${vk - 0x6f}`
  if (vk >= 0x60 && vk <= 0x69) return `Num${vk - 0x60}`
  switch (vk) {
    case 0x08:
      return 'Backspace'
    case 0x09:
      return 'Tab'
    case 0x0d:
      return 'Enter'
    case 0x13:
      return 'Pause'
    case 0x1b:
      return 'Esc'
    case 0x20:
      return 'Space'
    case 0x21:
      return 'PgUp'
    case 0x22:
      return 'PgDn'
    case 0x23:
      return 'End'
    case 0x24:
      return 'Home'
    case 0x25:
      return 'Left'
    case 0x26:
      return 'Up'
    case 0x27:
      return 'Right'
    case 0x28:
      return 'Down'
    case 0x2c:
      return 'Print'
    case 0x2d:
      return 'Insert'
    case 0x2e:
      return 'Delete'
    case 0x14:
      return 'CapsLock'
    case 0x90:
      return 'NumLock'
    case 0x91:
      return 'ScrollLk'
    case 0x6a:
      return 'Num *'
    case 0x6b:
      return 'Num +'
    case 0x6d:
      return 'Num -'
    case 0x6e:
      return 'Num .'
    case 0x6f:
      return 'Num /'
    case 0xba:
      return ';'
    case 0xbb:
      return '='
    case 0xbc:
      return ','
    case 0xbd:
      return '-'
    case 0xbe:
      return '.'
    case 0xbf:
      return '/'
    case 0xc0:
      return '`'
    case 0xdb:
      return '['
    case 0xdc:
      return '\\'
    case 0xdd:
      return ']'
    case 0xde:
      return "'"
    case 0xa0:
      return 'LShift'
    case 0xa1:
      return 'RShift'
    case 0xa2:
      return 'LCtrl'
    case 0xa3:
      return 'RCtrl'
    case 0xa4:
      return 'LAlt'
    case 0xa5:
      return 'RAlt'
    case 0x5b:
      return 'LWin'
    case 0x5c:
      return 'RWin'
    case 0x10:
      return 'LShift'
    case 0x11:
      return 'LCtrl'
    case 0x12:
      return 'LAlt'
    default:
      return null
  }
}

interface HookState {
  winLock: boolean
  inputActive: boolean
  parentPid: number
  ignoreMouseUntil: number
  downKeys: Set<number>
  captured: ((name: string, down: boolean) => void) | null
}

export class InputHooks {
  private keyHook: unknown = null
  private mouseHook: unknown = null
  private keyProc: bigint | null = null
  private mouseProc: bigint | null = null
  private pumpTimer: NodeJS.Timeout | null = null
  private state: HookState = {
    winLock: false,
    inputActive: false,
    parentPid: 0,
    ignoreMouseUntil: 0,
    downKeys: new Set(),
    captured: null,
  }
  private queue: Array<[string, boolean]> = []
  private flushScheduled = false

  onCaptured(listener: ((name: string, down: boolean) => void) | null): void {
    this.state.captured = listener
  }

  setWinLock(enabled: boolean): boolean {
    this.state.winLock = enabled
    if (!enabled) return true
    if (!this.ensureHooks()) {
      this.state.winLock = false
      return false
    }
    return true
  }

  startInputHook(parentPid: number): boolean {
    this.state.parentPid = parentPid
    this.state.downKeys.clear()
    this.state.ignoreMouseUntil = Date.now() + 250
    this.state.inputActive = true
    if (!this.ensureHooks()) {
      this.state.inputActive = false
      return false
    }
    return true
  }

  stopInputHook(): void {
    this.state.inputActive = false
    this.state.downKeys.clear()
    this.queue.length = 0
    // Mirrors InputHook.Stop(): release the hooks when Win key lock doesn't need them.
    if (!this.state.winLock) this.releaseHooks()
  }

  private ensureHooks(): boolean {
    if (this.keyHook && this.mouseHook) return true
    const module = GetModuleHandleW(null)
    if (!this.keyProc) {
      this.keyProc = koffi.register(
        (nCode: number, wParam: number, lParam: unknown) => this.keyCallback(nCode, wParam, lParam),
        koffi.pointer(LowLevelProc),
      )
    }
    if (!this.mouseProc) {
      this.mouseProc = koffi.register(
        (nCode: number, wParam: number, lParam: unknown) =>
          this.mouseCallback(nCode, wParam, lParam),
        koffi.pointer(LowLevelProc),
      )
    }
    if (!this.keyHook) {
      this.keyHook = SetWindowsHookExW(WH_KEYBOARD_LL, this.keyProc, module, 0)
    }
    if (!this.mouseHook) {
      this.mouseHook = SetWindowsHookExW(WH_MOUSE_LL, this.mouseProc, module, 0)
    }
    if (!this.keyHook && !this.mouseHook) return false
    this.startPump()
    return true
  }

  private startPump(): void {
    if (this.pumpTimer) return
    this.pumpTimer = setInterval(() => this.pump(), 4)
  }

  private releaseHooks(): void {
    if (this.pumpTimer) {
      clearInterval(this.pumpTimer)
      this.pumpTimer = null
    }
    if (this.keyHook) {
      try {
        UnhookWindowsHookEx(this.keyHook)
      } catch {
        // ignore
      }
      this.keyHook = null
    }
    if (this.mouseHook) {
      try {
        UnhookWindowsHookEx(this.mouseHook)
      } catch {
        // ignore
      }
      this.mouseHook = null
    }
  }

  private pump(): void {
    const msg = { hwnd: 0, message: 0, wParam: 0, lParam: 0, time: 0, ptX: 0, ptY: 0 }
    for (let i = 0; i < 50; i++) {
      if (!PeekMessageW(msg, null, 0, 0, PM_REMOVE)) break
      TranslateMessage(msg)
      DispatchMessageW(msg)
    }
    this.flush()
  }

  private flush(): void {
    if (this.queue.length === 0 || !this.state.captured) return
    const pending = this.queue
    this.queue = []
    for (const [name, down] of pending) {
      try {
        this.state.captured(name, down)
      } catch {
        // ignore
      }
    }
  }

  private emit(name: string, down: boolean): void {
    if (!this.state.inputActive) return
    this.queue.push([name, down])
    if (!this.flushScheduled) {
      this.flushScheduled = true
      setImmediate(() => {
        this.flushScheduled = false
        this.flush()
      })
    }
  }

  private keyCallback(nCode: number, wParam: number, lParam: unknown): number | bigint {
    if (nCode >= 0) {
      const msg = Number(wParam)
      const down = msg === WM_KEYDOWN || msg === WM_SYSKEYDOWN
      const up = msg === WM_KEYUP || msg === WM_SYSKEYUP
      if (down || up) {
        const vk = koffi.decode(lParam, 'int32') as number
        if (this.state.winLock && (vk === VK_LWIN || vk === VK_RWIN)) {
          return 1n
        }
        if (this.state.inputActive) {
          const name = keyName(vk)
          if (name) {
            if (down) {
              if (!this.state.downKeys.has(vk)) {
                this.state.downKeys.add(vk)
                this.emit(name, true)
              }
            } else if (this.state.downKeys.delete(vk)) {
              this.emit(name, false)
            }
          }
        }
      }
    }
    return CallNextHookEx(null, nCode, wParam, lParam)
  }

  private mouseCallback(nCode: number, wParam: number, lParam: unknown): number | bigint {
    if (nCode >= 0 && this.state.inputActive) {
      const msg = Number(wParam)
      const map: Record<number, [string, boolean]> = {
        [WM_LBUTTONDOWN]: ['左键', true],
        [WM_LBUTTONUP]: ['左键', false],
        [WM_RBUTTONDOWN]: ['右键', true],
        [WM_RBUTTONUP]: ['右键', false],
        [WM_MBUTTONDOWN]: ['中键', true],
        [WM_MBUTTONUP]: ['中键', false],
      }
      let action = map[msg]
      if (msg === WM_XBUTTONDOWN || msg === WM_XBUTTONUP) {
        const data = koffi.decode(lParam, 8, 'uint32') as number
        const name = ((data >>> 16) & 0xffff) === 2 ? '前进' : '后退'
        action = [name, msg === WM_XBUTTONDOWN]
      }
      if (action) {
        const [name, down] = action
        if (Date.now() >= this.state.ignoreMouseUntil && !this.isCursorOverOwnWindow()) {
          this.emit(name, down)
        }
      }
    }
    return CallNextHookEx(null, nCode, wParam, lParam)
  }

  private isCursorOverOwnWindow(): boolean {
    if (this.state.parentPid === 0) return false
    try {
      const pt = { x: 0, y: 0 }
      if (!GetCursorPos(pt)) return false
      const hwnd = WindowFromPoint(pt)
      if (!hwnd) return false
      const root = GetAncestor(hwnd, 2)
      const target = root || hwnd
      const pid = [0]
      GetWindowThreadProcessId(target, pid)
      return pid[0] === this.state.parentPid
    } catch {
      return false
    }
  }

  dispose(): void {
    this.releaseHooks()
    if (this.keyProc) {
      try {
        koffi.unregister(this.keyProc)
      } catch {
        // ignore
      }
      this.keyProc = null
    }
    if (this.mouseProc) {
      try {
        koffi.unregister(this.mouseProc)
      } catch {
        // ignore
      }
      this.mouseProc = null
    }
    this.state.inputActive = false
    this.state.winLock = false
  }
}
