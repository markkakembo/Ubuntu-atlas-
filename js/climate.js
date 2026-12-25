"use strict";
// Typical weather month by month, average winds, drylands and recorded hazards.
// data/climate.json and data/hazards.json are written by scripts/data/climate.py, tornadoes.py and noaa_hazards.py.
// Both load the first time something needs them. Shares its names with the script in hex-map.html.

let CLIMATE = null, HAZARDS = null, climateState = "", month = 12;      // month 12 is the whole year
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DRY_C = { "Hyper-arid": "#f0d9a0", "Arid": "#d9a957", "Semi-arid": "#b07f3f", "Dry sub-humid": "#8c9a55", "Humid": "#3a7a57" };
const DRY_WORD = { "Hyper-arid": "Hyper-arid: true desert", "Arid": "Arid: desert and thin scrub", "Semi-arid": "Semi-arid: grassland, risky for crops", "Dry sub-humid": "Dry sub-humid: savanna", "Humid": "Humid" };
const TEMP_R = ["#31508f", "#4f93b5", "#a5cba0", "#f1d27c", "#e0863c", "#a92c2a"], RAIN_R = ["#e9dcb0", "#b5d3a2", "#63b8a6", "#3587b5", "#2d569c", "#40307c"];
const HAZARD_C = { tornadoes: "#d9b3ff", tsunamis: "#5fe0e6", cyclones: "#ff9fb2" };
const BY_MONTH = ["cl_temp", "cl_rain", "cl_wind"];
const windsOn = () => layersOn.winds || curLens.id === "cl_wind";
const hazardOn = () => Object.keys(HAZARD_C).filter(k => layersOn[k]);

async function loadClimate() {
  const get = async f => { const r = await fetch("data/" + f); if (!r.ok) throw new Error(f + " " + r.status); return r.json(); };
  const [c, h] = await Promise.all([get("climate.json"), get("hazards.json")]);
  const over = (rows, scale) => { rows.push(rows[0].map((v, k) => v == null ? null : rows.slice(0, 12).reduce((a, r) => a + r[k], 0) / scale)); };
  for (const k of ["mean", "high", "low", "wind", "u", "v"]) over(c[k], 12);
  over(c.rain, 1);
  for (const a of c.arrows) for (const k of [2, 3, 4]) a[k].push(a[k].reduce((s, v) => s + v, 0) / 12);
  CLIMATE = c; HAZARDS = h;
}
/** True once the figures are here. The first call starts the download and redraws when it ends. */
function climateReady() {
  if (CLIMATE || climateState) return !!CLIMATE;
  climateState = "loading";
  loadClimate().then(() => { climateState = "ready"; }, e => { climateState = "failed"; console.error(e); })
    .finally(() => { cacheLens = null; domMemo = {}; renderLegend(); fillWaiting(); if (typeof updateSlice === "function") updateSlice(); draw(); });
  return false;
}
const climateKeyPart = () => `${climateState}${month}`;                 // the map is redrawn when either changes
const cellOf = (key, scale) => i => climateReady() ? CLIMATE[key][month][CLIMATE.cell[i]] / scale : null;
function climateLenses(add) {
  const POWER = "NASA POWER, MERRA-2 averages for 2001 to 2020", G = "Climate";
  add({ id: "cl_temp", group: G, name: "Temperature", quiet: true, val: cellOf("mean", 1), ramp: TEMP_R, dom: [5, 38], unit: " °C", src: POWER });
  add({ id: "cl_rain", group: G, name: "Rainfall", quiet: true, val: i => climateReady() ? CLIMATE.rain[month][i] : null, ramp: RAIN_R, get dom() { return month === 12 ? [0, 2000] : [0, 300]; }, get unit() { return month === 12 ? " mm a year" : " mm"; }, src: "CHIRPS v2.0, averages for 2001 to 2020 (Climate Hazards Center, Digital Earth Africa)" });
  add({ id: "cl_wind", group: G, name: "Wind", quiet: true, val: cellOf("wind", 10), ramp: R.blue, dom: [1, 8], unit: " m/s", src: POWER });
  add({ id: "cl_dry", group: G, name: "Deserts & drylands", quiet: true, cat: i => climateReady() && CLIMATE.dry[i] != null ? DRY_C[CLIMATE.classes[CLIMATE.dry[i]]] : NODATA, legend: { cats: DRY_C }, src: "Global Aridity Index zones, climate of 1970 to 2000 (CIFOR-ICRAF); desert names from Natural Earth" });
}

// ------------------------------------------------------------------ drawing
function drawClimate() {
  if (hazPick && ($("#inspector").hidden || $("#iTitle").textContent !== hazPick.title)) hazPick = null;
  const dry = layersOn.deserts || curLens.id === "cl_dry";
  if (!dry && !windsOn() && !hazardOn().length) { hazSpot = []; return; }
  if (!climateReady()) return;
  onLand(() => { if (dry) drawDeserts(); if (windsOn()) drawWinds(); if (layersOn.cyclones) drawCyclones(); });
  drawHazards();
}
/** In 3D, lines lie on the land. They are left out while it is cut, as routes are. */
function onLand(draw) {
  if (!relief) return draw();
  if (relief.cut) return;
  relief.drape = true; draw(); relief.drape = false;
}
function drawDeserts() {
  const top = view.s < .13 ? 3 : view.s < .3 ? 5 : 9;
  const list = CLIMATE.deserts.filter(d => d.rank <= top && (!focus || seen(d.x, d.y) || focus.ids.length > 300));
  ctx.save(); clipFocus();
  ctx.strokeStyle = "rgba(255,236,190,.7)"; ctx.lineWidth = 1.1; ctx.setLineDash([5, 4]);
  if (!relief) for (const d of list) for (const ring of d.rings) { ctx.beginPath(); polyline(ring, true); ctx.stroke(); }
  ctx.restore(); ctx.save();
  ctx.textAlign = "center"; ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(40,24,6,.75)"; ctx.fillStyle = "#fff1cc";
  for (const d of list) {
    if (!seen(d.x, d.y)) continue;
    const [sx, sy] = toScreen(d.x, d.y);
    ctx.font = `italic 600 ${d.rank <= 1 ? 15 : 11}px Cinzel, Georgia, serif`;
    ctx.strokeText(d.name, sx, sy); ctx.fillText(d.name, sx, sy);
  }
  ctx.restore();
}
function drawWinds() {
  const cols = CLIMATE.arrow_cols, step = Math.max(1, Math.ceil(34 / (180 * view.s)));
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (let k = 0; k < CLIMATE.arrows.length; k++) {
    if (k % cols % step || Math.floor(k / cols) % step) continue;
    const [x, y, us, vs, ws] = CLIMATE.arrows[k], [sx, sy] = toScreen(x, y);
    if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
    const u = us[month] / 10, v = vs[month] / 10, pull = Math.hypot(u, v), speed = ws[month] / 10;
    if (pull < .2) continue;                                          // no direction to show
    const len = 7 + Math.min(10, speed) * 2.4, [ex, ey] = toScreen(x + u, y + v), far = Math.hypot(ex - sx, ey - sy) || 1;
    const dx = (ex - sx) / far, dy = (ey - sy) / far, hx = sx + dx * len / 2, hy = sy + dy * len / 2, b = 4.5;
    ctx.beginPath(); ctx.moveTo(sx - dx * len / 2, sy - dy * len / 2); ctx.lineTo(hx, hy);
    ctx.moveTo(hx - dx * b - dy * b * .7, hy - dy * b + dx * b * .7); ctx.lineTo(hx, hy); ctx.lineTo(hx - dx * b + dy * b * .7, hy - dy * b - dx * b * .7);
    ctx.globalAlpha = pull / speed < .4 ? .4 : .95;
    ctx.strokeStyle = "rgba(6,18,26,.8)"; ctx.lineWidth = 3.6; ctx.stroke(); ctx.strokeStyle = "#f7f4e6"; ctx.lineWidth = 1.5; ctx.stroke();
  }
  ctx.restore();
}
let hazSpot = [], hazPick = null;                                        // the record whose card is open
const hazardHere = h => !focus || h.iso === focus.iso || !!h.over && focus.iso in h.over;
function drawCyclones() {
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const h of HAZARDS.cyclones.placed) {
    if (!hazardHere(h)) continue;
    const picked = h === hazPick;
    ctx.beginPath(); polyline(h.c); ctx.globalAlpha = picked ? 1 : hazPick?.over ? .25 : focus ? .75 : .5;
    ctx.strokeStyle = picked ? "#fff" : HAZARD_C.cyclones; ctx.lineWidth = .8 + (h.top || 0) / 110 + (picked ? 1 : 0); ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.restore();
}
function drawHazards() {
  hazSpot = [];
  const r = 4 + Math.min(4, view.s * 3);
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (layersOn.tornadoes) for (const h of HAZARDS.tornadoes.placed) {
    if (!hazardHere(h)) continue;
    const [sx, sy] = toScreen(h.x, h.y);
    ctx.beginPath(); for (let k = 0; k < 4; k++) { const w = r * (1.25 - k * .32), y = sy - r + k * r * .62; ctx.moveTo(sx - w, y); ctx.lineTo(sx + w, y); }   // a funnel
    ctx.strokeStyle = "rgba(20,8,34,.85)"; ctx.lineWidth = 4.6; ctx.stroke(); ctx.strokeStyle = HAZARD_C.tornadoes; ctx.lineWidth = 2; ctx.stroke();
    hazSpot.push([sx, sy, "tornadoes", h]);
  }
  if (layersOn.tsunamis) for (const h of HAZARDS.tsunamis.placed) {
    if (!hazardHere(h)) continue;
    const [sx, sy] = toScreen(h.x, h.y), size = 3 + Math.sqrt(h.height || 0) * (view.s > .2 ? 3 : 2);
    ctx.beginPath(); ctx.arc(sx, sy, Math.min(size, 24), 0, 7);
    ctx.fillStyle = "rgba(95,224,230,.28)"; ctx.fill(); ctx.strokeStyle = "rgba(4,28,34,.8)"; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = HAZARD_C.tsunamis; ctx.lineWidth = 1.5; ctx.stroke();
    hazSpot.push([sx, sy, "tsunamis", h]);
  }
  ctx.restore();
}
function hazardAt(px, py, reach = 10) {
  if (!hazardOn().length) return null;
  let best = null, bd = reach * reach;
  for (const s of hazSpot) { const d = (s[0] - px) ** 2 + (s[1] - py) ** 2; if (d <= bd) { bd = d; best = s; } }
  if (!best && layersOn.cyclones && CLIMATE) onLand(() => { for (const h of HAZARDS.cyclones.placed) {
    if (!hazardHere(h)) continue;
    let [ax, ay] = toScreen(h.c[0], h.c[1]);
    for (let k = 2; k < h.c.length; k += 2) {
      const [x, y] = toScreen(h.c[k], h.c[k + 1]), dx = x - ax, dy = y - ay, u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      const d = (px - ax - u * dx) ** 2 + (py - ay - u * dy) ** 2;
      if (d < bd * .3) { bd = d / .3; best = [px, py, "cyclones", h]; }
      [ax, ay] = [x, y];
    }
  } });
  return best;
}

// ------------------------------------------------------------------ words
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** "from the north-east", from the wind's eastward and northward parts. A wind is named for where it comes from. */
const windFrom = (u, v) => COMPASS[Math.round(((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360) / 45) % 8];
function windWords(i, m) {
  const c = CLIMATE.cell[i], u = CLIMATE.u[m][c] / 10, v = CLIMATE.v[m][c] / 10, w = CLIMATE.wind[m][c] / 10, held = Math.hypot(u, v) / w;
  return `${fmt(w, 1)} m/s, ${held < .4 ? t("no steady direction") : tf(held < .7 ? "mostly from the {d}" : "steady from the {d}", { d: t(windFrom(u, v)) })}`;
}
const harm = (n, word) => n == null ? "" : `${fmt(n)} ${t(word)}`;
/** "26 Dec 2004", "Nov 1755" or "23 BC" from "2004-12-26", "1755-11" or "-23". */
function dayWords(d) {
  if (d.startsWith("-")) return `${parseInt(d.slice(1), 10)} BC`;
  const [y, m, day] = d.split("-");
  return [day && +day, m && t(MONTHS[m - 1]).slice(0, 3), +y].filter(Boolean).join(" ");
}
const metres = h => h == null ? t("height not recorded") : tf("{n} m high", { n: fmt(h, 2) });
const kmh = v => v == null ? t("wind not recorded") : tf("{n} km/h", { n: fmt(v) });
const overWords = h => Object.entries(h.over).map(([iso, v]) => `${civByIso[iso].name}: ${kmh(v)}`).join("; ");
const hazardWords = {
  tornadoes: h => [h.date, h.force ? tf("rated {f}", { f: h.force }) : "", harm(h.deaths, "deaths"), harm(h.injured, "injured")].filter(Boolean).join(", "),
  tsunamis: h => [dayWords(h.date), metres(h.height), harm(h.deaths, "deaths here"), tf("{c}: {o}", { c: t(h.cause), o: h.origin }), h.sure ? "" : t("probable, not certain")].filter(Boolean).join(", "),
  cyclones: h => `${dayWords(h.date)}. ${overWords(h)}`,
};
const hazardName = { tornadoes: h => tf("Tornado at {p}", { p: h.name }), tsunamis: h => tf("Tsunami at {p}", { p: h.name }), cyclones: h => h.name ? tf("Storm {n}", { n: h.name }) : t("Unnamed storm") };
const hazardTip = ([, , k, h]) => `<b>${esc(hazardName[k](h))}</b>${h.iso ? " · " + esc(civByIso[h.iso].name) : ""}<br>${esc(hazardWords[k](h))}`;
const HAZARD_TITLE = { tornadoes: "Tornadoes", tsunamis: "Tsunamis", cyclones: "Cyclones" };
const HAZARD_NOTE = {
  tornadoes: "Few records does not mean few tornadoes. Most in Africa are never reported, and this list is kept by Wikipedia volunteers.",
  tsunamis: "Places where a wave was recorded, not a forecast of risk. Coasts with few people or gauges are under-counted.",
  cyclones: "Tropical storms since 1980 whose centre crossed land, weak ones included. Storms that only passed offshore are left out.",
};
const failed = () => climateState === "failed" ? "The weather figures could not be loaded. Reload to try again." : "Loading weather figures…";

// ------------------------------------------------------------------ key, shown in the legend
function climateKey() {
  const monthly = BY_MONTH.includes(curLens.id) || layersOn.winds, own = curLens.id.startsWith("cl_");
  if (!monthly && !own && !layersOn.deserts && !hazardOn().length) return "";
  if (!climateReady()) return `<div class="caution">${t(failed())}</div>`;
  let h = "";
  if (monthly) h += `<label class="clmonth">${t("Typical")} <select id="clMonth">${["Whole year", ...MONTHS].map((m, k) => `<option value="${(k + 12) % 13}" ${(k + 12) % 13 === month ? "selected" : ""}>${t(m)}</option>`).join("")}</select></label>`;
  if (windsOn()) h += `<div class="caution">${t("Arrows point the way the wind blows. Longer is stronger. Faint means the direction keeps changing.")}</div>`;
  if (BY_MONTH.includes(curLens.id)) h += `<div class="caution">${t("A 20-year average, not a forecast.")}${curLens.id === "cl_rain" && (!focus || CLIMATE.rain[0][focus.ids[0]] == null) ? " " + t("Cabo Verde, Mauritius and most of Seychelles are not covered.") : ""}</div>`;
  for (const k of hazardOn()) {
    const { placed, unplaced } = HAZARDS[k], here = placed.filter(hazardHere).length, lost = unplaced.filter(hazardHere).length;
    h += `<div class="caution"><b style="color:${HAZARD_C[k]}">${t(HAZARD_TITLE[k])}</b>: ${tf("{n} on the map", { n: here })}${lost ? ", " + tf("{n} more without a known place", { n: lost }) : ""}. ${t(HAZARD_NOTE[k])}</div>`;
  }
  return h;
}
function bindClimate() {
  const pick = $("#clMonth");
  if (pick) pick.onchange = e => { month = +e.target.value; domMemo = {}; renderLegend(); $("#clMonth").focus(); if (!$("#inspector").hidden && iTab === "rank") renderInspector(); if (typeof updateSlice === "function") updateSlice(); draw(); };
}

// ------------------------------------------------------------------ panels
const monthWord = m => t(MONTHS[m]);
/** Twelve months of one tile: rain as bars, the usual warmest and coolest hour as a band. */
function climateChart(rain, high, low) {
  const w = 300, top = 74, x = m => 13 + m * 25, most = Math.max(60, ...rain.map(v => v ?? 0)), a = Math.min(...low) - 2, b = Math.max(...high) + 2, y = v => 8 + (b - v) / (b - a) * 58;
  const line = v => v.map((n, m) => `${x(m)},${y(n).toFixed(1)}`).join(" "), hot = high.indexOf(Math.max(...high)), cold = low.indexOf(Math.min(...low)), wet = rain.indexOf(Math.max(...rain));
  return `<svg class="clchart" viewBox="0 0 ${w} 158" role="img" aria-label="${t("Temperature and rain in each month")}">
    <polygon points="${line(high)} ${[...low.keys()].reverse().map(m => `${x(m)},${y(low[m]).toFixed(1)}`).join(" ")}" fill="#e0863c" opacity=".22"/>
    <polyline points="${line(high)}" fill="none" stroke="#f09a55" stroke-width="2"/><polyline points="${line(low)}" fill="none" stroke="#7db4d8" stroke-width="2"/>
    <text x="${x(hot)}" y="${y(high[hot]) - 4}">${high[hot]}°</text><text x="${x(cold)}" y="${y(low[cold]) + 11}">${low[cold]}°</text>
    ${rain[0] == null ? "" : rain.map((v, m) => `<rect x="${x(m) - 9}" y="${(144 - v / most * (144 - top - 14)).toFixed(1)}" width="18" height="${(v / most * (144 - top - 14)).toFixed(1)}" rx="1.5" fill="#3587b5"/>`).join("") + (rain[wet] ? `<text x="${x(wet)}" y="${144 - rain[wet] / most * (144 - top - 14) - 3}">${fmt(rain[wet])} mm</text>` : "")}
    ${MONTHS.map((m, k) => `<text x="${x(k)}" y="155" class="m">${t(m).slice(0, 1)}</text>`).join("")}</svg>`;
}
// A block opened before the figures arrive is filled where it stands, so the rest of the panel does not move or redraw.
const waiting = (kind, id, head) => `<div data-climate="${kind}" data-id="${id}">${head}<p class="note">${t(failed())}</p></div>`;
function fillWaiting() {
  for (const el of document.querySelectorAll("[data-climate]")) el.outerHTML = el.dataset.climate === "tile" ? climateBlock(+el.dataset.id) : hazardsBlock(civByIso[el.dataset.id]);
}
function climateBlock(i) {
  const head = `<div class="sec">${t("Typical weather")}</div>`;
  if (!climateReady()) return waiting("tile", i, head);
  const c = CLIMATE.cell[i], row = key => CLIMATE[key].slice(0, 12).map(r => r[c]), rain = CLIMATE.rain.map(r => r[i]), high = row("high"), low = row("low"), dry = CLIMATE.dry[i];
  return head + climateChart(rain.slice(0, 12), high, low) + `<dl class="kv" id="weather">
      <dt>${t("Rain in a year")}</dt><dd>${rain[12] == null ? t("not covered") : fmt(rain[12]) + " mm"}</dd>
      ${dry == null ? "" : `<dt>${t("Dryness")}</dt><dd>${t(DRY_WORD[CLIMATE.classes[dry]])}</dd>`}
      <dt>${t("Wind in January")}</dt><dd>${windWords(i, 0)}</dd><dt>${t("Wind in July")}</dt><dd>${windWords(i, 6)}</dd></dl>
    <details class="more"><summary>${t("Month by month")}</summary><table class="cltable"><thead><tr><th>${t("Month")}</th><th>${t("High")}</th><th>${t("Low")}</th><th>${t("Rain")}</th><th>${t("Wind")}</th></tr></thead><tbody>${MONTHS.map((m, k) => `<tr><th>${t(m)}</th><td>${high[k]} °C</td><td>${low[k]} °C</td><td>${rain[k] == null ? "—" : fmt(rain[k]) + " mm"}</td><td>${windWords(i, k)}</td></tr>`).join("")}</tbody></table></details>
    <p class="note">${t("Averages for 2001 to 2020, not a forecast. Temperature and wind cover about 60 km around, so hills and coasts can differ. High and low are the warmest and coolest hour of an average day.")} ${t("Data: NASA POWER, CHIRPS.")}</p>`;
}
function hazardsBlock(c) {
  const head = `<div class="sec">${t("Climate and natural hazards")}</div>`;
  if (!climateReady()) return waiting("country", c.iso, head);
  const n = CLIMATE.classes.map(() => 0); let all = 0;
  for (let i = 0; i < N; i++) if (civ(i) === c && CLIMATE.dry[i] != null) { n[CLIMATE.dry[i]]++; all++; }
  const bars = CLIMATE.classes.map((k, j) => n[j] ? `<div class="barrow"><span>${t(k)}</span><div class="track"><div class="fill" style="width:${100 * n[j] / all}%;background:${DRY_C[k]}"></div></div><em>${n[j] / all < .01 ? "<1" : Math.round(100 * n[j] / all)}%</em></div>` : "").join("");
  const all4 = k => [...HAZARDS[k].placed, ...HAZARDS[k].unplaced].filter(h => h.iso === c.iso || h.over && c.iso in h.over).sort((a, b) => b.year - a.year);
  const list = (k, name) => { const rows = all4(k); return `<details class="more"><summary>${t(name)} (${rows.length})</summary>${rows.length ? `<ul class="list">${rows.map(h => `<li>${esc(h.name || t("Unnamed storm"))}: ${esc(k === "cyclones" ? `${dayWords(h.date)}, ${t("wind here")} ${kmh(h.over[c.iso])}` : hazardWords[k](h))}</li>`).join("")}</ul>` : ""}<p class="note">${t(HAZARD_NOTE[k])}</p></details>`; };
  // one line for each wave, however many places measured it
  const waves = new Map();
  for (const h of all4("tsunamis")) (waves.get(h.event) || waves.set(h.event, []).get(h.event)).push(h);
  const wave = hs => {
    const h = hs[0], high = hs.reduce((a, b) => (b.height ?? -1) > (a.height ?? -1) ? b : a), dead = hs.reduce((a, b) => a + (b.deaths || 0), 0);
    return `<li><b>${esc(dayWords(h.date))}</b>: ${esc([hs.length > 1 ? tf("{n} measurements", { n: hs.length }) : h.name, high.height == null ? t("height not recorded") : tf(hs.length > 1 ? "up to {n} m at {p}" : "{n} m high", { n: fmt(high.height, 2), p: high.name }), harm(dead || null, "deaths recorded"), tf("{c}: {o}", { c: t(h.cause), o: h.origin }), h.sure ? "" : t("probable, not certain")].filter(Boolean).join(", "))}</li>`;
  };
  const tsunami = `<details class="more"><summary>${t("Tsunamis recorded")} (${waves.size})</summary>${waves.size ? `<ul class="list">${[...waves.values()].map(wave).join("")}</ul>` : ""}<p class="note">${t(HAZARD_NOTE.tsunamis)}</p></details>`;
  return `${head}<div id="hazards"><p class="note">${t("How dry the land is, by share of its area")}</p><div class="bars">${bars}</div>${list("cyclones", "Cyclones since 1980")}${tsunami}${list("tornadoes", "Tornadoes on record")}</div>`;
}
function showHazard([, , k, h]) {
  const iso = h.iso || (focus && focus.iso in h.over ? focus.iso : Object.keys(h.over)[0]);
  sel = null; panelIso = iso; openPanel("inspector");
  $("#iTabs").innerHTML = ""; $("#iAct").innerHTML = "";
  $("#iTitle").textContent = h.title = hazardName[k](h); hazPick = h; $("#iSub").textContent = h.iso ? civByIso[iso].name : Object.keys(h.over).map(i => civByIso[i].name).join(", ");
  const row = (n, v) => v == null || v === "" ? "" : `<dt>${t(n)}</dt><dd>${esc(v)}</dd>`, s = SOURCES.find(s => s.id === HAZARDS[k].source);
  const facts = {
    tornadoes: () => row("Date", h.date) + row("Tornadoes", h.count) + row("Strength", h.force) + row("Deaths", h.deaths) + row("Injured", h.injured),
    tsunamis: () => row("Date", dayWords(h.date)) + row("Wave", metres(h.height)) + row("Deaths here", h.deaths) + row("Cause", t(h.cause)) + row("Started at", h.origin) + row("Earthquake size", h.magnitude) + row("How sure", t(h.sure ? "definite" : "probable")),
    cyclones: () => row("Reached land", dayWords(h.date)) + row("Strongest wind, land or sea", kmh(h.top)) + Object.entries(h.over).map(([i, v]) => `<dt>${tf("Over {p}", { p: esc(civByIso[i].name) })}</dt><dd>${esc(kmh(v))}</dd>`).join(""),
  }[k]();
  $("#iBody").innerHTML = `<dl class="kv">${facts}</dl>
    <p class="note">${k === "tornadoes" ? t("The point marks the town, not the path.") + " " : k === "cyclones" ? t("Winds are averages over one minute, from the nearest reports before and after.") + " " : ""}${t(HAZARD_NOTE[k])} ${t("Data:")} <a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:var(--brass)">${esc(s.publisher)}</a>.</p>`;
  draw();
}
