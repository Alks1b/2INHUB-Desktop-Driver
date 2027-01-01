// Xiaomi Mouse X1 vector line-art geometry (top 262x512 / bottom 307x601).
// Traced from the device firmware skin proportions so the preview silhouette, seams,
// wheel, side keys and LED match the real mouse; colours come from our theme tokens.

export interface X1Shape {
  tag: 'path' | 'rect' | 'circle'
  d?: string
  x?: number
  y?: number
  width?: number
  height?: number
  rx?: number
  cx?: number
  cy?: number
  r?: number
  strokeWidth?: number
  strokeLinecap?: 'round'
  strokeLinejoin?: 'round'
  fillOpacity?: number
  role?: string
}

/** Padded viewBox so the widest palm curves (-4.08..272.98) and bottom edge (y=511) are never clipped. */
export const X1_TOP_VB = { x: -7, y: -1, w: 284, h: 514 } as const
export const X1_TOP_VIEWBOX = `${X1_TOP_VB.x} ${X1_TOP_VB.y} ${X1_TOP_VB.w} ${X1_TOP_VB.h}`
export const X1_TOP_SHAPES: X1Shape[] = [
  { tag: 'path', d: "M106.196 4.85139V8.70277V9.55863L109.192 6.56311C119.121 4.50904 141.861 5.42196 151.99 6.13518L155.413 9.55863V5.70725C155.413 1.94145 158.837 1 160.549 1C197.526 11.2704 233.876 33.5228 247.429 43.3652L248.713 44.649C256.588 50.8113 258.556 66.6162 258.556 73.7484L254.276 172.173C250.689 198.586 249.923 253.24 249.982 280.806C249.988 283.426 250.173 286.003 250.524 288.599C252.05 299.878 256.512 333.328 258.984 356.611C261.998 385 272.979 511 132.998 511C12.4686 511 -4.07988 405.681 2.19714 356.611L10.7567 284.719C8.47416 249.771 3.99465 179.362 4.33703 177.308C4.67941 175.254 5.62097 174.17 6.04894 173.884L7.50295 173.884L7.33288 172.173C5.90628 146.211 3.05309 90.181 3.05309 73.7484C3.05309 57.3158 9.33012 47.5019 12.4686 44.649L14.1805 43.3652C22.3121 32.239 95.4965 1 100.632 1C104.741 1 106.053 3.56759 106.196 4.85139Z", fillOpacity: 0.04, role: "body-fill" } as X1Shape,
  { tag: 'path', d: "M106.196 4.85139V8.70277V9.55863L109.192 6.56311C119.121 4.50904 141.861 5.42196 151.99 6.13518L155.413 9.55863V5.70725C155.413 1.94145 158.837 1 160.549 1C197.526 11.2704 233.876 33.5228 247.429 43.3652L248.713 44.649C256.588 50.8113 258.556 66.6162 258.556 73.7484L254.276 172.173C250.689 198.586 249.923 253.24 249.982 280.806C249.988 283.426 250.173 286.003 250.524 288.599C252.05 299.878 256.512 333.328 258.984 356.611C261.998 385 272.979 511 132.998 511C12.4686 511 -4.07988 405.681 2.19714 356.611L10.7567 284.719C8.47416 249.771 3.99465 179.362 4.33703 177.308C4.67941 175.254 5.62097 174.17 6.04894 173.884L7.50295 173.884L7.33288 172.173C5.90628 146.211 3.05309 90.181 3.05309 73.7484C3.05309 57.3158 9.33012 47.5019 12.4686 44.649L14.1805 43.3652C22.3121 32.239 95.4965 1 100.632 1C104.741 1 106.053 3.56759 106.196 4.85139Z", strokeWidth: 2, strokeLinejoin: 'round', role: "outline" } as X1Shape,
  { tag: 'path', d: "M131.275 223.744L131.275 231.748L131.275 245.706", strokeWidth: 2, strokeLinejoin: 'round', role: "seam" } as X1Shape,
  { tag: 'path', d: "M106.12 9.12695L106.498 210C106.498 217.5 111.498 222 116.498 223.5C121.498 225 141.498 225 145.29 223.824C149.082 222.648 155.304 220 155.304 210V9.12695", strokeWidth: 2, strokeLinejoin: 'round', role: "seam" } as X1Shape,
  { tag: 'path', d: "M109.114 6.55936L109.878 207.924C109.878 211.5 110.998 218.677 118.531 220.401C126.065 222.125 141.002 221.302 143.25 220.401C145.498 219.5 151.883 217.812 151.883 208.758V6.1377", strokeWidth: 2, strokeLinejoin: 'round', role: "seam" } as X1Shape,
  { tag: 'path', d: "M8.18506 238.792L13.3173 237.509H15.4557", strokeWidth: 2, strokeLinejoin: 'round', role: "seam" } as X1Shape,
  { tag: 'path', d: "M7.99854 173.5L15.4558 237.509C15.4558 237.509 20.1603 296.257 20.1603 300.378C20.1603 304.5 17.2708 306.702 14.1727 305.938C11.416 305.258 10.7513 302.602 10.7513 299.523C10.7513 296.444 10.7513 287.263 10.7513 284.554", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "side-button" } as X1Shape,
  { tag: 'rect', x: 115.254, y: 63.1592, width: 31.3593, height: 83.5367, rx: 11.0889, strokeWidth: 2, strokeLinejoin: 'round', fillOpacity: 0.04, role: "wheel-well" } as X1Shape,
  { tag: 'path', d: "M121.091 69.0021C123.942 68.0042 131.783 66.6071 140.337 69.0021", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 72.3224C123.942 71.3245 131.783 69.9274 140.337 72.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 76.3224C123.942 75.3245 131.783 73.9274 140.337 76.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 80.3224C123.942 79.3245 131.783 77.9274 140.337 80.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 84.3224C123.942 83.3245 131.783 81.9274 140.337 84.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 88.3224C123.942 87.3245 131.783 85.9274 140.337 88.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 92.3224C123.942 91.3245 131.783 89.9274 140.337 92.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 96.3224C123.942 95.3245 131.783 93.9274 140.337 96.3224", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 100.322C123.942 99.3245 131.783 97.9274 140.337 100.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 104.322C123.942 103.324 131.783 101.927 140.337 104.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 108.322C123.942 107.324 131.783 105.927 140.337 108.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 112.322C123.942 111.324 131.783 109.927 140.337 112.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 116.322C123.942 115.324 131.783 113.927 140.337 116.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 120.322C123.942 119.324 131.783 117.927 140.337 120.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 124.322C123.942 123.324 131.783 121.927 140.337 124.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 128.322C123.942 127.324 131.783 125.927 140.337 128.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 132.322C123.942 131.324 131.783 129.927 140.337 132.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 136.322C123.942 135.324 131.783 133.927 140.337 136.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'path', d: "M121.091 140.322C123.942 139.324 131.783 137.927 140.337 140.322", strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', role: "wheel-groove" } as X1Shape,
  { tag: 'rect', x: 123.802, y: 206.006, width: 15.1073, height: 3.1322, rx: 1.5661, strokeWidth: 2, strokeLinejoin: 'round', fillOpacity: 0.04, role: "led-pill" } as X1Shape,
  { tag: 'path', d: "M34.4107 221.256L35.3649 220.957C35.3578 220.934 35.3499 220.911 35.3411 220.889L34.4107 221.256ZM131.529 246.633C132.081 246.614 132.513 246.152 132.494 245.6C132.476 245.048 132.013 244.616 131.461 244.634L131.529 246.633ZM12.8843 43.5539C11.6691 61.2091 11.2416 91.5536 13.9009 124.554C16.5592 157.542 22.3076 193.261 33.4803 221.622L35.3411 220.889C24.2743 192.797 18.5465 157.305 15.8944 124.393C13.2433 91.4936 13.6711 61.2486 14.8795 43.6912L12.8843 43.5539ZM33.4565 221.555C34.2859 224.201 36.4815 227.224 40.3094 230.219C44.1489 233.223 49.6844 236.244 57.3028 238.871C72.5375 244.124 96.192 247.834 131.529 246.633L131.461 244.634C96.2732 245.83 72.8825 242.127 57.9547 236.98C50.4919 234.407 45.1668 231.48 41.5419 228.644C37.9053 225.798 36.0324 223.086 35.3649 220.957L33.4565 221.555Z", role: "divider-fill" } as X1Shape,
  { tag: 'path', d: "M248.176 44.498C250.586 79.753 249.877 164.822 227.759 221.344C224.781 230.907 201.343 247.986 131.201 245.587", strokeWidth: 2, strokeLinejoin: 'round', role: "seam" } as X1Shape,
]

/** Padded viewBox so the bottom shell curves (-4.5..310.89, y up to 602.6) render completely. */
export const X1_BOTTOM_VB = { x: -8, y: -1, w: 322, h: 606 } as const
export const X1_BOTTOM_VIEWBOX = `${X1_BOTTOM_VB.x} ${X1_BOTTOM_VB.y} ${X1_BOTTOM_VB.w} ${X1_BOTTOM_VB.h}`
export const X1_BOTTOM_SHAPES: X1Shape[] = [
  { tag: 'path', d: "M124.566 5.54116V10.0491V11.0509L128.072 7.5447C139.693 5.14046 166.306 6.20901 178.161 7.04382L182.168 11.0509V6.54293C182.168 2.13515 186.175 1.0332 188.178 1.0332C231.455 13.0544 273.997 39.1004 289.858 50.6208V52.1234H291.361C300.577 59.3362 302.881 77.8355 302.881 86.1836L297.872 201.387C293.464 233.844 292.696 302.733 292.863 333.12L303.382 417.268C310.895 443.314 308.391 602.595 144.601 599.089C13.3791 596.28 -4.4952 474.703 2.85111 417.268L12.8688 333.12C10.1974 292.214 4.95482 209.802 5.35553 207.398C5.75624 204.993 6.85818 203.724 7.35907 203.391H9.36261L8.86172 201.387C7.19211 171 3.85288 105.418 3.85288 86.1836C3.85288 66.9496 11.1992 55.4627 14.8723 52.1234H16.8759V50.6208C26.3927 37.5978 112.044 1.0332 118.055 1.0332C122.863 1.0332 124.399 4.03851 124.566 5.54116Z", strokeWidth: 2, role: "outline" } as X1Shape,
  { tag: 'path', d: "M124.666 11.0508C123.832 14.223 123.765 21.1686 130.176 23.5729H176.257C178.762 23.072 184.272 19.9665 182.268 11.5517", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'path', d: "M10.4658 297.558C15.2743 295.153 13.4711 212.741 11.9684 171.836C11.8015 140.948 11.5677 77.1684 11.9684 69.1542C12.3692 61.1401 17.4782 56.4652 19.9826 55.1295C44.5259 38.6003 98.6215 21.0693 108.639 19.5667C116.653 18.3646 119.993 29.7513 120.66 35.595H182.77C182.77 30.5862 184.573 20.3681 191.786 19.5667C211.487 23.5738 257.001 36.2962 281.444 55.1295C284.283 56.9661 290.16 62.3422 290.961 69.1542V171.836C290.794 207.899 290.961 284.234 292.965 301.064", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'path', d: "M156.722 48.6179C107.836 46.2137 64.2255 65.9819 48.5311 76.1665C40.9177 80.5342 39.3482 92.3451 39.5152 97.7046C39.3482 101.378 39.1145 109.926 39.5152 114.735C39.9159 119.543 45.6928 121.747 48.5311 122.248C113.145 121.413 244.177 120.244 251.389 122.248C258.602 124.251 261.407 119.744 261.908 117.239C262.075 115.903 262.509 110.127 262.91 97.7046C263.31 85.2827 258.402 78.1701 255.897 76.1665C243.208 67.9854 205.608 51.0221 156.722 48.6179Z", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'circle', cx: 80.5884, cy: 294.551, r: 15.0283, strokeWidth: 2, role: "dpi-button" } as X1Shape,
  { tag: 'circle', cx: 80.5884, cy: 294.551, r: 12.023, strokeWidth: 2, role: "dpi-button-inner" } as X1Shape,
  { tag: 'rect', x: 212.82, y: 269.506, width: 28.0531, height: 51.0938, rx: 14, strokeWidth: 2, role: "switch" } as X1Shape,
  { tag: 'rect', x: 216.339, y: 274.05, width: 21, height: 42, rx: 10.5, strokeWidth: 2, role: "switch-inner" } as X1Shape,
  { tag: 'rect', x: 123.663, y: 258.485, width: 59.1079, height: 86.1557, rx: 29.5, strokeWidth: 2, role: "sensor" } as X1Shape,
  { tag: 'rect', x: 139.691, y: 276.518, width: 28.0531, height: 50.092, rx: 14.0265, strokeWidth: 2, role: "sensor-inner" } as X1Shape,
  { tag: 'rect', x: 143.698, y: 280.52, width: 20.0389, height: 42.08, rx: 10.0195, strokeWidth: 2, role: "sensor-lens" } as X1Shape,
  { tag: 'path', d: "M153.717 287.506C150.11 287.506 150.544 292.515 151.212 295.019C150.812 296.622 149.209 296.355 148.708 296.021C147.205 293.016 146.204 284 153.717 284C161.23 284 160.729 295.52 158.726 296.021C157.123 296.422 156.722 295.52 156.722 295.019C157.223 292.515 157.323 287.506 153.717 287.506Z", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'path', d: "M143.198 305.571H164.235M143.198 311.081H164.235M143.198 313.585H164.235", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'path', d: "M272.227 499.723C265.75 544.7 215.144 580.057 153.218 580.057C91.2908 580.057 40.6854 544.7 34.2077 499.723C33.5212 494.956 37.4885 490.896 42.5044 490.896H263.931C268.947 490.896 272.914 494.956 272.227 499.723Z", strokeWidth: 2, role: "seam" } as X1Shape,
  { tag: 'path', d: "M15.998 58.5C25.8488 141.48 41.7207 317.492 26.4938 351.151C7.46022 393.226 14.5438 480.881 30.0712 522.955C45.5986 565.029 110.681 591.601 154.258 590.599C186.752 589.326 253.172 574.014 276.783 522.955C300.393 471.895 291.994 387.144 283.948 351.151C262.711 278.623 277.604 127.256 286.453 59.6367", strokeWidth: 2, role: "seam" } as X1Shape,
]

export interface X1Hotspot {
  id: number
  key: string
  label: string
  // highlight box in top viewBox coordinates (from device hit region)
  box: { x: number; y: number; w: number; h: number }
  // natural highlight SVG viewBox + path/rect geometry
  vb: [number, number, number, number]
  shapes: X1Shape[]
  anchor: { x: number; y: number }
  callout: { side: 'left' | 'right'; y: number }
}

export const X1_HOTSPOTS: X1Hotspot[] = [
  { id: 1, key: "left", label: "\u5de6\u952e", box: { x: 13.15, y: 1.0, w: 117.34, h: 245.96 }, vb: [0, 0, 364, 744], shapes: [
      { tag: 'path', d: "M5.5976 133.935C17.9051 106.671 186.645 35.5137 269.878 3C280.294 3 285.262 11.6181 286.445 15.9271C286.839 212.576 287.628 612.455 287.628 638.78C287.628 665.104 308.141 673.252 318.397 674.035H361V739.846C215.44 748.073 94.4237 710.492 76.6518 684.722C58.88 658.952 48.2168 629.669 23.7281 503.632C4.23548 403.31 -0.743193 214.327 5.5976 133.935Z", strokeWidth: 6, fillOpacity: 0.2, role: "sel" } as X1Shape,
  ], anchor: { x: 60, y: 150 }, callout: { side: "left", y: 81 } },
  { id: 2, key: "right", label: "\u53f3\u952e", box: { x: 129.48, y: 1.0, w: 118.36, h: 245.96 }, vb: [0, 0, 138, 285], shapes: [
      { tag: 'path', d: "M136.385 51.0718C131.676 40.593 67.1058 13.2444 35.2558 0.748047C31.2703 0.748047 29.369 4.06033 28.9165 5.71646C28.7655 81.2966 28.4637 234.986 28.4637 245.104C28.4637 255.221 20.6144 258.353 16.6897 258.654H0.387314V283.948C56.0872 287.11 102.395 272.666 109.196 262.761C115.996 252.857 120.077 241.602 129.447 193.161C136.906 154.603 138.812 81.9696 136.385 51.0718Z", fillOpacity: 0.4, role: "sel" } as X1Shape,
  ], anchor: { x: 200, y: 150 }, callout: { side: "right", y: 112 } },
  { id: 3, key: "middle", label: "\u4e2d\u952e", box: { x: 114.31, y: 63.25, w: 32.37, h: 84.33 }, vb: [0, 0, 90, 244], shapes: [
      { tag: 'rect', x: 1.99976, y: 2, width: 86, height: 240, rx: 26, fillOpacity: 0.2, role: "sel" } as X1Shape,
      { tag: 'rect', x: 1.99976, y: 2, width: 86, height: 240, rx: 26, strokeWidth: 4, role: "sel" } as X1Shape,
      { tag: 'rect', x: 1.99976, y: 2, width: 86, height: 240, rx: 26, strokeWidth: 4, role: "sel" } as X1Shape,
  ], anchor: { x: 131, y: 105 }, callout: { side: "right", y: 36 } },
  { id: 5, key: "forward", label: "\u524d\u8fdb", box: { x: 3.03, y: 170.67, w: 13.15, h: 69.27 }, vb: [0, 0, 41, 205], shapes: [
      { tag: 'path', d: "M3 17C3 9 9 4.66667 12 4L37 196L29 196.5L13 201C9.66667 142.667 3 25 3 17Z", strokeWidth: 6, fillOpacity: 0.2, role: "sel" } as X1Shape,
  ], anchor: { x: 23, y: 200 }, callout: { side: "left", y: 190 } },
  { id: 4, key: "back", label: "\u540e\u9000", box: { x: 6.07, y: 237.93, w: 14.16, h: 70.27 }, vb: [0, 0, 45, 214], shapes: [
      { tag: 'path', d: "M20 4.5L4 9L13 146V193C13 208.2 22.3333 210.667 27 210C41.4 209.2 42.3333 195 41 188L28 4L20 4.5Z", strokeWidth: 6, fillOpacity: 0.2, role: "sel" } as X1Shape,
  ], anchor: { x: 26, y: 272 }, callout: { side: "left", y: 300 } },
]

export interface X1CalloutLine {
  id: number
  box: { x: number; y: number; w: number; h: number }
  d: string
}
export const X1_CALLOUT_LINES: X1CalloutLine[] = [
  { id: 0, box: { x: -35.41, y: 73.29, w: 129.48, h: 48.19 }, d: "M127 47.5L45.5863 8.5H8" },
  { id: 1, box: { x: 233.68, y: 101.4, w: 129.48, h: 28.11 }, d: "M1 26.2316L24.426 7.23157H121" },
  { id: 2, box: { x: 171.97, y: 23.09, w: 190.18, h: 48.19 }, d: "M1 47L68.5782 7H181" },
  { id: 3, box: { x: -35.41, y: 172.67, w: 89.02, h: 48.19 }, d: "M87 47.5L58.5904 8.5H7" },
  { id: 4, box: { x: -35.41, y: 281.1, w: 89.02, h: 48.19 }, d: "M87 1.5L50.2632 40.5H7" },
  { id: 5, box: { x: 171.97, y: 204.8, w: 190.18, h: 48.19 }, d: "M1 3.5L32.6141 41.5H181" },
]
