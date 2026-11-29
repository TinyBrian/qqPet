import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const router = readFileSync(join(root, 'src/renderer/pet/router.ts'), 'utf8')

/** Pose names referenced by the router, e.g. `normal: { name: 'Stand' }` or `play/P` with start/end. */
const names = [...router.matchAll(/name:\s*'([^']+)'/g)].map((match) => match[1])
const unique = [...new Set(names)]

const actionRoot = join(root, 'resources/pet/Action')

/** Every action SWF as `Sex/Stage/folder/file.swf`, so a name can be matched against the tail of the path. */
function swfs(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) swfs(full, out)
    else if (/\.swf$/i.test(entry.name)) out.push(full.slice(actionRoot.length + 1).split('\\').join('/'))
  }
  return out
}

const library = swfs(actionRoot)

/**
 * A router name is either a file stem (`Hide_left1`, `Stand`) or a folder plus a stem (`play/P`, `upset/play/P`).
 * Numbered variants append digits, so the stem is matched as a prefix.
 */
function resolves(name) {
  const [folder, leaf] = name.includes('/') ? [name.slice(0, name.lastIndexOf('/')), name.slice(name.lastIndexOf('/') + 1)] : ['', name]
  return library.some((rel) => {
    const dir = rel.slice(0, rel.lastIndexOf('/'))
    const stem = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.swf$/i, '')
    const folderOk = folder === '' || dir === folder || dir.endsWith('/' + folder)
    return folderOk && (stem === leaf || stem.startsWith(leaf))
  })
}

/**
 * Every action the router can play must exist in pet/Action. A rename or a dropped asset otherwise turns into a pet
 * that quietly stops reacting: the player fails and the machine retries a pose that can never load.
 */
test('every action name in the router resolves to an SWF on disk', () => {
  assert.ok(unique.length > 10, 'router should reference many action names')
  assert.ok(library.length > 400, `expected the action library, found ${library.length} files`)
  const missing = unique.filter((name) => !resolves(name))
  assert.deepEqual(missing, [], 'router actions with no matching SWF under resources/pet/Action')
})

test('the pet stages the app ships still exist', () => {
  for (const stage of ['Egg', 'Kid', 'Adult']) {
    for (const sex of ['GG', 'MM']) {
      const dir = join(actionRoot, sex, stage)
      assert.ok(existsSync(dir) && readdirSync(dir).length > 0, `${sex}/${stage} has no action assets`)
    }
  }
})

test('router.ts keeps its numbered-variant convention readable to the engine', () => {
  // `{ name: 'Hide_left', start: 1, end: 1 }` produces Hide_left1.swf; keep at least one such entry so the convention
  // cannot disappear unnoticed.
  assert.match(router, /start:\s*\d+[\s\S]{0,40}?end:\s*\d+/, 'expected a numbered variant (start/end) somewhere')
})
