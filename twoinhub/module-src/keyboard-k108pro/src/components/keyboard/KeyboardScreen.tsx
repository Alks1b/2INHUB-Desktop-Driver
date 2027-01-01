import { useEffect, useState } from 'react'

import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@shared/config'

export interface KeyboardScreenProps {
  connection?: 'usb' | 'wireless'
  capsLock?: boolean
  numLock?: boolean
  className?: string
}

const pad = (value: number) => String(value).padStart(2, '0')

const BLOCK_Y = 97
const BLOCK_W = 27
const BLOCK_H = 29
const BLOCK_GAP = 3
const BLOCK_START_X = 16.5

function blockX(index: number): number {
  return BLOCK_START_X + index * (BLOCK_W + BLOCK_GAP)
}

/**
 * 240×135 keyboard mini-screen UI, mirrored from the 凌豹K98Pro LCD layout:
 * date + gray (unavailable) battery, large clock, and a bottom status row
 * (WIN / wired / 2.4G / A / 1 / lock / knob status).
 */
export function KeyboardScreen({
  connection = 'usb',
  capsLock = false,
  numLock = true,
  className,
}: KeyboardScreenProps) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    // Align ticks to the next second, then update once per second (isolated from keys).
    let timer = 0
    const schedule = () => {
      timer = window.setTimeout(() => {
        setNow(new Date())
        schedule()
      }, 1000 - (Date.now() % 1000) + 10)
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [])

  const dateText = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`
  const timeText = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`

  const wiredActive = connection === 'usb'
  const wirelessActive = connection === 'wireless'

  return (
    <svg
      className={className ? `kb-screen-svg ${className}` : 'kb-screen-svg'}
      viewBox={`0 0 ${SCREEN_WIDTH} ${SCREEN_HEIGHT}`}
      role="img"
      aria-label="键盘小屏：日期、时间与状态指示"
    >
      <defs>
        <linearGradient id="kbs-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#131415" />
          <stop offset="100%" stopColor="#060607" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width={SCREEN_WIDTH} height={SCREEN_HEIGHT} rx="10" fill="url(#kbs-bg)" />

      {/* Top row: date + gray unavailable battery */}
      <text
        x="13"
        y="28"
        fill="#f4f4f4"
        fontSize="18"
        fontWeight="600"
        letterSpacing="0.4"
      >
        {dateText}
      </text>

      <g className="kb-screen__battery" aria-label="电量不可用">
        <rect
          x="198"
          y="11"
          width="28"
          height="16"
          rx="3.5"
          fill="rgba(119,121,124,0.10)"
          stroke="#77797c"
          strokeWidth="2"
        />
        <rect x="228" y="15.5" width="4" height="7" rx="1.5" fill="#77797c" />
      </g>

      {/* Center clock */}
      <text
        x="120"
        y="82"
        textAnchor="middle"
        fill="#f4f4f4"
        fontSize="44"
        fontWeight="600"
        letterSpacing="1.4"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {timeText}
      </text>

      {/* Bottom status row: 7 blocks */}
      <g transform={`translate(${blockX(0)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill="#2f3234" />
        <text
          x={BLOCK_W / 2}
          y="19.2"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="10"
          fontWeight="700"
          letterSpacing="-0.2"
        >
          WIN
        </text>
      </g>

      {/* Block 2: wired connection (USB) */}
      <g transform={`translate(${blockX(1)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill={wiredActive ? '#333638' : '#8a8c8f'} />
        <g
          fill="none"
          stroke={wiredActive ? '#ffffff' : '#e5e6e7'}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.5 6.5v3.2M15.5 6.5v3.2" />
          <rect x="8.5" y="9.7" width="9" height="7.6" rx="2" fill={wiredActive ? '#ffffff' : '#e5e6e7'} stroke="none" />
          <path d="M13 17.3v2.2c0 2.8-4.4 2.6-4.4 5.5" />
        </g>
      </g>

      {/* Block 3: 2.4G connection (inactive while wired) */}
      <g transform={`translate(${blockX(2)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill={wirelessActive ? '#333638' : '#6f7274'} />
        <text
          x={BLOCK_W / 2}
          y="18.6"
          textAnchor="middle"
          fill={wirelessActive ? '#ffffff' : '#f1f2f2'}
          fontSize="7.2"
          fontWeight="700"
          letterSpacing="-0.1"
        >
          2.4G
        </text>
      </g>

      {/* Block 4: Caps Lock */}
      <g transform={`translate(${blockX(3)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill={capsLock ? '#2f3234' : '#8a8c8f'} />
        <text
          x={BLOCK_W / 2}
          y="20.4"
          textAnchor="middle"
          fill="#f6f6f6"
          fontSize="15"
          fontWeight="700"
        >
          A
        </text>
      </g>

      {/* Block 5: Num Lock */}
      <g transform={`translate(${blockX(4)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill={numLock ? '#f5a623' : '#6f7274'} />
        <text
          x={BLOCK_W / 2}
          y="20.4"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="15"
          fontWeight="700"
        >
          1
        </text>
      </g>

      {/* Block 6: lock (unconfirmed, default gray) */}
      <g transform={`translate(${blockX(5)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill="#8a8c8f" />
        <path
          d="M11.2 14.2v-2.4a2.3 2.3 0 0 1 4.6 0v2.4"
          fill="none"
          stroke="#f6f6f6"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <rect x="9.2" y="14.2" width="8.6" height="6.6" rx="1.8" fill="#f6f6f6" />
      </g>

      {/* Block 7: knob status, orange marker with no glyph */}
      <g transform={`translate(${blockX(6)}, ${BLOCK_Y})`}>
        <rect width={BLOCK_W} height={BLOCK_H} rx="5" fill="#f4b221" />
      </g>
    </svg>
  )
}