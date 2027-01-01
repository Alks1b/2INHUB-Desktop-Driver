import {
  Activity,
  AppWindow,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Calculator,
  ClipboardPaste,
  Computer,
  Copy,
  FilePlus2,
  FolderOpen,
  Gauge,
  House,
  Keyboard,
  Lightbulb,
  Lock,
  Mail,
  Moon,
  Monitor,
  MonitorOff,
  MonitorPlay,
  Palette,
  PanelsTopLeft,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Star,
  Square,
  SquareX,
  Sun,
  SunDim,
  SunMedium,
  Terminal,
  TextSelect,
  Undo2,
  Volume1,
  Volume2,
  VolumeX,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { ReactNode } from 'react'

import type { MacroSlot } from '@shared/config'

import { Tooltip } from '@/components/ui/Tooltip'
import {
  BASE_BOARD_COLUMNS,
  BASE_BOARD_ROWS,
  BASE_KEY_BOARD,
  OFFICE_GROUPS,
  MEDIA_GROUPS,
  MOUSE_GROUPS,
  SYSTEM_GROUPS,
  isMacroSendable,
  macroSummary,
  macroTargets,
  type RemapGroup,
  type RemapLibraryTab,
  type RemapTarget,
} from '@/data/remap'

/** Windows 键图形（四格窗），用于 Win 组合键与锁 Win 键，替代错误的 Command 符号。 */
function WindowsKeyGlyph() {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M3.5 5.4 10.8 4.3v7.3H3.5V5.4Zm8.4-1.2L20.5 3v8.6h-8.6V4.2ZM3.5 12.6h7.3v7.3L3.5 18.8v-6.2Zm8.4 0h8.6V21l-8.6-1.3v-7.1Z" />
    </svg>
  )
}

/** 鼠标按键图形：高亮左键 / 右键 / 中键滚轮区域。 */
function MouseButtonGlyph({ button }: { button: 'left' | 'middle' | 'right' }) {
  return (
    <svg
      width={15}
      height={15}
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

/** 灯光亮度步进图形：太阳 + 右下角加/减号，和主灯光亮度循环图标保持同一视觉语言。 */
function BrightnessStepGlyph({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="3.1" />
      <path d="M10 3.2v1.7M10 15.1v1.6M3.2 10h1.7M15.1 10h1.6M5.2 5.2l1.2 1.2M13.6 13.6l1.1 1.1M5.2 14.8l1.2-1.2M13.6 6.4l1.1-1.1" />
      {direction === 'up' ? (
        <path d="M17 19h6M20 16v6" />
      ) : (
        <path d="M17 19h6" />
      )}
    </svg>
  )
}

const TARGET_ICONS: Record<string, ReactNode> = {
  鼠标左键: <MouseButtonGlyph button="left" />,
  鼠标右键: <MouseButtonGlyph button="right" />,
  鼠标中键: <MouseButtonGlyph button="middle" />,
  后退: <ArrowLeft size={15} strokeWidth={2} />,
  前进: <ArrowRight size={15} strokeWidth={2} />,
  '播放/暂停': <Play size={15} strokeWidth={2} />,
  停止: <Square size={15} strokeWidth={2} />,
  停止播放: <Square size={15} strokeWidth={2} />,
  上一曲: <SkipBack size={15} strokeWidth={2} />,
  下一曲: <SkipForward size={15} strokeWidth={2} />,
  '音量+': <Volume2 size={15} strokeWidth={2} />,
  '音量-': <Volume1 size={15} strokeWidth={2} />,
  静音: <VolumeX size={15} strokeWidth={2} />,
  '屏幕亮度+': <Sun size={15} strokeWidth={2} />,
  '屏幕亮度-': <SunDim size={15} strokeWidth={2} />,
  邮件: <Mail size={15} strokeWidth={2} />,
  我的电脑: <Computer size={15} strokeWidth={2} />,
  计算器: <Calculator size={15} strokeWidth={2} />,
  播放器: <MonitorPlay size={15} strokeWidth={2} />,
  主页: <House size={15} strokeWidth={2} />,
  搜索: <Search size={15} strokeWidth={2} />,
  刷新: <RefreshCw size={15} strokeWidth={2} />,
  收藏夹: <Star size={15} strokeWidth={2} />,
  网页停止: <SquareX size={15} strokeWidth={2} />,
  网页后退: <ArrowLeft size={15} strokeWidth={2} />,
  网页前进: <ArrowRight size={15} strokeWidth={2} />,
  电源: <Power size={15} strokeWidth={2} />,
  唤醒: <Sun size={15} strokeWidth={2} />,
  睡眠: <Moon size={15} strokeWidth={2} />,
  'office-new': <FilePlus2 size={15} strokeWidth={2} />,
  'office-restore': <RotateCcw size={15} strokeWidth={2} />,
  'office-save': <Save size={15} strokeWidth={2} />,
  'office-copy': <Copy size={15} strokeWidth={2} />,
  'office-cut': <Scissors size={15} strokeWidth={2} />,
  'office-paste': <ClipboardPaste size={15} strokeWidth={2} />,
  'office-search': <Search size={15} strokeWidth={2} />,
  'office-select-all': <TextSelect size={15} strokeWidth={2} />,
  'office-zoom-out': <ZoomOut size={15} strokeWidth={2} />,
  'office-zoom-in': <ZoomIn size={15} strokeWidth={2} />,
  关闭窗口: <SquareX size={15} strokeWidth={2} />,
  锁定计算机: <Lock size={15} strokeWidth={2} />,
  显示桌面: <Monitor size={15} strokeWidth={2} />,
  任务管理器: <AppWindow size={15} strokeWidth={2} />,
  撤销: <Undo2 size={15} strokeWidth={2} />,
  保存: <Save size={15} strokeWidth={2} />,
  放大视图: <ZoomIn size={15} strokeWidth={2} />,
  缩小视图: <ZoomOut size={15} strokeWidth={2} />,
  运行命令: <Terminal size={15} strokeWidth={2} />,
  '锁 Win 键': <WindowsKeyGlyph />,
  'Ctrl+C': <Copy size={15} strokeWidth={2} />,
  'Ctrl+V': <ClipboardPaste size={15} strokeWidth={2} />,
  'Ctrl+X': <Scissors size={15} strokeWidth={2} />,
  'Ctrl+Z': <Undo2 size={15} strokeWidth={2} />,
  'Ctrl+A': <TextSelect size={15} strokeWidth={2} />,
  'Ctrl+S': <Save size={15} strokeWidth={2} />,
  'Ctrl+Shift+Esc': <Activity size={15} strokeWidth={2} />,
  'Shift+Tab': <ArrowLeft size={15} strokeWidth={2} />,
  'Alt+Tab': <ArrowLeftRight size={15} strokeWidth={2} />,
  'Alt+F4': <SquareX size={15} strokeWidth={2} />,
  'Win+D': <WindowsKeyGlyph />,
  'Win+L': <WindowsKeyGlyph />,
  资源管理器: <FolderOpen size={15} strokeWidth={2} />,
  开关键盘小屏幕: <MonitorOff size={15} strokeWidth={2} />,
  切换窗口: <PanelsTopLeft size={15} strokeWidth={2} />,
  恢复默认设置: <RotateCcw size={15} strokeWidth={2} />,
  切换主灯光模式: <Lightbulb size={15} strokeWidth={2} />,
  切换侧灯模式: <Lightbulb size={15} strokeWidth={2} />,
  切换主灯光颜色: <Palette size={15} strokeWidth={2} />,
  切换侧灯颜色: <Palette size={15} strokeWidth={2} />,
  切换主灯光亮度: <SunMedium size={15} strokeWidth={2} />,
  切换侧灯亮度: <SunMedium size={15} strokeWidth={2} />,
  '主灯光亮度+': <BrightnessStepGlyph direction="up" />,
  '主灯光亮度-': <BrightnessStepGlyph direction="down" />,
  切换灯条速度: <Gauge size={15} strokeWidth={2} />,
  切换侧灯速度: <Gauge size={15} strokeWidth={2} />,
}

function boardTargetFromKey(key: (typeof BASE_KEY_BOARD)[number]): RemapTarget {
  return {
    id: key.id,
    category: 'keyboard',
    target: key.target,
    label: key.target,
    hint: `指派 ${key.target}`,
  }
}

/** 108 键 ANSI 棋盘：22.5u × 6 行，按自身比例居中展示。 */
function BaseBoard({
  onPick,
  onDragStart,
  onDragEnd,
}: {
  onPick: (target: RemapTarget) => void
  onDragStart: (target: RemapTarget) => void
  onDragEnd: () => void
}) {
  return (
    <div className="remap-board" role="group" aria-label="键盘按键">
      {BASE_KEY_BOARD.map((key) => {
        const target = boardTargetFromKey(key)
        return (
          <button
            key={key.id}
            type="button"
            className="remap-board__key"
            data-base-key={key.target}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData('text/plain', `remap:${key.id}`)
              event.dataTransfer.effectAllowed = 'copy'
              onDragStart(target)
            }}
            onDragEnd={onDragEnd}
            onClick={() => onPick(target)}
            style={{
              left: `calc(${(key.x / BASE_BOARD_COLUMNS) * 100}% + var(--remap-board-inset, 2px))`,
              top: `calc(${(key.row / BASE_BOARD_ROWS) * 100}% + var(--remap-board-inset, 2px))`,
              width: `calc(${(key.w / BASE_BOARD_COLUMNS) * 100}% - var(--remap-board-inset, 2px) - var(--remap-board-inset, 2px))`,
              height: `calc(${(key.span / BASE_BOARD_ROWS) * 100}% - var(--remap-board-inset, 2px) - var(--remap-board-inset, 2px))`,
            }}
            aria-label={`键盘按键 ${key.target}`}
          >
            <span>{key.label}</span>
          </button>
        )
      })}
    </div>
  )
}

/** 单组功能磁贴。 */
function TileGrid({
  targets,
  label,
  onPick,
  onDragStart,
  onDragEnd,
}: {
  targets: RemapTarget[]
  label: string
  onPick: (target: RemapTarget) => void
  onDragStart: (target: RemapTarget) => void
  onDragEnd: () => void
}) {
  return (
    <div className="effect-grid remap-library__grid" role="group" aria-label={label}>
      {targets.map((target) => (
        <Tooltip key={target.id} content={target.hint ?? `指派 ${target.label}`}>
          <button
            type="button"
            className="effect-btn remap-tile"
            data-remap-target={target.target}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData('text/plain', `remap:${target.id}`)
              event.dataTransfer.effectAllowed = 'copy'
              onDragStart(target)
            }}
            onDragEnd={onDragEnd}
            onClick={() => onPick(target)}
          >
            {TARGET_ICONS[target.target] ?? <Keyboard size={15} strokeWidth={2} />}
            <span className="effect-btn__text">{target.label}</span>
          </button>
        </Tooltip>
      ))}
    </div>
  )
}

/** 鼠标 / 媒体 / 系统指令分组：每组保留标题，磁贴仍按统一网格对齐。 */
function GroupGrid({
  groups,
  onPick,
  onDragStart,
  onDragEnd,
}: {
  groups: RemapGroup[]
  onPick: (target: RemapTarget) => void
  onDragStart: (target: RemapTarget) => void
  onDragEnd: () => void
}) {
  return (
    <div className="remap-groups">
      {groups.map((group) => (
        <section key={group.title} className="remap-group">
          <Tooltip content={group.desc} side="top" align="start">
            <h4 className="remap-group__title">{group.title}</h4>
          </Tooltip>
          <TileGrid
            targets={group.items}
            label={group.title}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        </section>
      ))}
    </div>
  )
}

/** 宏分类：16 个宏磁贴，点击/拖拽绑定到选中按键，右侧进入宏编辑。 */
function MacroGrid({
  macros,
  boundCounts,
  onPick,
  onDragStart,
  onDragEnd,
  onEditMacro,
}: {
  macros: MacroSlot[]
  boundCounts: Record<string, number>
  onPick: (target: RemapTarget) => void
  onDragStart: (target: RemapTarget) => void
  onDragEnd: () => void
  onEditMacro: (macroId: string) => void
}) {
  const targets = macroTargets(macros)
  return (
    <div className="effect-grid remap-library__grid remap-macro-grid" role="group" aria-label="宏">
      {targets.map((target) => {
        const macro = macros.find((item) => item.id === target.target)
        const bound = boundCounts[target.target] ?? 0
        const sendable = macro ? isMacroSendable(macro) : false
        const tip = sendable
          ? '点击绑定到选中的按键，或拖到键盘按键上'
          : '先在宏编辑中录制动作后再绑定'
        return (
          <div
            key={target.id}
            className={`remap-macro-tile${sendable ? '' : ' is-empty'}`}
            data-macro-tile={target.target}
            data-macro-empty={sendable ? undefined : 'true'}
          >
            <Tooltip content={tip}>
              <button
                type="button"
                className="effect-btn remap-macro-tile__main"
                draggable={sendable}
                aria-disabled={sendable ? undefined : true}
                aria-label={`绑定${target.label}到选中的按键`}
                onDragStart={(event) => {
                  if (!sendable) {
                    event.preventDefault()
                    return
                  }
                  event.dataTransfer.setData('text/plain', `remap:${target.id}`)
                  event.dataTransfer.effectAllowed = 'copy'
                  onDragStart(target)
                }}
                onDragEnd={onDragEnd}
                onClick={() => onPick(target)}
              >
                <span className="remap-macro-tile__top">
                  <Workflow size={15} strokeWidth={2} />
                  <span className="remap-macro-tile__name">{target.label}</span>
                  {bound > 0 && <span className="remap-macro-tile__bound">已绑 {bound}</span>}
                </span>
                <span className="remap-macro-tile__meta">
                  {macro ? macroSummary(macro) : '未录制'}
                </span>
              </button>
            </Tooltip>
            <Tooltip content={`编辑${target.label}`}>
              <button
                type="button"
                className="remap-macro-tile__edit"
                aria-label={`编辑${target.label}`}
                onClick={() => onEditMacro(target.target)}
              >
                <SlidersHorizontal size={12} strokeWidth={2} />
              </button>
            </Tooltip>
          </div>
        )
      })}
    </div>
  )
}

export interface FunctionLibraryProps {
  tab: RemapLibraryTab
  macros: MacroSlot[]
  boundCounts: Record<string, number>
  onPick: (target: RemapTarget) => void
  onDragStart: (target: RemapTarget) => void
  onDragEnd: () => void
  onEditMacro: (macroId: string) => void
}

/** 功能库：键盘展示完整 108 棋盘，其余分类使用带分组的统一磁贴。 */
export function FunctionLibrary({
  tab,
  macros,
  boundCounts,
  onPick,
  onDragStart,
  onDragEnd,
  onEditMacro,
}: FunctionLibraryProps) {
  return (
    <div className="remap-library" aria-label="功能库">
      <div
        className={`remap__library-body${tab === 'keyboard' ? ' remap__library-body--board' : ''}`}
      >
        {tab === 'keyboard' && (
          <BaseBoard onPick={onPick} onDragStart={onDragStart} onDragEnd={onDragEnd} />
        )}
        {tab === 'mouse' && (
          <GroupGrid
            groups={MOUSE_GROUPS}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        )}
        {tab === 'media' && (
          <GroupGrid
            groups={MEDIA_GROUPS}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        )}
        {tab === 'system' && (
          <GroupGrid
            groups={SYSTEM_GROUPS}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        )}
        {tab === 'office' && (
          <GroupGrid
            groups={OFFICE_GROUPS}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        )}
        {tab === 'macro' && (
          <MacroGrid
            macros={macros}
            boundCounts={boundCounts}
            onPick={onPick}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onEditMacro={onEditMacro}
          />
        )}
      </div>
    </div>
  )
}