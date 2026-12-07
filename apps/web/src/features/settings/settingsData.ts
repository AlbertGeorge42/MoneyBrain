/**
 * 设置页「数据」分区的共享常量与类型。
 *
 * 只放跨页面与抽屉复用的定义，不持有 React 状态；
 * 期初余额属于账户配置，由 `features/ledger-config/EditorSheet` 管理，不在这里。
 */

/** 两种清空动作各自要求逐字输入的确认词。 */
export const CLEAR_WORD = {
  transactions: '清空交易',
  ledger: '清空账本',
} as const

export type ClearMode = keyof typeof CLEAR_WORD

/** 数据区同一时间只允许一个写操作。 */
export type DataBusy =
  | null
  | 'export-readable'
  | 'preview'
  | 'import'
  | `clear:${ClearMode}`
