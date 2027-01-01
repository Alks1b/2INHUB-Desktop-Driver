import { useEffect } from 'react'

import { TooltipProvider } from '@/components/ui/Tooltip'
import { KeyboardWorkspace } from '@/pages/KeyboardWorkspace'
import { initGifStore } from '@/store/gifStore'
import { disposeSession, initSession, useSession } from '@/store/sessionStore'
import { LINGBAO_G5_MODULE_ID } from './module-meta'

import './styles/keyboard.css'
import './styles/workspace.css'
import './styles/remap.css'
import './styles/settings.css'
import './styles/model-scope.css'

import './styles/power.css'
import './styles/g5-shell-ui.css'

function Workspace() {
  const session = useSession()

  useEffect(() => {
    initSession()
    initGifStore()
    return () => disposeSession()
  }, [])

  if (!session.ready) {
    return (
      <div className="workspace">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在加载键盘配置…</span>
        </div>
      </div>
    )
  }

  if (!session.device || !session.config) {
    return (
      <div className="workspace">
        <div className="home-state">
          <div className="home-state__card">
            <div className="home-state__title">键盘尚未连接</div>
            <div className="home-state__desc">
              请确认键盘已连接后重新进入配置；键盘模块已加载，但当前没有可编辑的设备配置。
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <TooltipProvider>
      <KeyboardWorkspace />
    </TooltipProvider>
  )
}

interface ModuleRegistry {
  register?: (id: string, exports: { Workspace: typeof Workspace }) => void
}

const registry = globalThis as unknown as {
  __2INHUB_REGISTER_MODULE__?: ModuleRegistry['register']
}
registry.__2INHUB_REGISTER_MODULE__?.(LINGBAO_G5_MODULE_ID, { Workspace })

export { Workspace }