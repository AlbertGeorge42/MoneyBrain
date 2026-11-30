/**
 * 共享搜索输入：Shared Input + 搜索图标 + 可选清除按钮的轻量组合。
 * 不往 Input 里塞搜索逻辑；尺寸与焦点交给 Shared Input，这里只管组合布局。
 */
import { forwardRef, type InputHTMLAttributes } from 'react'
import { Search, X } from 'lucide-react'
import './searchInput.css'

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string
  onValueChange: (value: string) => void
  /** 有内容时显示清除入口；不传则无清除按钮。 */
  clearable?: boolean
}

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(function SearchInput(
  { value, onValueChange, clearable = false, className, ...rest },
  ref,
) {
  const classes = [
    'mb-shared-search',
    clearable ? 'mb-shared-search--clearable' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes}>
      <Search size={16} className="mb-shared-search-icon" aria-hidden="true" />
      <input
        {...rest}
        ref={ref}
        type="search"
        className="mb-shared-input mb-shared-search-input"
        value={value}
        onChange={(event) => onValueChange(event.currentTarget.value)}
      />
      {clearable && value !== '' && (
        <button
          type="button"
          className="mb-shared-search-clear"
          aria-label="清空搜索"
          onClick={() => onValueChange('')}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  )
})
