import { keyUsageForLabel } from '@shared/bindings'

/**
 * 108-key ANSI keyboard layout used by the mouse remap "键盘 / 组合键" boards.
 * Geometry copied from the keyboard module's BaseBoard (22.5u × 6 rows, absolute u positions).
 * FN1/FN2 are omitted entirely; App stays visible but disabled because its HID usage is not
 * verified for the mouse.
 */
export interface MouseBoardKey {
  id: string
  /** Display label on the keycap. */
  label: string
  /** Keyboard-module target name (App is unsupported by the mouse and rendered disabled). */
  target: string
  /** USB HID keyboard usage (page 0x07), or null for unsupported keys. */
  usage: number | null
  row: number
  x: number
  w: number
  span: number
}

export const MOUSE_BOARD_COLUMNS = 22.5
export const MOUSE_BOARD_ROWS = 6

function displayFor(name: string): string {
  switch (name) {
    case 'ScrollLk':
      return 'Scr'
    case 'Insert':
      return 'Ins'
    case 'Delete':
      return 'Del'
    case 'CapsLock':
      return 'Caps'
    case 'NumLock':
      return 'Num'
    case 'Backspace':
      return 'Back'
    case 'Print':
      return 'Prt'
    case 'Pause':
      return 'Pau'
    case 'Num /':
      return '/'
    case 'Num*':
      return '*'
    case 'Num-':
      return '-'
    case 'Num+':
      return '+'
    case 'Num .':
      return '.'
    case 'Num0':
      return '0'
    case 'Num1':
      return '1'
    case 'Num2':
      return '2'
    case 'Num3':
      return '3'
    case 'Num4':
      return '4'
    case 'Num5':
      return '5'
    case 'Num6':
      return '6'
    case 'Num7':
      return '7'
    case 'Num8':
      return '8'
    case 'Num9':
      return '9'
    case 'Up':
      return '↑'
    case 'Down':
      return '↓'
    case 'Left':
      return '←'
    case 'Right':
      return '→'
    default:
      return name
  }
}

const BOARD_USAGE_ALIAS: Record<string, string> = {
  'Num*': 'Num *',
  'Num-': 'Num -',
  'Num+': 'Num +',
}

function usageForBoardKey(name: string, x: number): number | null {
  if (name === 'App') return null
  // Main Enter and numpad Enter share target name "Enter"; numpad one sits at x ≥ 21.5.
  if (name === 'Enter' && x > 15) return keyUsageForLabel('Num Enter')
  return keyUsageForLabel(BOARD_USAGE_ALIAS[name] ?? name)
}

export const MOUSE_KEY_BOARD: MouseBoardKey[] = (() => {
  const out: MouseBoardKey[] = []
  const k = (name: string, row: number, x: number, w = 1, span = 1) => {
    out.push({
      id: `${name}-${row}-${x}`,
      label: displayFor(name),
      target: name,
      usage: usageForBoardKey(name, x),
      row,
      x,
      w,
      span,
    })
  }

  k('Esc', 0, 0)
  const fX = [2, 3, 4, 5, 6.5, 7.5, 8.5, 9.5, 11, 12, 13, 14]
  for (let i = 0; i < 12; i++) k(`F${i + 1}`, 0, fX[i])
  k('Print', 0, 15.25)
  k('ScrollLk', 0, 16.25)
  k('Pause', 0, 17.25)

  const top = ['`', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=']
  top.forEach((name, i) => k(name, 1, i))
  k('Backspace', 1, 13, 2)
  k('Insert', 1, 15.25)
  k('Home', 1, 16.25)
  k('PgUp', 1, 17.25)
  k('NumLock', 1, 18.5)
  k('Num /', 1, 19.5)
  k('Num*', 1, 20.5)
  k('Num-', 1, 21.5)

  k('Tab', 2, 0, 1.5)
  const qrow = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P']
  qrow.forEach((name, i) => k(name, 2, 1.5 + i))
  k('[', 2, 11.5)
  k(']', 2, 12.5)
  k('\\', 2, 13.5, 1.5)
  k('Delete', 2, 15.25)
  k('End', 2, 16.25)
  k('PgDn', 2, 17.25)
  k('Num7', 2, 18.5)
  k('Num8', 2, 19.5)
  k('Num9', 2, 20.5)
  k('Num+', 2, 21.5, 1, 2)

  k('CapsLock', 3, 0, 1.75)
  const arow = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L']
  arow.forEach((name, i) => k(name, 3, 1.75 + i))
  k(';', 3, 10.75)
  k("'", 3, 11.75)
  k('Enter', 3, 12.75, 2.25)
  k('Num4', 3, 18.5)
  k('Num5', 3, 19.5)
  k('Num6', 3, 20.5)

  k('LShift', 4, 0, 2.25)
  const zrow = ['Z', 'X', 'C', 'V', 'B', 'N', 'M']
  zrow.forEach((name, i) => k(name, 4, 2.25 + i))
  k(',', 4, 9.25)
  k('.', 4, 10.25)
  k('/', 4, 11.25)
  k('RShift', 4, 12.25, 2.75)
  k('Up', 4, 16.25)
  k('Num1', 4, 18.5)
  k('Num2', 4, 19.5)
  k('Num3', 4, 20.5)
  k('Enter', 4, 21.5, 1, 2)

  k('LCtrl', 5, 0, 1.25)
  k('LWin', 5, 1.25, 1.25)
  k('LAlt', 5, 2.5, 1.25)
  k('Space', 5, 3.75, 6.25)
  k('RAlt', 5, 10, 1.25)
  k('RWin', 5, 11.25, 1.25)
  k('App', 5, 12.5, 1.25)
  k('RCtrl', 5, 13.75, 1.25)
  k('Left', 5, 15.25)
  k('Down', 5, 16.25)
  k('Right', 5, 17.25)
  k('Num0', 5, 18.5, 2)
  k('Num .', 5, 20.5)

  return out
})()
