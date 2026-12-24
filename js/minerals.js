"use strict";
// Mineral deposits, mines and exploration sites: colour by metal, a filter, and a card for each.
// Reads data/minerals.json, written by scripts/data/minerals.py from a USGS compilation.
// Shares its names with the script in hex-map.html.

let MINERALS = null;
const MIN_GROUPS = {
  rare: ["Rare metals", "#ff6fb5", ["Rare earths", "Lithium", "Tantalum", "Niobium", "Beryllium", "Caesium", "Gallium", "Germanium", "Hafnium", "Indium", "Selenium", "Tellurium"]],
  cobalt: ["Cobalt & nickel", "#5b9dff", ["Cobalt", "Nickel"]],
  pge: ["Platinum group", "#f2f5f7", ["Platinum group"]],
  gold: ["Gold & silver", "#ffd23f", ["Gold", "Silver"]],
  base: ["Copper, lead, zinc & tin", "#ff9150", ["Copper", "Lead", "Zinc", "Tin"]],
  steel: ["Iron & steel metals", "#c9584a", ["Iron", "Manganese", "Chromium", "Vanadium", "Tungsten", "Molybdenum", "Titanium"]],
  energy: ["Uranium & coal", "#a6e34b", ["Uranium", "Thorium", "Coal", "Peat"]],
  gems: ["Diamonds & gems", "#7fe3f0", ["Diamond", "Gemstones"]],
  other: ["Other minerals", "#a89a86", []],
};
// The source spells one mineral several ways. The filter needs one name; the card keeps the source's words.
const MIN_NAMES = { "rare earth elements": "Rare earths", "platinum-group elements": "Platinum group", platinum: "Platinum group", palladium: "Platinum group", rhodium: "Platinum group", iridium: "Platinum group", ruthenium: "Platinum group",
  "iron ore": "Iron", magnetite: "Iron", colbalt: "Cobalt", diamonds: "Diamond", potassium: "Potash", bauxite: "Aluminum", ilmenite: "Titanium", rutile: "Titanium", zircon: "Zirconium", fluorite: "Fluorspar", "heavy minerals": "Heavy mineral sands" };
for (const g of ["gem", "gemstone", "sapphire", "ruby", "tanzanite", "amethyst", "garnet", "tourmaline", "opal", "aquamarine", "emerald", "topaz", "agate", "amazonite", "labradorite"]) MIN_NAMES[g] = "Gemstones";
const MIN_KINDS = { deposits: "Known deposits", mines: "Mines, 2018", exploration: "Exploration sites" };
const minKinds = { deposits: true, mines: false, exploration: false };
let minPick = "all", minSpot = null, MIN_COUNT = null, minAll = [];

// "Gem (ruby, sapphire)" -> [Gemstones]; "Niobium (columbium) and tantalum" -> [Niobium, Tantalum]
function mineralsOf(text) {
  return text.replace(/\([^)]*\)/g, "").split(/,| and /).map(s => s.trim().replace(/\s+/g, " ")).filter(Boolean)
    .map(s => MIN_NAMES[s.toLowerCase()] || s[0].toUpperCase() + s.slice(1).toLowerCase());
}
const mineralGroup = m => Object.keys(MIN_GROUPS).find(g => MIN_GROUPS[g][2].includes(m)) || "other";
function readMinerals() {
  if (minAll.length) return;
  for (const kind of Object.keys(MIN_KINDS)) for (const p of MINERALS[kind]) { p.kind = kind; p.found = [...new Set(p.metals.flatMap(mineralsOf))]; minAll.push(p); }
}
const inPick = m => minPick === "all" || minPick === m || (minPick.startsWith("g:") && mineralGroup(m) === minPick.slice(2));
// A site takes the colour of the metal being looked for, or else of the first one the source lists
const mineralColour = p => MIN_GROUPS[mineralGroup(p.found.find(inPick))][1];
const mineralHere = p => !focus || (p.h != null ? !!focus.mask[p.h] : seen(p.x, p.y));
function shownMinerals() { readMinerals(); return minAll.filter(p => minKinds[p.kind] && p.found.some(inPick) && mineralHere(p)); }

function drawMinerals() {
  minSpot = [];
  const r = minPick === "all" ? 3 + Math.min(4, view.s * 3) : 4.5 + Math.min(4, view.s * 3), pin = relief ? 14 : 0;
  ctx.save();
  for (const p of shownMinerals()) {
    const [sx, ground] = toScreen(p.x, p.y), sy = ground - pin;
    if (sx < -10 || ground < -10 || sx > W + 10 || sy > H + 10) continue;
    if (pin) { ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.moveTo(sx, ground); ctx.lineTo(sx, sy); ctx.stroke(); }
    const c = mineralColour(p);
    ctx.beginPath();
    if (p.kind === "mines") ctx.rect(sx - r * .8, sy - r * .8, r * 1.6, r * 1.6);
    else { ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy); ctx.closePath(); }
    if (p.kind === "exploration") { ctx.fillStyle = "rgba(8,14,18,.55)"; ctx.fill(); ctx.strokeStyle = "rgba(8,14,18,.9)"; ctx.lineWidth = 3.2; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.stroke(); }
    else { ctx.fillStyle = c; ctx.fill(); ctx.strokeStyle = "rgba(8,14,18,.9)"; ctx.lineWidth = 1; ctx.stroke(); }
    minSpot.push([sx, sy, p]);
  }
  ctx.restore();
}
function mineralAt(px, py, reach = 9) {
  if (!layersOn.mines || !minSpot) return null;
  let best = null, bd = reach * reach;
  for (const [x, y, p] of minSpot) { const d = (x - px) ** 2 + (y - py) ** 2; if (d <= bd) { bd = d; best = p; } }
  return best;
}
const KIND_WORD = { deposits: "Known deposit", mines: "Mine or quarry", exploration: "Exploration site" };
const mineralTip = p => `<b>${esc(p.name)}</b> · ${esc(civByIso[p.iso].name)}<br>${t(KIND_WORD[p.kind])}: ${esc(p.metals.join(", "))}`;
const MIN_SRC = `<a href="https://doi.org/10.5066/P97EQWXP" target="_blank" rel="noopener" style="color:var(--brass)">USGS, 2021</a>`;
const STATUS_WORD = { "Assumed Active": "assumed active by the USGS", "C&M": "care and maintenance (paused)" };
// "18,000 metric tons a year". A shared figure covers several sites, so it must not be added up.
function capacityWords([, , n, unit, , shared, guess]) {
  if (n == null || !unit) return t("not published");
  const [, thousand, word] = unit.match(/^(Thousand |Million )?(.*)$/), times = { "Thousand ": 1e3, "Million ": 1e6 }[thousand] || 1;
  return `${fmt(n * times, 1)} ${esc(word.toLowerCase())} ${t("a year")}${guess ? ", " + t("estimated") : ""}${shared ? ", " + t("shared with other sites") : ""}`;
}
function showMineral(p) {
  sel = p.h; panelIso = p.iso; openPanel("inspector");
  $("#iTabs").innerHTML = "";
  $("#iTitle").textContent = p.name;
  $("#iSub").textContent = `${t(KIND_WORD[p.kind])} · ${civByIso[p.iso].name}`;
  $("#iAct").innerHTML = `${p.h == null ? "" : `<button class="btn" id="minTile">${t("This place")}</button>`}${relief ? "" : `<button class="btn" id="min3d">${t("See the land in 3D")}</button>`}`;
  if ($("#minTile")) $("#minTile").onclick = () => select(p.h, "hex");
  if ($("#min3d")) $("#min3d").onclick = () => { setFocus({ iso: p.iso }, { quiet: true }); setRelief(true); showMineral(p); };
  const chips = p.metals.map(m => `<div class="sw"><i style="background:${MIN_GROUPS[mineralGroup(mineralsOf(m)[0])][1]}"></i><span>${esc(t(m))}</span></div>`).join("");
  const row = (k, v) => v ? `<dt>${t(k)}</dt><dd>${v}</dd>` : "";
  const facts = p.kind === "deposits" ? row("How it formed", esc(p.type)) + row("On the USGS list of", esc(p.list))
    : p.kind === "exploration" ? row("Stage", esc(p.status)) + row("Last seen active", esc(p.year)) : row("Run by", esc(p.operator)) + row("Figures for", esc(p.year));
  const limit = { deposits: "The USGS lists date from 2005 and 2017, so later finds are missing. They give no tonnage, value or depth.",
    mines: "Capacity is what a site could produce in a year, not what it did produce. Many of these sites may have changed since.",
    exploration: "Exploration means a company was looking or planning. It does not mean a mine opened, and many of these projects have ended." }[p.kind];
  $("#iBody").innerHTML = `<div class="sec">${t("What is there")}</div><div class="swatches">${chips}</div>
    ${p.output ? `<div class="sec">${t("Yearly capacity")}</div><ul class="list">${p.output.map(o => `<li>${esc(o[0])}${o[1] && o[1] !== o[0] && o[1] !== "Unspecified" ? ` (${esc(o[1].toLowerCase())})` : ""}: ${capacityWords(o)}. <span class="sub">${esc(t(STATUS_WORD[o[4]] || o[4].toLowerCase()))}</span></li>`).join("")}</ul>` : ""}
    <dl class="kv" style="margin-top:14px">${facts}${p.h == null ? "" : row("Average height of the tile", fmt(HEX.e[p.h]) + " m")}</dl>
    <p class="note">${t(limit)}${p.about ? " " + t("The position is approximate.") : ""} ${t("Data:")} ${MIN_SRC}.</p>`;
  draw();
}
// what one tile holds, for the "This place" tab
function mineralBlock(i) {
  readMinerals();
  const here = minAll.filter(p => p.h === i);
  return here.length ? `<div class="sec">${t("Minerals")}</div><ul class="list">${here.slice(0, 12).map(p => `<li>${esc(p.name)}: ${esc(p.metals.join(", "))} <span class="sub">${t(KIND_WORD[p.kind]).toLowerCase()}</span></li>`).join("")}</ul>${here.length > 12 ? `<p class="note">${tf("and {n} more", { n: here.length - 12 })}</p>` : ""}` : "";
}

// ------------------------------------------------------------------ filter, shown in the legend while the layer is on
let minMore = null;                   // whether the options are open; at first, only on wide screens
function renderMinerals() {
  const box = $("#minBox");
  $("#minBtn").setAttribute("aria-pressed", String(layersOn.mines));
  box.hidden = !layersOn.mines;
  if (box.hidden) return;
  readMinerals();
  const on = minAll.filter(p => minKinds[p.kind]);
  MIN_COUNT = {}; for (const p of on) for (const m of p.found) MIN_COUNT[m] = (MIN_COUNT[m] || 0) + 1;
  const opt = (v, name, n) => `<option value="${esc(v)}" ${v === minPick ? "selected" : ""}>${esc(t(name))} (${fmt(n)})</option>`;
  const inGroup = g => Object.keys(MIN_COUNT).filter(m => mineralGroup(m) === g).sort((a, b) => MIN_COUNT[b] - MIN_COUNT[a]);
  const size = g => on.filter(p => p.found.some(m => mineralGroup(m) === g)).length;
  const all = shownMinerals(), here = focus ? (focus.city?.name || civByIso[focus.iso].name) : t("Africa");
  const mark = { deposits: `<path d="M6 1l5 5-5 5-5-5z" fill="currentColor"/>`, mines: `<path d="M2 2h8v8H2z" fill="currentColor"/>`, exploration: `<path d="M6 1.5L10.5 6 6 10.5 1.5 6z" fill="none" stroke="currentColor" stroke-width="1.6"/>` };
  box.innerHTML = `<select id="minSel" aria-label="${t("Which mineral")}">${opt("all", "All minerals", on.length)}${MIN_COUNT[minPick] || minPick === "all" || minPick.startsWith("g:") ? "" : opt(minPick, minPick, 0)}${Object.entries(MIN_GROUPS).map(([g, [name]]) => {
      const list = inGroup(g);
      return `<optgroup label="${esc(t(name))}">${opt("g:" + g, name + ": all", size(g))}${list.map(m => opt(m, m, MIN_COUNT[m])).join("")}</optgroup>`; }).join("")}</select>
    <details id="minMore" ${minMore ?? W > 760 ? "open" : ""}><summary>${t("Options and colours")}</summary><div class="kinds">${Object.entries(MIN_KINDS).map(([k, name]) => `<label><input type="checkbox" data-kind="${k}" ${minKinds[k] ? "checked" : ""}><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${mark[k]}</svg>${t(name)}</label>`).join("")}</div>
    ${minPick === "all" ? `<div class="swatches">${Object.values(MIN_GROUPS).map(([name, c]) => `<div class="sw"><i style="background:${c}"></i><span>${esc(t(name))}</span></div>`).join("")}</div>` : ""}
    <p class="note" id="minNote"><b>${fmt(all.length)}</b> ${t("in")} ${esc(here)}. ${t("Tap one for details.")} ${t("USGS lists to 2018; later finds are missing.")}</p></details>`;
  $("#minMore").ontoggle = e => { minMore = e.target.open; };
  $("#minSel").onchange = e => { minPick = e.target.value; renderMinerals(); $("#minSel").focus(); draw(); };
  box.querySelectorAll("[data-kind]").forEach(b => b.onchange = () => { minKinds[b.dataset.kind] = b.checked; renderMinerals(); $(`#minBox [data-kind="${b.dataset.kind}"]`).focus(); draw(); });
}
function setMinerals(on, pick) {
  layersOn.mines = on; if (pick) minPick = pick;
  if ($("#ly-mines")) $("#ly-mines").checked = on;
  renderMinerals(); draw();
}
