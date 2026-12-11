import { Router, type Request } from 'express'
import { asyncHandler, parseOptionalDataDateRange, success, validateRequest, ValidationError } from '../common/index.js'
import { requireClearConfirm } from '../common/validators.js'
import { CLEAR_CONFIRM, ROLLBACK_CONFIRM } from '../../../../packages/contracts/constants.js'
import multer from 'multer'
import { clearAllData, clearTransactionsOnly } from '../services/clear-data.service.js'
import { exportCustomBackup, previewExport } from '../services/export/index.js'
import {
  ALL_DATA_TYPES,
  type DataType,
  detectFileType,
  detectFileIncludes,
} from '../services/backup.service.js'
import {
  importBackup,
  importBackupWithRollback,
  previewImport,
  resolveOverwriteScope,
} from '../services/import/smart-import.service.js'
import { normalizeBackupInput } from '../services/sync/container.service.js'
import { listImportBatches, rollbackImportBatch } from '../services/import-batch.service.js'
import {
  listSnapshotPoints,
  restoreSnapshot,
  deleteSnapshot,
} from '../services/rollback.service.js'
import {
  createPreClearBackup,
  createManualBackup,
  listBackups,
  readBackup,
} from '../services/internal-backup.service.js'
import { runExclusiveLongTask } from '../services/long-task.js'

const router = Router()

const upload = multer({ storage: multer.memoryStorage() })

function isDataType(value: unknown): value is DataType {
  return typeof value === 'string' && ALL_DATA_TYPES.some((type) => type === value)
}

/** 解析导出范围；预览与正式导出共用，避免两条路径各自校验。 */
function parseExportIncludes(value: unknown): DataType[] {
  if (!Array.isArray(value) || !value.every(isDataType)) {
    throw new ValidationError('includes 缺失或包含不支持的数据类型')
  }
  return value
}

/** 解析导入范围；未传时表示按文件声明全量导入。 */
function parseImportIncludes(value: unknown): DataType[] | undefined {
  if (value === undefined || value === '') return undefined

  let parsed: unknown = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new ValidationError('includes 格式错误')
    }
  }

  if (!Array.isArray(parsed) || !parsed.every(isDataType)) {
    throw new ValidationError('includes 包含不支持的数据类型')
  }
  return parsed
}

/** 上传校验：三个导入端点共用。 */
function validateFileUploaded(req: Request): void {
  if (!req.file) {
    throw new ValidationError('请上传文件')
  }
}

/** 导入模式校验：合法值为 merge / overwrite，缺省按 merge。 */
function parseImportMode(req: Request): 'merge' | 'overwrite' {
  const rawMode: unknown = req.body.mode
  if (rawMode !== undefined && rawMode !== 'merge' && rawMode !== 'overwrite') {
    throw new ValidationError('导入模式只支持 merge 或 overwrite')
  }
  return rawMode === 'overwrite' ? 'overwrite' : 'merge'
}

/**
 * 清空数据是不可逆操作：调用方必须带正确的确认值。
 * 浏览器弹窗只是第一道防线，服务端这一道才是保证。
 * 清空前由软件内部先写一份加密容器，失败则中止清空。
 */
router.delete('/all', validateRequest((req: Request) => {
  requireClearConfirm(req, CLEAR_CONFIRM.all)
}), asyncHandler(async (_req, res) => {
  await runExclusiveLongTask(async () => {
    await createPreClearBackup()
    await clearAllData()
  })
  return success(res, { message: '所有数据已清空' })
}))

router.delete('/transactions', validateRequest((req: Request) => {
  requireClearConfirm(req, CLEAR_CONFIRM.transactions)
}), asyncHandler(async (_req, res) => {
  await runExclusiveLongTask(async () => {
    await createPreClearBackup()
    await clearTransactionsOnly()
  })
  return success(res, { message: '交易数据已清空' })
}))

// 恢复码只做类型检查；格式与解密失败由容器服务统一报错
function parseRecoveryCode(raw: unknown): string | undefined {
  if (raw === undefined || raw === '') return undefined
  if (typeof raw !== 'string') throw new ValidationError('恢复码格式错误')
  return raw
}

// 文件内容识别（加密容器会先解密成 ZIP 再识别）
router.post('/detect-file', upload.single('file'), validateRequest(validateFileUploaded), asyncHandler(async (req, res) => {
  const input = await normalizeBackupInput(
    req.file!.buffer,
    req.file!.originalname,
    { recoveryCode: parseRecoveryCode(req.body?.recoveryCode) },
  )
  const fileType = detectFileType(input.filename)
  const includes = await detectFileIncludes(input.buffer, fileType)
  return success(res, { includes, encrypted: input.encrypted })
}))

// 导出预览：只读统计条数，与正式导出共用参数校验和内容生成逻辑
router.post('/export-preview', validateRequest((req: Request) => {
  parseExportIncludes(req.body.includes)
}), asyncHandler(async (req, res) => {
  const includes = parseExportIncludes(req.body.includes)
  const range = parseOptionalDataDateRange(req.body as Record<string, unknown>)
  const result = await runExclusiveLongTask(() => previewExport(includes, range))
  return success(res, result)
}))

// 自定义导出
router.post('/export-custom', validateRequest((req: Request) => {
  parseExportIncludes(req.body.includes)
}), asyncHandler(async (req, res) => {
  const includes = parseExportIncludes(req.body.includes)
  const range = parseOptionalDataDateRange(req.body as Record<string, unknown>)
  const result = await runExclusiveLongTask(() => exportCustomBackup(includes, range))
  res.setHeader('Content-Type', result.contentType)
  res.setHeader('Content-Disposition', `attachment; filename=${result.filename}`)
  res.send(result.buffer)
}))

// 智能导入（支持 ZIP、CSV、XLSX、JSON）
router.post('/import-backup', upload.single('file'), validateRequest(validateFileUploaded), asyncHandler(async (req, res) => {
  const mode = parseImportMode(req)
  const includes = parseImportIncludes(req.body.includes)
  const options = { recoveryCode: parseRecoveryCode(req.body.recoveryCode) }
  const dateRange = parseOptionalDataDateRange(req.body as Record<string, unknown>)

  // 覆盖导入会先清空数据，先留回滚点再执行——出错还有退路。
  // 长任务：导入进行中不让内部备份抢 IO
  if (mode === 'overwrite') {
    const { result, rollbackPointId } = await runExclusiveLongTask(() =>
      importBackupWithRollback(req.file!.buffer, req.file!.originalname, includes, options, dateRange)
    )
    return success(res, { ...result, rollbackPointId })
  }

  const result = await runExclusiveLongTask(() =>
    importBackup(req.file!.buffer, req.file!.originalname, mode, includes, options, dateRange)
  )
  return success(res, result)
}))

// 导入预览：跑一遍真实导入再回滚，让用户先看到数字。
// 与正式导入走同一个 runImport，数字必然一致。
router.post('/import-preview', upload.single('file'), validateRequest(validateFileUploaded), asyncHandler(async (req, res) => {
  const mode = parseImportMode(req)
  const includes = parseImportIncludes(req.body.includes)
  const options = { recoveryCode: parseRecoveryCode(req.body.recoveryCode) }
  const dateRange = parseOptionalDataDateRange(req.body as Record<string, unknown>)

  const result = await runExclusiveLongTask(() =>
    previewImport(req.file!.buffer, req.file!.originalname, mode, includes, options, dateRange)
  )
  const willOverwrite = mode === 'overwrite'
    ? await resolveOverwriteScope(req.file!.buffer, req.file!.originalname, includes, options)
    : []
  return success(res, { result, willOverwrite })
}))

// ─── 近期备份（展示 / 手动备份 / 恢复） ───

/** 当前保留的备份列表（新→旧），供设置页展示。 */
router.get('/backups', asyncHandler(async (_req, res) => {
  return success(res, await listBackups())
}))

/** 手动备份：与定时/清空前备份共用同一套加密容器与保留策略。 */
router.post('/backups', asyncHandler(async (_req, res) => {
  const info = await runExclusiveLongTask(() => createManualBackup())
  return success(res, info)
}))

/**
 * 从指定备份恢复：用备份内容覆盖当前账本，不可逆，必须带确认值。
 * 复用覆盖导入的回滚点机制，恢复前先留一份快照。
 */
router.post('/backups/:filename/restore', validateRequest((req: Request) => {
  requireClearConfirm(req, ROLLBACK_CONFIRM.backup)
}), asyncHandler(async (req, res) => {
  const filename = req.params.filename
  if (!filename) throw new ValidationError('缺少备份文件名')
  const result = await runExclusiveLongTask(async () => {
    const buffer = await readBackup(filename)
    return importBackupWithRollback(buffer, filename)
  })
  return success(res, result)
}))

// 回滚点列表
router.get('/rollback-points', asyncHandler(async (_req, res) => {
  const points = await listSnapshotPoints()
  return success(res, points)
}))

// ─── 导入批次（按 importId 精确回滚）───

/** 最近的导入批次：设置页展示「这批导入了多少笔」与可撤销批次。 */
router.get('/import-batches', asyncHandler(async (req, res) => {
  const rawLimit = Number(req.query.limit ?? 10)
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50) : 10
  const batches = await listImportBatches(limit)
  return success(res, batches)
}))

/**
 * 撤销一次导入：只删该批新建的行，导入前已有的数据不动。
 * 不可逆，按破坏性接口的规矩要求带确认值。
 */
router.post('/import-batches/:id/rollback', validateRequest((req: Request) => {
  requireClearConfirm(req, ROLLBACK_CONFIRM.import)
}), asyncHandler(async (req, res) => {
  const id = req.params.id
  if (!id) {
    throw new ValidationError('缺少导入批次 ID')
  }
  const result = await runExclusiveLongTask(() => rollbackImportBatch(id))
  return success(res, result)
}))

// 回滚到指定回滚点：会用快照覆盖当前数据，不可逆，必须带确认值。
router.post('/rollback-points/:id/restore', validateRequest((req: Request) => {
  requireClearConfirm(req, ROLLBACK_CONFIRM.restore)
}), asyncHandler(async (req, res) => {
  const id = req.params.id
  if (!id) {
    throw new ValidationError('缺少回滚点 ID')
  }
  const result = await runExclusiveLongTask(() => restoreSnapshot(id))
  return success(res, result)
}))

// 删除回滚点
router.delete('/rollback-points/:id', asyncHandler(async (req, res) => {
  const id = req.params.id
  if (!id) {
    throw new ValidationError('缺少回滚点 ID')
  }
  await deleteSnapshot(id)
  return success(res, { message: '回滚点已删除' })
}))

export default router
