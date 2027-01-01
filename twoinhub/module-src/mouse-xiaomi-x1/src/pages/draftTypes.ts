/**
 * Unified button draft override: holds the exact hardware tuple (`type, code, param1, param2`)
 * that will be written on 「保存」 — including hardware macro trigger tuples (`type 4..7`).
 */
export interface DraftOverride {
  type: number
  code: number
  param1: number
  param2: number
  label: string
}
