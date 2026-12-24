// The guide for visitors who are not signed in to Claude. It holds the API key, the instructions
// and the tool list. The tools themselves run in the visitor's browser, on the atlas's own files.
import Anthropic from '@anthropic-ai/sdk'
import { DurableObject } from 'cloudflare:workers'
import settings from './settings.json' with { type: 'json' }
import { BadRequest, MAX_BYTES, ceiling, cost, refund, request, reserve } from './logic.js'

export class Budget extends DurableObject {
  reserve(amount, visitor) {
    const { DAILY_LIMIT_USD, MONTHLY_LIMIT_USD, DAILY_CALLS_PER_VISITOR } = this.env
    return reserve(this.ctx.storage, new Date(), amount, visitor,
      { daily: +DAILY_LIMIT_USD, monthly: +MONTHLY_LIMIT_USD, calls: +DAILY_CALLS_PER_VISITOR })
  }
  refund(booked, amount) { return refund(this.ctx.storage, new Date(), booked, amount) }
}

// Visitors are counted under a keyed hash that changes daily, so no address is stored.
async function visitorId(ip, day, key) {
  const text = new TextEncoder()
  const secret = await crypto.subtle.importKey('raw', text.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const network = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip
  const mac = await crypto.subtle.sign('HMAC', secret, text.encode(day + ' ' + network))
  return [...new Uint8Array(mac).slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('')
}

function code(error) {
  if (error instanceof Anthropic.RateLimitError) return 'busy'
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return 'guide_off'
  if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.InternalServerError) return 'busy'
  return 'failed'
}

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin')
    const headers = { 'Access-Control-Allow-Origin': origin ?? '', Vary: 'Origin', 'Cache-Control': 'no-store' }
    const fail = (status, error) => Response.json({ error }, { status, headers })
    if (!env.ALLOWED_ORIGINS.split(',').includes(origin)) return Response.json({ error: 'origin' }, { status: 403 })
    if (req.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: { ...headers, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } })
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/ask') return fail(404, 'not_found')
    if (!env.ANTHROPIC_API_KEY) return fail(503, 'guide_off')

    const now = new Date().toISOString().slice(0, 10)
    const visitor = await visitorId(req.headers.get('CF-Connecting-IP') ?? 'unknown', now, env.ANTHROPIC_API_KEY)
    if (!(await env.PER_MINUTE.limit({ key: visitor })).success) return fail(429, 'rate_limited')

    let ask
    try {
      if (+req.headers.get('Content-Length') > MAX_BYTES) throw new BadRequest('size')
      const text = await req.text()
      if (text.length > MAX_BYTES) throw new BadRequest('size')
      ask = request(JSON.parse(text))
    } catch (error) {
      if (error instanceof BadRequest || error instanceof SyntaxError || error instanceof TypeError) return fail(400, 'bad_request')
      throw error
    }

    const budget = env.BUDGET.get(env.BUDGET.idFromName('all'))
    const booked = ceiling(ask)
    const refused = await budget.reserve(booked, visitor)
    if (refused) return fail(429, refused)

    // No automatic retries: each attempt could be billed, and only one was booked.
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 0 })
    const stream = client.beta.messages.stream(ask)
    const { readable, writable } = new TransformStream()
    const out = writable.getWriter(), utf8 = new TextEncoder()
    const send = line => out.write(utf8.encode(JSON.stringify(line) + '\n'))
    ctx.waitUntil((async () => {
      try {
        for await (const event of stream)
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') await send({ text: event.delta.text })
        const message = await stream.finalMessage()
        // After a fallback, usage may not cover the first model, so the full booking stands.
        if (message.model === settings.model) await budget.refund(now, booked - cost(message.usage))
        await send({ message: { content: message.content, stop_reason: message.stop_reason } })
      } catch (error) {
        stream.abort()
        // Rejected before any work was done, so nothing was billed. Otherwise the booking stands.
        if (error instanceof Anthropic.APIError && error.status >= 400) await budget.refund(now, booked)
        console.error(error?.name, error?.status ?? '')
        await send({ error: code(error) }).catch(() => {})
      } finally {
        await out.close().catch(() => {})
      }
    })())
    return new Response(readable, { headers: { ...headers, 'Content-Type': 'application/x-ndjson' } })
  },
}
