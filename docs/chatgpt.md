# Working on Ubuntu Atlas in ChatGPT

ChatGPT can help in two ways. **Codex**, its coding agent, reads this repo's rules by itself, changes code and prepares pull requests. An ordinary **chat** can review the project and suggest ideas, but it needs the brief below.

Checked on 23 December 2026: Codex CLI 0.180.0 loads `AGENTS.md` and the three atlas skills. A full task has not been run, because that needs a ChatGPT sign-in.

## Codex on your computer

1. Install the [ChatGPT desktop app](https://developers.openai.com/codex/app), Node 24, Python 3 and Google Chrome. Sign in to the app.
2. Make a fresh clone, or use the one you made for [Antigravity](antigravity.md).

   ```sh
   git clone https://github.com/markkakembo/Ubuntu-atlas-.git
   cd Ubuntu-atlas-
   npm ci
   npm run build
   ```

3. Choose **Codex** in the app and open the cloned folder.
4. Choose **Worktree** under the message box, with `main` as the starting branch, so that a task does not touch files another agent is using. A new worktree needs its own `npm ci`.
5. Keep the default approvals. Codex works without network access and cannot write to `.git` or `.agents`, so expect it to ask before it installs packages, contacts a data source, commits or pushes. Approve a merge only if you asked for it, because a merge also publishes the public site.
6. To let it open pull requests, sign in with `gh auth login` in your own terminal. Never paste a token into a chat.

## Codex in the cloud

In ChatGPT, choose **Work in > Cloud**, open **Select environment**, then **Create environment**. Connect GitHub if asked, and select `markkakembo/Ubuntu-atlas-`. Ask for Node 24 and Python 3, with `npm ci` as the install step.

Allow the package managers preset. For data work, also allow the publishers' sites, such as `api.worldbank.org` and `ourworldindata.org`. The site is static, so it needs no secrets.

## Check that it loaded

Paste this as the first message:

> Read this project's rules and do not change anything. Tell me the three promises the atlas makes, which file opens first, which atlas skills you can see, which pull requests are open, and what you must ask me before doing.

It should name the sources, no-generated-numbers and stated-limits promises, `index.html`, and the skills `atlas-start`, `atlas-check` and `atlas-data`. If it does not, check that you opened the folder that contains `AGENTS.md`.

To name a skill yourself, type `@` in the desktop app or `$` in the command line, then the skill:

> $atlas-data Show me which national figures have newer official values. Dry run only.

## An ordinary ChatGPT chat

A chat does not load the rules. Paste this, then your question:

> You are helping with Ubuntu Atlas, a public map of the 55 African Union members.
> Code: https://github.com/markkakembo/Ubuntu-atlas-
> Rules: https://raw.githubusercontent.com/markkakembo/Ubuntu-atlas-/main/AGENTS.md
> Open work: https://github.com/markkakembo/Ubuntu-atlas-/pulls
> Live site: https://markkakembo.github.io/Ubuntu-atlas-/
>
> Read the rules first and tell me if you cannot open them. Never supply, estimate or correct a data value yourself: name the official source and the script that should fetch it. Cite the file behind every claim about the code, and say what you could not open or run.

Treat its answer as advice. Give changes worth making to Codex, Claude or Antigravity, which can run the tests.

## What does not carry over

- The atlas page on claude.ai, its chat and its web check are updated from claude.ai, not from this repo.
- Claude's and Antigravity's chats, memory and connected accounts stay with them.
- Unmerged work is visible only through its branch or pull request.
- A merge to `main` publishes the public site if every test passes. Ask Mark before each merge.

Use one agent per task. ChatGPT works on `chatgpt/<topic>` branches. The rules for sharing the repo are in `AGENTS.md`.

## Sources

OpenAI's pages on [skills](https://learn.chatgpt.com/docs/build-skills.md), [customization](https://learn.chatgpt.com/docs/customization/overview), [approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security.md), [worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees.md) and [cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments).
