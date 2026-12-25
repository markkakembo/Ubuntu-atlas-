"use strict";
// Isolating a country or city, moving the camera, search, the side panel, and the
// overlay of updated figures. Shares its names with the script in index.html.

// ------------------------------------------------------------------ updated figures
let LIVE = null;
// {iso: {key: [value, year, old value, old year, source, url?]}}: laid over the build, never written into it
function applyValues(values, saved) {
  for (const [iso, set] of Object.entries(values || {})) {
    const c = civByIso[iso];
    if (!c) continue;
    c.fresh ||= {};
    for (const [key, row] of Object.entries(set)) {
      const v = row[0];
      if (typeof v !== "number" || !isFinite(v)) continue;
      if (key === "gdp_usd" && c.gdp_usd > 0) {            // tiles and regions share out the national figure
        const f = v / c.gdp_usd, k = CIVS.indexOf(c);
        for (let i = 0; i < HEX.n; i++) if (HEX.c[i] === k) HEX.gold[i] *= f;
        for (const r of REGS) if (r.iso === iso && r.gdp_musd) r.gdp_musd *= f;
      }
      c[key] = v;
      (c.years ||= {})[key] = row[1];
      if (key === "mpox_cases" && c.mpox) { c.mpox.cases = v; c.mpox.through = row[1]; }
      c.fresh[key] = saved ? Object.assign([...row], { saved: true }) : row;
    }
  }
}
function applyLive(live) {
  applyValues(live.values);
  for (const q of live.quakes || []) {
    if (q.mag >= 6) PTS.quakes.push(q);
    const r = REGS.find(r => r.id === HEX.a[q.h]);
    if (r) r.quakes = (r.quakes || 0) + 1;
  }
}
const KEY_NAMES = { gdp_usd: "Economy (GDP)", gdp_pc: "GDP per person", gdp_pc_ppp: "Average income per person", growth: "Economic growth", inflation: "Inflation",
  mobile_subs: "Mobile subscriptions per 100 people", literacy: "Adults who can read", emp_agri: "Workers in farming", emp_ind: "Workers in industry", emp_srv: "Workers in services",
  remit_gdp: "Remittances, share of GDP", fdi_gdp: "Foreign investment, share of GDP", armed_forces: "Armed forces", rnd_gdp: "Research spending, share of GDP", gini: "Inequality (Gini)",
  industry_gdp: "Industry % GDP", primary_completion: "Children finishing primary school", unemployment: "Unemployment", debt_gdp: "Government debt, share of GDP", malaria_inc: "Malaria cases per 1,000 at risk",
  tourists: "International visitors", water_basic: "Basic drinking water", renew_share: "Renewable energy share", arable_pct: "Arable land", forest_pct: "Forest %", doctors_10k: "Doctors per 10,000" };
const keyName = k => t(KEY_NAMES[k] || EXP.civs.cols[k] || k);
const PLAIN_NUMBER = new Set(["gini", "fertility", "life_exp", "uhc_index", "iiag", "mobile_subs", "malaria_inc", "tb_inc", "u5_mort", "infant_mort", "doctors_10k"]);
const keyVal = (k, v) => v == null ? "—" : /_usd$/.test(k) ? big(v) : /^gdp_pc/.test(k) ? "$" + fmt(v) : /cases|armed|tourists|^pop$|cholera|works/.test(k) ? fmt(v) : fmt(v, Math.abs(v) < 1 ? 2 : 1) + (PLAIN_NUMBER.has(k) ? "" : "%");
function freshBlock(c, brief) {
  const rows = Object.entries(c.fresh || {});
  if (!rows.length) return "";
  const li = rows.map(([k, r]) => `<li>${esc(keyName(k))}: <b>${esc(keyVal(k, r[0]))}</b> (${esc(r[1])}), ${r[2] == null ? "was blank" : `was ${esc(keyVal(k, r[2]))}${r[3] && r[3] !== r[1] ? " (" + esc(r[3]) + ")" : ""}`}${/^https:\/\//.test(r[5] || "") ? ` <a href="${esc(r[5])}" target="_blank" rel="noopener">source</a>` : ""}${r.saved ? " <span class='chip'>web check</span>" : ""}</li>`).join("");
  return `<details class="more fresh"${brief ? ' style="margin:0 0 14px"' : ""}><summary>${tf("{n} figures updated since the build", { n: rows.length })}</summary>${brief ? `<p class="note">The sentences below were written with the build of ${esc(META.built)}. Where they differ, these newer figures win.</p>` : ""}<ul class="list" style="margin-top:8px">${li}</ul></details>`;
}

// ------------------------------------------------------------------ isolation
let focus = null, localScale = true, cityKm = 150;
const DIM = "#1a333d";
const AX = [[1, 0, 0], [0, 1, 60], [-1, 1, 120], [-1, 0, 180], [0, -1, 240], [1, -1, 300]];
const lensKey = () => [curLens.id, $("#rec").value, focus ? focus.key : "", localScale, climateKeyPart()].join("|");
const maskColor = f => focus ? i => focus.mask[i] ? f(i) : DIM : f;
const hereIso = () => focus?.iso || panelIso || (sel != null ? civ(sel).iso : null);
function seen(x, y) {
  if (!focus) return true;
  const i = hexAt(x, y);
  if (i != null) return !!focus.mask[i];
  return AX.some(([q, r]) => { const j = hexAt(x + D * (q + r / 2), y + D * S3 / 2 * r); return j != null && focus.mask[j]; });   // ports sit just off the coast
}
function focusRegions() {
  if (focus?.kind !== "country") return null;
  const rows = REGS.filter(r => r.iso === focus.iso);
  return rows.length >= 3 ? rows : null;
}
const slug = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const hashOf = f => f.city ? slug(f.city.name) + "-" + f.iso.toLowerCase() : slug(civByIso[f.iso].name);

function setFocus({ iso, city }, opt = {}) {
  const mask = new Uint8Array(N), ids = [];
  if (city) {
    iso = city.iso;
    for (let i = 0; i < N; i++) if ((HX[i] - city.x) ** 2 + (HY[i] - city.y) ** 2 <= cityKm ** 2) { mask[i] = 1; ids.push(i); }
    if (city.h != null && !mask[city.h]) { mask[city.h] = 1; ids.push(city.h); }
  } else {
    const k = CIVS.findIndex(c => c.iso === iso);
    if (k < 0) return;
    for (let i = 0; i < N; i++) if (HEX.c[i] === k) { mask[i] = 1; ids.push(i); }
  }
  if (!ids.length) return;
  const box = [Infinity, Infinity, -Infinity, -Infinity], inner = [], Rr = D / S3;
  for (const i of ids) {
    box[0] = Math.min(box[0], HX[i] - Rr); box[1] = Math.min(box[1], HY[i] - Rr); box[2] = Math.max(box[2], HX[i] + Rr); box[3] = Math.max(box[3], HY[i] + Rr);
    for (const [dq, dr, ang] of AX.slice(0, 3)) {
      const j = keyToHex.get((HEX.q[i] + dq) * 100000 + HEX.r[i] + dr);
      if (j === undefined || !mask[j] || (HEX.a[j] === HEX.a[i] && HEX.c[j] === HEX.c[i])) continue;
      const a0 = (ang - 30) * Math.PI / 180, a1 = (ang + 30) * Math.PI / 180;
      inner.push(HX[i] + Rr * Math.cos(a0), HY[i] + Rr * Math.sin(a0), HX[i] + Rr * Math.cos(a1), HY[i] + Rr * Math.sin(a1));
    }
  }
  const edge = clusterSegs([ids]);
  focus = { kind: city ? "city" : "country", iso, city: city || null, key: city ? city.name + iso + cityKm : iso, mask, ids, box, inner: new Float32Array(inner), edge, path: outline(edge) };
  panelIso = iso;
  if (city) sel = city.h ?? null; else if (sel == null || !mask[sel]) sel = null;
  if (!opt.quiet) { iTab = city ? "city" : "civ"; openPanel("inspector"); }
  if (!$("#inspector").hidden) renderInspector();
  try { if (location.hash !== "#" + hashOf(focus)) location.hash = hashOf(focus); } catch (e) { /* frame without a hash */ }
  $("#hint").hidden = true;
  renderCrumb(); renderLegend(); renderAskIntro(); renderCrew(); if (typeof updateSlice === "function") updateSlice(); fit(true); draw();
}
// The border pieces joined into closed loops. Clipping to one outline is far cheaper than to every tile.
function outline(seg, to = (x, y) => [x, y]) {
  const key = (x, y) => Math.round(x * 4) + "," + Math.round(y * 4), next = new Map(), path = new Path2D();
  for (let k = 0; k < seg.length; k += 4) next.set(key(seg[k], seg[k + 1]), k);
  while (next.size) {
    let [at, k] = next.entries().next().value;
    path.moveTo(...to(seg[k], seg[k + 1]));
    while (k !== undefined) { next.delete(at); path.lineTo(...to(seg[k + 2], seg[k + 3])); at = key(seg[k + 2], seg[k + 3]); k = next.get(at); }
    path.closePath();
  }
  return path;
}
// river stretches inside the isolated place, worked out once
function innerRivers() {
  return focus.rivers ||= LM.rivers.filter(r => !r.lake).flatMap(r => {
    const runs = []; let run = null;
    for (let k = 0; k < r.c.length; k += 2) {
      if (seen(r.c[k], r.c[k + 1])) { if (!run) runs.push(run = k ? [r.c[k - 2], r.c[k - 1]] : []); run.push(r.c[k], r.c[k + 1]); }
      else { if (run) run.push(r.c[k], r.c[k + 1]); run = null; }
    }
    return runs.map(c => ({ ...r, c }));
  });
}
function clearFocus(stay) {
  if (!focus) return;
  focus = null; sel = null;
  try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { try { location.hash = ""; } catch (er) { /* ignore */ } }
  renderCrumb(); renderLegend(); renderAskIntro(); renderCrew(); if (typeof updateSlice === "function") updateSlice();
  if (!$("#inspector").hidden && panelIso) renderInspector();
  if (!stay) fit(true);
  draw();
}
function focusUp() { if (focus?.kind === "city") setFocus({ iso: focus.iso }); else clearFocus(); }
function openFromHash() {
  const h = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  if (!h) { if (focus) clearFocus(); return; }
  if (focus && h === hashOf(focus)) return;
  const c = CIVS.find(c => slug(c.name) === h);
  if (c) return setFocus({ iso: c.iso });
  const ct = CITIES.find(c => slug(c.name) + "-" + c.iso.toLowerCase() === h);
  if (ct) setFocus({ city: ct });
}
function clipFocus() {
  if (!focus) return;
  if (street) return ctx.clip(outline(focus.edge, toScreen));
  ctx.transform(view.s, 0, 0, -view.s, W / 2 - view.cx * view.s, H / 2 + view.cy * view.s);
  ctx.clip(focus.path);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}

// colours stretched over the isolated place, so differences inside it show
let domMemo = {};
function lensDomain(L) {
  if (L.cat || !L.val) return { dom: L.dom };
  if (!focus || !localScale) return { dom: L.dom };
  const key = L.id + "|" + focus.key + "|" + climateKeyPart();
  if (domMemo.key === key) return domMemo.val;
  const v = focus.ids.map(L.val).filter(x => x != null && isFinite(x) && (!L.log || x > 0)).sort((a, b) => a - b);
  let out;
  if (!v.length) out = { dom: L.dom, flat: true, value: null };
  else {
    const lo = Math.max(L.dom[0] === 0 ? 0 : -Infinity, v[Math.floor(.02 * (v.length - 1))]), hi = v[Math.ceil(.98 * (v.length - 1))];
    out = v[0] === v[v.length - 1] ? { dom: L.dom, flat: true, value: v[0] } : { dom: hi > lo ? [lo, hi] : [v[0], v[v.length - 1]] };
  }
  domMemo = { key, val: out };
  return out;
}
function lensChanged() {
  $("#recCtl").hidden = curLens.id !== "blocs";
  $("#lens").value = curLens.id; renderLensButton();
  setTint(true);                      // on the street map, picking a figure shows its colours
  renderLegend(); renderCrumb();
  if (!$("#inspector").hidden && iTab === "rank" && (sel != null || panelIso)) renderInspector();
  if (typeof updateSlice === "function") updateSlice();
  draw();
}
function setLens(id) { const L = LENSES.find(l => l.id === id); if (L) { curLens = L; lensChanged(); } return L; }

function renderCrumb() {
  const el = $("#crumb");
  el.hidden = !focus;
  if (!focus) return;
  const c = civByIso[focus.iso], stretch = curLens.val && !lensDomain(curLens).flat;
  el.innerHTML = `<div><button data-go="all">${t("Africa")}</button><i>›</i><button data-go="civ" ${focus.kind === "country" ? "aria-current=true" : ""}>${esc(c.name)}</button>${focus.city ? `<i>›</i><button aria-current="true" data-go="none">${esc(focus.city.name)}</button>` : ""}</div>
    ${focus.city ? `<div role="group" aria-label="Distance around the city">${[75, 150, 300].map(k => `<button data-km="${k}" aria-pressed="${k === cityKm}">${k} km</button>`).join("")}</div>` : ""}
    ${stretch ? `<div role="group" aria-label="Colour scale"><button data-sc="1" aria-pressed="${localScale}">${t("Colours for this place")}</button><button data-sc="0" aria-pressed="${!localScale}">${t("Same as Africa")}</button></div>` : ""}`;
  el.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.go === "all") clearFocus();
    else if (b.dataset.go === "civ") focus.city ? setFocus({ iso: focus.iso }) : fit(true);
    else if (b.dataset.km) { cityKm = +b.dataset.km; setFocus({ city: focus.city }, { quiet: true }); }
    else if (b.dataset.sc) { localScale = b.dataset.sc === "1"; renderCrumb(); renderLegend(); draw(); }
  };
}

// ------------------------------------------------------------------ rankings inside a country
const BY_LAND = new Set(["elev", "food", "forest", "density", "gold", "power", "quakes"]);
function regionMeans(iso, L) {
  const k = CIVS.findIndex(c => c.iso === iso), acc = new Map();
  for (let i = 0; i < N; i++) {
    if (HEX.c[i] !== k) continue;
    const v = L.val(i);
    if (v == null || !isFinite(v)) continue;
    const w = BY_LAND.has(L.id) ? 1 : Math.max(HEX.p[i], 1), a = acc.get(HEX.a[i]) || [0, 0];
    a[0] += v * w; a[1] += w; acc.set(HEX.a[i], a);
  }
  return [...acc].filter(([id]) => regById[id]?.name).map(([id, a]) => ({ r: regById[id], v: a[0] / a[1] })).sort((a, b) => b.v - a.v);
}
function rankView(c) {
  $("#iTitle").innerHTML = flagImg(c.iso, 20) + esc(c.name);
  $("#iSub").textContent = curLens.name;
  const L = curLens, unit = L.unit || "";
  let rows, note = "", u = unit;
  if (L.val) {
    rows = regionMeans(c.iso, L);
    if (rows.length > 1 && rows.every(x => Math.abs(x.v - rows[0].v) < 1e-9 * Math.max(1, Math.abs(x.v)))) {
      const all = CIVS.map((x, k) => ({ x, v: natVal(L, k) })).filter(o => o.v != null).sort((a, b) => b.v - a.v), at = all.findIndex(o => o.x === c);
      $("#iBody").innerHTML = `<p style="font-size:15px">${tf("This is one national figure: {v}. {p} is number {n} of {m} in Africa, counting from the highest.", { v: `<b>${fmt(rows[0].v, 1)}${esc(unit)}</b>`, p: esc(c.name), n: at + 1, m: all.length })}</p>
        <div class="rank">${all.slice(Math.max(0, at - 3), at + 4).map(o => row(o.x.name, o.v, all[0].v, unit, `data-iso="${o.x.iso}"`, o.x === c)).join("")}</div><p class="note">${t("Pick another map under “Show me” to compare regions.")}</p>`;
      return bind();
    }
    note = BY_LAND.has(L.id) ? t("Average of the 25 km tiles in each region.") : t("Average for each region, weighted by where people live.");
  } else { rows = REGS.filter(r => r.iso === c.iso && r.name).map(r => ({ r, v: r.pop })).sort((a, b) => b.v - a.v); u = null; note = t("This map has categories, not numbers, so regions are listed by population."); }
  const top = Math.max(...rows.map(x => Math.abs(x.v)), 1e-9);
  $("#iBody").innerHTML = rows.length ? `<div class="rank">${rows.map(x => row(x.r.name, x.v, top, u, `data-r="${esc(x.r.id)}"`)).join("")}</div><p class="note">${note}</p>` : `<p class="note">${t("No data for this place")}</p>`;
  bind();
  function row(name, v, max, un, attr, on) { return `<button ${attr}><span${on ? ' style="color:var(--brass);font-weight:600"' : ""}>${esc(name)}</span><span class="track"><span class="fill" style="display:block;width:${Math.max(0, Math.min(100, 100 * Math.abs(v) / (Math.abs(max) || 1)))}%"></span></span><em>${un === null ? people(v) : fmt(v, Math.abs(v) < 10 ? 1 : 0) + (un === "%" ? "%" : "")}</em></button>`; }
  function bind() {
    $("#iBody").querySelectorAll("[data-iso]").forEach(b => b.onclick = () => focus ? setFocus({ iso: b.dataset.iso }) : openCountry(b.dataset.iso, "rank"));
    $("#iBody").querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const i = busiest(j => String(HEX.a[j]) === b.dataset.r); if (i >= 0) { sel = i; const keep = iTab; flyTo(HX[i], HY[i], Math.min(1, Math.max(view.s, .5))); iTab = keep; renderInspector(); } });
  }
}
function natVal(L, k) { for (let i = firstHex(k); i >= 0;) { const v = L.val(i); return v == null || !isFinite(v) ? null : v; } return null; }
const firstMemo = {};
function firstHex(k) { return firstMemo[k] ??= HEX.c.indexOf(k); }
function busiest(ok) { let best = -1, bp = -1; for (let i = 0; i < N; i++) if (HEX.p[i] > bp && ok(i)) { bp = HEX.p[i]; best = i; } return best; }

// ------------------------------------------------------------------ camera
function insets() {
  const wide = W > 760, open = document.body.classList.contains("panel");
  return { l: 16, r: wide && open ? 388 : 16, t: (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--bar-h")) || 56) + (focus ? $("#crumb").offsetHeight + 18 : 14) + (relief && !wide ? $(".views").offsetHeight : 0), b: !wide && open ? H * .48 + 16 : !wide ? 90 : focus ? 84 : 24 };
}
let flight = 0;
function stopFly() { cancelAnimationFrame(flight); flight = 0; }
function go(cx, cy, s, smooth) {
  stopFly();
  if (!smooth || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) { view.cx = cx; view.cy = cy; view.s = s; draw(); return; }
  const a = { ...view }, t0 = performance.now(), ms = 520;
  const step = now => {
    const k = Math.min(1, Math.max(0, (now - t0) / ms)), e = 1 - (1 - k) ** 3;
    view.s = a.s * (s / a.s) ** e; view.cx = a.cx + (cx - a.cx) * e; view.cy = a.cy + (cy - a.cy) * e;
    paint(); flight = k < 1 ? requestAnimationFrame(step) : 0;
  };
  flight = requestAnimationFrame(step);
}
function centre(x, y, s, smooth) {
  if (street) return streetCentre(x, y, s, smooth);
  const p = insets();
  go(x - ((p.l + W - p.r) / 2 - W / 2) / s, y + ((p.t + H - p.b) / 2 - H / 2) / s, s, smooth);
}
function flyTo(x, y, s) { centre(x, y, Math.max(view.s, s), true); }
let homeBox = null;
function home() {                // the continent, without the far-off specks that would shrink it
  if (!homeBox) { const x = HX.slice().sort(), y = HY.slice().sort(), q = (a, f) => a[Math.floor(f * (N - 1))]; homeBox = [q(x, .0004) - 2 * D, q(y, .0004) - 3 * D, q(x, .9996) + 2 * D, q(y, .9996) + 2 * D]; }
  return homeBox;
}
function fit(smooth) {
  if (street) return streetFit(smooth);
  const p = insets(), b = focus ? focus.box : home();
  centre((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.min(5, Math.max(.03, Math.min((W - p.l - p.r) / (b[2] - b[0]), (H - p.t - p.b) / (b[3] - b[1])) * .96)), smooth);
}
function reveal(x, y) {          // only move if the panel would cover the tile
  if (street?.at?.h === sel && sel != null) [x, y] = GEO.toGrid(...street.at.ll);   // the point tapped, not the middle of its 25 km tile
  const p = insets(), [sx, sy] = toScreen(x, y);
  if (sx > W - p.r - 20 || sy > H - p.b - 20 || sy < p.t) centre(x, y, view.s, true);
}

// ------------------------------------------------------------------ side panel, menus, search
function openPanel(id) {
  for (const k of ["inspector", "ask", "crew"]) $("#" + k).hidden = k !== id;
  document.body.classList.add("panel");
  document.documentElement.style.setProperty("--panel-w", W > 760 ? "372px" : "0px");
  $("#hint").hidden = true;
}
function closePanels() {
  for (const k of ["inspector", "ask", "crew"]) $("#" + k).hidden = true;
  document.body.classList.remove("panel");
  document.documentElement.style.setProperty("--panel-w", "0px");
}
function closeMenus() {
  const was = [!$("#menu").hidden, !$("#hits").hidden, closeLensMenu(true)].includes(true);
  $("#menu").hidden = true; $("#openMenu").setAttribute("aria-expanded", "false");
  $("#hits").hidden = true; $("#search").setAttribute("aria-expanded", "false");
  return was;
}
const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const ALIAS = { COD: "drc democratic republic of congo kinshasa zaire", COG: "congo brazzaville republic of congo", CIV: "ivory coast", CAF: "central african republic car", CPV: "cape verde", SWZ: "swaziland", ESH: "western sahara sadr", ZAF: "south africa rsa", STP: "sao tome and principe" };
let INDEX = null;
function findPlaces(q, max = 8) {
  INDEX ||= [...CIVS.map(c => ({ iso: c.iso, name: c.name, k: plain(c.name), alt: ALIAS[c.iso] || "", w: 1e10 + (c.pop || 0) })),
    ...CITIES.map(c => ({ city: c, iso: c.iso, name: c.name, k: plain(c.name), alt: "", w: c.pop }))];
  q = plain(q);
  if (!q) return [];
  const score = o => o.k === q ? 4 : o.k.startsWith(q) ? 3 : (" " + o.k).includes(" " + q) || o.alt.startsWith(q) ? 2 : (" " + o.alt).includes(" " + q) ? 1.5 : o.k.includes(q) && q.length > 2 ? 1 : 0;
  return INDEX.map(o => [score(o), o]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || b[1].w - a[1].w).slice(0, max).map(x => x[1]);
}
function setupShell() {
  const box = $("#search"), hits = $("#hits");
  let found = [], at = 0;
  const show = () => {
    found = findPlaces(box.value); at = 0;
    hits.hidden = !found.length; box.setAttribute("aria-expanded", String(!!found.length));
    paintHits();
  };
  const paintHits = () => { hits.innerHTML = found.map((o, k) => `<button type="button" role="option" aria-selected="${k === at}" data-k="${k}">${flagImg(o.iso, 14)}<span>${esc(o.name)}</span><small>${o.city ? esc(civByIso[o.iso].name) : t("Country")}</small></button>`).join(""); };
  const choose = o => { if (!o) return; closeMenus(); box.value = ""; box.blur(); setFocus(o.city ? { city: o.city } : { iso: o.iso }); };
  box.oninput = show; box.onfocus = show;
  box.onkeydown = e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (found.length) { at = (at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length; paintHits(); } }
    else if (e.key === "Enter") { e.preventDefault(); choose(found[at]); }
  };
  hits.onpointerdown = e => e.preventDefault();
  hits.onclick = e => { const b = e.target.closest("button"); if (b) choose(found[+b.dataset.k]); };
  $("#openMenu").onclick = () => { const open = $("#menu").hidden; closeMenus(); $("#menu").hidden = !open; $("#openMenu").setAttribute("aria-expanded", String(open)); };
  $("#menu").addEventListener("click", e => { if (e.target.closest("button")) closeMenus(); });
  document.addEventListener("pointerdown", e => { if (!e.target.closest(".menuwrap, .find, .lens")) closeMenus(); });
  const fold = (btn, body, other, otherBody) => $(btn).onclick = () => {
    const open = $(body).hidden; $(body).hidden = !open; $(btn).setAttribute("aria-expanded", String(open));
    $(otherBody).hidden = true; $(other).setAttribute("aria-expanded", "false"); $("#legend").classList.toggle("open", open);
  };
  fold("#lgInfo", "#lgMore", "#lgLayers", "#layers"); fold("#lgLayers", "#layers", "#lgInfo", "#lgMore");
  for (const k of ["closeInspector", "closeAsk", "closeCrew"]) $("#" + k).onclick = () => { if (!focus?.city) sel = null; closePanels(); if (focus) fit(true); draw(); };
  let known = false; try { known = localStorage.getItem("afciv-welcomed") === "2"; } catch (e) { /* storage unavailable */ }
  $("#hint").hidden = known;
  $("#hintClose").onclick = () => { $("#hint").hidden = true; try { localStorage.setItem("afciv-welcomed", "2"); } catch (e) { /* storage unavailable */ } };
  window.addEventListener("hashchange", openFromHash);
  setupAsk(); setupCrew();
}
