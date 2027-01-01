import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
} from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ClipboardList,
  Keyboard,
  ListRestart,
  RefreshCw,
  RotateCcw,
  Undo2,
  Upload,
  Usb,
} from 'lucide-react'

import type { KeyBinding, LayerId, MacroSlot, RemapProfile } from '@shared/config'
import type { DeviceInfo, KeymapLayerTable } from '@shared/device'

import { FunctionLibrary } from '@/components/remap/FunctionLibrary'
import { KeyboardBoard } from '@/components/keyboard/KeyboardBoard'
import { RemapLibraryStage } from '@/components/remap/RemapLibraryStage'
import { Segmented } from '@/components/ui/Segmented'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Tooltip } from '@/components/ui/Tooltip'
import { KEY_BY_ID, LAYER_DEFS, type KeyDef } from '@/data/catalog'
import { serializeLayerBindings } from '@/data/keymapPayload'
import {
  ASSIGNMENT_DOMAINS,
  KEYBOARD_FN_GROUPS,
  LAYER_TABS,
  MEDIA_GROUPS,
  MOUSE_GROUPS,
  REMAP_TABS,
  SYSTEM_GROUPS,
  assignmentDomainFor,
  bindingDisplay,
  bindingFromTarget,
  factoryFn1Bindings,
  isKnobFunctionTarget,
  isMacroSendable,
  isSelfBinding,
  keyIdForKeyLabel,
  layerIndex,
  selfBindingForKeyId,
  type AssignmentDomain,
  type RemapGroup,
  type RemapLibraryTab,
  type RemapTarget,
} from '@/data/remap'
import { api } from '@/shared/bridge'
import {
  cancelConfigDraftSave,
  openMacroEditor,
  saveConfigDraft,
  saveConfigDraftDebounced,
  updateConfig,
  useSession,
} from '@/store/sessionStore'
import { toast } from '@/store/toast'

function layerMapOf(profile: RemapProfile | undefined, layer: LayerId): Record<string, KeyBinding> {
  return profile?.layers[layer] ?? {}
}

const BINDING_CATEGORIES: KeyBinding['category'][] = [
  'keyboard',
  'mouse',
  'media',
  'macro',
  'command',
  'combo',
]

/** 键盘读回槽位的 category 是宽松字符串，落到本地 KeyBinding 前收窄到已知分类。 */
function normalizeBindingCategory(value: string): KeyBinding['category'] {
  return BINDING_CATEGORIES.includes(value as KeyBinding['category'])
    ? (value as KeyBinding['category'])
    : 'keyboard'
}

type LogView = 'local' | 'keyboard'
type ConfirmAction = 'restore-layer' | 'restore-all'

/** 按键指派圆点图例：与键盘预览上的彩色圆点 data-category（语义分类）一一对应。 */

/**
 * 按键指派页。
 * 上方是键盘预览和四个按键层；下方三栏依次是：
 * 左：指派日志（当前选中 + 当前层已指派列表）
 * 中：功能库（键盘按键 / 鼠标功能 / 媒体应用 / 系统指令 / 键盘控制 / 宏）
 * 右：重置、同步宏表与写入键盘。
 * 所有修改先写入本机草稿，点「写入键盘」后经 Node backend 下发到键盘。
 */
export function RemapPage() {
  const session = useSession()
  const config = session.config
  const macros: MacroSlot[] = config?.macros ?? []
  const remap = config?.remap
  const activeProfileId = remap?.activeProfileId ?? ''
  const profile = remap?.profiles.find((item) => item.id === activeProfileId) ?? remap?.profiles[0]
  const device = session.device
  const offline = !device?.connected

  const [activeLayer, setActiveLayer] = useState<LayerId>(remap?.activeLayer ?? 'default')
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null)
  const [libraryTab, setLibraryTab] = useState<RemapLibraryTab>('keyboard')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [dropKeyId, setDropKeyId] = useState<string | null>(null)
  const dropKeyIdRef = useRef<string | null>(null)
  const dragTargetRef = useRef<RemapTarget | null>(null)
  const libraryTabRef = useRef<RemapLibraryTab>(libraryTab)
  libraryTabRef.current = libraryTab

  // 左栏视图：本机指派 / 键盘当前键位（有线读回）
  const [logView, setLogView] = useState<LogView>('local')
  const [keymapLayers, setKeymapLayers] = useState<KeymapLayerTable[] | null>(null)
  const [keymapReading, setKeymapReading] = useState(false)
  const [keymapError, setKeymapError] = useState<string | null>(null)
  const [keymapReadAt, setKeymapReadAt] = useState<string | null>(null)
  const keymapReadSeqRef = useRef(0)
  const keymapOwnerRef = useRef('')
  const [syncing, setSyncing] = useState(false)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)

  const usbConnected = Boolean(device?.connected && device.connection === 'usb')

  /** 读取键盘 4 层键位；静默模式不弹 toast（自动读取 / 写入后刷新）。 */
  const readKeymap = async (
    dev: DeviceInfo | null | undefined,
    options: { silent?: boolean } = {},
  ): Promise<boolean> => {
    const seq = ++keymapReadSeqRef.current
    if (!dev?.connected || dev.connection !== 'usb') {
      setKeymapLayers(null)
      setKeymapError(null)
      setKeymapReading(false)
      setKeymapReadAt(null)
      return false
    }
    setKeymapReading(true)
    setKeymapError(null)
    try {
      const layers = await api.keymap.read(dev.id)
      if (seq !== keymapReadSeqRef.current) return false
      // 旋钮相关功能不再展示：槽 108（home_key）以及旋钮功能目标不进读回列表。
      setKeymapLayers(
        layers.map((layer) => ({
          ...layer,
          slots: layer.slots.filter(
            (slot) => slot.slot !== 108 && !isKnobFunctionTarget(slot.target || slot.label),
          ),
        })),
      )
      setKeymapReadAt(new Date().toISOString())
      setKeymapReading(false)
      return true
    } catch (error) {
      if (seq !== keymapReadSeqRef.current) return false
      const msg = error instanceof Error ? error.message : String(error)
      setKeymapError(msg)
      setKeymapReading(false)
      if (!options.silent) toast(`读取键盘键位失败：${msg}`, 'error')
      return false
    }
  }

  /** 设备变更后静默刷新键盘键位（仅有线连接）。 */
  const refreshKeymapSilently = () => {
    if (!usbConnected) return
    void readKeymap(device, { silent: true })
  }

  const keymapReadKey = `${device?.id ?? ''}:${usbConnected ? 'usb' : 'other'}`
  useEffect(() => {
    if (!usbConnected || !device?.id) {
      // 换设备 / 切到 2.4G / 离线：清掉旧连接读回的键位，避免显示错误状态
      keymapReadSeqRef.current += 1
      keymapOwnerRef.current = ''
      setKeymapLayers(null)
      setKeymapReading(false)
      setKeymapError(null)
      setKeymapReadAt(null)
      return
    }
    if (keymapOwnerRef.current !== keymapReadKey) {
      // 换了设备：先清掉上一个设备读回的键位再重新读取
      keymapOwnerRef.current = keymapReadKey
      setKeymapLayers(null)
      setKeymapError(null)
      setKeymapReadAt(null)
    }
    let cancelled = false
    const runAutoRead = async (attempt: number) => {
      // 插线/设备刚枚举时读回偶发失败，静默重试几次直到读全；手动刷新仍走 readKeymap 直接提示错误。
      const ok = await readKeymap(device, { silent: true })
      if (ok || cancelled || attempt >= 3) return
      await new Promise((resolve) => window.setTimeout(resolve, attempt === 1 ? 500 : 1200))
      if (!cancelled) await runAutoRead(attempt + 1)
    }
    void runAutoRead(1)
    return () => {
      // 卸载或切换连接时丢弃尚未返回的读取结果
      cancelled = true
      keymapReadSeqRef.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keymapReadKey])

  // Switching to 键盘按键 uses a gentle lift fade-in; other category switches
  // (e.g. 鼠标功能 -> 宏) use a same-layer cross-fade handled by SwapStage.
  const selectLibraryTab = (next: RemapLibraryTab) => {
    if (next === libraryTabRef.current) return
    libraryTabRef.current = next
    setLibraryTab(next)
  }

  useEffect(() => {
    const clearDrag = () => {
      dragTargetRef.current = null
      dropKeyIdRef.current = null
      setDropKeyId(null)
    }
    window.addEventListener('dragend', clearDrag)
    return () => window.removeEventListener('dragend', clearDrag)
  }, [])

  const currentLayerMap = layerMapOf(profile, activeLayer)
  const selectedKey = selectedKeyId ? KEY_BY_ID[selectedKeyId] : null
  // 自身映射（取消指派后的结果）不当作有效指派展示，页面上按默认功能处理。
  const rawSelectedBinding = selectedKeyId ? currentLayerMap[selectedKeyId] : undefined
  const selectedBinding =
    rawSelectedBinding && selectedKeyId && !isSelfBinding(rawSelectedBinding, selectedKeyId)
      ? rawSelectedBinding
      : undefined
  const selectedDisplayBinding =
    selectedBinding ??
    (selectedKeyId && activeLayer === 'fn1' ? factoryFn1Bindings()[selectedKeyId] : undefined)
  const layerLabel = LAYER_TABS.find((item) => item.id === activeLayer)?.label ?? activeLayer

  const keyIndicators = useMemo(() => {
    const out: Record<string, { category: AssignmentDomain; label: string }> = {}
    const effectiveMap =
      activeLayer === 'fn1' ? { ...factoryFn1Bindings(), ...currentLayerMap } : currentLayerMap
    for (const [keyId, binding] of Object.entries(effectiveMap)) {
      if (isSelfBinding(binding, keyId) || isKnobFunctionTarget(binding.target)) continue
      out[keyId] = { category: assignmentDomainFor(binding), label: bindingDisplay(binding, macros) }
    }
    return out
  }, [activeLayer, currentLayerMap, macros])

  const macroBoundCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    if (!profile) return counts
    for (const layerEntries of Object.values(profile.layers)) {
      for (const binding of Object.values(layerEntries)) {
        if (binding.category !== 'macro') continue
        counts[binding.target] = (counts[binding.target] ?? 0) + 1
      }
    }
    return counts
  }, [profile])

  const selectedKeyIds = useMemo(() => {
    const set = new Set<string>()
    if (selectedKeyId) set.add(selectedKeyId)
    return set
  }, [selectedKeyId])

  const updateProfile = (updater: (profile: RemapProfile) => RemapProfile) => {
    updateConfig((cfg) => ({
      ...cfg,
      remap: {
        ...cfg.remap,
        profiles: cfg.remap.profiles.map((item) =>
          item.id === cfg.remap.activeProfileId ? updater(item) : item,
        ),
      },
    }))
    saveConfigDraftDebounced()
  }

  const setLayerMap = (next: Record<string, KeyBinding>) => {
    updateProfile((p) => ({ ...p, layers: { ...p.layers, [activeLayer]: next } }))
  }

  const changeLayer = (layer: LayerId) => {
    if (layer === activeLayer) return
    setActiveLayer(layer)
    setSelectedKeyId(null)
    setStatus('')
    updateConfig((cfg) => ({ ...cfg, remap: { ...cfg.remap, activeLayer: layer } }))
    saveConfigDraftDebounced()
  }

  const selectKey = (key: KeyDef) => {
    if (key.raw === 'FN' || key.raw === 'FN2') {
      toast('FN 键由键盘固件固定，无法指派', 'info')
      return
    }
    setSelectedKeyId(key.id)
    setStatus('')
  }

  const assignTarget = (target: RemapTarget, keyId?: string) => {
    const id = keyId ?? selectedKeyId
    if (!id) {
      toast('先在键盘上选中要指派的按键', 'info')
      return
    }
    const key = KEY_BY_ID[id]
    if (!key) return
    if (key.raw === 'FN' || key.raw === 'FN2') {
      toast('FN 键由键盘固件固定，无法指派', 'info')
      return
    }
    if (target.category === 'macro') {
      const macro = macros.find((item) => item.id === target.target)
      if (!macro || !isMacroSendable(macro)) {
        toast(`宏「${target.label}」还没有录制内容，请先在宏编辑中录制动作`, 'info')
        return
      }
    }
    const binding = bindingFromTarget(target, macros)
    setLayerMap({ ...currentLayerMap, [id]: binding })
    setSelectedKeyId(id)
    const msg = `已指派 ${key.raw} → ${bindingDisplay(binding, macros)}`
    setStatus(msg)
    toast(msg, 'success')
  }

  const clearKey = (key: KeyDef, notify = true) => {
    const current = currentLayerMap[key.id]
    if (!current || isSelfBinding(current, key.id)) {
      setSelectedKeyId(null)
      setStatus('')
      return
    }
    // 取消指派时数据仍写入按键自身，但页面按默认功能展示。
    const selfBinding = selfBindingForKeyId(key.id)
    if (!selfBinding) {
      setSelectedKeyId(null)
      setStatus('')
      return
    }
    setLayerMap({ ...currentLayerMap, [key.id]: selfBinding })
    const msg = `已恢复 ${key.raw} 的默认功能`
    setStatus(msg)
    if (notify) toast(msg, 'info')
  }

  const handleKeyClick = (key: KeyDef) => {
    selectKey(key)
  }

  const handleKeyContextMenu = (_event: ReactMouseEvent<HTMLButtonElement>, key: KeyDef) => {
    clearKey(key)
  }

  const handleDragStart = (target: RemapTarget) => {
    dragTargetRef.current = target
  }

  const handleKeyDragOver = (event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => {
    if (!dragTargetRef.current) return
    event.dataTransfer.dropEffect = 'copy'
    if (dropKeyIdRef.current !== key.id) {
      dropKeyIdRef.current = key.id
      setDropKeyId(key.id)
    }
  }

  const handleKeyDrop = (_event: ReactDragEvent<HTMLButtonElement>, key: KeyDef) => {
    const target = dragTargetRef.current
    dragTargetRef.current = null
    dropKeyIdRef.current = null
    setDropKeyId(null)
    if (target) assignTarget(target, key.id)
  }

  const handleDragEnd = () => {
    dragTargetRef.current = null
    dropKeyIdRef.current = null
    setDropKeyId(null)
  }

  const handleEditMacro = (macroId: string) => {
    openMacroEditor(macroId)
  }

  const requireDevice = (): typeof device => {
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
    `${prefix}：${error instanceof Error ? error.message : String(error)}`

  const writeToKeyboard = async () => {
    const dev = requireDevice()
    if (!dev || !profile) return
    const bindings = serializeLayerBindings(profile, activeLayer)

    if (bindings.length === 0) {
      const msg = '当前页还没有可写入的按键改动'
      setStatus(msg)
      toast(msg, 'info')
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
        const msg = result.message || `已写入键盘 · ${layerLabel}（${bindings.length} 项）`
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
        refreshKeymapSilently()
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
        // 键盘该层恢复出厂后，同步清掉本机草稿里该层的指派记录。
        setLayerMap({})
        const msg = result.message || `已恢复「${layerLabel}」的默认按键`
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
        refreshKeymapSilently()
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
        // 重置全部：键盘 4 层恢复出厂，同时清掉本机 4 层指派记录与 WASD 交换备份。
        updateConfig((cfg) => ({
          ...cfg,
          remap: {
            ...cfg.remap,
            profiles: cfg.remap.profiles.map((item) =>
              item.id === cfg.remap.activeProfileId
                ? { ...item, layers: { default: {}, fn1: {}, fn2: {}, tap: {} } }
                : item,
            ),
          },
          settings: {
            ...cfg.settings,
            wasdSwap: false,
            wasdSwapBackup: null,
          },
        }))
        const msg = '已恢复全部按键的默认功能；本机指派记录已清空'
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
        refreshKeymapSilently()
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

  const resetSelectedKey = async () => {
    const dev = requireDevice()
    if (!dev || !profile || !selectedKey) {
      toast('先在键盘上选中要重置的按键', 'info')
      return
    }
    if (!selectedBinding) {
      const msg = '选中的按键当前为默认功能，无需重置'
      setStatus(msg)
      toast(msg, 'info')
      return
    }

    const remainingProfile: RemapProfile = {
      ...profile,
      layers: {
        ...profile.layers,
        [activeLayer]: Object.fromEntries(
          Object.entries(profile.layers[activeLayer] ?? {}).filter(([key]) => key !== selectedKey.id),
        ),
      },
    }
    const bindings = serializeLayerBindings(remainingProfile, activeLayer)

    setBusy(true)
    try {
      const result = await api.keymap.apply({
        deviceId: dev.id,
        layer: layerIndex(activeLayer),
        bindings,
        macros,
        resetKeys: [selfBindingForKeyId(selectedKey.id)?.target ?? selectedKey.raw],
        forceMacros: false,
      })
      if (result.success) {
        clearKey(selectedKey, false)
        const msg = `已重置 ${selectedKey.raw}，键盘已更新`
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
        refreshKeymapSilently()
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
    }
  }

  const pushMacros = async () => {
    const dev = requireDevice()
    if (!dev) return
    const ready = macros.filter(isMacroSendable)
    if (ready.length === 0) {
      toast('还没有可同步的宏表，请先在宏编辑中录制动作', 'info')
      return
    }
    setBusy(true)
    try {
      const result = await api.keymap.apply({
        deviceId: dev.id,
        layer: layerIndex(activeLayer),
        bindings: [],
        macros,
        forceMacros: true,
      })
      if (result.success) {
        const msg = result.message || '宏表已同步到键盘'
        setStatus(msg)
        toast(msg, 'success')
        await persistLocalDraft()
        refreshKeymapSilently()
      } else {
        const msg = result.message || '同步失败'
        setStatus(msg)
        toast(msg, 'error')
      }
    } catch (error) {
      const msg = failMessage('同步失败', error)
      setStatus(msg)
      toast(msg, 'error')
    } finally {
      setBusy(false)
    }
  }

  /** 把键盘读回的当前层键位与出厂默认的差异写入本机配置（替换该层，未改动的键保持默认）。 */
  const syncKeyboardToLocal = async () => {
    const dev = requireDevice()
    if (!dev || !profile) return
    if (dev.connection !== 'usb') {
      toast('读取键盘键位需要有线连接', 'info')
      return
    }
    const layerRead = keymapLayers?.find((item) => item.layer === layerIndex(activeLayer))
    if (!layerRead) {
      toast('请先读取键盘当前键位', 'info')
      return
    }

    const nextMap: Record<string, KeyBinding> = {}
    let skipped = 0
    for (const slot of layerRead.slots) {
      if (!slot.changed) continue
      if (slot.slot === 108 || isKnobFunctionTarget(slot.target || slot.label)) continue
      const keyId = keyIdForKeyLabel(slot.keyLabel)
      const keyDef = keyId ? KEY_BY_ID[keyId] : undefined
      if (!keyId || !keyDef || keyDef.raw === 'FN' || keyDef.raw === 'FN2') {
        skipped += 1
        continue
      }
      if (
        slot.category === 'keyboard' &&
        slot.keyLabel.trim().toLowerCase() === (slot.target || slot.label).trim().toLowerCase()
      ) {
        // 本键指派为本键（A → A）不纳入识别结果
        skipped += 1
        continue
      }
      const category = normalizeBindingCategory(slot.category)
      const target = slot.target || slot.label
      if (!target) {
        skipped += 1
        continue
      }
      const binding: KeyBinding = {
        category,
        target,
        label: slot.label || target,
      }
      if (category === 'macro') {
        const playMode = slot.playMode === 2 || slot.playMode === 4 ? slot.playMode : 1
        const count = Math.max(1, Math.min(255, Math.round(Number(slot.count ?? 1) || 1)))
        binding.macroTrigger = { playMode, count }
      }
      nextMap[keyId] = binding
    }

    updateProfile((p) => ({ ...p, layers: { ...p.layers, [activeLayer]: nextMap } }))
    cancelConfigDraftSave()
    setSyncing(true)
    let saved = false
    try {
      saved = await saveConfigDraft({ silent: true })
    } finally {
      setSyncing(false)
    }
    const count = Object.keys(nextMap).length
    const msg =
      count > 0
        ? `已同步 ${count} 个键盘键位到本机配置（${layerLabel}）${
            skipped > 0 ? `，跳过 ${skipped} 个未识别槽位` : ''
          }`
        : '键盘当前键位与出厂默认一致（本层本机指派已清空）'
    if (!saved) {
      setStatus('本机配置保存失败')
      toast('本机配置保存失败', 'error')
      return
    }
    setStatus(msg)
    toast(msg, count > 0 ? 'success' : 'info')
  }

  if (!config || !remap) {
    return (
      <div className="lighting lighting--empty">
        <span>正在读取按键配置…</span>
      </div>
    )
  }

  const effectiveLayerMap =
    activeLayer === 'fn1' ? { ...factoryFn1Bindings(), ...currentLayerMap } : currentLayerMap
  const assignedEntries = Object.entries(effectiveLayerMap)
    .filter(
      ([keyId, binding]) =>
        Boolean(KEY_BY_ID[keyId]) &&
        !isSelfBinding(binding, keyId) &&
        !isKnobFunctionTarget(binding.target),
    )
    .map(([keyId, binding]) => ({
      keyId,
      binding,
      key: KEY_BY_ID[keyId],
      isFactoryDefault: activeLayer === 'fn1' && !(keyId in currentLayerMap),
    }))
    .sort((a, b) => a.key.index - b.key.index)

  const layerActiveIndex = Math.max(
    0,
    LAYER_TABS.findIndex((item) => item.id === activeLayer),
  )
  const categoryActiveIndex = Math.max(
    0,
    REMAP_TABS.findIndex((item) => item.id === libraryTab),
  )
  const assignedCount = assignedEntries.length
  const libraryGroups: RemapGroup[] | null =
    libraryTab === 'mouse'
      ? MOUSE_GROUPS
      : libraryTab === 'media'
        ? MEDIA_GROUPS
        : libraryTab === 'system'
          ? SYSTEM_GROUPS
          : libraryTab === 'keyboard-fn'
            ? KEYBOARD_FN_GROUPS
            : null
  const libraryCount =
    libraryTab === 'macro'
      ? macros.length
      : (libraryGroups?.reduce((total, group) => total + group.items.length, 0) ?? 0)
  const footerInfo = selectedKey
    ? selectedDisplayBinding
      ? `已选 ${selectedKey.raw} → ${bindingDisplay(selectedDisplayBinding, macros)}`
      : `已选 ${selectedKey.raw} · 默认功能`
    : ''
  const logStatusText = status || footerInfo

  // 键盘当前键位（有线读回）视图数据：按布局键序排列，未识别槽位排在末尾
  const keymapLayerNumber = layerIndex(activeLayer)
  const layerRead = keymapLayers?.find((item) => item.layer === keymapLayerNumber) ?? null
  const keyboardSlots = (layerRead?.slots ?? [])
    .filter(
      (slot) =>
        slot.slot !== 108 &&
        !isKnobFunctionTarget(slot.target || slot.label) &&
        !(
          slot.category === 'keyboard' &&
          slot.keyLabel.trim().toLowerCase() === (slot.target || slot.label).trim().toLowerCase()
        ),
    )
    .map((slot) => {
      const keyId = keyIdForKeyLabel(slot.keyLabel)
      const key = keyId ? KEY_BY_ID[keyId] : undefined
      return { slot, keyId: key ? keyId : null, key }
    })
    .sort((a, b) => {
      if (a.key && b.key) return a.key.index - b.key.index
      if (a.key) return -1
      if (b.key) return 1
      return a.slot.slot - b.slot.slot
    })
  const keyboardSelectedSlot =
    logView === 'keyboard' && selectedKeyId
      ? (keyboardSlots.find((item) => item.keyId === selectedKeyId)?.slot ?? null)
      : null
  const logCount = logView === 'keyboard' ? keyboardSlots.length : assignedCount
  const refreshTip = !usbConnected ? '读取键盘键位需要有线连接' : '重新读取键盘键位'
  const syncTip = !usbConnected
    ? '读取键盘键位需要有线连接'
    : '把键盘当前键位与出厂默认的差异写入本机配置'
  const openKeyboardView = () => {
    setLogView('keyboard')
    if (usbConnected && !keymapLayers && !keymapReading) {
      // 首次进入（或上次失败后再次进入）时静默补读一次，失败提示在视图内展示
      void readKeymap(device, { silent: true })
    }
  }

  return (
    <div className="lighting remap-page">
      <div className="lighting__preview">
        <div className="remap-preview-stage">
          <KeyboardBoard
            keyIndicators={keyIndicators}
            dropKeyId={dropKeyId}
            selectedKeyIds={selectedKeyIds}
            onKeyClick={handleKeyClick}
            onKeyContextMenu={handleKeyContextMenu}
            onKeyDragOver={handleKeyDragOver}
            onKeyDrop={handleKeyDrop}
                     />
          <div
            className="lighting__modes remap-layer-side"
            role="tablist"
            aria-label="按键映射"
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
      </div>

      <div className="remap-cat-row">
        <div
          className="lighting__modes remap-cat-modes"
          role="tablist"
          aria-label="功能分类"
          style={
            {
              '--mode-active-index': categoryActiveIndex,
            } as CSSProperties
          }
        >
          <span className="mode-thumb" aria-hidden="true" />
          {REMAP_TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={libraryTab === item.id}
              className={`mode-tab remap-cat-btn${libraryTab === item.id ? ' is-active' : ''}`}
              data-cat={item.id}
              onClick={() => selectLibraryTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="remap-dot-legend" role="list" aria-label="指派状态颜色图例">
          {ASSIGNMENT_DOMAINS.map((item) => (
            <Tooltip key={item.id} content={`${item.label}：${item.desc}`} side="bottom">
              <span className="remap-dot-legend__item" role="listitem" data-domain={item.id}>
                <span
                  className="remap-dot-legend__dot"
                  data-category={item.id}
                  aria-hidden="true"
                />
                {item.label}
              </span>
            </Tooltip>
          ))}
        </div>
      </div>

      <section className="lighting__editor remap-editor" aria-label="按键指派编辑">
        <div className="editor-grid remap-editor-grid">
          {/* 左栏：指派日志 */}
          <div className="editor-col editor-col--effects">
            <div className="editor-col__title">
              <h3>指派日志</h3>
              <span className="mini-pill" data-remap-count-view={logView}>
                {logCount} 项
              </span>
            </div>
            <div className="remap-log">
              <div className={`remap-log__summary${logStatusText ? '' : ' is-empty'}`}>
                <div className="remap-log__selection">
                  {selectedKey ? (
                    <>
                      <span className="remap-log__keycap">{selectedKey.label}</span>
                      <span className="remap-log__arrow">→</span>
                      <strong className="remap-log__target">
                        {logView === 'keyboard'
                          ? keyboardSelectedSlot
                            ? keyboardSelectedSlot.label || '默认功能'
                            : '默认功能'
                          : selectedDisplayBinding
                            ? bindingDisplay(selectedDisplayBinding, macros)
                            : '默认功能'}
                      </strong>
                      <span className="remap-log__layer">{layerLabel}</span>
                    </>
                  ) : (
                    <>
                      <span
                        className="remap-log__keycap remap-log__keycap--ghost"
                        aria-hidden="true"
                      >
                        <Keyboard size={14} strokeWidth={2} />
                      </span>
                      <span className="remap-log__empty-label">未选中按键</span>
                    </>
                  )}
                </div>
                {logStatusText ? (
                  <p className="remap-log__status" data-remap-status aria-live="polite">
                    {logStatusText}
                  </p>
                ) : null}
              </div>
              <div
                className="remap-log__head remap-log__head--tabs"
                data-keymap-read-at={keymapReadAt ?? undefined}
              >
                <Segmented
                  className="remap-log__view-tabs"
                  role="tablist"
                  ariaLabel="指派日志视图"
                  activeIndex={logView === 'local' ? 0 : 1}
                  count={2}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={logView === 'local'}
                    className={`remap-log__tab segmented__btn${logView === 'local' ? ' is-active' : ''}`}
                    data-log-view="local"
                    onClick={() => setLogView('local')}
                  >
                    本机指派
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={logView === 'keyboard'}
                    className={`remap-log__tab segmented__btn${logView === 'keyboard' ? ' is-active' : ''}`}
                    data-log-view="keyboard"
                    onClick={openKeyboardView}
                  >
                    键盘键位
                  </button>
                </Segmented>
                {logView === 'local' ? (
                  <span className="remap-log__hint">点击定位</span>
                ) : (
                  <div className="remap-log__kbd-tools">
                    <Tooltip content={refreshTip}>
                      <button
                        type="button"
                        className="remap-log__tool-btn"
                        data-action="read-keymap"
                        aria-label="重新读取键盘键位"
                        disabled={!usbConnected || keymapReading || busy}
                        onClick={() => void readKeymap(device)}
                      >
                        <RefreshCw
                          size={12}
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className={keymapReading ? 'spin' : undefined}
                        />
                      </button>
                    </Tooltip>
                    <Tooltip content={syncTip}>
                      <button
                        type="button"
                        className="remap-log__sync-btn"
                        data-action="sync-keymap"
                        disabled={
                          !usbConnected ||
                          !layerRead ||
                          Boolean(keymapError) ||
                          keymapReading ||
                          busy ||
                          syncing
                        }
                        onClick={() => void syncKeyboardToLocal()}
                      >
                        <ArrowDownToLine
                          size={11}
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        同步到本机
                      </button>
                    </Tooltip>
                  </div>
                )}
              </div>
              {logView === 'keyboard' ? (
                !usbConnected ? (
                  <div className="remap-log__empty" data-keymap-state="no-usb">
                    <span className="remap-log__empty-icon" aria-hidden="true">
                      <Usb size={18} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    </span>
                    <div className="remap-log__empty-text">
                      <strong>读取键盘键位需要有线连接</strong>
                      <span>请改用 USB 有线连接键盘后重试</span>
                    </div>
                  </div>
                ) : keymapReading && !keymapLayers ? (
                  <div className="remap-log__empty" data-keymap-state="reading">
                    <span className="remap-log__empty-icon" aria-hidden="true">
                      <RefreshCw
                        size={18}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="spin"
                      />
                    </span>
                    <div className="remap-log__empty-text">
                      <strong>正在读取键盘键位…</strong>
                      <span>正在从键盘读取 4 层键位表，请稍候</span>
                    </div>
                  </div>
                ) : keymapError ? (
                  <div className="remap-log__empty" data-keymap-state="error">
                    <span className="remap-log__empty-icon" aria-hidden="true">
                      <AlertTriangle
                        size={18}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </span>
                    <div className="remap-log__empty-text">
                      <strong>读取键盘键位失败</strong>
                      <span>{keymapError}</span>
                    </div>
                  </div>
                ) : !keymapLayers ? (
                  <div className="remap-log__empty" data-keymap-state="reading">
                    <span className="remap-log__empty-icon" aria-hidden="true">
                      <RefreshCw
                        size={18}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="spin"
                      />
                    </span>
                    <div className="remap-log__empty-text">
                      <strong>正在读取键盘键位…</strong>
                      <span>正在从键盘读取 4 层键位表，请稍候</span>
                    </div>
                  </div>
                ) : !layerRead || keyboardSlots.length === 0 ? (
                  <div className="remap-log__empty" data-keymap-state="empty-layer">
                    <span className="remap-log__empty-icon" aria-hidden="true">
                      <ClipboardList
                        size={18}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </span>
                    <div className="remap-log__empty-text">
                      <strong>键盘上这一层没有指派</strong>
                    </div>
                  </div>
                ) : (
                  <div className="remap-log__list" role="list" data-keymap-list>
                    {keyboardSlots.map(({ slot, keyId, key }) => {
                      // FN / FN2 由固件固定，读回行只展示不可定位
                      const selectable = Boolean(
                        keyId && key && key.raw !== 'FN' && key.raw !== 'FN2',
                      )
                      const isSelected = Boolean(selectable && keyId && selectedKeyId === keyId)
                      const rowClass = `remap-log__row${isSelected ? ' is-selected' : ''}${
                        selectable ? '' : ' is-static'
                      }`
                      const inner = (
                        <>
                          <span className="remap-log__row-key">{slot.keyLabel}</span>
                          <span className="remap-log__arrow">→</span>
                          <span className="remap-log__row-target">{slot.label}</span>
                          {slot.changed && <span className="remap-log__row-flag">已改</span>}
                        </>
                      )
                      return selectable && keyId ? (
                        <button
                          key={`${slot.slot}-${slot.keyLabel}`}
                          type="button"
                          role="listitem"
                          className={rowClass}
                          data-kbd-slot={slot.slot}
                          data-kbd-key={keyId}
                          onClick={() => {
                            setSelectedKeyId(keyId)
                            setStatus('')
                          }}
                        >
                          {inner}
                        </button>
                      ) : (
                        <div
                          key={`${slot.slot}-${slot.keyLabel}`}
                          role="listitem"
                          className={rowClass}
                          data-kbd-slot={slot.slot}
                          aria-disabled="true"
                        >
                          {inner}
                        </div>
                      )
                    })}
                  </div>
                )
              ) : assignedEntries.length === 0 ? (
                <div className="remap-log__empty">
                  <span className="remap-log__empty-icon" aria-hidden="true">
                    <ClipboardList
                      size={18}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </span>
                  <div className="remap-log__empty-text">
                    <strong>还没有指派</strong>
                  </div>
                </div>
              ) : (
                <div className="remap-log__list" role="list">
                  {assignedEntries.map(({ keyId, binding, key, isFactoryDefault }) => (
                    <button
                      key={keyId}
                      type="button"
                      role="listitem"
                      className={`remap-log__row${selectedKeyId === keyId ? ' is-selected' : ''}`}
                      data-log-key={keyId}
                      data-log-default={isFactoryDefault ? 'true' : undefined}
                      onClick={() => {
                        setSelectedKeyId(keyId)
                        setStatus('')
                      }}
                    >
                      <span className="remap-log__row-key">{key.raw}</span>
                      <span className="remap-log__arrow">→</span>
                      <span className="remap-log__row-target">{bindingDisplay(binding, macros)}</span>
                      {isFactoryDefault && <span className="remap-log__row-flag">默认</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 中栏：功能库 */}
          <div className="editor-col editor-col--tuning">
            <RemapLibraryStage
              tab={libraryTab}
              header={
                libraryTab !== 'keyboard' ? (
                  <div className="editor-col__title">
                    <h3>功能库</h3>
                    <span className="mini-pill" data-library-count>
                      {libraryCount} 项
                    </span>
                  </div>
                ) : null
              }
            >
              <FunctionLibrary
                tab={libraryTab}
                macros={macros}
                boundCounts={macroBoundCounts}
                onPick={(target) => assignTarget(target)}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onEditMacro={handleEditMacro}
              />
            </RemapLibraryStage>
          </div>

          {/* 右栏：操作 */}
          <div className="editor-col editor-col--color">
            <div className="editor-col__title" data-remap-layer={activeLayer}>
              <h3>按键指派</h3>
            </div>

            <div className="remap-actions">
              <Tooltip content={offline ? '设备未连接' : '恢复此键的默认功能并写回键盘'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="reset-selected"
                  disabled={busy || offline || !selectedKey || !selectedBinding}
                  onClick={() => void resetSelectedKey()}
                >
                  <Undo2 size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  重置当前键
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '恢复当前层的默认按键并写回键盘'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="restore-layer"
                  disabled={busy || offline}
                  onClick={() => setConfirmAction('restore-layer')}
                >
                  <RotateCcw size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  重置本层
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '恢复全部按键的默认功能并写回键盘'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="restore-all"
                  disabled={busy || offline}
                  onClick={() => setConfirmAction('restore-all')}
                >
                  <RefreshCw size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  重置全部
                </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '把宏编辑中的宏表同步到键盘'}>
                <button
                  type="button"
                  className="mini-btn"
                  data-action="push-macros"
                  disabled={busy || offline}
                  onClick={() => void pushMacros()}
                >
                  <ListRestart
                    size={15}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
同步宏表
                  </button>
              </Tooltip>
              <Tooltip content={offline ? '设备未连接' : '把当前层的按键指派写入键盘'}>
                <button
                  type="button"
                  className="mini-btn mini-btn--primary remap-actions__write"
                  data-action="write"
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
        open={confirmAction === 'restore-layer'}
        title="重置本层"
        message={`把「${layerLabel}」恢复为出厂键位？\n\n只重写这一层，其它层不动；本机该层的指派记录会一并清除。`}
        confirmLabel="重置本层"
        danger
        busy={busy}
        onConfirm={() => void restoreLayer()}
        onCancel={() => {
          if (!busy) setConfirmAction(null)
        }}
      />
      <ConfirmDialog
        open={confirmAction === 'restore-all'}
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