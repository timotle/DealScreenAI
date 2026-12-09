// Offline tests for the n8n Code nodes. Usage: node n8n/test/run.mjs
import fs from 'fs'
import assert from 'assert/strict'
const src = f => fs.readFileSync(new URL('../code/' + f, import.meta.url), 'utf8')
function runNode(file, input, { nodes = {}, staticData = {} } = {}) {
  const fn = new Function('$input', '$getWorkflowStaticData', '$', `return (function(){${src(file)}\n})()`)
  return fn({ first: () => input }, () => staticData, name => ({ first: () => nodes[name] }))
}
const sg = JSON.parse(fs.readFileSync(new URL('./stonegate-pages.json', import.meta.url)))
let pass = 0; const t = (name, f) => { f(); pass++; console.log('ok -', name) }

t('check: text mode accepted', () => {
  const [r] = runNode('check.js', { json: { body: sg } }, { staticData: {} })
  assert.equal(r.json.ok, true); assert.equal(r.json.mode, 'text'); assert.equal(r.json.numpages, 3)
})
t('check: nothing sent -> 400', () => {
  const [r] = runNode('check.js', { json: { body: {} } }, { staticData: {} })
  assert.equal(r.json.status, 400)
})

const prep = runNode('chat-prepare.js', { json: { body: { question: 'What is the trailing NOI?', pages: sg.pages, fileName: sg.fileName } } }, { staticData: {} })[0].json
t('chat-prepare builds a request with numbered lines', () => {
  assert.equal(prep.ok, true)
  assert.match(prep.request.input[1].content, /\[L\d+ p2\] NOI/)
  assert.equal(prep.request.text.format.name, 'om_answer')
})
const noiLine = prep.lines.find(l => /^NOI/.test(l.text))
const fin = (answer) => runNode('chat-finalize.js', { json: { output_text: JSON.stringify(answer), usage: { input_tokens: 900, output_tokens: 80 } } }, { nodes: { 'Prepare chat': { json: prep } } })[0].json
t('chat-finalize keeps a correct citation', () => {
  const r = fin({ found: true, answer: 'Trailing 12-month NOI is $1,170,000.', citations: [{ line: noiLine.id, quote: '$1,170,000' }] })
  assert.equal(r.status, 'Verified'); assert.equal(r.citations[0].page, 2)
})
t('chat-finalize flags a number the citations do not support', () => {
  const r = fin({ found: true, answer: 'Trailing NOI is $1,170,000 and the cap rate is 7.2%.', citations: [{ line: noiLine.id, quote: 'NOI' }] })
  assert.equal(r.status, 'Partly verified'); assert.deepEqual(r.unverifiedNumbers, [7.2])
})
t('chat-finalize rejects invented quotes', () => {
  const r = fin({ found: true, answer: 'NOI is $2,000,000.', citations: [{ line: noiLine.id, quote: '$2,000,000' }] })
  assert.equal(r.status, 'Unverified'); assert.equal(r.rejectedCitations.length, 1)
})
t('chat-finalize passes through not-in-OM answers', () => {
  const r = fin({ found: false, answer: 'The OM does not state the roof age.', citations: [] })
  assert.equal(r.status, 'Not in OM')
})

const store = {}
const pipe = body => runNode('pipeline.js', { json: { body } }, { staticData: store })[0].json
t('pipeline: save, update, list, delete', () => {
  assert.equal(pipe({ action: 'list', teamCode: 'bad' }).status, 400)
  const s = pipe({ action: 'save', teamCode: 'team-cbre-1', savedBy: 'Timo', deal: { property: { name: 'Stonegate Commons', location: 'Madison, WI' }, recommendation: 'Consider', coreMetrics: [{ id: 'noi', label: 'NOI', value: '$1,170,000', sourceType: 'Explicit', raw: 1170000 }], risks: [{ title: 'x', severity: 'High' }] } })
  assert.equal(s.deals.length, 1)
  const id = s.deals[0].id
  const u = pipe({ action: 'update', teamCode: 'team-cbre-1', id, stage: 'Diligence', note: 'Ask broker for T12' })
  assert.equal(u.deals[0].stage, 'Diligence'); assert.equal(u.deals[0].notes.length, 1)
  assert.equal(pipe({ action: 'list', teamCode: 'other-team' }).deals.length, 0)
  assert.equal(pipe({ action: 'delete', teamCode: 'team-cbre-1', id }).deals.length, 0)
})
console.log(`${pass} passed`)
