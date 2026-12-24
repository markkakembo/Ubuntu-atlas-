"use strict";
// Mineral deposits: colour by metal, a filter, and a card for each deposit. Reads
// data/points.json as the USGS published it. Shares its names with the script in hex-map.html.

const MIN_GROUPS = {
  rare: ["Rare metals", "#ff6fb5", ["Rare earths", "Lithium", "Tantalum", "Niobium"]],
  cobalt: ["Cobalt & nickel", "#5b9dff", ["Cobalt", "Nickel"]],
  pge: ["Platinum group", "#f2f5f7", ["Platinum group"]],
  gold: ["Gold & silver", "#ffd23f", ["Gold", "Silver"]],
  base: ["Copper, lead, zinc & tin", "#ff9150", ["Copper", "Lead", "Zinc", "Tin"]],
  steel: ["Iron & steel metals", "#c9584a", ["Iron", "Manganese", "Chromium", "Vanadium", "Tungsten", "Molybdenum", "Titanium"]],
  uranium: ["Uranium", "#a6e34b", ["Uranium"]],
  gems: ["Diamonds & gems", "#7fe3f0", ["Diamond", "Gem"]],
  other: ["Other minerals", "#a89a86", []],
};
// The source's own names and spellings, as they are shown here
const MIN_NAMES = { REE: "Rare earths", PGE: "Platinum group", Columbium: "Niobium", Cooper: "Copper" };
let minPick = "all", minSpot = null, MIN_COUNT = null;

// "Titanium, REE" -> [Titanium, Rare earths]. A comma inside brackets lists gem kinds, not metals.
function mineralsOf(text) {
  const out = text.replace(/\([^)]*\)/g, "").split(",").map(s => s.replace(/[()]/g, "").trim()).filter(Boolean).map(s => MIN_NAMES[s] || s);
  return [...new Set(out)];
}
const mineralGroup = m => Object.keys(MIN_GROUPS).find(g => MIN_GROUPS[g][2].includes(m)) || "other";
function readMinerals() {
  if (MIN_COUNT) return;
  MIN_COUNT = {};
  for (const p of PTS.mines) { p.metals = mineralsOf(p.commodity); for (const m of p.metals) MIN_COUNT[m] = (MIN_COUNT[m] || 0) + 1; }
}
const inPick = m => minPick === "all" || minPick === m || (minPick.startsWith("g:") && mineralGroup(m) === minPick.slice(2));
// A deposit takes the colour of the metal being looked for, or else of the first one the source lists
const mineralColour = p => MIN_GROUPS[mineralGroup(p.metals.find(inPick))][1];
function shownMinerals() { readMinerals(); return PTS.mines.filter(p => p.metals.some(inPick) && seen(p.x, p.y)); }

function drawMinerals() {
  minSpot = [];
  const r = minPick === "all" ? 3 + Math.min(4, view.s * 3) : 4.5 + Math.min(4, view.s * 3), pin = relief ? 14 : 0;
  ctx.save(); ctx.lineWidth = 1;
  for (const p of shownMinerals()) {
    const [sx, ground] = toScreen(p.x, p.y), sy = ground - pin;
    if (sx < -10 || ground < -10 || sx > W + 10 || sy > H + 10) continue;
    if (pin) { ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.beginPath(); ctx.moveTo(sx, ground); ctx.lineTo(sx, sy); ctx.stroke(); }
    ctx.fillStyle = mineralColour(p); ctx.strokeStyle = "rgba(8,14,18,.9)";
    ctx.beginPath(); ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r, sy); ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r, sy); ctx.closePath(); ctx.fill(); ctx.stroke();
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
const mineralTip = p => `<b>${esc(p.name)}</b> · ${esc(civByIso[p.iso].name)}<br>${esc(p.metals.join(", "))}`;
const MIN_SRC = `<a href="https://mrdata.usgs.gov/major-deposits/" target="_blank" rel="noopener" style="color:var(--brass)">USGS Major Mineral Deposits of the World</a>`;
const MIN_LIMIT = "The list was published in 2005. Later finds are missing, and it gives no tonnage, value or depth. A deposit is not always a working mine.";
function showMineral(p) {
  sel = p.h; panelIso = p.iso; openPanel("inspector");
  $("#iTabs").innerHTML = "";
  $("#iTitle").textContent = p.name;
  $("#iSub").textContent = `${t("a major mineral deposit")} · ${civByIso[p.iso].name}`;
  $("#iAct").innerHTML = `<button class="btn" id="minTile">${t("This place")}</button>${relief ? "" : `<button class="btn" id="min3d">${t("See the land in 3D")}</button>`}`;
  $("#minTile").onclick = () => select(p.h, "hex");
  if ($("#min3d")) $("#min3d").onclick = () => { setFocus({ iso: p.iso }, { quiet: true }); setRelief(true); showMineral(p); };
  const chips = p.metals.map(m => `<div class="sw"><i style="background:${MIN_GROUPS[mineralGroup(m)][1]}"></i><span>${esc(t(m))}</span></div>`).join("");
  $("#iBody").innerHTML = `<div class="sec">${t("What is there")}</div><div class="swatches">${chips}</div>
    <dl class="kv" style="margin-top:14px"><dt>${t("How it formed")}</dt><dd>${esc(p.type)}</dd><dt>${t("Average height of the tile")}</dt><dd>${fmt(HEX.e[p.h])} m</dd></dl>
    <p class="note">${t(MIN_LIMIT)} ${t("Data:")} ${MIN_SRC}.</p>`;
  draw();
}
// the deposits in one tile, for the "This place" tab
function mineralBlock(i) {
  readMinerals();
  const here = PTS.mines.filter(p => p.h === i);
  return here.length ? `<div class="sec">${t("Major mineral deposits")}</div><ul class="list">${here.map(p => `<li>${esc(p.name)}: ${esc(p.metals.join(", "))}</li>`).join("")}</ul>` : "";
}

// ------------------------------------------------------------------ filter, shown in the legend while the layer is on
function renderMinerals() {
  const box = $("#minBox");
  $("#minBtn").setAttribute("aria-pressed", String(layersOn.mines));
  box.hidden = !layersOn.mines;
  if (box.hidden) return;
  readMinerals();
  const opt = (v, name, n) => `<option value="${esc(v)}" ${v === minPick ? "selected" : ""}>${esc(t(name))} (${n})</option>`;
  const inGroup = g => Object.keys(MIN_COUNT).filter(m => mineralGroup(m) === g).sort((a, b) => MIN_COUNT[b] - MIN_COUNT[a]);
  const size = g => PTS.mines.filter(p => p.metals.some(m => mineralGroup(m) === g)).length;
  const all = shownMinerals(), here = focus ? (focus.city?.name || civByIso[focus.iso].name) : t("Africa");
  box.innerHTML = `<label for="minSel">${t("Major mineral deposits")}</label>
    <select id="minSel">${opt("all", "All minerals", PTS.mines.length)}${Object.entries(MIN_GROUPS).map(([g, [name]]) => {
      const list = inGroup(g);
      return `<optgroup label="${esc(t(name))}">${list.length > 1 ? opt("g:" + g, name + ": all", size(g)) : ""}${list.map(m => opt(m, m, MIN_COUNT[m])).join("")}</optgroup>`; }).join("")}</select>
    ${minPick === "all" ? `<div class="swatches">${Object.values(MIN_GROUPS).map(([name, c]) => `<div class="sw"><i style="background:${c}"></i><span title="${esc(t(name))}">${esc(t(name))}</span></div>`).join("")}</div>` : ""}
    <p class="note" id="minNote"><b>${all.length}</b> ${t("in")} ${esc(here)}. ${t("Tap one for details.")} ${t("USGS list from 2005; later finds are missing.")}</p>`;
  $("#minSel").onchange = e => { minPick = e.target.value; renderMinerals(); $("#minSel").focus(); draw(); };
}
function setMinerals(on, pick) {
  layersOn.mines = on; if (pick) minPick = pick;
  if ($("#ly-mines")) $("#ly-mines").checked = on;
  renderMinerals(); draw();
}
