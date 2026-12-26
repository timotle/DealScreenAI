import fs from 'fs'
const code = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const ifNode = (name, pos, left = '={{ $json.ok }}') => ({ name, type: 'n8n-nodes-base.if', typeVersion: 2.2, position: pos, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: name.replace(/\W/g,''), leftValue: left, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} } })
const codeNode = (name, src, pos) => ({ name, type: 'n8n-nodes-base.code', typeVersion: 2, position: pos, parameters: { jsCode: src } })
const nodes = [
  { name: 'Upload PDF', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 0], webhookId: '6336f8ad-0e9e-40af-86cb-8e7185154fc4',
    parameters: { httpMethod: 'POST', path: 'dealscreen-analyze', responseMode: 'responseNode', options: { binaryPropertyName: 'data', allowedOrigins: '*' } } },
  codeNode('Check upload', code('./check.js'), [220, 0]),
  ifNode('Upload OK?', [440, 0]),
  ifNode('PDF upload?', [660, -40], "={{ $json.mode === 'pdf' }}"),
  { name: 'Extract PDF text', type: 'n8n-nodes-base.extractFromFile', typeVersion: 1, position: [880, -100], onError: 'continueErrorOutput',
    parameters: { operation: 'pdf', binaryPropertyName: 'data', options: { joinPages: false } } },
  codeNode('Prepare excerpts', code('./prepare.js'), [1100, -120]),
  ifNode('Text OK?', [1320, -120]),
  { name: 'OpenAI analysis', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [1540, -220], onError: 'continueErrorOutput',
    parameters: { method: 'POST', url: 'https://api.openai.com/v1/responses', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}', options: { timeout: 180000 } } },
  codeNode('Validate and build report', code('./numbers.js') + '\n' + code('./scope.js') + '\n' + code('./finalize.js'), [1760, -240]),
  codeNode('PDF read error', "return [{ json: { ok: false, status: 422, error: 'This PDF could not be read. It may be encrypted, damaged or scanned.' } }];", [1100, 80]),
  codeNode('AI error', "const e = $input.first().json.error || {};\nconst msg = JSON.stringify(e);\nconst status = /429|quota|rate/i.test(msg) ? 429 : 502;\nreturn [{ json: { ok: false, status, error: status === 429 ? 'The OpenAI quota or rate limit was reached. Try again later.' : 'The AI analysis failed. Please try again.' } }];", [1760, -60]),
  { name: 'Respond', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [2020, 0],
    parameters: { respondWith: 'json', responseBody: '={{ JSON.stringify($json) }}', options: { responseCode: '={{ $json.ok ? 200 : ($json.status || 500) }}' } } },
]
const c = (to, index = 0) => ({ node: to, type: 'main', index })
const connections = {
  'Upload PDF': { main: [[c('Check upload')]] },
  'Check upload': { main: [[c('Upload OK?')]] },
  'Upload OK?': { main: [[c('PDF upload?')], [c('Respond')]] },
  'PDF upload?': { main: [[c('Extract PDF text')], [c('Prepare excerpts')]] },
  'Extract PDF text': { main: [[c('Prepare excerpts')], [c('PDF read error')]] },
  'Prepare excerpts': { main: [[c('Text OK?')]] },
  'Text OK?': { main: [[c('OpenAI analysis')], [c('Respond')]] },
  'OpenAI analysis': { main: [[c('Validate and build report')], [c('AI error')]] },
  'Validate and build report': { main: [[c('Respond')]] },
  'PDF read error': { main: [[c('Respond')]] },
  'AI error': { main: [[c('Respond')]] },
}
const wf = { name: 'DealScreen AI – OM analysis', nodes, connections, settings: { executionOrder: 'v1' } }
fs.writeFileSync(new URL('../dealscreen-analyze.workflow.json', import.meta.url), JSON.stringify(wf, null, 2))
console.log('written', JSON.stringify(wf).length)
