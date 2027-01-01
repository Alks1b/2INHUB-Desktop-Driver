import { MousePreview, type MousePreviewProps, type MousePreviewView } from './MousePreview'

/**
 * 产品图槽位：当前渲染 X1 矢量线稿，后续可无缝替换为设备产品渲染图。
 *
 * 替换步骤（无需改动各页面布局）：
 *   1. 把顶部 / 底部产品图放到 `module-src/mouse-xiaomi-x1/assets/`（例如 x1-top.webp、x1-bottom.webp）；
 *   2. 在这里 import 并填入 `X1_PRODUCT_IMAGES`（Vite 会把资源内联或输出到模块 frontend）；
 *   3. 预览容器已按 `284:514`（顶视）/ `322:606`（底视）预留比例，图片会以 object-fit: contain 填满槽位。
 */
export const X1_PRODUCT_IMAGES: Partial<Record<MousePreviewView, string>> = {}

export function MouseVisual({ view = 'top', className, ...rest }: MousePreviewProps & { view?: MousePreviewView }) {
  const image = X1_PRODUCT_IMAGES[view]
  if (image) {
    return (
      <div
        className={`mouse-product-image mouse-product-image--${view}${className ? ` ${className}` : ''}`}
        data-product-slot={view}
      >
        <img
          src={image}
          alt={view === 'top' ? '小米鼠标 X1 顶部产品图' : '小米鼠标 X1 底部产品图'}
          draggable={false}
        />
      </div>
    )
  }
  return <MousePreview view={view} className={className} {...rest} />
}
