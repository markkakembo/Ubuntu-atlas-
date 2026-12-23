# Next moves

Ranked by expected impact relative to effort. This is a proposal.

The grid file has since been recovered and is in git, so the recovery part of item 1 is done and item 6 can be measured. The reference views in item 1 have not been captured.

1. **Recover the reference and protect it.** The original grid request returned HTTP 404 and blocked all ten boot dependencies. Check any recovered bytes against the known SHA-256. Prepare an approved data-v1 release and capture reference views twice with 20 fixed hexes and 10 country probes. No recreated cells.
2. **Expand accessible comparisons.** The new table, annual values and CSV serve six national indicators. The canvas still has no equivalent text view. Add a keyboard-selectable country and region summary with citations, coverage and sample sizes, then test with screen readers.
3. **Extend URL state.** The explorer already round-trips layer, year, both countries and view. The original map has no shared view state. Add versioned parameters for lens, overlays, centre, zoom and selection, with explicit bounds and safe defaults. Keep preferences in local storage.
4. **Separate the original renderer.** The reference is about 1,600 lines. Extract pure grid maths, formatting and colour scales first, then typed state, rendering, inspector and translation modules. Use numeric probes and per-image comparisons for every step.
5. **Choose static delivery for now.** The explorer needs no runtime framework or bundling. Astro 7 content collections and i18n routing become attractive when approved translations and cited static country pages justify 55 × 11 = 605 routes. Pilot one country in English, Arabic and Amharic before committing to the larger SEO and citation surface. Check the then-current upgrade documentation and parity first.
6. **Measure grid packing after recovery.** Benchmark original JSON, JSON with Brotli, and column-oriented typed arrays with a small versioned header and Brotli. Require exact decoded values or explicit per-field approval before quantization. Record bytes, decode time and memory on a phone. No original grid bytes were available to measure. For context only, local Brotli reduced the new outlines from 282,792 to 61,158 bytes and the new series from 153,073 to 42,263 bytes. These measurements say nothing about the grid's compression ratio.
