import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clampShopIndex, evaluateFry, sortFriesForShop } from '../../src/shared/pond-shop.ts'

const root = join(import.meta.dirname, '../..')
const fries = JSON.parse(readFileSync(join(root, 'src/renderer/pet/data/fries.json'), 'utf8'))

describe('Pond horizontal swipe fish shop logic', () => {
  it('evaluates VIP and level lock reasons accurately', () => {
    const eel = fries.find((f) => f.name === '鳝鱼') // flag=1, level=3
    assert.ok(eel)
    const lowNonVip = evaluateFry(eel, 1, false)
    assert.equal(lowNonVip.unlocked, false)
    assert.deepEqual(lowNonVip.reasons, ['粉钻专属', '需 Lv.3'])

    const highNonVip = evaluateFry(eel, 10, false)
    assert.equal(highNonVip.unlocked, false)
    assert.deepEqual(highNonVip.reasons, ['粉钻专属'])

    const highVip = evaluateFry(eel, 10, true)
    assert.equal(highVip.unlocked, true)
    assert.deepEqual(highVip.reasons, [])
    assert.equal(highVip.growHours, 4)
    assert.equal(highVip.totalSellYb, eel.sell_price * eel.quantity)
  })

  it('sorts unlocked fries ahead of locked ones in ascending level order', () => {
    const sorted = sortFriesForShop(fries, 10, false)
    assert.equal(sorted.length, fries.length)
    const firstLocked = sorted.findIndex((f) => !f.unlocked)
    assert.ok(firstLocked > 0, 'level 10 pet should have unlocked fries first')
    for (let i = 0; i < firstLocked; i++) {
      assert.equal(sorted[i].unlocked, true)
      if (i > 0) assert.ok(sorted[i].level >= sorted[i - 1].level)
    }
    for (let i = firstLocked; i < sorted.length; i++) {
      assert.equal(sorted[i].unlocked, false)
    }
  })

  it('clamps horizontal scroll index cleanly within [0, count - visible]', () => {
    assert.equal(clampShopIndex(-5, 21, 3), 0)
    assert.equal(clampShopIndex(0, 21, 3), 0)
    assert.equal(clampShopIndex(10, 21, 3), 10)
    assert.equal(clampShopIndex(99, 21, 3), 18)
    assert.equal(clampShopIndex(3, 2, 3), 0)
  })
})
