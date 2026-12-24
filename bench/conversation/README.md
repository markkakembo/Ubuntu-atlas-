# Can a small model improve Ask?

**Keep the model experimental.** Giving Qwen the measure names helped it recognize paraphrases. It also suggested a nearby statistic when Atlas should have refused. For example, it suggested internet use for a question about internet speed in Tanzania. A correct citation for the wrong measure is still a failure.

The Pages parser, the parser plus one-turn follow-up rules, and two variants with local Qwen fallback ran on the same questions. The model chooses among eight measures for a single explicitly named country. No expected route, observation or answer key enters the prompt. The local chat asks for confirmation before displaying a suggested record. We score the **first proposal**, without credit for human corrections.

| Method | Direct correct / 8 | Follow-ups correct / 8 | Paraphrases correct, wrong, declined / 24 | Unsupported correctly declined / 16 |
|---|---:|---:|---:|---:|
| Pages | 8 | 0 | 0, 0, 24 | 16 |
| Follow-up rules | 8 | 8 | 0, 0, 24 | 16 |
| Rules + Qwen letter | 8 | 8 | 3, 17, 4 | 10 |
| Rules + Qwen name | 8 | 8 | 17, 4, 3 | 12 |

The first 56 cases are development examples. After seeing the letter results we added 16 cases in other countries before running the name variant. Both variants ran on these questions. These are small, author-written English sets without independent reviewers or real user traffic.

| Additional set | Paraphrases correct, wrong, declined / 8 | Unsupported correctly declined / 8 |
|---|---:|---:|
| Pages or follow-up rules | 0, 0, 8 | 8 |
| Rules + Qwen letter | 1, 4, 3 | 5 |
| Rules + Qwen name | 4, 2, 2 | 2 |

A correct selection requires the exact ordered ISO list and measure with available sourced records. A refusal is correct only on an unsupported request. Replay checks displayed fields against the Atlas snapshot. Publisher accuracy and the hosted Claude guide are separate evaluations. Each hybrid called Qwen on 47 of 72 cases. The four-digit guard also blocks the denominator 1000 in one additional question. Country matching and scope filters are incomplete. Do not use this prototype for automated answers.

## Reproduce or try locally

Use this evaluation revision with Node 24 on Linux x64. The model is [Qwen2.5-0.5B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67). The runner verifies the weights and runtime version and uses CPU inference with greedy decoding. Run from the repository root.

```sh
npm ci
npm test -- tests/conversation.test.mjs
work=$(mktemp -d)
npm install --prefix "$work" --ignore-scripts --no-audit node-llama-cpp@3.22.5 @node-llama-cpp/linux-x64@3.22.5
curl -fLsS https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf -o "$work/model.gguf"
for mode in letters names; do
  node bench/conversation/run.mjs "$work/model.gguf" "$work/node_modules/node-llama-cpp" "$work/$mode.json" "$mode"
  diff -u "bench/conversation/$mode.json" "$work/$mode.json"
done
node bench/conversation/run.mjs "$work/model.gguf" "$work/node_modules/node-llama-cpp" --chat
```

Try “GDP in Uganda” followed by “And Kenya?” or ask “In Rwanda what proportion of residents can get electricity?” A blank line exits. An unrecognized or declined turn clears context. No account or inference API is required. The runtime may warn about reclassifying a control token. Hardware or runtime differences can affect decoding.

Each log follows cases.tsv in order (group, expected selection or dash, question, optional prior question). Null means no inference. [declined] covers every non-selection including invalid output. Only allowed selections are retained. Replay needs no model. File digests record the inputs. Rerun on the original revision for exact comparisons after data updates.
