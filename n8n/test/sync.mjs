// Checks that the workflow JSON files (what gets imported into n8n) still contain the
// exact code in n8n/code/. Fails if someone edits one without the other.
import fs from 'fs'
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const expected = {
  analyze: { 'Check upload': 'check.js', 'Prepare excerpts': 'prepare.js', 'Validate and build report': 'finalize.js' },
  chat: { 'Prepare chat': 'chat-prepare.js', 'Verify answer': 'chat-finalize.js' },
  pipeline: { Pipeline: 'pipeline.js' },
}
let failed = 0
for (const [wf, nodes] of Object.entries(expected)) {
  const json = JSON.parse(read(`../dealscreen-${wf}.workflow.json`))
  for (const [name, file] of Object.entries(nodes)) {
    const node = json.nodes.find(n => n.name === name)
    const ok = node && node.parameters.jsCode.trim() === read(`../code/${file}`).trim()
    console.log(`${ok ? 'ok' : 'not ok'} - ${wf}: "${name}" matches n8n/code/${file}`)
    if (!ok) failed++
  }
}
if (failed) { console.error(`${failed} workflow node(s) out of sync. Rebuild with node n8n/code/assemble.mjs and node n8n/code/assemble-extras.mjs.`); process.exit(1) }
