import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { inflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

/** Every SWF under resources, as repo-relative paths. */
function swfs(dir, out = []) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) swfs(rel, out)
    else if (/\.swf$/i.test(entry.name)) out.push(rel)
  }
  return out
}

const files = swfs('resources')

/** SWF header: signature, version, declared length, then the stage rectangle and the frame rate inside the body. */
function header(file) {
  const raw = readFileSync(file)
  const signature = raw.subarray(0, 3).toString('latin1')
  if (!['FWS', 'CWS', 'ZWS'].includes(signature)) return { signature, declared: null, stage: null }
  const declared = raw.readUInt32LE(4)
  if (signature === 'ZWS') return { signature, declared, stage: null }
  let body
  try {
    body = signature === 'CWS' ? inflateSync(raw.subarray(8)) : raw.subarray(8)
  } catch {
    return { signature, declared, stage: null, broken: true }
  }
  let bit = 0
  const bits = (n) => {
    let value = 0
    for (let i = 0; i < n; i++) {
      value = (value << 1) | ((body[bit >> 3] >> (7 - (bit & 7))) & 1)
      bit++
    }
    return value
  }
  const signed = (n) => {
    const value = bits(n)
    return value - (value >> (n - 1)) * (1 << n)
  }
  const size = bits(5)
  const xmin = signed(size)
  const xmax = signed(size)
  const ymin = signed(size)
  const ymax = signed(size)
  return { signature, declared, stage: { width: Math.round((xmax - xmin) / 20), height: Math.round((ymax - ymin) / 20) } }
}

test('every shipped SWF has a valid header', () => {
  assert.ok(files.length > 500, `expected the pet assets in this checkout, found ${files.length} SWFs`)
  const broken = []
  for (const rel of files) {
    const info = header(join(root, rel))
    if (info.broken) broken.push(`${rel}: body does not inflate`)
    else if (info.declared === null) broken.push(`${rel}: signature ${info.signature}`)
    else if (info.declared !== readFileSync(join(root, rel)).length && info.signature === 'FWS') {
      broken.push(`${rel}: declared ${info.declared} != ${readFileSync(join(root, rel)).length}`)
    }
  }
  assert.deepEqual(broken.slice(0, 20), [], 'SWFs with a broken header')
})

test('pet action stages stay 140x140, the size the layout math assumes', () => {
  const actions = files.filter((rel) => rel.startsWith('resources/pet/Action/'))
  assert.ok(actions.length > 400, `expected the action library, found ${actions.length}`)
  const wrong = []
  for (const rel of actions) {
    const { stage } = header(join(root, rel))
    if (stage && (stage.width !== 140 || stage.height !== 140)) wrong.push(`${rel}: ${stage.width}x${stage.height}`)
  }
  assert.deepEqual(wrong.slice(0, 20), [], 'action SWFs whose stage is not 140x140 (petSize/insets assume it)')
})

test('no resource is an unexpanded Git LFS pointer', () => {
  const pointers = []
  for (const rel of files) {
    const raw = readFileSync(join(root, rel))
    if (raw.length < 200 && raw.subarray(0, 40).toString('latin1').includes('https://git-lfs')) pointers.push(rel)
  }
  assert.deepEqual(pointers, [], 'LFS pointers in resources: run `git lfs pull` before building')
})
