// The three DealScreen webhooks as one request handler. Same addresses, requests and answers as n8n.
import fs from 'fs'
import { runWorkflow } from './workflow.mjs'
import { redisStore } from './stores.mjs'

const load = name => JSON.parse(fs.readFileSync(new URL(`../n8n/${name}.workflow.json`, import.meta.url), 'utf8'))
const workflows = new Map(['dealscreen-analyze', 'dealscreen-chat', 'dealscreen-pipeline'].map(n => [n, load(n)]))
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }
const json = (status, body) => Response.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } })

async function callOpenAI({ url, body, timeout }) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body, signal: AbortSignal.timeout(timeout) })
  if (!res.ok) throw Object.assign(new Error('OpenAI refused the request'), { status: res.status })
  return res.json()
}

/** The store from the environment, or null. Vercel's Upstash integration sets either pair of names. */
export function storeFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN
  return url && token ? redisStore(url, token) : null
}

export function createApp({ store, callModel = callOpenAI, hasKey = () => Boolean(process.env.OPENAI_API_KEY) }) {
  return async function handle(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    if (request.method !== 'POST') return json(405, { ok: false, error: 'Send a POST request.' })
    const name = new URL(request.url).pathname.split('/').pop()
    const workflow = workflows.get(name)
    if (!workflow) return json(404, { ok: false, error: 'Unknown address.' })
    // Without a store there is no daily limit, so nothing runs that could cost money.
    if (!store || (name !== 'dealscreen-pipeline' && !hasKey())) return json(503, { ok: false, error: 'This service is not set up yet.' })
    // The app reads the PDF in the browser and sends its text.
    if (!/json/i.test(request.headers.get('content-type') || '')) return json(415, { ok: false, error: 'Send the page text as JSON: { "fileName", "pages": [...] }.' })
    let body
    try { body = await request.json() } catch { return json(400, { ok: false, error: 'The request is not valid JSON.' }) }
    try {
      const out = await runWorkflow(workflow, body && typeof body === 'object' ? body : {}, { store, callModel })
      return json(out.status, out.json)
    } catch (e) {
      console.error(name, e)
      return json(500, { ok: false, error: 'Something went wrong. Please try again.' })
    }
  }
}
