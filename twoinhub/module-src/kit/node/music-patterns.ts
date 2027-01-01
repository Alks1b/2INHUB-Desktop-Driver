/**
 * Port of the legacy reference MusicPatterns (device 10 + TwoInHub
 * extras used by 凌豹K98Pro; the ET template family is rendered by the frontend
 * only and is not part of the Node engine's supported list).
 */

export type MusicVisual =
  | 'SpectrumBars'
  | 'HueWave'
  | 'Snowfall'
  | 'Ripple'
  | 'Bloom'
  | 'BouncingDrops'
  | 'Clouds'
  | 'Waterfall'
  | 'Rain'
  | 'Pulse'
  | 'MirrorBars'
  | 'LevelMeter'
  | 'PolarBars'
  | 'Waveform'
  | 'RadarSweep'
  | 'BeatSpark'
  | 'Ribbon'
  | 'CenterBurst'
  | 'CornerBurst'
  | 'CenterExpand'
  | 'Aurora'
  | 'Fire'
  | 'Heartbeat'
  | 'Impact'
  | 'Vortex'
  | 'PetalRing'
  | 'Plasma'
  | 'BarsCollide'
  | 'FireField'
  | 'BeatBlocks'
  | 'Scanner'

export type MusicLayout = 'BottomUp' | 'Sweep' | 'Band' | 'Radial' | 'Scatter'

export interface MusicMotion {
  keyCount: number
  anchor: number
  spread: number
  groups: number
  frameMs: number
  blankRatio: number
  chromaGroups: number
  triggerLevel: number
  chromaKeyCount: number
  chromaAnchor: number
  energyKeyGain: number
  minKeysAtSilence: number
  chromaEnergyKeyGain: number
  layout: MusicLayout
  verticalSweep: boolean
}

export interface MusicPattern {
  id: string
  displayName: string
  note: string
  motion: MusicMotion
  visual: MusicVisual
  frameIntervalMs: number
  pageDelayMs: number
  colorSteps: number
  colorWiredOnly: boolean
  solidColors: boolean
}

function motion(init: Partial<MusicMotion> & Pick<MusicMotion, 'keyCount' | 'anchor' | 'spread' | 'groups' | 'frameMs' | 'blankRatio' | 'chromaGroups' | 'triggerLevel'>): MusicMotion {
  return {
    chromaKeyCount: 0,
    chromaAnchor: 0,
    energyKeyGain: 0,
    minKeysAtSilence: 0,
    chromaEnergyKeyGain: -1,
    layout: 'BottomUp',
    verticalSweep: false,
    ...init,
  }
}

function pattern(
  id: string,
  displayName: string,
  note: string,
  m: MusicMotion,
  visual: MusicVisual,
  frameIntervalMs: number,
  extra: Partial<Pick<MusicPattern, 'pageDelayMs' | 'colorSteps' | 'colorWiredOnly' | 'solidColors'>> = {},
): MusicPattern {
  return {
    id,
    displayName,
    note,
    motion: m,
    visual,
    frameIntervalMs,
    pageDelayMs: extra.pageDelayMs ?? 0,
    colorSteps: extra.colorSteps ?? 0,
    colorWiredOnly: extra.colorWiredOnly ?? false,
    solidColors: extra.solidColors ?? false,
  }
}

/** 设备 13 凌豹K98Pro music presets (MusicPatterns.All). */
export const MUSIC_PATTERNS: readonly MusicPattern[] = [
  pattern('m01', '声浪拾级', '频谱柱自底向上生长，低频决定柱高',
    motion({ keyCount: 25, anchor: 46, spread: 116, groups: 3, frameMs: 63, blankRatio: 0.68, chromaGroups: 6, triggerLevel: 0.3, chromaKeyCount: 29, chromaAnchor: 44, energyKeyGain: 0.85, minKeysAtSilence: 6, chromaEnergyKeyGain: 0 }),
    'SpectrumBars', 130, { pageDelayMs: 6 }),
  pattern('m05', '一石千浪', '每下鼓点从中心扩散一圈，到边缘消失',
    motion({ keyCount: 49, anchor: 60, spread: 100, groups: 3, frameMs: 80, blankRatio: 0.2, chromaGroups: 6, triggerLevel: 0.15, energyKeyGain: 0.7, minKeysAtSilence: 10, layout: 'Sweep' }),
    'Ripple', 160, { colorWiredOnly: true }),
  pattern('m11', '双生声柱', '低频居中、向两侧对称生长',
    motion({ keyCount: 60, anchor: 60, spread: 110, groups: 4, frameMs: 120, blankRatio: 0.15, chromaGroups: 8, triggerLevel: 0.2, energyKeyGain: 0.65, minKeysAtSilence: 8, layout: 'Band' }),
    'MirrorBars', 120, { pageDelayMs: 6 }),
  pattern('m12', '声压刻度', '整体响度决定条长，最直白的律动',
    motion({ keyCount: 40, anchor: 60, spread: 110, groups: 2, frameMs: 100, blankRatio: 0.1, chromaGroups: 6, triggerLevel: 0.15, energyKeyGain: 0.8, minKeysAtSilence: 6 }),
    'LevelMeter', 120, { pageDelayMs: 6 }),
  pattern('x03', '声呐扫掠', '旋转扫描线，扫过的扇区按频段留下余晖',
    motion({ keyCount: 70, anchor: 60, spread: 110, groups: 6, frameMs: 65, blankRatio: 0.05, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.85, minKeysAtSilence: 4, layout: 'Radial' }),
    'RadarSweep', 130),
  pattern('x04', '鼓点星火', '每下鼓点随机点亮一批键，快速衰减',
    motion({ keyCount: 50, anchor: 60, spread: 110, groups: 5, frameMs: 65, blankRatio: 0.1, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.9, minKeysAtSilence: 2, layout: 'Scatter' }),
    'BeatSpark', 95),
  pattern('x06', '中心迸发', '整盘从中心向外涌出，重拍更亮',
    motion({ keyCount: 90, anchor: 60, spread: 110, groups: 6, frameMs: 65, blankRatio: 0.05, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.9, minKeysAtSilence: 4, layout: 'Radial' }),
    'CenterBurst', 130),
  pattern('x07', '左隅声涌', '左下角起势的对角扩散，边缘带峰值刻线',
    motion({ keyCount: 48, anchor: 30, spread: 70, groups: 3, frameMs: 110, blankRatio: 0.18, chromaGroups: 6, triggerLevel: 0.2, energyKeyGain: 0.65, minKeysAtSilence: 6, layout: 'Radial' }),
    'CornerBurst', 120),
  pattern('x11', '流光暗涌', '多条正弦干涉的平滑色块流动，声压提高对比',
    motion({ keyCount: 86, anchor: 60, spread: 110, groups: 5, frameMs: 70, blankRatio: 0.05, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.85, minKeysAtSilence: 6, layout: 'Band' }),
    'Plasma', 90),
  pattern('x12', '双潮相击', '频谱柱从左右两侧向中间生长，拍点抬亮',
    motion({ keyCount: 70, anchor: 60, spread: 110, groups: 6, frameMs: 65, blankRatio: 0.05, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.9, minKeysAtSilence: 4, layout: 'Band' }),
    'BarsCollide', 70),
  pattern('x13', '燎原焰舞', '热场向上扩散的火焰，低频加燃料',
    motion({ keyCount: 70, anchor: 44, spread: 86, groups: 4, frameMs: 65, blankRatio: 0.1, chromaGroups: 8, triggerLevel: 0.15, energyKeyGain: 0.85, minKeysAtSilence: 8 }),
    'FireField', 60),
  pattern('x14', '鼓点落格', '每个鼓点冒出 2×2 大方块，快速衰减',
    motion({ keyCount: 70, anchor: 60, spread: 110, groups: 6, frameMs: 60, blankRatio: 0.05, chromaGroups: 10, triggerLevel: 0.1, energyKeyGain: 0.95, minKeysAtSilence: 2, layout: 'Scatter' }),
    'BeatBlocks', 70),
  pattern('x15', '流光巡行', '一条亮棒左右往返，扫过留下余晖',
    motion({ keyCount: 50, anchor: 60, spread: 110, groups: 2, frameMs: 65, blankRatio: 0.05, chromaGroups: 6, triggerLevel: 0.1, energyKeyGain: 0.9, minKeysAtSilence: 2, layout: 'Sweep' }),
    'Scanner', 80),
]

const BY_ID = new Map(MUSIC_PATTERNS.map((p) => [p.id.toLowerCase(), p]))

export function findMusicPattern(id: string | null | undefined): MusicPattern | null {
  if (!id) return null
  return BY_ID.get(id.toLowerCase()) ?? null
}
