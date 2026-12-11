/**
 * 图表几何（HF 共用）
 *
 * 1:1 单位 viewBox：图表宽度取容器实测宽度，1 SVG 单位 = 1 CSS px，
 * 因此字号 / 线宽不会被 viewBox 缩放改变。报表页图表复用同一套边距与常量。
 * 高度只在这里定义一次，组件把 CHART_HEIGHT 作为 SVG 的 height 属性，
 * 不再在 CSS 里重复声明。
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { DeviceMode } from './types'

export const CHART_HEIGHT = 200
export const CHART_TOOLTIP_W = 108
export const CHART_TOOLTIP_H = 40
export const CHART_TOOLTIP_RX = 10

/** 轴标签实测字号（与 nivoTheme 的 12px 刻度同值）；用于按最长刻度推算左侧留白。 */
export const AXIS_FONT_SIZE: Record<DeviceMode, number> = { desktop: 12, mobile: 12 }
/** 数字字体近似字宽比；刻度只用等宽数字与符号。 */
const DIGIT_WIDTH_RATIO = 0.62
/** 最长标签之外的固定留白：移动端用紧凑标签，可收窄。 */
const LABEL_GUTTER: Record<DeviceMode, number> = { desktop: 12, mobile: 8 }

const FALLBACK_WIDTH: Record<DeviceMode, number> = { desktop: 1024, mobile: 320 }
const BASE_PADDING: Record<DeviceMode, Omit<ChartLayout, 'width' | 'height' | 'padL'>> = {
  desktop: { padR: 18, padT: 8, padB: 26 },
  mobile: { padR: 12, padT: 8, padB: 24 },
}
const BASE_PAD_L: Record<DeviceMode, number> = { desktop: 68, mobile: 48 }

export interface ChartLayout {
  width: number
  height: number
  padL: number
  padR: number
  padT: number
  padB: number
}

/** 图表容器实测宽度；ResizeObserver 只在挂载时包裹一次，全项目共用这一份。 */
export function useChartWidth(): [RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  // 首帧就量到真实宽度：用 effect 会先按 fallback 宽画一帧，ResizeObserver 再改成实测宽，
  // 视觉上就是「页面打开时图表水平收缩一下」。layout effect 在浏览器绘制前完成这次修正。
  const measureEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
  measureEffect(() => {
    const node = ref.current
    if (!node) return
    const measure = () => setWidth(node.clientWidth)
    measure()
    // SSR / 旧测试环境无 ResizeObserver：只用首测宽度，回落值由 buildChartLayout 决定。
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return [ref, width]
}

export function estimateLabelWidth(text: string, device: DeviceMode): number {
  return text.length * AXIS_FONT_SIZE[device] * DIGIT_WIDTH_RATIO
}

export function buildChartLayout(
  device: DeviceMode,
  containerWidth?: number,
  axisLabels: readonly string[] = [],
): ChartLayout {
  // fallback 已由 FALLBACK_WIDTH 给出；下限只防 0/负值，不能高于真实容器宽，
  // 否则窄屏（如 320px）下 SVG 会比容器宽出若干像素并横向溢出。
  const width = Math.max(
    1,
    Math.round(containerWidth && containerWidth > 0 ? containerWidth : FALLBACK_WIDTH[device]),
  )
  const longest = axisLabels.reduce(
    (max, label) => Math.max(max, estimateLabelWidth(label, device)),
    0,
  )
  const padL = Math.max(BASE_PAD_L[device], Math.ceil(longest + LABEL_GUTTER[device]))

  return {
    width,
    height: CHART_HEIGHT,
    padL,
    ...BASE_PADDING[device],
  }
}
