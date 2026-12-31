// Failures found on real memos, rebuilt with invented names and numbers. Run by run.mjs.
import assert from 'assert/strict'
import { runNode as run } from '../eval/harness.mjs'

const FILLER = 'The property is offered to qualified buyers. Tours are by appointment with the listing broker, who will confirm every detail in this section before closing.'
/** pages: text per page. tags: { page: { line: [{ text, label, column }] } }. fields: [id, value, text on the cited line, period]. */
const memo = (pages, tags = {}, fields = []) => {
  const p = run('prepare.js', { json: { text: [...pages, `${FILLER}\n${FILLER}`], numpages: pages.length + 1, tags: pages.map((_, i) => tags[i + 1] || {}) } }, { nodes: { 'Check upload': { json: { fileName: 'invented.pdf', startedAt: 0 } } } })
  const line = find => p.lines.find(l => l.text.includes(find))?.id ?? -1
  const answer = { fields: fields.map(([id, value, find, period = 'Current']) => ({ id, value, line: line(find), period })), equityCashFlows: [], risks: [], opportunities: [], executiveSummary: '', investmentThesis: '', recommendation: 'Consider', recommendationRationale: '', diligenceQuestions: [] }
  const r = run('finalize.js', { json: { output_text: JSON.stringify(answer), model: 'test', usage: {} } }, { nodes: { 'Prepare excerpts': { json: p } } })
  return { ...r, m: id => r.coreMetrics.find(m => m.id === id) }
}

export function realMemoTests(t) {
  t('layout: a headline is read with the label printed under it', () => {
    const r = memo(['$4,300,000\n6.10%\n$262,300\nList Price\nCap Rate\nNOI'], { 1: { 0: [{ text: '$4,300,000', label: 'List Price' }], 1: [{ text: '6.10%', label: 'Cap Rate' }], 2: [{ text: '$262,300', label: 'NOI' }] } }, [['capRate', 6.1, '6.10%']])
    assert.equal(r.m('capRate').raw, 6.1)
    assert.equal(r.m('noi').raw, 262300)
    assert.equal(r.m('noi').period, 'Period not stated')
  })
  t('layout: an NOI called Year 1 anywhere is not shown as trailing', () => {
    const r = memo(['$262,300\nNOI', 'NOI (Year 1) $262,300'], { 1: { 0: [{ text: '$262,300', label: 'NOI' }] } })
    assert.equal(r.m('noi').raw, null)
  })
  t('layout: the longest trailing column wins, and a forecast column never does', () => {
    const cell = (text, column) => ({ text, label: 'Net Operating Income', column })
    const row = { 1: { 1: [cell('$90,000', 'T-3'), cell('$84,000', 'T-12'), cell('$120,000', 'Year 1')] } }
    const page = ['Operating summary T-3 T-12 Year 1\nNet Operating Income $90,000 $84,000 $120,000']
    assert.equal(memo(page, row, [['noi', 90000, 'Net Operating', 'Trailing / historical']]).m('noi').raw, 84000)
    assert.equal(memo(page, row, [['noi', 120000, 'Net Operating', 'Trailing / historical']]).m('noi').raw, 84000)
  })
  const roll = n => ['Rent Roll', 'Unit Type SF Current Rent Market Rent', ...Array.from({ length: n }, (_, i) => i === 0 ? '101 2x1 800 - $1,100' : `${101 + i} 2x1 800 $950 $1,100`)].join('\n')
  t('occupancy is counted from the rent roll only when the rows add up to the unit count', () => {
    const r = memo(['Total Units: 8', roll(8)], {}, [['units', 8, 'Total Units']])
    assert.equal(r.m('occupancy').raw, 87.5)
    assert.equal(r.m('occupancy').sourceType, 'Calculated')
    assert.match(r.m('occupancy').note, /7 of 8/)
    assert.equal(memo(['Total Units: 20', roll(8)], {}, [['units', 20, 'Total Units']]).m('occupancy').raw, null)
  })
  t('verdict: fixed rules, and the reason names the numbers', () => {
    const deal = (noi, occ) => memo([`Asking Price: $5,000,000\nT-12 NOI: $${noi}\nOccupancy: ${occ}%`], {}, [['askingPrice', 5000000, 'Asking'], ['noi', Number(noi.replace(/,/g, '')), 'T-12', 'Trailing / historical'], ['occupancy', occ, 'Occupancy']])
    assert.equal(deal('350,000', 96).recommendation, 'Buy')
    assert.equal(deal('350,000', 82).recommendation, 'Consider')
    assert.match(deal('350,000', 82).recommendationRationale, /82% occupancy/)
    assert.equal(deal('150,000', 96).recommendation, 'Pass')
  })
  t('a table row that is only an address does not stop the report', () => {
    assert.equal(memo(['Total Units: 40', '1200 Main Street | 40 | 95%', 'T-12 NOI: $300,000'], {}, [['noi', 300000, 'T-12', 'Trailing / historical']]).m('noi').raw, 300000)
  })
}
