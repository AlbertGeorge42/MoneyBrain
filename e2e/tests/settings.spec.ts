import { test, expect } from '@playwright/test'
import { seedAccount } from '../helpers/seed'

/**
 * 设置页面（高保真）
 *
 * 选择器统一用 .mb-set-nav / .mb-set-panel / .mb-set-sheet。
 * 数据区只验证入口与确认面板，不做真实清空。
 */

async function openSettings(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1280, height: 720 })
  // 零账户时设置页只显示冷启动引导；建一个账户后才能进入分区导航。
  await seedAccount(page)
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.locator('.mb-shell-side-nav-item', { hasText: '设置' }).click()
  await expect(page.getByRole('heading', { name: '设置', level: 1 })).toBeVisible()
  await expect(page.locator('.mb-set-nav')).toBeVisible()
}

test.describe('设置页面', () => {
  test('分区导航覆盖配置中心与通用设置', async ({ page }) => {
    await openSettings(page)

    const nav = page.locator('.mb-set-nav')
    for (const label of [
      '账户分类',
      '收支分类',
      '现金流分类',
      '外观主题',
      '列表显示',
      '数据',
      '回收站',
    ]) {
      await expect(nav.locator('.mb-set-nav-item', { hasText: label })).toBeVisible()
    }
    await expect(page.locator('#mb-set-panel-title')).toContainText('账户分类')
  })

  test('数据区提供同构的导出/导入步骤与清空入口，不暴露备份配置', async ({ page }) => {
    await openSettings(page)

    await page.locator('.mb-set-nav-item', { hasText: '数据' }).click()
    await expect(page.locator('#mb-set-panel-title')).toContainText('数据')

    await expect(page.getByRole('button', { name: '预览导出' })).toBeVisible()
    await expect(page.getByRole('button', { name: '解析并预览' })).toBeVisible()
    await expect(page.getByRole('button', { name: '选择文件' })).toBeVisible()
    // 导出与导入共用一份统一期间选择器，不再是原生 date input。
    await expect(page.getByRole('button', { name: /起始日期/ })).toHaveCount(1)
    await expect(page.getByText('导入记录')).toHaveCount(0)
    await expect(page.getByRole('switch')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '清空交易' })).toBeVisible()
    await expect(page.getByRole('button', { name: '清空账本' })).toBeVisible()
  })

  test('清空账本会先打开确认面板而不是立即执行', async ({ page }) => {
    await openSettings(page)

    await page.locator('.mb-set-nav-item', { hasText: '数据' }).click()
    await page.getByRole('button', { name: '清空账本' }).click()

    await expect(page.locator('.mb-set-sheet-title')).toContainText('清空账本')
    await expect(page.getByText(/删除全部数据，含回收站与审计记录/)).toBeVisible()
  })

  test('清空交易确认面板说明只删交易并保留其它数据', async ({ page }) => {
    await openSettings(page)

    await page.locator('.mb-set-nav-item', { hasText: '数据' }).click()
    await page.getByRole('button', { name: '清空交易' }).click()

    await expect(page.locator('.mb-set-sheet-title')).toContainText('清空交易')
    await expect(page.getByText(/账户、分类、预算与快照保留/)).toBeVisible()
  })

  test('导出与导入共用项目唯一的期间选择器', async ({ page }) => {
    await openSettings(page)

    await page.locator('.mb-set-nav-item', { hasText: '数据' }).click()
    await expect(page.getByText('交易日期范围（留空为全部）')).toHaveCount(1)
    await page.getByRole('button', { name: /起始日期/ }).click()
    await expect(page.getByRole('dialog', { name: '选择日期区间' })).toBeVisible()
    await expect(page.getByRole('button', { name: '本月' })).toBeVisible()
  })
})
