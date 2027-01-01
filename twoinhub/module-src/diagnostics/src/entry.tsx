import { DiagnosticsPanel } from './DiagnosticsPanel'
import { DIAGNOSTICS_MODULE_ID } from './module-meta'

import './styles/diagnostics.css'

interface ModuleRegistry {
  register?: (id: string, exports: { Diagnostics: typeof DiagnosticsPanel }) => void
}

const registry = globalThis as unknown as {
  __2INHUB_REGISTER_MODULE__?: ModuleRegistry['register']
}
registry.__2INHUB_REGISTER_MODULE__?.(DIAGNOSTICS_MODULE_ID, { Diagnostics: DiagnosticsPanel })

export { DiagnosticsPanel as Diagnostics }
