---
name: atlas-check
description: Test a finished Ubuntu Atlas change and hand it over as a pull request. Use when a change is ready, or when asked to check, test, finish or open a pull request.
---

# Check and hand over

1. Run these in order. They match the pull request checks.

   ```sh
   npm run build
   npm test
   npm run test:agents
   npm run test:browser
   ```

   The browser test serves `dist/`, so build first. It can take a few minutes. For a change to documents only, `npm run build` and `npm test` are enough.
2. If `npm run build` reports unexpected changes to data or translations, find out why. Do not run `npm run hash` to silence it. Use the `atlas-data` skill if the data change was intended.
3. For a visible change, run `python3 -m http.server 8000 --directory dist` and look at both http://localhost:8000/ and http://localhost:8000/hex-map.html at phone and desktop widths. Stop the server afterwards.
4. Read `git diff origin/main` for secrets, personal details and unrelated edits. The repo is public.
5. Add what was done, the evidence and what is unverified to `MIGRATION_LOG.md`. Add any non-obvious choice to `DECISIONS.md`.
6. Commit, push your own branch and open a draft pull request. Say what changed, what you ran, and what you could not check.

Never merge, publish the site or skip a failing test. A merge to `main` also publishes the site. Those are the human's decisions.
