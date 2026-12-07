/**
 * 内部备份：软件自己管理，不向用户暴露开关、目录、间隔与保留份数。
 *
 * 策略固定：数据库同级 auto-backups/，每 24 小时一次，保留最近 7 份，
 * 写的是加密容器（与同步共用同一份容器实现）。清空交易 / 账本前额外
 * 写一份 before-clear 容器，写失败就中止清空。
 * 运行状态记在 backup-state.json，只记录时间，不承载任何可配置策略。
 */
import { existsSync, mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatDateLocal, resolveDbDirectory, rootLogger } from '../common/index.js'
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
/** 调度评估周期。 */
const TICK_INTERVAL_MS = 30_000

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

// ===== 执行 =====

/** 本服务产生的备份：新格式 .mbx；历史明文 .zip 一起计入，避免旧文件永远不清理。 */
function isBackupFile(name: string): boolean {
  return name.startsWith('moneybrain-') && (name.endsWith('.mbx') || name.endsWith('.zip'))
}

/** 只保留最近 keepCount 份（含刚写的那份）。 */
function pruneOldBackups(directory: string, keepFilename: string): void {
  const files = readdirSync(directory).filter(isBackupFile).sort()
  const excess = files.length - BACKUP_KEEP_COUNT
  for (let i = 0; i < excess; i++) {
    if (files[i] === keepFilename) continue
    rmSync(join(directory, files[i]))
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

// ===== 调度循环 =====

let ticker: ReturnType<typeof setInterval> | null = null
let running = false

async function tick(): Promise<void> {
  if (running) return
  const statePath = await resolveStatePath()
  const state = readState(statePath)
  const decision = evaluateBackupPlan({
    now: new Date(),
    lastRunAt: state.lastRunAt,
    lastAttemptAt: state.lastAttemptAt,
    busy: isLongTaskBusy(),
  })
  if (decision.action === 'wait') return

  running = true
  try {
    // 与导入 / 导出 / 回滚 / 清空共用长任务锁，避免并发读库写同一份容器。
    await runExclusiveLongTask(() => runInternalBackupOnce({ statePath }))
  } catch (error) {
    // runInternalBackupOnce 已把失败写进状态文件，这里只记调度日志。
    logger.error({ err: error }, 'internal backup attempt failed')
  } finally {
    running = false
  }
}

/** 应用启动时挂起评估循环；测试环境不启动真实定时器。 */
export function setupInternalBackupScheduler(): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return
  if (ticker) clearInterval(ticker)
  ticker = setInterval(() => { void tick() }, TICK_INTERVAL_MS)
}
