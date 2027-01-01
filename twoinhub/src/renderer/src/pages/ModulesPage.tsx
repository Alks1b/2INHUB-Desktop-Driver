import { useEffect, useRef, useState } from 'react'
import {
  Box,
  ChevronDown,
  CircleAlert,
  FolderOpen,
  Keyboard,
  Layers,
  Lightbulb,
  MonitorPlay,
  Mouse,
  Package,
  RefreshCw,
  Settings2,
  Stethoscope,
  Trash2,
  TriangleAlert,
  Upload,
  Usb,
} from 'lucide-react'

import type { ModuleDescriptor, ModuleImportResult } from '@shared/module'

import { api } from '@/shared/bridge'
import { PageBackButton } from '@/components/PageBackButton'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Switch } from '@/components/ui/Switch'
import { Tooltip } from '@/components/ui/Tooltip'
import {
  applyModules,
  refreshModuleDiagnostics,
  reloadModules,
  setModuleEnabled,
  uninstallModule,
  useModules,
} from '@/store/moduleStore'
import { openDiagnosticsPage } from '@/store/sessionStore'
import { toast } from '@/store/toast'

const KIND_LABELS: Record<string, string> = {
  keyboard: '键盘模块',
  mouse: '鼠标模块',
  device: '设备模块',
  diagnostic: '诊断模块',
}

const CAPABILITY_LABELS: Record<string, string> = {
  lighting: '灯光控制',
  backgroundOutput: '后台灯效输出',
  perkey: '逐键定色',
  remap: '按键改键',
  macro: '宏编辑',
  screen: '屏幕动画',
  settings: '键盘设置',
  diagnostics: '设备诊断',
  dpi: 'DPI 调节',
  performance: '性能设定',
  battery: '电量状态',
}

const CAPABILITY_ICONS: Record<string, typeof Lightbulb> = {
  灯光配置: Lightbulb,
  按键指派: Keyboard,
  宏编辑: Layers,
  屏幕动画: MonitorPlay,
  键盘设置: Settings2,
}

const PERMISSION_LABELS: Record<string, string> = {
  'hid.read': 'HID 读取',
  'hid.write': 'HID 写入',
  'storage.self': '模块独立存储',
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function friendlyError(error: unknown): string {
  return errorMessage(error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function ModuleGlyph({ kind, size = 20 }: { kind: string; size?: number }) {
  if (kind === 'keyboard') return <Keyboard size={size} strokeWidth={1.8} />
  if (kind === 'mouse') return <Mouse size={size} strokeWidth={1.8} />
  if (kind === 'diagnostic') return <Stethoscope size={size} strokeWidth={1.8} />
  return <Package size={size} strokeWidth={1.8} />
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

function capabilityLabel(capability: string): string {
  return CAPABILITY_LABELS[capability] ?? capability
}

function permissionLabel(permission: string): string {
  return PERMISSION_LABELS[permission] ?? permission
}

function statusText(module: ModuleDescriptor): string {
  if (!module.enabled) return '已停用'
  if (module.loadError) return '加载失败'
  if (module.conflicts.length > 0) return '存在冲突'
  if (!module.hasBackend) return '已启用'
  return module.backendLoaded ? '运行中' : '已启用'
}

function statusClass(module: ModuleDescriptor): string {
  if (!module.enabled) return 'is-off'
  if (module.loadError) return 'is-error'
  if (module.conflicts.length > 0) return 'is-warn'
  return 'is-on'
}

function backendText(module: ModuleDescriptor): string {
  if (!module.hasBackend) return '无后端'
  if (module.loadError) return '加载失败'
  return module.backendLoaded ? '运行中' : '未加载'
}

interface PendingOverwrite {
  filePath: string
  moduleId: string
  displayName: string
  existingVersion: string
  newVersion: string
}

export function ModulesPage() {
  const modulesState = useModules()
  const modules = modulesState.modules
  const issues = modulesState.issues
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [reloading, setReloading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [uninstallTarget, setUninstallTarget] = useState<ModuleDescriptor | null>(null)
  const [uninstalling, setUninstalling] = useState(false)
  const [overwriteTarget, setOverwriteTarget] = useState<PendingOverwrite | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [creditsOpen, setCreditsOpen] = useState(false)
  const dragDepthRef = useRef(0)

  const selected = modules.find((item) => item.id === selectedId) ?? modules[0] ?? null
  const enabledCount = modules.filter((item) => item.enabled).length
  const actionBusy = importing || reloading || uninstalling || busyId !== null

  useEffect(() => {
    setCreditsOpen(false)
  }, [selected?.id])

  async function handleToggle(module: ModuleDescriptor, enabled: boolean) {
    if (actionBusy) return
    setBusyId(module.id)
    try {
      const next = await setModuleEnabled(module.id, enabled)
      const updated = next.find((item) => item.id === module.id)
      if (!enabled) {
        toast(`已停用模块「${module.displayName}」`, 'success')
      } else if (updated?.loadError) {
        toast(`已启用「${module.displayName}」，但后端加载失败：${updated.loadError}`, 'error', 4200)
      } else if (updated && updated.conflicts.length > 0) {
        toast(`已启用「${module.displayName}」，但存在冲突：${updated.conflicts[0].message}`, 'error', 4200)
      } else {
        toast(`已启用模块「${module.displayName}」`, 'success')
      }
    } catch (error) {
      toast(`操作失败：${friendlyError(error)}`, 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function handleReload() {
    if (actionBusy) return
    setReloading(true)
    try {
      const next = await reloadModules()
      if (next.length > 0 && !next.some((item) => item.id === selectedId)) {
        setSelectedId(next[0].id)
      }
      const failed = next.filter((item) => item.enabled && item.loadError).length
      const conflicted = next.filter((item) => item.enabled && item.conflicts.length > 0).length
      if (failed > 0) {
        toast(`已刷新模块列表，但有 ${failed} 个模块加载失败`, 'error', 4200)
      } else if (conflicted > 0) {
        toast(`已刷新模块列表，但有 ${conflicted} 个模块存在冲突`, 'error', 4200)
      } else {
        toast(`已刷新模块列表 · ${next.length} 个模块`, 'success')
      }
    } catch (error) {
      toast(`刷新失败：${friendlyError(error)}`, 'error')
    } finally {
      setReloading(false)
    }
  }

  function reportImportResult(result: ModuleImportResult) {
    if (result.needsConfirm && result.filePath) {
      setOverwriteTarget({
        filePath: result.filePath,
        moduleId: result.moduleId ?? '',
        displayName: result.displayName ?? result.moduleId ?? '模块',
        existingVersion: result.existingVersion ?? '未知',
        newVersion: result.newVersion ?? '未知',
      })
      return
    }
    if (Array.isArray(result.modules)) applyModules(result.modules)
    if (result.canceled) return
    if (result.module) {
      const installed = result.module
      setSelectedId(installed.id)
      const message = result.updated
        ? `已更新模块「${installed.displayName}」至 v${installed.version}`
        : `已导入模块「${installed.displayName}」v${installed.version}`
      if (installed.loadError) {
        toast(`${message}，但后端加载失败：${installed.loadError}`, 'error', 4200)
      } else if (installed.conflicts.length > 0) {
        toast(`${message}，但存在冲突：${installed.conflicts[0].message}`, 'error', 4200)
      } else {
        toast(message, 'success')
      }
    } else {
      toast(result.updated ? '模块已更新' : '模块已导入', 'success')
    }
  }

  async function runImport(zipPath?: string, replaceExisting = false) {
    if (actionBusy) return
    setImporting(true)
    try {
      const result = await api.module.importArchive(zipPath, replaceExisting)
      await refreshModuleDiagnostics().catch(() => undefined)
      reportImportResult(result)
    } catch (error) {
      toast(`导入失败：${friendlyError(error)}`, 'error', 4200)
    } finally {
      setImporting(false)
    }
  }

  function handleConfirmOverwrite() {
    const target = overwriteTarget
    if (!target || importing) return
    void runImport(target.filePath, true).finally(() => {
      setOverwriteTarget(null)
    })
  }

  function handleDragEnter(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current += 1
    if (!actionBusy) setDragActive(true)
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragActive(false)
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current = 0
    setDragActive(false)
    if (actionBusy) return
    const files = Array.from(event.dataTransfer.files)
    const archives = files.filter((file) => /\.2inmod$/i.test(file.name))
    if (archives.length === 0) {
      toast('请拖入 .2inmod 模块包', 'error')
      return
    }
    if (archives.length > 1) {
      toast('一次只能导入一个模块包', 'error')
      return
    }
    let filePath = ''
    try {
      filePath = api.module.pathForFile(archives[0])
    } catch {
      filePath = ''
    }
    if (!filePath) {
      toast('无法读取拖入文件的路径，请点击「导入模块」选择文件', 'error')
      return
    }
    void runImport(filePath)
  }

  async function handleUninstall() {
    const target = uninstallTarget
    if (!target || uninstalling) return
    setUninstalling(true)
    try {
      const next = await uninstallModule(target.id)
      const restored = next.some((item) => item.id === target.id)
      setSelectedId(restored ? target.id : (next[0]?.id ?? null))
      setUninstallTarget(null)
      toast(
        restored
          ? `已移除导入版本「${target.displayName}」，恢复内置版本`
          : `已删除模块「${target.displayName}」`,
        'success',
      )
    } catch (error) {
      toast(`删除失败：${friendlyError(error)}`, 'error')
    } finally {
      setUninstalling(false)
    }
  }

  async function handleOpenDirectory(module: ModuleDescriptor) {
    try {
      await api.module.openDirectory(module.id)
      toast('已打开模块目录', 'success')
    } catch (error) {
      toast(`无法打开目录：${friendlyError(error)}`, 'error')
    }
  }

  return (
    <div className="theme-page settings-center-page modules-page" data-modules-page="true">
      <header className="theme-header">
        <PageBackButton />
        <div className="theme-heading">
          <h1>模块配置</h1>
          <p>管理已安装的模块，启用后立即加载，也可以直接拖入 .2inmod 模块包安装</p>
        </div>
        <div className="modules-header__meta">
          <span className="modules-count-chip">
            <span className={`modules-status-dot${enabledCount > 0 ? ' is-on' : ' is-off'}`} />
            {enabledCount} / {modules.length} 已启用
          </span>
          <button
            type="button"
            className="modules-import-btn"
            onClick={() => void runImport()}
            disabled={actionBusy}
          >
            {importing ? (
              <RefreshCw size={13} strokeWidth={2} className="spin" />
            ) : (
              <Upload size={13} strokeWidth={2} />
            )}
            {importing ? '导入中…' : '导入模块'}
          </button>
          <button
            type="button"
            className="theme-reset modules-reload"
            onClick={() => void handleReload()}
            disabled={actionBusy}
          >
            <RefreshCw size={13} strokeWidth={2} className={reloading ? 'spin' : ''} />
            刷新列表
          </button>
        </div>
      </header>

      <div
        className={`modules-layout settings-center-card${dragActive ? ' is-dragging' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <section className="theme-panel modules-list-panel" aria-label="已安装模块">
          <div className="modules-panel__head">
            <div>
              <h2>已安装模块</h2>
              <p>支持 modules 目录与 .2inmod 导入</p>
            </div>
            <span className="modules-count-pill">{modules.length} 个</span>
          </div>

          {modulesState.error && (
            <div className="modules-alert" role="alert">
              <CircleAlert size={15} />
              <div className="modules-alert__body">
                <strong>模块列表加载失败</strong>
                <span>{modulesState.error}</span>
              </div>
            </div>
          )}

          {issues.length > 0 && (
            <div className="modules-scan-issues" role="status">
              <div className="modules-scan-issues__head">
                <TriangleAlert size={13} strokeWidth={2} />
                <span>{issues.length} 个模块文件夹无法识别</span>
              </div>
              <div className="modules-scan-issues__list">
                {issues.map((issue) => (
                  <div className="modules-scan-issue" key={issue.directory}>
                    <strong>{issue.name}</strong>
                    <span>{issue.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!modulesState.loaded ? (
            <div className="modules-empty" data-modules-loading="true">
              <span className="home-state__spinner" />
              <strong>正在加载模块列表…</strong>
            </div>
          ) : modules.length === 0 ? (
            <div className="modules-empty">
              <span className="modules-empty__icon">
                <Box size={26} strokeWidth={1.6} />
              </span>
              <strong>还没有安装模块</strong>
              <p>把 .2inmod 模块包拖到窗口，或点击下方「导入模块」开始安装。</p>
            </div>
          ) : (
            <div className="modules-list">
              {modules.map((module) => {
                const isActive = module.id === selected?.id
                return (
                  <div
                    key={module.id}
                    className={`module-card${isActive ? ' is-active' : ''}${
                      module.enabled ? '' : ' is-disabled'
                    }${busyId === module.id ? ' is-busy' : ''}`}
                  >
                    <button
                      type="button"
                      className="module-card__main"
                      aria-pressed={isActive}
                      onClick={() => setSelectedId(module.id)}
                    >
                      <span className="module-card__icon">
                        <ModuleGlyph kind={module.kind} size={20} />
                      </span>
                      <span className="module-card__text">
                        <span className="module-card__title">
                          <strong>{module.displayName}</strong>
                          <em>v{module.version}</em>
                          {module.source === 'user' && (
                            <span className="module-card__source">
                              {module.overridesBundled ? '覆盖内置' : '导入'}
                            </span>
                          )}
                        </span>
                        <span className="module-card__meta">
                          <span className={`modules-status-dot ${statusClass(module)}`} />
                          {statusText(module)} · {kindLabel(module.kind)}
                        </span>
                        {module.loadError && (
                          <span className="module-card__issue module-card__issue--error">
                            <CircleAlert size={11} strokeWidth={2.2} />
                            <span>加载失败：{module.loadError}</span>
                          </span>
                        )}
                        {module.conflicts.length > 0 && (
                          <span className="module-card__issue module-card__issue--warn">
                            <TriangleAlert size={11} strokeWidth={2.2} />
                            <span>{module.conflicts[0].message}</span>
                          </span>
                        )}
                        {module.capabilities.length > 0 && (
                          <span className="module-card__tags">
                            {module.capabilities.slice(0, 3).map((capability) => (
                              <span key={capability}>{capabilityLabel(capability)}</span>
                            ))}
                            {module.capabilities.length > 3 && (
                              <i>+{module.capabilities.length - 3}</i>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                    <div className="module-card__side" onClick={(event) => event.stopPropagation()}>
                      <Switch
                        checked={module.enabled}
                        disabled={actionBusy}
                        ariaLabel={`${module.displayName} 启用开关`}
                        onChange={(checked) => void handleToggle(module, checked)}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <button
            type="button"
            className={`modules-dropzone${dragActive ? ' is-dragging' : ''}`}
            disabled={actionBusy}
            onClick={() => void runImport()}
          >
            <span className="modules-dropzone__icon">
              {importing ? (
                <RefreshCw size={17} strokeWidth={1.9} className="spin" />
              ) : (
                <Upload size={17} strokeWidth={1.9} />
              )}
            </span>
            <span className="modules-dropzone__text">
              <strong>{importing ? '正在导入模块…' : '导入模块'}</strong>
              <span>点击选择 .2inmod，或把模块包拖到这里</span>
            </span>
          </button>
        </section>

        {dragActive && (
          <div className="modules-drop-overlay" aria-hidden="true">
            <span className="modules-drop-overlay__icon">
              <Upload size={24} strokeWidth={1.8} />
            </span>
            <strong>松开以导入模块</strong>
            <span>仅支持 .2inmod 模块包</span>
          </div>
        )}

        <aside className="theme-panel modules-detail-panel" aria-label="模块详情">
          {selected ? (
            <div className="module-detail__body">
              <div className="module-detail__hero">
                <span className="module-detail__icon">
                  <ModuleGlyph kind={selected.kind} size={27} />
                </span>
                <div className="module-detail__title">
                  <div className="module-detail__title-row">
                    <h2>{selected.displayName}</h2>
                    <span className="module-chip">v{selected.version}</span>
                    <span className="module-chip">
                      {selected.source === 'user'
                        ? selected.overridesBundled
                          ? '覆盖内置'
                          : '已导入'
                        : '内置'}
                    </span>
                    <span
                      className={`module-chip module-chip--state ${
                        selected.enabled ? 'is-on' : 'is-off'
                      }`}
                    >
                      {selected.enabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <p>{selected.id}</p>
                </div>
                <div className="module-detail__switch">
                  <Switch
                    checked={selected.enabled}
                    disabled={actionBusy}
                    ariaLabel={`${selected.displayName} 启用开关`}
                    onChange={(checked) => void handleToggle(selected, checked)}
                  />
                </div>
              </div>

              {selected.description && (
                <p className="module-detail__desc">{selected.description}</p>
              )}

              {selected.loadError && (
                <div className="modules-alert modules-alert--error" role="alert">
                  <CircleAlert size={15} />
                  <div className="modules-alert__body">
                    <strong>模块加载失败</strong>
                    <span>后端加载失败：{selected.loadError}</span>
                  </div>
                  <button
                    type="button"
                    className="module-link-btn modules-alert__action"
                    disabled={actionBusy}
                    onClick={() => void handleReload()}
                  >
                    <RefreshCw size={12} strokeWidth={2} className={reloading ? 'spin' : ''} />
                    重试加载
                  </button>
                </div>
              )}

              {selected.conflicts.length > 0 && (
                <div className="modules-alert modules-alert--warning" role="alert">
                  <TriangleAlert size={15} />
                  <div className="modules-alert__body">
                    <strong>存在模块冲突</strong>
                    {selected.conflicts.map((conflict, index) => (
                      <span key={`${conflict.type}-${conflict.relatedModuleIds.join('-')}-${index}`}>
                        {conflict.message}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="module-detail__actions">
                {selected.kind === 'diagnostic' && selected.enabled && (
                  <button
                    type="button"
                    className="module-link-btn"
                    onClick={() => openDiagnosticsPage()}
                  >
                    <Stethoscope size={13} strokeWidth={1.9} />
                    打开诊断页
                  </button>
                )}
                <button
                  type="button"
                  className="module-link-btn"
                  onClick={() => void handleOpenDirectory(selected)}
                >
                  <FolderOpen size={13} strokeWidth={1.9} />
                  打开目录
                </button>
                {selected.source === 'user' ? (
                  <button
                    type="button"
                    className="module-link-btn module-link-btn--danger"
                    disabled={actionBusy}
                    onClick={() => setUninstallTarget(selected)}
                  >
                    <Trash2 size={13} strokeWidth={1.9} />
                    删除模块
                  </button>
                ) : (
                  <span className="module-detail__builtin-note">
                    内置模块随驱动提供，可停用但不可删除
                  </span>
                )}
              </div>

              <div className="module-stat-grid">
                <div className="module-stat">
                  <span>模块状态</span>
                  <strong className={statusClass(selected)}>{statusText(selected)}</strong>
                </div>
                <div className="module-stat">
                  <span>前端界面</span>
                  <strong>{selected.frontend ? '已提供' : '无'}</strong>
                </div>
                <div className="module-stat">
                  <span>后端服务</span>
                  <strong className={selected.loadError ? 'is-error' : ''}>
                    {backendText(selected)}
                  </strong>
                </div>
              </div>

              {selected.capabilityDetails.length > 0 && (
                <section className="module-section">
                  <div className="module-section__head">
                    <h3>能力说明</h3>
                    <span className="module-muted">{selected.capabilityDetails.length} 项</span>
                  </div>
                  <div className="module-capability-list">
                    {selected.capabilityDetails.map((item) => {
                      const Icon = CAPABILITY_ICONS[item.label] ?? Lightbulb
                      return (
                        <div className="module-capability-card" key={item.label}>
                          <span className="module-capability-card__icon">
                            <Icon size={14} strokeWidth={1.9} />
                          </span>
                          <div className="module-capability-card__body">
                            <strong>{item.label}</strong>
                            {item.tags && item.tags.length > 0 && (
                              <div className="module-capability-tags">
                                {item.tags.map((tag) => (
                                  <span key={tag}>{tag}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              <section className="module-section">
                <h3>基本信息</h3>
                <dl className="module-info-list">
                  <div>
                    <dt>模块来源</dt>
                    <dd>
                      {selected.source === 'bundled'
                        ? '内置模块'
                        : selected.overridesBundled
                          ? '手动导入 · 覆盖内置版本'
                          : '手动导入'}
                    </dd>
                  </div>
                  <div>
                    <dt>模块类型</dt>
                    <dd>{kindLabel(selected.kind)}</dd>
                  </div>
                  <div>
                    <dt>SDK 版本</dt>
                    <dd>{selected.sdk}</dd>
                  </div>
                  <div>
                    <dt>模块能力</dt>
                    <dd className="module-tag-row">
                      {selected.capabilities.length > 0 ? (
                        selected.capabilities.map((capability) => (
                          <span key={capability} className="module-tag">
                            {capabilityLabel(capability)}
                          </span>
                        ))
                      ) : (
                        <span className="module-muted">未声明</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>访问权限</dt>
                    <dd className="module-tag-row">
                      {selected.permissions.length > 0 ? (
                        selected.permissions.map((permission) => (
                          <span key={permission} className="module-tag">
                            {permissionLabel(permission)}
                          </span>
                        ))
                      ) : (
                        <span className="module-muted">未声明</span>
                      )}
                    </dd>
                  </div>
                  {(selected.kind === 'keyboard' || selected.kind === 'mouse') && (
                    <div className="module-info-row--stack module-credits">
                      <div className="module-credits__head">
                        <dt>引用的开源内容</dt>
                        <dd>
                          {selected.openSource.length > 0 ? (
                            <button
                              type="button"
                              className={`module-credits__toggle${creditsOpen ? ' is-open' : ''}`}
                              aria-expanded={creditsOpen}
                              onClick={() => setCreditsOpen((open) => !open)}
                            >
                              {selected.openSource.length} 项
                              <ChevronDown size={12} strokeWidth={2} />
                            </button>
                          ) : (
                            <span className="module-muted">暂未填写</span>
                          )}
                        </dd>
                      </div>
                      {creditsOpen && selected.openSource.length > 0 && (
                        <ul className="module-open-source-list">
                          {selected.openSource.map((item, index) => (
                            <li key={`${index}-${item.name}`} className="module-open-source-item">
                              <div className="module-open-source-item__head">
                                <strong>{item.name}</strong>
                                {item.license && (
                                  <span className="module-open-source-item__license">
                                    {item.license}
                                  </span>
                                )}
                              </div>
                              {item.copyright && (
                                <span className="module-open-source-item__meta">
                                  {item.copyright}
                                </span>
                              )}
                              {item.note && (
                                <span className="module-open-source-item__meta">{item.note}</span>
                              )}
                              {item.url && (
                                <span className="module-open-source-item__url">{item.url}</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {selected.entryAssembly && (
                    <div className="module-info-row--stack">
                      <dt>入口程序集</dt>
                      <dd className="module-mono">{selected.entryAssembly}</dd>
                    </div>
                  )}
                  {selected.details.map((item) => (
                    <div key={item.label}>
                      <dt>{item.label}</dt>
                      <dd>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="module-section">
                <h3>安装位置</h3>
                <Tooltip content={selected.directory}>
                  <div className="module-dir-box">{selected.directory}</div>
                </Tooltip>
              </section>

              {(selected.skins.length > 0 || Object.keys(selected.skinsByModel ?? {}).length > 0) && (
                <section className="module-section">
                  <h3>外观皮肤</h3>
                  {Object.keys(selected.skinsByModel ?? {}).length > 0 ? (
                    <div className="module-skin-groups">
                      {Object.entries(selected.skinsByModel ?? {}).map(([modelKey, skins]) => (
                        <div key={modelKey} className="module-skin-group">
                          <div className="module-skin-group__head">
                            <strong>{modelKey.toUpperCase()}</strong>
                            <span className="module-muted">{skins.length} 套</span>
                          </div>
                          <div className="module-skins">
                            {skins.map((skin) => (
                              <div key={`${modelKey}-${skin.name}`} className="module-skin">
                                {skin.img ? (
                                  <img src={skin.img} alt="" draggable={false} />
                                ) : (
                                  <span className="module-skin__placeholder" />
                                )}
                                <div className="module-skin__text">
                                  <strong>
                                    <span
                                      className="module-skin__swatch"
                                      style={{ backgroundColor: skin.color }}
                                    />
                                    {skin.name}
                                  </strong>
                                  {skin.blurb && <span>{skin.blurb}</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="module-skins">
                      {selected.skins.map((skin) => (
                        <div key={skin.name} className="module-skin">
                          {skin.img ? (
                            <img src={skin.img} alt="" draggable={false} />
                          ) : (
                            <span className="module-skin__placeholder" />
                          )}
                          <div className="module-skin__text">
                            <strong>
                              <span
                                className="module-skin__swatch"
                                style={{ backgroundColor: skin.color }}
                              />
                              {skin.name}
                            </strong>
                            {skin.blurb && <span>{skin.blurb}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {selected.hidFilters.length > 0 && (
                <section className="module-section">
                  <div className="module-section__head">
                    <h3>HID 设备筛选</h3>
                    <span className="module-muted">{selected.hidFilters.length} 条规则</span>
                  </div>
                  <div className="module-hid-list">
                    {Array.from(
                      new Map(
                        selected.hidFilters.map((filter) => [
                          `${filter.vendorId}:${filter.productId}`,
                          filter,
                        ]),
                      ).values(),
                    ).map((filter) => (
                      <span
                        key={`${filter.vendorId}:${filter.productId}`}
                        className="module-hid-chip"
                      >
                        <Usb size={12} strokeWidth={1.9} />
                        {filter.vendorId} : {filter.productId}
                      </span>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="modules-empty modules-empty--detail">
              <span className="modules-empty__icon">
                <Package size={26} strokeWidth={1.6} />
              </span>
              <strong>选择一个模块</strong>
              <p>从左侧选一个模块，查看它的信息和启用状态。</p>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={overwriteTarget !== null}
        title="模块已安装"
        message={
          overwriteTarget
            ? `「${overwriteTarget.displayName}」已安装 v${overwriteTarget.existingVersion}，导入版本为 v${overwriteTarget.newVersion}。\n覆盖更新会先停止当前模块再替换为新版本，是否继续？`
            : ''
        }
        confirmLabel="覆盖更新"
        cancelLabel="取消"
        busy={importing}
        onConfirm={handleConfirmOverwrite}
        onCancel={() => {
          if (!importing) setOverwriteTarget(null)
        }}
      />

      <ConfirmDialog
        open={uninstallTarget !== null}
        title="删除模块"
        message={
          uninstallTarget?.overridesBundled
            ? `确定要删除导入版本「${uninstallTarget.displayName}」吗？\n删除后会恢复驱动内置版本，设备配置与用户数据不会删除。`
            : `确定要删除「${uninstallTarget?.displayName ?? ''}」吗？\n模块文件和对应后端会被移除，设备配置与用户数据不会删除。`
        }
        confirmLabel="删除模块"
        cancelLabel="取消"
        danger
        busy={uninstalling}
        onConfirm={() => void handleUninstall()}
        onCancel={() => {
          if (!uninstalling) setUninstallTarget(null)
        }}
      />
    </div>
  )
}