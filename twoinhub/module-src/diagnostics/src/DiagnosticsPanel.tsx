import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  CircleAlert,
  Download,
  FileJson,
  FolderOpen,
  Play,
  Radio,
  RefreshCw,
  Square,
  Stethoscope,
  Usb,
} from 'lucide-react'

import type {
  DiagKeyEvent,
  DiagLogEntry,
  DiagProbeResult,
  DiagQueryResponse,
  DiagQueryResult,
  DiagReport,
} from '../shared/types'
import { api, toast } from '@/shared/bridge'

function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

function hex4(value: number): string {
  return value.toString(16).toUpperCase().padStart(4, '0')
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN', { hour12: false })
}

function formatClock(ms: number): string {
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return String(ms)
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '—'
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(2)} MB`
}

function statusLabel(probe: DiagProbeResult): string {
  if (probe.status === 'identity') return '已识别'
  if (probe.status === 'ok') return '已响应'
  if (probe.status === 'skipped') return '已跳过'
  if (probe.status === 'error') return '失败'
  return '未知'
}

function reasonText(reason: string | undefined): string {
  if (!reason) return '—'
  const map: Record<string, string> = {
    'lease-held': '接口正被活动模块占用',
    'unsupported-interface': '非目标设备接口',
    'layout-unverified': '收到 0x05 回包但未确认无线 PSD 布局',
    'ping-unconfirmed': '无线 0x07 ping 未确认',
    'no-reply': '无回包',
    'bad-frame': '回包格式不符',
    'device-error': '设备返回错误',
    'zero-identity': '身份字节全为 0',
    'transport-error': '传输错误',
    'disabled-by-env': 'TWOINHUB_DIAGNOSTICS_HID=off',
    'mock-transport': 'mock 模式不访问真机 HID',
    'non-windows': '仅 Windows 支持 HID 枚举/探测',
    'native-hid-unavailable': '原生 HID 模块不可用',
    'worker-error': '诊断 worker 出错',
    'no-version-response': 'S99 未返回版本',
  }
  return map[reason] ?? reason
}

function probeSummary(probe: DiagProbeResult): string {
  if (probe.probe === 'g5-psd') {
    if (probe.status === 'identity') {
      return probe.matchedModules && probe.matchedModules.length > 0
        ? `PSD ${probe.observed ?? ''} → ${probe.matchedModules.join(', ')}`
        : `PSD ${probe.observed ?? ''}（未匹配已声明模块）`
    }
    if (probe.status === 'skipped' && probe.owner?.moduleId) {
      return `占用模块 ${probe.owner.moduleId}${probe.owner.pid ? ` · PID ${probe.owner.pid}` : ''}`
    }
    return probe.observed ? `PSD ${probe.observed}` : `原因：${reasonText(probe.reason)}`
  }
  if (probe.probe === 's99-version') {
    if (probe.status === 'ok') return `版本 ${probe.version ?? '已响应'}`
    return `原因：${reasonText(probe.reason)}`
  }
  return reasonText(probe.reason)
}

function queryStatusLabel(result: DiagQueryResult): string {
  if (result.status === 'ok') return '完成'
  if (result.status === 'partial') return '部分成功'
  if (result.status === 'skipped') return '已跳过'
  return '失败'
}

function querySummary(result: DiagQueryResult): string {
  if (result.status === 'skipped' && result.reason === 'lease-held') {
    return `接口正被活动模块占用${result.owner?.moduleId ? `（${result.owner.moduleId}${result.owner.pid ? ` · PID ${result.owner.pid}` : ''}）` : ''}`
  }
  const parts: string[] = []
  if (result.identity?.ok && result.identity.psd) parts.push(`PSD ${result.identity.psd}`)
  if (result.keymap?.ok) parts.push(`键位表 ${result.keymap.layers.filter((layer) => layer.ok).length}/4 层`)
  if (result.config?.ok) {
    parts.push(`配置 ${result.config.length ?? 0}B${result.config.tailValid === false ? '（尾标记异常）' : ''}`)
  }
  if (result.battery?.ok) {
    parts.push(
      result.battery.percent != null
        ? `电量 ${result.battery.percent}%`
        : `电量原始 ${result.battery.rawHex ?? '—'}`,
    )
  }
  if (parts.length > 0) return parts.join(' · ')
  return `原因：${reasonText(result.reason)}`
}

export function DiagnosticsPanel() {
  const [report, setReport] = useState<DiagReport | null>(null)
  const [query, setQuery] = useState<DiagQueryResponse | null>(null)
  const [querying, setQuerying] = useState(false)
  const [collecting, setCollecting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const [keyEvents, setKeyEvents] = useState<DiagKeyEvent[]>([])
  const [logTab, setLogTab] = useState<'main' | 'worker'>('main')
  const [openRaw, setOpenRaw] = useState(false)

  useEffect(() => {
    let disposed = false
    void (async () => {
      try {
        const events = await api.keyEvents()
        if (!disposed) setKeyEvents(events)
      } catch {
        // ignore; report still works
      }
    })()
    const off = api.onKey((event) => {
      setKeyEvents((prev) => {
        const next = [...prev, event]
        return next.length > 120 ? next.slice(next.length - 120) : next
      })
    })
    return () => {
      disposed = true
      off()
    }
  }, [])

  const counts = useMemo(() => {
    if (!report) return null
    return {
      interfaces: report.hid.interfaces.length,
      probes: report.identityProbes.length,
      leftWithLease: report.identityProbes.filter((probe) => probe.reason === 'lease-held').length,
      verified: report.identityProbes.filter(
        (probe) => probe.status === 'identity' || probe.status === 'ok',
      ).length,
      modules: report.modules.disk.length,
      errors: report.identityProbes.filter((probe) => probe.status === 'error').length,
      logs: report.mainLogs.length,
    }
  }, [report])

  async function handleCollect() {
    if (collecting) return
    setCollecting(true)
    setError(null)
    try {
      const snapshot = await api.collectSnapshot()
      const next = await api.collect(snapshot)
      setReport(next)
      const parts = [
        `${next.hid.skipped ? 'HID 已跳过' : `枚举到 ${next.hid.interfaces.length} 个接口`}`,
        next.identityProbes.length > 0 ? `探测 ${next.identityProbes.length} 项` : '无可探测设备',
        next.modules.disk.length > 0 ? `${next.modules.disk.length} 个模块` : null,
      ].filter(Boolean)
      toast(`诊断完成：${parts.join(' · ')}`, 'success')
    } catch (collectError) {
      const message = errorMessage(collectError)
      setError(message)
      toast(`诊断失败：${message}`, 'error')
    } finally {
      setCollecting(false)
    }
  }

  async function handleQuery() {
    if (querying) return
    setQuerying(true)
    setError(null)
    try {
      const next = await api.query()
      setQuery(next)
      if (!next.ok) {
        const message = next.message ?? '设备查询失败'
        setError(message)
        toast(`设备查询失败：${message}`, 'error')
        return
      }
      if (next.skipped) {
        toast(`设备查询已跳过：${reasonText(next.skippedReason)}`, 'info')
        return
      }
      const okCount = next.results.filter((result) => result.status === 'ok' || result.status === 'partial').length
      toast(`设备查询完成：${next.results.length} 个接口，${okCount} 个有响应`, okCount > 0 ? 'success' : 'info')
    } catch (queryError) {
      const message = errorMessage(queryError)
      setError(message)
      toast(`设备查询失败：${message}`, 'error')
    } finally {
      setQuerying(false)
    }
  }

  async function handleExport() {
    if (exporting) return
    setExporting(true)
    try {
      const result = await api.exportReport()
      if (result.canceled) return
      if (result.ok && result.path) toast(`已导出诊断文件：${result.path}`, 'success', 4200)
      else toast(`导出失败：${result.message ?? '未知错误'}`, 'error')
    } catch (exportError) {
      toast(`导出失败：${errorMessage(exportError)}`, 'error')
    } finally {
      setExporting(false)
    }
  }

  async function handleOpenDirectory() {
    try {
      await api.openDirectory()
    } catch (openError) {
      toast(`无法打开诊断目录：${errorMessage(openError)}`, 'error')
    }
  }

  async function handleOpenLogDirectory() {
    try {
      await api.openLogDirectory()
    } catch (openError) {
      toast(`无法打开日志目录：${errorMessage(openError)}`, 'error')
    }
  }

  async function handleListenToggle() {
    try {
      if (listening) {
        const result = await api.listenStop()
        setListening(false)
        toast(result.message, result.ok ? 'info' : 'error')
      } else {
        const result = await api.listenStart()
        setListening(result.ok)
        toast(result.message, result.ok ? 'success' : 'error')
      }
    } catch (listenError) {
      toast(`按键听测失败：${errorMessage(listenError)}`, 'error')
    }
  }

  async function handleClearKeys() {
    try {
      await api.clearKeys()
      setKeyEvents([])
    } catch {
      setKeyEvents([])
    }
  }

  const mainLogs: DiagLogEntry[] = report?.mainLogs ?? []

  return (
    <div className="diag-panel" data-diagnostics-panel="true">
      <header className="diag-header">
        <div className="diag-heading">
          <span className="diag-heading__icon">
            <Stethoscope size={20} strokeWidth={1.9} />
          </span>
          <div>
            <h2>设备诊断</h2>
            <p>只读采集环境、模块/协调状态、HID 枚举、身份回包和按键听测；不写入键盘灯光、配置、宏或键位。</p>
          </div>
        </div>
        <div className="diag-header__status">
          <span className={`diag-chip${listening ? ' is-live' : ''}`}>
            <Radio size={12} strokeWidth={2} />
            {listening ? '听键中' : '未听键'}
          </span>
          {report && (
            <span className="diag-chip diag-chip--muted">{formatTime(report.generatedAt)}</span>
          )}
        </div>
      </header>

      <div className="diag-layout settings-center-card">
        <section className="diag-main" aria-label="诊断结果">
          {error && (
            <div className="diag-alert" role="alert">
              <CircleAlert size={15} strokeWidth={2} />
              <div>
                <strong>诊断失败</strong>
                <span>{error}</span>
              </div>
            </div>
          )}

          {!report ? (
            <div className="diag-empty">
              <span className="diag-empty__icon">
                <Activity size={26} strokeWidth={1.6} />
              </span>
              <strong>还没有诊断报告</strong>
              <p>点击右侧「运行诊断」生成报告。若键盘正在使用中，探测会自动跳过被占用的接口并在报告中说明。</p>
              <button
                type="button"
                className="diag-primary-btn"
                disabled={collecting}
                onClick={() => void handleCollect()}
              >
                <Play size={13} strokeWidth={2} />
                {collecting ? '正在采集…' : '运行诊断'}
              </button>
            </div>
          ) : (
            <>
              <div className="diag-summary-grid">
                <div className="diag-stat">
                  <span>HID 接口</span>
                  <strong>{report.hid.skipped ? '已跳过' : counts?.interfaces ?? 0}</strong>
                  <em>{report.hid.skipped ? reasonText(report.hid.skippedReason ?? undefined) : `VID ${report.hid.vendorIds.map((vid) => `0x${hex4(vid)}`).join(' / ') || '—'}`}</em>
                </div>
                <div className="diag-stat">
                  <span>身份探测</span>
                  <strong>{counts?.verified ?? 0} / {counts?.probes ?? 0}</strong>
                  <em>{counts?.leftWithLease ? `${counts.leftWithLease} 项被活动模块占用跳过` : '只读回包 / 跳过原因'}</em>
                </div>
                <div className="diag-stat">
                  <span>已安装模块</span>
                  <strong>{report.modules.disk.length}</strong>
                  <em>{report.modules.disabled.length > 0 ? `${report.modules.disabled.length} 个禁用` : '全部启用'}</em>
                </div>
                <div className="diag-stat">
                  <span>设备与日志</span>
                  <strong>{report.devices.length} / {counts?.logs ?? 0}</strong>
                  <em>{report.savedPath ? '已写入 latest.json' : report.saveError ?? '未写入'}</em>
                </div>
              </div>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>运行环境</h3>
                  <span>{report.app.isPackaged ? '打包版' : '开发态'}</span>
                </div>
                <dl className="diag-kv">
                  <div><dt>应用版本</dt><dd>{report.app.version || '—'}</dd></div>
                  <div><dt>Electron / Chrome</dt><dd>{report.app.electron || '—'} / {report.app.chrome || '—'}</dd></div>
                  <div><dt>Node / 平台</dt><dd>{report.app.node || '—'} · {report.app.platform} {report.app.arch}</dd></div>
                  <div><dt>数据目录</dt><dd className="diag-mono">{report.app.userDataDir}</dd></div>
                  <div><dt>模块目录</dt><dd className="diag-mono">{report.app.modulesDir}</dd></div>
                  <div><dt>协调策略</dt><dd>{report.coordination.policy.present ? (report.coordination.policy.valid ? `有效 · generation ${report.coordination.policy.generation}` : `无效：${report.coordination.policy.error ?? ''}`) : '尚未发布'}</dd></div>
                  <div><dt>协调租约</dt><dd>{report.coordination.leases.length} 个（{report.coordination.leases.filter((lease) => lease.held).length} 个有效）</dd></div>
                  <div><dt>环境变量</dt><dd className="diag-mono">{Object.entries(report.app.env).filter(([, value]) => value !== null).map(([key, value]) => `${key}=${value}`).join('  ') || '—'}</dd></div>
                </dl>
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>HID 枚举</h3>
                  <span>{report.hid.error ? `部分失败：${report.hid.error}` : report.hid.skipped ? reasonText(report.hid.skippedReason ?? undefined) : `${report.hid.interfaces.length} 个接口`}</span>
                </div>
                {report.hid.interfaces.length === 0 ? (
                  <p className="diag-muted">
                    {report.hid.skipped
                      ? `未执行 HID 枚举：${reasonText(report.hid.skippedReason ?? undefined)}`
                      : '未枚举到相关厂商的 HID 接口。'}
                  </p>
                ) : (
                  <div className="diag-table-wrap">
                    <table className="diag-table">
                      <thead>
                        <tr>
                          <th>VID:PID</th>
                          <th>Usage</th>
                          <th>Input / Output / Feature</th>
                          <th>产品串</th>
                          <th>路径</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.hid.interfaces.map((iface) => (
                          <tr key={iface.path}>
                            <td className="diag-mono">{hex4(iface.vendorId)}:{hex4(iface.productId)}</td>
                            <td className="diag-mono">0x{hex4(iface.usagePage)}/0x{iface.usage.toString(16).padStart(2, '0')}</td>
                            <td className="diag-mono">{iface.inputReportLength} / {iface.outputReportLength} / {iface.featureReportLength}</td>
                            <td>{iface.productString ?? '—'}</td>
                            <td className="diag-mono diag-path">{iface.path}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>身份只读探测</h3>
                  <span>{report.identityProbes.length} 项</span>
                </div>
                {report.identityProbes.length === 0 ? (
                  <p className="diag-muted">
                    {report.hid.skipped
                      ? 'HID 已跳过，未执行身份探测。'
                      : '没有可探测的 G5 / S99 接口。'}
                  </p>
                ) : (
                  <div className="diag-probe-list">
                    {report.identityProbes.map((probe, index) => (
                      <article className="diag-probe" key={`${probe.path}-${probe.probe}-${index}`}>
                        <div className="diag-probe__head">
                          <span className="diag-probe__key">
                            <Usb size={13} strokeWidth={2} />
                            {probe.hidKey}
                          </span>
                          <span className="diag-chip diag-chip--sm">{probe.channel === 'wireless' ? '2.4G' : probe.channel === 'wired' ? 'USB' : '未知通道'}</span>
                          <span className="diag-chip diag-chip--sm">{probe.probe === 'g5-psd' ? 'G5 PSD' : probe.probe === 's99-version' ? 'S99 版本' : '仅枚举'}</span>
                          <span className={`diag-probe__status is-${probe.status}`}>{statusLabel(probe)}</span>
                        </div>
                        <p className="diag-probe__summary">{probeSummary(probe)}</p>
                        <dl className="diag-kv diag-kv--compact">
                          {probe.expected && probe.expected.length > 0 && (
                            <div><dt>期望 PSD</dt><dd className="diag-mono">{probe.expected.join(' / ')}</dd></div>
                          )}
                          {probe.observed && (
                            <div><dt>实测 PSD</dt><dd className="diag-mono">{probe.observed}</dd></div>
                          )}
                          {probe.claims && probe.claims.length > 0 && (
                            <div><dt>声明模块</dt><dd className="diag-mono">{probe.claims.map((claim) => `${claim.moduleId}=${claim.token}`).join(' ; ')}</dd></div>
                          )}
                          {probe.rawHex && (
                            <div><dt>原始回包</dt><dd className="diag-mono">{probe.rawHex}</dd></div>
                          )}
                          {probe.reason && (
                            <div><dt>原因</dt><dd>{reasonText(probe.reason)}</dd></div>
                          )}
                          <div><dt>接口路径</dt><dd className="diag-mono diag-path">{probe.path}</dd></div>
                        </dl>
                        {probe.trace && probe.trace.length > 0 && (
                          <details className="diag-trace">
                            <summary>探测 trace（{probe.trace.length} 行）</summary>
                            <pre>{probe.trace.join('\n')}</pre>
                          </details>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>设备安全查询</h3>
                  <span>{query ? `${query.results.length} 个接口 · ${formatTime(query.generatedAt)}` : '只读 GET：身份 / 配置 / 电量 / 键位表'}</span>
                </div>
                {!query ? (
                  <p className="diag-muted">点击右侧「安全查询设备数据」读取 258A 系列（G5 / K98Pro）的身份、配置、电量和键位表；只发送只读查询命令，不写入任何配置。</p>
                ) : query.skipped ? (
                  <p className="diag-muted">未执行设备查询：{reasonText(query.skippedReason)}</p>
                ) : query.results.length === 0 ? (
                  <p className="diag-muted">没有可查询的 258A 系列接口。</p>
                ) : (
                  <div className="diag-probe-list">
                    {query.results.map((result, index) => (
                      <article className="diag-probe" key={`${result.path}-${index}`}>
                        <div className="diag-probe__head">
                          <span className="diag-probe__key">
                            <Usb size={13} strokeWidth={2} />
                            {result.hidKey}
                          </span>
                          <span className="diag-chip diag-chip--sm">{result.channel === 'wireless' ? '2.4G' : result.channel === 'wired' ? 'USB' : '未知通道'}</span>
                          <span className="diag-chip diag-chip--sm">{result.family === 'k98pro' ? 'K98Pro' : result.family === 'g5' ? 'G5' : '未知系列'}</span>
                          {result.modelName && <span className="diag-chip diag-chip--sm">{result.modelName}</span>}
                          <span className={`diag-probe__status is-${result.status === 'ok' ? 'ok' : result.status === 'error' ? 'error' : result.status === 'skipped' ? 'unknown' : 'unknown'}`}>{queryStatusLabel(result)}</span>
                        </div>
                        <p className="diag-probe__summary">{querySummary(result)}</p>
                        {result.status !== 'skipped' && (
                          <div className="diag-query-grid">
                            <div className="diag-query-card">
                              <strong>身份</strong>
                              <span className="diag-mono">
                                {result.identity?.ok
                                  ? result.identity.psd ?? result.identity.rawHex ?? '已响应'
                                  : `失败：${reasonText(result.identity?.reason)}`}
                              </span>
                            </div>
                            <div className="diag-query-card">
                              <strong>配置</strong>
                              <span className="diag-mono">
                                {result.config?.ok
                                  ? `${result.config.length ?? 0}B · ${result.config.tailValid === false ? '尾标记异常' : result.config.tailValid ? '5A A5 正常' : '无尾标记'}`
                                  : `失败：${reasonText(result.config?.reason)}`}
                              </span>
                            </div>
                            <div className="diag-query-card">
                              <strong>电量</strong>
                              <span className="diag-mono">
                                {result.battery?.ok
                                  ? result.battery.percent != null
                                    ? `${result.battery.percent}%${result.battery.charging ? ' · 充电中' : ''}（${result.battery.state ?? '—'}）`
                                    : `原始 ${result.battery.rawHex ?? '—'}`
                                  : `失败：${reasonText(result.battery?.reason)}`}
                              </span>
                            </div>
                            <div className="diag-query-card">
                              <strong>键位表</strong>
                              <span className="diag-mono">
                                {result.keymap?.ok
                                  ? result.keymap.layers
                                      .filter((layer) => layer.ok)
                                      .map((layer) => `L${layer.layer}:${layer.slots?.length ?? 0}`)
                                      .join(' · ')
                                  : `失败：${reasonText(result.keymap?.reason)}`}
                              </span>
                            </div>
                          </div>
                        )}
                        {result.keymap?.ok && (
                          <details className="diag-trace">
                            <summary>键位表详情（{result.keymap.layers.filter((layer) => layer.ok).length} 层）</summary>
                            <div className="diag-keymap-layers">
                              {result.keymap.layers.filter((layer) => layer.ok).map((layer) => (
                                <details key={layer.layer} className="diag-keymap-layer">
                                  <summary>层 {layer.layer} · {layer.slots?.length ?? 0} 项 · {layer.tableHex ? `${layer.tableHex.length / 2}B` : ''}</summary>
                                  {layer.slots && layer.slots.length > 0 ? (
                                    <table className="diag-table">
                                      <thead>
                                        <tr><th>槽</th><th>键</th><th>类别</th><th>目标</th><th>写入码</th></tr>
                                      </thead>
                                      <tbody>
                                        {layer.slots.map((slot) => (
                                          <tr key={slot.slot}>
                                            <td className="diag-mono">{slot.slot}</td>
                                            <td>{slot.keyLabel}</td>
                                            <td>{slot.category}</td>
                                            <td>{slot.target}</td>
                                            <td className="diag-mono">{slot.code}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  ) : (
                                    <p className="diag-muted">该层无解析出的槽位（原始表已记录）。</p>
                                  )}
                                  {layer.tableHex && (
                                    <details className="diag-trace">
                                      <summary>原始键位表 hex（{layer.tableHex.length / 2}B）</summary>
                                      <pre>{layer.tableHex}</pre>
                                    </details>
                                  )}
                                </details>
                              ))}
                            </div>
                          </details>
                        )}
                        {result.trace && result.trace.length > 0 && (
                          <details className="diag-trace">
                            <summary>查询 trace（{result.trace.length} 行）</summary>
                            <pre>{result.trace.join('\n')}</pre>
                          </details>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>设备与模块</h3>
                  <span>{report.devices.length} 个设备 · {report.modules.disk.length} 个模块</span>
                </div>
                <div className="diag-table-wrap">
                  <table className="diag-table">
                    <thead>
                      <tr>
                        <th>模块 ID</th>
                        <th>版本</th>
                        <th>类型</th>
                        <th>启用</th>
                        <th>HID</th>
                        <th>身份声明</th>
                        <th>后端</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.modules.disk.map((module) => (
                        <tr key={`${module.id}-${module.directory}`}>
                          <td className="diag-mono">{module.id}</td>
                          <td>{module.version || '—'}</td>
                          <td>{module.kind || '—'}</td>
                          <td>{module.effectiveEnabled ? '是' : '否'}</td>
                          <td className="diag-mono">{module.hidKeys.length > 0 ? module.hidKeys.join(', ') : '—'}</td>
                          <td className="diag-mono">
                            {module.identification.declared
                              ? module.identification.valid
                                ? `${module.identification.scheme} · ${Object.values(module.identification.claims).flat().join(', ')}`
                                : `无效：${module.identification.errors.join('; ')}`
                              : '未声明'}
                          </td>
                          <td>{module.backendExists ? '已部署' : '缺失'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {report.devices.length > 0 && (
                  <div className="diag-table-wrap diag-table-wrap--gap">
                    <table className="diag-table">
                      <thead>
                        <tr>
                          <th>当前设备</th>
                          <th>型号</th>
                          <th>连接</th>
                          <th>传输</th>
                          <th>所属模块</th>
                          <th>固件</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.devices.map((device) => (
                          <tr key={device.id}>
                            <td>{device.name || device.id}</td>
                            <td>{device.model}</td>
                            <td>{device.connected ? (device.connection === 'wireless' ? '2.4G' : 'USB') : '离线'}</td>
                            <td>{device.transport ?? '—'}</td>
                            <td className="diag-mono">{device.moduleId ?? '—'}</td>
                            <td>{device.firmware || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>主进程日志</h3>
                  <div className="diag-tabs">
                    <button
                      type="button"
                      className={logTab === 'main' ? 'is-active' : ''}
                      onClick={() => setLogTab('main')}
                    >
                      主进程 {mainLogs.length}
                    </button>
                    <button
                      type="button"
                      className={logTab === 'worker' ? 'is-active' : ''}
                      onClick={() => setLogTab('worker')}
                    >
                      Worker {mainLogs.filter((entry) => entry.level === 'worker').length}
                    </button>
                  </div>
                </div>
                {(() => {
                  const logs = logTab === 'worker'
                    ? mainLogs.filter((entry) => entry.level === 'worker')
                    : mainLogs.filter((entry) => entry.level !== 'worker')
                  if (logs.length === 0) return <p className="diag-muted">暂无日志。</p>
                  return (
                    <div className="diag-log">
                      {logs.map((entry, index) => (
                        <div className={`diag-log__line is-${entry.level}`} key={`${entry.at}-${index}`}>
                          <span className="diag-log__time">{formatTime(entry.at)}</span>
                          <span className="diag-log__level">{entry.level}</span>
                          <span className="diag-log__text">{entry.text}</span>
                        </div>
                      ))}
                    </div>
                  )
                })()}
              </section>

              <section className="diag-section">
                <div className="diag-section__head">
                  <h3>持久化日志文件</h3>
                  <span>{report.logs.files.length} 个 · 尾部 48KB / 最多 200 行</span>
                </div>
                {report.logs.files.length === 0 ? (
                  <p className="diag-muted">还没有日志文件，重启应用并操作键盘后再运行诊断。</p>
                ) : (
                  <div className="diag-log-files">
                    {report.logs.files.map((file) => (
                      <details className="diag-log-file" key={file.path} open={file.kind === 'global'}>
                        <summary>
                          <span className="diag-log-file__source">
                            {file.kind === 'global' ? '全局主进程' : `模块 · ${file.source}`}
                          </span>
                          <span className="diag-log-file__path diag-mono">{file.path}</span>
                          <span className="diag-log-file__meta">
                            {formatBytes(file.size)} · {formatTime(file.modifiedAt)}
                            {file.truncated ? ' · 仅尾部' : ''}
                          </span>
                        </summary>
                        {file.lines.length === 0 ? (
                          <p className="diag-log-file__empty">日志文件为空。</p>
                        ) : (
                          <div className="diag-log-file__lines">
                            {file.lines.map((line, index) => (
                              <div key={index}>{line}</div>
                            ))}
                          </div>
                        )}
                      </details>
                    ))}
                  </div>
                )}
              </section>

              <section className="diag-section">
                <button
                  type="button"
                  className="diag-raw-toggle"
                  aria-expanded={openRaw}
                  onClick={() => setOpenRaw((open) => !open)}
                >
                  <FileJson size={13} strokeWidth={2} />
                  {openRaw ? '收起完整报告 JSON' : '查看完整报告 JSON'}
                </button>
                {openRaw && (
                  <pre className="diag-raw">{JSON.stringify(report, null, 2)}</pre>
                )}
              </section>
            </>
          )}
        </section>

        <aside className="diag-side" aria-label="诊断操作">
          <div className="diag-side__head">
            <strong>诊断操作</strong>
          </div>
          <button
            type="button"
            className="diag-primary-btn diag-primary-btn--full"
            disabled={collecting}
            onClick={() => void handleCollect()}
          >
            {collecting ? <RefreshCw size={13} strokeWidth={2} className="spin" /> : <Play size={13} strokeWidth={2} />}
            {collecting ? '正在采集…' : report ? '重新运行诊断' : '运行诊断'}
          </button>
          <button
            type="button"
            className="diag-secondary-btn"
            disabled={querying || collecting}
            onClick={() => void handleQuery()}
          >
            <Activity size={13} strokeWidth={2} className={querying ? 'spin' : undefined} />
            {querying ? '正在查询…' : '安全查询设备数据'}
          </button>
          <p className="diag-side__hint">
            只读查询 G5 / K98Pro（258A 系列）的身份、配置、电量与键位表，发送 GET 命令；接口被活动模块占用时自动跳过，不写入任何配置。
          </p>
          <button
            type="button"
            className="diag-secondary-btn"
            disabled={!report || exporting}
            onClick={() => void handleExport()}
          >
            <Download size={13} strokeWidth={2} />
            {exporting ? '正在导出…' : '导出诊断文件'}
          </button>
          <button
            type="button"
            className="diag-secondary-btn"
            onClick={() => void handleOpenDirectory()}
          >
            <FolderOpen size={13} strokeWidth={2} />
            打开诊断目录
          </button>
          <button
            type="button"
            className="diag-secondary-btn"
            onClick={() => void handleOpenLogDirectory()}
          >
            <FolderOpen size={13} strokeWidth={2} />
            打开日志目录
          </button>

          <div className="diag-side__divider" />

          <div className="diag-side__head">
            <strong>按键听测</strong>
            <span className={`diag-chip diag-chip--sm${listening ? ' is-live' : ''}`}>
              {listening ? '运行中' : '已停止'}
            </span>
          </div>
          <p className="diag-side__hint">
            监听本机键盘/鼠标事件，仅记录键名与按下/抬起；不读取或写入键盘设备。
          </p>
          <div className="diag-side__row">
            <button
              type="button"
              className={`diag-secondary-btn${listening ? ' is-active' : ''}`}
              onClick={() => void handleListenToggle()}
              disabled={collecting}
            >
              {listening ? <Square size={12} strokeWidth={2} /> : <Radio size={13} strokeWidth={2} />}
              {listening ? '停止听键' : '开始听键'}
            </button>
            <button
              type="button"
              className="diag-secondary-btn"
              disabled={keyEvents.length === 0}
              onClick={() => void handleClearKeys()}
            >
              清空
            </button>
          </div>
          {keyEvents.length > 0 && (
            <div className="diag-keys">
              {keyEvents.slice(-24).reverse().map((event, index) => (
                <div className="diag-key" key={`${event.at}-${index}`}>
                  <span className="diag-key__time">{formatClock(event.at)}</span>
                  <span className="diag-key__name">{event.name}</span>
                  <span className={`diag-key__dir${event.down ? ' is-down' : ''}`}>
                    {event.down ? '按下' : '抬起'}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="diag-side__divider" />
          <p className="diag-side__note">
            如果键盘正在使用中，对应接口会被活动模块持有，探测会跳过并记录「接口正被活动模块占用」。可先在「模块配置」中停用对应的键盘模块，再运行诊断获取回包。
          </p>
        </aside>
      </div>
    </div>
  )
}
