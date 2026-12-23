---
name: atlas-start
description: Start or resume a piece of work on Ubuntu Atlas. Use before the first edit of any task in this repo. Don't use for read-only questions.
---

# Start a task

1. Run `git status --short`. If there are changes you did not make, stop and ask whose they are.
2. Run `git fetch origin`.
3. List the open pull requests with `gh pr list`, or at https://github.com/markkakembo/Ubuntu-atlas-/pulls if `gh` is not signed in. Check which files each one changes.
4. If one covers this task or changes the same files, tell the human and suggest waiting, building on it, or choosing another task.
5. Otherwise run `git switch -c antigravity/<topic> origin/main`. In a new worktree, rename the branch it gave you instead, after checking that it starts at `origin/main`.
6. Read the parts of `DECISIONS.md` and `FOLLOWUPS.md` that touch the task.
7. Run `npm ci` if `node_modules/` is missing or `package-lock.json` changed.

Tell the human the branch, any overlapping work, and what you will change.
