---
name: atlas-data
description: Refresh, add or correct figures in Ubuntu Atlas from their official sources. Use for any task that changes files in data/. Don't use for layout, text or code changes.
---

# Change data

No figure may be typed, estimated or filled in by a model. If the source has no value, leave it missing.

1. Choose the script.
   - Newer national figures: `python3 agents/update.py --dry-run`, then without the flag. It writes only `data/live.json`.
   - The six explorer series and country outlines: `npm run refresh`.
   - The malaria layer: `python3 agents/rebuild_malaria.py`.
   - Anything else: write a script in `scripts/data/` that downloads from the named publisher and adds a record to `data/sources.json`.
2. Read the data diff. Check that the unit, year and definition match the label. Compare a few values, including the largest changes, with the publisher's own page.
3. List held, refused and surprising values for the human. Do not force them through.
4. Show the human the differences and wait for approval. Only then run `npm run hash`, which accepts the new files as the baseline.
5. Finish with the `atlas-check` skill.

Never edit `data/hexes.json` or `data/genomics.json` by hand. Genomics values come from `markkakembo/Genomics-plays`.
