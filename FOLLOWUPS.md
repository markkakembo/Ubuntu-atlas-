# Follow-ups

- The public site redistributes data under mixed terms. Afrobarometer, WHO and the Ibrahim Index allow non-commercial use; GeoEPR and EPR allow academic use. The ACLED, Pew and UN terms were not rechecked for this site.

- Never fill missing cells from national statistics.
- Seven existing ledger entries need review. `afcfta`, `decolonisation`, `nso`, `genocides` and `ebola` link to Wikipedia. `whc` mentions Wikipedia in the publisher field. `wikidata` uses the Wikidata query service. Prefer direct publishers after original records, usage rights and transformations are checked. No existing entries were replaced.
- Many original lens and legend citations are plain text, including genomics references in a separate ledger. Define explicit links and audit the publishers before enforcing those in the original map. Country explorer layer and legend citations share one checked ID.
- The English explorer has no reviewed translations yet. Verify screen-reader navigation, Arabic RTL, Ethiopic fonts, physical phone installation and updates with real users. A Lighthouse accessibility score cannot establish those.
- Verify the connected host, HTTPS installability, cache headers, cold and repeat visits, and preview Lighthouse results. Verify required checks on main. No branch settings were changed.
- News sources: RSF gives no usable outlet for Rwanda, Tanzania, São Tomé and Príncipe or Western Sahara. Most outlets have no website link yet, because the address has not been opened and checked. 7sur7.cd, opais.co.mz, Premium Times, Vanguard and News Diggers carried gambling links on 24 December 2026, so they are left unlinked. The text is in English only.
- The benchmark's data check (23 December 2026) found 10 of 1,668 national figures that no longer match the publisher, listed in `bench/README.md`. The Central African Republic GDP change is among those `agents/update.py` held for a person. Review the holds, and decide how the update crew should treat figures a publisher has withdrawn.
- The guide's `get_country` and `rank_countries` tools return no source. Add the ledger's publisher to each figure, then score the guide again.
- Routes: flights outside Europe have no open yearly source after 2019, and 803 airport pairs are known only from a 2014 list. Former sea routes cover sailing ships up to 1854; no open dataset was found for steamship and liner services of 1855 to 2000. Shipping lanes are modelled and stop near Africa.
- Routes: 45 railways have a status that OpenStreetMap contradicts, shown on each line. 55 Eurostat pairs and 14 pairs from the 2019 list use airport codes that OpenFlights does not have, and are left out. The words on the route layers are in English only.
- Routes: let the guide read them once the benchmark baseline is recorded.
