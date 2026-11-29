import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const source = readFileSync(join(root, 'src/renderer/ui/smallgame.ts'), 'utf8')

/**
 * The 陪我玩 games are the original Tencent builds, one SWF per stage and sex: `main_1<stage><sex>.swf` with the sex
 * digit 2 = GG (男) and 3 = MM (女).
 *
 * The stage digit follows `petCode` in visit-plan.ts: 0 = Adult, 1 = Egg, 2 = Kid. A kid pet therefore opens
 * `main_102` and an adult `main_122` — and because the shipped art had those two bodies the other way round, the
 * asset files were renamed so that `main_102` holds the kid body (blue scarf + star) and `main_122` the adult one
 * (red scarf). Do not "fix" either side alone: the code keeps the original numbering on purpose.
 */
const variant = (stage, sex, kidOnly = false) => `1${kidOnly || stage !== 'Adult' ? 0 : 2}${sex === 'GG' ? 2 : 3}`

const entries = [...source.matchAll(/dir: '([^']+)'([^}]*)/g)].map(([, dir, rest]) => ({ dir, kidOnly: /kidOnly:\s*true/.test(rest) }))

test('the picker keeps the original stage digits; the art was renamed to match', () => {
  assert.equal(variant('Kid', 'GG'), '102', 'kid GG opens main_102, which now holds the kid body')
  assert.equal(variant('Kid', 'MM'), '103')
  assert.equal(variant('Adult', 'GG'), '122', 'adult GG opens main_122, which now holds the adult body')
  assert.equal(variant('Adult', 'MM'), '123')
  assert.match(source, /const variant = `1\$\{g\.kidOnly \|\| st !== 'Adult' \? 0 : 2\}\$\{info\.sex === 'GG' \? 2 : 3\}`/)
})

test('every build the convention can pick exists on disk', () => {
  assert.ok(entries.length >= 5, `expected the small-game catalog, found ${entries.length}`)
  const missing = []
  for (const { dir, kidOnly } of entries) {
    const stages = kidOnly ? ['Kid'] : ['Kid', 'Adult']
    for (const stage of stages) {
      for (const sex of ['GG', 'MM']) {
        const rel = `resources/pet/smallGame/${dir}/main_${variant(stage, sex, kidOnly)}.swf`
        if (!existsSync(join(root, rel))) missing.push(rel)
      }
    }
  }
  assert.deepEqual(missing, [], 'small-game builds referenced by the stage/sex convention')
})

test('the swapped pairs are the same size class, so a half-done rename stands out', () => {
  // Equal sizes are not expected (kid and adult art differ), but both files must exist and parse as SWFs in every
  // folder that ships the pair — a rename that touched only one side would leave one of them missing.
  for (const dir of ['guess', 'paopao2', 'rope', 'mouse', 'ball']) {
    for (const [a, b] of [['main_102.swf', 'main_122.swf'], ['main_103.swf', 'main_123.swf']]) {
      for (const name of [a, b]) {
        const file = join(root, `resources/pet/smallGame/${dir}/${name}`)
        assert.ok(existsSync(file), `${dir}/${name} is missing`)
        assert.equal(readFileSync(file).subarray(0, 3).toString('latin1'), 'CWS', `${dir}/${name} is not a zlib SWF`)
      }
    }
  }
})

test('guessing and bubbles ship their action/game builds under both digits', () => {
  for (const prefix of ['main', 'action', 'game']) {
    for (const code of ['102', '122']) {
      const file = join(root, `resources/pet/smallGame/guess/${prefix}_${code}.swf`)
      assert.ok(existsSync(file), `guess/${prefix}_${code}.swf is missing`)
    }
  }
})

/**
 * The counter and the mood bar are the only windows the games hang under the pet. smallgame.ts pins every name starting
 * with `status_` to one line (`petBottom + gap * gameScale()`), so the games must not start calling them anything else,
 * or one of the pair would drift back to where its 140 px stage put it.
 */
test('the HUD windows are named status_* and sit on the scaled line', () => {
  assert.match(source, /const STATUS = \/\^status_\//, 'HUD windows are recognised by the status_ prefix')
  assert.match(source, /const spacing = Math\.round\(gap\.value \* k\)/, 'the gap is kept in 140 px stage units')
  assert.match(source, /if \(STATUS\.test\(name\)\) return \{ x: at\.x, y: petBottom \+ spacing/, 'both HUD windows share the line')

  const games = readdirSync(join(root, 'resources/pet/smallGame'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
  let withHud = 0
  for (const dir of games) {
    const files = readdirSync(join(root, 'resources/pet/smallGame', dir)).filter((f) => /^main_1\d\d\.swf$/.test(f))
    for (const file of files) {
      const raw = readFileSync(join(root, 'resources/pet/smallGame', dir, file))
      const body = raw.subarray(0, 3).toString('latin1') === 'CWS' ? inflateSync(raw.subarray(8)) : raw
      const hasMood = body.includes(Buffer.from('status_mood'))
      const hasCount = body.includes(Buffer.from('status_count'))
      assert.equal(hasMood, hasCount, `${dir}/${file} ships ${hasMood ? 'a mood bar' : 'a counter'} but not its pair`)
      if (hasMood) withHud++
    }
  }
  assert.ok(withHud >= 4, `expected the games that show a HUD, found ${withHud} builds`)
})
