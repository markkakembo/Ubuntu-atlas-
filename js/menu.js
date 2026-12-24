// The "Show me" menu: maps sorted by theme, each with a small picture of itself.
// The hidden #lens select stays the record of the current map, so links, the chat and setLens() work unchanged.
// A layer that is not named here is placed by its group, and an unknown group goes under "More".
// Theme and section names are phrases that i18n/ already translates.
const menuIcon = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const THEMES = [
  { id: "glance", name: "at a glance", hue: "#d9a441", icon: '<path d="M12 3l2.6 5.6 6 .7-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.7z"/>',
    sections: [["", ["terrain", "political", "density", "rel_major", "wealth", "health", "pfpr", "el_turnout"]]] },
  { id: "land", name: "Land & nature", hue: "#8fbb5c", icon: '<path d="M3 19l6-10 4 6 2.5-3.5L21 19z"/><circle cx="17" cy="6" r="2"/>',
    sections: [["Landscape", ["terrain", "elev", "forest", "food"], ["Land"]],
      ["Weather & climate", ["cl_temp", "cl_rain", "cl_wind", "cl_dry"], ["Climate"]]] },
  { id: "people", name: "People", hue: "#e0a062", icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c0-3.5 2.7-5.5 6-5.5s6 2 6 5.5M15.5 5.2a3 3 0 010 5.6M17.5 14.3c2.2.7 3.5 2.5 3.5 5.2"/>',
    sections: [["People", ["density", "youth", "dhs_tfr", "census"], ["People"]],
      ["Religion & ethnicity", ["rel_major", "faith", "rel_muslim", "rel_christian", "rel_catholic", "rel_trad", "eth_frac", "eth_top", "homeland"], ["Faith & ethnicity (by region)"]]] },
  { id: "health", name: "Health", hue: "#e07f77", icon: '<path d="M12 20s-8-4.8-8-10.7A4.3 4.3 0 0112 7a4.3 4.3 0 018 2.3C20 15.2 12 20 12 20z"/><path d="M8 12h2.2l1.3-2.5 1.8 4 1-1.5H16"/>',
    sections: [["Health & living conditions", ["health", "clinics", "dhs_water", "dhs_u5m", "dhs_stunting", "dhs_vacc"], ["Health", "Household surveys (DHS)"]],
      ["Malaria", ["pfpr", "malaria_rdt", "itn"]],
      ["Disease outbreaks", ["hiv", "tb", "cholera", "mpox", "ebola"], ["Epidemics"]]] },
  { id: "money", name: "Money & work", hue: "#f0cd6a", icon: '<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v5.5c0 1.7 3.1 3 7 3s7-1.3 7-3V6.5M5 12v5.5c0 1.7 3.1 3 7 3s7-1.3 7-3V12"/>',
    sections: [["Money & work", ["wealth", "gold", "growth", "poverty", "dhs_poorest"], ["Economy"]],
      ["Energy & industry", ["electric", "dhs_elec", "power"], ["Production"]],
      ["Learning & science", ["dhs_women_sec", "tertiary", "science", "internet", "dhs_mobile_w"], ["Science"]]] },
  { id: "politics", name: "Countries & politics", hue: "#7fb0dc", icon: '<path d="M4 9.5L12 4l8 5.5zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16"/>',
    sections: [["Countries", ["political", "governance", "auregion", "blocs", "afcfta"], ["Political"]],
      ["Elections", ["el_turnout", "el_win", "el_margin", "el_seats"], ["Elections"]]] },
  { id: "risks", name: "Risks & conflict", hue: "#ee9460", icon: '<path d="M12 4l9 16H3zM12 10v4.5M12 17.3v.2"/>',
    sections: [["Risks & conflict", ["conflict", "inform", "quakes"], ["Hazards"]]] },
  { id: "genes", name: "Ancestry & genomes", hue: "#b7a0e4", icon: '<path d="M8 3c0 6 8 6 8 12M16 3c0 6-8 6-8 12M8 15c0 2.5.5 4 1.5 6M16 15c0 2.5-.5 4-1.5 6M9 5.5h6M9 12.5h6"/>',
    sections: [["Ancestry & genomes", ["g_apol1", "g_apol1_hr", "g_hbs", "g_duffy", "g_g6pd", "g_lct", "g_coverage"], ["Genomes"]]] },
];
const MORE_THEME = { id: "more", name: "More", hue: "#9fb0b4", icon: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>', sections: [] };
const EXTRAS = { id: "extras", name: "On the map", hue: "#5cc0b4", icon: '<path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/>' };
// Everyday words that neither the name nor the description of a map contains.
const MENU_WORDS = { wealth: "gdp rich money salary", gold: "gdp money", health: "age old", clinics: "hospital doctor", density: "population", youth: "children kids",
  food: "crops agriculture food", forest: "trees jungle", conflict: "war violence", dhs_water: "clean water", electric: "power energy", dhs_elec: "power energy",
  g_hbs: "dna genes", rel_major: "faith islam christianity", faith: "islam christianity", rel_muslim: "islam", dhs_women_sec: "education girls school", tertiary: "education college students" };

/** The themes as they stand for this set of layers: [{ ...theme, sections: [[title, layers]] }]. Every layer has one home. */
function sortLenses(lenses) {
  const byId = new Map(lenses.map(L => [L.id, L])), named = new Set(THEMES.slice(1).flatMap(T => T.sections.flatMap(s => s[1])));
  const rest = lenses.filter(L => !named.has(L.id)), placed = new Set();
  const out = THEMES.map(T => ({ ...T, sections: T.sections.map(([title, ids, groups = []]) => {
    const extra = rest.filter(L => groups.includes(L.group0));
    extra.forEach(L => placed.add(L));
    return [title, [...ids.map(id => byId.get(id)).filter(Boolean), ...extra]];
  }).filter(s => s[1].length) }));
  const left = rest.filter(L => !placed.has(L));
  if (left.length) out.push({ ...MORE_THEME, sections: [...new Set(left.map(L => L.group0))].map(g => [g, left.filter(L => L.group0 === g)]) });
  return out;
}

// ------------------------------------------------------------------ small pictures of each map
const THUMB = 220;                                       // pixels across, for sharp screens
let thumbGrid = null;
const thumbs = new Map(), rgbMemo = new Map();
function toRgb(c) {
  if (!rgbMemo.has(c)) rgbMemo.set(c, c[0] === "#" ? hex2rgb(c) : c.match(/[\d.]+/g).slice(0, 3).map(Number));
  return rgbMemo.get(c);
}
function drawThumb(L) {
  const wide = BB[2] - BB[0], high = BB[3] - BB[1], w = THUMB, h = Math.round(THUMB * high / wide);
  if (!thumbGrid) {
    thumbGrid = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = hexAt(BB[0] + (x + .5) / w * wide, BB[3] - (y + .5) / h * high);
      if (i != null) thumbGrid.push([(y * w + x) * 4, i]);
    }
  }
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d"), im = g.createImageData(w, h), colour = colorFn(L, L.dom);
  for (const [at, i] of thumbGrid) { const c = toRgb(colour(i)); im.data[at] = c[0]; im.data[at + 1] = c[1]; im.data[at + 2] = c[2]; im.data[at + 3] = 255; }
  g.putImageData(im, 0, 0);
  return cv;
}
function thumbOf(L) {
  if (L.group0 === "Climate") return drawThumb(L);       // weather maps change with the month
  const key = L.id === "blocs" ? "blocs " + $("#rec").value : L.id;
  if (!thumbs.has(key)) thumbs.set(key, drawThumb(L));
  return thumbs.get(key);
}

// ------------------------------------------------------------------ the menu
let menuTheme = null, menuJob = 0;
const homeOf = L => sortLenses(LENSES).find(T => T.id !== "glance" && T.sections.some(s => s[1].includes(L)));
function renderLensButton() {
  const T = homeOf(curLens);
  $("#lensBtn").innerHTML = `<span class="lico" style="color:${T.hue}">${menuIcon(T.icon)}</span><span class="lname">${esc(curLens.name)}</span><span class="lchev" aria-hidden="true"></span>`;
  $("#lensBtn").setAttribute("aria-label", t("Show me") + ": " + curLens.name);
}
const extraSwitches = () => [...document.querySelectorAll("#layers .lhead, #layers label")].reduce((out, el) => {
  if (el.matches(".lhead")) out.push([el.textContent, []]); else out.at(-1)?.[1].push({ name: el.textContent.trim(), box: el.querySelector("input") });
  return out;
}, []);
const cardHtml = L => `<button type="button" class="lcard" data-lens="${L.id}" ${L === curLens ? 'aria-current="true"' : ""}><span class="lpic"></span><span class="lcap">${esc(L.name)}</span></button>`;
const switchHtml = x => `<button type="button" class="lswitch" data-switch="${x.box.id}" aria-pressed="${x.box.checked}"><i aria-hidden="true"></i>${esc(x.name)}</button>`;
const sectionHtml = (title, body, kind) => `<section>${title ? `<h3>${esc(title)}</h3>` : ""}<div class="${kind}">${body}</div></section>`;
function describeLens(id) {
  const L = LENSES.find(l => l.id === id) || curLens;
  $("#lensNote").innerHTML = `<b>${esc(L.name)}</b> ${esc(L.desc || "")}`;
}
const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Maps whose words start with every word typed, best first: in the name, then in the extra words, then in the description. */
function findLenses(q) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const has = (text, w) => (" " + fold(text).replace(/[^\p{L}\p{N}]+/gu, " ")).includes(" " + w);
  const score = L => Math.min(...words.map(w => has(L.name, w) || fold(L.name).startsWith(w) ? 3 : has(`${L.name0} ${PLAIN[L.id]?.[0]} ${MENU_WORDS[L.id]}`, w) ? 2 : has(L.desc, w) ? 1 : LANG === "zh" && fold(L.name + L.desc).includes(w) ? 1 : 0));
  return words.length ? LENSES.map(L => [score(L), L]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]) : [];
}
function renderLensMenu() {
  const themes = [...sortLenses(LENSES), EXTRAS], q = $("#lensFind").value.trim();
  $("#lensRail").innerHTML = themes.map(T => `<button type="button" role="tab" id="lt-${T.id}" data-theme="${T.id}" aria-controls="lensPane" aria-selected="${!q && T.id === menuTheme}" tabindex="${T.id === menuTheme ? 0 : -1}" style="--hue:${T.hue}">${menuIcon(T.icon)}<span>${esc(t(T.name))}</span></button>`).join("");
  let html;
  if (q) {
    const found = findLenses(q), extra = extraSwitches().flatMap(g => g[1]).filter(x => fold(x.name).split(/\s+/).some(w => w.startsWith(fold(q))) || fold(x.name).startsWith(fold(q)));
    html = (found.length ? sectionHtml("", found.map(cardHtml).join(""), "lgrid") : "") + (extra.length ? sectionHtml(t(EXTRAS.name), extra.map(switchHtml).join(""), "lswitches") : "")
      || `<p class="lnone">${esc(t("none listed"))}</p>`;
  } else if (menuTheme === "extras") html = extraSwitches().map(([title, xs]) => sectionHtml(title, xs.map(switchHtml).join(""), "lswitches")).join("");
  else {
    const T = themes.find(x => x.id === menuTheme);
    html = T.sections.map(([title, ls]) => sectionHtml(T.sections.length > 1 ? t(title) : "", ls.map(cardHtml).join(""), "lgrid")).join("");
  }
  const pane = $("#lensPane");
  pane.innerHTML = html; pane.scrollTop = 0;
  if (q) pane.removeAttribute("aria-labelledby"); else pane.setAttribute("aria-labelledby", "lt-" + menuTheme);
  describeLens(curLens.id);
  paintPictures();
}
/** Draws the pictures one at a time, so opening a theme never holds up the page. The legend calls this too: some figures arrive late. */
function paintPictures() {
  const job = ++menuJob, todo = $("#lensMenu").hidden ? [] : [...document.querySelectorAll("#lensPane .lcard")];
  const next = () => {
    if (job !== menuJob || !todo.length) return;
    const card = todo.shift(), L = LENSES.find(l => l.id === card.dataset.lens), copy = document.createElement("canvas"), src = thumbOf(L);
    copy.width = src.width; copy.height = src.height; copy.getContext("2d").drawImage(src, 0, 0);
    card.querySelector(".lpic").replaceChildren(copy);
    setTimeout(next);
  };
  next();
}
function placeLensMenu() {
  const m = $("#lensMenu"), b = $("#lensBtn").getBoundingClientRect(), phone = matchMedia("(max-width: 760px)").matches;
  m.style.top = document.querySelector(".bar").getBoundingClientRect().bottom + 6 + "px";
  const start = document.documentElement.dir === "rtl" ? b.right - m.offsetWidth : b.left;
  m.style.left = phone ? "" : Math.max(16, Math.min(start, window.innerWidth - m.offsetWidth - 16)) + "px";
}
function openLensMenu() {
  closeMenus();
  $("#hint").hidden = true;
  $("#lensFind").value = "";
  menuTheme = homeOf(curLens).id;
  $("#lensMenu").hidden = false; $("#lensBtn").setAttribute("aria-expanded", "true");
  renderLensMenu(); placeLensMenu();
  $("#lensPane [aria-current]")?.scrollIntoView({ block: "nearest" });
  // On a phone, focusing the box would raise the keyboard over the menu.
  if (matchMedia("(hover: hover)").matches) $("#lensFind").focus();
}
function closeLensMenu(back) {
  const was = !$("#lensMenu").hidden;
  $("#lensMenu").hidden = true; $("#lensBtn").setAttribute("aria-expanded", "false"); menuJob++;
  if (was && back) $("#lensBtn").focus();
  return was;
}
function pickLens(id) {
  setLens(id);
  try { localStorage.setItem("afciv-lens", id); } catch (e) { /* storage unavailable */ }
  closeLensMenu(true);
}
function setupLensMenu() {
  const menu = $("#lensMenu"), pane = $("#lensPane"), rail = $("#lensRail"), box = $("#lensFind");
  const showTheme = id => { menuTheme = id; box.value = ""; renderLensMenu(); };
  $("#lensBtn").onclick = () => { if (menu.hidden) openLensMenu(); else closeLensMenu(); };
  rail.onclick = e => { const b = e.target.closest("button"); if (b) { showTheme(b.dataset.theme); $("#lt-" + menuTheme).focus(); } };
  rail.onkeydown = e => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key], tabs = [...rail.children], at = tabs.indexOf(document.activeElement);
    if (!step || at < 0) return;
    e.preventDefault(); showTheme(tabs[(at + step + tabs.length) % tabs.length].dataset.theme); $("#lt-" + menuTheme).focus();
  };
  box.oninput = renderLensMenu;
  box.onkeydown = e => {
    if (e.key === "Enter") { e.preventDefault(); if (box.value.trim()) pane.querySelector("button")?.click(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); pane.querySelector("button")?.focus(); }
  };
  pane.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.lens) return pickLens(b.dataset.lens);
    const input = document.getElementById(b.dataset.switch); input.click(); b.setAttribute("aria-pressed", String(input.checked));
  };
  pane.onkeydown = e => {
    if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const all = [...pane.querySelectorAll("button")], from = document.activeElement.getBoundingClientRect(), rtl = document.documentElement.dir === "rtl";
    const at = all.indexOf(document.activeElement);
    let to;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") to = all[at + ((e.key === "ArrowRight") !== rtl ? 1 : -1)];
    else {
      const down = e.key === "ArrowDown", rows = all.map(b => [b, b.getBoundingClientRect()]).filter(([, r]) => down ? r.top > from.top + 4 : r.top < from.top - 4);
      const row = down ? Math.min(...rows.map(x => x[1].top)) : Math.max(...rows.map(x => x[1].top));
      to = rows.filter(x => Math.abs(x[1].top - row) < 4).sort((a, b) => Math.abs(a[1].left - from.left) - Math.abs(b[1].left - from.left))[0]?.[0];
      if (!to && !down) to = box;
    }
    e.preventDefault(); to?.focus();
  };
  const note = e => { const b = e.target.closest?.("[data-lens]"); if (b) describeLens(b.dataset.lens); };
  pane.addEventListener("pointerover", note); pane.addEventListener("focusin", note);
  pane.addEventListener("pointerleave", () => describeLens(curLens.id));
  document.addEventListener("focusin", e => { if (!menu.hidden && !e.target.closest(".lens")) closeLensMenu(); });
  window.addEventListener("resize", () => { if (!menu.hidden) placeLensMenu(); });
}
