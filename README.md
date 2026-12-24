# Ubuntu Atlas

**[Open the public site](https://markkakembo.github.io/Ubuntu-atlas-/)**, no account needed. It has the country explorer, the full hex map, the sources and the [test results](https://markkakembo.github.io/Ubuntu-atlas-/checks.html) for the published version. Open [the full map](https://markkakembo.github.io/Ubuntu-atlas-/hex-map.html) and choose **Ask** for free, on-device national lookups. Pick a country and measure or try “Life expectancy in Uganda and Kenya”. This uses fixed English phrases and the Atlas snapshot. It cannot look up city values or choose historical years. The separate AI chat works on [claude.ai](https://claude.ai/artifact/Q15roaja36MZtt9g8vFDi1) for signed-in visitors.

Explore six World Bank time series across the 55 African Union members. Choose an indicator, move the year slider and select two countries. The searchable table includes small island states and missing observations. CSV exports contain every country and year for the selected indicator, including blank cells where no value was reported.

### Check a number

In **Map → Ask**, try “Life expectancy in Uganda”, then “And Kenya?”. Use **Compare with…** to select a second country and **Copy citation** to keep the measure, value, unit, observation year, publisher and source link together. A dated question, comparison or unsuccessful lookup clears the follow-up context. [Verify an answer or report a discrepancy](docs/verify-a-number.md).

## Run the site and app

Use Node 24, npm and Python 3. From a fresh checkout run:

```sh
npm ci
npm run build
npm test
npm run test:browser
python3 -m http.server 8000 --directory dist
```

Open http://localhost:8000/. For the installable app, use localhost or HTTPS and choose **Install**. Wait for the first complete visit before going offline. The installed app uses the same explorer. It does not bundle the original hex map for offline use. The explorer is in English. The original viewer retains the existing languages.

To work on the atlas with another AI tool, see the guides for [ChatGPT](docs/chatgpt.md) and [Google Antigravity](docs/antigravity.md).

## Refresh data

The committed snapshots build without contacting publishers. To refresh, run `npm run refresh` with Python 3 and curl. This fetches World Bank WDI and Natural Earth, joins to the existing ISO roster and writes `data/series.json`, `data/outlines.json` and new records in `data/sources.json`. Check retrieved dates, source digests, missing observations, licences and diffs before deliberately updating the baseline with `npm run hash`. Rerun all checks. Never hand-edit observations.

To add a percentage series, extend `SERIES` in `scripts/data/import.py` with its WDI code and label. The same source ID powers the legend and the source panel. Review unit, coverage and licence, then add tests for the new data shape if it differs. Do not put another unit on the percentage scale.

## AI guide benchmark

[`bench/`](bench/README.md) scores the map's AI guide on accuracy, hallucination, attribution, abstention, languages, reliability, latency and cost, using answers fetched separately from the World Bank, WHO, USGS and three election sources. `npm run bench:data` checks the guide's data without a key. The full hosted guide remains unscored. A [separate local pilot](bench/local/README.md) compares how a small model uses two versions of the national records.

## Delivery

The public site is on GitHub Pages. In the repository settings, under Pages, the source must be **GitHub Actions**. **Merging to `main` publishes the site**, as long as every test passes on the merged code. The Atlas workflow publishes the same files it tested, with their results at `checks.html`, then compares the live files with the tested ones. If a test fails, the site stays as it was. To undo a release, revert the merge on `main`. To publish again without a merge, run the workflow on `main` with **publish** selected. Keep the site non-commercial: some data, including Afrobarometer, is licensed only for that.

Cloudflare Pages is a second, optional host.

The Atlas workflow validates and tests every PR, and uploads the static site and screenshots. A same-repository PR can deploy a preview after the owner connects a Cloudflare Pages Direct Upload project whose production branch is `main`. Configure repository variables `CLOUDFLARE_PAGES_PROJECT` and `CLOUDFLARE_ACCOUNT_ID`, plus the restricted `CLOUDFLARE_API_TOKEN` in the GitHub environments. Protect the production environment with manual reviewers. Do not commit credentials.

The deployment checks the uploaded page and data and reports Lighthouse scores without a budget. Only after explicit production approval, dispatch the workflow on main with **publish** selected. Merging does not deploy to Cloudflare.

## Original hex atlas

The original site is preserved at `hex-map.html`. Its 25 km grid, `data/hexes.json`, is now in git, so a fresh checkout opens both. Do not substitute the national figures for hex data. Below is the original reference description, including its historical Live link.

**Africa in real data: all 55 countries on a 25 km equal-area hex grid.**

~50 data layers spanning population, land, economy, energy, health, epidemics, religion, ethnicity, governance, genomes and ancient migrations — every number traceable to a named source, in 11 languages.

Live: **https://claude.ai/artifact/Q15roaja36MZtt9g8vFDi1**

## What makes it different

- **Africa on African terms.** The 55 African Union members are the units. AU regions, the regional economic communities, AfCFTA status, the Ibrahim Index, Afrobarometer and national statistics offices are primary sources, not afterthoughts.
- **One grid, one vintage.** Every source lands on the same 25 km hexes. Population is calibrated to UN WPP 2024, with national censuses shown alongside so the gaps between them are visible rather than smoothed away.
- **Subnational where the data exists.** DHS by survey region, Afrobarometer by region, malaria at ~5 km, conflict by province.
- **Traceable.** Every layer names its source in the legend; every advisor sentence cites one. No number in the build is model-generated.
- **Honest about limits.** Sample sizes on survey data, contested classifications labelled as such, and a published list of what the map does not know.

## The grid file

`data/hexes.json` (5.9 MB, 55,279 hexes) carries the grid itself: axial coordinates, population, elevation, terrain class, cropland and tree cover, modelled yields, and the DHS and malaria values joined to each tile. `npm run validate` checks its SHA-256. The data keeps its sources' own terms, some of which are non-commercial or academic only.

## Layout

```
shell.css           the look shared by every page
hex-map.html        the original application: markup, styles and canvas renderer
data/meta.json      grid spacing, terrain classes, lens rules, agent ledger, verifier output
data/countries.json the 55 countries: indicators, almanac, advisor briefings
data/regions.json   858 admin-1 regions
data/cities.json    cities with districts, institutions, deposits and heritage
data/peoples.json   Afrobarometer survey regions and GeoEPR ethnic homelands
data/points.json    power plants, mines, airports, ports, earthquakes, wonders
data/landmarks.json rivers, lakes, rifts, forest blocks, dense-population clusters
data/meta.json      also holds the outline and dividing line of Western Sahara (written once by scripts/data/western_sahara.py)
data/climate.json   typical weather by month, wind arrows, dryness, deserts (written by scripts/data/climate.py)
data/hazards.json   cyclones, tsunamis and tornadoes (written by scripts/data/noaa_hazards.py and tornadoes.py)
data/routes.json    railways, sea routes and flights, in use and former (written by scripts/data/routes.py)
data/sources.json   the source ledger
data/live.json      newer official figures laid over the build (written by agents/update.py)
js/focus.js         isolating a country or city, camera, search, side panel
js/street.js        the street map view (OpenStreetMap data from OpenFreeMap, drawn by MapLibre)
js/relief.js        the 3D view of the land, with a side view and a cut
js/minerals.js      deposits, mines and exploration sites: colours, filter and cards
js/ask.js           the chat and the tools Claude may use
js/crew.js          the Data updates panel and the web check
js/climate.js       typical weather, winds, drylands and recorded hazards
js/routes.js        drawing, labels and country lists for railways, sea routes and flights
agents/             the update crew, the malaria rebuild, and tests
data/news.json      local news outlets RSF names in each country (written by scripts/data/news.py)
data/genomics.json  allele frequencies, F_ST results, migration corridors
data/elections.json latest national elections (written by scripts/data/elections.py)
i18n/*.json         ten translations; English is in the page
flags/*.svg         55 national flags
```

## Keeping the figures current

```sh
python3 agents/update.py            # official sources, no language model: writes data/live.json
python3 agents/update.py --dry-run  # same, writes nothing
python3 agents/rebuild_malaria.py   # malaria layer from the Malaria Atlas Project raster
python3 -m unittest agents/test_update.py
```

Scouts read the World Bank, WHO figures via Our World in Data, and USGS. The verifier first proves each series is the one the build used, by comparing the same year across countries, then refuses anything older, impossible or falling where it cannot, and holds big jumps for a person. The build files are never edited, so an update can be undone by deleting `data/live.json`.

On claude.ai, signed-in viewers can also ask questions (**Ask**) and run a web check of one country (**More > Data updates**). Claude finds those figures, a second blind lookup must agree, fixed rules filter them, and only an editor can save one for everyone. Saved figures are marked and link to their page.

## Weather, drylands and hazards

Under **Weather & climate**: temperature, rainfall, wind, and deserts and drylands. The first three can be shown for a whole year or one month. They are averages for 2001 to 2020, not a forecast. The layers button adds winds, desert names, cyclones since 1980, recorded tsunamis and notable tornadoes. Tornado records are very incomplete, and the page says so. `scripts/data/climate.py`, `noaa_hazards.py` and `tornadoes.py` rebuild the data.

## Rail, sea and air routes

Open the layers button on the full map and tick **Railways**, **Sea routes** or **Flights**. Former routes are included unless you untick them. Each country panel lists its own routes. `scripts/data/routes.py` rebuilds the file; its first lines say what to install.

Capacity is shown only where a publisher gives it: seats a year for 1,249 of 2,052 airport pairs, and for 135 of 175 seaports the yearly carrying capacity of the ships that called. No open source gives it for single railway lines or ferries, so those say so. `data/routes.json` contains OpenStreetMap and OpenFlights data and is shared under the ODbL 1.0.

## Corrections, 23 December 2026

- **Malaria** was about twice too high on average (tile mean 40.5%, now 20.5%): the first build misread the raster. Across 492 regions in 25 countries with DHS blood tests, the mean gap from the survey fell from 19.1 to 10.0 percentage points. This is a consistency check, not independent proof: the malaria model may draw on the same surveys, and ages and years differ.
- **Under-five deaths** held the infant (under one) series for all 54 countries. Now the under-five series; the infant figures are kept as their own column.
- **Extreme poverty** was labelled $2.15 a day; the figures are for the $3.00 line.

## The genomics layers

Under **Ancestry & genomes**: APOL1 kidney-risk allele, sickle (HbS), Duffy-null, G6PD A−, East African lactase persistence, and a layer showing which countries appear in the public reference panel at all.

These are 1000 Genomes phase 3 frequencies from Ensembl, and they are derived — not retyped — from the analysis in [Genomics-plays/projects/2026-12-05-african-gradients](https://github.com/markkakembo/Genomics-plays/tree/main/projects/2026-12-05-african-gradients), which tests the same six loci as F_ST outliers against a published genome-wide within-Africa baseline.

The headline: APOL1 G1 reaches F_ST 0.3865 between the Esan of Nigeria and the Luhya of Kenya — 48× the within-Africa baseline, and five times the whole-genome CEU-vs-Yoruba figure. Expected two-risk-copy share runs from 28.0% in Nigeria to 2.1% in Kenya.

A caveat the map states on its own face: only **4 of 55** African countries have a population in the 1000 Genomes panel, and four of the five African panels are West African. Africa holds more human genetic variation than the rest of the world combined, and the most widely used public reference samples a corner of it.

## Deep history

The **Deep history** panel and the **Ancient migrations** layer cover the Horn exit, the Nile corridor, the Green Sahara crossings, both arms of the Bantu expansion, East African pastoralism, and the Austronesian landfall on Madagascar — each with its era, evidence class, confidence and caveat.

These are deliberately a different kind of claim from the measured layers. Corridors are **schematic**: anchored to modern cities and country centres rather than excavated sites, showing direction and sequence rather than an exact path, with date ranges because the evidence gives ranges.

## Contributors

**Mark Kakembo** leads Ubuntu Atlas and directs its development. **OpenAI Codex** assisted with the [data quality dashboard](https://github.com/markkakembo/Ubuntu-atlas-/pull/13), [source citations](https://github.com/markkakembo/Ubuntu-atlas-/pull/14), [local model evaluation](https://github.com/markkakembo/Ubuntu-atlas-/pull/16) and [free national lookups](https://github.com/markkakembo/Ubuntu-atlas-/pull/17).

See the [contributor graph](https://github.com/markkakembo/Ubuntu-atlas-/graphs/contributors) for GitHub’s commit-based credits.

## Licence

Code: MIT, see [LICENSE](LICENSE). The data belongs to the organisations credited in `data/sources.json` and in the atlas's own About panel, under their own terms.
