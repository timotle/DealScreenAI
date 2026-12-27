// Runs the webhooks on this computer: OPENAI_API_KEY=... node server/local.mjs
import http from 'http'
import { createApp, storeFromEnv } from './app.mjs'
import { fileStore } from './stores.mjs'

const port = Number(process.env.PORT) || 5678
const handle = createApp({ store: storeFromEnv() ?? fileStore(process.env.DEALSCREEN_DATA || 'dealscreen-data.json') })
http.createServer(async (req, res) => {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    if (size > 20e6) { res.writeHead(413).end(); return }
    chunks.push(c)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const out = await handle(new Request(new URL(req.url, 'http://localhost'), { method: req.method, headers: { 'content-type': req.headers['content-type'] || '' }, body: hasBody ? Buffer.concat(chunks) : undefined }))
  res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()))
}).listen(port, '127.0.0.1', () => console.log(`DealScreen webhooks on http://localhost:${port}/webhook/`))
