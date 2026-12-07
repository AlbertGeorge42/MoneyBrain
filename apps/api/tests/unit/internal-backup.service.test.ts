import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

// 数据库目录用假路径隔离：内部备份跟着数据库走，不能真的写进 prisma 目录
let fakeDbDir: string
vi.mock('../../src/prisma.js', () => ({
  prisma: {
    $queryRawUnsafe: vi.fn(async () => [{ file: `${fakeDbDir.replaceAll('\\', '/')}/dev.db` }]),
    $disconnect: vi.fn(),
  },
}))

vi.mock('../../src/services/export/index.js', () => ({
  exportFullBackup: vi.fn(async () => Buffer.from('fake-container-content')),
}))

const { exportFullBackup } = await import('../../src/services/export/index.js')
const {
  evaluateBackupPlan,
  runInternalBackupOnce,
  createPreClearBackup,
  BACKUP_INTERVAL_HOURS,
  BACKUP_KEEP_COUNT,
} = await import('../../src/services/internal-backup.service.js')

const MIN = 60_000
const at = (y: number, m: number, d: number, h: number, minute: number) =>
  new Date(y, m - 1, d, h, minute, 0, 0)

const state = (options: {
  now: Date
  lastRunMinutesAgo?: number | null
  lastAttemptMinutesAgo?: number | null
  busy?: boolean
}) => ({
  now: options.now,
  lastRunAt:
    options.lastRunMinutesAgo === null || options.lastRunMinutesAgo === undefined
      ? null
      : new Date(options.now.getTime() - options.lastRunMinutesAgo * MIN).toISOString(),
  lastAttemptAt:
    options.lastAttemptMinutesAgo === null || options.lastAttemptMinutesAgo === undefined
      ? null
      : new Date(options.now.getTime() - options.lastAttemptMinutesAgo * MIN).toISOString(),
  lastRunError: null,
  busy: options.busy ?? false,
})

describe('内部备份调度（固定 24 小时策略，不向用户提供配置）', () => {
  const now = at(2026, 11, 2, 12, 0)

  it('固定间隔 24 小时、保留 7 份', () => {
    expect(BACKUP_INTERVAL_HOURS).toBe(24)
    expect(BACKUP_KEEP_COUNT).toBe(7)
  })

  it('未到期不跑；到期且空闲就跑', () => {
    expect(evaluateBackupPlan(state({ now, lastRunMinutesAgo: 23 * 60 }))).toEqual({
      action: 'wait',
      reason: 'not-due',
    })
    expect(evaluateBackupPlan(state({ now, lastRunMinutesAgo: 25 * 60 }))).toEqual({
      action: 'run',
      reason: 'due',
    })
  })

  it('首次运行视为到期', () => {
    expect(evaluateBackupPlan(state({ now, lastRunMinutesAgo: null }))).toEqual({
      action: 'run',
      reason: 'due',
    })
  })

  it('长任务占用中一律等待，锁释放后下一轮补跑', () => {
    expect(evaluateBackupPlan(state({ now, lastRunMinutesAgo: 72 * 60, busy: true }))).toEqual({
      action: 'wait',
      reason: 'busy',
    })
    expect(evaluateBackupPlan(state({ now, lastRunMinutesAgo: 72 * 60, busy: false }))).toEqual({
      action: 'run',
      reason: 'due',
    })
  })

  it('失败后退避 10 分钟，期满恢复', () => {
    expect(
      evaluateBackupPlan(state({ now, lastRunMinutesAgo: 25 * 60, lastAttemptMinutesAgo: 5 })),
    ).toEqual({ action: 'wait', reason: 'backoff' })
    expect(
      evaluateBackupPlan(state({ now, lastRunMinutesAgo: 25 * 60, lastAttemptMinutesAgo: 11 })),
    ).toEqual({ action: 'run', reason: 'due' })
  })
})

describe('内部备份落盘（目录与状态由数据库位置决定）', () => {
  let backupDir: string
  let statePath: string

  beforeEach(() => {
    fakeDbDir = mkdtempSync(join(tmpdir(), 'mb-internal-backup-'))
    backupDir = join(fakeDbDir, 'auto-backups')
    statePath = join(fakeDbDir, 'backup-state.json')
    mkdirSync(backupDir, { recursive: true })
    vi.mocked(exportFullBackup).mockClear().mockResolvedValue(Buffer.from('fake-container-content'))
  })

  afterEach(() => {
    rmSync(fakeDbDir, { recursive: true, force: true })
  })

  it('按日期落盘、最多保留 7 份，旧明文 .zip 一起计入清理', async () => {
    for (let i = 1; i <= 7; i++) {
      writeFileSync(join(backupDir, `moneybrain-backup-2026-01-0${i}.zip`), Buffer.from('old'))
    }

    const result = await runInternalBackupOnce({ directory: backupDir, statePath })
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

    expect(existsSync(result.file)).toBe(true)
    expect(basename(result.file)).toBe(`moneybrain-backup-${today}.mbx`)
    const files = readdirSync(backupDir).sort()
    expect(files).toHaveLength(7)
    expect(files).not.toContain('moneybrain-backup-2026-01-01.zip')
    expect(files).toContain(`moneybrain-backup-${today}.mbx`)

    const recorded = JSON.parse(readFileSync(statePath, 'utf-8'))
    expect(recorded.lastRunAt).toBeTruthy()
    expect(recorded.lastRunError).toBeNull()
  })

  it('清空前备份用独立文件名，不覆盖当天定时备份', async () => {
    const daily = await runInternalBackupOnce({ directory: backupDir, statePath })
    const preClear = await createPreClearBackup({ directory: backupDir, statePath })

    expect(existsSync(daily.file)).toBe(true)
    expect(basename(preClear.file)).toMatch(/^moneybrain-before-clear-\d+\.mbx$/)
    expect(existsSync(preClear.file)).toBe(true)
    expect(readdirSync(backupDir)).toHaveLength(2)
  })

  it('写容器失败时记录错误并抛出，不留半个备份文件', async () => {
    vi.mocked(exportFullBackup).mockRejectedValueOnce(new Error('encrypt failed'))

    await expect(runInternalBackupOnce({ directory: backupDir, statePath })).rejects.toThrow(
      'encrypt failed',
    )
    expect(readdirSync(backupDir)).toEqual([])
    const recorded = JSON.parse(readFileSync(statePath, 'utf-8'))
    expect(recorded.lastRunError).toBe('encrypt failed')
  })
})
