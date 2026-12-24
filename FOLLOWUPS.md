# Follow-ups

- The public site redistributes data under mixed terms. Afrobarometer, WHO and the Ibrahim Index allow non-commercial use; GeoEPR and EPR allow academic use. The ACLED, Pew and UN terms were not rechecked for this site.

- Never fill missing cells from national statistics.
- Seven existing ledger entries need review. `afcfta`, `decolonisation`, `nso`, `genocides` and `ebola` link to Wikipedia. `whc` mentions Wikipedia in the publisher field. `wikidata` uses the Wikidata query service. Prefer direct publishers after original records, usage rights and transformations are checked. No existing entries were replaced.
- Many original lens and legend citations are plain text, including genomics references in a separate ledger. Define explicit links and audit the publishers before enforcing those in the original map. Country explorer layer and legend citations share one checked ID.
- The English explorer has no reviewed translations yet. Verify screen-reader navigation, Arabic RTL, Ethiopic fonts, physical phone installation and updates with real users. A Lighthouse accessibility score cannot establish those.
- Verify the connected host, HTTPS installability, cache headers, cold and repeat visits, and preview Lighthouse results. Verify required checks on main. No branch settings were changed.
- The benchmark's data check (23 December 2026) found 10 of 1,668 national figures that no longer match the publisher, listed in `bench/README.md`. The Central African Republic GDP change is among those `agents/update.py` held for a person. Review the holds, and decide how the update crew should treat figures a publisher has withdrawn.
- The guide's `get_country` and `rank_countries` tools return no source. Add the ledger's publisher to each figure, then score the guide again.

- Elections: the final presidential results of the Central African Republic (2025) and DR Congo (2023) stay blank until their courts' rulings can be found online. The 10 countries on V-Dem percentages could be read from their commissions' documents too, as seven already are. ElectionGuide shows the Gambia's vote due on 5 December 2026 as not yet held. ElectionGuide page changes can break the script; it stops when a country's list no longer parses. `data/elections.json` combines sources with different licences (IFES non-commercial, official documents with no licence stated, IPU CC BY-NC-SA, V-Dem CC BY-SA), so keep the source on each figure. The new labels are in English only.
