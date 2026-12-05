# Ubuntu Atlas

**Africa in real data: all 55 countries on a 25 km equal-area hex grid.**

~50 data layers spanning population, land, economy, energy, health, epidemics, religion, ethnicity, governance, genomes and ancient migrations — every number traceable to a named source, in 11 languages.

Live: **https://claude.ai/artifact/Q15roaja36MZtt9g8vFDi1**

## What makes it different

- **Africa on African terms.** The 55 African Union members are the units. AU regions, the regional economic communities, AfCFTA status, the Ibrahim Index, Afrobarometer and national statistics offices are primary sources, not afterthoughts.
- **One grid, one vintage.** Every source lands on the same 25 km hexes. Population is calibrated to UN WPP 2024, with national censuses shown alongside so the gaps between them are visible rather than smoothed away.
- **Subnational where the data exists.** DHS by survey region, Afrobarometer by region, malaria at ~5 km, conflict by province.
- **Traceable.** Every layer names its source in the legend; every advisor sentence cites one. No number is model-generated.
- **Honest about limits.** Sample sizes on survey data, contested classifications labelled as such, and a published list of what the map does not know.

## Running it

A static site with no build step and no dependencies. It needs `data/hexes.json`, which is not in git (see below).

```sh
./fetch-hexes.sh          # one-time: downloads the 5.9 MB hex grid
python3 -m http.server 8000
```

Then open http://localhost:8000. It must be served over HTTP, not opened as a `file://` URL, because the page fetches its data files.

### The one missing file

`data/hexes.json` (5.9 MB, ~47,000 hexes) carries the grid itself: axial coordinates, population, elevation, terrain class, cropland and tree cover, modelled yields, and the DHS and malaria values joined to each tile. `fetch-hexes.sh` downloads it from the published build and checks it against a known SHA-256. Everything else is committed here.

## Layout

```
index.html          the whole application: markup, styles and canvas renderer
data/meta.json      grid spacing, terrain classes, lens rules, agent ledger, verifier output
data/countries.json the 55 countries: indicators, almanac, advisor briefings
data/regions.json   859 admin-1 regions
data/cities.json    cities with districts, institutions, deposits and heritage
data/peoples.json   Afrobarometer survey regions and GeoEPR ethnic homelands
data/points.json    power plants, mines, airports, ports, earthquakes, wonders
data/landmarks.json rivers, lakes, rifts, forest blocks, dense-population clusters
data/sources.json   the source ledger
data/genomics.json  allele frequencies, F_ST results, migration corridors
i18n/*.json         ten translations; English is in the page
flags/*.svg         55 national flags
```

## The genomics layers

Under **Ancestry & genomes**: APOL1 kidney-risk allele, sickle (HbS), Duffy-null, G6PD A−, East African lactase persistence, and a layer showing which countries appear in the public reference panel at all.

These are 1000 Genomes phase 3 frequencies from Ensembl, and they are derived — not retyped — from the analysis in [Genomics-plays/projects/2026-12-05-african-gradients](https://github.com/markkakembo/Genomics-plays/tree/main/projects/2026-12-05-african-gradients), which tests the same six loci as F_ST outliers against a published genome-wide within-Africa baseline.

The headline: APOL1 G1 reaches F_ST 0.3865 between the Esan of Nigeria and the Luhya of Kenya — 48× the within-Africa baseline, and five times the whole-genome CEU-vs-Yoruba figure. Expected two-risk-copy share runs from 28.0% in Nigeria to 2.1% in Kenya.

A caveat the map states on its own face: only **4 of 55** African countries have a population in the 1000 Genomes panel, and four of the five African panels are West African. Africa holds more human genetic variation than the rest of the world combined, and the most widely used public reference samples a corner of it.

## Deep history

The **Deep history** panel and the **Ancient migrations** layer cover the Horn exit, the Nile corridor, the Green Sahara crossings, both arms of the Bantu expansion, East African pastoralism, and the Austronesian landfall on Madagascar — each with its era, evidence class, confidence and caveat.

These are deliberately a different kind of claim from the measured layers. Corridors are **schematic**: anchored to modern cities and country centres rather than excavated sites, showing direction and sequence rather than an exact path, with date ranges because the evidence gives ranges.

## Licence

Code: MIT, see [LICENSE](LICENSE). The data belongs to the organisations credited in `data/sources.json` and in the atlas's own About panel, under their own terms.
