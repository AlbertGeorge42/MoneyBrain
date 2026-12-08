/**
 * 设置 · 外观主题分区。
 *
 * 主题唯一来源仍是 Mantine 的 colorScheme；本组件只负责三档单选与「当前生效」文案。
 */
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { Segmented } from '@/features/shared/Segmented'
import type { ThemeMode } from '@/features/shared/types'

const THEME_OPTIONS: readonly { value: ThemeMode; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
  { value: 'system', label: '跟随系统', icon: Monitor },
]

interface AppearanceSectionProps {
  themeMode: ThemeMode
  currentTheme: 'light' | 'dark'
  onThemeChange: (mode: ThemeMode) => void
}

export function AppearanceSection({
  themeMode,
  currentTheme,
  onThemeChange,
}: AppearanceSectionProps) {
  const effectiveLabel =
    themeMode === 'system'
      ? `跟随系统（当前${currentTheme === 'dark' ? '深色' : '浅色'}）`
      : currentTheme === 'dark'
        ? '深色'
        : '浅色'
  return (
    <div className="mb-set-appearance">
      <div className="mb-set-subblock">
        <FieldLabel id="mb-set-theme-label">
          外观主题
        </FieldLabel>
        <Segmented
          label="外观主题"
          className="mb-set-theme-grid"
          fill
          value={themeMode}
          options={THEME_OPTIONS.map((option) => {
            const Icon = option.icon
            return {
              id: option.value,
              label: (
                <>
                  <Icon size={16} aria-hidden="true" />
                  <span>{option.label}</span>
                </>
              ),
            }
          })}
          onChange={onThemeChange}
        />
      </div>
      <p className="mb-set-theme-status" role="status">
        当前生效：{effectiveLabel}
      </p>
    </div>
  )
}
