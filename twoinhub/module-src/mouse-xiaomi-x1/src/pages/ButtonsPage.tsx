import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  Check,
  CircleStop,
  Computer,
  Crosshair,
  Home,
  Keyboard,
  Layers,
  Mail,
  Moon,
  MousePointer,
  MousePointerClick,
  Music,
  Pencil,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Square,
  Star,
  SunMedium,
  Undo2,
  Upload,
  Volume1,
  Volume2,
  VolumeX,
  Workflow,
  X,
} from 'lucide-react'

import { Tooltip } from '@/components/ui/Tooltip'
import {
  MOUSE_ACTION_CATALOG,
  buildKeyboardComboOption,
  defaultActionForSlot,
  isMacroTupleType,
  macroSlotNumberFromTuple,
  type BindingGroup,
  type MouseActionOption,
} from '@shared/bindings'
import {
  createMacroSlots,
  isMacroSendable,
  macroHardwareSyncIssues,
  macroSlotIndex,
  macroSummary,
  macroTupleLabel,
  type MacroBindingMap,
  type MouseMacro,
} from '@shared/macros'
import { MOUSE_BUTTON_SLOTS, profileDisplayNo, type MouseParams } from '@shared/config'
import type { DraftOverride } from './draftTypes'
import { MousePair } from '../components/MousePair'
import { MacroSpaceBar } from '../components/MacroSpaceBar'
import { MouseKeyBoard } from '../components/MouseKeyBoard'
import { MouseLibraryStage } from '../components/MouseLibraryStage'
import {
  MOUSE_KEY_BOARD,
  type MouseBoardKey,
} from '../data/keyboardBoard'
import { errorMessage, toast } from '../store/toast'

export type { DraftOverride }

const GROUPS: Array<{ group: BindingGroup; label: string; icon: typeof MousePointer }> = [
  { group: 'mouse', label: '常规', icon: MousePointer },
  { group: 'dpi', label: 'DPI', icon: Crosshair },
  { group: 'keyboard', label: '键盘', icon: Keyboard },
  { group: 'combo', label: '组合键', icon: Layers },
  { group: 'media', label: '多媒体', icon: Music },
  { group: 'macro', label: '宏', icon: Workflow },
]

/** Device Xiaomi driver combo model: Ctrl/Shift/Alt/Win modifiers (multi-select) + one key. */
const COMBO_MODIFIERS: ReadonlyArray<{ label: string; bit: number; usage: number }> = [
  { label: 'Ctrl', bit: 0x01, usage: 0xe0 },
  { label: 'Shift', bit: 0x02, usage: 0xe1 },
  { label: 'Alt', bit: 0x04, usage: 0xe2 },
  { label: 'Win', bit: 0x08, usage: 0xe3 },
]
const COMBO_MODIFIER_BIT_BY_USAGE: Record<number, number> = {
  0xe0: 0x01,
  0xe1: 0x02,
  0xe2: 0x04,
  0xe3: 0x08,
}

export interface ButtonsPageProps {
  config: MouseParams
  overrides: Record<number, DraftOverride>
  selectedButtonId: number
  onSelectButton: (id: number) => void
  onStageAction: (buttonId: number, option: MouseActionOption) => void
  onStageMacro: (buttonId: number, macro: MouseMacro) => void
  onStageDefaults: () => void
  macros: MouseMacro[]
  macroBindings: MacroBindingMap
  onOpenMacroTab: (macroId?: string) => void
  onClearDraft: () => void
  onSaveDraft: () => Promise<void>
  onRequestProfile?: (profileId: number) => void
  savingDraft: boolean
}

/** Mouse key glyph copied from the keyboard module (highlights left / middle / right button). */
function MouseButtonGlyph({ button }: { button: 'left' | 'middle' | 'right' }) {
  return (
    <svg
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="3" width="12" height="18" rx="6" />
      {button === 'left' && (
        <path d="M11.7 3.1V10H6.1V9a6 6 0 0 1 5.6-5.9Z" fill="currentColor" stroke="none" />
      )}
      {button === 'right' && (
        <path d="M12.3 3.1V10h5.6V9a6 6 0 0 0-5.6-5.9Z" fill="currentColor" stroke="none" />
      )}
      {button === 'middle' && (
        <rect x="10.7" y="4.8" width="2.6" height="4.6" rx="1.3" fill="currentColor" stroke="none" />
      )}
      <path d="M12 3v7" />
      <path d="M6 10.5h12" />
    </svg>
  )
}

/** DPI step glyph: crosshair ring + plus/minus, same visual language as the keyboard brightness glyphs. */
function DpiStepGlyph({ kind }: { kind: 'add' | 'sub' }) {
  return (
    <svg
      width={17}
      height={17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="4.2" />
      <path d="M10 2.8v2.2M10 15v2.2M2.8 10H5M15 10h2.2" />
      {kind === 'add' ? <path d="M17 17v6M14 20h6" /> : <path d="M14 20h6" />}
    </svg>
  )
}

function ActionGlyph({ opt }: { opt: MouseActionOption }): ReactNode {
  switch (opt.id) {
    case 'mouse-left': return <MouseButtonGlyph button="left" />
    case 'mouse-right': return <MouseButtonGlyph button="right" />
    case 'mouse-middle': return <MouseButtonGlyph button="middle" />
    case 'mouse-back': return <ArrowLeft size={17} strokeWidth={2} aria-hidden="true" />
    case 'mouse-forward': return <ArrowRight size={17} strokeWidth={2} aria-hidden="true" />
    case 'mouse-doubleclick': return <MousePointerClick size={17} strokeWidth={2} aria-hidden="true" />
    case 'dpi-add': return <DpiStepGlyph kind="add" />
    case 'dpi-sub': return <DpiStepGlyph kind="sub" />
    case 'dpi-loop': return <RefreshCw size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-cd': return <Play size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-b7': return <Square size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-b6': return <SkipBack size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-b5': return <SkipForward size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-ea': return <Volume1 size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-e9': return <Volume2 size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-e2': return <VolumeX size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-223': return <Home size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-227': return <RefreshCw size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-226': return <CircleStop size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-224': return <ArrowLeft size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-225': return <ArrowRight size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-22a': return <Star size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-221': return <Search size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-194': return <Computer size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-192': return <Calculator size={17} strokeWidth={2} aria-hidden="true" />
    case 'media-18a': return <Mail size={17} strokeWidth={2} aria-hidden="true" />
    case 'system-power': return <Power size={17} strokeWidth={2} aria-hidden="true" />
    case 'system-sleep': return <Moon size={17} strokeWidth={2} aria-hidden="true" />
    case 'system-wake': return <SunMedium size={17} strokeWidth={2} aria-hidden="true" />
    default: return opt.group === 'mouse'
      ? <MousePointer size={17} strokeWidth={2} aria-hidden="true" />
      : <Keyboard size={17} strokeWidth={2} aria-hidden="true" />
  }
}

type DragPayload = { kind: 'action'; optionId: string } | { kind: 'macro'; macroId: string }

const DND_MIME = 'application/x-2inhub-mouse-action'

export function ButtonsPage({
  config,
  overrides,
  selectedButtonId,
  onSelectButton,
  onStageAction,
  onStageMacro,
  onStageDefaults,
  macros,
  macroBindings,
  onOpenMacroTab,
  onClearDraft,
  onSaveDraft,
  savingDraft,
}: ButtonsPageProps) {
  const [group, setGroup] = useState<BindingGroup>('mouse')
  const [comboMask, setComboMask] = useState(0)
  const [comboKey, setComboKey] = useState<{ usage: number; label: string } | null>(null)
  const libraryRef = useRef<HTMLDivElement | null>(null)

  const macroSlots = useMemo(() => createMacroSlots(macros), [macros])

  // Combo draft belongs to the previously selected mouse button.
  useEffect(() => {
    setComboMask(0)
    setComboKey(null)
  }, [selectedButtonId])

  const effectiveTuple = (buttonId: number): { type: number; code: number; param1: number; param2: number } => {
    if (overrides[buttonId]) return overrides[buttonId]
    const b = config.buttons.find((item) => item.buttonId === buttonId)
    return b
      ? { type: b.type, code: b.code, param1: b.param1, param2: b.param2 }
      : { type: 1, code: buttonId, param1: 0, param2: 0 }
  }

  const effectiveLabel = (buttonId: number): string => {
    const t = effectiveTuple(buttonId)
    if (isMacroTupleType(t.type)) return macroTupleLabel(t.type, t.code, t.param1, t.param2, macros)
    if (overrides[buttonId]) return overrides[buttonId].label
    return config.buttons.find((b) => b.buttonId === buttonId)?.label ?? ''
  }

  // Bound counts for the active profile (draft-aware, derived from hardware-mirroring tuples).
  const currentProfileBoundCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    const map = new Map<number, { type: number; code: number; param1: number; param2: number }>()
    for (const b of config.buttons) map.set(b.buttonId, { type: b.type, code: b.code, param1: b.param1, param2: b.param2 })
    for (const [k, o] of Object.entries(overrides)) {
      map.set(Number(k), { type: o.type, code: o.code, param1: o.param1, param2: o.param2 })
    }
    for (const t of map.values()) {
      if (!isMacroTupleType(t.type)) continue
      const slot = macroSlotNumberFromTuple(t.type, t.code, t.param1)
      if (slot === null) continue
      const id = `M${slot}`
      counts[id] = (counts[id] ?? 0) + 1
    }
    return counts
  }, [config.buttons, overrides])

  const totalBoundCountsAllProfiles = useMemo(() => {
    const counts: Record<string, number> = { ...currentProfileBoundCounts }
    // Count other profiles from macroBindings map excluding current profile (avoid double count).
    for (const [pk, perButton] of Object.entries(macroBindings)) {
      if (Number(pk) === config.profileId) continue
      for (const binding of Object.values(perButton)) {
        counts[binding.macroId] = (counts[binding.macroId] ?? 0) + 1
      }
    }
    return counts
  }, [currentProfileBoundCounts, macroBindings, config.profileId])

  const bindingButtons = MOUSE_BUTTON_SLOTS.map((slot) => ({
    profileId: config.profileId,
    buttonId: slot.id,
    type: effectiveTuple(slot.id).type,
    code: effectiveTuple(slot.id).code,
    param1: effectiveTuple(slot.id).param1,
    param2: effectiveTuple(slot.id).param2,
    label: effectiveLabel(slot.id),
  }))

  const filteredOptions = useMemo(
    () => MOUSE_ACTION_CATALOG.filter((a) => a.group === group),
    [group],
  )

  const dirtyCount = Object.keys(overrides).length
  const selectedLabel = MOUSE_BUTTON_SLOTS.find((s) => s.id === selectedButtonId)?.label ?? ''
  const groupIndex = Math.max(0, GROUPS.findIndex((g) => g.group === group))
  const showBoard = group === 'keyboard' || group === 'combo'
  const selectedTuple = effectiveTuple(selectedButtonId)
  const selectedIsDirty = Boolean(overrides[selectedButtonId])
  const selectedDefault = defaultActionForSlot(selectedButtonId)
  const selectedHardware = config.buttons.find((b) => b.buttonId === selectedButtonId)
  const selectedIsDefault = Boolean(
    selectedHardware &&
      selectedHardware.type === selectedDefault.type &&
      selectedHardware.code === selectedDefault.code &&
      selectedHardware.param1 === selectedDefault.param1 &&
      selectedHardware.param2 === selectedDefault.param2,
  )
  const canResetSelected = !savingDraft && (selectedIsDirty || !selectedIsDefault)
  const logStatusText = selectedIsDirty
    ? '修改已暂存，写入后生效'
    : dirtyCount > 0
      ? `另有 ${dirtyCount} 个按键修改待写入`
      : selectedIsDefault
        ? '当前按键为默认功能'
        : '当前按键已自定义'

  const keyboardActiveUsages = useMemo(() => {
    const set = new Set<number>()
    if (selectedTuple.type === 2 && selectedTuple.param1 === 0) set.add(selectedTuple.code)
    return set
  }, [selectedTuple.type, selectedTuple.code, selectedTuple.param1])

  const comboActiveUsages = useMemo(() => {
    const set = new Set<number>()
    for (const mod of COMBO_MODIFIERS) if (comboMask & mod.bit) set.add(mod.usage)
    if (comboKey) set.add(comboKey.usage)
    return set
  }, [comboMask, comboKey])

  const handleKeyboardPick = (key: MouseBoardKey) => {
    if (key.usage === null) return
    const option = buildKeyboardComboOption(key.usage, 0)
    if (!option) {
      toast(`鼠标暂不支持「${key.label}」键`, 'info', 2400)
      return
    }
    onStageAction(selectedButtonId, option)
    toast(`已将「${option.label}」加入 ${selectedLabel} 草稿，点击「写入鼠标」后生效`, 'info', 2400)
  }

  const toggleComboModifier = (bit: number) => {
    setComboMask((prev) => prev ^ bit)
  }

  const handleComboPick = (key: MouseBoardKey) => {
    const usage = key.usage
    if (usage === null) return
    const bit = COMBO_MODIFIER_BIT_BY_USAGE[usage]
    if (bit !== undefined) {
      toggleComboModifier(bit)
      return
    }
    if (usage >= 0xe4 && usage <= 0xe7) {
      toast('组合键修饰键固定为 CTRL / SHIFT / ALT / WIN，请使用上方修饰键按钮', 'info', 2600)
      return
    }
    const catalogLabel = MOUSE_ACTION_CATALOG.find(
      (a) => a.group === 'keyboard' && a.code === usage,
    )?.label
    setComboKey({ usage, label: catalogLabel ?? key.label })
  }

  const applyCombo = () => {
    if (!comboKey) {
      toast('请先在下方键盘选择一个按键', 'info', 2400)
      return
    }
    const option = buildKeyboardComboOption(comboKey.usage, comboMask)
    if (!option) {
      toast('无法生成该组合键', 'error', 2400)
      return
    }
    onStageAction(selectedButtonId, option)
    toast(`已将「${option.label}」加入 ${selectedLabel} 草稿，点击「写入鼠标」后生效`, 'info', 2400)
  }

  const macroBindability = (macro: MouseMacro): { canBind: boolean; reason: string } => {
    if (macro.entries.length === 0) return { canBind: false, reason: '空宏不可绑定，请先在「宏编辑」中录制动作' }
    if (!isMacroSendable(macro)) return { canBind: false, reason: '宏不可发送：需包含至少一个按下动作且所有键位可识别' }
    const issues = macroHardwareSyncIssues(macro)
    if (issues.length > 0) return { canBind: false, reason: `含设备暂不支持的动作：${issues[0]}${issues.length > 1 ? ` 等 ${issues.length} 项` : ''}` }
    return { canBind: true, reason: '已验证支持设备端写入；点击加入草稿，「写入鼠标」后写入鼠标' }
  }

  const readDragPayload = (event: DragEvent): DragPayload | null => {
    try {
      const raw = event.dataTransfer.getData(DND_MIME) || event.dataTransfer.getData('text/plain')
      if (!raw) return null
      const parsed = JSON.parse(raw) as DragPayload
      if (parsed && (parsed.kind === 'action' || parsed.kind === 'macro')) return parsed
      return null
    } catch {
      return null
    }
  }

  const assignPayloadToButton = (buttonId: number, payload: DragPayload) => {
    if (payload.kind === 'action') {
      const opt = MOUSE_ACTION_CATALOG.find((a) => a.id === payload.optionId)
      if (opt) onStageAction(buttonId, opt)
      return
    }
    const macro = macroSlots.find((m) => m.id === payload.macroId)
    if (!macro) return
    const info = macroBindability(macro)
    if (info.canBind) onStageMacro(buttonId, macro)
    else toast(info.reason, 'info', 3600)
  }

  const handleStageDrop = (buttonId: number, event: DragEvent) => {
    event.preventDefault()
    const payload = readDragPayload(event)
    if (payload) assignPayloadToButton(buttonId, payload)
  }

  return (
    <div className="mouse-section mouse-section--remap">
      <div className="mouse-preview-band">
        <div className="mouse-remap-stage" data-testid="mouse-remap-stage">
          <MousePair
            topCallouts
            bottomLabels
            buttons={bindingButtons}
            selectedButtonId={selectedButtonId}
            onSelectButton={onSelectButton}
            led={{ ...config.lighting, color: config.stages.find((s) => s.id === config.activeStageId)?.color ?? config.lighting.color }}
            interactive
            onDropButton={(id, event) => handleStageDrop(id, event)}
          />
        </div>
      </div>

      {/* Group capsule tabs (shared workspace style with sliding thumb) */}
      <div
        className="mouse-modes lighting__modes mouse-category-tabs"
        role="tablist"
        aria-label="功能分类"
        style={{ '--mode-active-index': groupIndex } as CSSProperties}
      >
        <span className="mouse-modes__thumb mode-thumb" aria-hidden="true" />
        {GROUPS.map((item) => (
          <button
            key={item.group}
            type="button"
            role="tab"
            aria-selected={group === item.group}
            className={`mouse-mode-tab${group === item.group ? ' is-active' : ''}`}
            onClick={() => {
              if (item.group === group) return
              setGroup(item.group)
              setComboMask(0)
              setComboKey(null)
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <section className="mouse-editor lighting__editor mouse-editor--remap" aria-label="按键指派">
        <div className="mouse-editor__grid">
          {/* 左栏：指派日志（对齐键盘 RemapPage 左栏） */}
          <div className="mouse-remap-col mouse-remap-log">
            <div className="mouse-remap-col__title">
              <h3>指派日志</h3>
              <span className="mouse-mini-pill">{MOUSE_BUTTON_SLOTS.length} 项</span>
            </div>
            <div className="mouse-remap-log__body">
              <div className="mouse-remap-log__summary">
                <div className="mouse-remap-log__selection">
                  <span className="mouse-remap-log__keycap">{selectedLabel || '按键'}</span>
                  <span className="mouse-remap-log__arrow">→</span>
                  <strong className="mouse-remap-log__target">
                    {effectiveLabel(selectedButtonId) || '默认功能'}
                  </strong>
                  <span className="mouse-remap-log__layer">板载配置 {profileDisplayNo(config.profileId, config.profileIds)}</span>
                </div>
                <p className="mouse-remap-log__status" role="status" aria-live="polite">
                  {logStatusText}
                </p>
              </div>
              <div className="mouse-remap-log__head">
                <span>按键</span>
                <span>当前绑定</span>
              </div>
              <div className="mouse-remap-log__list" role="list">
                {MOUSE_BUTTON_SLOTS.map((slot) => {
                  const isSelected = slot.id === selectedButtonId
                  const dirty = Boolean(overrides[slot.id])
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      role="listitem"
                      className={`mouse-remap-log__row${isSelected ? ' is-selected' : ''}`}
                      aria-pressed={isSelected}
                      onClick={() => onSelectButton(slot.id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => handleStageDrop(slot.id, e)}
                    >
                      <span className="mouse-remap-log__row-key">{slot.label}</span>
                      <span className="mouse-remap-log__arrow">→</span>
                      <span className="mouse-remap-log__row-target">{effectiveLabel(slot.id) || '—'}</span>
                      {dirty && <span className="mouse-remap-log__row-flag">草稿</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* 中栏：功能库（键盘/组合键直接展示全键盘；其余分类为键盘同款磁贴） */}
          <div className="mouse-remap-col mouse-remap-library" ref={libraryRef}>
            <MouseLibraryStage
              group={group}
              header={
                !showBoard ? (
                  <div className="mouse-remap-col__title">
                    <h3>功能库</h3>
                    <span className="mouse-mini-pill">
                      {group === 'macro' ? macroSlots.length : filteredOptions.length} 项
                    </span>
                    {group === 'macro' && <MacroSpaceBar macros={macros} />}
                  </div>
                ) : null
              }
            >
            {group === 'keyboard' ? (
              <div className="mouse-library-body mouse-library-body--board" data-library-board="keyboard">
                <MouseKeyBoard
                  keys={MOUSE_KEY_BOARD}
                  activeUsages={keyboardActiveUsages}
                  onPick={handleKeyboardPick}
                />
              </div>
            ) : group === 'combo' ? (
              <div className="mouse-combo-layout" data-library-board="combo">
                <div className="mouse-combo-bar">
                  <div className="mouse-combo-toggles" role="group" aria-label="组合键修饰键">
                    {COMBO_MODIFIERS.map((mod) => {
                      const active = (comboMask & mod.bit) !== 0
                      return (
                        <Tooltip key={mod.label} content={`${mod.label} 修饰键（可多选）`}>
                          <button
                            type="button"
                            className={`mouse-combo-mod${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            onClick={() => toggleComboModifier(mod.bit)}
                          >
                            <span className="mouse-combo-mod__mark" aria-hidden="true">
                              {active && <Check size={9} strokeWidth={2.8} />}
                            </span>
                            {mod.label}
                          </button>
                        </Tooltip>
                      )
                    })}
                    <Tooltip content="不附加修饰键，仅使用单个按键">
                      <button
                        type="button"
                        className={`mouse-combo-mod mouse-combo-mod--none${comboMask === 0 ? ' is-active' : ''}`}
                        aria-pressed={comboMask === 0}
                        onClick={() => setComboMask(0)}
                      >
                        <span className="mouse-combo-mod__mark" aria-hidden="true">
                          {comboMask === 0 && <Check size={9} strokeWidth={2.8} />}
                        </span>
                        无
                      </button>
                    </Tooltip>
                  </div>
                  <div
                    className={`mouse-combo-key${comboKey ? ' is-filled' : ''}`}
                    data-combo-key={comboKey ? comboKey.label : ''}
                  >
                    {comboKey ? (
                      <>
                        <span className="mouse-combo-key__label">{comboKey.label}</span>
                        <Tooltip content="清除当前按键">
                          <button
                            type="button"
                            className="mouse-combo-key__clear"
                            aria-label="清除当前按键"
                            onClick={() => setComboKey(null)}
                          >
                            <X size={11} strokeWidth={2.4} aria-hidden="true" />
                          </button>
                        </Tooltip>
                      </>
                    ) : (
                      <span className="mouse-combo-key__placeholder">请点击下方键盘选择按键</span>
                    )}
                  </div>
                  <Tooltip content={!comboKey ? '请先在下方键盘选择一个按键' : '将修饰键 + 按键加入当前按键草稿'}>
                    <button
                      type="button"
                      className="mouse-combo-apply"
                      disabled={savingDraft || !comboKey}
                      onClick={applyCombo}
                    >
                      生效
                    </button>
                  </Tooltip>
                </div>
                <div className="mouse-library-body mouse-library-body--combo">
                  <MouseKeyBoard
                    keys={MOUSE_KEY_BOARD}
                    activeUsages={comboActiveUsages}
                    onPick={handleComboPick}
                    ariaLabel="组合键键盘"
                  />
                </div>
              </div>
            ) : (
              <div className="mouse-library-body">
                {group === 'macro' ? (
                  <div className="mouse-macro-tiles" role="group" aria-label="宏列表">
                    {macroSlots.map((macro) => {
                      const t = selectedTuple
                      const curSlot = macroSlotNumberFromTuple(t.type, t.code, t.param1)
                      const isCurrent = curSlot !== null && curSlot === macroSlotIndex(macro.id)
                      const bound = currentProfileBoundCounts[macro.id] ?? 0
                      const totalBound = totalBoundCountsAllProfiles[macro.id] ?? 0
                      const info = macroBindability(macro)
                      const isEmpty = macro.entries.length === 0
                      const displayName = macro.name.trim() || `宏 ${macroSlotIndex(macro.id) ?? ''}`
                      const tip = info.canBind
                        ? `${displayName}：点击加入草稿，保存后写入鼠标；当前档已绑 ${bound} 个键（全档共 ${totalBound} 个）`
                        : info.reason
                      return (
                        <div
                          key={macro.id}
                          className={`mouse-macro-assign-tile${isCurrent ? ' is-active' : ''}${!info.canBind ? ' is-empty' : ''}`}
                          data-macro-tile={macro.id}
                          data-macro-empty={isEmpty ? 'true' : undefined}
                          data-macro-bound={isCurrent ? 'true' : undefined}
                          draggable={info.canBind}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'copy'
                            e.dataTransfer.setData(DND_MIME, JSON.stringify({ kind: 'macro', macroId: macro.id } satisfies DragPayload))
                            e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'macro', macroId: macro.id } satisfies DragPayload))
                          }}
                        >
                          <Tooltip content={tip}>
                            <button
                              type="button"
                              className="mouse-macro-assign-tile__main"
                              aria-disabled={!info.canBind}
                              aria-pressed={isCurrent}
                              aria-label={`绑定${displayName}到「${selectedLabel}」`}
                              onClick={() => {
                                if (!info.canBind) {
                                  toast(info.reason, 'info', 3400)
                                  return
                                }
                                onStageMacro(selectedButtonId, macro)
                              }}
                            >
                              <span className="mouse-macro-assign-tile__top">
                                <Workflow size={13} strokeWidth={2} aria-hidden="true" />
                                <span className="mouse-macro-assign-tile__name">{displayName}</span>
                                {bound > 0 && <span className="mouse-macro-assign-tile__bound" title={`当前档 ${bound} 个 / 全档 ${totalBound} 个`}>绑{bound}</span>}
                              </span>
                              <span className="mouse-macro-assign-tile__meta">
                                {isCurrent ? '✓ 当前草稿绑定' : info.canBind ? macroSummary(macro) : isEmpty ? '空槽位 · 禁绑' : '动作需调整'}
                              </span>
                            </button>
                          </Tooltip>
                          <Tooltip content={`编辑${displayName}`}>
                            <button
                              type="button"
                              className="mouse-macro-assign-tile__edit"
                              aria-label={`编辑${displayName}`}
                              onClick={() => onOpenMacroTab(macro.id)}
                            >
                              <Pencil size={12} strokeWidth={2} aria-hidden="true" />
                            </button>
                          </Tooltip>
                        </div>
                      )
                    })}
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="mouse-action-empty">该分类暂无可用功能。</div>
                ) : (
                  <div className="mouse-action-grid">
                    {filteredOptions.map((opt) => {
                      const isCurrent =
                        !isMacroTupleType(selectedTuple.type) &&
                        selectedTuple.type === opt.type &&
                        selectedTuple.code === opt.code &&
                        selectedTuple.param1 === opt.param1 &&
                        selectedTuple.param2 === opt.param2
                      const tip = opt.hint
                        ? `将「${selectedLabel}」设为 ${opt.label}：${opt.hint}（点击指派，也可拖到鼠标热区或左侧按键行）`
                        : `将「${selectedLabel}」设为 ${opt.label}（点击指派，也可拖到鼠标热区或左侧按键行）`
                      return (
                        <Tooltip key={opt.id} content={tip}>
                          <button
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.effectAllowed = 'copy'
                              e.dataTransfer.setData(DND_MIME, JSON.stringify({ kind: 'action', optionId: opt.id } satisfies DragPayload))
                              e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'action', optionId: opt.id } satisfies DragPayload))
                            }}
                            className={`mouse-action-item${isCurrent ? ' is-active' : ''}`}
                            aria-pressed={isCurrent}
                            onClick={() => onStageAction(selectedButtonId, opt)}
                          >
                            <ActionGlyph opt={opt} />
                            <span>{opt.label}</span>
                          </button>
                        </Tooltip>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
            </MouseLibraryStage>
          </div>

          {/* 右栏：操作（对齐键盘 RemapPage 右栏） */}
          <aside className="mouse-remap-col mouse-remap-action-col" aria-label="按键指派操作">
            <div className="mouse-remap-col__title">
              <h3>按键指派</h3>
            </div>
            <div className="mouse-remap-actions">
              <Tooltip content={`将「${selectedLabel}」恢复为默认功能并加入草稿`}>
                <button
                  type="button"
                  className="mouse-btn"
                  disabled={!canResetSelected}
                  onClick={() => onStageAction(selectedButtonId, selectedDefault)}
                >
                  <Undo2 size={15} strokeWidth={2} aria-hidden="true" />
                  重置当前键
                </button>
              </Tooltip>
              <Tooltip content="将当前配置档 6 个键载入默认功能草稿（点击「写入鼠标」后生效）">
                <button type="button" className="mouse-btn" onClick={onStageDefaults} disabled={savingDraft}>
                  <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
                  重置全部
                </button>
              </Tooltip>
              <Tooltip content="放弃本地未保存的按键草稿，恢复为鼠标当前绑定">
                <button type="button" className="mouse-btn" onClick={onClearDraft} disabled={savingDraft || dirtyCount === 0}>
                  <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
                  还原草稿
                </button>
              </Tooltip>
              <Tooltip content="把当前按键草稿写入鼠标">
                <button
                  type="button"
                  className="mouse-btn mouse-btn--primary mouse-remap-save"
                  disabled={dirtyCount === 0 || savingDraft}
                  onClick={() => void onSaveDraft().catch((e) => toast(`保存失败：${errorMessage(e)}`, 'error'))}
                >
                  <Upload size={15} strokeWidth={2} aria-hidden="true" />
                  {savingDraft ? '写入中…' : '写入鼠标'}
                </button>
              </Tooltip>
            </div>
          </aside>
        </div>
      </section>
    </div>
  )
}
