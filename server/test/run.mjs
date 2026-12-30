// Offline tests for the server. No n8n, no OpenAI. Usage: node server/test/run.mjs
import assert from 'assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'
import { createApp, storeFromEnv } from '../app.mjs'
import { memoryStore, fileStore, redisStore } from '../stores.mjs'
import { loadCases, prepare, finalize, runNode, lineOf } from '../../n8n/eval/harness.mjs'

let pass = 0
const t = async (name, f) => { await f(); pass++; console.log('ok -', name) }
const quiet = async f => { const old = console.error; console.error = () => {}; try { return await f() } finally { console.error = old } }
const post = async (app, name, body, headers = { 'content-type': 'application/json' }) => {
  const res = await app(new Request('https://x.test/webhook/' + name, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }))
  return { status: res.status, headers: res.headers, json: await res.json() }
}
const make = (callModel, store = memoryStore()) => createApp({ store, callModel, hasKey: () => true })
const never = () => { throw new Error('The model must not be called') }
const cases = loadCases()
const EMPTY = { risks: [], opportunities: [], executiveSummary: '', investmentThesis: '', recommendation: 'Consider', recommendationRationale: '', diligenceQuestions: [] }
const upload = c => ({ fileName: c.name + '.pdf', pages: c.pages })
const scripted = c => {
  const prep = prepare(c)
  const cite = ({ find, page, line, ...rest }) => ({ ...rest, line: lineOf(prep, { find, page, line }) })
  const out = { ...EMPTY, ...c.answer }
  for (const k of ['fields', 'equityCashFlows', 'risks', 'opportunities']) out[k] = (out[k] || []).map(cite)
  return { prep, response: { output_text: JSON.stringify(out), model: 'scripted' } }
}
const timeless = r => { const { processedAt, durationMs, ...meta } = r.meta; return { ...r, meta } }

await t(`analysis: all ${cases.length} benchmark memos give the same report as the n8n code`, async () => {
  for (const c of cases) {
    const { prep, response } = scripted(c)
    let sent
    const got = await post(make(async r => { sent = r; return response }), 'dealscreen-analyze', upload(c))
    assert.equal(got.status, 200)
    assert.deepEqual(JSON.parse(sent.body), prep.request)
    assert.equal(sent.url, 'https://api.openai.com/v1/responses')
    assert.deepEqual(timeless(got.json), JSON.parse(JSON.stringify(timeless(finalize(c, prep, c.answer)))), c.name)
  }
})
await t('chat: same answer as the n8n code', async () => {
  const { pages } = JSON.parse(fs.readFileSync(new URL('../../n8n/test/stonegate-pages.json', import.meta.url)))
  const question = 'What is the trailing NOI?'
  const prep = runNode('chat-prepare.js', { json: { body: { question, pages } } })
  const line = prep.lines.find(l => /^NOI/.test(l.text)).id
  const model = { output_text: JSON.stringify({ found: true, answer: 'Trailing NOI is $1,170,000.', citations: [{ line, quote: '$1,170,000' }] }) }
  const got = await post(make(async () => model), 'dealscreen-chat', { question, pages })
  assert.equal(got.status, 200)
  assert.equal(got.json.status, 'Verified')
  const want = runNode('chat-finalize.js', { json: model }, { nodes: { 'Prepare chat': { json: prep } } })
  assert.deepEqual(got.json.citations, JSON.parse(JSON.stringify(want.citations)))
})
await t('errors: a bad request never reaches the model', async () => {
  const app = make(never)
  assert.equal((await post(app, 'dealscreen-analyze', {})).status, 400)
  assert.equal((await post(app, 'dealscreen-analyze', '{')).status, 400)
  assert.equal((await post(app, 'dealscreen-analyze', 'null')).status, 400)
  assert.equal((await post(app, 'dealscreen-chat', { question: '', pages: ['x'] })).status, 400)
  assert.equal((await post(app, 'dealscreen-analyze', 'x', { 'content-type': 'application/pdf' })).status, 415)
  assert.equal((await post(app, 'constructor', {})).status, 404)
  assert.equal((await app(new Request('https://x.test/webhook/dealscreen-chat'))).status, 405)
})
await t('errors: model failures are reported without their details', () => quiet(async () => {
  const fail = status => make(async () => { throw Object.assign(new Error('sk-secret'), { status }) })
  for (const [status, want] of [[429, 429], [401, 502], [500, 502], [undefined, 502]]) {
    const got = await post(fail(status), 'dealscreen-analyze', upload(cases[0]))
    assert.equal(got.status, want)
    assert.doesNotMatch(JSON.stringify(got.json), /sk-secret|401/)
  }
}))
await t('set-up: nothing runs without a store, or without a key', async () => {
  assert.equal((await post(createApp({ store: null, callModel: never, hasKey: () => true }), 'dealscreen-analyze', upload(cases[0]))).status, 503)
  const noKey = createApp({ store: memoryStore(), callModel: never, hasKey: () => false })
  assert.equal((await post(noKey, 'dealscreen-chat', {})).status, 503)
  assert.equal((await post(noKey, 'dealscreen-pipeline', { action: 'list', teamCode: 'team-one' })).status, 200)
  assert.equal(storeFromEnv({}), null)
  assert.ok(storeFromEnv({ KV_REST_API_URL: 'https://x.test', KV_REST_API_TOKEN: 't' }))
})
await t('status: says what is missing, without calling the model', async () => {
  const ask = async options => (await createApp({ store: memoryStore(), callModel: never, hasKey: () => true, keyWorks: async () => true, ...options })(new Request('https://x.test/webhook/status'))).json()
  assert.deepEqual(await ask({}), { ok: true, storage: true, key: true })
  assert.deepEqual(await ask({ store: null }), { ok: false, storage: false, key: true })
  assert.deepEqual(await ask({ hasKey: () => false }), { ok: false, storage: true, key: false })
  assert.deepEqual(await ask({ keyWorks: async () => { throw new Error('no network') } }), { ok: false, storage: true, key: false })
})
await t('limits: the 51st analysis of the day is refused, also when they arrive together', async () => {
  let calls = 0
  const { response } = scripted(cases[0])
  const app = make(async () => { calls++; return response })
  const all = []
  for (let i = 0; i < 11; i++) all.push(...await Promise.all(Array.from({ length: 5 }, () => post(app, 'dealscreen-analyze', upload(cases[0])))))
  assert.equal(calls, 50)
  assert.equal(all.filter(r => r.status === 429).length, 5)
})
await t('pipeline: deals saved at the same moment are all kept', async () => {
  const app = make(never)
  const save = n => post(app, 'dealscreen-pipeline', { action: 'save', teamCode: 'team-one', deal: { property: { name: 'Deal ' + n } } })
  const got = await Promise.all([1, 2, 3, 4, 5, 6].map(save))
  assert.deepEqual(got.map(r => r.status), Array(6).fill(200))
  assert.equal((await post(app, 'dealscreen-pipeline', { action: 'list', teamCode: 'team-one' })).json.deals.length, 6)
})
await t('store: the file survives a restart', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ds-')), 'data.json')
  await post(make(never, fileStore(file)), 'dealscreen-pipeline', { action: 'save', teamCode: 'team-one', deal: { property: { name: 'Kept' } } })
  const again = await post(make(never, fileStore(file)), 'dealscreen-pipeline', { action: 'list', teamCode: 'team-one' })
  assert.equal(again.json.deals[0].property.name, 'Kept')
})
await t('store: Redis commands compare before they write', async () => {
  // A stand-in for Upstash that knows GET and this one script.
  const data = new Map(), seen = []
  const server = http.createServer(async (req, res) => {
    let s = ''; for await (const c of req) s += c
    const [cmd, ...a] = JSON.parse(s); seen.push(req.headers.authorization)
    let result
    if (cmd === 'GET') result = data.get(a[0]) ?? null
    else { const [, , key, before, after] = a; result = (data.get(key) ?? '') === before ? (data.set(key, after), 1) : 0 }
    res.end(JSON.stringify({ result }))
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const store = redisStore(`http://127.0.0.1:${server.address().port}`, 'token')
  assert.equal(await store.get('k'), null)
  assert.equal(await store.replace('k', null, 'a'), true)
  assert.equal(await store.replace('k', null, 'b'), false)
  assert.equal(await store.replace('k', 'a', 'b'), true)
  assert.equal(await store.get('k'), 'b')
  assert.ok(seen.every(h => h === 'Bearer token'))
  server.close()
})
await t('browsers: other sites may call it', async () => {
  const res = await make(never)(new Request('https://x.test/webhook/dealscreen-chat', { method: 'OPTIONS' }))
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('access-control-allow-origin'), '*')
  assert.equal((await post(make(never), 'dealscreen-chat', {})).headers.get('access-control-allow-origin'), '*')
})
console.log(`\n${pass} passed`)
