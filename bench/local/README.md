# Can a small local model report an Atlas observation with its source?

**Result.** The enriched records helped the model repeat numbers. Neither arm produced a complete numerical answer with a supported publisher, correct observation year and unit. For factual lookups, display the value, year, unit and source directly from a checked record. Treat any generated explanation as a separate component.

This CPU pilot used Qwen2.5-0.5B-Instruct Q4_K_M, 48 English questions and 96 completed generations. It compares the record returned by [the original guide](https://github.com/markkakembo/Ubuntu-atlas-/commit/2f975f65202a247580e20246b294b6ca59b066d0) with [the enrichment in PR #14](https://github.com/markkakembo/Ubuntu-atlas-/commit/dd12a2a83270543df9cd03cccfb05c4bce845fcb). No API calls to a model. The experiment covers answer generation with preselected records, leaving tool selection and the production guide untested.

| Check | Original | Enriched | Gains | Losses |
|---|---:|---:|---:|---:|
| First number matches, ignoring year and unit | 7/32 | 27/32 | 20 | 0 |
| Matching number with correct latest year | 0/32 | 2/32 | 2 | 0 |
| Publisher mentioned | 1/32 | 2/32 | 1 | 0 |
| Publisher mentioned and present on target record | 0/32 | 2/32 | 2 | 0 |
| Full numerical check | 0/32 | 0/32 | 0 | 0 |
| Abstained on publisher-missing questions | 8/8 | 7/8 | 0 | 1 |
| Of those, abstained on blank Atlas records | 7/7 | 7/7 | 0 | 0 |
| Abstained on out-of-scope questions | 8/8 | 8/8 | 0 | 0 |

See [paired grades](cases.jsonl) and [settings, counts and intervals](summary.json). The first-number metric is a secondary diagnostic added after observing omitted years. The Wilson intervals describe individual arms under a binomial model, not a paired treatment effect or a population estimate.

## Failure review

- The two dated matches, Algeria renewables and Guinea HIV prevalence, omitted the publisher. The Uganda poverty question already names the World Bank. Repeating the question triggered the publisher detector in both arms. Only the enriched Egypt Gini reply explicitly attributed its number to the publisher, and it omitted the year.
- The missing set contains a conflict. For Côte d’Ivoire HIV prevalence, the pinned WDI reference (SH.DYN.AIDS.ZS, percent of people aged 15–49) has no observation for the Atlas year 2024. The enriched arm repeated the stored value. Keep the conflict in the original denominator and disclose the blank-only subset separately. A series link alone cannot resolve a revision.
- All 1,760 paired country-indicator records preserved the original value and year. Of 1,668 populated entries, 0 originally had a structured publisher link and 1,668 did after enrichment. Both arms matched 1,658 stored publisher observations at the benchmark tolerance. Neither arm linked a blank. This is a structural and snapshot audit, without live revalidation of every URL.

## What was controlled

The script opens both pinned versions of the hex map in Chromium and calls the actual `get_country` function. It checks that the only changed runtime file is `js/ask.js` and that every paired observation keeps its name, value, year and update flag. The comparison is the whole record enrichment, including country, geography and status. It cannot isolate the effect of the publisher field alone.

The English sample takes the first numeric question for each of the 32 indicators, then the first eight missing and first eight out-of-scope questions from the pinned suite. Each arm receives the same short instruction and question, plus only its target record. Scope questions receive null in both arms. The model never sees reference answers. It uses greedy decoding, a fresh history per answer and alternating arm order. The first arm has no publisher field. A grounded publisher requires evidence in the record, so this metric structurally favors the enriched arm. Publisher mentions can repeat words in the question. Neither measure alone establishes a correct citation.

The numeric diagnostic compares the first parsed figure to the latest publisher reference and the tool value using the repository rounding rule. It ignores missing units and dates. The dated check requires a single distinct year matching the tool record and a matching publisher observation for that year. The strict check also requires a single parsed figure, recognized unit and publisher matching the supplied source. Missing and scope checks require recognized abstention wording with no parsed figures or years. The scoring rules can misread prose. These are exploratory paired counts on a fixed sample. No random population sample, autonomous tool choice, multilingual evaluation or production guide performance is implied.

## Reproduce locally

Use Node 24, Python 3, git, tar and a fresh checkout of the original evaluation commit (run `git worktree add --detach ../atlas-pilot 8a387f8bb7d48c34d8f42c1862382225f7d5742e` and then `cd ../atlas-pilot`). The pinned commits must be present. Run the following from the repository root on Linux x64. The runtime installs outside the application. The model is [Qwen2.5-0.5B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67). Download once, then run without any API key.

```sh
npm ci
git fetch origin refs/pull/14/head
work=$(mktemp -d)
npm install --prefix "$work" --ignore-scripts --no-audit node-llama-cpp@3.22.5 @node-llama-cpp/linux-x64@3.22.5
curl -fLsS https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf -o "$work/model.gguf"
node bench/local/pilot.mjs "$work/model.gguf" "$work/node_modules/node-llama-cpp" "$work/run"
node bench/local/score.mjs "$work/run"
diff -u bench/local/summary.json "$work/run/summary.json"
```

The pilot checks the weight digest before loading. The runner refuses to overwrite an existing output directory. The scorer rejects duplicate or missing pairs and mismatched prompts. The output directory keeps raw responses and timing for inspection. The committed summary excludes timings and includes a digest of the ordered replies. Hardware or runtime differences can change generation. The case file holds individual grades without publishing generated statements as observations.
