# Working on Ubuntu Atlas in Antigravity

This repo is ready to open in Google Antigravity. Claude and [ChatGPT](chatgpt.md) can work on it too. Checked against Google's documentation on 23 December 2026, but not yet run inside Antigravity.

## Set up once

1. Install [Antigravity](https://antigravity.google/download), Node 24, Python 3 and Google Chrome.
2. Make a fresh clone. Older local folders may be behind `main`.

   ```sh
   git clone https://github.com/markkakembo/Ubuntu-atlas-.git
   cd Ubuntu-atlas-
   npm ci
   npm run build
   ```

3. In Antigravity, choose **New Project**, then **Add Folder**, and select the clone.
4. Keep the default **Request Review** preset. In Settings > Permissions, add these rules. Deny wins over Ask, and Ask wins over Allow.

   | List | Rule |
   |---|---|
   | Allow | `command(npm run build)`, `command(npm test)`, `command(npm run test:agents)`, `command(npm run test:browser)` |
   | Ask | `command(git push)`, `command(gh)`, `command(npm run hash)` |
   | Deny | `command(git push --force)`, `command(gh pr merge)`, `command(gh workflow run)` |

   These rules match how a command begins, so they are a safety net and not a guarantee.
5. To let the agent open pull requests, sign in with `gh auth login` in your own terminal. Never paste a token into a chat.

Start each task in **New worktree** mode, so that two tasks cannot edit the same files. A new worktree needs its own `npm ci`.

## Check that it loaded

Paste this as the first message:

> Read this project's rules and do not change anything. Tell me the three promises the atlas makes, which file opens first, which atlas skills you can see, which pull requests are open, and what you must ask me before doing.

It should name the sources, no-generated-numbers and stated-limits promises, `index.html`, and the skills `atlas-start`, `atlas-check` and `atlas-data`. If it does not, check that you opened the folder that contains `AGENTS.md`.

## Give it work

Say what you want in plain words, and name a skill if you want to be sure it is used:

> /atlas-start Add a keyboard-selectable summary of the chosen country to the full map.

> /atlas-check

> /atlas-data Show me which national figures have newer official values. Dry run only.

## What Antigravity gets

| Part of the project | In Antigravity |
|---|---|
| Code, data, tests, history | Yes, from the clone |
| Rules for agents | Yes, from `AGENTS.md` |
| Repeatable steps | Yes, from `.agents/skills/` |
| Decisions, log and open issues | Yes, from `DECISIONS.md`, `MIGRATION_LOG.md` and `FOLLOWUPS.md` |
| Unmerged work | Only through its branch or pull request |
| Publishing the public site | Happens by itself after a merge that passes every test, so a person approves each merge |
| The atlas page on claude.ai, its chat and its web check | No. They run on claude.ai and are updated from there |
| Claude's chats, memory and connected accounts | No. Put anything Antigravity needs in the task or in this repo, if it can be public |

## Sharing the work with other agents

Use one agent per task. Antigravity works on `antigravity/<topic>` branches, Claude on `claude/<topic>` and ChatGPT on `chatgpt/<topic>`. Each opens a pull request, a person merges it, and the next agent starts from the new `main`. To have one review another's work, give it the pull request link.

## Sources

Google's pages on [rules](https://antigravity.google/docs/rules/), [what is loaded from a repo](https://antigravity.google/docs/customization-discovery/), [skills](https://antigravity.google/docs/skills/), [permissions](https://antigravity.google/docs/permissions/), [moving from Claude Code](https://antigravity.google/docs/migration/claude-code/) and [getting started](https://antigravity.google/docs/getting-started).
