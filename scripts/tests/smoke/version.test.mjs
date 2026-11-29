import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel) => readFileSync(join(root, rel), 'utf8')

/**
 * The version lives in four places that no build step ties together: package.json (which electron-builder and the
 * Android gradle script read), package-lock.json, the Harmony manifest, and the newest section of develop_record.md.
 * Bumping one and forgetting another ships a package that updates itself in a loop, so pin them to each other.
 */
test('every manifest carries the same version', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, `package.json version "${pkg.version}"`)
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, pkg.version, 'package-lock.json')
  assert.equal(lock.packages[''].version, pkg.version, 'package-lock.json root package entry')

  const harmony = JSON.parse(read('harmony/AppScope/app.json5'))
  assert.equal(harmony.app.versionName, pkg.version, 'harmony/AppScope/app.json5 versionName')
  // Android derives versionCode from the same string (build.gradle.kts folds the parts base 100): 0.8.4 -> 804.
  const [major, minor, patch] = pkg.version.split('.').map(Number)
  assert.equal(harmony.app.versionCode, major * 10000 + minor * 100 + patch, 'harmony/AppScope/app.json5 versionCode')
})

test('the newest develop_record section is the version being built', () => {
  const versions = [...read('develop_record.md').matchAll(/\[v(\d+\.\d+\.\d+)\]/g)].map(([, v]) => v)
  assert.ok(versions.length > 0, 'develop_record.md has no [vX.Y.Z] section')
  const pkg = JSON.parse(read('package.json')).version
  assert.equal(versions.at(-1), pkg, 'add the new version to develop_record.md before bumping package.json')
})
