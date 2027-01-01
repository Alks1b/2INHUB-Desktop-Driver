import type { CSSProperties } from 'react'
import { Bell, Info, Package, Palette, Settings } from 'lucide-react'

import {
  openModulesPage,
  openSettingsCategory,
  openThemePage,
  type SettingsCategory,
} from '@/store/sessionStore'

export type SettingsCenterTab = 'settings' | 'theme' | 'modules'
export type SettingsCenterNavTab = SettingsCenterTab | 'notifications' | 'about'

const TABS: Array<{
  id: SettingsCenterNavTab
  label: string
  icon: typeof Settings
}> = [
  { id: 'theme', label: '主题与外观', icon: Palette },
  { id: 'modules', label: '模块配置', icon: Package },
  { id: 'settings', label: '基础设置', icon: Settings },
  { id: 'notifications', label: '消息通知', icon: Bell },
  { id: 'about', label: '关于驱动', icon: Info },
]

export function navTabForSettingsCategory(category: SettingsCategory): SettingsCenterNavTab {
  return category === 'general' ? 'settings' : category
}

export function openSettingsCenterTab(tab: SettingsCenterNavTab): void {
  if (tab === 'settings') openSettingsCategory('general')
  else if (tab === 'notifications') openSettingsCategory('notifications')
  else if (tab === 'about') openSettingsCategory('about')
  else if (tab === 'theme') openThemePage()
  else openModulesPage()
}

export function SettingsCenterNav({ active }: { active: SettingsCenterNavTab }) {
  const activeIndex = Math.max(
    0,
    TABS.findIndex((item) => item.id === active),
  )
  const style = {
    '--settings-center-index': activeIndex,
  } as CSSProperties

  return (
    <nav className="settings-center-nav" aria-label="设置中心分区" style={style}>
      <span className="settings-center-nav__thumb" aria-hidden="true" />
      {TABS.map((item) => {
        const Icon = item.icon
        const isActive = item.id === active
        return (
          <button
            key={item.id}
            type="button"
            className={`settings-center-nav__tab${isActive ? ' is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            data-settings-center-tab={item.id}
            onClick={() => openSettingsCenterTab(item.id)}
          >
            <Icon size={17} strokeWidth={1.9} />
            {item.label}
          </button>
        )
      })}
    </nav>
  )
}