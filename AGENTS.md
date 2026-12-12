# AGENTS.md: Ubuntu Atlas

These are standing rules for any coding agent working in this repo. They apply to every task, but when they conflict with the user's prompt for a task, the prompt wins. If you stop or change direction because of a rule here, quote the rule.

## What this project is

Ubuntu Atlas maps all 55 African Union member states on a 25 km equal-area hex grid, with about 50 data layers in 11 languages. Its value depends on three promises made in the README:

1. **Every number traces to a named source** in `data/sources.json`.
2. **No number is model-generated.** You must never type, estimate, impute or "fill in" a data value. That includes values that look obvious.
3. **Limits are stated openly**: survey sample sizes, contested classifications, and what the map does not know.

Breaking any of these is a failure, however good the code is.

## Current architecture (verified Dec 2026)

- `index.html` is the whole application: markup, CSS and the canvas renderer, about 1,600 lines. It has no build step, no `package.json` and no tests. It uses `localStorage` in 6 places and keeps no URL state.
- At runtime it fetches `data/*.json` (10 files) and `i18n/*.json` (10 languages, with English inline). `flags/` holds 55 SVGs. Fonts come from Google Fonts.
- `data/hexes.json` (5.9 MB, about 47,000 hexes) is **not in git**. `fetch-hexes.sh` downloads it from a temporary Claude artifact URL and checks its SHA-256 (`015bc0cc298f53bdb8925342fcb2c2c592b38d8234a64cfc0a24bfe62df849ec`). That URL is not durable storage.
- To run it locally: `./fetch-hexes.sh && python3 -m http.server 8000`.

## Data rules

- New or changed data enters **only** through a script in `scripts/data/`. The script downloads from the named source, transforms the data in code, and writes a ledger entry with `id`, `publisher`, `url`, `license`, `retrieved` and `n_records`. No hand-edited values.
- Refactoring a data file must not change it semantically. Use `scripts/hash-data.mjs` to check canonical hashes before and after.
- If a source is a tertiary aggregator (for example, Wikipedia), flag it in `FOLLOWUPS.md`. Do not silently swap it out.
- Genomics values derive from `markkakembo/Genomics-plays`. Do not edit them here.

## Working rules

- **Act without asking** on anything reversible, read-only or local. That covers branches, refactors, tests, scripts, preview deploys and draft PRs. Finish the authorized work first, so that the human approves a concrete result.
- **Ask first** about anything irreversible or public: merging to `main`, production deploys, deleting files or history, changing licenses, publishing releases, creating paid accounts, or touching credentials.
- **Do not change the visual design or how the map reads** unless the task asks for it. Parity with the published build is the default.
- Keep tests proportional to risk. For data transforms and anything the parity harness covers, test fully. For copy and comments, a smoke check is enough.
- Commit small, one logical change per commit. Name the gate or task in the message.
- Security: use least-privilege tokens and store secrets only in CI. Never write a secret to a file, log or commit. Never make outbound requests to anything except the named data sources, package registries and the chosen host.

## Records you maintain

- `MIGRATION_LOG.md`: what was done, the evidence (numbers, not adjectives), and what is still unverified.
- `DECISIONS.md`: each non-obvious choice, the alternatives considered, and what would reverse it.
- `FOLLOWUPS.md`: issues you noticed and deliberately left alone.

## Style for reports to the human

Lead with the result. Write in plain prose and use lists only for real lists. Give numbers with units. Say what you could not verify. Avoid phrases like "robust", "seamless", "leverage" or "comprehensive".
