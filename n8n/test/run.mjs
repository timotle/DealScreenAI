// Offline tests for the n8n Code nodes. Usage: node n8n/test/run.mjs
import fs from 'fs'
import assert from 'assert/strict'
import { fileURLToPath } from 'url'
import { realMemoTests } from './real-memo-tests.mjs'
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

const cases = Object.fromEntries(loadCases().map(c => [c.name, c]))
// The next six come from Codex's review tests on codex/reliability.
t('chat-finalize: a number in the question is not evidence', () => {
  const question = 'Is NOI $2,000,000?'
  const r = runNode('chat-finalize.js', { json: { output_text: JSON.stringify({ found: true, answer: 'NOI is $2,000,000.', citations: [{ line: noiLine.id, quote: 'NOI' }] }) } }, { nodes: { 'Prepare chat': { json: { ...prep, question } } } })[0].json
  assert.equal(r.status, 'Partly verified'); assert.deepEqual(r.unverifiedNumbers, [2000000])
})
t('chat-finalize: a malformed AI answer gives an error, not a crash', () => {
  assert.equal(fin({ found: true, answer: 'NOI', citations: 'none' }).status, 502)
  assert.equal(fin({ found: true, answer: 'NOI', citations: [null] }).status, 'Unverified')
})
t('chat-prepare: only text pages of a sensible size are accepted', () => {
  const ask = pages => runNode('chat-prepare.js', { json: { body: { question: 'NOI?', pages } } }, { staticData: {} })[0].json.status
  assert.equal(ask([{ a: 1 }]), 400); assert.equal(ask(['word '.repeat(620000)]), 413)
})
t('a very long line that is cut is reported as shortened text', () => {
  const pages = ['NOI ' + 'a'.repeat(600)]
  assert.equal(prepare({ name: 'long', pages }).truncated, true)
  assert.equal(runNode('chat-prepare.js', { json: { body: { question: 'What is NOI?', pages } } }, { staticData: {} })[0].json.truncated, true)
})
const oneLine = (text, fields) => { const c = { name: 'one', pages: ['A fictional asset created only for software testing. '.repeat(5) + '\n' + text] }; return finalize(c, prepare(c), { fields }) }
const NOI = (value, find) => ({ id: 'noi', value, find, period: 'Trailing / historical' })
const noiOf = r => r.coreMetrics.find(m => m.id === 'noi').raw
t('numbers: fragments and signs', () => {
  assert.equal(noiOf(oneLine('NOI $1,2345', [NOI(1234, 'NOI')])), null)
  assert.equal(noiOf(oneLine('NOI $1,170,000', [NOI(-1170000, 'NOI')])), null)
  assert.equal(noiOf(oneLine('NOI ($1.2M)', [NOI(-1200000, 'NOI')])), -1200000)
  for (const dash of ['-', '–']) assert.equal(noiOf(oneLine(`NOI ${dash} $1,170,000`, [NOI(1170000, 'NOI')])), 1170000)
})
t('an NOI of zero gives a cap rate and DSCR of zero, not a missing value', () => {
  const r = oneLine('Asking Price $18,000,000\nTrailing NOI $0\nAnnual Debt Service $780,000', [NOI(0, 'NOI'), { id: 'askingPrice', value: 18000000, find: 'Asking', period: 'Current' }, { id: 'annualDebtService', value: 780000, find: 'Annual Debt', period: 'Current' }])
  assert.deepEqual(r.coreMetrics.filter(m => ['capRate', 'dscr'].includes(m.id)).map(m => m.raw), [0, 0])
})
t('NOI columns: trailing and forecast values on one line are told apart (Codex\'s open P0)', () => {
  const c = cases['stonegate-commons'], p = prepare(c), row = p.lines.find(l => /1,170,000.*1,275,000/.test(l.text)).id
  const answer = (id, value, period) => finalize(c, p, { fields: [{ id, value, line: row, period }] })
  assert.equal(noiOf(answer('noi', 1275000, 'Trailing / historical')), null)
  assert.equal(noiOf(answer('noi', 1170000, 'Trailing / historical')), 1170000)
  assert.equal(shown(answer('projectedNoi', 1170000, 'Projected / pro forma'), 'projectedNoi'), undefined)
  assert.equal(shown(answer('projectedNoi', 1275000, 'Projected / pro forma'), 'projectedNoi'), 1275000)
})

realMemoTests(t)

t('a table row that is only an address does not stop the report', () => {
  const r = oneLine('Total Units: 40\n1200 Main Street | 40 | 95%\nTrailing NOI $300,000\nThe property is offered to qualified buyers. Tours are by appointment with the listing broker, who will confirm every detail before closing. Please do not contact the tenants.', [NOI(300000, 'NOI')])
  assert.equal(noiOf(r), 300000)
})

// ---------- Verification of the analysis ----------
const knownGaps = JSON.parse(fs.readFileSync(new URL('../eval/known-gaps.json', import.meta.url), 'utf8'))
const report = (name, change = a => a, prepChange = p => p) => { const c = cases[name]; return finalize(c, prepChange(prepare(c)), change(structuredClone(c.answer))) }
t('verification benchmark: only the known gaps are left', () => {
  const { correct, attacks } = evaluate([...loadCases(), ...loadCases(fileURLToPath(new URL('../eval/review-cases', import.meta.url)))])
  const lost = correct.filter(x => !x.ok).map(x => `${x.case}.${x.id}=${x.want}`), missed = attacks.filter(x => !x.caught).map(x => `${x.case}.${x.id}=${x.value}`)
  assert.deepEqual([...lost, ...missed].sort(), Object.keys(knownGaps).sort())
  console.log(`     ${correct.length - lost.length} of ${correct.length} correct answers kept, ${attacks.length - missed.length} of ${attacks.length} wrong answers caught`)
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
// ---------- Problems found in review, one line of OM text each ----------
const filler = 'This is a well maintained garden community near the river trail, offered by a private seller to qualified investors. '.repeat(2).trim()
const screen = (pages, fields, extra = {}) => { const c = { name: 'x', pages: [...[pages].flat(), filler] }; return finalize(c, prepare(c), { ...extra, fields: fields.map(([id, value, find]) => ({ id, value, find, period: 'Current' })) }) }
const value = (text, id, v, find) => shown(screen(text, [[id, v, find ?? text.split('\n').pop().slice(0, 12)]]), id)
t('period: a pro forma heading above a single column', () => {
  const page = 'Pro Forma Operating Statement\nNet Operating Income $1,825,000'
  assert.equal(value(page, 'noi', 1825000), undefined); assert.equal(value(page, 'projectedNoi', 1825000), 1825000)
  const years = 'Year 1 Year 2 Year 3\nPro Forma NOI 1,000,000 1,050,000 1,100,000'
  assert.equal(value(years, 'projectedNoi', 1100000), undefined); assert.equal(value(years, 'projectedNoi', 1000000), 1000000)
})
t('percentages: counts, dates and hold periods are not percentages', () => {
  assert.equal(value('Levered IRR (10-year hold): 15.2%', 'irr', 10), undefined); assert.equal(value('Levered IRR (10-year hold): 15.2%', 'irr', 15.2), 15.2)
  assert.equal(value('Occupied Units: 90', 'occupancy', 90), undefined)
  assert.equal(value('Occupancy (as of 9/30/2025): 95%', 'occupancy', 9), undefined); assert.equal(value('Occupancy (as of 9/30/2025): 95%', 'occupancy', 95), 95)
})
t('thousands: "12,000sf" does not switch the page to thousands', () => {
  const page = 'Retail area 12,000sf\nNOI (T-12): $800,000'
  assert.equal(value(page, 'noi', 800000), 800000); assert.equal(value(page, 'noi', 800000000), undefined)
})
t('changes and targets are not the metric', () => {
  for (const [text, id, v] of [['NOI upside of $300,000 through renovations', 'noi', 300000], ['Asking price reduced $2,000,000 from $22,000,000', 'askingPrice', 2000000], ['Occupancy has increased 4% since 2023', 'occupancy', 4], ['IRR above an 8% preferred return hurdle', 'irr', 8]]) assert.equal(value(text, id, v), undefined, text)
  assert.equal(value('Occupancy has increased to 96% since 2023', 'occupancy', 96), 96)
})
t('signs must match what is printed', () => {
  assert.equal(value('Occupancy 96%', 'occupancy', -96), undefined)
  const flows = 'Year 0 Cash Flow $1,000,000\nYear 1 Cash Flow $80,000\nYear 2 Cash Flow $1,320,000'
  const irr = y1 => shown(screen(flows, [], { equityCashFlows: [{ year: 0, value: -1000000, find: 'Year 0' }, { year: 1, value: y1, find: 'Year 1' }, { year: 2, value: 1320000, find: 'Year 2' }] }), 'irr')
  assert.ok(Math.abs(irr(80000) - 18.96) < 0.01); assert.equal(irr(-80000), undefined)
})
t('ordinary wording is accepted', () => {
  for (const [text, id, v] of [['Asking Price: $42.5 MM', 'askingPrice', 42500000], ['T-12 NOI: $2.1 M', 'noi', 2100000], ['A 250-unit apartment community in the Denver metro area.', 'units', 250], ['200 market-rate units', 'units', 200], ['The Marina 312 apartments', 'units', 312], ['Year Built/Renovated: 1985/2018', 'yearBuilt', 1985]]) assert.equal(value(text, id, v), v, text)
  assert.equal(value('Year Built / Renovated 1985 / 2018', 'yearBuilt', 2018), undefined)
})
t('text fields: an invented ending is not accepted', () => {
  const r = screen('The Residences at Harbor Point Landing Building', [['propertyName', 'The Residences at Harbor Point Landing Building Two, 100% Leased', 'Residences']])
  assert.equal(r.property.name, 'x')
})
t('checks: comparables pages and rounding are not contradictions', () => {
  const r = screen(['Units: 312\nOccupancy: 95.8%\nAsking Price: $42,450,000', 'Occupancy: 96%\nAsking Price: $42.5M', 'Rent Comparables\nUnits: 210\nOccupancy: 93%'], [['units', 312, 'Units: 312'], ['occupancy', 95.8, '95.8'], ['askingPrice', 42450000, '42,450']])
  assert.deepEqual(r.checks.filter(c => c.status !== 'Pass'), [])
})
t('checks: total income above vacancy is not used as effective income', () => {
  const r = screen('NOI $1.8 million\nTotal Income 3,000,000\nVacancy (150,000)\nEffective Gross Income 2,850,000\nOperating Expenses 1,000,000\nNet Operating Income 1,850,000', [['noi', 1850000, 'Net Op']])
  assert.equal(r.checks.find(c => c.id === 'operatingStatement').status, 'Pass')
})
t('narrative: a wrong lease year is listed', () => {
  const r = screen('Lease expires June 2031', [], { executiveSummary: 'The lease ends in June 2035, not 2031.' })
  assert.deepEqual(r.validation.narrative.unsupported.map(u => u.text), ['2035'])
})
t('odd model answers give an error or an empty report, never a crash', () => {
  const p = prepare(cases['cedar-junction'])
  const go = answer => run('finalize.js', { json: { output_text: JSON.stringify(answer) } }, { nodes: { 'Prepare excerpts': { json: p } } })
  assert.equal(go(null).status, 502); assert.equal(go({ fields: [null] }).ok, true); assert.equal(go({ fields: {} }).ok, true)
  assert.equal(go({ fields: [{ id: 'nonsense', line: 1, value: 3 }, { id: 'noi', line: 999, value: 'abc' }] }).validation.rejectedFields, 2)
})
t('a hostile page cannot stall the check', () => {
  const start = Date.now()
  screen([...Array(1500).fill('T12'), 'NOI ' + Array(200).fill('1').join(' ')].join('\n'), [['noi', 1, 'NOI 1']])
  assert.ok(Date.now() - start < 2000)
})
t('pipeline: bad save requests take no team slot and do not crash', () => {
  const data = {}, send = body => run('pipeline.js', { json: { body } }, { staticData: data })
  for (let i = 0; i < 120; i++) send({ action: 'save', teamCode: `attack-${i}` })
  assert.equal(Object.keys(data.teams).length, 0)
  const r = send({ action: 'save', teamCode: 'real-team', deal: { property: { name: 'A' }, coreMetrics: 'abc', risks: [null] } })
  assert.equal(r.deals.length, 1)
  assert.equal(send({ action: 'delete', teamCode: 'real-team', id: r.deals[0].id }).deals.length, 0)
  assert.equal(Object.keys(data.teams).length, 0)
})
t('pipeline: a full deal refuses a new note and keeps every old one', () => {
  const store = {}, call = body => runNode('pipeline.js', { json: { body: { teamCode: 'notes-team', ...body } } }, { staticData: store })[0].json
  const id = call({ action: 'save', deal: { property: { name: 'A' } } }).deals[0].id
  for (let i = 1; i <= 100; i++) assert.equal(call({ action: 'update', id, note: 'n' + i }).status, 200)
  const full = call({ action: 'update', id, note: 'one more', stage: 'Offer' })
  assert.equal(full.status, 409); assert.match(full.error, /was not saved/)
  const deal = call({ action: 'list' }).deals[0]
  assert.equal(deal.notes.length, 100); assert.equal(deal.notes[0].text, 'n1'); assert.equal(deal.stage, 'New')
  assert.equal(call({ action: 'update', id, stage: 'Offer' }).deals[0].stage, 'Offer')
})
t('pipeline: a retry with other spacing or capitals is still the same deal, and keeps its stage and notes', () => {
  const store = {}, call = body => runNode('pipeline.js', { json: { body: { teamCode: 'retry-team', ...body } } }, { staticData: store })[0].json
  const id = call({ action: 'save', deal: { property: { name: 'Harbor Commons' }, meta: { fileName: 'Harbor.pdf' } } }).deals[0].id
  call({ action: 'update', id, stage: 'Diligence', note: 'Check rent roll' })
  assert.equal(call({ action: 'save', deal: { property: { name: ' HARBOR  COMMONS ' }, meta: { fileName: 'harbor.PDF' } } }).status, 409)
  const [d, ...others] = call({ action: 'list' }).deals
  assert.equal(others.length, 0); assert.equal(d.stage, 'Diligence'); assert.equal(d.notes[0].text, 'Check rent roll')
  assert.equal(call({ action: 'save', deal: { property: { name: '  ' } } }).status, 400)
})
t('NOI columns: pipe-delimited budget and actual headers work in either order', () => {
  for (const page of [
    'Actual 2025 | Budget 2026\nNOI | $810,000 | $920,000',
    'Budget 2026 | Actual 2025\nNOI | $920,000 | $810,000',
  ]) {
    const correct = screen(page, [['noi', 810000, 'NOI |']])
    const swapped = screen(page, [['noi', 920000, 'NOI |']])
    assert.equal(correct.coreMetrics.find(metric => metric.id === 'noi').raw, 810000)
    assert.equal(swapped.coreMetrics.find(metric => metric.id === 'noi').raw, null)
  }
})
t('NOI columns: years before or after their labels, with or without pipes, on one line or two', () => {
  const [T, P, OLD] = [810000, 920000, 790000], usd = n => '$' + n.toLocaleString('en-US')
  const layouts = [
    ['Actual 2025 Budget 2026', [T, P]], ['Budget 2026 Actual 2025', [P, T]], ['2025 Actual 2026 Budget', [T, P]],
    ['Operating Account | Actual 2025 | Budget 2026', [T, P]], ['T-12 Sep 2025 Pro Forma 2026', [T, P]], ['Actual FY 2025 Budget FY 2026', [T, P]],
    ['In-Place (2025) Pro Forma (2026)', [T, P]], ['2025 Budget 2026', [T, P]], ['Trailing 12 Months Ending Sep 2025 Year 1 Pro Forma', [T, P]],
    ['Actual 2024 Actual 2025 Pro Forma 2026', [OLD, T, P]], ['2024 2025 Budget 2026', [OLD, T, P]], ['2024 Actual | T-12 Sep 2025 | Year 1', [OLD, T, P]],
    ['Actual 2024 2025 Budget 2026', [OLD, T, P]], ['2024 2025 2026\nActual Actual Budget', [OLD, T, P]], ['Actual Actual Budget\n2024 2025 2026', [OLD, T, P]],
  ]
  for (const [header, amounts] of layouts) {
    const page = `${header}\nNOI ${amounts.map(usd).join(' ')}`
    for (const n of amounts) {
      assert.equal(value(page, 'noi', n), n === T ? T : undefined, `${header}: trailing ${n}`)
      assert.equal(value(page, 'projectedNoi', n), n === P ? P : undefined, `${header}: pro forma ${n}`)
    }
  }
  const r = screen('Actual Actual Budget\nNOI $790,000 $810,000 $920,000', [['noi', 810000, 'NOI']])
  assert.equal(r.coreMetrics.find(m => m.id === 'noi').confidence, 'Low')
})
t('average rent: park-owned homes are not site rent, and rent per bed says so', () => {
  assert.equal(value('Park-owned homes rent for an average of $1,045 per month including the site.', 'averageRent', 1045), undefined)
  assert.equal(value('Average rent for community-owned homes: $1,180', 'averageRent', 1180), undefined)
  assert.equal(value('Average site rent is $512 per month.', 'averageRent', 512), 512)
  const fact = r => r.otherFacts.find(f => f.id === 'averageRent')
  assert.equal(fact(screen('Average in-place rent is $742 per bed per month.', [['averageRent', 742, 'Average']])).label, 'Average rent per bed')
  assert.equal(fact(screen('Average rent: $1,615 per month', [['averageRent', 1615, 'Average']])).label, 'Average rent')
})
t('a number on the next line of the same sentence is found, and still has to be the right one', () => {
  const page = 'Debt service is $54,740 per month,\nor $656,880 per year.'
  assert.equal(value(page, 'annualDebtService', 656880, 'Debt service'), 656880)
  assert.equal(value(page, 'annualDebtService', 54740, 'Debt service'), undefined)
  assert.equal(value('Debt service is $54,740 per month.\nReserves are $656,880 per year.', 'annualDebtService', 656880, 'Debt service'), undefined)
})
t('thousands: a sentence under a table in thousands prints whole dollars', () => {
  const page = 'Statement ($ in thousands)\nNOI (T-12) 1,168.4\nThe annual debt service is $656,880 per year.'
  assert.equal(value(page, 'annualDebtService', 656880, 'The annual'), 656880)
  assert.equal(value(page, 'noi', 1168400, 'NOI (T-12)'), 1168400)
})
t('findings: a quote that wraps keeps the rest of its sentence', () => {
  const page = 'Broker underwriting assumes rent growth of 7.0% in Year 1. The projected rent growth has not been\nearned as trailing rent. A second sentence follows.\nLease terms'
  const quote = (text, find) => screen(text, [], { risks: [{ title: 'Rent growth', severity: 'High', explanation: 'x', find }] }).risks[0].evidence[0]
  assert.equal(quote(page, 'Broker').continues, 'earned as trailing rent.')
  assert.equal(quote('Offering Price: Unpriced\nmarket pricing applies.', 'Offering').continues, undefined)
})
t('risks: a headline ratio on projected income is raised once', () => {
  const r = report('harbor-point', a => ({ ...a, risks: [] }))
  assert.ok(r.risks.some(x => /cap rate relies on projected income/.test(x.title)) && r.risks.some(x => /DSCR relies on projected income/.test(x.title)) && r.risks.some(x => /contradicts itself: Occupancy/.test(x.title)))
  assert.equal(r.validation.narrative.unsupported.length, 0)
  const raised = report('harbor-point', a => ({ ...a, risks: [{ title: 'Cap rate uses pro forma NOI', severity: 'High', explanation: 'The cap rate rests on Year 1 income.', find: 'Going-In Cap Rate' }] }))
  assert.equal(raised.risks.filter(x => /cap rate/i.test(x.title)).length, 1)
})
const TWO = 'Two Courts Portfolio Offering Memorandum. The transaction covers two properties with separate operating statements.\n'
t('portfolio: one property\'s NOI is not the portfolio\'s, and is kept as evidence', () => {
  for (const names of [['North Court', 'South Court'], ['South Court', 'North Court']]) {
    const page = `${TWO}${names[0]}\nActual 2025 NOI $720,000\n${names[1]}\nActual 2025 NOI $910,000`
    for (const n of [720000, 910000]) {
      const r = screen(page, [['noi', n, `NOI $${n / 1000}`]]), noi = r.coreMetrics.find(m => m.id === 'noi')
      assert.equal(r.coreMetrics.length, 6)
      assert.deepEqual([noi.status, noi.value, noi.raw], ['Not Found', 'By property', null])
      assert.match(noi.note, new RegExp(`${names[0]} \\$720,000 \\(page 1\\); ${names[1]} \\$910,000 \\(page 1\\)`))
      assert.deepEqual(noi.evidence.map(e => e.quote), ['Actual 2025 NOI $720,000', 'Actual 2025 NOI $910,000'])
      assert.match(r.validation.rejected[0].reason, /several properties/)
      assert.ok(r.checks.some(c => c.id === 'portfolio' && c.status === 'Review'))
    }
  }
})
t('portfolio: a printed portfolio total is verified, and nothing is calculated from one property', () => {
  const page = `${TWO}North Court\nT-12 NOI $720,000\nSouth Court\nT-12 NOI $910,000\nConsolidated\nT-12 NOI $1,630,000\nPortfolio asking price $25,000,000`
  const metric = (fields, id) => screen(page, fields).coreMetrics.find(m => m.id === id)
  const price = ['askingPrice', 25000000, 'Portfolio asking']
  assert.equal(metric([['noi', 1630000, 'NOI $1,630']], 'noi').raw, 1630000)
  assert.equal(metric([['noi', 1630000, 'NOI $1,630'], price], 'capRate').status, 'Verified')
  assert.equal(metric([['noi', 720000, 'NOI $720'], price], 'capRate').status, 'Not Found')
})
t('portfolio: other people\'s properties do not make a single-property memo a portfolio', () => {
  for (const line of ['The sponsor owns twelve communities.', 'Three comparable properties sold in 2025.', 'The property comprises four buildings.', 'The offering has two community pools.', 'Demand covers three hotels within one mile.'])
    assert.equal(value(`Willow Bend Offering Memorandum. ${line}\nOperating Statement\nT-12 NOI $930,000`, 'noi', 930000, 'T-12'), 930000, line)
})
t('portfolio: a joint sale counts even when the memo never says "portfolio"', () => {
  const page = line => `Offering Memorandum. ${line}\nJuniper East\nTrailing NOI: $485,000\nJuniper West\nTrailing NOI: $615,000`
  for (const line of ['The seller will convey both communities together in one transaction.', 'Juniper East and Juniper West are offered as a package.', 'The assets will not be sold separately.']) {
    const noi = screen(page(line), [['noi', 485000, 'NOI: $485']]).coreMetrics.find(m => m.id === 'noi')
    assert.deepEqual([noi.status, noi.value, noi.evidence.length], ['Not Found', 'By property', 2], line)
  }
  for (const line of ['The seller acquired both properties together in 2016.', 'Two nearby communities were sold together in 2025.', 'Building A and Building B are offered together.', 'The two properties will not be sold together.'])
    assert.equal(value(`Willow Bend Offering Memorandum. ${line}\nOperating Statement\nT-12 NOI $930,000`, 'noi', 930000, 'T-12'), 930000, line)
})
t('portfolio: totals labelled only in the table header, by column and by period', () => {
  const intro = 'Delta Portfolio Offering Memorandum. The offering comprises two properties.\n'
  for (const sep of [' | ', ' ']) {
    const page = intro + [['Property', 'Units', 'T-12 NOI', 'Budget NOI'], ['Ash Court', '50', '$430,000', '$480,000'], ['Portfolio Total', '110', '$970,000', '$1,080,000']].map(r => r.join(sep)).join('\n')
    assert.equal(value(page, 'noi', 970000, 'Portfolio Total'), 970000)
    assert.equal(value(page, 'units', 110, 'Portfolio Total'), 110)
    assert.equal(value(page, 'noi', 1080000, 'Portfolio Total'), undefined)
    assert.equal(value(page, 'noi', 430000, 'Ash Court'), undefined)
    assert.equal(value(page, 'units', 50, 'Ash Court'), undefined)
    // The AI cites one property although the total is printed: say so, instead of "no figure for the whole portfolio".
    const r = screen(page, [['noi', 430000, 'Ash Court']]), noi = r.coreMetrics.find(m => m.id === 'noi')
    assert.deepEqual([noi.status, noi.value, noi.raw], ['Not Found', 'Not Found', null])
    assert.match(noi.note, /prints \$970,000 for the whole portfolio \(page 1\)/)
    assert.ok(!r.checks.some(c => c.id === 'portfolio'))
  }
  assert.equal(value(`${intro}Ash Court\nUnit Type | Units\n1 Bed | 50\nTotal | 50`, 'units', 50, 'Total'), undefined, 'the total of one property\'s unit mix')
  assert.equal(value(`${intro}Sale Comparables\nProperty | Units\nFir | 90\nTotal | 90`, 'units', 90, 'Total'), undefined, 'a comparables table')
})
t('portfolio: two properties that the memo never announces', () => {
  const statements = 'Ridgeview Operating Statement\nTrailing NOI: $990,000\nBrookline Operating Statement\nTrailing NOI: $720,000'
  const schedule = 'Schedule A - Conveyed Real Estate\nSite | Parcel | Street Address\nRidgeview | 014-221 | 45 Aspen Drive\nBrookline | 029-108 | 89 Maple Lane\n'
  const price = 'Investment Offering. Purchase price for the offering: $28,000,000.\n'
  for (const page of [price + schedule + statements, `Investment Offering: Ridgeview and Brookline\n${price}${statements}`]) {
    const r = screen(page, [['noi', 720000, 'Trailing NOI: $720'], ['askingPrice', 28000000, 'Purchase price']]), noi = r.coreMetrics.find(m => m.id === 'noi')
    assert.deepEqual([noi.status, noi.value, noi.evidence.length], ['Not Found', 'By property', 2])
    assert.match(noi.note, /appears to cover several properties.*Ridgeview \$990,000 \(page 1\); Brookline \$720,000 \(page 1\)/)
    assert.equal(value(page, 'askingPrice', 28000000, 'Purchase price'), 28000000)
    // A total needs a label. Without one, it could belong to the last property.
    assert.equal(value(`${page}\nFinancial Summary\nTrailing NOI: $1,710,000`, 'noi', 1710000, 'Trailing NOI: $1,710'), undefined, 'an unlabelled total')
    assert.equal(value(`${page}\nCombined\nTrailing NOI: $1,710,000`, 'noi', 1710000, 'Trailing NOI: $1,710'), 1710000)
  }
})
t('portfolio: parcels, contacts, comparables and wings of one property do not count as several', () => {
  const own = 'Hazel Point\n88 Shore Drive\nT-12 NOI $930,000\nTotal units 96\n'
  for (const rest of ['Schedule A - Conveyed Real Estate\nParcel 1 | 45 Aspen Drive\nParcel 2 | 47 Aspen Drive', 'Listing Contacts\nNorthline Realty\n500 Main Street', 'Rent Comparables\nIvy Point\n90 Bay Road\nTotal units 120', 'Lender\nPrairie Bank\n900 Market Street'])
    for (const [id, n, find] of [['noi', 930000, 'T-12'], ['units', 96, 'units 96']]) assert.equal(value(`Hazel Point Offering Memorandum\n${own}${rest}`, id, n, find), n, rest)
})
t('chat: a number has to belong to the property, or the whole offering, that the answer gives it for', () => {
  const { memos, answers } = JSON.parse(fs.readFileSync(new URL('../eval/chat-cases.json', import.meta.url), 'utf8'))
  const filler = Array.from({ length: 260 }, (_, i) => `Paragraph ${i} describes schools, roads and shops in the area in general terms for buyers and their advisers to read.`).join('\n')
  for (const [memo, question, answer, cited, verified, history] of answers) {
    const prep = run('chat-prepare.js', { json: { body: { question, history, pages: memos[memo].map(p => (p === '@fill' ? filler : p)) } } })
    const citations = cited.map(quote => { const line = prep.lines.find(l => l.text.includes(quote)); assert.ok(line, `${memo}: ${quote}`); return { line: line.id, quote } })
    const r = run('chat-finalize.js', { json: { output_text: JSON.stringify({ found: true, answer, citations }) } }, { nodes: { 'Prepare chat': { json: prep } } })
    assert.equal(r.status === 'Verified', verified, `${memo}: ${answer}`)
    assert.ok(r.citations.every(c => Object.keys(c).join() === 'page,quote'))
    if (verified) assert.equal(r.answer, answer)
  }
})
t('chat: the answer says whose number was quoted', () => {
  const prep = run('chat-prepare.js', { json: { body: { question: 'What is the combined NOI?', pages: ['The seller will convey both communities together in one transaction.\nJuniper East\nTrailing NOI: $485,000\nJuniper West\nTrailing NOI: $615,000'] } } })
  const ask = answer => run('chat-finalize.js', { json: { output_text: JSON.stringify({ found: true, answer, citations: [{ line: 3, quote: 'NOI: $485,000' }] }) } }, { nodes: { 'Prepare chat': { json: prep } } })
  const r = ask('Combined trailing NOI is $485,000.')
  assert.equal(r.status, 'Partly verified')
  assert.equal(r.answer, 'Combined trailing NOI is $485,000.\n\nCheck this: $485,000 is the figure for Juniper East, not for the whole offering.')
  assert.deepEqual(r.unverifiedNumbers, [])
  assert.equal(ask('Juniper East trailing NOI is $485,000.').status, 'Verified')
})
console.log(`${pass} passed`)
