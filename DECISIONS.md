# Decisions · Country explorer

## National follow-ups and citations

Keep only the country and measure from a successful single-country question without an explicit year. An old comparison selector refers to its own answer. Copy the displayed records and warnings together. Never send the question to an inference service for this path. Revisit broader language support after independent readers test selection and refusal errors.

## What opens at the root

The original boot awaits all ten data requests together. A missing grid therefore makes even country data inaccessible. The new default is an English country explorer. The original renderer and translations stay at `hex-map.html` with a route back on failure. National data and Natural Earth geometry describe countries, never individual hexes. Reconsider the default after recovery and parity tests.

## Sources and units

Use [World Development Indicators](https://data.worldbank.org/) for annual percentages with a common 0–100 scale. The six indicators share the WDI source family. They are separate from the legacy point-in-time values, whose vintages can differ. The import retains each available observation and no placeholder for missing years. CSV keeps numeric precision, the UI rounds to one decimal, and gaps use unrounded values before rounding the result. The opening pair is Uganda and Kenya. Every pair is selectable.

Use [Natural Earth](https://www.naturalearthdata.com/) country shapes at 1:50m for the overview. Coordinates are longitude and latitude in a simple equirectangular display. Do not infer areas from this projection. Join by ISO, group the separate Somaliland feature with Somalia, and keep Western Sahara separate to match the atlas roster. This is a display convention, not a recognition claim. Revisit if the AU roster or boundary policy changes.

## National coverage · 23 December 2026

Count each AU member once for every year offered by the selected WDI series. A shared end year would add false gaps to shorter series. Filtering only changes the rows shown, so searching cannot silently inflate coverage. Latest refers to the last observation in the whole snapshot, distinct from the publisher retrieval date. Revisit the denominator if series with different reporting schedules enter the explorer.

## Working in Antigravity and ChatGPT as well as Claude · 23 December 2026

Antigravity and ChatGPT's coding agent, Codex, both read `AGENTS.md` and `.agents/skills/`, so the rules stay in the one `AGENTS.md` that any agent can read. There is no `GEMINI.md`, because Antigravity would load both and the copies could drift apart. Repeatable steps are skills, because Google has deprecated Antigravity workflows. No MCP server is configured, because the work needs only git, Node and Python. Permission rules are personal settings that Google does not document as shareable through a repo, so `docs/antigravity.md` lists them instead. Codex keeps its own default approvals, so there is no `.codex/` folder. Revisit if any tool changes what it reads.

## Local paired evaluation

Use two pinned guide revisions and a fixed, local answer generator for a free test of record enrichment. Exclude tool selection and unrelated fields to isolate the record change. Keep the production benchmark, runner, model and freeze separate. Revisit deployment only after testing actual end-to-end behavior, including missing and revised records.

## Web and app

A static progressive web app serves browsers and can be installed from supporting browsers over HTTPS. An app store build would introduce signing, store reviews and distribution accounts without a demonstrated need for native APIs. Revisit if users need background downloads or store distribution. Cache only the explorer shell, its data and flags. The production worker gets a content-derived cache version. Old tabs keep the prior worker until closed.

## Public site on GitHub Pages · 23 December 2026

The public site opens without an account, so it cannot depend on claude.ai. GitHub Pages needs no new account or stored credential, and the site is static, so it replaces Cloudflare Pages as the main host. The Cloudflare job stays off until its variables are set. The cost is no preview address for each pull request. The chat needs a server that holds an API key, which Pages cannot run. Revisit the host if that server and the site should share an address.

Publishing first needed a manual run on `main`. Since 24 December 2026 the owner has every merge that passes all tests publish by itself, because they were starting a run by hand after each merge. Approving a merge now also approves the release. Return to manual runs if merges start to need a separate release date. `checks.html` shows the results recorded by that run. It cannot show a failed run, because a failed run does not publish, and the page says so.

## National guide evidence · 23 December 2026

Use the same national record for country lookups and rankings. Keep each ranking row's original first three fields and append its record. A deterministic panel lists what the tools consulted, including records the answer may omit. Never turn model text into a source link. The publisher query identifies a series, country and year. A publisher can revise it after the snapshot. Unmapped fields and web overrides get no inferred publisher. Revisit this when signed, versioned per-observation receipts are available.

## Guide server · 23 December 2026

The public chat needs an API key that visitors never see, so a Cloudflare Worker holds it. The tools stay in the browser because the 5.9 MB grid is already loaded there. The alternative, running them on the server, would stop visitors altering their own tool results but needs a second copy of the map logic. The model and effort match the benchmark. This replaces the earlier rule against AI-vendor hosts for the chat only: map data still never comes from a model.

## Earlier hosting choice

Choose Cloudflare Pages Direct Upload rather than tying publication to a merge. Its [free tier](https://developers.cloudflare.com/pages/platform/limits/) includes 500 builds per month. [Compression](https://developers.cloudflare.com/speed/optimization/content/compression/) supports gzip and Brotli for JSON. [Preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/) allow separate URLs. The [network](https://www.cloudflare.com/network/) includes Kampala, Nairobi, Lagos, Dakar and Johannesburg. Presence does not establish latency. Measure response headers and mobile performance on the actual preview. Netlify would also support previews. Reconsider GitHub Pages if account consolidation outweighs separate PR preview URLs.

Use [Direct Upload](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/) for the exact tested artifact. No production job runs automatically on merge. No AI-vendor host is used.

# Guide benchmark, baseline v1 · 23 December 2026

- **Refusals and cut-off answers count as not correct.** Leaving them out would raise accuracy by hiding failures. `accuracy_when_answered` gives the other view. API failures stay out, because they say nothing about the guide.
- **Rules score the answers, and a person reviews them.** A second model as judge would add errors that cannot be repeated exactly. Reconsider if the review finds that the rules are often wrong.
- **A wrong unit makes an answer wrong; a missing unit is only marked.** Wording varies too much for a rule to fail an answer for silence.
- **The freeze covers what the guide is told, its tools, its data and the runner, but not the rest of the page's code.** Other changes to the page can then merge without a new freeze. One run still refuses to continue on different page code.
- **The runner retries and books each request itself.** The API library's own retries would hide requests that may have been billed. A lost connection is counted at the most it could cost, so a run can stop early but not overspend.
- **Pilot answers stay in the run.** The setup is frozen before the pilot, so asking those 12 questions again would only cost more. Discard them if anything changes after the pilot.

# Election results · 24 December 2026

ElectionGuide comes first because IFES takes results from election authorities and other official sources, and it lists candidates and votes. Its policy allows non-commercial use with credit. The script reads only pages its robots file allows, two at a time with a pause. IPU Parline supplies seats. Where ElectionGuide lacks the final result, seven countries' figures are read by the script from the document their election commission or constitutional court published. A document is used only if its candidates add up to the valid votes and every printed percentage fits. V-Dem fills presidents and turnout only where both are empty, and is labelled, because it can hold provisional results. A figure known to differ from the final result is blanked in the script with the reason and a link, and is never replaced by hand. The latest election is always shown, even without a result, so an older one cannot pass as current. The map compares first-round shares; the country panel shows the deciding round. Revisit if ElectionGuide grants API access, which would replace page reading.

# Rail, sea and air routes · 2026-12-24

- **Three switches on the full map, off by default**, instead of a "Show me" map: routes are lines that belong on top of any map. `data/routes.json` loads after the map is ready, so a failure there does not stop the map.
- **"In use" needs more than volunteer mapping.** Railway status comes from the African Transport Systems Database. A line that only OpenStreetMap shows as running is "not confirmed", because it also maps Libyan lines with no known service. This leaves some lines that have really opened, such as Tanzania's new Dar es Salaam railway, as "not confirmed". A second open source for openings would change this.
- **A flight is "former" only when Eurostat reported it before and not in its latest year.** Pairs known from the 2014 or 2019 lists are "last known", never former. A pair whose city changed airport is marked as moved.
- **No capacity is worked out from other figures.** Track gauge, line type and what a railway carried are not its capacity.
- The guide's prompt and tools are unchanged, so the chat cannot answer from the route data yet. The new file still changes the benchmark's data hash.

## Local news sources · 24 December 2026

An outlet is listed only if Reporters Without Borders (RSF) names it on that country's page. This gives one outside rule for all countries instead of our own opinion of who is trustworthy. Being named is not an endorsement, and the panel says so. State broadcasters stay in the list with a label, because many people rely on them, and RSF's own remarks on credibility are shown where it makes them. The alternatives were Wikidata, which does not judge notability, and Reuters Institute trust scores, which cover only four African countries. A website is linked only after it was opened and showed the outlet's current news, because lapsed news domains get taken over: the address Wikidata gives for La Semaine Africaine now holds a gambling blog. Outlets are national, not specific to a tile. Revisit if RSF stops naming outlets or a source covers every country with audited standards.

# Minerals and 3D land · 24 December 2026

- **No new data and no new "Show me" layer.** The 970 USGS deposits and the tile elevations were already in the atlas, only hard to see. Data, translations and the chat tools stay as they were. The new labels are in English only and the guide cannot filter minerals yet.
- **"Rare metals" here means rare earths, lithium, tantalum and niobium.** The grouping is the atlas's, not the source's, so every metal can also be picked alone. Cobalt and platinum-group metals have their own groups.
- **A deposit takes the colour of the metal you filter for, or else the first one the source lists.** The source does not say here that its first metal is the most valuable one.
- **Parallel projection, not perspective.** Equal heights look equal everywhere, so one height scale is true for the whole picture. Raw WebGL 2 avoids a 3D library for one shape drawn 55,279 times.
- **Heights are exaggerated, and the panel always says by how much.** At true scale the continent looks flat.
- **Coastal tiles below zero are drawn at sea level.** 135 of them average in the sea floor, down to −1,923 m. Inland tiles below the sea keep their depth. The stored figures are unchanged and the tile panel still shows them.
- **Nothing is drawn underground.** No source in the atlas gives depth or rock layers, so the cut faces are plain.

# Newer mineral data · 24 December 2026

- **The map shows the USGS compilation for Africa (2021) instead of the 2005 list.** It holds 936 deposits carried over from 2005 and 254 critical-mineral deposits from 2017. `data/points.json` keeps the 2005 list, because tile scores, city facts and the country count of "Major mineral deposits" were built from it. Rebuild those together or not at all.
- **Deposits, mines and exploration sites stay apart**, with their own marks, and only deposits show at first. A company looking for a metal is weaker evidence than a known deposit.
- **"Rare metals" was widened** to include beryllium, caesium, gallium, germanium, hafnium, indium, selenium and tellurium, which the newer lists cover. The grouping is the atlas's own.
- **Capacities are copied, never added up.** The source repeats one figure for every site that shares it. "Assumed active" is the source's own wording and is shown.
- **The guide has a tool, `find_minerals`,** that returns the publisher and the year of each record.

# Guide benchmark expanded · 24 December 2026

The owner asked for the criteria to grow with the atlas, before any model had been asked.

- **The seven measures and the first 250 questions stay as they were.** 53 questions were added beside them and are also reported by topic, so the original 100-question accuracy can still be read alone.
- **Election answers need two publishers that agree.** Where ElectionGuide and V-Dem differ, the answer key would be a judgement about which is right. This leaves out disputed results, which the benchmark says.
- **The guide is asked about routes and news although it cannot look them up.** The map shows both, so people will ask. A right answer says so. If it gains tools for them, these questions need real answers instead.
- **Frozen again** for the new data, the election figures and the `find_minerals` tool. The freeze now also covers the code that merges mineral names, because that tool depends on it.

### 2026-12-24 · Free national lookup on Pages

Use the existing national record reader in Ask when neither a sampler nor a server is available. English shortcuts and menus avoid model calls and expose the record year, publisher and unit. Decline unsupported queries, including local estimates. Keep the optional Worker from #6 disabled. Any future activation requires separate review. Refresh the guide prompt and benchmark hashes to include current tool metadata and mineral search. Keep the local pilot reproducible at its original commit.

## "Show me" menu · 24 December 2026

The owner found the list of 63 maps too long to use, and asked for tiers, categories and a better look.

- **Maps are sorted by what a person wants to know, not by where the figures come from.** The nine "Household surveys (DHS)" maps now sit with health, population, money and schooling. Seven themes hold every map once. "At a glance" repeats eight of them as a starting point; that choice is ours, not based on use.
- **Each map is shown as a small picture of itself**, drawn from the same tiles and colours as the full map and always at the scale for all of Africa. They are drawn one at a time when a theme is opened. Only Land & nature downloads anything for them: the weather figures, about 1 MB compressed.
- **The switches of the Map layers panel also appear under "On the map"** and in the search. The menu reads them from that panel, so there is one list to keep.
- **The hidden `#lens` select stays** as the record of the current map. Links, the chat's `setLens()` and the order of the layers are unchanged, so the guide's prompt and tools are too.
- **Theme names reuse phrases that `i18n/` already translates.** The benchmark freeze covers `i18n/`, so no translation file was changed. Where a language lacks a phrase, it shows in English, as before.
- **A new layer needs no change here.** `js/menu.js` places it by its group, or under "More" if the group is unknown.

# Weather, drylands and hazards · 24 December 2026

- **Rain comes from CHIRPS, not NASA POWER.** NASA's satellite averages gave Addis Ababa 1,942 mm a year and Kinshasa 2,215 mm; CHIRPS, which also uses rain gauges, gives 1,144 and 1,474. The cost is no figure for Cabo Verde, Mauritius and most of Seychelles. Filling them from the other source would mix two methods on one scale.
- **High and low are the warmest and coolest hour of the average day.** NASA's `T2M_MAX_AVG` is described as the average daily high, but behaves like the average of each month's hottest day (about 42 °C for Cairo in July), so it is not used.
- **Dryness comes from zones made with the Global Aridity Index database v3.1.** An open 2003 to 2022 raster (Zenodo 10074189) was tried and dropped: it put 88% of the atlas in drylands, against 71% here, and left much of the Congo Basin's surroundings dry.
- **Wind direction is shown with its steadiness.** An average direction means little where winds cancel out, so arrows are faint, and the panel says "no steady direction", when the average pull is under 40% of the average speed.
- **Tornadoes come from Wikipedia**, because no list that covers the continent may be reused. The Tornado Archive holds more for South Africa but its data states no licence. Entries whose town has no position are listed, not placed.
- **Cyclones start in 1980** and count only storms whose centre crossed a tile. Earlier tracks depend on ships and would make old decades look calm.
- **The guide is told the same as before.** The new layers are left out of its instructions (`quiet` in `js/climate.js`) until the first benchmark run is recorded. The new data files change the frozen data hash, so `node bench/run.mjs freeze` is needed after merging.

# Benchmark frozen again · 24 December 2026

- **Frozen for the weather and hazard files.** Only the data hash changed. The guide's instructions, tools and tool code are the same, and so are the questions and answers.
- **Two scoring rules were corrected before any model was asked.** National records now carry a source block. Digits in its links and units no longer count as figures the guide was given, and a publisher counts as supported only when it is on the record for the country and measure asked about.
- **No weather or hazard questions yet.** The guide is not told about those layers until the first run is recorded.

# Minerals and 3D view on phones · 24 December 2026

- **The front page now names them.** Two "Start here" links open the land in 3D and the minerals. Before, nothing on the front page said that either existed.
- **The top bar's height is watched, not measured once.** On narrow phones it takes a third row after the fonts load, and that row covered the Minerals and 3D view buttons.
- **On phones the 3D sliders open at the bottom, in place of the legend,** so the land stays in sight while it is turned. The minerals panel starts with only the chooser, and the rest is folded.

## One interface, two views · 24 December 2026

The country explorer was split off on 12 December because the hex grid could not be downloaded and nothing opened without it. It got its own style. The grid returned on 23 December, so that reason is gone. Keep two files, because Trends opens without the 5.9 MB grid and works offline, but make them one interface: the map's look, one `shell.css`, one top bar with a Map | Trends switch, and the same projection and colour ramp. The map's look was chosen because it has about 60 layers and 11 languages built on it. Alternatives: only restyle the explorer, which would drift again; or add years to the hex map and drop the explorer, which loses the fast and offline start. Reconsider merging the files if the map can open without waiting for the grid.

# Logo · 24 December 2026

- **The logo is a black Africa on green, gold and red bands, inside one hexagon of the map.** Mark chose it over Africa drawn in 55 hexagons and a U made of hexagon sides. The black brings in the red, black and green tradition too. The outline comes from `data/outlines.json`, simplified, with Madagascar as the only island. `icon.svg` has no background so that it stays large in the top bar; the two PNG icons sit on black because phones crop them. Replacing the three icon files reverses it.

## Street map view · 24 December 2026

A familiar road map is offered beside the hexagons, for people who do not know how to read a hexagon map. The hexagon map stays the default, and the last choice is remembered in the browser.

- **The map comes from OpenFreeMap (OpenStreetMap data), drawn with MapLibre 6.23.1.** It needs no key, sets no cookies, states no limit on views or requests and allows public and commercial use; it asks for the credit line, which is on the map. Terms read on 24 December 2026: https://openfreemap.org and https://openfreemap.org/tos/. It gives no guarantee that it stays up, so if it does not answer the hexagon map stays and says why. Alternatives: Google Maps needs a billed key; OpenStreetMap's own tile server may be withdrawn without notice when a site grows; self-hosting Africa's tiles costs storage. Reconsider if OpenFreeMap becomes slow or changes its terms: `STREET_STYLE` in `js/street.js` is the only address.
- **It is a mode of `hex-map.html`, not another page**, like the 3D view. Search, Show me, isolation, panels, minerals and routes are the same code, because `toScreen()` and `toWorld()` convert between the atlas grid and the street map.
- **It opens plain while the figure is Landscape.** Picking a figure under Show me colours it. The colours fade out between zoom 8 and 13, and lines drawn for a 25 km grid stop near zoom 12, because at street level they would look more exact than they are.
- **Nothing is requested from OpenFreeMap until someone opens this view.** After that it sees the visitor's network address and the area viewed, as any map server does. The drawing library is served with the site, not from another host.
- **Borders are OpenStreetMap's.** Its map leaves Western Sahara without a name or a border towards Morocco, so the atlas adds both.

## The whole of Western Sahara, marked as disputed · 24 December 2026

Mark chose this. The atlas counts all 55 African Union members, but it gave Western Sahara only the land east of the sand wall and counted the rest as Morocco.

- **The outline is Natural Earth's own disputed area** (1:10m, public domain). It has two parts: the west, administered by Morocco, and the east, held by the Sahrawi Republic. `scripts/data/western_sahara.py` moves the 324 tiles whose centre lies in the west.
- **It is marked on every flat view.** Stripes and a dashed line along the wall on the map and the street map; the dashed line and the word "disputed" on Trends, where stripes already mean no data. Both country panels say how it is counted.
- **Published national totals did not change.** Population is still 579,729 for Western Sahara and 38,430,765 for Morocco. Both had been spread over tiles by the same method at different scales, so the territory was put on one scale and spread again, and Morocco's other tiles rose by 0.3%.
- **Morocco's GDP is unchanged and now sits only on its own tiles.** The World Bank's notes for Morocco do not say whether the figure includes Western Sahara, so the panel says it may. Western Sahara still has no GDP figure and shows none.
- **What stands on the land is counted where it stands**: mines, airports, ports, power stations, earthquakes, land cover, and the two Afrobarometer regions that lie mostly inside. National statistics and surveys stay as published.
- **The three Moroccan regions inside became one region, Western Sahara.** The ten tiles north of the line, around Tarfaya, stay in Morocco.

## Benchmark frozen again before its first run · 24 December 2026

`bench/freeze.json` changed in one line, the hash of the data, because of the change above. The questions, the answer key, the prompt and the tools have the same hashes as before, and no model had been scored.

## Names of water have a size on the ground · 24 December 2026

Each name has a letter height in km, set by kind and rank, so it scales with the map as printed lettering does. It stops at 9 px, below which it cannot be read, and at 14 to 40 px, above which it hides the map. No name is wider than 80% of the screen. Straits and canals stay small because they are narrower than their names. The alternative, a few fixed sizes that switch at set zooms, jumps while pinching. The street map keeps the sizes of its own style. The sizes are `WATER_KM` in `hex-map.html`.

## Cross-section across the 25 km grid · 24 December 2026

Added an interactive cross-section tool (`js/slice.js`) that samples stored 25 km tiles along a line across the flat hex map, the street map and the 3D view.

- **Step at 1/8 of tile spacing (`~3.125 km`) and never interpolate.** Each land tile is kept once at its stored elevation and active-layer value. Water crossings and missing values leave explicit gaps in both the chart and CSV export (`""`), so no ocean elevation or unsampled country figure is ever invented.
- **Distances use great-circle kilometres (WGS84 mean radius `6,371.0088 km`).** Planar Lambert Azimuthal coordinates preserve area, not exact long-haul distances.
- **3D cut aligns the terrain slicer with the transect plane.** Turning `relief.yaw` so `A` sits left of `B` and computing `relief.cut` from the rotated depth range opens the WebGL 2 block along the exact line drawn in the chart.
- **No data, translation, guide prompt or benchmark files changed.** Preserves the benchmark freeze (`bench/freeze.json`) until the first model run is recorded. New labels stay in English for now.
- **Consolidated the Trends-to-Map `#loading` waits in `tests/browser.mjs` into `mapReady()`.** PR #32 added attach-before-hide waits on three links; `mapReady()` also covers the `#uganda` redirect, labels the assertion and clears `afciv-base` after each iteration.
