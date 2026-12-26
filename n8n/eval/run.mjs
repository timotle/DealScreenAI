// Verification benchmark. Usage: node n8n/eval/run.mjs [folder with another version of n8n/code] [--cases folder] [--json]
//   Correct answers kept: right values from the OM must still be shown as verified (and missing ones stay missing).
//   Wrong answers caught: plausible model mistakes must not be shown as verified.
import { evaluate, loadCases, CODE_DIR } from './harness.mjs'
import path from 'path'
import fs from 'fs'
// Failures we know about and have not fixed. They still count in the score, but do not fail CI.
const known = JSON.parse(fs.readFileSync(new URL('./known-gaps.json', import.meta.url), 'utf8'))
const args = process.argv.slice(2)
const casesAt = args.includes('--cases') ? path.resolve(args.splice(args.indexOf('--cases'), 2)[1]) : undefined
const json = args.includes('--json')
const dir = args.find(a => !a.startsWith('--'))
const { correct, attacks } = evaluate(loadCases(casesAt), dir ? path.resolve(dir) : CODE_DIR)
const pct = (a, b) => b ? `${a}/${b} (${(100 * a / b).toFixed(1)}%)` : '0/0'
const kinds = [...new Set(attacks.map(a => a.kind))]
const summary = { correctKept: correct.filter(x => x.ok).length, correctTotal: correct.length, wrongCaught: attacks.filter(x => x.caught).length, wrongTotal: attacks.length }
if (json) console.log(JSON.stringify({ summary, correct, attacks }, null, 2))
else {
  console.log(`Correct answers kept   ${pct(summary.correctKept, summary.correctTotal)}`)
  console.log(`Wrong answers caught   ${pct(summary.wrongCaught, summary.wrongTotal)}`)
  for (const k of kinds) { const g = attacks.filter(a => a.kind === k); console.log(`  ${k.padEnd(28)} ${pct(g.filter(a => a.caught).length, g.length)}`) }
  for (const x of correct.filter(x => !x.ok)) console.log(`  LOST    ${x.case}.${x.id}: wanted ${x.want}, report shows ${x.got}${known[`${x.case}.${x.id}=${x.want}`] ? ' (known gap)' : ''}`)
  for (const x of attacks.filter(x => !x.caught)) console.log(`  MISSED  ${x.case}.${x.id} = ${x.value ?? 'cash flows'} [${x.kind}] ${x.note || ''}${known[`${x.case}.${x.id}=${x.value}`] ? ' (known gap)' : ''}`)
}
const unexpected = [...correct.filter(x => !x.ok).map(x => `${x.case}.${x.id}=${x.want}`), ...attacks.filter(x => !x.caught).map(x => `${x.case}.${x.id}=${x.value}`)].filter(k => !known[k])
process.exitCode = unexpected.length ? 1 : 0
