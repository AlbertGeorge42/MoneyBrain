import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/services/budget.service.js', () => ({
  generatePredictions: vi.fn(),
}))

import { generatePredictions } from '../../src/services/budget.service.js'
import { getPredictionsIfFuture } from '../../src/services/report/prediction-source.js'

describe('getPredictionsIfFuture - 当天不显示预测值', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 30, 10, 0, 0))
    vi.mocked(generatePredictions).mockReset()
    vi.mocked(generatePredictions).mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('结束日为今天时不展开任何预算点位', async () => {
    await expect(getPredictionsIfFuture('2026-11-30', true)).resolves.toEqual([])
    expect(generatePredictions).not.toHaveBeenCalled()
  })

  it('结束日在今天之前时不展开任何预算点位', async () => {
    await expect(getPredictionsIfFuture('2026-11-29', true)).resolves.toEqual([])
    expect(generatePredictions).not.toHaveBeenCalled()
  })

  it('关闭预测时不读取预算', async () => {
    await expect(getPredictionsIfFuture('2026-12-05', false)).resolves.toEqual([])
    expect(generatePredictions).not.toHaveBeenCalled()
  })

  it('结束日为明天时只展开明天', async () => {
    await getPredictionsIfFuture('2026-12-01', true)
    expect(generatePredictions).toHaveBeenCalledTimes(1)
    expect(generatePredictions).toHaveBeenCalledWith('2026-12-01', '2026-12-01')
  })

  it('跨日未来区间从今天次日起展开', async () => {
    await getPredictionsIfFuture('2026-12-05', true)
    expect(generatePredictions).toHaveBeenCalledWith('2026-12-01', '2026-12-05')
  })
})
