// Runs the exported n8n workflows without n8n. It walks the same nodes and the same code as n8n does,
// so n8n/*.workflow.json stays the only place the logic lives.
const compile = (args, body) => new Function(...args, body)
const reply = (status, json) => ({ status, json })

// "={{ ... }}" fields in the workflow, such as "={{ $json.ok }}".
function evaluate(value, json) {
  const m = /^=\{\{([\s\S]*)\}\}$/.exec(value)
  return m ? compile(['$json'], `return (${m[1]})`)(json) : value
}

// n8n keeps a small store per workflow (daily counts, pipeline deals). A run that lost a race starts again from
// the newer copy, so two people saving at once cannot overwrite each other.
async function runCode(node, item, done, store, key) {
  const run = data => compile(['$input', '$getWorkflowStaticData', '$'], node.parameters.jsCode)(
    { first: () => item }, () => data, name => ({ first: () => done.get(name) }))[0]
  if (!node.parameters.jsCode.includes('$getWorkflowStaticData')) return run({})
  for (let tries = 0; tries < 20; tries++) {
    const before = await store.get(key)
    const data = before ? JSON.parse(before) : {}
    const result = run(data)
    const after = JSON.stringify(data)
    if (after === (before ?? '{}') || await store.replace(key, before, after)) return result
    await new Promise(r => setTimeout(r, 20 + Math.random() * 80))
  }
  throw new Error('The store stayed busy')
}

/** callModel({ url, body, timeout }) returns the parsed response, or throws an error with a `status`. */
export async function runWorkflow(workflow, body, { store, callModel }) {
  const nodes = new Map(workflow.nodes.map(n => [n.name, n]))
  const next = (name, output) => workflow.connections[name]?.main?.[output]?.[0]?.node
  const start = workflow.nodes.find(n => n.type === 'n8n-nodes-base.webhook')
  const done = new Map()
  let item = { json: { body } }
  let name = next(start.name, 0)
  while (name) {
    const node = nodes.get(name)
    let output = 0
    switch (node.type) {
      case 'n8n-nodes-base.code':
        item = await runCode(node, item, done, store, start.parameters.path)
        break
      case 'n8n-nodes-base.if':
        output = node.parameters.conditions.conditions.every(c => evaluate(c.leftValue, item.json) === c.rightValue) ? 0 : 1
        break
      case 'n8n-nodes-base.httpRequest':
        try {
          item = { json: await callModel({ url: node.parameters.url, body: evaluate(node.parameters.jsonBody, item.json), timeout: node.parameters.options.timeout }) }
        } catch (e) {
          // Only the status goes on: the "AI error" node looks for 429, and the rest could hold account details.
          console.error('Model call failed', e.status ?? e.name)
          item = { json: { error: { status: e.status ?? 502 } } }
          output = 1
        }
        break
      case 'n8n-nodes-base.respondToWebhook':
        return reply(evaluate(node.parameters.options.responseCode, item.json), item.json)
      default:
        throw new Error(`The server cannot run "${node.name}" (${node.type})`)
    }
    done.set(name, item)
    name = next(name, output)
  }
  throw new Error('The workflow ended without a response')
}
