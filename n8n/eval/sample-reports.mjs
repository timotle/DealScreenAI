// Rebuilds the reports the app uses for its built-in sample and its tests, by running the real
// verification code on saved extractions. No AI call is made.
// Usage: node n8n/eval/sample-reports.mjs ../offering-oracle-scout
import fs from 'fs'
import path from 'path'
import { loadCases, prepare, finalize } from './harness.mjs'
const app = path.resolve(process.argv[2] || '../offering-oracle-scout')
const texts = JSON.parse(fs.readFileSync(new URL('./sample-texts.json', import.meta.url), 'utf8'))
const targets = { 'cedar-junction': 'tests/data/cedar-report.json', 'stonegate-commons': 'tests/data/stonegate-report.json', 'harbor-point': 'src/data/sample-report.json' }
const cases = Object.fromEntries(loadCases().map(c => [c.name, c]))
for (const [name, file] of Object.entries(targets)) {
  const c = cases[name], prep = prepare(c)
  const report = finalize(c, prep, { ...c.answer, ...texts[name] })
  // Fixed so the files only change when the verification does.
  report.meta = { ...report.meta, model: name === 'harbor-point' ? 'saved extraction' : 'test fixture', processedAt: '2026-12-26T12:00:00.000Z', durationMs: 0, inputTokens: null, outputTokens: null }
  const to = path.join(app, file)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.writeFileSync(to, JSON.stringify(report, null, 1) + '\n')
  console.log(name, '->', file, `${report.validation.acceptedFields} accepted, ${report.validation.rejectedFields} rejected, ${report.checks.length} checks, ${report.validation.narrative.unsupported.length} unsupported numbers in the text`)
}
