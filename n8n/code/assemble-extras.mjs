// Builds the two roadmap workflows: chat with the OM, and the shared deal pipeline.
// Usage: node n8n/code/assemble-extras.mjs
import fs from 'fs'
const code = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const out = f => new URL('../' + f, import.meta.url)
const ifNode = (name, pos) => ({ name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: name.replace(/\W/g, ''), leftValue: '={{ $json.ok }}', rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} } })
const codeNode = (name, src, pos) => ({ name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, parameters: { jsCode: src } })
const webhook = (name, path, id) => ({ name, type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: id, parameters: { httpMethod: 'POST', path, responseMode: 'responseNode', options: { allowedOrigins: '*' } } })
const respond = pos => ({ name: 'Respond', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: pos, parameters: { respondWith: 'json', responseBody: '={{ JSON.stringify($json) }}', options: { responseCode: "={{ typeof $json.status === 'number' ? $json.status : ($json.ok ? 200 : 500) }}" } } })
const c = (to, index = 0) => ({ node: to, type: 'main', index })

const chat = {
  name: 'DealScreen AI – Chat with the OM',
  nodes: [
    webhook('Ask question', 'dealscreen-chat', '9d1f6c2e-3b7a-4c55-8e0f-2a6b9c41d7e3'),
    codeNode('Prepare chat', code('./chat-prepare.js'), [220, 0]),
    ifNode('Question OK?', [440, 0]),
    { name: 'OpenAI answer', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [660, -100], onError: 'continueErrorOutput',
      parameters: { method: 'POST', url: 'https://api.openai.com/v1/responses', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
        sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}', options: { timeout: 120000 } } },
    codeNode('Verify answer', code('./numbers.js') + '\n' + code('./scope.js') + '\n' + code('./chat-finalize.js'), [880, -120]),
    codeNode('AI error', "const msg = JSON.stringify($input.first().json.error || {});\nconst status = /429|quota|rate/i.test(msg) ? 429 : 502;\nreturn [{ json: { ok: false, status, error: status === 429 ? 'The OpenAI quota or rate limit was reached. Try again later.' : 'The AI answer failed. Please try again.' } }];", [880, 60]),
    respond([1100, 0]),
  ],
  connections: {
    'Ask question': { main: [[c('Prepare chat')]] },
    'Prepare chat': { main: [[c('Question OK?')]] },
    'Question OK?': { main: [[c('OpenAI answer')], [c('Respond')]] },
    'OpenAI answer': { main: [[c('Verify answer')], [c('AI error')]] },
    'Verify answer': { main: [[c('Respond')]] },
    'AI error': { main: [[c('Respond')]] },
  },
  settings: { executionOrder: 'v1' },
}
const pipeline = {
  name: 'DealScreen AI – Team pipeline',
  nodes: [webhook('Pipeline request', 'dealscreen-pipeline', '4b8e2a17-6c3d-4f9a-b1e5-7d0c3a92f6b8'), codeNode('Pipeline', code('./pipeline.js'), [220, 0]), respond([440, 0])],
  connections: { 'Pipeline request': { main: [[c('Pipeline')]] }, 'Pipeline': { main: [[c('Respond')]] } },
  settings: { executionOrder: 'v1' },
}
fs.writeFileSync(out('dealscreen-chat.workflow.json'), JSON.stringify(chat, null, 2))
fs.writeFileSync(out('dealscreen-pipeline.workflow.json'), JSON.stringify(pipeline, null, 2))
console.log('written chat + pipeline workflows')
