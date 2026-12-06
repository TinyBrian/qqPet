// 池塘投放选择列表（横向滑动鱼苗商店）的纯逻辑：解锁判定、排序与分页钳制。

export interface FrySpec {
  fryid: number
  avator: number
  flag: number
  name: string
  level: number
  price_yb: number
  quantity: number
  interval: number
  sell_price: number
}

export interface FryView extends FrySpec {
  /** 是否可投放（满足等级与粉钻要求） */
  unlocked: boolean
  /** 不可投放原因列表（空数组表示可投放） */
  reasons: string[]
  /** 成熟所需小时数（两个生长阶段 = 2 * interval） */
  growHours: number
  /** 成熟后单条鱼苗的总收获元宝 */
  totalSellYb: number
}

export function evaluateFry(fry: FrySpec, petLevel: number, isVip: boolean): FryView {
  const reasons: string[] = []
  if (fry.flag === 1 && !isVip) reasons.push('粉钻专属')
  if (petLevel < fry.level) reasons.push(`需 Lv.${fry.level}`)
  return {
    ...fry,
    unlocked: reasons.length === 0,
    reasons,
    growHours: Math.round(((fry.interval * 2) / 3600) * 10) / 10,
    totalSellYb: fry.sell_price * fry.quantity,
  }
}

/**
 * 排序规则：当前可投放的鱼苗排在前面（按等级升序、同级普通在前），未解锁的排在后面（按等级升序）。
 */
export function sortFriesForShop(fries: readonly FrySpec[], petLevel: number, isVip: boolean): FryView[] {
  return fries
    .map((f) => evaluateFry(f, petLevel, isVip))
    .sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1
      if (a.level !== b.level) return a.level - b.level
      if (a.flag !== b.flag) return a.flag - b.flag
      return a.price_yb - b.price_yb
    })
}

/** 将滑动起始索引钳制在合法范围 `[0, max(0, count - visible)]` 内。 */
export function clampShopIndex(index: number, count: number, visible: number): number {
  const max = Math.max(0, count - visible)
  return Math.min(Math.max(Math.round(index), 0), max)
}
