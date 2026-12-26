// Offline tests for the n8n Code nodes. Usage: node n8n/test/run.mjs
import fs from 'fs'
import assert from 'assert/strict'
import { runNode as run, loadCases, prepare, finalize, evaluate, shown } from '../eval/harness.mjs'
const runNode = (file, input, options) => [{ json: run(file, input, options) }]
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
t('pipeline: the same deal is stored once, whoever sends it', () => {
  const deal = { property: { name: 'Stonegate Commons' }, meta: { fileName: 'stonegate.pdf' } }
  assert.equal(pipe({ action: 'save', teamCode: 'dup-team', deal }).status, 200)
  const again = pipe({ action: 'save', teamCode: 'dup-team', deal: { property: { name: 'STONEGATE commons' }, meta: { fileName: 'Stonegate.pdf' } } })
  assert.equal(again.status, 409); assert.match(again.error, /already in this pipeline/)
  assert.equal(pipe({ action: 'list', teamCode: 'dup-team' }).deals.length, 1)
})
t('pipeline: team codes that are JavaScript built-ins work like any other', () => {
  for (const teamCode of ['constructor', '__proto__', 'toString']) {
    assert.deepEqual(pipe({ action: 'list', teamCode }).deals, [])
    assert.equal(pipe({ action: 'save', teamCode, deal: { property: { name: teamCode } } }).deals.length, 1)
    assert.equal(pipe({ action: 'list', teamCode }).deals[0].property.name, teamCode)
  }
  assert.equal({}.deals, undefined)
})
t('pipeline: opening unused codes does not use up team slots', () => {
  const data = {}
  for (let i = 0; i < 150; i++) run('pipeline.js', { json: { body: { action: 'list', teamCode: `probe-${i}` } } }, { staticData: data })
  assert.equal(Object.keys(data.teams).length, 0)
})
t('check: a rejected upload does not use up the daily limit', () => {
  const data = {}
  runNode('check.js', { json: { body: {} } }, { staticData: data })
  assert.equal(data.runs, 0)
  runNode('check.js', { json: { body: sg } }, { staticData: data })
  assert.equal(data.runs, 1)
})
t('check: scanned page numbers are passed on, and bad ones are dropped', () => {
  const [r] = runNode('check.js', { json: { body: { ...sg, ocrPages: [2, 9, 'x'] } } }, { staticData: {} })
  assert.deepEqual(r.json.ocrPages, [2])
})
t('chat-finalize: a year that is close is still wrong', () => {
  const built = prep.lines.find(l => /Year Built/.test(l.text))
  const r = fin({ found: true, answer: 'It was built in 2010.', citations: [{ line: built.id, quote: 'Year Built: 2007' }] })
  assert.equal(r.status, 'Partly verified'); assert.deepEqual(r.unverifiedNumbers, [2010])
})
t('chat-finalize: rounding in the answer is fine, to the precision it prints', () => {
  const r = fin({ found: true, answer: 'Trailing NOI is about $1.17 million.', citations: [{ line: noiLine.id, quote: 'NOI' }] })
  assert.equal(r.status, 'Verified')
})

// ---------- Verification of the analysis ----------
const cases = Object.fromEntries(loadCases().map(c => [c.name, c]))
const report = (name, change = a => a, prepChange = p => p) => { const c = cases[name]; return finalize(c, prepChange(prepare(c)), change(structuredClone(c.answer))) }
t('verification benchmark: every correct answer kept, every wrong answer caught', () => {
  const { correct, attacks } = evaluate(loadCases())
  assert.deepEqual(correct.filter(x => !x.ok), []); assert.deepEqual(attacks.filter(x => !x.caught), [])
  console.log(`     ${correct.length} correct answers kept, ${attacks.length} wrong answers caught`)
})
t('checks: contradictions inside the OM are reported with both pages', () => {
  const r = report('harbor-point')
  const c = r.checks.find(x => x.id === 'repeat-occupancy')
  assert.equal(c.status, 'Conflict'); assert.deepEqual(c.evidence.map(e => e.page), [1, 3])
  assert.equal(r.coreMetrics.find(m => m.id === 'occupancy').confidence, 'Low')
})
t('checks: a cap rate based on pro forma NOI is called out', () => {
  const c = report('harbor-point').checks.find(x => x.id === 'capRate')
  assert.equal(c.status, 'Review'); assert.match(c.detail, /pro forma NOI.*trailing NOI it is 5%/)
})
t('checks: a stated ratio that matches nothing is a conflict', () => {
  const c = structuredClone(cases['harbor-point'])
  c.pages[0] = c.pages[0].replace('Going-In Cap Rate: 5.60%', 'Going-In Cap Rate: 7.10%')
  c.answer.fields.find(f => f.id === 'capRate').value = 7.1
  const r = finalize(c, prepare(c), c.answer)
  assert.equal(r.checks[0].status, 'Conflict')
  assert.equal(r.coreMetrics.find(m => m.id === 'capRate').confidence, 'Low')
})
t('checks: an operating statement that does not add up is a conflict', () => {
  const c = structuredClone(cases['stonegate-commons'])
  c.pages = c.pages.map(p => p.replace('$910,000 ', '$810,000 '))
  const k = finalize(c, prepare(c), c.answer).checks.find(x => x.id === 'operatingStatement')
  assert.equal(k.status, 'Conflict'); assert.match(k.detail, /1,270,000.*1,170,000/)
})
t('confidence: numbers from scanned pages are never High', () => {
  const r = report('stonegate-commons', a => a, p => ({ ...p, ocrPages: [2] }))
  assert.equal(r.coreMetrics.find(m => m.id === 'noi').confidence, 'Medium')
  assert.equal(r.coreMetrics.find(m => m.id === 'capRate').confidence, 'Medium')
  assert.equal(r.coreMetrics.find(m => m.id === 'occupancy').confidence, 'High')
})
t('narrative: numbers in the summary that the OM does not print are listed', () => {
  const r = report('stonegate-commons', a => ({ ...a, executiveSummary: 'A 96-unit property built in 2007 with NOI of $1.17 million, a 6.5% cap rate and 12% rent upside.', risks: [{ title: 'Taxes', severity: 'Low', explanation: 'Taxes may rise $45,000 in Year 1.', find: 'Operating Expenses' }] }))
  assert.deepEqual(r.validation.narrative.unsupported, [{ section: 'Executive summary', text: '12%' }, { section: 'Risk: Taxes', text: '$45,000' }])
})
t('IRR: a gap in the cash flows is explained instead of calculated', () => {
  const r = report('stonegate-commons', a => ({ ...a, equityCashFlows: a.equityCashFlows.filter(c => c.year !== 2) }))
  const irr = r.coreMetrics.find(m => m.id === 'irr')
  assert.equal(irr.status, 'Not Found'); assert.match(irr.note, /gap/)
})
t('report records the prompt version', () => assert.match(report('cedar-junction').meta.promptVersion, /^\d{4}-\d\d-\d\d\.\d+$/))
t('an answer cut off by the token limit says so', () => {
  const r = run('finalize.js', { json: { status: 'incomplete', output: [] } }, { nodes: { 'Prepare excerpts': { json: prepare(cases['cedar-junction']) } } })
  assert.equal(r.status, 502); assert.match(r.error, /cut off/)
})
console.log(`${pass} passed`)
