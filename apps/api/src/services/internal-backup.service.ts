/**
 * 内部备份：软件自己管理，不向用户暴露开关、目录、间隔与保留份数。
 *
 * 策略固定：数据库同级 auto-backups/，每 24 小时一次，保留最近 7 份，
 * 写的是加密容器（与同步共用同一份容器实现）。清空交易 / 账本前额外
 * 写一份 before-clear 容器，写失败就中止清空。
 * 运行状态记在 backup-state.json，只记录时间，不承载任何可配置策略。
 */
import { existsSync, mkdirSync, readdirSync, rmSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { formatDateLocal, resolveDbDirectory, rootLogger, ValidationError } from '../common/index.js'
import { exportFullBackup } from './export/index.js'
import { isLongTaskBusy, runExclusiveLongTask } from './long-task.js'

const logger = rootLogger.child({ module: 'internal-backup' })

export const BACKUP_INTERVAL_HOURS = 24
export const BACKUP_KEEP_COUNT = 7

const BACKUP_SUBDIRECTORY = 'auto-backups'
const STATE_FILENAME = 'backup-state.json'
const MS_PER_HOUR = 60 * 60_000
/** 失败后退避，避免同一窗口反复重试刷日志。 */
const ATTEMPT_BACKOFF_MS = 10 * 60_000
/** 到期时长任务占用时的低频重试间隔。 */
const BUSY_RETRY_MS = 60_000

interface BackupState {
  lastRunAt: string | null
  lastAttemptAt: string | null
  lastRunError: string | null
}

const EMPTY_STATE: BackupState = { lastRunAt: null, lastAttemptAt: null, lastRunError: null }

async function resolveStatePath(): Promise<string> {
  return join(await resolveDbDirectory(), STATE_FILENAME)
}

async function backupDirectory(): Promise<string> {
  return join(await resolveDbDirectory(), BACKUP_SUBDIRECTORY)
}

function readState(statePath?: string): BackupState {
  if (!statePath || !existsSync(statePath)) return { ...EMPTY_STATE }
  try {
    const raw = JSON.parse(readFileSync(statePath, 'utf-8')) as Partial<BackupState>
    return {
      lastRunAt: typeof raw.lastRunAt === 'string' ? raw.lastRunAt : null,
      lastAttemptAt: typeof raw.lastAttemptAt === 'string' ? raw.lastAttemptAt : null,
      lastRunError: typeof raw.lastRunError === 'string' ? raw.lastRunError : null,
    }
  } catch {
    logger.warn('internal backup state unreadable, using empty state')
    return { ...EMPTY_STATE }
  }
}

function writeState(state: BackupState, statePath: string): void {
  writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf-8')
}

// ===== 调度判定（纯函数，可单测） =====

export interface BackupScheduleState {
  now: Date
  lastRunAt: string | null
  lastAttemptAt: string | null
  busy: boolean
}

export type BackupDecision =
  | { action: 'run'; reason: 'due' }
  | { action: 'wait'; reason: 'not-due' | 'busy' | 'backoff' }

/**
 * 1. 距上次成功不足 24 小时 → 等；
 * 2. 长任务锁被占用 → 等（严格互斥，锁释放后下一轮自动补跑）；
 * 3. 上次尝试失败未过退避期 → 等；
 * 4. 其余（到期且空闲）→ 执行。首次运行视为到期。
 */
export function evaluateBackupPlan(state: BackupScheduleState): BackupDecision {
  const lastRunMs = state.lastRunAt ? new Date(state.lastRunAt).getTime() : 0
  if (state.lastRunAt && state.now.getTime() < lastRunMs + BACKUP_INTERVAL_HOURS * MS_PER_HOUR) {
    return { action: 'wait', reason: 'not-due' }
  }
  if (state.busy) {
    return { action: 'wait', reason: 'busy' }
  }
  if (
    state.lastAttemptAt &&
    state.now.getTime() < new Date(state.lastAttemptAt).getTime() + ATTEMPT_BACKOFF_MS
  ) {
    return { action: 'wait', reason: 'backoff' }
  }
  return { action: 'run', reason: 'due' }
}

/** 从给定时间算到某个窗口结束还剩多少毫秒；时间无效按立即处理。 */
function remainingMs(now: Date, timestamp: string | null, windowMs: number): number {
  if (!timestamp) return 0
  const time = new Date(timestamp).getTime()
  if (!Number.isFinite(time)) return 0
  return Math.max(0, time + windowMs - now.getTime())
}

/**
 * 距下次调度评估还有多久。
 *
 * 只挂一次性定时器：正常等到下次到期；忙时低频重试；失败按退避窗口重试。
 * 不轮询，因此不会每 30 秒唤醒一次。
 */
export function backupCheckDelay(state: BackupScheduleState): number {
  const decision = evaluateBackupPlan(state)
  if (decision.action === 'run') return 0
  switch (decision.reason) {
    case 'not-due':
      return remainingMs(state.now, state.lastRunAt, BACKUP_INTERVAL_HOURS * MS_PER_HOUR)
    case 'backoff':
      return remainingMs(state.now, state.lastAttemptAt, ATTEMPT_BACKOFF_MS)
    case 'busy':
      return BUSY_RETRY_MS
  }
}

// ===== 执行 =====

/** 本服务产生的备份：新格式 .mbx；历史明文 .zip 一起计入，避免旧文件永远不清理。 */
function isBackupFile(name: string): boolean {
  return name.startsWith('moneybrain-') && (name.endsWith('.mbx') || name.endsWith('.zip'))
}

/** 备份在 UI 上的来源分类，由文件名前缀直接推导，不额外落元数据文件。 */
export type BackupKind = 'scheduled' | 'before-clear' | 'manual'

export interface BackupFileInfo {
  filename: string
  kind: BackupKind
  /** 文件落盘时间（ISO 字符串）。 */
  createdAt: string
  sizeBytes: number
}

interface BackupFileStat extends BackupFileInfo {
  mtimeMs: number
}

function backupKind(filename: string): BackupKind {
  if (filename.startsWith('moneybrain-before-clear-')) return 'before-clear'
  if (filename.startsWith('moneybrain-manual-')) return 'manual'
  return 'scheduled'
}

/** 读取目录内的备份并按落盘时间排序（新→旧），供展示与清理共用。 */
function readBackupStats(directory: string): BackupFileStat[] {
  return readdirSync(directory)
    .filter(isBackupFile)
    .map((filename) => {
      const stat = statSync(join(directory, filename))
      return {
        filename,
        kind: backupKind(filename),
        createdAt: stat.mtime.toISOString(),
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
      }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.filename.localeCompare(a.filename))
}

/** 列出当前保留的备份（新→旧），供设置页展示；目录不存在返回空。 */
export async function listBackups(): Promise<BackupFileInfo[]> {
  const directory = await backupDirectory()
  if (!existsSync(directory)) return []
  return readBackupStats(directory).map((item) => ({
    filename: item.filename,
    kind: item.kind,
    createdAt: item.createdAt,
    sizeBytes: item.sizeBytes,
  }))
}

/**
 * 读取指定备份的文件内容（恢复用）。
 * 文件名必须是纯文件名且在备份目录内，防止路径穿越读到任意文件。
 */
export async function readBackup(filename: string): Promise<Buffer> {
  if (!filename || filename !== basename(filename) || !isBackupFile(filename)) {
    throw new ValidationError('备份文件名不合法')
  }
  const directory = await backupDirectory()
  const target = join(directory, filename)
  if (!existsSync(target)) throw new ValidationError('备份不存在')
  return readFileSync(target)
}

/** 按落盘时间保留最近 BACKUP_KEEP_COUNT 份，刚写的那份永不淘汰。 */
function pruneOldBackups(directory: string, keepFilename: string): void {
  const files = readBackupStats(directory)
  const excess = files.length - BACKUP_KEEP_COUNT
  if (excess <= 0) return

  // files 新→旧；先固定保留本次写入文件，再从剩余文件里按旧→新删除。
  const candidates = files.filter((item) => item.filename !== keepFilename)
  let removed = 0
  for (let i = candidates.length - 1; i >= 0 && removed < excess; i--) {
    rmSync(join(directory, candidates[i]!.filename))
    removed++
  }
}

/**
 * 写一份加密容器到内部目录；options 仅供测试隔离路径，
 * 正常运行目录与运行状态都由数据库位置决定。
 */
export async function runInternalBackupOnce(
  options: { directory?: string; statePath?: string; filename?: string } = {},
): Promise<{ file: string }> {
  const directory = options.directory ?? (await backupDirectory())
  const statePath = options.statePath ?? (await resolveStatePath())
  const filename = options.filename ?? `moneybrain-backup-${formatDateLocal(new Date())}.mbx`
  const target = join(directory, filename)
  const attemptedAt = new Date().toISOString()
  const current = readState(statePath)

  mkdirSync(directory, { recursive: true })
  try {
    const buffer = await exportFullBackup()
    writeFileSync(target, buffer)
  } catch (error) {
    writeState(
      { ...current, lastAttemptAt: attemptedAt, lastRunError: error instanceof Error ? error.message : String(error) },
      statePath,
    )
    throw error
  }

  pruneOldBackups(directory, filename)
  writeState({ lastRunAt: attemptedAt, lastAttemptAt: attemptedAt, lastRunError: null }, statePath)
  logger.info({ action: 'run', file: target }, 'internal backup created')
  return { file: target }
}

/** 清空前的保险副本；文件名独立，不与当天定时备份互相覆盖。options 供测试隔离。 */
export async function createPreClearBackup(
  options: { directory?: string; statePath?: string } = {},
): Promise<{ file: string }> {
  return runInternalBackupOnce({
    ...options,
    filename: `moneybrain-before-clear-${Date.now()}.mbx`,
  })
}

/** 用户手动触发的备份；文件名带时间戳，不与当天定时备份互相覆盖。 */
export async function createManualBackup(): Promise<BackupFileInfo> {
  const { file } = await runInternalBackupOnce({
    filename: `moneybrain-manual-${Date.now()}.mbx`,
  })
  return listBackups().then((backups) =>
    backups.find((item) => item.filename === basename(file))!
  )
}

// ===== 一次性调度 =====

let ticker: ReturnType<typeof setTimeout> | null = null
let running = false

/** 评估一次并按结果挂下一次定时器；重复调用会替换旧定时器。 */
async function scheduleNextBackupCheck(): Promise<void> {
  if (ticker) {
    clearTimeout(ticker)
    ticker = null
  }
  const statePath = await resolveStatePath()
  const state = readState(statePath)
  const delay = backupCheckDelay({
    now: new Date(),
    lastRunAt: state.lastRunAt,
    lastAttemptAt: state.lastAttemptAt,
    busy: isLongTaskBusy(),
  })
  ticker = setTimeout(() => {
    ticker = null
    void runBackupCheck()
  }, delay)
}

async function runBackupCheck(): Promise<void> {
  if (running) return
  running = true
  try {
    const statePath = await resolveStatePath()
    const state = readState(statePath)
    const decision = evaluateBackupPlan({
      now: new Date(),
      lastRunAt: state.lastRunAt,
      lastAttemptAt: state.lastAttemptAt,
      busy: isLongTaskBusy(),
    })
    if (decision.action === 'wait') {
      await scheduleNextBackupCheck()
      return
    }
    // 与导入 / 导出 / 回滚 / 清空共用长任务锁，避免并发读库写同一份容器。
    await runExclusiveLongTask(() => runInternalBackupOnce({ statePath }))
  } catch (error) {
    // runInternalBackupOnce 已把失败写进状态文件，这里只记调度日志。
    logger.error({ err: error }, 'internal backup attempt failed')
  } finally {
    running = false
    if (!ticker) await scheduleNextBackupCheck()
  }
}

/**
 * 应用启动时立即评估一次，之后只按下一到期时间挂一次性定时器；
 * 测试环境不启动真实定时器。
 */
export function setupInternalBackupScheduler(): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return
  void runBackupCheck()
}
