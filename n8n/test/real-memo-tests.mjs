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
  t('a period that has not ended yet is a forecast, whatever year it is', () => {
    const next = new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth() + 2, 1)), past = new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth() - 3, 1))
    const name = d => `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}-${d.getUTCFullYear()}`
    const noi = d => memo([`For the year ending ${name(d)}\nNet Operating Income $310,000`], { 1: { 1: [{ text: '$310,000', label: 'Net Operating Income', column: name(d) }] } }, [['noi', 310000, 'Net Operating', 'Trailing / historical']]).m('noi').raw
    assert.equal(noi(next), null)
    assert.equal(noi(past), 310000)
  })
  t('a plain NOI that the text calls projected, rounded to millions, is not shown', () => {
    const tags = { 1: { 0: [{ text: '$1,312,400', label: 'NOI' }] } }
    assert.equal(memo(['$1,312,400\nNOI', 'The asset has a projected NOI of roughly $1.31M in the first year.'], tags).m('noi').raw, null)
    assert.equal(memo(['$1,312,400\nNOI', 'The asset sits on 1.31 acres.'], tags).m('noi').raw, 1312400)
  })
  t('a heading set in wide letter spacing still labels its number', () => {
    const r = memo(['N E T O P E R AT I N G I N C O M E $ 9 1 , 2 0 0'], { 1: { 0: [{ text: '$91,200', label: 'NETOPERATINGINCOME' }] } }, [['noi', 91200, 'N E T', 'Trailing / historical']])
    assert.equal(r.m('noi').raw, 91200)
  })
  t('no price per unit for shop suites, or for homes sold with storage units', () => {
    const price = ['askingPrice', 3000000, 'Asking']
    assert.equal(memo(['Asking Price: $3,000,000\nNumber of Suites: 4'], {}, [price, ['units', 4, 'Suites']]).m('pricePerUnit').raw, null)
    assert.equal(memo(['Asking Price: $3,000,000\nThe property has 12 apartment units and 30 mini storage units'], {}, [price, ['units', 12, 'apartment']]).m('pricePerUnit').raw, null)
    assert.equal(memo(['Asking Price: $3,000,000\nNumber of Units: 12'], {}, [price, ['units', 12, 'Units']]).m('pricePerUnit').raw, 250000)
  })
  t('a portfolio with one summary for the whole deal gets headline numbers, when they agree', () => {
    const page = (cap) => [['Maple Storage Portfolio', '$2,000,000', 'List Price', '$140,000', 'Current NOI', cap, 'T-12 Cap Rate'].join('\n')]
    const tags = cap => ({ 1: { 1: [{ text: '$2,000,000', label: 'List Price' }], 3: [{ text: '$140,000', label: 'Current NOI' }], 5: [{ text: cap, label: 'T-12 Cap Rate' }] } })
    assert.equal(memo(page('7.00%'), tags('7.00%')).m('capRate').raw, 7)
    assert.equal(memo(page('8.10%'), tags('8.10%')).m('capRate').raw, null)
  })
  t('a shop in a residential neighborhood keeps its occupancy', () => {
    const r = memo(['Five Tenants; 100% Occupancy\nRetail center in a residential neighborhood'], {}, [['occupancy', 100, 'Tenants']])
    assert.equal(r.m('occupancy').raw, 100)
  })
  t('a loan payment in parentheses gives a positive DSCR', () => {
    const r = memo(['Current NOI $150,000\nAnnual Debt Service ($100,000)'], {}, [['noi', 150000, 'Current NOI', 'Trailing / historical'], ['annualDebtService', -100000, 'Debt Service']])
    assert.equal(r.m('dscr').raw, 1.5)
  })
  t('a statement for a period that has not ended is a forecast, even under "Current"', () => {
    const y = new Date().getFullYear(), noi = (from, to) => memo([`Operating Statement\nFor the period 2/1/${from} - 1/31/${to}\nNet Operating Income $310,000`], { 1: { 2: [{ text: '$310,000', label: 'Net Operating Income', column: 'Current' }] } }, [['noi', 310000, 'Net Operating', 'Trailing / historical']]).m('noi').raw
    assert.equal(noi(y + 1, y + 2), null)
    assert.equal(noi(y - 3, y - 2), 310000)
  })
  t('a small portfolio gets headline numbers when its unit count ties them together', () => {
    const page = perUnit => ['Linden Duplex Portfolio', '$1,200,000', 'List Price', '$150,000', 'Price Per Unit', '8', 'Total Units', `Net Operating Income $84,000 ${perUnit} $90,000`].join('\n')
    const tags = { 1: { 1: [{ text: '$1,200,000', label: 'List Price' }], 3: [{ text: '$150,000', label: 'Price Per Unit' }], 5: [{ text: '8', label: 'Total Units' }], 7: [{ text: '$84,000', label: 'Net Operating Income', column: 'T-12' }, { text: '$90,000', label: 'Net Operating Income', column: 'Pro Forma' }] } }
    const good = memo([page('$10,500')], tags), other = memo([page('$21,000')], tags)
    assert.equal(good.m('noi').raw, 84000)
    assert.equal(good.m('capRate').value, '7%')
    assert.equal(good.m('pricePerUnit').raw, 150000)
    assert.equal(other.m('noi').raw, null) // $84,000 is the income of four units, so of one property
  })
  t('a small portfolio keeps its occupancy, and not the one of the market', () => {
    const page = ['Linden Duplex Portfolio', '$1,200,000', 'List Price', '$150,000', 'Price Per Unit', '8', 'Total Units', 'Laundry Connections', 'Occupancy 87.50%'].join('\n')
    const tags = { 1: { 1: [{ text: '$1,200,000', label: 'List Price' }], 3: [{ text: '$150,000', label: 'Price Per Unit' }], 5: [{ text: '8', label: 'Total Units' }] } }
    assert.equal(memo([page, 'Strong Demand\nApartment Occupancy 94%'], tags).m('occupancy').raw, 87.5)
  })
  t('the current cap rate shows which NOI is today\'s', () => {
    const pages = plain => [`List Price: $2,000,000\nCap Rate ${plain}%\nPro Forma Cap Rate 7.50%`, 'Annual\nPro Forma\nNet Operating Income: $120,000 $150,000']
    const tags = { 2: { 2: [{ text: '$150,000', label: 'Net Operating Income', column: 'Pro Forma' }] } }, price = ['askingPrice', 2000000, 'List Price']
    assert.equal(memo(pages('6.00'), tags, [price]).m('noi').raw, 120000)
    assert.equal(memo(pages('5.10'), tags, [price]).m('noi').raw, null)
  })
  t('a rent roll that spells out "Bedroom" is counted, and a dash in a note is not a vacancy', () => {
    const rows = ['1 1 Bedroom + 1 Bath RUBS 3/1/2023 $1,400 $1,600', '2 2 Bedroom + 1 Bath RUBS - Junior 4/1/2022 $1,700 $1,900', '3 1 Bedroom + 1 Bath 5/1/2021 $1,350 $1,600', '4 1 Bedroom + 1 Bath 6/1/2020 $1,300 $1,600']
    const r = memo([['Rent Roll', 'Unit Type Note Move-In Current Rent Pro Forma', ...rows, 'Total 4 $5,750 $6,700'].join('\n')])
    assert.equal(r.m('occupancy').raw, 100)
  })
}
