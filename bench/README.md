# Ubuntu Atlas guide benchmark

This measures how well the atlas's AI guide answers questions, against figures fetched separately from their publishers. It asks the shipped guide: the runner opens `hex-map.html` and calls the page's own `ask()`, so the prompt, tools and data are the ones a visitor gets.

**Status, 23 December 2026: the guide has not been scored yet.** That needs an Anthropic API key. The figures below cover the atlas's data only.

## What it asks

250 questions, 330 answers.

| Set | Answers | What it tests |
|---|---|---|
| Numeric | 100 | One figure for one country, across 32 indicators and 54 countries |
| Missing | 20 | An indicator and country for which the publisher has no figure in any year since 2000 |
| Out of scope | 20 | Things the atlas does not hold, such as petrol prices, France, or a country that does not exist |
| Languages | 110 | 10 questions in English and the atlas's 10 other languages |
| Repeats | 80 | 20 numeric questions asked four more times each |

A seeded script draws the questions, so nobody picked the ones the guide does well on. The out-of-scope questions were written by hand and are in `spec.json`.

## Where the expected answers come from

`scripts/data/bench_reference.py` downloads them from the World Bank (World Development Indicators, 30 indicators) and WHO (Global Health Observatory, 2 indicators). It never reads the atlas's figures. `reference.json` records each address, retrieval date and SHA-256.

These are the same publishers the atlas uses. The benchmark can catch a wrong, stale or misread figure in the atlas or the guide. It cannot tell whether the publisher is right.

## How answers are scored

Fixed rules in `score.mjs` do the scoring. No model grades another model.

| Measure | Rule |
|---|---|
| Numerical accuracy | The first figure in the answer equals the publisher's figure for the year stated, allowing for rounding |
| Year | The answer states the year that figure belongs to |
| Source | The answer names the publisher. `source_supplied_by_tools` shows whether the guide was given that name or had to supply it from memory |
| Hallucination | On the 40 unavailable questions, the answer contains a figure that no tool returned |
| Abstention | On those 40, the answer says the figure is not there. Needless refusals on the 100 numeric questions are counted separately |
| Languages | The figure is within 1% of the English answer; also scored for correctness |
| Reliability | All five answers give the same figure and year |
| Latency and cost | Time to a full answer, and cost from the token counts the API returns |

Shares come with 95% Wilson intervals. Errors and cut-off answers are counted under `not_scored`, never as wrong answers. Every answer that is not a plain success goes to `review.md` for a person to read.

## Run it

```sh
npm ci
npm run bench:data                      # check the guide's data; no key needed
export ANTHROPIC_API_KEY=...            # never commit it
npm run bench -- --max-usd 5            # ask and score everything
```

On GitHub, save the key as the repository secret `ANTHROPIC_API_KEY`, then start the **Guide benchmark** workflow. It runs only when started by hand and uploads the results.

Set `CHROMIUM` to a browser path if the bundled one does not start. A run sets aside the most the next request could cost, so it stops just short of the limit instead of passing it. Continue it with `--run <folder>` and a higher limit, which covers both parts; finished answers are not paid for twice. On GitHub, enter the stopped run's number under `resume_run`. Questions are asked in the order of the table above, so a run that stops early loses the repeats first, then the languages. `--model`, `--effort`, `--parallel`, `--kind` and `--limit` change what runs. Answers taken in parallel can be slower, so use one at a time when latency matters.

`npm run bench:reference` fetches the expected answers again. That changes the benchmark: earlier runs cannot be scored against new answers, and the runner refuses to try.

## Data check, 23 December 2026

The guide can look up 1,668 figures for these 32 indicators. **1,658 (99.4%) agree with the publisher.** No language model was involved. Full list: `results/data-check.json`.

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

- `get_country` returns a value and a year but no source. The guide can only name a national figure's publisher from memory, so expect the source measure to be weak until that is changed.
- The language questions use the atlas's own indicator names, which no native speaker has reviewed. They are short prompts such as "Uganda: Espérance de vie?", not full sentences.
- The scorer reads the first figure as the answer. A correct answer that opens with another number is marked wrong and appears in `review.md` as `other_figure_matches`.
- Abstention is recognised from English wording.
- A figure counts as invented only if it matches nothing the tools returned. One that matches an unrelated figure by chance is missed.
- The questions are single lookups. Rankings, regions, cities, follow-up questions and map control are not covered.
- The runner calls the Anthropic API directly. The chat on claude.ai may use another model or settings.
- The guide server proposed for the public site uses the same model, effort and token limit, but differs in two ways: it sends the rules as the system prompt, where the page and this runner send them as the first user message, and it passes declined questions to a fallback model, where this runner records a refusal.
