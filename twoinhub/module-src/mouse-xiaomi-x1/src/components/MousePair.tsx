import type { MousePreviewProps } from './MousePreview'
import { MouseVisual } from './MouseVisual'

export interface MousePairProps {
  led?: MousePreviewProps['led']
  buttons?: MousePreviewProps['buttons']
  selectedButtonId?: MousePreviewProps['selectedButtonId']
  onSelectButton?: MousePreviewProps['onSelectButton']
  subtitles?: MousePreviewProps['subtitles']
  interactive?: boolean
  pressedButtonIds?: MousePreviewProps['pressedButtonIds']
  trailBadges?: MousePreviewProps['trailBadges']
  onDropButton?: MousePreviewProps['onDropButton']
  /** 顶视图显示可编程热区标注（按键指派页）；其余页面为干净的产品视图。 */
  topCallouts?: boolean
  /** 底视图左右显示 DPI 键 / 电源开关标注。 */
  bottomLabels?: boolean
  className?: string
}

/**
 * 雷柏产品页式双视图：顶部 + 底部并排、等高居中。
 * 两视图共用 `MouseVisual` 产品图槽位，后续替换为真实产品图时保持相同外框比例。
 */
export function MousePair({
  led,
  buttons,
  selectedButtonId,
  onSelectButton,
  subtitles,
  interactive,
  pressedButtonIds,
  trailBadges,
  onDropButton,
  topCallouts = false,
  bottomLabels = false,
  className,
}: MousePairProps) {
  return (
    <div
      className={`mouse-pair${topCallouts ? ' mouse-pair--top-callouts' : ''}${bottomLabels ? ' mouse-pair--bottom-labels' : ''}${className ? ` ${className}` : ''}`}
      data-product-slot="mouse-pair"
    >
      <div className="mouse-pair__top">
        <MouseVisual
          view="top"
          led={led}
          buttons={buttons}
          selectedButtonId={selectedButtonId}
          onSelectButton={onSelectButton}
          subtitles={subtitles}
          interactive={interactive}
          pressedButtonIds={pressedButtonIds}
          trailBadges={trailBadges}
          onDropButton={onDropButton}
          hideCallouts={!topCallouts}
        />
      </div>
      <div className="mouse-pair__bottom">
        <MouseVisual
          view="bottom"
          led={led}
          buttons={buttons}
          selectedButtonId={selectedButtonId}
          onSelectButton={onSelectButton}
          subtitles={subtitles}
          interactive={interactive}
          pressedButtonIds={pressedButtonIds}
          trailBadges={trailBadges}
          onDropButton={onDropButton}
          hideCallouts={!bottomLabels}
        />
      </div>
    </div>
  )
}
