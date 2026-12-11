// ─── 导出编排（完整/自定义备份） ───

import Papa from 'papaparse'
import { createBackupZip, createManifest } from '../backup.service.js'
import { stripBom } from '../import/shared.js'
import { exportTransactionsCSV } from './transaction-export.service.js'
import { exportConfig } from './config-export.service.js'
import { exportBudgets } from './budget-export.service.js'
import { exportInvestmentSnapshotsCSV } from './snapshot-export.service.js'
import {
  type BackupFiles,
  type DataType,
  ALL_DATA_TYPES,
  generateExportFilename,
  generateReadableExportFilename,
} from '../backup.service.js'
import { rootLogger } from '../../common/index.js'
import type {
  DataDateRange,
  ExportCounts,
  ExportPreview,
} from '../../../../../packages/contracts/types/index.js'
import { sealBackupArchive } from '../sync/container.service.js'

const logger = rootLogger.child({ module: 'export' })

interface ExportResult {
  buffer: Buffer
  filename: string
  contentType: string
}

/**
 * 完整备份导出 = ZIP 装进加密容器（F-C）。
 *
 * 备份与同步共用 packages/sync 的容器实现，不存在第二份加密路径；
 * 容器内是一条 `backupArchive` 记录，按魔数可被同步引擎读取/解密。
 */
export async function exportFullBackup(): Promise<Buffer> {
  const start = Date.now()
  const archive = await createFullBackupArchive()
  const container = await sealBackupArchive(archive)
  logger.info(
    { action: 'finish', includes: ALL_DATA_TYPES, encrypted: true, durationMs: Date.now() - start },
    'backup exported',
  )
  return container
}

/** 单文件导出时每种数据类型的文件名后缀、MIME 与内容生成函数。 */
const SINGLE_FILE_EXPORTS = {
  transactions: { ext: 'csv', contentType: 'text/csv; charset=utf-8', exportFn: exportTransactionsCSV },
  config: { ext: 'json', contentType: 'application/json; charset=utf-8', exportFn: exportConfig },
  budgets: { ext: 'json', contentType: 'application/json; charset=utf-8', exportFn: exportBudgets },
  snapshots: { ext: 'csv', contentType: 'text/csv; charset=utf-8', exportFn: exportInvestmentSnapshotsCSV },
} as const

/** 按 includes 构建 ZIP 内的各数据文件；完整备份与自定义多文件导出共用。 */
async function buildBackupFiles(includes: DataType[], range: DataDateRange = {}): Promise<BackupFiles> {
  const files: BackupFiles = {}
  if (includes.includes('transactions')) {
    files.transactions = Buffer.from(await exportTransactionsCSV(range), 'utf-8')
  }
  if (includes.includes('config')) {
    files.config = await exportConfig()
  }
  if (includes.includes('budgets')) {
    files.budgets = await exportBudgets()
  }
  if (includes.includes('snapshots')) {
    files.snapshots = Buffer.from(await exportInvestmentSnapshotsCSV(), 'utf-8')
  }
  files.manifest = await createManifest(includes, range)
  return files
}

/** 完整备份的明文 ZIP 字节（只在进程内传给容器，不落盘）。 */
async function createFullBackupArchive(): Promise<Buffer> {
  return createBackupZip(await buildBackupFiles(ALL_DATA_TYPES))
}

/**
 * 自定义导出
 * - 仅选择一种数据类型时，直接返回该格式的单个文件（不打包为 ZIP）
 * - 选择多种数据类型时，打包为 ZIP
 */
export async function exportCustomBackup(includes: DataType[], range: DataDateRange = {}): Promise<ExportResult> {
  const start = Date.now()
  // 单文件导出场景
  if (includes.length === 1) {
    const type = includes[0]
    const spec = SINGLE_FILE_EXPORTS[type]
    if (spec) {
      const content = type === 'transactions'
        ? await exportTransactionsCSV(range)
        : await spec.exportFn()
      return {
        buffer: Buffer.from(content, 'utf-8'),
        filename: generateExportFilename(type, spec.ext),
        contentType: spec.contentType,
      }
    }
  }

  // 多文件导出场景：明文 ZIP，不是备份容器（不能用来恢复账本）
  const files = await buildBackupFiles(includes, range)
  const zipBuffer = await createBackupZip(files)
  logger.info({ action: 'finish', includes, range, durationMs: Date.now() - start }, 'readable export finished')
  return {
    buffer: zipBuffer,
    filename: generateReadableExportFilename(),
    contentType: 'application/zip'
  }
}

// ─── 导出预览条数（与导出内容同源） ───

function parseCsvRows(csv: string): Array<Record<string, string>> {
  const result = Papa.parse<Record<string, string>>(stripBom(csv), {
    header: true,
    skipEmptyLines: true,
  })
  return result.data
}

function countTreeNodes(nodes: unknown): number {
  if (!Array.isArray(nodes)) return 0
  return nodes.reduce<number>((sum, node) =>
    sum + 1 + countTreeNodes((node as { children?: unknown }).children), 0)
}

function countArray(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}

/**
 * 导出预览：直接跑导出函数再数行/节点，避免预览与落地文件各算一套口径。
 * 只统计条数，不落盘、不返回文件内容。
 */
export async function previewExport(
  includes: DataType[],
  range: DataDateRange = {}
): Promise<ExportPreview> {
  const counts: ExportCounts = {
    transactions: 0,
    accounts: 0,
    accountCategories: 0,
    transactionCategories: 0,
    investmentAssetClasses: 0,
    budgets: 0,
    investmentSnapshots: 0,
    investmentItems: 0,
  }

  let dateFrom: string | null = null
  let dateTo: string | null = null
  if (includes.includes('transactions')) {
    const rows = parseCsvRows(await exportTransactionsCSV(range))
    counts.transactions = rows.length
    for (const row of rows) {
      // 期间跨度取交易实际发生的本地日历日，与导出内容同源。
      const day = row['时间'].slice(0, 10)
      if (day && (!dateFrom || day < dateFrom)) dateFrom = day
      if (day && (!dateTo || day > dateTo)) dateTo = day
    }
  }
  if (includes.includes('config')) {
    const config = JSON.parse(await exportConfig()) as { data?: Record<string, unknown> }
    const data = config.data ?? {}
    counts.accounts = countArray(data.accounts)
    counts.accountCategories = countTreeNodes(data.accountCategories)
    counts.transactionCategories = countTreeNodes(data.transactionCategories)
    counts.investmentAssetClasses = countArray(data.investmentAssetClasses)
  }
  if (includes.includes('budgets')) {
    const budgets = JSON.parse(await exportBudgets()) as { data?: Record<string, unknown> }
    counts.budgets = countArray(budgets.data?.budgets)
  }
  if (includes.includes('snapshots')) {
    const rows = parseCsvRows(await exportInvestmentSnapshotsCSV())
    counts.investmentSnapshots = new Set(
      rows.map((row) => `${row['账户名称']}|${row['快照日期']}`),
    ).size
    counts.investmentItems = rows.filter((row) => row['资产类别']).length
  }

  return { counts, dateFrom, dateTo }
}
