import { MOUSE_MODULE_ID } from '@shared/module-meta'

const MODULE_ASSET_BASE = `twoinhub-module://${encodeURIComponent(MOUSE_MODULE_ID)}/`

export interface MouseAppearance {
  index: number
  name: string
  color: string
  img: string
  blurb: string
}

/** 小米鼠标 X1 两种外观配色（仅影响主页展示外观，不改变鼠标灯光/配置）。 */
export const MOUSE_APPEARANCES: MouseAppearance[] = [
  {
    index: 0,
    name: '白雾',
    color: '#E8EAEE',
    img: `${MODULE_ASSET_BASE}assets/skins/0.png`,
    blurb: '白色机身 · 默认外观',
  },
  {
    index: 1,
    name: '黑墨',
    color: '#2B2C30',
    img: `${MODULE_ASSET_BASE}assets/skins/1.png`,
    blurb: '黑色机身 · 墨色外观',
  },
]
