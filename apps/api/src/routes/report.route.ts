import { Router } from 'express'
import {
  asyncHandler,
  parseAsOfQuery,
  parseBooleanQuery,
  parseProjectionGranularity,
  parseProjectionWindowQuery,
  success,
  validateRequest,
  validateDateQuery,
  validateDateRange,
} from '../common/index.js'
import { generateBalanceSheet } from '../services/report/balance-sheet.service.js'
import { generateIncomeExpense } from '../services/report/income-expense.service.js'
import { generateIncomeExpenseProjection } from '../services/report/income-expense-projection.service.js'
import { generateCashFlow } from '../services/report/cash-flow.service.js'
import { generateInvestmentAnalysis } from '../services/report/investment-analysis.service.js'
import { getCashFlowProjection } from '../services/projection.service.js'

const router = Router()

router.get('/balance-sheet', validateRequest(validateDateQuery), asyncHandler(async (req, res) => {
  const result = await generateBalanceSheet(String(req.query.date))
  return success(res, result)
}))

router.get('/income-expense', validateRequest(validateDateRange), asyncHandler(async (req, res) => {
  const includePredictions = req.query.includePredictions === 'true'
  const includeExcluded = req.query.includeExcluded === 'true'
  // granularity 可选：带上了才在同一次请求里附带走势分桶，避免前端逐桶再请求。
  const granularity = req.query.granularity === undefined
    ? undefined
    : parseProjectionGranularity(req.query.granularity)
  const result = await generateIncomeExpense(
    String(req.query.startDate),
    String(req.query.endDate),
    includePredictions,
    includeExcluded,
    granularity,
  )
  return success(res, result)
}))

router.get('/income-expense-projection', asyncHandler(async (req, res) => {
  const asOf = parseAsOfQuery(req.query.asOf)
  const window = parseProjectionWindowQuery(req.query, asOf)
  const includeExcluded = parseBooleanQuery(req.query.includeExcluded, 'includeExcluded', false)
  const result = await generateIncomeExpenseProjection({ asOf, ...window, includeExcluded })
  return success(res, result)
}))

router.get('/cash-flow', validateRequest(validateDateRange), asyncHandler(async (req, res) => {
  const includePredictions = req.query.includePredictions === 'true'
  const result = await generateCashFlow(String(req.query.startDate), String(req.query.endDate), includePredictions)
  return success(res, result)
}))

router.get('/investment-analysis', validateRequest(validateDateRange), asyncHandler(async (req, res) => {
  const result = await generateInvestmentAnalysis(String(req.query.startDate), String(req.query.endDate))
  return success(res, result)
}))

router.get('/cash-flow-projection', asyncHandler(async (req, res) => {
  const asOf = parseAsOfQuery(req.query.asOf)
  const window = parseProjectionWindowQuery(req.query, asOf)
  const includePlanned = parseBooleanQuery(req.query.includePlanned, 'includePlanned', true)
  const includeCommitted = parseBooleanQuery(req.query.includeCommitted, 'includeCommitted', true)
  const result = await getCashFlowProjection({ asOf, ...window, includePlanned, includeCommitted })
  return success(res, result)
}))

export default router
