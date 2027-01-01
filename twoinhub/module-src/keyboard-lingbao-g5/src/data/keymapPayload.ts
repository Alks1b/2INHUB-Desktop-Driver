import type { LayerId, RemapProfile } from '@shared/config'
import type { KeymapBindingInput } from '@shared/device'

import { catalogFor } from '@/data/catalog'
import { canonicalKeyLabel, layerBindingsFor } from '@/data/remap'

/** Serialize one layer of the local remap profile into the Node backend keymap payload. */
export function serializeLayerBindings(
  profile: RemapProfile | undefined,
  layer: LayerId,
  modelKey?: string | null,
): KeymapBindingInput[] {
  const out: KeymapBindingInput[] = []
  const keyById = catalogFor(modelKey ?? undefined).keyById
  for (const { key, binding } of layerBindingsFor(profile, layer)) {
    const keyDef = keyById[key]
    if (!keyDef) continue
    out.push({
      key,
      keyLabel: canonicalKeyLabel(key, modelKey) ?? keyDef.raw,
      category: binding.category,
      target: binding.target,
      label: binding.label,
      ...(binding.macroTrigger
        ? { playMode: binding.macroTrigger.playMode, count: binding.macroTrigger.count }
        : {}),
    })
  }
  return out
}
