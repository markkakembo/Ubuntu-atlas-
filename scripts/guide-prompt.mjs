import { writeFileSync } from 'node:fs'

// js/ask.js holds the only copy of the chat's instructions and tool list. This reads them from
// the running page, so the server in guide/ gives public visitors the same guide as claude.ai.
export async function readPrompt(page) {
  const { rules, ...rest } = await page.evaluate(() => ({
    rules: askRules(),
    screen: askScreen(),
    languages: LANGS.map(l => l[1]),
    layers: LENSES.map(l => [l.id, l.name0]),
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, input_schema: inputSchema })),
  }))
  const { screen, ...prompt } = rest
  const mark = '- Answer in the language the person writes in'
  if (rules.split(screen).length !== 2 || rules.split(mark).length !== 2) throw Error('The instructions changed shape')
  return { rules: rules.replace(screen, () => 'On screen now: {here}; map layer {layer}.').replace(mark, mark + '{language}'), ...prompt }
}
export const save = prompt => writeFileSync('guide/prompt.json', JSON.stringify(prompt, null, 1) + '\n')
