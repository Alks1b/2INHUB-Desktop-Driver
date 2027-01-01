/**
 * Full-screen frosted curtain sweep, identical to the shell's home <-> module transition
 * (see .page-transition in shell.css / App.tsx timings).
 *
 * Sequence: cover (slide up, 240ms) -> swap content while fully covered -> wait for the
 * new content to be ready -> reveal (slide off, 460ms) -> remove.
 * Only one curtain runs at a time; callers wait for `curtainBusy()` to clear.
 */

const COVER_MS = 240
const REVEAL_MS = 460

let busy = false

export function waitForCurtainIdle(): Promise<void> {
  if (!busy) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = window.setInterval(() => {
      if (!busy) {
        window.clearInterval(timer)
        resolve()
      }
    }, 30)
  })
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

export async function playCurtain(swap: () => void, waitReady?: () => Promise<void>): Promise<void> {
  const frame = document.querySelector<HTMLElement>('.app-frame')
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!frame || reduce) {
    busy = true
    try {
      swap()
      await waitReady?.()
    } finally {
      busy = false
    }
    return
  }
  while (busy) await sleep(40)
  busy = true
  const el = document.createElement('div')
  el.className = 'page-transition page-transition--cover'
  el.setAttribute('aria-hidden', 'true')
  frame.appendChild(el)

  try {
    await sleep(COVER_MS)
    swap()
    await waitReady?.()
  } finally {
    el.className = 'page-transition page-transition--reveal'
    await sleep(REVEAL_MS)
    el.remove()
    busy = false
  }
}
