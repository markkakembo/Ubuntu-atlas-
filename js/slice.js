"use strict";
// Interactive cross-section / transect slicer across Africa's 25 km equal-area hex grid.
// Samples only stored grid tiles (never interpolates across water or missing data) and draws
// across the flat hex map, street map and 3D relief view (including a 3D cut along the line).
// Shares globals with hex-map.html, js/street.js, js/relief.js, js/focus.js and js/minerals.js.

const SLICE_PRESETS = [
  { id: "rift", name: "Congo Basin → Rift → Coast", from: "Pointe-Noire", to: "Mombasa", a: [-903.3, -1076.2], b: [2182.2, -980.5] },
  { id: "sahara", name: "Sahara → Sahel → Gulf of Guinea", from: "Algiers", to: "Lagos", a: [-1565.7, 3525.7], b: [-1831.0, 184.6] },
  { id: "horn", name: "Nile → Ethiopian Highlands → Sea", from: "Khartoum", to: "Djibouti", a: [1346.9, 1189.3], b: [2510.6, 788.3] },
  { id: "cape", name: "Cape → Kalahari → Rift Lakes", from: "Cape Town", to: "Dar es Salaam", a: [-153.7, -4225.5], b: [2130.9, -1289.6] },
  { id: "sahel", name: "Atlantic → Sahel → East Africa", from: "Dakar", to: "Nairobi", a: [-3971.9, 1248.4], b: [1867.4, -677.9] },
];

const SLICE_ELEV_SOURCE = "AWS Terrain Tiles (SRTM/GMTED)";
const SLICE_EARTH_KM = 6371.0088;

// ------------------------------------------------------------------ pure transect calculations
function geodesicKm(lon1, lat1, lon2, lat2) {
  const rad = Math.PI / 180;
  const p1 = lat1 * rad, p2 = lat2 * rad;
  const dp = (lat2 - lat1) * rad, dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * SLICE_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function sliceCatLabel(h, lens, env, col) {
  if (!lens || !lens.cat) return null;
  if (lens.id === "terrain") return env.terrainName(h);
  if (lens.id === "political") return env.civ(h)?.name || null;
  if (lens.id === "blocs") return env.blocMembers?.includes(env.civ(h)?.iso) ? "Member" : "Not a member";
  const cats = lens.legend?.cats;
  if (cats && col) {
    const target = String(col).toLowerCase();
    for (const [label, hex] of Object.entries(cats)) {
      if (String(hex).toLowerCase() === target) return label;
    }
  }
  return null;
}

function sampleTransect(a, b, env) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const gridLen = Math.hypot(dx, dy);
  const aLL = env.toLonLat(a[0], a[1]);
  const bLL = env.toLonLat(b[0], b[1]);
  const totalKm = geodesicKm(aLL[0], aLL[1], bLL[0], bLL[1]);
  const steps = Math.max(2, Math.ceil(gridLen / (env.D / 8)));
  const disputed = env.disputedIsos || new Set();
  const minCounts = env.mineralCountsByHex || null;
  const lens = env.lens;
  const isNumeric = !!(lens && !lens.cat && lens.val);

  const samples = [];
  const tiles = [];
  const tileSet = new Map();
  const borders = [];
  let lastH = -2;
  let lastIso = null;

  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const x = a[0] + dx * t, y = a[1] + dy * t;
    const d = totalKm * t;
    const h = env.hexAt(x, y);
    if (h == null) {
      lastH = -1;
      const prev = samples[samples.length - 1];
      if (!prev || !prev.gap) samples.push({ gap: true, d, d0: d, d1: d });
      else prev.d1 = d;
      continue;
    }
    if (h === lastH) continue;
    lastH = h;
    const ll = env.toLonLat(env.HX[h], env.HY[h]);
    const e = env.HEX.e[h];
    const coastalNeg = e < 0 && env.AX.some(([q, r]) => !env.keyToHex.has((env.HEX.q[h] + q) * 100000 + env.HEX.r[h] + r));
    const pop = env.HEX.p[h] || 0;
    const c = env.civ(h);
    const r = env.reg(h);
    const rawVal = isNumeric ? lens.val(h) : null;
    const val = typeof rawVal === "number" && Number.isFinite(rawVal) ? rawVal : null;
    const col = env.colorFn ? env.colorFn(h) : "#7ea548";
    const cat = lens?.cat ? sliceCatLabel(h, lens, env, col) : null;
    const entry = {
      gap: false,
      idx: tiles.length,
      h,
      d,
      x: env.HX[h],
      y: env.HY[h],
      lon: ll[0],
      lat: ll[1],
      e,
      coastalNeg,
      pop,
      iso: c.iso,
      country: c.name,
      disputed: disputed.has(c.iso),
      region: r?.name || "",
      terrain: env.terrainName(h),
      val,
      col,
      cat,
      minerals: minCounts ? (minCounts.get(h) || 0) : 0,
    };
    samples.push(entry);
    tiles.push(entry);
    if (!tileSet.has(h)) tileSet.set(h, entry);
    if (c.iso !== lastIso) {
      borders.push({ d, iso: c.iso, name: c.name, fromIso: lastIso, idx: entry.idx });
      lastIso = c.iso;
    }
  }

  // Crossed cities sorted along distance
  const seenCity = new Set();
  const nearCities = [];
  for (const ct of env.cities || []) {
    const entry = tileSet.get(ct.h);
    if (!entry || seenCity.has(ct.name + ":" + ct.iso)) continue;
    seenCity.add(ct.name + ":" + ct.iso);
    nearCities.push({ name: ct.name, iso: ct.iso, pop: ct.pop || 0, d: entry.d, e: entry.e, idx: entry.idx, h: ct.h });
  }
  nearCities.sort((p, q) => p.d - q.d || q.pop - p.pop);

  // Summary statistics strictly over real finite tile values
  let popSum = 0, elevMin = Infinity, elevMax = -Infinity, elevSum = 0;
  let elevMinTile = null, elevMaxTile = null, coastalNeg = 0, mineralSites = 0;
  const countries = [], countrySet = new Set();
  const vals = [];
  for (const tile of tiles) {
    popSum += tile.pop;
    elevSum += tile.e;
    if (tile.e < elevMin) { elevMin = tile.e; elevMinTile = tile; }
    if (tile.e > elevMax) { elevMax = tile.e; elevMaxTile = tile; }
    if (tile.coastalNeg) coastalNeg++;
    mineralSites += tile.minerals;
    if (!countrySet.has(tile.iso)) { countrySet.add(tile.iso); countries.push(tile.iso); }
    if (tile.val != null) vals.push(tile.val);
  }
  vals.sort((p, q) => p - q);
  const validCount = vals.length;
  const valMin = validCount ? vals[0] : null;
  const valMax = validCount ? vals[validCount - 1] : null;
  const valMean = validCount ? vals.reduce((s, v) => s + v, 0) / validCount : null;
  const valMedian = validCount ? (validCount % 2 ? vals[(validCount - 1) / 2] : (vals[validCount / 2 - 1] + vals[validCount / 2]) / 2) : null;
  const gapCount = samples.reduce((n, s) => n + (s.gap ? 1 : 0), 0);

  return {
    a: [...a],
    b: [...b],
    aLL,
    bLL,
    samples,
    tiles,
    borders,
    nearCities,
    stats: {
      totalKm,
      landCount: tiles.length,
      gapCount,
      popSum,
      elevMin: tiles.length ? elevMin : null,
      elevMax: tiles.length ? elevMax : null,
      elevMean: tiles.length ? elevSum / tiles.length : null,
      elevMinTile,
      elevMaxTile,
      coastalNeg,
      validCount,
      valMin,
      valMax,
      valMedian,
      valMean,
      countries,
      mineralSites,
    },
  };
}

function parseSliceParam(raw, presets, toGrid) {
  if (!raw || typeof raw !== "string") return null;
  const text = raw.trim();
  const preset = (presets || SLICE_PRESETS).find(p => p.id === text.toLowerCase());
  if (preset) return { preset: preset.id, a: [...preset.a], b: [...preset.b] };
  const parts = text.split(",");
  if (parts.length !== 4) return null;
  const nums = parts.map(s => (s.trim() === "" ? NaN : Number(s.trim())));
  if (nums.some(n => !Number.isFinite(n))) return null;
  const [lon1, lat1, lon2, lat2] = nums;
  if (lon1 < -30 || lon1 > 65 || lon2 < -30 || lon2 > 65 || lat1 < -40 || lat1 > 42 || lat2 < -40 || lat2 > 42) return null;
  if (Math.hypot(lon2 - lon1, lat2 - lat1) < 0.05) return null;
  return { preset: "custom", a: toGrid(lon1, lat1), b: toGrid(lon2, lat2) };
}

function sliceCutParams(a, b, depthRange) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const yaw = Math.atan2(dy, dx) * 180 / Math.PI;
  const rad = yaw * Math.PI / 180;
  const s = Math.sin(rad), c = Math.cos(rad);
  const bSlice = -s * a[0] + c * a[1];
  const [lo, hi] = depthRange;
  const cut = hi > lo ? Math.max(0, Math.min(95, Math.round((bSlice - lo) / (hi - lo) * 100))) : 0;
  return { yaw, tilt: 26, cut };
}

function csvEscape(value) {
  if (value == null) return "";
  const s = String(value);
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

function sliceCsv(profile, lensMeta) {
  const head = [
    "distance_km", "tile_index", "lon", "lat", "iso", "country", "region",
    "terrain", "elevation_m", "population", "layer_id", "layer_name",
    "layer_value", "layer_unit", "elevation_source", "layer_source",
  ];
  const rows = [head.join(",")];
  const id = lensMeta?.id || "";
  const name = lensMeta?.name || "";
  const unit = (lensMeta?.unit || "").trim();
  const src = lensMeta?.src || "";
  for (const tile of profile.tiles) {
    const layerVal = tile.val != null && Number.isFinite(tile.val) ? tile.val : (tile.cat != null ? tile.cat : "");
    rows.push([
      tile.d.toFixed(1),
      tile.h,
      tile.lon.toFixed(4),
      tile.lat.toFixed(4),
      tile.iso,
      tile.country,
      tile.region,
      tile.terrain,
      tile.e,
      Math.round(tile.pop),
      id,
      name,
      layerVal,
      unit,
      SLICE_ELEV_SOURCE,
      src,
    ].map(csvEscape).join(","));
  }
  return rows.join("\r\n");
}

// ------------------------------------------------------------------ browser state & wiring
let slice = null;          // { preset, a, b, profile, hoverIdx }
let slicePick = null;      // null | { stage: 1 } | { stage: 2, a, cursor }
let sliceDrag = null;      // null | "a" | "b"
let sliceMinCounts = null;
let sliceChartBox = null;

function sliceMineralCounts() {
  if (sliceMinCounts) return sliceMinCounts;
  sliceMinCounts = new Map();
  if (typeof MINERALS !== "undefined" && MINERALS) {
    for (const kind of ["deposits", "mines", "exploration"]) {
      for (const p of MINERALS[kind] || []) {
        if (p.h != null) sliceMinCounts.set(p.h, (sliceMinCounts.get(p.h) || 0) + 1);
      }
    }
  }
  return sliceMinCounts;
}

function sliceEnv() {
  const blocMembers = curLens?.id === "blocs" && typeof META !== "undefined" ? (META.recs[$("#rec")?.value] || []) : null;
  const disputedIsos = new Set((META?.disputed || []).map(d => d.iso));
  return {
    D,
    HX,
    HY,
    HEX,
    N,
    hexAt,
    keyToHex,
    AX,
    toLonLat: GEO.toLonLat,
    civ,
    reg,
    terrainName: i => META.terrain[HEX.t[i]],
    terrainCol: terrainColor,
    lens: curLens,
    colorFn: curLens ? colorFn(curLens) : null,
    cities: CITIES,
    disputedIsos,
    mineralCountsByHex: sliceMineralCounts(),
    blocMembers,
  };
}

function focusCorridor() {
  if (!focus || !focus.ids?.length) return null;
  const b = focus.box;
  const horizontal = (b[2] - b[0]) >= (b[3] - b[1]);
  const coords = focus.ids.map(i => (horizontal ? HY[i] : HX[i])).sort((p, q) => p - q);
  const mid = coords[Math.floor(coords.length / 2)];
  const onLine = focus.ids
    .filter(i => Math.abs((horizontal ? HY[i] : HX[i]) - mid) <= D * 0.9)
    .sort((p, q) => (horizontal ? HX[p] - HX[q] : HY[p] - HY[q]));
  if (onLine.length < 2) {
    const all = focus.ids.slice().sort((p, q) => (horizontal ? HX[p] - HX[q] : HY[p] - HY[q]));
    return { preset: "focus", a: [HX[all[0]], HY[all[0]]], b: [HX[all[all.length - 1]], HY[all[all.length - 1]]] };
  }
  const first = onLine[0], last = onLine[onLine.length - 1];
  return { preset: "focus", a: [HX[first], HY[first]], b: [HX[last], HY[last]] };
}

function sliceEndpointLabel(pt, presetId, which) {
  const p = SLICE_PRESETS.find(x => x.id === presetId);
  if (p) return which === "a" ? p.from : p.to;
  const h = hexAt(pt[0], pt[1]);
  if (h != null) {
    const ct = cityByHex.get(h);
    if (ct) return ct.name;
    const r = reg(h);
    return r?.name ? `${r.name}, ${civ(h).iso}` : civ(h).name;
  }
  const [lon, lat] = GEO.toLonLat(pt[0], pt[1]);
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? "E" : "W"}`;
}

function sliceParamText(a, b, preset) {
  const p = SLICE_PRESETS.find(x => x.id === preset);
  if (p) return p.id;
  const [lon1, lat1] = GEO.toLonLat(a[0], a[1]);
  const [lon2, lat2] = GEO.toLonLat(b[0], b[1]);
  return [lon1, lat1, lon2, lat2].map(v => v.toFixed(2)).join(",");
}

function recomputeSlice() {
  if (!slice) return;
  slice.profile = sampleTransect(slice.a, slice.b, sliceEnv());
  if (slice.hoverIdx != null && slice.hoverIdx >= slice.profile.tiles.length) {
    slice.hoverIdx = slice.profile.tiles.length ? slice.profile.tiles.length - 1 : null;
  }
}

function setSlice(on, spec) {
  if (!on) {
    slice = null;
    slicePick = null;
    sliceDrag = null;
    $("#sliceBtn").setAttribute("aria-pressed", "false");
    $("#sliceDock").hidden = true;
    document.body.classList.remove("slicing");
    draw();
    return;
  }
  let chosen = spec;
  if (!chosen) {
    chosen = focusCorridor() || { preset: SLICE_PRESETS[0].id, a: [...SLICE_PRESETS[0].a], b: [...SLICE_PRESETS[0].b] };
  }
  slice = { preset: chosen.preset || "custom", a: [...chosen.a], b: [...chosen.b], profile: null, hoverIdx: null };
  slicePick = null;
  $("#hint").hidden = true;
  $("#sliceBtn").setAttribute("aria-pressed", "true");
  $("#sliceDock").hidden = false;
  document.body.classList.add("slicing");
  recomputeSlice();
  renderSlice();
  draw();
}

function updateSlice() {
  if (!slice) return;
  recomputeSlice();
  renderSlice();
}

// ------------------------------------------------------------------ map drawing
function drawSliceBadge(x, y, label, stroke) {
  ctx.save();
  ctx.fillStyle = "#121c22";
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ece5d3";
  ctx.font = "700 11px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + 0.5);
  ctx.restore();
}

function drawSlice() {
  if (!slice && !slicePick) return;
  const line = slicePick?.stage === 2 && slicePick.cursor ? [slicePick.a, slicePick.cursor] : slice ? [slice.a, slice.b] : null;
  const wasDrape = relief ? relief.drape : false;
  if (relief) relief.drape = true;

  if (line) {
    const [pA, pB] = line;
    const steps = relief ? Math.max(8, Math.ceil(Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) / (D * 1.5))) : 24;
    const pts = [];
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const wx = pA[0] + (pB[0] - pA[0]) * f, wy = pA[1] + (pB[1] - pA[1]) * f;
      if (relief) {
        const h = hexAt(wx, wy);
        if (h != null && !reliefShown(h) && (!relief.cut || reliefBack(wx, wy) < relief.edge - 45)) { pts.push(null); continue; }
        if (h == null && relief.cut) { pts.push(null); continue; }
      }
      pts.push(toScreen(wx, wy));
    }
    const strokeRuns = () => {
      ctx.beginPath();
      let open = false;
      for (const pt of pts) {
        if (!pt || pt[0] < -1e4) { open = false; continue; }
        if (!open) { ctx.moveTo(pt[0], pt[1]); open = true; }
        else ctx.lineTo(pt[0], pt[1]);
      }
      ctx.stroke();
    };
    ctx.save();
    ctx.lineCap = "round";
    if (slicePick?.stage === 2) ctx.setLineDash([6, 5]);
    ctx.strokeStyle = "rgba(12, 36, 48, 0.85)";
    ctx.lineWidth = 5;
    strokeRuns();
    ctx.strokeStyle = "#d9a441";
    ctx.lineWidth = 2.4;
    strokeRuns();
    ctx.restore();

    const sA = toScreen(pA[0], pA[1]);
    const sB = toScreen(pB[0], pB[1]);
    if (sA[0] > -1e4 && (!relief || !relief.cut || reliefBack(pA[0], pA[1]) >= relief.edge - 45)) drawSliceBadge(sA[0], sA[1], "A", "#d9a441");
    if (!slicePick && sB[0] > -1e4 && (!relief || !relief.cut || reliefBack(pB[0], pB[1]) >= relief.edge - 45)) drawSliceBadge(sB[0], sB[1], "B", "#5cc0b4");
  } else if (slicePick?.stage === 2 && slicePick.a) {
    const sA = toScreen(slicePick.a[0], slicePick.a[1]);
    if (sA[0] > -1e4) drawSliceBadge(sA[0], sA[1], "A", "#d9a441");
  }

  // Highlight scrubbed tile on the map
  if (slice && slice.hoverIdx != null && slice.profile?.tiles[slice.hoverIdx]) {
    const tile = slice.profile.tiles[slice.hoverIdx];
    if (!relief || reliefShown(tile.h)) {
      const [sx, sy] = toScreen(tile.x, tile.y);
      if (sx > -1e4) {
        ctx.save();
        if (!relief && !street) {
          ctx.strokeStyle = "#ece5d3";
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          hexPath(ctx, sx, sy, Math.max(7, D / S3 * view.s));
          ctx.stroke();
        }
        ctx.fillStyle = "#5cc0b4";
        ctx.strokeStyle = "#0c2430";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  if (relief) relief.drape = wasDrape;
}

// ------------------------------------------------------------------ pointer interactions
function sliceHitHandle(px, py, isTouch) {
  if (!slice || slicePick || street || relief) return null;
  const tol = isTouch ? 28 : 18;
  const sA = toScreen(slice.a[0], slice.a[1]);
  const sB = toScreen(slice.b[0], slice.b[1]);
  const dA = Math.hypot(px - sA[0], py - sA[1]);
  const dB = Math.hypot(px - sB[0], py - sB[1]);
  if (dA <= tol && dA <= dB) return "a";
  if (dB <= tol) return "b";
  return null;
}

function slicePointerDown(e) {
  const hit = sliceHitHandle(e.clientX, e.clientY, e.pointerType === "touch");
  if (!hit) return false;
  sliceDrag = hit;
  stopFly();
  closeMenus();
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add("drag");
  return true;
}

function slicePointerMove(e) {
  if (sliceDrag && slice) {
    const w = toWorld(e.clientX, e.clientY);
    slice[sliceDrag] = [w[0], w[1]];
    slice.preset = "custom";
    recomputeSlice();
    renderSlice();
    draw();
    return true;
  }
  if (slicePick?.stage === 2) {
    slicePick.cursor = toWorld(e.clientX, e.clientY);
    draw();
  }
  return false;
}

function slicePointerUp() {
  if (!sliceDrag) return false;
  sliceDrag = null;
  canvas.classList.remove("drag");
  return true;
}

function sliceTap(px, py) {
  if (!slicePick) return false;
  const w = toWorld(px, py);
  if (slicePick.stage === 1) {
    slicePick = { stage: 2, a: [w[0], w[1]], cursor: [w[0], w[1]] };
    updateSliceReadout();
    draw();
    return true;
  }
  const a = slicePick.a, b = [w[0], w[1]];
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 10) return true;
  slicePick = null;
  slice = { preset: "custom", a, b, profile: null, hoverIdx: null };
  recomputeSlice();
  renderSlice();
  draw();
  return true;
}

// ------------------------------------------------------------------ 3D cut alignment
function apply3dCut() {
  if (!slice) return;
  setRelief(true);
  if (!relief) return;
  const raw = sliceCutParams(slice.a, slice.b, [0, 1]);
  relief.yaw = Math.round(raw.yaw);
  relief.tilt = raw.tilt;
  relief.cut = 0;
  relief.depthKey = "";
  reliefFrame();
  const [lo, hi] = reliefDepth();
  const bSlice = reliefBack(slice.a[0], slice.a[1]);
  relief.cut = hi > lo ? Math.max(0, Math.min(95, Math.round((bSlice - lo) / (hi - lo) * 100))) : 0;
  const usual = HEIGHTS.indexOf(reliefTall());
  relief.tall = HEIGHTS[Math.min(HEIGHTS.length - 1, usual + 2)];
  reliefFrame();
  reliefPanel();
  const mid = [(slice.a[0] + slice.b[0]) / 2, (slice.a[1] + slice.b[1]) / 2];
  const len = Math.hypot(slice.b[0] - slice.a[0], slice.b[1] - slice.a[1]);
  const pad = insets();
  const fitS = Math.min(5, Math.max(0.03, (W - pad.l - pad.r) * 0.85 / Math.max(len, 250)));
  centre(mid[0], mid[1], fitS, true);
  draw();
}

// ------------------------------------------------------------------ chart SVG & dock UI
function niceBounds(lo, hi, includeZero) {
  let a = includeZero ? Math.min(0, lo) : lo;
  let b = includeZero ? Math.max(0, hi) : hi;
  if (a === b) { a -= 10; b += 10; }
  const span = b - a;
  const pad = span * 0.08;
  const low = includeZero && a === 0 ? 0 : (lo >= 0 ? Math.max(0, a - pad) : a - pad);
  return [low, b + pad];
}

function buildSliceSvg(profile) {
  const narrow = W <= 760;
  const vbW = narrow ? 420 : 760;
  const vbH = narrow ? 128 : 134;
  const PL = narrow ? 42 : 46;
  const PR = curLens && !curLens.cat && curLens.id !== "elev" ? (narrow ? 48 : 54) : 14;
  const PT = 18;
  const PB = curLens?.cat && curLens.id !== "terrain" ? 26 : 20;
  const PW = vbW - PL - PR;
  const PH = vbH - PT - PB;
  sliceChartBox = { vbW, vbH, PL, PR, PT, PB, PW, PH };

  const { samples, tiles, borders, nearCities, stats } = profile;
  const totalKm = Math.max(stats.totalKm, 1);
  const xOf = d => PL + (d / totalKm) * PW;

  if (!tiles.length) {
    return `<svg id="sliceSvg" viewBox="0 0 ${vbW} ${vbH}" aria-hidden="true"><rect x="${PL}" y="${PT}" width="${PW}" height="${PH}" fill="#0c2430" opacity=".45"/><text x="${PL + PW / 2}" y="${PT + PH / 2}" text-anchor="middle" fill="#9fb0b4" font-size="12">No land tiles crossed by this line.</text></svg>`;
  }

  const [eLo, eHi] = niceBounds(stats.elevMin, stats.elevMax, true);
  const yElev = e => PT + PH - ((e - eLo) / (eHi - eLo)) * PH;
  const yBase = yElev(Math.max(eLo, 0));

  // Water-gap shaded columns (explicitly not bridged)
  const gapRects = samples.filter(s => s.gap).map(g => {
    const x0 = xOf(g.d0), x1 = xOf(g.d1), w = Math.max(1.5, x1 - x0);
    return `<rect x="${x0.toFixed(1)}" y="${PT}" width="${w.toFixed(1)}" height="${PH}" fill="url(#sliceGap)" stroke="rgba(116,147,147,.35)" stroke-width="0.6"/>` +
      (w >= 34 ? `<text x="${(x0 + w / 2).toFixed(1)}" y="${PT + PH / 2 + 3}" text-anchor="middle" fill="#8fb3bf" font-size="9.5" font-style="italic">water</text>` : "");
  }).join("");

  // Split land tiles into contiguous non-gap segments
  const runs = [];
  let cur = null;
  for (const s of samples) {
    if (s.gap) { cur = null; continue; }
    if (!cur) runs.push(cur = []);
    cur.push(s);
  }
  const elevLine = runs.map(r => r.map((p, k) => `${k ? "L" : "M"}${xOf(p.d).toFixed(1)} ${yElev(p.e).toFixed(1)}`).join(" ")).join(" ");
  const elevArea = runs.map(r => {
    const first = r[0], last = r[r.length - 1];
    return r.map((p, k) => `${k ? "L" : "M"}${xOf(p.d).toFixed(1)} ${yElev(p.e).toFixed(1)}`).join(" ") +
      ` L${xOf(last.d).toFixed(1)} ${yBase.toFixed(1)} L${xOf(first.d).toFixed(1)} ${yBase.toFixed(1)} Z`;
  }).join(" ");

  // Elevation gridlines (avoid JS -0 from Math.ceil on small negative fractions)
  const eStep = eHi - eLo > 3200 ? 2000 : eHi - eLo > 1400 ? 1000 : 500;
  let grid = "";
  for (let m = Math.ceil(eLo / eStep) * eStep || 0; m <= eHi; m += eStep) {
    const val = m === 0 ? 0 : m;
    const y = yElev(val);
    grid += `<line x1="${PL}" y1="${y.toFixed(1)}" x2="${PL + PW}" y2="${y.toFixed(1)}" stroke="${val === 0 ? "#9fb0b4" : "#2c3f48"}" stroke-width="${val === 0 ? 1 : 0.7}"${val === 0 ? ' stroke-dasharray="4 3"' : ""}/>`;
    grid += `<text x="${PL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#d9a441" font-size="${narrow ? 10.5 : 9.5}" font-family="var(--f-data)">${val === 0 ? "0" : fmt(val)}</text>`;
  }

  // Country border lines + centered label on each country's widest span (no repeated ISO clutter)
  const spans = borders.map((b, idx) => ({
    iso: b.iso,
    d0: b.d,
    d1: idx + 1 < borders.length ? borders[idx + 1].d : totalKm,
  }));
  const widestByIso = new Map();
  for (const sp of spans) {
    const prev = widestByIso.get(sp.iso);
    if (!prev || (sp.d1 - sp.d0) > (prev.d1 - prev.d0)) widestByIso.set(sp.iso, sp);
  }
  const labelSpans = [...widestByIso.values()].sort((p, q) => (p.d0 + p.d1) - (q.d0 + q.d1));
  let lastBx = -999;
  const borderSvg = borders.map((b, idx) => {
    if (idx === 0) return "";
    const x = xOf(b.d);
    return `<line x1="${x.toFixed(1)}" y1="${PT}" x2="${x.toFixed(1)}" y2="${PT + PH}" stroke="rgba(236,229,211,.28)" stroke-width="0.9" stroke-dasharray="2 3"/>`;
  }).join("") + labelSpans.map(sp => {
    const w = xOf(sp.d1) - xOf(sp.d0);
    const cx = (xOf(sp.d0) + xOf(sp.d1)) / 2;
    if (w < (narrow ? 28 : 30) || cx - lastBx < (narrow ? 34 : 38)) return "";
    lastBx = cx;
    return `<text x="${cx.toFixed(1)}" y="${PT - 5}" text-anchor="middle" fill="#ece5d3" opacity=".86" font-size="${narrow ? 10.5 : 9.5}" font-weight="600">${esc(sp.iso)}</text>`;
  }).join("");

  // Optional active numeric layer polyline (never bridging null or water gaps)
  let overlaySvg = "";
  if (curLens && !curLens.cat && curLens.id !== "elev" && stats.validCount > 0) {
    const logOk = !!(curLens.log && stats.valMin > 0);
    const tx = v => (logOk ? Math.log10(v) : v);
    const [vLo, vHi] = niceBounds(tx(stats.valMin), tx(stats.valMax), !logOk && stats.valMin >= 0 && stats.valMax <= 100 && curLens.unit === "%");
    const yVal = v => PT + PH - ((tx(v) - vLo) / (vHi - vLo)) * PH;
    const vRuns = [];
    let vr = null;
    for (const s of samples) {
      if (s.gap || s.val == null || (logOk && s.val <= 0)) { vr = null; continue; }
      if (!vr) vRuns.push(vr = []);
      vr.push(s);
    }
    const dPath = vRuns.map(r => r.map((p, k) => `${k ? "L" : "M"}${xOf(p.d).toFixed(1)} ${yVal(p.val).toFixed(1)}`).join(" ")).join(" ");
    const vTop = logOk ? Math.pow(10, vHi) : vHi;
    const vBot = Math.abs(logOk ? Math.pow(10, vLo) : vLo) < 1e-9 ? 0 : (logOk ? Math.pow(10, vLo) : vLo);
    const dp = Math.abs(vTop - vBot) < 2 ? 2 : Math.abs(vTop - vBot) < 15 ? 1 : 0;
    const unit = (curLens.unit || "").trim().slice(0, 5);
    const topLabel = fmt(vTop, dp) + (unit === "%" ? "%" : "");
    const botLabel = vBot === 0 ? "0" : fmt(vBot, dp) + (unit === "%" ? "%" : "");
    const unitNote = unit && unit !== "%" ? `<text x="${PL + PW + 4}" y="${(PT + 18).toFixed(1)}" fill="#5cc0b4" opacity=".8" font-size="8.5" font-family="var(--f-data)">${esc(unit)}</text>` : "";
    overlaySvg = `<path class="slice-layer-line" d="${dPath}" fill="none" stroke="#5cc0b4" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>` +
      `<text x="${PL + PW + 4}" y="${(PT + 8).toFixed(1)}" fill="#5cc0b4" font-size="${narrow ? 10 : 9}" font-family="var(--f-data)">${esc(topLabel)}</text>` +
      unitNote +
      `<text x="${PL + PW + 4}" y="${(PT + PH).toFixed(1)}" fill="#5cc0b4" font-size="${narrow ? 10 : 9}" font-family="var(--f-data)">${esc(botLabel)}</text>`;
    // Save helper values for cursor marker
    sliceChartBox.yVal = yVal;
    sliceChartBox.logOk = logOk;
  }

  // Optional categorical colour strip along bottom
  let catStrip = "";
  if (curLens?.cat && curLens.id !== "terrain") {
    const sy = PT + PH + 3;
    catStrip = tiles.map((tile, k) => {
      const x0 = xOf(tile.d);
      const nextD = k + 1 < tiles.length && !samples[samples.indexOf(tile) + 1]?.gap ? tiles[k + 1].d : tile.d + totalKm / Math.max(tiles.length, 1);
      const w = Math.max(1.2, Math.min(PL + PW, xOf(nextD)) - x0);
      return `<rect x="${x0.toFixed(1)}" y="${sy}" width="${w.toFixed(1)}" height="7" fill="${tile.col}"/>`;
    }).join("");
  }

  // Crossed city markers
  let lastCx = -999;
  const citySvg = nearCities.slice().sort((p, q) => q.pop - p.pop).filter(ct => {
    const x = xOf(ct.d);
    if (x < PL + 18 || x > PL + PW - 18) return false;
    return true;
  }).sort((p, q) => p.d - q.d).map(ct => {
    const x = xOf(ct.d), y = yElev(ct.e);
    if (x - lastCx < (narrow ? 68 : 78)) return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" fill="#ece5d3" opacity=".7"/>`;
    lastCx = x;
    const ly = y > PT + 24 ? y - 7 : y + 12;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#ece5d3" stroke="#0c2430" stroke-width="1"/>` +
      `<text x="${x.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="#ece5d3" font-size="9" stroke="#0c2430" stroke-width="2.5" paint-order="stroke">${esc(ct.name)}</text>`;
  }).join("");

  // Distance axis ticks
  const dStep = totalKm > 4000 ? 1000 : totalKm > 1800 ? 500 : totalKm > 700 ? 250 : 100;
  let dAxis = "";
  for (let km = 0; km <= totalKm; km += dStep) {
    const x = xOf(km);
    dAxis += `<text x="${x.toFixed(1)}" y="${vbH - 4}" text-anchor="${km === 0 ? "start" : "middle"}" fill="#9fb0b4" font-size="9" font-family="var(--f-data)">${km === 0 ? "0" : fmt(km)} km</text>`;
  }

  // Hover cursor placeholder updated dynamically without re-rendering full SVG
  const cursorSvg = `<g id="sliceCursor" hidden><line id="sliceCurLine" y1="${PT}" y2="${PT + PH}" stroke="#ece5d3" stroke-width="1" stroke-dasharray="3 2"/><circle id="sliceCurElev" r="4" fill="#d9a441" stroke="#0c2430" stroke-width="1.5"/><circle id="sliceCurVal" r="3.5" fill="#5cc0b4" stroke="#0c2430" stroke-width="1.5" hidden/></g>`;

  sliceChartBox.xOf = xOf;
  sliceChartBox.yElev = yElev;

  return `<svg id="sliceSvg" viewBox="0 0 ${vbW} ${vbH}" aria-hidden="true">
    <defs>
      <linearGradient id="sliceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#d9a441" stop-opacity=".38"/><stop offset="100%" stop-color="#d9a441" stop-opacity=".04"/></linearGradient>
      <pattern id="sliceGap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#0a2430" fill-opacity=".65"/><line x1="0" y1="0" x2="0" y2="6" stroke="#4d7682" stroke-width="1.4"/></pattern>
    </defs>
    ${gapRects}
    ${grid}
    ${borderSvg}
    <path class="slice-elev-area" d="${elevArea}" fill="url(#sliceFill)"/>
    <path class="slice-elev-line" d="${elevLine}" fill="none" stroke="#d9a441" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${overlaySvg}
    ${catStrip}
    ${citySvg}
    ${dAxis}
    ${cursorSvg}
  </svg>`;
}

function updateSliceReadout() {
  const ro = $("#sliceReadout");
  if (!ro || !slice) return;
  if (slicePick) {
    ro.innerHTML = slicePick.stage === 1
      ? `<span class="slice-prompt">Tap the first point (A) on the map. Press Escape to cancel.</span>`
      : `<span class="slice-prompt">Point A set. Tap the second point (B) on the map. Press Escape to cancel.</span>`;
    return;
  }
  const { profile, hoverIdx } = slice;
  const wrap = $("#sliceSvgWrap");
  if (hoverIdx != null && profile.tiles[hoverIdx]) {
    const tile = profile.tiles[hoverIdx];
    const ct = cityByHex.get(tile.h);
    const place = `${ct ? ct.name + " · " : ""}${tile.region ? tile.region + ", " : ""}${tile.country}${tile.disputed ? " (disputed)" : ""}`;
    const layerPart = curLens?.cat
      ? ` · <b>${esc(curLens.name)}:</b> ${esc(tile.cat || "no data")}`
      : curLens && curLens.id !== "elev"
        ? ` · <b style="color:var(--teal)">${esc(curLens.name)}:</b> ${tile.val == null ? "no data" : fmt(tile.val, Math.abs(tile.val) < 10 ? 1 : 0) + esc(curLens.unit || "")}`
        : "";
    ro.innerHTML = `<span><b>${fmt(tile.d, 0)} km</b> (tile ${hoverIdx + 1}/${profile.tiles.length}) · ${esc(place)} · <b style="color:var(--brass)">${fmt(tile.e)} m</b>${tile.coastalNeg ? " (coastal avg)" : ""} · ${esc(people(tile.pop))}${layerPart}</span>`;
    if (wrap) {
      wrap.setAttribute("aria-valuenow", String(hoverIdx + 1));
      wrap.setAttribute("aria-valuetext", `${Math.round(tile.d)} km, ${place}, elevation ${tile.e} metres`);
    }
    const cur = $("#sliceCursor");
    if (cur && sliceChartBox?.xOf) {
      const cx = sliceChartBox.xOf(tile.d);
      const cy = sliceChartBox.yElev(tile.e);
      cur.removeAttribute("hidden");
      $("#sliceCurLine").setAttribute("x1", cx.toFixed(1));
      $("#sliceCurLine").setAttribute("x2", cx.toFixed(1));
      $("#sliceCurElev").setAttribute("cx", cx.toFixed(1));
      $("#sliceCurElev").setAttribute("cy", cy.toFixed(1));
      const vDot = $("#sliceCurVal");
      if (sliceChartBox.yVal && tile.val != null && (!sliceChartBox.logOk || tile.val > 0)) {
        vDot.setAttribute("cx", cx.toFixed(1));
        vDot.setAttribute("cy", sliceChartBox.yVal(tile.val).toFixed(1));
        vDot.removeAttribute("hidden");
      } else {
        vDot.setAttribute("hidden", "");
      }
    }
    return;
  }
  const { stats } = profile;
  const cur = $("#sliceCursor");
  if (cur) cur.setAttribute("hidden", "");
  if (!stats.landCount) {
    ro.innerHTML = `<span>No land tiles on this line.</span>`;
    return;
  }
  const layerStat = curLens && !curLens.cat && curLens.id !== "elev"
    ? ` · <b style="color:var(--teal)">${esc(curLens.name)}:</b> ${stats.validCount}/${stats.landCount} tiles${stats.valMedian != null ? ` (median ${fmt(stats.valMedian, Math.abs(stats.valMedian) < 10 ? 1 : 0)}${esc(curLens.unit || "")})` : ""}`
    : "";
  ro.innerHTML = `<span><b>${fmt(stats.totalKm, 0)} km</b> · ${stats.landCount} tiles${stats.gapCount ? `, ${stats.gapCount} water gap${stats.gapCount > 1 ? "s" : ""}` : ""} · Elev <b style="color:var(--brass)">${fmt(stats.elevMin)} to ${fmt(stats.elevMax)} m</b> · Pop ${esc(people(stats.popSum))}${stats.mineralSites ? ` · ${stats.mineralSites} mineral sites` : ""}${layerStat}</span>`;
  if (wrap) {
    wrap.setAttribute("aria-valuenow", "1");
    wrap.setAttribute("aria-valuetext", `${Math.round(stats.totalKm)} km across ${stats.landCount} tiles, elevation ${stats.elevMin} to ${stats.elevMax} metres`);
  }
}

function scrubToIndex(idx, openInspector) {
  if (!slice || !slice.profile?.tiles.length) return;
  const max = slice.profile.tiles.length - 1;
  slice.hoverIdx = Math.max(0, Math.min(max, idx));
  updateSliceReadout();
  draw();
  if (openInspector) select(slice.profile.tiles[slice.hoverIdx].h, "hex");
}

function nearestTileIndexForClientX(clientX) {
  if (!slice || !slice.profile?.tiles.length || !sliceChartBox) return null;
  const svg = $("#sliceSvg");
  if (!svg) return null;
  const rect = svg.getBoundingClientRect();
  if (!rect.width) return null;
  const vx = (clientX - rect.left) / rect.width * sliceChartBox.vbW;
  const d = Math.max(0, Math.min(1, (vx - sliceChartBox.PL) / sliceChartBox.PW)) * slice.profile.stats.totalKm;
  let best = 0, bd = Infinity;
  for (let k = 0; k < slice.profile.tiles.length; k++) {
    const diff = Math.abs(slice.profile.tiles[k].d - d);
    if (diff < bd) { bd = diff; best = k; }
  }
  return best;
}

function copySliceLink() {
  if (!slice) return;
  const q = new URLSearchParams(location.search);
  q.set("slice", sliceParamText(slice.a, slice.b, slice.preset));
  const url = `${location.origin}${location.pathname}?${q}${location.hash}`;
  const btn = $("#sliceLink");
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      if (btn) { btn.textContent = "Copied!"; setTimeout(() => { if (btn.isConnected) btn.textContent = "Copy link"; }, 1800); }
    }).catch(() => showSliceLinkModal(url));
  } else {
    showSliceLinkModal(url);
  }
}

function showSliceLinkModal(url) {
  openModal(`<h2>Share cross-section</h2><p class="note">Copy this link to open the same line again.</p><input aria-label="Cross-section link" readonly style="width:100%;box-sizing:border-box;background:var(--panel-2);border:1px solid var(--line);border-radius:6px;padding:8px">`, () => {
    const inp = $("#sheet input");
    if (inp) { inp.value = url; inp.select(); }
  });
}

function downloadSliceCsv() {
  if (!slice || !slice.profile?.tiles.length) return;
  const text = sliceCsv(slice.profile, { id: curLens?.id || "elev", name: curLens?.name || "Elevation", unit: curLens?.unit || "", src: curLens?.src || "" });
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const filename = `ubuntu-atlas-slice-${curLens?.id || "elev"}.csv`;
  if (window.claude?.use) {
    window.claude.use("downloads").then(d => d?.save({ filename, data: blob })).catch(() => {});
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function renderSlice() {
  const dock = $("#sliceDock");
  if (!dock || !slice) return;
  slice.narrow = W <= 760;
  const { profile, preset } = slice;
  const fromLabel = sliceEndpointLabel(slice.a, preset, "a");
  const toLabel = sliceEndpointLabel(slice.b, preset, "b");
  const opts = SLICE_PRESETS.map(p => `<option value="${p.id}" ${preset === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("") +
    (focus ? `<option value="focus" ${preset === "focus" ? "selected" : ""}>Across ${esc(focus.city?.name || civByIso[focus.iso].name)}</option>` : "") +
    (preset === "custom" ? `<option value="custom" selected>Custom line (${esc(fromLabel)} → ${esc(toLabel)})</option>` : "");
  const coastalNote = profile.stats.coastalNeg ? ` ${profile.stats.coastalNeg} coastal tile${profile.stats.coastalNeg > 1 ? "s average" : " averages"} below 0 m because the sea floor is inside the 25 km cell.` : "";
  const layerCite = curLens && curLens.id !== "elev" ? ` ${curLens.name}: ${curLens.src}.` : "";

  dock.innerHTML = `<div class="slice-head">
      <div class="slice-title"><span class="dot-a">A</span> ${esc(fromLabel)} <span class="muted">→</span> <span class="dot-b">B</span> ${esc(toLabel)}</div>
      <select id="slicePreset" aria-label="Cross-section route">${opts}</select>
      <div class="slice-acts">
        <button class="btn" id="slicePickBtn" aria-pressed="${String(!!slicePick)}">Pick points</button>
        <button class="btn" id="sliceFlip" title="Reverse A and B">A ↔ B</button>
        <button class="btn" id="slice3d" title="Slice the 3D view along this line">3D cut</button>
        <button class="btn" id="sliceLink">Copy link</button>
        <button class="btn" id="sliceCsv">↓ CSV</button>
        <button class="close" id="sliceClose" aria-label="Close cross-section">×</button>
      </div>
    </div>
    <div id="sliceReadout" class="slice-readout"></div>
    <div id="sliceSvgWrap" class="slice-svg" tabindex="0" role="slider" aria-label="Cross-section profile" aria-valuemin="1" aria-valuemax="${Math.max(1, profile.tiles.length)}" aria-valuenow="${(slice.hoverIdx ?? 0) + 1}">${buildSliceSvg(profile)}</div>
    <p class="slice-note">25 km tile averages · ${SLICE_ELEV_SOURCE}.${esc(layerCite)} Gaps are water or missing data; nothing is interpolated.${esc(coastalNote)} Drag A or B on the flat map, or use arrow keys on the chart.</p>`;

  updateSliceReadout();

  $("#sliceClose").onclick = () => setSlice(false);
  $("#slicePreset").onchange = e => {
    const v = e.target.value;
    if (v === "focus") {
      const fc = focusCorridor();
      if (fc) setSlice(true, fc);
      return;
    }
    const p = SLICE_PRESETS.find(x => x.id === v);
    if (p) setSlice(true, { preset: p.id, a: [...p.a], b: [...p.b] });
  };
  $("#slicePickBtn").onclick = () => {
    slicePick = slicePick ? null : { stage: 1 };
    $("#slicePickBtn").setAttribute("aria-pressed", String(!!slicePick));
    updateSliceReadout();
    draw();
  };
  $("#sliceFlip").onclick = () => {
    slice = { preset: slice.preset, a: [...slice.b], b: [...slice.a], profile: null, hoverIdx: null };
    recomputeSlice();
    renderSlice();
    draw();
  };
  $("#slice3d").onclick = () => apply3dCut();
  $("#sliceLink").onclick = () => copySliceLink();
  $("#sliceCsv").onclick = () => downloadSliceCsv();

  const wrap = $("#sliceSvgWrap");
  wrap.addEventListener("pointermove", e => {
    const idx = nearestTileIndexForClientX(e.clientX);
    if (idx != null && idx !== slice.hoverIdx) { slice.hoverIdx = idx; updateSliceReadout(); draw(); }
  });
  wrap.addEventListener("pointerdown", e => {
    const idx = nearestTileIndexForClientX(e.clientX);
    if (idx != null) scrubToIndex(idx, false);
  });
  wrap.addEventListener("click", e => {
    const idx = nearestTileIndexForClientX(e.clientX);
    if (idx != null) scrubToIndex(idx, true);
  });
  wrap.addEventListener("keydown", e => {
    if (!slice.profile.tiles.length) return;
    const cur = slice.hoverIdx ?? 0;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowRight") { e.preventDefault(); scrubToIndex(cur + step, false); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); scrubToIndex(cur - step, false); }
    else if (e.key === "Home") { e.preventDefault(); scrubToIndex(0, false); }
    else if (e.key === "End") { e.preventDefault(); scrubToIndex(slice.profile.tiles.length - 1, false); }
    else if (e.key === "Enter" && slice.hoverIdx != null) { e.preventDefault(); select(slice.profile.tiles[slice.hoverIdx].h, "hex"); }
  });
}

function setupSlice() {
  const btn = $("#sliceBtn");
  if (!btn) return;
  btn.onclick = () => { $("#hint").hidden = true; setSlice(!slice); };
  const raw = new URLSearchParams(location.search).get("slice");
  if (raw) {
    const parsed = parseSliceParam(raw, SLICE_PRESETS, GEO.toGrid);
    if (parsed) setSlice(true, parsed);
  }
}
