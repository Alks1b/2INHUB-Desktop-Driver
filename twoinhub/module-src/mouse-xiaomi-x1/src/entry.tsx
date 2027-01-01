import { useLayoutEffect } from 'react'

import { TooltipProvider } from '@/components/ui/Tooltip'
import { MOUSE_MODULE_ID } from '@shared/module-meta'
import { MouseWorkspace } from './pages/MouseWorkspace'
import { disposeSession, initSession, useSession } from './store/sessionStore'

import './styles/mouse.css'
import './styles/mouse-macro.css'

function Workspace() {
  const session = useSession()

  // Layout effect: hydrate from the cached snapshot before first paint so there is no spinner
  // frame and MouseWorkspace mounts straight into the 'loading' (locked) state.
  useLayoutEffect(() => {
    initSession()
    return () => disposeSession()
  }, [])

  if (!session.config && (!session.ready || session.loading)) {
    return (
      <div className="mouse-root workspace">
        <div className="home-state">
          <span className="home-state__spinner" />
          <span>正在加载小米鼠标 X1 配置…</span>
        </div>
      </div>
    )
  }

  return (
    <TooltipProvider>
      <MouseWorkspace />
    </TooltipProvider>
  )
}

const registry = globalThis as unknown as {
  __2INHUB_REGISTER_MODULE__?: (id: string, exports: { Workspace: typeof Workspace }) => void
}
registry.__2INHUB_REGISTER_MODULE__?.(MOUSE_MODULE_ID, { Workspace })

export { Workspace }
