/**
 * 长任务串行队列：导入 / 导出 / 回滚 / 内部备份共用一把锁。
 *
 * 这些秒级大事务若互相抢库级写锁，只靠 busy_timeout 兜底会超时失败；
 * 排队后到者等前序完成再开写。用户写入（毫秒级）不进此队列。
 */
let longTaskCount = 0
let longTaskTail: Promise<unknown> = Promise.resolve()

/** 供内部备份判断空闲窗口；只反映正在执行的长任务，不含排队等待的任务。 */
export function isLongTaskBusy(): boolean {
  return longTaskCount > 0
}

export async function runExclusiveLongTask<T>(task: () => Promise<T>): Promise<T> {
  longTaskCount++
  const run = longTaskTail.then(task, task)
  // 失败不阻塞后续长任务
  longTaskTail = run.then(
    () => undefined,
    () => undefined,
  )
  try {
    return await run
  } finally {
    longTaskCount--
  }
}
