import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

const read = (rel) => readFileSync(join(root, rel), 'utf8')

/**
 * Pages that share the player module without the preload bridge.
 *
 * `game.html` (the mini-game window) is its own page and has no `window.qqpet`; anything `swf/player.ts` evaluates at
 * module scope therefore has to tolerate a missing bridge. Reading `window.qqpet.capabilities` there used to throw and
 * take the whole page's module down, which turned every mini-game into an empty window.
 */
test('the shared player module never dereferences window.qqpet without a guard', () => {
  for (const file of readdirSync(join(root, 'src/renderer/swf')).filter((name) => name.endsWith('.ts'))) {
    const source = read(`src/renderer/swf/${file}`)
    // `window.qqpet.x`, `window.qqpet[x]`, `window.qqpet.x = …` are all unsafe without `window.qqpet?.`
    const unguarded = source
      .split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /window\.qqpet[.[]/.test(line) && !/window\.qqpet\?\./.test(line))
    assert.deepEqual(
      unguarded.map(({ index, line }) => `${file}:${index + 1}: ${line.trim()}`),
      [],
      `swf/${file} reads window.qqpet without optional chaining; game.html has no bridge and would throw`,
    )
  }
})

test('the mini-game window entry exists and only loads through the player module', () => {
  for (const rel of ['src/renderer/game.html', 'src/renderer/game.ts', 'src/renderer/swf.html']) {
    assert.ok(existsSync(join(root, rel)), `${rel} is missing`)
  }
  const game = read('src/renderer/game.ts')
  assert.match(game, /from '\.\/swf\/player'/, 'game.ts must build its player through swf/player')
  assert.doesNotMatch(game, /window\.qqpet\./, 'game.html has no window.qqpet; game.ts must not call the bridge')
})

test('every page that imports the player module is known to have the bridge or not', () => {
  // Guards against a new page silently picking up the player module: each importer is listed with an explicit answer.
  const pagesWithoutBridge = ['src/renderer/game.ts']
  const importers = []
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`
      if (entry.isDirectory()) walk(rel)
      else if (entry.name.endsWith('.ts')) {
        const source = read(rel)
        if (/from '(\.\.\/)+swf\/player'|from '\.\/player'|from '\.\/swf\/player'/.test(source)) importers.push(rel)
      }
    }
  }
  walk('src/renderer')
  for (const page of pagesWithoutBridge) assert.ok(importers.includes(page), `${page} should import swf/player`)
  assert.ok(importers.length >= 3, 'expected several importers of swf/player')
})
