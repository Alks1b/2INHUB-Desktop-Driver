import type { LayerId, RemapProfile } from '@shared/config'
import type { KeymapBindingInput } from '@shared/device'

import { KEY_BY_ID } from '@/data/catalog'
import { canonicalKeyLabel, layerBindingsFor } from '@/data/remap'
import { s99RawValueFor } from '@/data/s99RemapOptions'

/** Serialize one layer of the local remap profile into the Node backend keymap payload. */
export function serializeLayerBindings(
  profile: RemapProfile | undefined,
  layer: LayerId,
): KeymapBindingInput[] {
  const out: KeymapBindingInput[] = []
  for (const { key, binding } of layerBindingsFor(profile, layer)) {
    const keyDef = KEY_BY_ID[key]
    if (!keyDef) continue
    const value = s99RawValueFor(binding.target) ?? binding.value
    out.push({
      key,
      keyLabel: canonicalKeyLabel(key) ?? keyDef.raw,
      category: binding.category,
      target: binding.target,
      label: binding.label,
      ...(binding.macroTrigger
        ? { playMode: binding.macroTrigger.playMode, count: binding.macroTrigger.count }
        : {}),
      ...(value ? { value: [...value] as [number, number, number] } : {}),
    })
  }
  return out
}
