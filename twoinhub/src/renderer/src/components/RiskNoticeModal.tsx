import { useEffect, useState } from 'react'
import { ShieldAlert, TriangleAlert } from 'lucide-react'

import { FadeModal } from '@/components/ui/FadeModal'

const STORAGE_KEY = 'twoinhub.risk-notice.v1'

interface RiskNoticePrefs {
  acknowledged?: boolean
  hideOnStartup?: boolean
}

function readPrefs(): RiskNoticePrefs {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as RiskNoticePrefs
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writePrefs(prefs: RiskNoticePrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Startup notice still shows next time if storage is unavailable.
  }
}

/**
 * First-run risk notice: blocks interaction until acknowledged, with an opt-out
 * checkbox so later launches can skip it after the first confirmation.
 */
export function RiskNoticeModal() {
  const [open, setOpen] = useState(false)
  const [dontShow, setDontShow] = useState(false)

  useEffect(() => {
    const prefs = readPrefs()
    if (!prefs.hideOnStartup) {
      setOpen(true)
      setDontShow(false)
    }
  }, [])

  function handleConfirm() {
    writePrefs({ acknowledged: true, hideOnStartup: dontShow })
    setOpen(false)
  }

  return (
    <FadeModal open={open} label="使用风险提示">
      <div className="ui-modal__card risk-notice" role="document" data-risk-notice>
        <div className="risk-notice__head">
          <span className="risk-notice__icon" aria-hidden="true">
            <TriangleAlert size={21} strokeWidth={1.9} />
          </span>
          <div className="risk-notice__heading">
            <span className="risk-notice__eyebrow">
              <ShieldAlert size={11} strokeWidth={2} />
              2InHub 使用提示
            </span>
            <h4>使用前请阅读风险提示</h4>
          </div>
        </div>

        <div className="risk-notice__body">
          <p className="risk-notice__lead">
            本工具为第三方外设驱动，部分功能会直接写入键盘配置或固件状态，请在使用前了解以下风险：
          </p>
          <ul className="risk-notice__list">
            <li>本软件与键盘厂商无关联，部分功能基于协议分析与社区资料实现，可能不适用于所有固件或批次。</li>
            <li>灯光、按键映射、宏、屏幕内容与键盘设置会直接写入设备，可能导致配置异常或原有设置被覆盖。</li>
            <li>写入前请确认设备连接稳定，并自行备份原有配置或记录原始设置。</li>
            <li>本软件按“现状”提供，不提供任何明示或默示担保，使用产生的风险与后果由使用者自行承担。</li>
          </ul>
        </div>

        <div className="risk-notice__footer">
          <label className="risk-notice__check">
            <input
              type="checkbox"
              checked={dontShow}
              onChange={(event) => setDontShow(event.target.checked)}
            />
            <span>以后启动不再显示</span>
          </label>
          <button
            type="button"
            className="mini-btn mini-btn--primary risk-notice__confirm"
            autoFocus
            onClick={handleConfirm}
          >
            我已了解并继续
          </button>
        </div>
      </div>
    </FadeModal>
  )
}