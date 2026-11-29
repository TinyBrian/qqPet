import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const games = JSON.parse(readFileSync(join(root, 'src/renderer/pet/data/games.json'), 'utf8'))

/**
 * The 活动 → 游戏 picker opens `pet/game/<dir>/<name>.swf` in its own window (ui/games.ts). A renamed or missing SWF
 * shows up as a blank window with no error the user can read, so assert the catalog against the files on disk.
 */
test('every catalogued mini-game has its SWF', () => {
  assert.ok(Array.isArray(games) && games.length > 0, 'games.json should describe at least one category')
  const missing = []
  for (const category of games) {
    assert.equal(typeof category.name, 'string', 'category needs a display name')
    assert.equal(typeof category.dir, 'string', 'category needs a directory under pet/game')
    assert.ok(Array.isArray(category.games) && category.games.length > 0, `${category.name} has no games`)
    for (const game of category.games) {
      const rel = `resources/pet/game/${category.dir}/${game}.swf`
      if (!existsSync(join(root, rel))) missing.push(rel)
    }
  }
  assert.deepEqual(missing, [], 'catalogued games whose SWF is absent')
})

test('the hunting ground and every other catalogued game is a real SWF, not a placeholder', () => {
  for (const category of games) {
    for (const game of category.games) {
      const file = join(root, `resources/pet/game/${category.dir}/${game}.swf`)
      if (!existsSync(file)) continue
      const head = readFileSync(file).subarray(0, 3).toString('latin1')
      assert.ok(['FWS', 'CWS', 'ZWS'].includes(head), `${category.dir}/${game}.swf is not an SWF (signature ${head})`)
    }
  }
})

test('the pet-window game picker still routes desktop games through the in-page player', () => {
  const source = readFileSync(join(root, 'src/renderer/ui/games.ts'), 'utf8')
  assert.match(source, /playSmallGame\(/, '陪我玩 entries use the in-page small-game windows')
  assert.match(source, /window\.qqpet\.openGame\(/, 'other categories open a dedicated window')
})
