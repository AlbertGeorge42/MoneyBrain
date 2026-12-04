/**
 * 分类身份色与账户圆点的稳定取色。
 *
 * 颜色只由实体身份决定：身份键做 FNV-1a 哈希取首选槽位，再在同一张图内
 * 按身份字典序做一次线性探查消解碰撞。金额排名与数组下标不参与取色，
 * 因此同一实体在排序变化、跨页面时保持同一颜色。
 *
 * 色板来自 theme-tokens.ts 的 16 色 palette token，不在组件里写死色值：
 * - PALETTE_COLORS：分类身份色（设置页图标 / 列表 / 图表填充 / Legend / 账户圆点）。
 *
 * 统一口径：收支 / 资产负债分类的身份色 = 该分类根 id 经 stableSlotMap 分到的
 * palette 槽。设置页、图表、图例都按这一口径取同一个 token；不用图标 key
 * 决定颜色（换图标不应换色），也不按 name 取色（改名不应换色）。
 */

export const PALETTE_COLORS = [
  'var(--mb-color-palette-1)',
  'var(--mb-color-palette-2)',
  'var(--mb-color-palette-3)',
  'var(--mb-color-palette-4)',
  'var(--mb-color-palette-5)',
  'var(--mb-color-palette-6)',
  'var(--mb-color-palette-7)',
  'var(--mb-color-palette-8)',
  'var(--mb-color-palette-9)',
  'var(--mb-color-palette-10)',
  'var(--mb-color-palette-11)',
  'var(--mb-color-palette-12)',
  'var(--mb-color-palette-13)',
  'var(--mb-color-palette-14)',
  'var(--mb-color-palette-15)',
  'var(--mb-color-palette-16)',
] as const

/** 图表取色输入：纯 id 全集（自动 hash 分槽）或已解析槽位表（含用户显式色）。 */
export type CategoryColorUniverse = readonly string[] | ReadonlyMap<string, number>

/** 色板可读名：按色相从红到紫红排列，与 palette-1..16 一一对应；只用于 tooltip。 */
export const PALETTE_COLOR_LABELS = [
  '红', '朱红', '橙', '琥珀', '黄绿', '绿', '青绿', '青',
  '青蓝', '天蓝', '蓝', '靛蓝', '紫', '紫红', '灰', '石墨灰',
] as const

/**
 * 「其余 N 类」专用中性灰槽：优先 palette-16 石墨灰，被占用时退到 palette-15 灰。
 * 两槽都是 palette token 里的灰，绝不退回彩色槽——合并块靠斜纹与中性灰表达聚合语义。
 */
export const REST_SLOT = 15
export const REST_FALLBACK_SLOT = 14

/** FNV-1a 32 位；只用于稳定分槽，不追求密码学强度。 */
function hashOf(key: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * 身份键 → 色板槽位。同一张图内按「首选槽位 + 身份优先级 + 字典序」处理，
 * 碰撞时向后线性探查；槽位耗尽（实体数 > 色板数）时按次哈希回绕，
 * 不新增颜色。排序键全部来自身份，传入顺序（金额排名）不参与，
 * 所以乱序不改变结果；只有撞到同一首选槽的实体才可能被顺延。
 */
export function stableSlotMap(
  identities: readonly string[],
  slotCount: number,
): Map<string, number> {
  const keys = [...new Set(identities.filter((identity) => identity.length > 0))]
  const preferred = new Map(keys.map((key) => [key, hashOf(key) % slotCount]))
  // 次哈希只用于同槽时决定谁保留首选槽，避免用名称字典序偏好某些分类。
  const priority = new Map(keys.map((key) => [key, hashOf(`:${key}`)]))
  const ordered = [...keys].sort((left, right) => {
    const slotOfLeft = preferred.get(left) ?? 0
    const slotOfRight = preferred.get(right) ?? 0
    if (slotOfLeft !== slotOfRight) return slotOfLeft - slotOfRight
    const priorityOfLeft = priority.get(left) ?? 0
    const priorityOfRight = priority.get(right) ?? 0
    if (priorityOfLeft !== priorityOfRight) return priorityOfLeft - priorityOfRight
    return left < right ? -1 : left > right ? 1 : 0
  })

  const used = new Set<number>()
  const slots = new Map<string, number>()
  for (const key of ordered) {
    const start = preferred.get(key) ?? 0
    let slot = hashOf(`#${key}`) % slotCount
    for (let step = 0; step < slotCount; step += 1) {
      const candidate = (start + step) % slotCount
      if (!used.has(candidate)) {
        slot = candidate
        break
      }
    }
    used.add(slot)
    slots.set(key, slot)
  }
  return slots
}

/** 稳定的颜色映射：身份 → 色板 token。测试与图表都可复用。 */
export function stableColorMap(
  identities: readonly string[],
  palette: readonly string[],
): Map<string, string> {
  const slots = stableSlotMap(identities, palette.length)
  return new Map([...slots].map(([key, slot]) => [key, palette[slot]]))
}

/**
 * palette 身份色解析：显式 token 优先占槽，未指定的 id 按稳定 hash 分槽并避让已占槽。
 *
 * - explicitSlots：id → 用户选择的槽位（0-based）；只传有显式选择的 id。
 * - 自动 id 的基准槽仍由 stableSlotMap 给出（排序 / 金额不参与），
 *   若撞上显式槽则按身份优先级向后探查，保证同图不撞色；
 *   显式色之间允许重复（用户主动选择，系统不擅自改）。
 */
export function resolvePaletteSlots(
  identities: readonly string[],
  explicitSlots: ReadonlyMap<string, number>,
): Map<string, number> {
  const keys = [...new Set(identities.filter((key) => key.length > 0))]
  const baseline = stableSlotMap(keys, PALETTE_COLORS.length)
  const occupied = new Set([...explicitSlots.values()])
  const result = new Map<string, number>(explicitSlots)

  // 身份优先级：基准槽 → 次哈希 → id 字典序；与 stableSlotMap 同序，改变传入顺序不影响结果。
  const autoKeys = keys
    .filter((key) => !explicitSlots.has(key))
    .sort((left, right) => {
      const slotLeft = baseline.get(left) ?? 0
      const slotRight = baseline.get(right) ?? 0
      if (slotLeft !== slotRight) return slotLeft - slotRight
      const priorityLeft = hashOf(`:${left}`)
      const priorityRight = hashOf(`:${right}`)
      if (priorityLeft !== priorityRight) return priorityLeft - priorityRight
      return left < right ? -1 : left > right ? 1 : 0
    })

  for (const key of autoKeys) {
    const preferred = baseline.get(key) ?? 0
    let assigned = preferred
    for (let step = 0; step < PALETTE_COLORS.length; step += 1) {
      const candidate = (preferred + step) % PALETTE_COLORS.length
      if (!occupied.has(candidate)) {
        assigned = candidate
        break
      }
    }
    result.set(key, assigned)
    occupied.add(assigned)
  }
  return result
}

/** 类别身份色对应的图标 tone class 后缀（palette-1..palette-16）。 */
export function categoryTone(slot: number): string {
  return `palette-${slot + 1}`
}

/** 类别身份色的 CSS token 值。 */
export function categoryColorToken(slot: number): string {
  return PALETTE_COLORS[slot] ?? PALETTE_COLORS[0]
}
