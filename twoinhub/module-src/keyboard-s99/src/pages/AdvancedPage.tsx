import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  Activity,
  ChevronLeft,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'

import type { KeyBinding, LayerId, MacroSlot, RemapProfile } from '@shared/config'

import { cleanErrorMessage } from '@/lib/error'
import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Tooltip } from '@/components/ui/Tooltip'
import { KEY_BY_ID, KEYS, LAYER_DEFS, type KeyDef } from '@/data/catalog'
import { serializeLayerBindings } from '@/data/keymapPayload'
import {
  ADVANCED_MODIFIERS,
  COMBO_KEY_OPTIONS,
  advancedLabel,
  clampFireCount,
  clampFireDelay,
  comboBinding,
  comboOptionForTargetName,
  fireBinding,
  isAdvancedBinding,
  parseAdvancedBinding,
  type AdvancedKey,
} from '@/data/advanced'
import {
  LAYER_TABS,
  assignmentDomainFor,
  canonicalKeyLabel,
  layerIndex,
  selfBindingForKeyId,
} from '@/data/remap'
import { api } from '@/shared/bridge'
import {
  saveConfigDraft,
  saveConfigDraftDebounced,
  updateConfig,
  useSession,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'

type AdvancedKind = 'fire' | 'combo'
type ConfirmAction = 'layer' | 'all'

const normalizeName = (value: string) => value.replace(/\s+/g, '').toLowerCase()

const KEY_ID_BY_CANONICAL_LABEL = new Map(
  KEYS.map((key) => [
    normalizeName(canonicalKeyLabel(key.id) ?? key.raw),
    key.id,
  ]),
)

function keyIdForComboTarget(target: string | null): string | null {
  if (!target) return null
  return KEY_ID_BY_CANONICAL_LABEL.get(normalizeName(target)) ?? null
}

function layerLabelOf(layer: LayerId): string {
  return LAYER_DEFS.find((item) => item.id === layer)?.name ?? layer
}

/**
 * S99「高级键」页。
 * 设备驱动对 S99 没有独立高级键命令，火力键 / 组合键直接写成 3 字节键位值：
 *   火力键 0x14 + 间隔(ms) + 次数(0=按住持续连发)
 *   组合键 0x20 + 修饰键(ctrl/shift/alt 三选一) + HID usage
 * 这些绑定保存在与「按键指派」相同的 remap 层里，写入时复用 keymap.apply。
 *
 * 交互与布局对齐本驱动键盘页：上方键盘选主机键，下方三栏（已配置 / 配置区 / 操作）；
 * 组合键目标键直接点上方键盘选择（与设备一致），不再额外放一块按键网格。
 */
export function AdvancedPage() {
  const session = useSession()
  const config = session.config
  const macros: MacroSlot[] = config?.macros ?? []
  const remap = config?.remap
  const profile = remap?.profiles.find((item) => item.id === remap.activeProfileId) ?? remap?.profiles[0]
  const profileId = remap?.activeProfileId ?? profile?.id ?? ''
  const device = session.device

  const [activeLayer, setActiveLayer] = useState<LayerId>(remap?.activeLayer ?? 'default')
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null)
  const [kind, setKind] = useState<AdvancedKind | null>(null)
  const [fireDelay, setFireDelay] = useState(3)
  const [fireCount, setFireCount] = useState(0)
  const [comboMod, setComboMod] = useState<number | null>(null)
  const [comboTarget, setComboTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)

  const currentLayerMap = profile?.layers[activeLayer] ?? {}
  const selectedKey = selectedKeyId ? KEY_BY_ID[selectedKeyId] : undefined
  const selectedBinding = selectedKeyId ? currentLayerMap[selectedKeyId] : undefined
  const selectedAdvancedBinding =
    selectedBinding && isAdvancedBinding(selectedBinding) ? selectedBinding : undefined
  const selectedParsed = parseAdvancedBinding(selectedAdvancedBinding)

  const advancedEntries = useMemo(() => {
    const out: { keyId: string; key: KeyDef; binding: KeyBinding; parsed: AdvancedKey }[] = []
    for (const [keyId, binding] of Object.entries(currentLayerMap)) {
      const key = KEY_BY_ID[keyId]
      if (!key || !isAdvancedBinding(binding)) continue
      const parsed = parseAdvancedBinding(binding)
      if (parsed) out.push({ keyId, key, binding, parsed })
    }
    out.sort((a, b) => a.key.index - b.key.index)
    return out
  }, [currentLayerMap])

  const keyIndicators = useMemo(() => {
    const out: Record<string, { category: string; label: string }> = {}
    for (const item of advancedEntries) {
      out[item.keyId] = {
        category: assignmentDomainFor(item.binding),
        label: advancedLabel(item.binding),
      }
    }
    return out
  }, [advancedEntries])

  const comboModLabel =
    comboMod !== null
      ? (ADVANCED_MODIFIERS.find((item) => item.bit === comboMod)?.label ?? '')
      : ''
  const comboTargetOption =
    kind === 'combo' && comboTarget
      ? (COMBO_KEY_OPTIONS.find((item) => item.target === comboTarget) ?? null)
      : null
  const comboTargetKeyId = kind === 'combo' ? keyIdForComboTarget(comboTarget) : null

  const selectedKeyIds = useMemo(() => {
    if (kind === 'combo') {
      return new Set(comboTargetKeyId ? [comboTargetKeyId] : [])
    }
    return new Set(selectedKeyId ? [selectedKeyId] : [])
  }, [kind, comboTargetKeyId, selectedKeyId])

  const updateProfile = (updater: (profile: RemapProfile) => RemapProfile) => {
    updateConfig((cfg) => ({
      ...cfg,
      remap: {
        ...cfg.remap,
        profiles: cfg.remap.profiles.map((item) => (item.id === profileId ? updater(item) : item)),
      },
    }))
    saveConfigDraftDebounced()
  }

  const setLayerMap = (next: Record<string, KeyBinding>) => {
    updateProfile((p) => ({ ...p, layers: { ...p.layers, [activeLayer]: next } }))
  }

  const resetEditingState = () => {
    setKind(null)
    setComboMod(null)
    setComboTarget(null)
    setFireDelay(3)
    setFireCount(0)
  }

  const changeLayer = (layer: LayerId) => {
    if (layer === activeLayer) return
    setActiveLayer(layer)
    setSelectedKeyId(null)
    setStatus('')
    resetEditingState()
    updateConfig((cfg) => ({ ...cfg, remap: { ...cfg.remap, activeLayer: layer } }))
    saveConfigDraftDebounced()
  }

  const selectHostKey = (key: KeyDef) => {
    if (key.raw === 'FN' || key.raw === 'FN2') {
      toast('FN 键由键盘固件固定，无法指派', 'info')
      return
    }
    setSelectedKeyId(key.id)
    setStatus('')
  }

  const loadFire = (keyId: string) => {
    const existing = parseAdvancedBinding(currentLayerMap[keyId])
    if (existing?.kind === 'fire') {
      setFireDelay(clampFireDelay(existing.delay))
      setFireCount(clampFireCount(existing.count))
    } else {
      setFireDelay(3)
      setFireCount(0)
    }
  }

  const loadCombo = (keyId: string) => {
    const existing = parseAdvancedBinding(currentLayerMap[keyId])
    if (existing?.kind === 'combo') {
      setComboMod(ADVANCED_MODIFIERS.some((item) => item.bit === existing.mod) ? existing.mod : null)
      const option = COMBO_KEY_OPTIONS.find((item) => item.usage === existing.usage) ?? null
      setComboTarget(option?.target ?? null)
    } else {
      setComboMod(null)
      setComboTarget(null)
    }
  }

  const openEditor = (next: AdvancedKind) => {
    if (!selectedKey) {
      toast('请先在上方键盘选择要修改的按键', 'info')
      return
    }
    // 与设备一致：点击类型卡片是新建配置（使用默认值）；
    // 修改已配置高级键请点击左侧列表项进入编辑。
    if (next === 'fire') {
      setFireDelay(3)
      setFireCount(0)
    } else {
      setComboMod(null)
      setComboTarget(null)
    }
    setKind(next)
    setStatus('')
  }

  const editFromList = (keyId: string) => {
    const key = KEY_BY_ID[keyId]
    const parsed = parseAdvancedBinding(currentLayerMap[keyId])
    if (!key || !parsed) return
    if (key.raw === 'FN' || key.raw === 'FN2') {
      toast('FN 键由键盘固件固定，无法指派', 'info')
      return
    }
    setSelectedKeyId(keyId)
    if (parsed.kind === 'fire') loadFire(keyId)
    else loadCombo(keyId)
    setKind(parsed.kind)
    setStatus('')
  }

  const handleBoardKeyClick = (key: KeyDef) => {
    // 组合键编辑中：上方键盘就是目标键选择器（与设备一致）。
    if (kind === 'combo') {
      if (!selectedKey) return
      const option = comboOptionForTargetName(canonicalKeyLabel(key.id) ?? key.raw)
      if (!option) {
        toast('该键不能作为组合键目标，请选择普通按键', 'info')
        return
      }
      setComboTarget(option.target)
      setStatus('')
      return
    }
    // 火力键编辑中：允许直接换主机键，并带出该键已有的火力键参数。
    if (kind === 'fire') {
      if (key.raw === 'FN' || key.raw === 'FN2') {
        toast('FN 键由键盘固件固定，无法指派', 'info')
        return
      }
      setSelectedKeyId(key.id)
      loadFire(key.id)
      setStatus('')
      return
    }
    selectHostKey(key)
  }

  const cancelEdit = () => {
    resetEditingState()
    setStatus('')
  }

  const applyFire = () => {
    if (!selectedKey) {
      toast('请先选择要修改的按键', 'info')
      return
    }
    const binding = fireBinding(fireDelay, fireCount)
    setLayerMap({ ...currentLayerMap, [selectedKey.id]: binding })
    const msg = `已设置 ${selectedKey.raw} → ${binding.label}`
    setKind(null)
    setFireDelay(clampFireDelay(fireDelay))
    setFireCount(clampFireCount(fireCount))
    setStatus(msg)
    toast(msg, 'success')
  }

  const applyCombo = () => {
    if (!selectedKey) {
      toast('请先选择要修改的按键', 'info')
      return
    }
    if (!comboMod) {
      toast('请选择 Ctrl / Shift / Alt 修饰键', 'info')
      return
    }
    const option = COMBO_KEY_OPTIONS.find((item) => item.target === comboTarget)
    if (!option) {
      toast('请点击上方键盘选择组合键目标按键', 'info')
      return
    }
    const binding = comboBinding(comboMod, option)
    setLayerMap({ ...currentLayerMap, [selectedKey.id]: binding })
    const msg = `已设置 ${selectedKey.raw} → ${binding.label}`
    setKind(null)
    setComboMod(null)
    setComboTarget(null)
    setStatus(msg)
    toast(msg, 'success')
  }

  const removeAdvanced = (keyId: string) => {
    const self = selfBindingForKeyId(keyId)
    if (!self) return
    setLayerMap({ ...currentLayerMap, [keyId]: self })
    if (selectedKeyId === keyId) {
      resetEditingState()
      setStatus('')
    }
    toast('已移除高级键，恢复按键默认功能', 'info')
  }

  const requireDevice = () => {
    if (!device?.connected) {
      toast('设备未连接', 'error')
      return null
    }
    return device
  }

  const persistLocalDraft = async (): Promise<boolean> => {
    const ok = await saveConfigDraft({ silent: true })
    if (!ok) toast('本机配置保存失败', 'error')
    return ok
  }

  const failMessage = (prefix: string, error: unknown) =>
    `${prefix}：${cleanErrorMessage(error)}`

  const writeToKeyboard = async () => {
    const dev = requireDevice()
    if (!dev || !profile) return
    const bindings = serializeLayerBindings(profile, activeLayer)
    if (bindings.length === 0) {
      toast('当前层还没有可写入的按键改动', 'info')
      return
    }
    setBusy(true)
    try {
      const result = await api.keymap.apply({
        deviceId: dev.id,
        layer: layerIndex(activeLayer),
        bindings,
        macros,
        forceMacros: false,
      })
      if (result.success) {
        const msg = result.message || `已写入键盘 · ${layerLabelOf(activeLayer)}（${bindings.length} 项）`
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
      } else {
        const msg = result.message || '写入失败'
        setStatus(msg)
        toast(msg, 'error')
      }
    } catch (error) {
      const msg = failMessage('写入失败', error)
      setStatus(msg)
      toast(msg, 'error')
    } finally {
      setBusy(false)
    }
  }

  const restoreLayer = async () => {
    const dev = requireDevice()
    if (!dev || !profile) {
      setConfirmAction(null)
      return
    }
    setBusy(true)
    try {
      const result = await api.keymap.restoreLayer(dev.id, layerIndex(activeLayer))
      if (result.success) {
        const selfMap: Record<string, KeyBinding> = {}
        for (const keyId of Object.keys(currentLayerMap)) {
          const self = selfBindingForKeyId(keyId)
          if (self) selfMap[keyId] = self
        }
        setLayerMap(selfMap)
        resetEditingState()
        setSelectedKeyId(null)
        const msg = result.message || `已恢复「${layerLabelOf(activeLayer)}」默认按键`
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
      } else {
        const msg = result.message || '重置失败'
        setStatus(msg)
        toast(msg, 'error')
      }
    } catch (error) {
      const msg = failMessage('重置失败', error)
      setStatus(msg)
      toast(msg, 'error')
    } finally {
      setBusy(false)
      setConfirmAction(null)
    }
  }

  const restoreAll = async () => {
    const dev = requireDevice()
    if (!dev) {
      setConfirmAction(null)
      return
    }
    setBusy(true)
    try {
      const result = await api.keymap.restoreAll(dev.id)
      if (result.success) {
        resetEditingState()
        setSelectedKeyId(null)
        const msg = result.message || '键盘键位已恢复出厂（4 层）；本机指派记录已保留'
        setStatus(msg)
        toast(msg, 'success')
      } else {
        const msg = result.message || '重置失败'
        setStatus(msg)
        toast(msg, 'error')
      }
    } catch (error) {
      const msg = failMessage('重置失败', error)
      setStatus(msg)
      toast(msg, 'error')
    } finally {
      setBusy(false)
      setConfirmAction(null)
    }
  }

  if (!config || !remap) {
    return (
      <div className="lighting lighting--empty advanced-page">
        <span>正在读取按键配置…</span>
      </div>
    )
  }

  const layerLabel = layerLabelOf(activeLayer)
  const layerActiveIndex = Math.max(
    0,
    LAYER_TABS.findIndex((item) => item.id === activeLayer),
  )
  const offline = !device?.connected
  const hasSelectedAdvanced = Boolean(selectedAdvancedBinding)

  const statusText =
    status ||
    (selectedKey
      ? kind === 'combo'
        ? '在键盘上点击按键选择组合键目标'
        : kind === 'fire'
          ? '正在编辑火力键参数'
          : '修改保存在本机草稿，写入键盘后生效'
      : '点击上方键盘选择要设置的按键')

  const selectedSummary = selectedKey ? (
    <>
      <span className="remap-log__keycap">{selectedKey.label}</span>
      <span className="remap-log__arrow">→</span>
      <strong className="remap-log__target">
        {selectedParsed && selectedAdvancedBinding
          ? advancedLabel(selectedAdvancedBinding)
          : '未设置高级键'}
      </strong>
      <span className="remap-log__layer">{layerLabel}</span>
    </>
  ) : (
    <>
      <span className="remap-log__keycap remap-log__keycap--ghost" aria-hidden="true">
        <Keyboard size={14} strokeWidth={2} />
      </span>
      <span className="remap-log__empty-label">未选中按键</span>
    </>
  )

  return (
    <div className="lighting remap-page advanced-page">
      <div className="lighting__preview">
        <div className="remap-preview-stage">
          <KeyboardBoard
            keyIndicators={keyIndicators}
            selectedKeyIds={selectedKeyIds}
            onKeyClick={handleBoardKeyClick}
            connection={device?.connection === 'wireless' ? 'wireless' : 'usb'}
          />
          <div
            className="lighting__modes remap-layer-side"
            role="tablist"
            aria-label="高级键按键层"
            style={
              {
                '--mode-active-index': layerActiveIndex,
                '--mode-tab-w': '92px',
              } as CSSProperties
            }
          >
            <span className="mode-thumb" aria-hidden="true" />
            {LAYER_TABS.map((layer) => {
              const desc = LAYER_DEFS.find((item) => item.id === layer.id)?.desc
              return (
                <Tooltip key={layer.id} content={desc} side="left">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeLayer === layer.id}
                    className={`mode-tab layer-pill${activeLayer === layer.id ? ' is-active' : ''}`}
                    data-layer={layer.id}
                    onClick={() => changeLayer(layer.id)}
                  >
                    {layer.label}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        </div>
        <div
          className={`advanced-board-pill${kind === 'combo' ? ' is-picking' : ''}`}
          data-advanced-hint
          aria-live="polite"
        >
          {kind === 'combo' ? (
            <>
              <Keyboard size={12} strokeWidth={2} />
              <span>点击键盘按键选择目标键</span>
              <em>{comboTargetOption ? comboTargetOption.label : '未选择'}</em>
            </>
          ) : selectedKey ? (
            <>
              <span className="advanced-board-pill__key">{selectedKey.label}</span>
              <span>
                {kind === 'fire'
                  ? '正在设置火力键'
                  : selectedParsed && selectedAdvancedBinding
                    ? advancedLabel(selectedAdvancedBinding)
                    : '未设置高级键'}
              </span>
            </>
          ) : (
            <>
              <Keyboard size={12} strokeWidth={2} />
              <span>点击键盘选择要修改的按键</span>
            </>
          )}
        </div>
      </div>

      <section className="lighting__editor remap-editor advanced-editor" aria-label="高级键编辑">
        <div className="editor-grid remap-editor-grid advanced-editor-grid">
          {/* 左栏：已选按键 + 已配置高级键列表 */}
          <div className="editor-col editor-col--effects">
            <div className="editor-col__title">
              <h3>高级键</h3>
              <span className="mini-pill" data-advanced-count>
                {advancedEntries.length} 项
              </span>
            </div>
            <div className="remap-log">
              <div className={`remap-log__summary${selectedKey ? '' : ' is-empty'}`}>
                <div className="remap-log__selection">{selectedSummary}</div>
                <p className="remap-log__status" data-advanced-status aria-live="polite">
                  {statusText}
                </p>
              </div>
              <div className="remap-log__head">
                <span>已配置高级键</span>
                <span className="remap-log__hint">{layerLabel}</span>
              </div>
              {advancedEntries.length === 0 ? (
                <div className="advanced-empty">
                  <span className="advanced-empty__icon" aria-hidden="true">
                    <Activity size={17} strokeWidth={2} />
                  </span>
                  <strong>还没有高级键</strong>
                  <span>选择按键后，在上方选择火力键或组合键。</span>
                </div>
              ) : (
                <div className="remap-log__list advanced-list" role="list" aria-label="已配置高级键">
                  {advancedEntries.map(({ keyId, key, binding, parsed }) => (
                    <div
                      key={keyId}
                      className={`advanced-item${selectedKeyId === keyId ? ' is-selected' : ''}`}
                      role="listitem"
                      data-advanced-key={keyId}
                    >
                      <button
                        type="button"
                        className="advanced-item__main"
                        onClick={() => editFromList(keyId)}
                        aria-label={`编辑 ${key.raw} 的${parsed.kind === 'fire' ? '火力键' : '组合键'}`}
                      >
                        <span className="advanced-item__key">{key.label}</span>
                        <span className="advanced-item__body">
                          <strong>{parsed.kind === 'fire' ? '火力键' : '组合键'}</strong>
                          <span>{advancedLabel(binding)}</span>
                        </span>
                      </button>
                      <Tooltip content="移除高级键">
                        <button
                          type="button"
                          className="advanced-item__remove"
                          aria-label={`移除 ${key.label} 的高级键`}
                          onClick={() => removeAdvanced(keyId)}
                        >
                          <Trash2 size={12} strokeWidth={2} />
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 中栏：类型选择 / 参数编辑 */}
          <div className="editor-col editor-col--tuning advanced-config-col">
            {kind ? (
              <div className="advanced-editor-mode" data-advanced-form={kind}>
                <div className="editor-col__title advanced-editor-title">
                  <div className="advanced-editor-title__left">
                    <Tooltip content="返回类型选择">
                      <button
                        type="button"
                        className="advanced-back-btn"
                        aria-label="返回类型选择"
                        onClick={cancelEdit}
                      >
                        <ChevronLeft size={16} strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                    <h3>{kind === 'fire' ? '火力键' : '组合键'}</h3>
                    <span className="mini-pill">{selectedKey ? `主机键 ${selectedKey.label}` : '未选择按键'}</span>
                  </div>
                  <span className="advanced-editor-desc">
                    {kind === 'fire'
                      ? '按下按键后自动重复输入当前按键'
                      : '单个修饰键 + 目标按键组合触发'}
                  </span>
                </div>

                {kind === 'fire' ? (
                  <>
                    <div className="advanced-fields">
                      <label className="advanced-field-row">
                        <span>点击间隔</span>
                        <span className="advanced-field-row__control">
                          <input
                            type="number"
                            min={3}
                            max={255}
                            value={fireDelay}
                            aria-label="火力键点击间隔"
                            onChange={(event) => setFireDelay(Number(event.target.value))}
                            onBlur={() => setFireDelay(clampFireDelay(fireDelay))}
                          />
                          <em>MS</em>
                        </span>
                      </label>
                      <label className="advanced-field-row">
                        <span>点击次数</span>
                        <span className="advanced-field-row__control">
                          <input
                            type="number"
                            min={0}
                            max={3}
                            value={fireCount}
                            aria-label="火力键点击次数"
                            onChange={(event) => setFireCount(Number(event.target.value))}
                            onBlur={() => setFireCount(clampFireCount(fireCount))}
                          />
                          <em>次</em>
                        </span>
                      </label>
                    </div>
                    <p className="advanced-form__tip">
                      点击次数设置为 0 时，按下按键一直发，松开按键结束。
                    </p>
                    <div className="advanced-form__actions">
                      <button type="button" className="mini-btn" onClick={cancelEdit}>
                        取消
                      </button>
                      <button
                        type="button"
                        className="mini-btn mini-btn--primary"
                        data-action="advanced-apply"
                        disabled={!selectedKey}
                        onClick={applyFire}
                      >
                        保存
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="advanced-combo-row">
                      <div className="advanced-mod-buttons" role="group" aria-label="组合键修饰键">
                        {ADVANCED_MODIFIERS.map((mod) => (
                          <button
                            key={mod.bit}
                            type="button"
                            className={`advanced-mod-btn${comboMod === mod.bit ? ' is-active' : ''}`}
                            data-mod={mod.label.toLowerCase()}
                            aria-pressed={comboMod === mod.bit}
                            onClick={() =>
                              setComboMod((prev) => (prev === mod.bit ? null : mod.bit))
                            }
                          >
                            {mod.label}
                          </button>
                        ))}
                      </div>
                      <span className="advanced-combo-plus" aria-hidden="true">
                        +
                      </span>
                      <div
                        className={`advanced-target-slot${comboTargetOption ? ' is-set' : ''}`}
                        data-combo-target
                        aria-live="polite"
                      >
                        {comboTargetOption ? comboTargetOption.label : '目标按键'}
                      </div>
                    </div>
                    <p className="advanced-form__tip">
                      {comboModLabel && comboTargetOption
                        ? `将触发 ${comboModLabel} + ${comboTargetOption.label}；点击上方键盘可更换目标键，再次点击已选修饰键可取消。`
                        : comboModLabel
                          ? `已选择修饰键 ${comboModLabel}；请点击上方键盘选择目标按键。`
                          : comboTargetOption
                            ? `已选择目标按键 ${comboTargetOption.label}；请选择 Ctrl / Shift / Alt 修饰键。`
                            : '点击上方键盘上的普通按键选择目标键；修饰键三选一，再次点击可取消。'}
                    </p>
                    <div className="advanced-form__actions">
                      <button type="button" className="mini-btn" onClick={cancelEdit}>
                        取消
                      </button>
                      <button
                        type="button"
                        className="mini-btn mini-btn--primary"
                        data-action="advanced-apply"
                        disabled={!selectedKey}
                        onClick={applyCombo}
                      >
                        保存
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="editor-col__title">
                  <h3>配置高级键</h3>
                  <span className="mini-pill">
                    {selectedKey ? `已选 ${selectedKey.label}` : '未选择按键'}
                  </span>
                </div>
                <div className="advanced-types" role="group" aria-label="高级键类型">
                  <button
                    type="button"
                    className="advanced-type-card"
                    data-advanced-type="fire"
                    onClick={() => openEditor('fire')}
                  >
                    <span className="advanced-type-card__icon" aria-hidden="true">
                      <Activity size={17} strokeWidth={2} />
                    </span>
                    <span className="advanced-type-card__body">
                      <strong>火力键</strong>
                      <span>按下按键后自动重复输入目标按键，适合需要快速连按的场景。</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="advanced-type-card"
                    data-advanced-type="combo"
                    onClick={() => openEditor('combo')}
                  >
                    <span className="advanced-type-card__icon" aria-hidden="true">
                      <Keyboard size={17} strokeWidth={2} />
                    </span>
                    <span className="advanced-type-card__body">
                      <strong>组合键</strong>
                      <span>同时按下多个按键触发预设功能。</span>
                    </span>
                  </button>
                </div>
                <div className={`advanced-main-hint${selectedKey ? ' is-selected' : ''}`}>
                  <span className="advanced-main-hint__icon" aria-hidden="true">
                    <Keyboard size={16} strokeWidth={2} />
                  </span>
                  <div className="advanced-main-hint__body">
                    <strong>
                      {selectedKey
                        ? selectedParsed && selectedAdvancedBinding
                          ? `当前已设置：${advancedLabel(selectedAdvancedBinding)}`
                          : `已选择 ${selectedKey.raw}，尚未设置高级键`
                        : '请先在键盘上选择要修改的按键'}
                    </strong>
                    <span>
                      {selectedKey
                        ? selectedParsed
                          ? '点击左侧已配置项可修改；点击上方类型将按默认值重新创建并覆盖。'
                          : '点击上方火力键或组合键开始配置；保存后点击右侧「写入键盘」下发。'
                        : '选择按键后，点击火力键或组合键进行配置。'}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 右栏：操作 */}
          <div className="editor-col editor-col--color">
            <div className="editor-col__title">
              <h3>操作</h3>
            </div>
            <div className="remap-actions advanced-actions">
              <Tooltip
                content={
                  !selectedKey
                    ? '先在键盘上选择一个按键'
                    : hasSelectedAdvanced
                      ? '移除所选按键的高级键，恢复默认功能'
                      : '所选按键当前没有高级键'
                }
              >
                <button
                  type="button"
                  className="mini-btn"
                  data-action="advanced-remove"
                  disabled={busy || !selectedKey || !hasSelectedAdvanced}
                  onClick={() => selectedKeyId && removeAdvanced(selectedKeyId)}
                >
                  <Trash2 size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  移除当前
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '恢复当前层全部按键默认值'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="advanced-restore"
                  disabled={busy || offline}
                  onClick={() => setConfirmAction('layer')}
                >
                  <RotateCcw size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  重置本层
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '恢复全部 4 层按键默认值'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="advanced-restore-all"
                  disabled={busy || offline}
                  onClick={() => setConfirmAction('all')}
                >
                  <RefreshCw size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  重置全部
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '把当前层的改键与高级键写入键盘'}>
                <button
                  type="button"
                  className="mini-btn mini-btn--primary"
                  data-action="advanced-write"
                  disabled={busy || offline}
                  onClick={() => void writeToKeyboard()}
                >
                  <Upload size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  {busy ? '写入中…' : '写入键盘'}
                </button>
              </Tooltip>
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={confirmAction === 'layer'}
        title="重置本层"
        message={`把「${layerLabel}」恢复为出厂键位？\n\n只重写这一层，其它层不动；本机该层的改键与高级键记录会一并清除。`}
        confirmLabel="重置本层"
        danger
        busy={busy}
        onConfirm={() => void restoreLayer()}
        onCancel={() => {
          if (!busy) setConfirmAction(null)
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'all'}
        title="重置全部"
        message={
          '将把键盘的 4 层键位表恢复为出厂默认。\n\n写入期间键盘会短暂无响应，请勿拔线或切换模式。\n本机的指派记录会保留，不会自动清空。'
        }
        confirmLabel="重置全部"
        danger
        busy={busy}
        onConfirm={() => void restoreAll()}
        onCancel={() => {
          if (!busy) setConfirmAction(null)
        }}
      />
    </div>
  )
}