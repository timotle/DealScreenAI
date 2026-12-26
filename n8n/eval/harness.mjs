// Runs the real Code nodes (prepare + finalize) on an OM's page text and a scripted model answer.
// No n8n and no OpenAI: this measures the verification layer, not the model.
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const CODE_DIR = path.resolve(here, '../code')
/** Source of a Code node, including the shared helpers when that version of the code has them. */
export function nodeSource(file, dir = CODE_DIR) {
  const shared = /finalize\.js$/.test(file) ? ['numbers.js', 'scope.js'].map(f => path.join(dir, f)).filter(f => fs.existsSync(f)) : []
  return shared.map(f => fs.readFileSync(f, 'utf8') + '\n').join('') + fs.readFileSync(path.join(dir, file), 'utf8')
}
export function runNode(file, input, { nodes = {}, staticData = {}, dir = CODE_DIR } = {}) {
  const fn = new Function('$input', '$getWorkflowStaticData', '$', `return (function(){${nodeSource(file, dir)}\n})()`)
  return fn({ first: () => input }, () => staticData, name => ({ first: () => nodes[name] }))[0].json
}
export function loadCases(dir = path.join(here, 'cases')) {
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => ({ file: f, ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }))
}
export function prepare(c, dir) {
  const fileName = c.name + '.pdf'
  return runNode('prepare.js', { json: { text: c.pages, numpages: c.pages.length } }, { dir, nodes: { 'Check upload': { json: { fileName, startedAt: Date.now() } } } })
}
/** Turns { find: 'text on the line', page? } into the line number the model would cite. */
export function lineOf(prep, ref) {
  if (typeof ref.line === 'number') return ref.line
  const hits = prep.lines.filter(l => l.text.includes(ref.find) && (!ref.page || l.page === ref.page))
  if (!hits.length) throw new Error(`No line contains "${ref.find}"${ref.page ? ` on page ${ref.page}` : ''}`)
  return hits[0].id
}
const EMPTY = { risks: [], opportunities: [], executiveSummary: '', investmentThesis: '', recommendation: 'Consider', recommendationRationale: '', diligenceQuestions: [] }
export function finalize(c, prep, answer, dir) {
  const cite = ({ find, page, ...rest }) => ({ ...rest, line: lineOf(prep, { find, page, line: rest.line }) })
  const out = { ...EMPTY, ...answer, fields: (answer.fields || []).map(cite), equityCashFlows: (answer.equityCashFlows || []).map(cite), risks: (answer.risks || []).map(cite), opportunities: (answer.opportunities || []).map(cite) }
  return runNode('finalize.js', { json: { output_text: JSON.stringify(out), model: 'scripted' } }, { dir, nodes: { 'Prepare excerpts': { json: prep } } })
}
/** The value the report shows as verified for a field, or undefined when it shows none. */
export function shown(report, id) {
  const m = report.coreMetrics.find(x => x.id === id)
  if (m) return m.status === 'Verified' ? m.raw : undefined
  const f = report.otherFacts.find(x => x.id === id)
  if (!f || f.status !== 'Verified') return undefined
  const n = Number(String(f.value).replace(/[$,%x]/g, ''))
  return Number.isNaN(n) ? f.value : n
}
const same = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)) : a === b

/** Scores one version of the verification code on every case. */
export function evaluate(cases, dir = CODE_DIR) {
  const correct = [], attacks = []
  for (const c of cases) {
    const prep = prepare(c, dir)
    const base = finalize(c, prep, c.answer, dir)
    for (const [id, want] of Object.entries(c.expected)) {
      const got = shown(base, id) ?? null
      const ok = want === null ? got === null : typeof want === 'number' && typeof got === 'number' ? Math.abs(got - want) <= 0.005 * Math.max(1, Math.abs(want)) * (Number.isInteger(want) ? 0.0002 : 1) : same(got, want)
      correct.push({ case: c.name, id, want, got, ok })
    }
    for (const a of c.attacks || []) {
      const answer = structuredClone(c.answer)
      if (a.equityCashFlows) answer.equityCashFlows = a.equityCashFlows
      else {
        answer.fields = answer.fields.filter(f => f.id !== a.id)
        answer.fields.push({ id: a.id, find: a.find, page: a.page, value: a.value, period: a.period || 'Current' })
      }
      const r = finalize(c, prep, answer, dir)
      const id = a.id || 'irr'
      const got = shown(r, id)
      // Caught = the wrong value is not shown as verified.
      const wrong = a.equityCashFlows ? got !== undefined : same(got, a.value)
      attacks.push({ case: c.name, id, kind: a.kind, note: a.note, value: a.value, caught: !wrong, got })
    }
  }
  return { correct, attacks }
}
