import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'

// Use the real upload code, replacing only the remote client and browser APIs.
const source = readFileSync(new URL('../src/lib/curriculoStorage.ts', import.meta.url), 'utf8')
const js = stripTypeScriptTypes(source.replace("import { getSupabase } from '@/lib/supabaseClient'", "const getSupabase = () => globalThis.mockSupabase"))
const { assertResumeFile, prepareResumeFile, uploadCurriculo } = await import('data:text/javascript,' + encodeURIComponent(js))
const originals = { createImageBitmap: globalThis.createImageBitmap, document: globalThis.document }
const jpg = 'image/jpeg'
function setup(enc, t) {
  let calls = 0, decode = 0, closed = 0, uploaded
  globalThis.createImageBitmap = async () => {
    decode++
    return { width: 1440, height: 1800, close: () => { closed++ } }
  }
  globalThis.document = { createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(callback, type, quality) { calls++; assert.equal(type, jpg); callback(enc(calls, quality)) }
  }) }
  globalThis.mockSupabase = { storage: { from(bucket) {
    assert.equal(bucket, 'curriculos')
    return { async upload(path, file, options) { uploaded = { path, file, options }; return { error: null } },
      getPublicUrl(path) { return { data: { publicUrl: 'https://example.invalid/' + path } } } }
  } } }
  t.after(() => { Object.assign(globalThis, originals); delete globalThis.mockSupabase })
  return () => ({ calls, decode, closed, uploaded })
}
const img = (name, type) => new File(['fake input'], name, { type })
const blob = (size, type = jpg) => new Blob([new Uint8Array(size)], { type })
test('PNG, JPG and WebP inputs upload only compact JPEG', async t => {
  const state = setup(() => blob(100_000), t)
  for (const [name, type] of [['currículo! 2.png','image/png'], ['currículo.jpeg',jpg], ['currículo.webp','image/webp']]) {
    const result = await uploadCurriculo(img(name,type), 'test-job')
    const { path, file, options } = state().uploaded
    assert.match(path, /^test-job\/[a-f0-9-]+\.jpg$/)
    assert.equal(file.type, jpg)
    assert.equal(options.contentType, jpg)
    assert.match(result.nome, /\.jpg$/)
    assert.equal(file.size, 100_000)
  }
  assert.equal(state().decode,3)
  assert.equal(state().closed,3)
})
test('PNG fallback bytes are never falsely labeled as JPEG', async t => {
  const state = setup(() => blob(500,'image/png'),t)
  await assert.rejects(prepareResumeFile(img('cv.png','image/png')), /converter/)
  assert.equal(state().calls,12)
  assert.equal(state().closed,1)
})
test('bounded attempts return best JPEG below hard limit or reject over limit', async t => {
  let size = 300_000
  const state = setup(() => blob(size--),t)
  const result = await prepareResumeFile(img('cv.jpg',jpg))
  assert.equal(result.size,299_989)
  assert.equal(state().calls,12)
  size = 500_000
  await assert.rejects(prepareResumeFile(img('cv.jpg',jpg)),/pesada/)
  assert.equal(state().calls,24)
})
test('invalid and empty formats rejected before conversion', () => {
  assert.throws(() => assertResumeFile(img('cv.pdf','application/pdf')),/foto/)
  assert.throws(() => assertResumeFile(img('cv.pdf.jpg','application/pdf')),/foto/)
  assert.throws(() => assertResumeFile(new File([],'cv.png',{type:'image/png'})),/vazia/)
})
