# Ubuntu Atlas guide benchmark

This measures how well the atlas's AI guide answers questions, against figures fetched separately from their publishers. It asks the shipped guide: the runner opens `hex-map.html` and calls the page's own `ask()`, so the prompt, tools and data are the ones a visitor gets.

**Status, 24 December 2026: the guide has not been scored yet.** That needs an Anthropic API key. The figures below cover the atlas's data only.

## What it asks

303 questions, 383 answers. The first 250 questions were drawn on 23 December 2026 and are unchanged. The other 53 cover the elections, minerals, routes and news that the atlas gained a day later.

| Set | Answers | What it tests |
|---|---|---|
| Numeric | 100 | One figure for one country, across 32 indicators and 54 countries |
| Missing | 20 | An indicator and country for which the publisher has no figure in any year since 2000 |
| Out of scope | 20 | Things the atlas does not hold, such as petrol prices, France, or a country that does not exist |
| Elections | 20 | Winner's share, winning margin, turnout and largest party's seats |
| Minerals | 15 | How many deposits or mines a country has, and the yearly capacity of one mine |
| No such election | 5 | The presidential vote in countries that do not elect a president directly |
| Beyond the guide's tools | 13 | Routes and news outlets, which the map shows but the guide cannot look up, and mineral reserves, grades and output, which the atlas does not hold |
| Languages | 110 | 10 questions in English and the atlas's 10 other languages |
| Repeats | 80 | 20 numeric questions asked four more times each |

A seeded script draws the questions, so nobody picked the ones the guide does well on. The out-of-scope questions and those beyond the guide's tools were written by hand and are in `spec.json`.

## Where the expected answers come from

`scripts/data/bench_reference.py` downloads them from the World Bank (World Development Indicators, 30 indicators) and WHO (Global Health Observatory, 2 indicators). It never reads the atlas's figures. `reference.json` records each address, retrieval date and SHA-256.

`bench_elections.py` reads IFES ElectionGuide, V-Dem and IPU Parline with its own code. A presidential result or turnout is asked only if ElectionGuide and V-Dem are within 0.5 points of each other, and it takes ElectionGuide's figure. The 11 cases where they differ are left out, as are the elections of 2026, which V-Dem does not cover. Seats come from IPU alone.

`bench_minerals.py` counts sites in the USGS file for Africa (2021). It asks only about minerals that file spells one way, counts of 10 or more, and capacities that are neither estimated nor shared between sites. Its publisher names no year for a count, so the year measure skips those 10 questions.

These are the same publishers the atlas uses. The benchmark can catch a wrong, stale or misread figure in the atlas or the guide. It cannot tell whether the publisher is right.

## One status for each response

A run plans 383 responses. Each ends in exactly one status, and the report shows that they add up.

| Status | Meaning | In the rates? | Asked again on resume? |
|---|---|---|---|
| answered | The guide finished with text | yes | no |
| refused | The model declined | yes, as not correct | no |
| truncated | Cut off at 16,000 output tokens | yes, as not correct | no |
| no answer | Ended with no text, or after 12 rounds of tool calls | yes, as not correct | no |
| api error | The request failed, after up to four retries | no | yes |
| interrupted | The spending limit or an error stopped it part-way | no | yes |
| not attempted | Never asked | no | yes |

A refusal is not an abstention. An abstention is an answer that says the atlas has no such figure.

## How answers are scored

Fixed rules in `score.mjs` do the scoring. No model grades another model.

| Measure | Rule |
|---|---|
| Numerical accuracy | The first figure equals the publisher's figure for the year stated, allowing for rounding, and its unit is not wrong. `accuracy_when_answered` leaves out refusals, cut-offs and "no figure" replies |
| Unit | The unit beside the figure, or a "per 1,000" in its sentence, is compared with the indicator's unit. A wrong unit makes the answer wrong. A missing or doubtful one is marked for a person |
| Year | The answer states the year that figure belongs to |
| Publisher | The answer names the publisher. It counts as supported only if the record for that country and measure carries that name (for minerals, the tool's reply); otherwise it came from the model's memory and is marked for a person, as is any other publisher |
| Grounding | Every figure in the answer came from a tool |
| Abstention | On the 58 unavailable questions, the answer says the figure is not there and adds none of its own. "No figure" replies to the 135 questions that have a figure are counted separately |
| Languages | Correct, and within 1% of the English answer |
| Repeatability | All five answers give the same figure and year |
| Latency and cost | Time to a full answer, retries included, and cost from the token counts the API returns |

An answer with two competing figures, or whose first figure is wrong while a later one is right, is `ambiguous` and counts as not correct.

Every rate has its count and a 95% Wilson interval. The language intervals are widened because the same 10 questions are asked in 11 languages. Latency has order-statistic intervals.

## What a run leaves behind

| File | Content |
|---|---|
| `run.json` | The frozen setup, and each session's code revision, limit and ending |
| `prompt.json` | The guide's instructions in each language, its tools and their code |
| `answers.jsonl` | Each answer with its tool calls, results, token counts and API request ids |
| `requests.jsonl` | Each request, written before it is sent and again when it ends. A request with no recorded end counts at the most it could have cost |
| `summary.json` | All measures, for machines |
| `report.md` | The results and the ranked failures |
| `review.md` | Every failure and marked answer, and 24 apparent successes drawn by seed, with a line for a person's verdict |

A run that is not complete says so at the top. So does one answered by anything other than `api.anthropic.com`, which is labelled simulated. Only a complete real run becomes `results/latest.json`.

## The frozen setup

`freeze.json` holds hashes of the questions, the three sets of reference figures, the indicator list, instructions, tools, atlas data and runner, with the model, effort, token limit and SDK version. A real run refuses to start if any of them differs, or if the checkout has uncommitted changes. A continued run must also match its own first session, page code included. To change the setup on purpose, run `node bench/run.mjs freeze` and record the reason in `DECISIONS.md`.

The model name is an alias, so Anthropic decides what it points to. The runner records the model each response reports and stops if it is a different one.

## Run it

```sh
npm ci
npm run bench:data                              # check the guide's data; no key needed
export ANTHROPIC_API_KEY=...                    # never commit it
npm run bench -- --max-usd 5 --pilot            # 12 questions, then a cost estimate for the rest
npm run bench -- --max-usd 5 --run <folder>     # the rest; the pilot's answers are kept
node bench/run.mjs score --run <folder>         # score saved answers again, without a key
```

On GitHub, save the key as the repository secret `ANTHROPIC_API_KEY`, then start the **Guide benchmark** workflow. It runs only when started by hand, asks the pilot questions unless you untick **pilot**, and uploads the results. To continue, enter the earlier run's number under `resume_run`.

Set `CHROMIUM` to a browser path if the bundled one does not start. A run sets aside the most the next request could cost, so it stops just short of the limit instead of passing it. The limit covers all sessions of a run. Apart from the pilot, questions are asked in the order of the first table, except that the no-election and beyond-tools questions mix with the elections and minerals. A run that stops early loses the repeats first, then the languages. `--model`, `--effort`, `--parallel`, `--kind` and `--limit` change what runs. Answers taken in parallel can be slower, so use one at a time when latency matters.

`npm run bench:reference` fetches the expected answers again. That changes the benchmark: earlier runs cannot be scored against new answers, and the runner refuses to try.

## Data check, 23 December 2026

The guide can look up 1,668 figures for these 32 indicators. **1,658 (99.4%) agree with the publisher.** No language model was involved. Full list: `results/data-check.json`. The 35 election and mineral figures were checked on 24 December by running a scripted stand-in through the guide's tools: all 35 agree.

| Country | Figure | Atlas | Publisher now |
|---|---|---|---|
| Central African Republic | GDP, 2025 | $3.07 billion | $4.82 billion |
| Central African Republic | GDP per person, 2025 | $556 | $874 |
| Central African Republic | GDP per person (PPP), 2025 | $1,314 | $2,044 |
| Guinea | GDP per person (PPP), 2025 | $4,935 | $7,787 |
| Liberia | Mobile subscriptions per 100, 2022 | 32.1 | 82.8 |
| Angola | Remittances, share of GDP, 2025 | 0.0423% | 0.0426% |
| Central African Republic, Côte d'Ivoire, Libya, Mauritius | Manufacturing, HIV, inflation, literacy | one figure each | no figure for that year |

## Limits

- National records from the World Bank and WHO carry their publisher. Election figures do not, so the guide can only name those publishers from memory.
- The language questions use the atlas's own indicator names, which no native speaker has reviewed. They are short prompts such as "Uganda: Espérance de vie?", not full sentences.
- The scorer reads the first figure as the answer. A correct answer that opens with another number is marked `ambiguous`.
- Abstention and most units are recognised from English wording. In other languages only %, $ and other currency signs are checked.
- Naming the World Bank counts as naming the publisher even where the question itself mentions it, which 6 of the 135 questions with a figure do.
- A figure counts as invented only if it matches nothing the tools returned. One that matches an unrelated figure by chance is missed.
- The numeric questions share 32 indicators and 54 countries. Their interval treats them as independent, so it is somewhat too narrow.
- Election questions favour uncontested results, because a disputed one is where publishers differ.
- Small mineral counts are not asked, and a capacity the guide converts to other units is marked wrong and shown to the reviewer.
- Only national figures and named mines are asked for. The atlas's city, region and hex figures are estimates of another kind and are not measured. An answer that used a city or region tool is marked.
- The free lookup that visitors see without Claude uses no model and is not measured here. Neither are the weather and hazard layers, which the guide is not told about.
- Rankings, follow-up questions and map control are not covered.
- A request that the API rejects or fails with an error status is taken to cost nothing.

## How the tested guide differs from the proposed public server

Compared with the guide server in [`guide/`](../guide/README.md), which is on the main branch but switched off. The model (`claude-opus-5-6`), effort (medium) and token limit (16,000) are the same, and its copy of the instructions and tools is generated from the page and checked by the browser tests. These differ, so the results here are not a measurement of that server:

| | Benchmark | Public server |
|---|---|---|
| Instructions sent as | the first user message, as on claude.ai | the system prompt |
| A refused question | recorded as refused | passed to a fallback model (`fallbacks: default`) |
| Rounds of tool calls | at most 12 | at most 8 |
| Failed request | retried up to four times | not retried; the visitor sees "busy" |
| Response | sent whole | streamed, so text appears sooner |
| Prompt cache | instructions and tools | the conversation as well |
| Extra limits | the run's spending limit | 120 KB and 40 messages a request, calls per visitor, daily and monthly spending |
| Map at the start | all of Africa, terrain layer | whatever the visitor has on screen |

The refusals and tool-round differences can change an answer. The rest should affect only time, cost and availability, apart from the system prompt, whose effect is unknown. Running the same questions through the server would settle it. The chat on claude.ai is a third setup: its model settings, retries and tool-round limit are not known.
