/**
 * 货币与数字格式化工具
 *
 * 金额在应用内一律是整数分（Minor）；这里是唯一的「分 → 元」展示边界。
 */

import { formatCurrency as domainFormatCurrency, toMajor, type Minor } from '@domain/index'

interface FormatCurrencyOptions {
  /** 小数位数，默认 2 */
  decimals?: number
  /** 是否显示正号前缀（+¥），默认 false */
  showSign?: boolean
  /** 是否显示货币符号（¥），默认 true */
  showSymbol?: boolean
}

/**
 * 格式化货币金额
 * @param value 金额（整数分）
 * @param options 格式化选项
 * @returns 格式化后的字符串
 *
 * @example
 * formatCurrency(minor(123450))              // "¥1,234.50"
 * formatCurrency(minor(123450), { showSign: true })  // "+¥1,234.50"
 * formatCurrency(minor(-123450))             // "-¥1,234.50"
 * formatCurrency(minor(123450), { showSymbol: false }) // "1,234.50"
 */
export function formatCurrency(value: Minor, options?: FormatCurrencyOptions): string {
  // 默认格式直接复用 Domain 的唯一实现；带选项时才在展示层外壳里拼前缀 / 小数位。
  if (!options) return domainFormatCurrency(value)
  const num = toMajor(value)
  const { decimals = 2, showSign = false, showSymbol = true } = options

  const formatted = num.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })

  const sign = num >= 0 ? (showSign ? '+' : '') : ''
  const symbol = showSymbol ? '¥' : ''

  // 负数时 toLocaleString 已包含负号，需特殊处理
  if (num < 0) {
    const absFormatted = Math.abs(num).toLocaleString('zh-CN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
    return `-${symbol}${absFormatted}`
  }

  return `${sign}${symbol}${formatted}`
}

/**
 * 格式化百分比
 * 收益率等指标始终显示正负号，比率不显示正号
 * @param value 百分比值（如 5.2 表示 5.2%）
 * @param decimals 小数位数，默认 1
 * @param showSign 是否显示正号，默认 true
 *
 * @example
 * formatPercent(5.2)    // "+5.2%"
 * formatPercent(-3.1)   // "-3.1%"
 * formatPercent(35.5, 1, false)  // "35.5%"（比率场景）
 */
export function formatPercent(value: number, decimals = 1, showSign = true): string {
  const sign = value >= 0 ? (showSign ? '+' : '') : ''
  return `${sign}${value.toFixed(decimals)}%`
}

/** 坐标轴刻度：输入是分。 */
export function currencyAxisFormatter(value: number): string {
  return `¥${(value / 100).toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`
}

/**
 * 移动端坐标轴紧凑刻度：输入是分。
 * 万元及以上缩写为「万」，缩短标签以压缩左侧留白；精确金额仍由 tooltip 展示。
 */
export function compactCurrencyAxisFormatter(value: number): string {
  const yuan = Math.abs(value) / 100
  const sign = value < 0 ? '-' : ''
  if (yuan >= 10000) {
    const wan = yuan / 10000
    const digits = wan >= 100 ? 0 : 1
    return `${sign}¥${wan.toLocaleString('zh-CN', { maximumFractionDigits: digits })}万`
  }
  return `${sign}¥${yuan.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`
}
