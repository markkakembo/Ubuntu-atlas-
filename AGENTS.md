# AGENTS.md: Ubuntu Atlas

These are standing rules for any coding agent working in this repo. They apply to every task, but when they conflict with the user's prompt for a task, the prompt wins. If you stop or change direction because of a rule here, quote the rule.

## What this project is

Ubuntu Atlas maps all 55 African Union member states on a 25 km equal-area hex grid, with about 50 data layers in 11 languages. Its value depends on three promises made in the README:

1. **Every number traces to a named source** in `data/sources.json`.
2. **No number is model-generated.** You must never type, estimate, impute or "fill in" a data value. That includes values that look obvious.
3. **Limits are stated openly**: survey sample sizes, contested classifications, and what the map does not know.

Breaking any of these is a failure, however good the code is.

## Current architecture (checked 23 December 2026)

- The site is one interface with two views, **Trends** and **Map**. The switch in the top bar joins them and carries the chosen country and figure across. Colours, type, top bar, menu, legend and side panel are in `shell.css`, which every page links. Change them there, never in one page.
- `index.html` is Trends, the country explorer, and opens first. Its code is `atlas.js`, `atlas.css` and `logic.js`, and it reads `data/series.json` and `data/outlines.json`.
- `hex-map.html` is Map, the full map: markup, CSS and the canvas renderer in one file of about 1,700 lines. It loads `js/focus.js` (isolating a place), `js/ask.js` (the chat) `js/crew.js` (data updates) and `js/views.js` (the switch). Place links such as `hex-map.html#uganda` and layer links such as `hex-map.html?layer=<id>` must keep working.
- `checks.html` shows the test results of the run that published the site.
- There is no framework. `npm run build` validates the data and copies an allowlist of files to `dist/`. A new file at the root is not published until it is added to `scripts/build.mjs`. Never edit `dist/`.
- `data/` holds the figures, `i18n/` ten translations (English is in the page) and `flags/` 55 SVGs. The full map loads its fonts from Google Fonts.
- `data/hexes.json` (5.9 MB, 55,279 hexes) is in git. `npm run validate` checks its SHA-256 (`8562b623a60933a18b9e5a296f72fb3b3498ccc2adb8205b7758a9303781d135`) and the hash of every data and translation file.
- Node 24, npm and Python 3. The commands are in `README.md` under "Run the site and app".

The public site is on GitHub Pages and is published by the Atlas workflow after every merge to `main` that passes all tests. Merging is therefore a public release, so never merge without the human's go-ahead. A separate copy runs on claude.ai. GitHub Pages uses a deterministic national lookup in Ask while GUIDE_URL is empty. The Claude artifact chat and the web check run separately there, and this repo cannot update that copy.

## Data rules

- New or changed data enters **only** through a script: `scripts/data/` for new sources, or `agents/` for the update crew and the malaria rebuild. A script in `scripts/data/` downloads from the named source, transforms the data in code, and writes a ledger entry with `id`, `publisher`, `url`, `license`, `retrieved` and `n_records`. No hand-edited values.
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

## Working alongside other agents

Claude, ChatGPT (Codex) and Antigravity all work in this repo. Git and pull requests are the only shared state: none of them can see another's chats or memory.

- Before starting, fetch `main` and read the open pull requests. If one already covers the task or changes the same files, say so before editing.
- Start from the latest `main` on your own branch: `claude/<topic>`, `chatgpt/<topic>` or `antigravity/<topic>`. Do not push to a branch another agent made unless the human asks.
- Follow the steps in `.agents/skills/`: `atlas-start` before the first edit of a task, `atlas-data` for any change to `data/`, and `atlas-check` when a change is ready.
- Leave anything the next agent needs in the pull request description and the records below, not only in chat.
- This repo is public. Keep personal details, budgets, applications and private notes out of files, commits and pull requests.

## Records you maintain

- `MIGRATION_LOG.md`: what was done, the evidence (numbers, not adjectives), and what is still unverified.
- `DECISIONS.md`: each non-obvious choice, the alternatives considered, and what would reverse it.
- `FOLLOWUPS.md`: issues you noticed and deliberately left alone.

## Style for reports to the human

Lead with the result. Write in plain prose and use lists only for real lists. Give numbers with units. Say what you could not verify. Avoid phrases like "robust", "seamless", "leverage" or "comprehensive".
