import { resolveCategoryIcon } from './categoryIcons'

/** 分类图标：形状由 iconKey 决定，颜色由场景决定。
 *
 * - 传 `tone`（形如 `series-3`）：用类别身份色（chart-series），设置页/详情用它，
 *   与图表、图例同一口径。
 * - 不传 `tone`：保留图标注册表的 cat tone，供无账本上下文的预览/选择器使用。
 */
export function CategoryIcon({
  iconKey,
  size = 'sm',
  tone,
}: {
  iconKey?: string | null
  size?: 'sm' | 'md' | 'row'
  tone?: string
}) {
  const { icon: Icon, tone: defaultTone } = resolveCategoryIcon(iconKey)
  return (
    <span className={`mb-shared-icon mb-tone-${tone ?? defaultTone} mb-shared-icon--${size}`} aria-hidden="true">
      <Icon size={size === 'sm' ? 15 : 18} strokeWidth={1.8} />
    </span>
  )
}
