// The parts of the guide server that need no network: what it accepts and what a call costs.
import prompt from './prompt.json' with { type: 'json' }
import settings from './settings.json' with { type: 'json' }

export const MAX_BYTES = 120_000
const MAX_MESSAGES = 40
const LANGUAGES = new Set(prompt.languages)
const LAYERS = new Map(prompt.layers)
const BLOCKS = {
  assistant: new Set(['text', 'thinking', 'redacted_thinking', 'tool_use', 'fallback']),
  user: new Set(['text', 'tool_result']),
}

export class BadRequest extends Error {}
const need = (ok, why) => { if (!ok) throw new BadRequest(why) }

// The visitor's browser says what is on screen. Only known layers and languages get into the
// instructions, and the place name is limited to the characters that names use.
export function rules({ place, layer, language } = {}) {
  need(typeof place === 'string' && place.length <= 80 && /^[\p{L}\p{M}\p{N} ,.'’()\/-]+$/u.test(place), 'place')
  need(LAYERS.has(layer), 'layer')
  need(LANGUAGES.has(language), 'language')
  return prompt.rules
    .replace('{language}', () => language === 'English' ? '' : ` (the page is set to ${language})`)
    .replace('{here}', () => place)
    .replace('{layer}', () => `"${LAYERS.get(layer)}" (${layer})`)
}

export function messages(list) {
  need(Array.isArray(list) && list.length > 0 && list.length <= MAX_MESSAGES, 'messages')
  list.forEach(({ role, content } = {}, i) => {
    need(role === (i % 2 ? 'assistant' : 'user'), 'role')
    if (typeof content === 'string') return need(content.trim(), 'content')
    need(Array.isArray(content) && content.length && content.every(b => BLOCKS[role].has(b?.type)), 'content')
  })
  need(list.at(-1).role === 'user', 'role')
  return list.map(({ role, content }) => ({ role, content }))
}

export function request(body) {
  return {
    model: settings.model,
    max_tokens: settings.max_tokens,
    output_config: { effort: settings.effort },
    // A declined question is retried on the model Anthropic recommends for it.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: rules(body.context), cache_control: { type: 'ephemeral' } }],
    tools: prompt.tools,
    messages: messages(body.messages),
  }
}

const price = settings.usd_per_million_tokens
// The most a call can cost. A token is at least one byte, so bytes bound the input.
// A quarter is added because a fallback model can cost that much more.
export const ceiling = req =>
  1.25 * (new TextEncoder().encode(JSON.stringify(req)).length / 2 * price.cache_write + req.max_tokens * price.output) / 1e6
export const cost = usage =>
  (usage.input_tokens * price.input + (usage.cache_creation_input_tokens ?? 0) * price.cache_write
    + (usage.cache_read_input_tokens ?? 0) * price.cache_read + usage.output_tokens * price.output) / 1e6

// Spending so far. A call books its ceiling first and gives back the difference when it ends,
// so calls that overlap, or that break off, cannot pass the limit.
export async function reserve(store, now, amount, visitor, limits) {
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7)
  const old = await store.get('spent')
  const spent = { day, month, today: old?.day === day ? old.today : 0, thisMonth: old?.month === month ? old.thisMonth : 0 }
  if (old && old.day !== day) await store.deleteAll()
  const calls = await store.get('visitor:' + visitor) ?? 0
  if (calls >= limits.calls) return 'rate_limited'
  if (spent.today + amount > limits.daily || spent.thisMonth + amount > limits.monthly) return 'budget_spent'
  spent.today += amount
  spent.thisMonth += amount
  await store.put({ spent, ['visitor:' + visitor]: calls + 1 })
  return null
}
export async function refund(store, now, booked, amount) {
  const spent = await store.get('spent')
  if (!spent) return
  if (spent.day === booked) spent.today = Math.max(0, spent.today - amount)
  if (spent.month === booked.slice(0, 7)) spent.thisMonth = Math.max(0, spent.thisMonth - amount)
  await store.put({ spent })
}
