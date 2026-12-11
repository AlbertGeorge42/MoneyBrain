/**
 * 命名规范守卫（docs/dev-guide.md §12）。
 *
 * 把「前端命名规范」的机械可检查部分变成测试失败，防止历史身份前缀回潮、
 * 未注册 domain 混入、裸 z-index 与双色板失同步。定义清单不另抄：
 * 颜色 token 复用 buildMbColorVarNames()，domain 注册表在本文件唯一声明。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildMbColorVarNames } from '../../src/styles/theme/theme-tokens'

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const SRC_ROOT = join(WEB_ROOT, 'src')

/** 规范 §4.2：CSS class 的 domain 注册表（封闭集合） */
const DOMAINS = new Set(['tx', 'rp', 'set', 'settings', 'bg', 'dp', 'ov', 'shared', 'shell', 'overlay'])
const SCAN_EXTENSIONS = new Set(['.css', '.ts', '.tsx'])

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return listSourceFiles(full)
    return SCAN_EXTENSIONS.has(extname(entry.name)) ? [full] : []
  })
}

function at(file: string, source: string, index: number): string {
  return `${relative(WEB_ROOT, file).split('\\').join('/')}:${source.slice(0, index).split('\n').length}`
}

/** 剥离注释，保留行号与字符串内容（避免注释里的示例触发误报） */
function stripComments(source: string, isCss: boolean): string {
  if (isCss) return source.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
  let state: 'code' | 'line' | 'block' = 'code'
  let out = ''
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; out += '  '; i += 1; continue }
      if (ch === '/' && next === '*') { state = 'block'; out += '  '; i += 1; continue }
      out += ch
    } else if (state === 'line') {
      if (ch === '\n') { state = 'code'; out += ch } else out += ' '
    } else {
      if (ch === '*' && next === '/') { state = 'code'; out += '  '; i += 1 }
      else out += ch === '\n' ? '\n' : ' '
    }
  }
  return out
}

const files = listSourceFiles(SRC_ROOT).map((file) => {
  const isCss = extname(file) === '.css'
  return { file, source: stripComments(readFileSync(file, 'utf8'), isCss), isCss }
})

describe('前端命名规范守卫（§4 / §10 / §11 / §13）', () => {
  it('CSS 中 mb-* class 的 domain 必须属于注册集合，且无 mb-hf-* 回潮', () => {
    const failures: string[] = []
    for (const { file, source, isCss } of files) {
      if (!isCss) continue
      for (const m of source.matchAll(/(?<![\w-])\.(mb-[a-z][a-z0-9-]*)/g)) {
        const name = m[1]
        const domain = name.split('-')[1]
        if (name.startsWith('mb-hf-')) {
          failures.push(`${at(file, source, m.index ?? 0)}  ${name}  ← mb-hf-* 已废弃，用 mb-shell-* / mb-shared-*`)
        } else if (!DOMAINS.has(domain)) {
          failures.push(`${at(file, source, m.index ?? 0)}  ${name}  ← 未注册 domain「${domain}」`)
        }
      }
    }
    expect(failures, `发现 ${failures.length} 处 domain 违规：\n${failures.join('\n')}`).toEqual([])
  })

  it('class 名只用小写与连字符，无 camelCase / snake_case', () => {
    const failures: string[] = []
    for (const { file, source, isCss } of files) {
      if (!isCss) continue
      for (const m of source.matchAll(/(?<![\w-])\.(mb-[A-Za-z0-9_-]+)/g)) {
        if (/[A-Z_]/.test(m[1])) {
          failures.push(`${at(file, source, m.index ?? 0)}  ${m[1]}  ← class 只允许小写 + 连字符`)
        }
      }
    }
    expect(failures, `发现 ${failures.length} 处命名格式违规：\n${failures.join('\n')}`).toEqual([])
  })

  it('源码中不得出现 Hf* 共享组件名（历史身份前缀已清理）', () => {
    const failures: string[] = []
    const banned = ['HfButton', 'HfSheet', 'HfSegmented', 'HfSwitch', 'HfTabs', 'HfHeadAction']
    for (const { file, source } of files) {
      for (const name of banned) {
        const idx = source.indexOf(name)
        if (idx >= 0) failures.push(`${at(file, source, idx)}  ${name}  ← 历史 Hf 前缀`)
      }
    }
    expect(failures, `发现 ${failures.length} 处 Hf 前缀残留：\n${failures.join('\n')}`).toEqual([])
  })

  it('z-index 不得出现裸数字（CSS 与 TSX 均走 --mb-z-* token）', () => {
    const failures: string[] = []
    for (const { file, source } of files) {
      for (const m of source.matchAll(/(?:zIndex\s*[:=]\s*|z-index\s*:\s*)([0-9]+)/g)) {
        failures.push(`${at(file, source, m.index ?? 0)}  ${m[0].trim()}  ← 用 var(--mb-z-*) 替代`)
      }
    }
    expect(failures, `发现 ${failures.length} 处裸 z-index：\n${failures.join('\n')}`).toEqual([])
  })

  it('light / dark 两套色板 key 集合必须完全一致（§11）', () => {
    const light = new Set(buildMbColorVarNames(false))
    const dark = new Set(buildMbColorVarNames(true))
    const lightOnly = [...light].filter((k) => !dark.has(k))
    const darkOnly = [...dark].filter((k) => !light.has(k))
    expect(
      { lightOnly, darkOnly },
      `色板 key 不一致：light 独有 ${JSON.stringify(lightOnly)}；dark 独有 ${JSON.stringify(darkOnly)}`,
    ).toEqual({ lightOnly: [], darkOnly: [] })
  })

  it('brand / danger 两套色阶，Mantine Button 与 TextInput error 只有一份来源', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const sourceOf = (name: string) =>
      files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const theme = sourceOf('styles/theme/theme-tokens.ts')
    expect(theme).toMatch(/const danger: MantineColorsTuple = \[/)
    expect(theme).toMatch(/colors:\s*\{\s*brand,\s*danger\s*\}/)
    expect(theme).toContain("light: withDangerVars(buildMbColorVars(false), 'var(--mantine-color-danger-9)')")
    expect(theme).toContain("dark: withDangerVars(buildMbColorVars(true), 'var(--mantine-color-danger-5)')")
    for (const derived of [
      '--mantine-color-danger-filled',
      '--mantine-color-danger-filled-hover',
      '--mantine-color-danger-outline',
      '--mantine-color-danger-outline-hover',
    ]) {
      expect(theme).toContain(`'${derived}':`)
    }
    // 值与 Mantine 派生变量相同的四类语义 token 已删除，业务侧直接引用 Mantine 变量。
    for (const removed of [
      '--mb-color-danger',
      '--mb-color-danger-solid',
      '--mb-color-on-danger',
      '--mb-color-accent-fill',
      '--mb-color-focus',
    ]) {
      expect(theme).not.toContain(`'${removed}'`)
    }
    expect(theme).toContain("'--mb-color-accent': 'var(--mantine-color-brand-8)'")
    expect(theme).toContain("'--mb-color-accent': 'var(--mantine-color-brand-5)'")
    expect(theme.match(/'--mb-color-danger-bg':/g)).toHaveLength(2)
    expect(theme).not.toContain('#F21616')
    const button = sourceOf('features/shared/Button.tsx')
    // 全部变体走 Mantine Button；danger 档位由 resolver 给，业务 CSS 不写状态色。
    expect(button).toContain("import { Button as MantineButton } from '@mantine/core'")
    for (const mapping of [
      "primary: { mantineVariant: 'filled', color: 'brand'",
      "secondary: { mantineVariant: 'default'",
      "ghost: { mantineVariant: 'subtle'",
      "danger: { mantineVariant: 'outline', color: 'danger'",
      "'danger-solid': { mantineVariant: 'filled', color: 'danger'",
      "link: { mantineVariant: 'subtle', color: 'brand'",
      "text: { mantineVariant: 'subtle'",
      "nav: { mantineVariant: 'subtle'",
    ]) {
      expect(button).toContain(mapping)
    }
    expect(button).not.toContain("'toggle'")
    expect(button).not.toContain("'clear'")
    expect(button).toContain(
      "autoContrast={variant === 'danger' || variant === 'danger-solid' ? false : undefined}",
    )
    expect(button).toContain('radius="sm"')
    expect(button).toContain('loading={loading}')
    expect(button).toContain('aria-pressed={pressed ?? ariaPressed}')
    expect(button).toContain("classNames={{ label: 'mb-shared-btn-label' }}")
    expect(button).toContain("vars={() => ({ root: variantVars(variant) })}")
    const buttonCss = sourceOf('features/shared/button.css')
    for (const removed of [
      '.mb-shared-btn--danger {',
      '.mb-shared-btn--danger-solid {',
      '.mb-shared-btn--toggle',
      '.mb-shared-link-btn',
      '.mb-shared-text-btn',
      '--btn-bg',
    ]) {
      expect(buttonCss).not.toContain(removed)
    }
    expect(buttonCss).toContain('gap: var(--mb-space-1)')
    expect(sourceOf('features/shared/input.css')).toContain('var(--mantine-color-error)')

    // Mantine 在 :root 注入 --mantine-*，值写的是 var(--mb-*)；这些 token 必须同在 :root，
    // 否则自定义属性在 :root 处解析失败，Button 圆角会回落成 0。
    const variables = sourceOf('styles/theme/variables.css')
    const rootBlock = variables.slice(0, variables.indexOf('.mb-shell-root'))
    const shellBlock = variables.slice(variables.indexOf('.mb-shell-root'))
    for (const token of ['--mb-font-size-1', '--mb-line-height-body', '--mb-space-3', '--mb-radius-sm']) {
      const definition = new RegExp(`${token}:\\s*[^;]+;`)
      expect(rootBlock, `${token} 必须定义在 :root`).toMatch(definition)
      expect(shellBlock, `${token} 不得只在 shell 作用域定义`).not.toMatch(definition)
    }
  })

  it('共享 Button 输出基类与统一几何，图标间距由 Mantine label 承载', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const button = files.find((entry) => rel(entry.file).endsWith('features/shared/Button.tsx'))
    expect(button, '未找到 features/shared/Button.tsx').toBeDefined()
    const source = button!.source
    const classesBlock = source.slice(source.indexOf('const classes = ['), source.indexOf('.filter(Boolean)'))
    expect(classesBlock).toContain("'mb-shared-btn'")

    const css = files.find((entry) => rel(entry.file).endsWith('features/shared/button.css'))
    expect(css, '未找到 features/shared/button.css').toBeDefined()
    const base = css!.source.slice(css!.source.indexOf('.mb-shared-btn {'), css!.source.indexOf('.mb-shared-btn--sm'))
    expect(base).toMatch(/height:\s*var\(--mb-control-height-md\)/)
    expect(base).toMatch(/padding-inline:\s*var\(--mb-space-3\)/)
    const label = css!.source.slice(css!.source.indexOf('.mb-shared-btn-label'), css!.source.indexOf('/* link'))
    expect(label).toMatch(/gap:\s*var\(--mb-space-1\)/)
  })

  it('交易 ⇄ 退款跳转必须共用 TxLink，且不用 accent 色表示可点', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const tag = src('features/shared/RefundTag.tsx')
    const summary = src('features/shared/RefundSummarySection.tsx')
    const detail = src('features/transactions/TransactionDetailPanel.tsx')
    expect(tag).toContain('TxLink')
    expect(summary).toContain('TxLink')
    expect(detail).toContain('TxLink')

    // focus 环按全局口径用 --mb-color-accent；断言只针对链接自身的文字色。
    const css = src('features/shared/txLink.css').replace(
      /\.mb-shared-tx-link:focus-visible \{[\s\S]*?\}/,
      '',
    )
    expect(css).not.toContain('--mb-color-accent')
    expect(css).toContain('--mb-color-text-secondary')
    expect(css).toContain('text-decoration: underline dashed')
    const rowCss = src('features/shared/txRow.css')
    const linkBlock = rowCss
      .slice(rowCss.indexOf('.mb-tx-refund-tag--link'), rowCss.indexOf('.mb-tx-refund-tag.is-unlinked'))
      .replace(/\.mb-tx-refund-tag--link:focus-visible \{[\s\S]*?\}/, '')
    expect(linkBlock).not.toContain('--mb-color-accent')
  })

  it('Overlay 契约：Sheet/Modal 统一 frame>scroll+footer，尺寸走语义档位', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const sheet = src('features/shared/Sheet.tsx')
    const modal = src('features/shared/Modal.tsx')
    const overlayCss = src('features/shared/overlay.css')

    // 唯一 Footer API：两者都必须把 actions 渲染进 mb-overlay-footer。
    expect(sheet).toContain('mb-overlay-footer')
    expect(modal).toContain('mb-overlay-footer')
    expect(sheet).toMatch(/actions\s*\?/)
    expect(modal).toMatch(/actions\s*\?/)
    // 统一 overlay registry：Modal 曾缺失，导致浮层打开时「记一笔」入口未禁用。
    expect(sheet).toContain('registerOverlay')
    expect(modal).toContain('registerOverlay')
    // 尺寸语义档位走 CSS token，不在调用点散落裸数字。
    expect(sheet).toContain('--mb-overlay-width-sm')
    expect(sheet).toContain('--mb-overlay-width-md')
    expect(sheet).toContain('--mb-overlay-width-lg')
    expect(overlayCss).toContain('.mb-overlay-frame')
    expect(overlayCss).toContain('.mb-overlay-scroll')
    expect(overlayCss).toMatch(/\.mb-overlay-footer[\s\S]*justify-content:\s*flex-end/)
  })

  it('桌面抽屉统一外观：满高直角、无 feature 自定的 max-height / 圆角', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const sheet = src('features/shared/Sheet.tsx')
    const overlayCss = src('features/shared/overlay.css')

    // 组件在桌面统一加外观钩子；feature 不再各自写桌面圆角 / 高度截断。
    expect(sheet).toContain('mb-overlay-shell')
    expect(overlayCss).toMatch(/\.mb-overlay-shell\.is-desktop\s*\{[^}]*height:\s*100%[^}]*border-radius:\s*0/)
    expect(overlayCss).toMatch(/\.mb-overlay-shell\.is-desktop\s*\{[^}]*max-height:\s*100vh/)

    const budgetsCss = src('features/budgets/budgets.css')
    expect(budgetsCss).not.toContain('.mb-bg-detail,\n.mb-bg-editor')
    expect(budgetsCss).not.toMatch(/\.mb-bg-(detail|editor)\s+\.mb-ov-body\s*\{[^}]*overflow-y/)
    const settingsCss = src('features/settings/settings.css')
    expect(settingsCss).not.toMatch(/\.mb-set-sheet\.is-desktop\s*\{[^}]*border-radius/)
  })

  it('业务侧不得自建 Footer class（Overlay actions 是唯一 Footer API）', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const banned = ['mb-set-sheet-actions', 'mb-dp-sheet-actions', 'mb-tx-detail-actions']
    for (const cls of banned) {
      for (const entry of files) {
        if (!entry.file.endsWith('.tsx') && !entry.file.endsWith('.ts')) continue
        expect(entry.source, `${cls} 仍被 ${rel(entry.file)} 使用`).not.toContain(cls)
      }
      for (const entry of files) {
        if (!entry.file.endsWith('.css')) continue
        expect(entry.source, `${cls} 的 CSS 未清理`).not.toContain(cls)
      }
    }
  })

  it('交易详情与记账浮层的 Footer 都走 Overlay actions 插槽', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const detail = files.find((entry) => rel(entry.file).endsWith('transactions/TransactionDetailPanel.tsx'))?.source ?? ''
    expect(detail).toContain('onActions')
    expect(detail).toContain('actions={footer}')

    const quick = files.find((entry) => rel(entry.file).endsWith('overview/QuickEntry.tsx'))?.source ?? ''
    expect(quick).toContain('onActions')
    expect(quick).toContain('actions={actions}')
  })

  it('设置行折叠按钮统一使用 shared IconButton，且占位与按钮同宽', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const css = files.find((entry) => rel(entry.file).endsWith('features/ledger-config/ledger-config-list.css'))?.source ?? ''
    const fold = css.match(/\.mb-set-fold\s*\{[^}]*\}/)?.[0] ?? ''
    expect(fold).not.toMatch(/padding|min-height|background|border|color|font-size/)
    const space = css.match(/\.mb-set-child-space\s*\{[^}]*\}/)?.[0] ?? ''
    expect(space).toContain('var(--mb-control-height-sm)')
    for (const name of ['AccountsSection.tsx', 'CategoriesSection.tsx', 'CashflowSection.tsx']) {
      const section = files.find((entry) => rel(entry.file).endsWith(`ledger-config/${name}`))?.source ?? ''
      expect(section, `${name} 折叠按钮应走 shared IconButton`).toContain('<IconButton')
    }
  })

  it('拖拽排序走 dnd-kit 官方模式：本地 arrayMove + transition 原样透传', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const drag = files.find((entry) => rel(entry.file).endsWith('ledger-config/drag.ts'))?.source ?? ''
    // 手动按 isDragging 关掉 transition 会让松手时的行先弹回原位再交换。
    expect(drag).toMatch(/^\s+transition,$/m)
    expect(drag).not.toMatch(/transition:\s*isDragging/)

    const controller = files.find((entry) => rel(entry.file).endsWith('useLedgerConfigController.ts'))?.source ?? ''
    expect(drag).toContain('sameScopeClosestCenter')
    expect(drag).toContain('sortScope')
    // 临时折叠复用现有 setter，并用 flushSync 让 DOM 在碰撞检测前更新。
    expect(drag).toContain('useTemporaryDragCollapse')
    expect(drag).toContain('flushSync')
    expect(drag).not.toContain('sameScopeClosestCenterFor')

    // 一级与二级进同一个 SortableContext，靠 scope 过滤碰撞，不再嵌套 Context。
    for (const name of ['CategoriesSection.tsx', 'AccountsSection.tsx']) {
      const section = files.find((entry) => rel(entry.file).endsWith(`ledger-config/${name}`))?.source ?? ''
      expect(section, `${name} 必须用同级碰撞检测`).toContain('sameScopeClosestCenter')
      expect(section, `${name} 必须给 sortable 行打 sortScope`).toContain('sortScope')
      expect(section, `${name} 不得再嵌套 SortableContext`).not.toMatch(/\{open[\s\S]{0,200}<SortableContext/)
      expect(section, `${name} 必须复用展开 setter 做临时折叠`).toContain('useTemporaryDragCollapse')
      expect(section, `${name} 必须传入折叠 key`).toContain('onSetGroupsExpanded')
      expect(section, `${name} 必须记录拖拽前展开状态`).toContain('isKeyExpanded(expandedKeys, key)')
      expect(section, `${name} 必须在结束与取消时恢复`).toContain('onDragCancel={finish}')
      expect(section, `${name} 必须重新测量折叠后的 droppable`).toContain('MeasuringStrategy.Always')
      expect(section, `${name} 不得用 CSS 模拟折叠`).not.toMatch(/(display|visibility):\s*(none|hidden)/)
    }

    expect(controller).toContain('arrayMove')
    expect(controller).toContain('reorderLocally')
    expect(controller).toContain('setOrderOverrides')
    for (const name of ['moveCategoryTo', 'moveAccountGroupTo', 'moveAccountTo']) {
      const start = controller.indexOf(`const ${name} = (`)
      expect(start, `${name} 必须先本地重排`).toBeGreaterThan(-1)
      expect(controller.slice(start, start + 300)).toContain('reorderLocally')
      expect(controller.slice(start, start + 600)).toContain('clearOrder')
    }
  })

  it('折叠动画只有一份实现：三档时长、高度+透明度、拖拽后重测量', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const vars = src('styles/theme/variables.css')
    const css = src('features/shared/collapse.css')
    const component = src('features/shared/Collapse.tsx')
    const drag = src('ledger-config/drag.ts')

    const duration = (name: string) => {
      const match = vars.match(new RegExp(`--mb-collapse-dur-${name}:\\s*(\\d+)ms`))
      expect(match, `缺少 --mb-collapse-dur-${name}`).not.toBeNull()
      return Number(match![1])
    }
    expect(duration('normal')).toBeGreaterThanOrEqual(160)
    expect(duration('normal')).toBeLessThanOrEqual(220)
    expect(duration('quick')).toBeGreaterThanOrEqual(100)
    expect(duration('quick')).toBeLessThanOrEqual(140)
    expect(duration('restore')).toBeGreaterThanOrEqual(160)
    expect(duration('restore')).toBeLessThanOrEqual(200)

    // 高度 + 透明度组合，缓动沿用 --mb-ease；不允许弹簧 / 额外动画库。
    expect(css).toMatch(/height var\(--mb-collapse-dur\)/)
    expect(css).toMatch(/opacity var\(--mb-collapse-dur\)/)
    expect(css).not.toMatch(/spring|linear\(/)
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toContain('--mb-collapse-dur: 0ms')
    // 展开稳定后解除裁剪，否则行尾菜单会被 overflow 截掉。
    expect(css).toMatch(/\.mb-shared-collapse\[data-state='open'\][\s\S]{0,80}overflow:\s*visible/)

    // 中途反向切换从当前高度续接；transitionend 不触发时定时兜底。
    expect(component).toContain('currentHeight')
    expect(component).toContain('currentOpacity')
    expect(component).toContain('setTimeout')
    expect(component).toContain('onSettled')
    expect(drag).toContain('restoringKey')

    for (const name of ['CategoriesSection.tsx', 'AccountsSection.tsx']) {
      const section = src(`ledger-config/${name}`)
      expect(section, `${name} 必须用唯一折叠动画组件`).toContain('<Collapse')
      expect(section, `${name} 必须区分拖拽临时折叠与恢复时长`).toContain('collapseTiming')
      expect(section, `${name} 必须在动画结束后重测量`).toContain('CollapseRemeasure')
      expect(section, `${name} 必须把重测量接到 onSettled`).toContain('onCollapseSettled={remeasure}')
    }
    expect(src('ledger-config/CollapseRemeasure.tsx')).toContain('measureDroppableContainers')
  })

  it('设置页与报表设置必须共用账本配置内容组件，不各自重复接线', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''
    const shared = src('features/ledger-config/LedgerConfigSection.tsx')
    for (const section of ['AccountsSection', 'CategoriesSection', 'CashflowSection']) {
      expect(shared, `共享内容组件必须渲染 ${section}`).toContain(section)
    }
    for (const name of ['features/settings/SettingsPage.tsx', 'features/ledger-config/LedgerConfigManager.tsx']) {
      const page = src(name)
      expect(page, `${name} 必须走 LedgerConfigSection`).toContain('LedgerConfigSection')
      for (const section of ['AccountsSection', 'CategoriesSection', 'CashflowSection']) {
        expect(page, `${name} 不应自己接 ${section}`).not.toContain(`${section}\n`)
        expect(page, `${name} 不应自己接 ${section}`).not.toContain(`<${section}`)
      }
    }
    // 两页都挂 mb-settings-host，移动端配置行样式只按这个 host 写一次。
    const settings = src('features/settings/SettingsPage.tsx')
    const section = src('features/ledger-config/LedgerConfigSection.tsx')
    expect(settings).toContain('mb-set-page mb-settings-host')
    expect(section).toContain('mb-set-config mb-settings-host')
    const css = src('features/ledger-config/ledger-config-list.css')
    expect(css).toContain(".mb-settings-host[data-device='mobile']")
  })

  it('报表页移动端不得 blanket 放大按钮，否则折叠箭头被挤成 0 宽', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const reports = files
      .filter((entry) => rel(entry.file).includes('features/reports/') && entry.file.endsWith('.css'))
      .map((entry) => entry.source)
      .join('\n')
    expect(reports).not.toMatch(/\.mb-rp-page\[data-device='mobile'\] \.mb-shared-btn:not\(/)
    expect(reports).not.toMatch(/\.mb-rp-page\[data-device='mobile'\] \.mb-shared-btn\s*\{/)
    // 共享 Button 双端同高，移动端不再 blanket 放大命中区。
    const sharedButton = files.find((entry) => rel(entry.file).endsWith('features/shared/button.css'))?.source ?? ''
    expect(sharedButton).not.toContain('.mb-shared-btn:not(.mb-shared-btn--text)')
    expect(sharedButton).not.toContain('--mb-touch')
    // 流水页的全局触控规则不得用 .mb-shell-scroll .mb-shared-btn 误伤报表折叠按钮。
    const tx = files.find((entry) => rel(entry.file).endsWith('features/transactions/transactions.css'))?.source ?? ''
    expect(tx).not.toContain('.mb-shell-scroll .mb-shared-btn,')
    expect(tx).toContain('.mb-tx-actions .mb-shared-btn')
  })

  it('配置行拖拽手柄必须清晰可见，二级账户行必须有图标', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const css = files.find((entry) => rel(entry.file).endsWith('features/ledger-config/ledger-config-list.css'))?.source ?? ''
    const drag = css.match(/\.mb-set-drag\s*\{[^}]*\}/)?.[0] ?? ''
    // 曾是 14px + opacity .55，二级行没有图标锚点时几乎看不见。
    expect(drag).not.toContain('opacity:')
    expect(drag).toMatch(/width:\s*24px/)
    // 移动端曾为省 18px 名称宽度把二级手柄 display:none，导致二级行完全不能拖。
    expect(css).not.toMatch(/is-child[^\n]*\.mb-set-(drag|child-space)[^{]*\{[^}]*display:\s*none/)
    const childPad = css.match(/\.mb-settings-host \.mb-set-row\.is-child\s*\{[^}]*\}/)?.[0] ?? ''
    expect(childPad).toContain('var(--mb-space-3)')
    // 一级 / 二级图标对齐：折叠位与占位在两端都必须同宽，子级不靠额外缩进。
    expect(css).not.toMatch(/\.mb-set-row\.is-child[^{]*\{[^}]*padding-left:\s*calc/)
    const mobileSpace = css.match(/\.mb-settings-host\[data-device='mobile'\] \.mb-set-child-space\s*\{[^}]*\}/)?.[0] ?? ''
    const mobileFold = css.match(/\.mb-settings-host\[data-device='mobile'\] \.mb-set-fold\s*\{[^}]*\}/)?.[0] ?? ''
    expect(mobileSpace).toContain('var(--mb-control-height-lg)')
    expect(mobileFold).not.toMatch(/width|height|padding|min-height/)
    const childName = css.match(/\.mb-set-row\.is-child \.mb-set-name\s*\{[^}]*\}/)?.[0] ?? ''
    expect(childName).toContain('font-weight: 400')
    expect(childName).not.toContain('color:')

    const accounts = files.find((entry) => rel(entry.file).endsWith('ledger-config/AccountsSection.tsx'))?.source ?? ''
    const childRow = accounts.slice(accounts.indexOf('mb-set-row is-child'))
    expect(childRow.slice(0, 600)).toContain('mb-set-icon')

    // ⋯ 按钮统一走 shared IconButton，feature CSS 不再维护方块按钮几何。
    expect(css).not.toMatch(/(?:^|\n)\.mb-set-more\s*\{/)
    const rowMenu = files.find((entry) => rel(entry.file).endsWith('ledger-config/RowMenu.tsx'))?.source ?? ''
    expect(rowMenu).toContain('<IconButton')
    expect(css).not.toContain('mb-set-menu-hint')

    for (const name of ['CategoriesSection.tsx', 'AccountsSection.tsx', 'CashflowSection.tsx']) {
      const section = files.find((entry) => rel(entry.file).endsWith(`ledger-config/${name}`))?.source ?? ''
      // 手柄统一放在行尾：RowMenu 之后才是 mb-set-drag。
      expect(section, `${name} 拖拽手柄必须在行尾`).toMatch(/<RowMenu[\s\S]*?\/>\s*<span className="mb-set-drag"/)
      expect(section, `${name} 菜单不得带补充说明`).not.toContain('hint:')
    }
    const menu = files.find((entry) => rel(entry.file).endsWith('ledger-config/RowMenu.tsx'))?.source ?? ''
    expect(menu).not.toContain('hint')

    // 现金流固定一级分组共用同一行组件：有图标、无 ⋯ 菜单，不再用 is-group 单独皮肤。
    const cashflow = files.find((entry) => rel(entry.file).endsWith('ledger-config/CashflowSection.tsx'))?.source ?? ''
    expect(cashflow).toContain('function FixedGroupRow')
    expect(cashflow).toContain('ACTIVITY_ICONS')
    expect(cashflow).toContain('ASSET_MARK_ICONS')
    const groupBody = cashflow.slice(cashflow.indexOf('function FixedGroupRow'), cashflow.indexOf('interface CashflowSectionProps'))
    expect(groupBody).toContain('mb-set-icon')
    expect(groupBody).toContain('mb-set-drag')
    expect(groupBody).not.toContain('RowMenu')
    expect(cashflow).not.toContain('is-group')
    expect(css).not.toContain('.mb-set-row.is-group')

    // 资产标记是固定业务色：现金红 / 投资蓝 / 其他灰，不跟 palette 分类色走。
    for (const id of ['cash', 'investment', 'other']) {
      expect(cashflow, `${id} 必须用固定资产 tone`).toContain(`${id}: 'asset-${id}'`)
      expect(css, `${id} 缺少 tone class`).toContain(`.mb-set-icon.mb-tone-asset-${id}`)
      expect(buildMbColorVarNames(false), `${id} 缺少固定色 token`).toContain(`--mb-color-asset-${id}`)
    }
    expect(cashflow).not.toContain('asset:${id}')
  })

  it('Segmented 与 Tabs 严格分家：互斥参数走 Segmented，导航页签走 Mantine default Tabs', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''

    const segmented = src('features/shared/Segmented.tsx')
    expect(segmented).toContain("import { SegmentedControl } from '@mantine/core'")
    // 圆角与按钮同源，不用 999px 胶囊；滑动动画用可感知的 280ms。
    expect(segmented).toContain('radius="var(--mb-radius-sm)"')
    expect(segmented).not.toContain('--mb-radius-pill')
    expect(segmented).toContain("'--sc-transition-duration': 'var(--mb-dur-2)'")
    // size 三档只管字号与水平内距（12/13/14 字、6/10/14 内距），不再决定高度。
    expect(segmented).toContain("xs: { '--sc-padding': '0 6px', '--sc-font-size': 'var(--mb-font-size-0)' }")
    expect(segmented).toContain("sm: { '--sc-padding': '0 10px', '--sc-font-size': 'var(--mb-font-size-1)' }")
    expect(segmented).toContain("lg: { '--sc-padding': '0 14px', '--sc-font-size': 'var(--mb-font-size-2)' }")

    const segmentedCss = src('features/shared/segmented.css')
    expect(segmentedCss).toContain('border-radius: var(--mb-radius-sm)')
    expect(segmentedCss).not.toContain('--mb-radius-pill')
    // 高度统一 32、双端一致，所有 size 档同高；不得按档位各自设 min-height。
    const segBtn = segmentedCss.match(/\n\.mb-shared-seg-btn \{[^}]*\}/s)?.[0] ?? ''
    expect(segBtn).toContain('min-height: var(--mb-control-height-sm)')
    expect(segmentedCss).not.toMatch(/\.mb-shared-seg--(xs|lg) \.mb-shared-seg-btn \{[^}]*min-height/)
    const segMobile = segmentedCss.match(/@media \(max-width: 767px\) \{[\s\S]*?\n\}/)?.[0] ?? ''
    expect(segMobile).not.toMatch(/\.mb-shared-seg-btn \{[^}]*min-height/s)
    expect(segMobile).not.toContain('mb-shared-seg--xs .mb-shared-seg-btn::after')
    // 透明 border 占位：bordered 只换颜色，不额外抬高轨道 2px。
    expect(segBtn).not.toContain('border:')
    const segRoot = segmentedCss.match(/\.mb-shared-seg \{[^}]*\}/s)?.[0] ?? ''
    expect(segRoot).toContain('border: var(--mb-border-width) var(--mb-border-style) transparent')
    expect(segmentedCss).toMatch(/\.mb-shared-seg--bordered \{[^}]*border-color: var\(--mb-color-border\)/s)
    // fill 必须三层齐备：轨道铺满 → control 等分 → 标签撑满所在段。
    expect(segmentedCss).toContain('.mb-shared-seg--fill {')
    expect(segmentedCss).toContain('.mb-shared-seg--fill > div')
    expect(segmentedCss).toContain('.mb-shared-seg--fill .mb-shared-seg-btn')
    expect(segmentedCss).toContain('max-width: 480px')
    // fillMobile 已无调用点，随本次改动一并删除；时间粒度改为常态铺满。
    expect(src('reports/TimeBar.tsx')).toMatch(/\n\s+fill\n/)
    // 旧宽度兜底与旧 API 已收敛到 Segmented 自身，feature CSS 不得再各写一份。
    for (const { file, source } of files) {
      expect(source, `${rel(file)} 仍在使用已废弃 mb-set-sort`).not.toContain('mb-set-sort')
      expect(source, `${rel(file)} 仍在使用已废弃 fillMobile`).not.toContain('fillMobile')
    }

    const tabs = src('features/shared/Tabs.tsx')
    expect(tabs).toContain("import { Tabs as MantineTabs } from '@mantine/core'")
    expect(tabs).toContain('variant="default"')
    expect(tabs).toContain('Tabs.Panel')
    expect(tabs).not.toContain('mb-shared-seg')
    expect(tabs).not.toContain('variant="pills"')
    const tabsCss = src('features/shared/tabs.css')
    expect(tabsCss).not.toContain('background')
    expect(tabsCss).not.toContain('border-radius')
    expect(tabsCss).not.toContain('transition')

    // 配置分区是同一上下文的互斥选择，必须走 Segmented（radio 语义）。
    for (const name of ['CategoriesSection.tsx', 'AccountsSection.tsx', 'CashflowSection.tsx']) {
      const section = src(`ledger-config/${name}`)
      expect(section, `${name} 不应使用 Tabs`).not.toContain("from '@/features/shared/Tabs'")
      expect(section, `${name} 应使用 Segmented`).toContain("from '@/features/shared/Segmented'")
      expect(section).toContain('<Segmented')
    }

    // 报表视图是有独立内容区的导航，保留 Tabs（tablist 语义）。
    const chrome = src('reports/ReportPageChrome.tsx')
    expect(chrome).toContain("from '@/features/shared/Tabs'")
    expect(chrome).not.toContain('<Segmented')
  })

  it('样式巡检：预算行整行铺满，移动指标详情限两行', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''

    const budgetCss = src('features/budgets/budgets.css')
    expect(budgetCss).toContain('.mb-bg-row .mb-shared-btn-label {')
    expect(budgetCss).toMatch(/\.mb-bg-row \.mb-shared-btn-label \{[^}]*width: 100%/s)
    expect(src('features/budgets/BudgetPage.tsx')).not.toContain('`${moneyText(row.used)}')

    const reportCss = src('features/reports/report-table.css')
    expect(reportCss).not.toContain('.mb-rp-metric-split')
    expect(src('features/reports/ReportTable.tsx')).toContain('title={metric.prediction.split}')
  })

  it('文字标签不用椭圆胶囊：预设与徽标统一方角，预设固定 32px', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''

    for (const name of [
      'features/shared/datePicker/datePicker.css',
      'features/shared/badge.css',
      'features/budgets/budgets.css',
      'features/budgets/budgets-card.css',
      'features/overview/overview.css',
    ]) {
      expect(src(name), `${name} 不应使用胶囊椭圆标签`).not.toContain('--mb-radius-pill')
    }

    const preset = src('features/shared/datePicker/datePicker.css')
    expect(preset).toMatch(/\.mb-dp-presets \.mb-shared-btn\.mb-dp-preset \{[^}]*height: var\(--mb-control-height-sm\)/s)
    expect(preset).not.toMatch(/\.mb-dp-sheet \.mb-dp-preset \{[^}]*min-height/s)
  })

  it('移动端底部导航：高度走 token、按钮垂直居中、FAB 引用同一基准', () => {
    const rel = (file: string) => relative(WEB_ROOT, file).split('\\').join('/')
    const src = (name: string) => files.find((entry) => rel(entry.file).endsWith(name))?.source ?? ''

    const vars = src('styles/theme/variables.css')
    expect(vars).toContain('--mb-mobile-nav-height: calc(var(--mb-touch) + var(--mb-space-5))')
    expect(vars).toContain('--mb-mobile-fab-bottom: calc(var(--mb-mobile-nav-height) + var(--mb-space-2))')

    const shellCss = src('features/shell/shell.css')
    const nav = shellCss.match(/\.mb-shell-mobile-nav \{[^}]*\}/s)?.[0] ?? ''
    expect(nav).toContain('align-items: center')
    expect(nav).toContain('min-height: var(--mb-mobile-nav-height)')
    expect(nav).not.toContain('min-height: calc(var(--mb-touch) + var(--mb-space-4))')
    // FAB 与报表通道都引用 fab-bottom 基准，不散落裸 --mb-touch + --mb-space-5。
    expect(shellCss).toMatch(/\.mb-shell-fab \{[^}]*bottom: calc\(var\(--mb-mobile-fab-bottom\)/s)
    expect(shellCss).toMatch(/\[data-page='reports'\] \.mb-shell-scroll \{[^}]*margin-bottom: calc\(var\(--mb-mobile-fab-bottom\)/s)
  })
})
