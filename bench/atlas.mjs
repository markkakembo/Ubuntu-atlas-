// Opens the shipped map page and drives its own ask() function, so the benchmark uses the
// same prompt, tools and data that a visitor gets. Only the model call is supplied from here.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
import binary from '@sparticuz/chromium'

/** The API request for one turn. The guide's rules are the same for every question in a language, so they are cached. */
export const requestOf = ({ model, effort, max_tokens }, { messages: [rules, ...rest], tools }) => ({ model, max_tokens, output_config: { effort }, tools,
  messages: [{ role: 'user', content: [{ type: 'text', text: rules.content, cache_control: { type: 'ephemeral' } }] }, ...rest] })

/** @param call ({messages, tools}) => {content, stop_reason}; one model request */
export async function openAtlas(call) {
  const server = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let browser
  const close = async () => { await browser?.close(); server.kill() }
  try {
    const [output] = await once(server.stdout, 'data')
    const base = 'http://127.0.0.1:' + output.toString().match(/port (\d+)/)[1] + '/'
    browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM }
      : process.platform === 'linux' ? { args: binary.args, executablePath: await binary.executablePath() } : { channel: 'chrome' })
    const page = await browser.newPage()
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort())
    await page.exposeFunction('benchCall', call)
    await page.addInitScript(() => {
      // The same shape as claude.ai's sample(): it runs the tool loop and returns the last text.
      const sample = async (messages, opt = {}) => {
        const history = [...messages], tools = opt.tools || []
        const schemas = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }))
        for (let turn = 0; turn < 12; turn++) {
          const res = await window.benchCall({ messages: history, tools: schemas })
          if (res.error) throw { code: res.error }
          history.push({ role: 'assistant', content: res.content })
          const uses = res.stop_reason === 'tool_use' ? res.content.filter(b => b.type === 'tool_use') : []
          if (!uses.length) {
            const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('')
            window.benchText = text
            return { text, truncated: res.stop_reason === 'max_tokens' }
          }
          history.push({ role: 'user', content: await Promise.all(uses.map(async u => {
            const log = { name: u.name, input: u.input }
            window.benchTools.push(log)
            try {
              const tool = tools.find(t => t.name === u.name)
              if (!tool) throw new Error('No such tool: ' + u.name)
              log.output = await tool.execute(u.input)
              return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(log.output) }
            } catch (e) {
              log.output = String(e?.message || e)
              log.error = true
              return { type: 'tool_result', tool_use_id: u.id, content: log.output, is_error: true }
            }
          })) })
        }
        throw { code: 'too_many_turns' }
      }
      sample.limits = async () => ({ tools: { maxCount: 64 } })
      window.claude = { use: async name => name === 'sample' ? sample : null }
    })
    await page.goto(base + 'hex-map.html')
    await page.waitForSelector('#loading', { state: 'hidden', timeout: 120000 })
    await page.waitForFunction(() => askState === 'on')
    return {
      close,
      /** What the guide is told and given: its instructions in each language, the tool list and the tools' code. */
      setup: langs => page.evaluate(async langs => {
        clearFocus()
        setLens('terrain')
        const rules = {}
        for (const lang of langs) { await setLang(lang); rules[lang] = askRules() }
        await setLang('en')
        return { rules, tools: TOOLS.map(({ run, ...d }) => d), code: [...TOOLS.map(t => t.run), nationalFigure, JSON.stringify(GUIDE_SERIES), mineralsOf, capacityWords, JSON.stringify(MIN_NAMES)].map(String) }
      }, langs),
      tool: (name, input) => page.evaluate(([name, input]) => TOOLS.find(t => t.name === name).run(input), [name, input]),
      /** One question in a fresh conversation, with the map back at its starting view. */
      ask: (q, lang) => page.evaluate(async ([q, lang]) => {
        askTurns = []
        window.benchTools = []
        window.benchText = null
        clearFocus()
        setLens('terrain')
        if (LANG !== lang) await setLang(lang)
        await ask(q)
        return { answer: window.benchText, tools: window.benchTools }
      }, [q, lang]),
      translate: (lang, term) => page.evaluate(async ([lang, term]) => { await setLang(lang); return t(term) }, [lang, term]),
    }
  } catch (e) {
    await close()
    throw e
  }
}
