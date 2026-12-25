# Migration log · 2026-12-12

## 2026-12-24 · National Ask evidence

Added one-turn follow-ups, a second-country selector and copyable citations. Checked 55 × 43 menu combinations for consistency between the answer and citation. Verified manual copying when clipboard access is unavailable at 390 and 1280 CSS pixels. These are software checks. Publisher accuracy and reader task completion remain separate questions.

## Reference

Read the supplied instructions and the repository README. Checked out 1328bea. Added the supplied AGENTS.md first on a work branch. The unmodified `./fetch-hexes.sh` exited 22 with HTTP 404. No grid installed, no checksum success, no durable release. Original Gates 0–3 remain incomplete.

## Country explorer

After scope expanded, split the entry point from the original map. The viewer at `hex-map.html` differs from the original in its load-error handling. The new country explorer works without the grid. There was no data substitution, Astro migration, production deployment, Live-link update, or change to main.

- Imported 8,016 non-null observations covering 2000–2025 where available. Electricity 1,334, internet 1,297, water 1,313, clean cooking 1,350, urban population 1,404 and sanitation 1,318. Stored 55 country geometries. Ledger grew from 38 to 45 entries.
- Checked 21 canonical JSON hashes, 55 ISO codes, 2,293 advisor citations and the new layer/legend sources. Seven tertiary-source warnings remain. Tests deliberately substituted a missing source ID and removed an ISO in memory. Both threw as expected. The clean data passed.
- Clean `npm ci`, build of 87 files, 12 passing unit tests. Playwright ran Chromium over HTTP. The initial 390 px full-page capture varied during compositing. After waiting for fonts and images and warming the compositor, paired fixed-viewport captures matched byte for byte at 390×844, 1280×800 and 1920×1080. Repeated on a fresh install. This is same-build repeatability only.
- Exercised country selection, six indicators, chart gaps, search, export, copied link, offline reload, all flag decodes and simulated 404 recovery. Also opened a self-contained HTML export offline and verified 55 table rows, flag decoding, indicator changes and state on reload.
- Local mobile Lighthouse 13.8.0 measured performance 87, accessibility 100, best practices 100 and SEO 100. Local transfer was 529 KiB. These are not hosted measurements.
- [GitHub Actions run 49007936620](https://github.com/markkakembo/Ubuntu-atlas-/actions/runs/49007936620) passed the build, unit and browser steps and uploaded the site and screenshots. The deployment job was skipped. No configured host preview or live install test. The original map's pixel and numeric parity, legacy free-text source mapping, required PR checks and branch protection remain unverified.

# Data quality observatory · 23 December 2026

Added an offline coverage report at `quality.html` with links to the national explorer and WDI source entries. Across six series, 8,016 of 8,305 possible country-year observations are present. The remaining 289 cells stay missing. The report measures availability only.

On base 2f975f6 the build, 102 unit tests and 8 update tests passed. Chromium checks at widths of 320, 390 and 1280 pixels covered year fallback, source changes, missing records, search, country links and offline access from the installed explorer cache. Physical devices and production deployment remain unverified. No changes to data, guide or benchmark files.

# Combined build · 2026-12-23

Merged the country explorer (0f244a5) with the local focus, chat and update-crew work. The country explorer opens first; the updated map is `hex-map.html`. One conflict, in the map's start-up code, was resolved by keeping the explorer's recovery link and loading the new scripts first.

- 12 unit tests and 8 agent tests passed. Browser tests passed in Chrome on macOS with the grid installed, and without it, as in a fresh checkout.
- Data hash baseline regenerated for the corrected country, region, translation and ledger files, plus `data/live.json`. Rerun `npm run hash` after each reviewed agent run.
- Unverified: the chat and web check while signed in to claude.ai, GitHub Actions, and any hosted deployment.

The first GitHub Actions run (51364782395) failed: an agent test reads `data/hexes.json`, which was not in git. The owner approved adding the grid (SHA-256 037af88e..., 55,279 hexes). The explorer header now links to the full map.

Added a "Start here" row that opens four map layers by link (`hex-map.html?layer=<id>`), and visible notes on the genetics and GDP tile layers saying what they do not measure. The notes are in English only. Corrected the README's malaria wording: the survey is a consistency check, not independent proof.

Prepared the claude.ai page. In that frame the explorer hides Install and Copy link, skips the service worker and saves CSV through the host. The full map links back to the explorer, and older place links (`#uganda`) still open the full map. Checked in a private copy: the explorer loads, a Start here link opens its layer, and the chat is switched on. Not checked: a chat answer, a CSV save, and the public page.

# National guide evidence · 23 December 2026

On 2f975f6, added source records and a lookup panel in the guide. The built page returned 2,156 national snapshot entries, 8 held for review and 201 missing across 43 indicators and 55 members. In Chromium a simulated exchange displayed both individual and ranked lookups at 390 and 1280 pixels. Two 2024 Uganda queries (SP.DYN.LE00.IN and HWF_0001) each returned one matching record at tool precision. The build, 106 unit tests and 8 update tests passed. No real model answer was evaluated. No data files changed.

# Antigravity and ChatGPT setup · 2026-12-23

Added `docs/antigravity.md`, `docs/chatgpt.md` and three skills in `.agents/skills/`. Corrected the architecture section of `AGENTS.md`, which still described `index.html` as the whole application with no `package.json` and no tests. No site code, data or test changed. Codex CLI 0.180.0, signed out, put `AGENTS.md` and all three skills in the prompt it builds. Not checked: a task run in Codex, which needs a ChatGPT sign-in, or loading the setup in Antigravity, which needs a Google sign-in.

# Local paired evaluation

Compared 2f975f6 and dd12a2a with 48 paired prompts and 96 CPU generations. The 32 numerical questions yielded 7 versus 27 first-number matches and zero full passes in either arm. Scoring replay was identical. See `bench/local/README.md` for selection, caveats and reproduction. No production AI run or site change.

# Public site · 2026-12-23

Prepared the site for GitHub Pages at `/Ubuntu-atlas-/`. Added `checks.html`, which shows the results of the run that published it, a row of links under the explorer, and a link to claude.ai where the chat is off. Local run: 14 unit, 8 agent and 11 browser checks passed, with the browser tests now served from the same subfolder as Pages. Not checked: the live site, which needs the Pages setting and a publish run.

# Guide benchmark · 2026-12-23

Added `bench/` and `scripts/data/bench_reference.py`: 250 questions, expected answers from the World Bank and WHO, a runner that drives the shipped page, and rule-based scoring.

- 1,658 of 1,668 figures the guide can look up agree with the publishers.
- With a scripted stand-in for the model, a run that reads the tools correctly scored 100 of 100 on accuracy, and one that returns nothing scored 0 of 100. These test the scorer and say nothing about the guide.
- Unverified: the guide's own scores, latency and cost. No API key was available.

# Guide benchmark, baseline v1 · 2026-12-23

Reworked the scoring, accounting and reports in `bench/` before any model was asked. The questions and reference figures are unchanged; `spec.json` gained a unit for each indicator.

- Fixed: a refused answer was counted both in the rates and as not scored, and a run with one refusal could never be complete. Each of the 330 planned responses now has one of seven statuses.
- Added: unit and citation checks, a frozen setup, a record of every request, a 12-question pilot with a cost estimate, a report with ranked failures, and a review file with 24 successes drawn by seed.
- Simulated with a scripted stand-in, never a real model: a pilot, a run stopped by a $5 limit at $4.59, and its continuation gave 330 responses, none asked twice after finishing. Scoring the saved answers again gave identical files.
- Unverified: every score, latency and cost of the real guide, and the GitHub workflow, which can only start once it is on `main`.

# Election results · 2026-12-24

Added an Elections group to the full map (president's first-round vote, winning margin, turnout, largest party's seats) and a results block in each country panel with dates, names, votes and source links. `scripts/data/elections.py` reads IFES ElectionGuide, IPU Parline, V-Dem v16 and seven documents from election commissions and courts, and writes `data/elections.json`.

- 51 countries have a direct national election since 2010. Eritrea, Somalia, South Sudan and Western Sahara have none in these sources.
- 42 elect a president. 39 have a result: 22 from ElectionGuide and 7 from commissions or courts (Benin, Cabo Verde, Congo, Côte d'Ivoire, Mozambique, Uganda, Zambia), all with names and votes, and 10 from V-Dem with first-round shares only (Burundi, Gabon, Ghana, Guinea, Malawi, Niger, Nigeria, Rwanda, Tanzania, Chad). 40 of 51 have parliament seats and 38 have turnout.
- 3 presidential results are blank. Guinea-Bissau has no declared result. The Central African Republic and DR Congo are withheld because the final official result differs from what the sources hold, and no official document was found online.
- In the seven documents, candidates add up to the valid votes and every printed percentage fits. Zambia prints shares of all votes cast (59.13% for the winner); the atlas shows the share of valid votes (60.64%), as elsewhere. Zambia's 226 constituencies add up to its national table. Benin's figures are in the ruling of 16 April 2026, and the ruling of 23 April declared the winner definitively elected without new figures. Mozambique's ruling is a scan, read by text recognition. Cabo Verde's own totals are one vote apart.
- Also withheld: Ghana's turnout (since updated), Libya's 2014 turnout (round-number estimates), Guinea-Bissau's turnout, Rwanda's vote count (it does not match its own percentage) and Tanzania's seats (more won than at stake).
- ElectionGuide and V-Dem agree within 0.5 points except for Algeria (84.30 and 94.65) and Namibia (58.07 and 57.00), apart from the withheld Rwanda. Algeria's page links to the official gazette. ElectionGuide is used for both.
- Not checked: each figure against its electoral commission. 11 presidential results link to one. ElectionGuide does not name it on the other pages.

# Rail, sea and air routes · 2026-12-24

Added `data/routes.json` (1.5 MB), `js/routes.js`, `scripts/data/routes.py` and `scripts/data/routes_osm.py`, and six ledger entries. 1,309 railway entries in 44 countries: 69,803 km in use, 18,514 km closed, 8,466 km being built or repaired, 10,061 km planned, 8,105 km not confirmed. 175 seaports, 581 stretches of shipping lane, 426 ferries, 1,191 logbook passages from 1662 to 1854. 2,052 airport pairs: 368 with seats reported in 2024, 1,387 last known up to 2019, 247 former, 50 moved.

- Four Eurostat figures were fetched again one at a time and matched: Paris CDG to Algiers 2024 (1,346,914 seats), Lisbon to Luanda 2024 (644,266), Istanbul to Cairo 2024 (874,957) and Rome to Tripoli 2010 (292,410).
- Mapped length in use against the World Bank's national route length: Gabon 654 and 648 km, Ivory Coast 648 and 639, Algeria 4,622 and 4,000, South Africa 19,548 and 20,953. Ghana (144 and 953) and Senegal (207 and 906) differ because most of their lines are now closed or being rebuilt; the World Bank figures there are from 2006 and 2004.
- The port source writes 0 calls where it has no record, including at Port Elizabeth. Those are stored as missing.
- Not checked: whether each "in use" railway runs today, and seaport figures against IMF PortWatch itself.

# Local news sources · 2026-12-24

Added a news block to the tile, city and country panels of the full map: 157 outlets in 51 countries, 47 with a checked website, and a stated reason for the other 4. `scripts/data/news.py` read all 54 RSF pages and the 2026 index, and stops if a listed name or quoted remark is missing. State, private and independent labels were set by reading RSF's text; the script does not check them. Ran the build, 16 unit, 8 agent and 12 browser checks, and looked at the panel at 1280 × 800 and 390 × 844. Not checked: whether each outlet is still publishing, where it has no link.

# Minerals and 3D land · 2026-12-24

Added a Minerals button with a filter by metal, a card for each deposit, and a 3D view of any layer with side view, cut, turn and height controls (`js/minerals.js`, `js/relief.js`). Links can open them: `hex-map.html?view=3d&minerals=rare#ethiopia`.

- No data file changed.
- 97 unit tests, 8 agent tests and 12 browser checks passed. One browser check compares over 1,000 tiles of DR Congo with the tile found under the pointer, and requires more than 97% to match.
- One 3D frame of the whole continent took about 0.32 s on a machine with no graphics card. Not measured on real hardware.
- Unverified: a physical phone, Safari, and the claude.ai copy, which this repo cannot update.

# Newer mineral data · 2026-12-24

Added `scripts/data/minerals.py`, `data/minerals.json` (3,164 sites) and one ledger entry, from the [USGS compilation for Africa](https://doi.org/10.5066/P97EQWXP): 1,190 deposits, 881 mines and quarries, 1,093 exploration sites.

- All 1,174 mine capacity rows, including the empty ones, match the USGS file one for one.
- 770 deposits share a name with the earlier import of the 2005 list. Their median distance is 0.0 km. 21 are more than 1 km apart; most of the far ones are different places with the same name.
- Seven sites have no tile: they lie offshore, or more than 40 km from a tile of the country the source names.
- Unverified: whether any mine still operates, and a real answer from the guide using its new tool.

# Guide benchmark expanded · 2026-12-24

Added 20 election, 15 mineral and 18 unanswerable questions, for 303 questions and 383 responses. Expected answers come from `scripts/data/bench_elections.py` and `bench_minerals.py`, which read the publishers and never the atlas's figures.

- All 83 election figures on which the two scripts overlap match `data/elections.json`. The 35 new questions with a figure were answered correctly by a scripted stand-in that reads the guide's tools.
- Eleven election figures were left out because ElectionGuide and V-Dem differ by more than 0.5 points.
- Unverified: every score of the real guide. No model has been asked.

Published by [run 51387127322](https://github.com/markkakembo/Ubuntu-atlas-/actions/runs/51387127322), which compared six live files with the tested ones.

Added the guide server in `guide/`, switched off. Tested in Cloudflare's local runtime with a stand-in for the Claude API: streaming, tool calls, refused origins, malformed and oversized requests, an overloaded API and the per-minute limit. Not tested: real Claude, a deployed server, or real costs.

### 2026-12-24 · Integrate #6 with the national lookup

Resolved the guide branch against current map controls and seven tools. Added js/national-ask.js and tests. Checked mobile and desktop layouts and compared all 55 × 43 menu combinations against the bundled record reader, including missing sources. This checks display consistency only. No new publisher validation or live model evaluation. GUIDE_URL remains empty.

### 2026-12-24 · Themed "Show me" menu on the full map

Replaced the 63-entry dropdown with a menu of eight themes, a search box and a small picture of every map (`js/menu.js`). No data, translation, guide prompt or tool changed.

- The browser test checks that each layer (67 with the weather maps) has exactly one theme, that an unknown layer still appears, and that picking, searching, switches, Escape and a 390 px wide screen work. The guide prompt test still matches.
- Looked at in English at 1280 × 800 and in English and Arabic at 390 × 844.
- Unverified: a real phone, Safari, and a screen reader.

# Weather, drylands and hazards · 2026-12-24

Added `data/climate.json` (4.4 MB, about 1 MB compressed) and `data/hazards.json` (0.17 MB), `js/climate.js`, three scripts in `scripts/data/` and seven ledger entries. Both files load only when first needed. Four layers (temperature, rainfall, wind, deserts and drylands), five overlays (winds, deserts, cyclones, tsunamis, tornadoes), a month picker, and blocks in the place and country panels.

- 8,463 weather cells, 2,597 wind arrows, 26 named deserts, 167 cyclones since 1980, 300 tsunami measurements from 48 events, 37 tornadoes of which 27 have a position. 30 doubtful tsunami records were left out.
- Against WorldClim 2.1 (1970 to 2000), over 55,264 tiles: average temperature differs by a median of 1.0 °C in January and 0.9 in July (correlation 0.97 and 0.98); the daily high by 1.0 and 1.1 °C. 5% of tiles differ by more than 2.8 to 4.4 °C.
- Wind speed is about 1 m/s higher than WorldClim on average, with a correlation of 0.74. The sources disagree here, so read wind as a pattern rather than an exact speed.
- WorldClim was used only to check. Its terms do not allow redistribution, so none of its figures are in the repo.
- Unverified: wind direction against a second source, each tornado against its original report, a physical phone and Safari.

# Benchmark frozen again · 2026-12-24

Re-froze `bench/freeze.json` after the weather and hazard files. Only `data_sha256` changed. Corrected how the scorer reads source records. A scripted answer built from each of the 100 numeric questions' own records scored a supported publisher and no invented figure on all 100. The repeated data check gave the same 1,658 of 1,668. Build, 128 unit tests and 8 agent tests passed. No model was called, and the guide is still unscored.

# Minerals and 3D view on phones · 2026-12-24

Reproduced at 320 × 568: a tap on 3D view hit the "Show me" menu above it. At 390 × 664 the buttons worked but were 29 px high, and the panels covered most of the land. The browser run now taps both, the side view, the sliders and the options at both sizes. Unverified: a physical phone and Safari.

# Automatic publishing · 2026-12-24

The Atlas workflow now also runs on every push to `main` and publishes if all tests pass. Not checked before the merge: the first automatic run, because it can only happen on `main`.

# One interface for Map and Trends · 24 December 2026

Moved the map's shared styles to `shell.css` and rebuilt the explorer page, now called Trends, on them. Trends projects its country outlines to the map's grid; all 500 cities in `data/cities.json` land within 0.2 km of their stored grid positions. Existing addresses, including `#uganda`, `?layer=` and the explorer's own shared links, are unchanged.

- Build, unit, agent and browser tests passed. New browser checks compare the computed styles of both views and follow a country and figure from Trends to Map and back. Layout looked at from 320 to 1440 pixels wide.
- No change to data, translations, or the guide's prompt and tools.
- Retested with the Show me menu, weather, minerals and 3D view merged in, from 320 to 1440 pixels wide.
- Unverified: physical phones, the live site and the claude.ai copy.

# Logo · 2026-12-24

Replaced `icon.svg`, `icon-192.png` and `icon-512.png`. Build, unit, 8 agent and browser tests passed, and both pages were viewed at 1300 and 390 px wide. The black outline reaches 4.3:1 or more against each band, and the bands 3.5:1 or more against the site's dark backgrounds. Unverified: the icon installed on a physical phone, and whether a similar mark is already registered.

# Street map view · 24 December 2026

Added `js/street.js` and a Street map button. On the grid projection, all 500 cities land within 0.2 of a pixel or kilometre of where MapLibre and the stored grid put them. Looked at with live tiles at 1280 × 800, 800 × 640 and 390 wide: Africa, Kenya with railways and minerals, streets of Kampala and Cairo, French and Arabic names. The browser run uses a stand-in style, so it does not depend on OpenFreeMap; it covers the colours, tapping, isolation, the remembered choice and a loading failure.

- No change to data, translations, or the guide's prompt and tools.
- Unverified: physical phones, Safari, the location button, and speed on slow connections.

# Publishing can be tried again · 24 December 2026

The run for the street map (51616028027) passed its tests, but the publish step looked for its upload 0.3 seconds after it finished and did not find it. The second attempt failed because two uploads then had the same name. Each attempt now uses its own name and waits 15 seconds first. Not checked before the merge: the publish step runs only on `main`.

# Western Sahara shown whole · 24 December 2026

Ran `scripts/data/western_sahara.py` once. 324 tiles moved from Morocco to Western Sahara.

| | Western Sahara | Morocco |
| --- | --- | --- |
| Tiles | 168 → 492 | 1,085 → 761 |
| Area on the grid, km² | 90,933 → 266,304 | 587,273 → 411,905 |
| Population | 579,729, unchanged | 38,430,765, unchanged |
| Airports · ports | 1 · 1 → 3 · 2 | 18 · 8 → 16 · 7 |
| Major mineral deposits | 0 → 1 | 43 → 42 |
| Mapped power stations, MW | 0 → 50 | 8,557 → 8,507 |
| Cropland · forest · bare desert, % | 0 · 0 · 99.6 → 0 · 0 · 99.0 | 11.2 · 2.8 · 63.7 → 16.0 · 4.0 · 48.8 |

The land-cover method was checked first against the four regions as they stood: it gave 96.6, 97.4, 98.9 and 99.6% bare ground where the atlas had 96.8, 97.5, 99.0 and 99.6%. The new hash of `data/hexes.json` is in `scripts/validate.mjs` and `AGENTS.md`. `npm run refresh` keeps the new outlines; it was not run. Not tried on a physical phone or in Safari.

# Names of water and zoom buttons · 24 December 2026

Names of oceans, seas, gulfs, lakes and rivers on the Map now grow and shrink with it. On a phone 390 px wide, "South Atlantic Ocean" had run over Angola and Namibia at the opening zoom; it now stays over water. Added + and − buttons to the hexagon map and the 3D view, 44 px each, and raised the street map's own buttons from 29 px to 44 px on touch screens. Tapped with an emulated touch screen at 390 × 664 and 320 × 568, in the flat map, minerals, 3D and the street map with live tiles.

- No change to data, translations, or the guide's prompt and tools.
- Unverified: physical phones and Safari.

# Browser test waits for the Map to open · 25 December 2026

Run 51694143679, for the names of water and zoom buttons, stopped at the test of links from Trends, so nothing was published. The test waited for the loading message to be hidden, which is already true on Trends, because it has none. With the Map's page delayed by 400 ms, all three buttons it checks read "false"; waiting for the message to exist first, all three read "true". The same wait was added at the three places that open the Map from Trends. No change to the site.

# Cross-section across the 25 km grid · 24 December 2026

Added an interactive cross-section tool (`js/slice.js`) with hooks in `hex-map.html`, `js/street.js`, `js/relief.js`, `js/focus.js`, `js/climate.js` and `index.html`. In `tests/browser.mjs`, consolidated the `#loading` attach-before-hide waits from PR #32 into `mapReady()`, extended it to the `#uganda` redirect, labeled the start-link assertion and cleared `afciv-base` after each iteration.

- Measured presets on the stored 25 km grid (great-circle km, no interpolation across water or missing values):
  - `rift` (Pointe-Noire to Mombasa): 3,084 km, 166 tiles, 6 countries, −103 to 1,946 m, 7.1 million people, 4 mineral sites, 1 coastal tile below 0 m.
  - `sahara` (Algiers to Lagos): 3,372 km, 160 tiles, 5 countries, 1 water gap, 14 to 1,222 m.
  - `horn` (Khartoum to Djibouti): 1,230 km, 60 tiles, 3 countries, 2 water gaps, 142 to 2,891 m.
  - `cape` (Cape Town to Dar es Salaam): 3,699 km, 189 tiles, 6 countries, 53 to 1,556 m, 44 mineral sites.
  - `sahel` (Dakar to Nairobi): 6,231 km, 300 tiles, 12 countries, 9 to 2,212 m, 16 mineral sites.
- Verification: `npm run build` (55 countries, 71 sources, 29 hashes, 119 files in `dist`), `npm test` (149 tests across 12 files, including 5 new tests in `tests/slice.test.mjs`), `npm run test:agents` (8/8). Playwright browser checks passed all 25 checks with 0 `pageerror`s (run in two parts locally because software WebGL hit the 10-minute background limit after check 21, using a 35 s initial timeout for the slow post-offline Chromium transition in this VM). Visually inspected captures at 1280 × 800 (`slice-desktop.png`, `slice-3d-cut.png`), 390 × 844 (`slice-phone.png`) and 320 × 568 (`phone-side-320.png`). Verified rotated `apply3dCut()` plane alignment on both `rift` and `sahara`.
- No change to `data/`, `i18n/`, `guide/` or `bench/`.
- Unverified: physical phones, Safari, screen readers, and the claude.ai copy.
