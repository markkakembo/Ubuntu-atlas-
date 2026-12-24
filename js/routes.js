"use strict";
// Railways, sea routes and flights, in use and former, with capacity where a publisher gives one.
// data/routes.json is written by scripts/data/routes.py. Shares its names with the script in hex-map.html.

let ROUTES = null, routesFailed = false;
const ROUTE_C = { open: "#8fe3a1", dated: "#a9c7e8", closed: "#ff9d6b", building: "#ffe08a", unknown: "#c8c2b4", lane: "#6cc0ea", ferry: "#b7f0ff", sail: "#e8a0c8" };
const RAIL_WORD = { open: "In use", disused: "Disused", abandoned: "Abandoned", razed: "Track removed", suspended: "Suspended", construction: "Being built", rehabilitation: "Being repaired",
  planned: "Planned", proposed: "Proposed", unknown: "Status not known", closed: "Closed", building: "Being built" };
const routesOn = () => layersOn.rail || layersOn.sea || layersOn.air;
const routeKind = r => r.s === "planned" ? "building" : r.s;

async function loadRoutes() {
  const get = await fetch("data/routes.json");
  if (!get.ok) throw new Error("routes.json " + get.status);
  const data = await get.json(), box = lines => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of lines) for (let k = 0; k < c.length; k += 2) { b[0] = Math.min(b[0], c[k]); b[1] = Math.min(b[1], c[k + 1]); b[2] = Math.max(b[2], c[k]); b[3] = Math.max(b[3], c[k + 1]); }
    return b;
  };
  const item = (kind, r, lines, isos, former) => ({ kind, r, lines, isos, former, box: box(lines) });
  const place = id => data.airports[id];
  data.items = {
    rail: data.rail.map(r => item("rail", r, r.c, [r.iso], r.s === "closed")),
    sea: [...data.lanes.map(c => item("lane", {}, [c], null, false)), ...data.sailing.map(r => item("sail", r, [r.c], r.iso, true)), ...data.ferries.map(r => item("ferry", r, [r.c], r.iso, false))],
    air: data.air.map(r => item("air", r, [r.c], [place(r.a)[4], place(r.b)[4]].filter(Boolean), r.s === "closed" || r.s === "moved")).reverse(),   // busiest drawn last, on top
  };
  ROUTES = data;
}
function startRoutes() {
  loadRoutes().catch(e => { routesFailed = true; console.error(e); }).finally(() => { renderLegend(); if (!$("#inspector").hidden) renderInspector(); draw(); });
}

// The whole continent shows the main flights only. A country or a closer view shows all of them.
const wideView = () => !focus && view.s < 0.16;
function routeShown(o) {
  if (o.former && !layersOn.former) return false;
  if (focus && o.isos && !o.isos.includes(focus.iso)) return false;
  if (o.kind === "air" && wideView() && (o.r.seats || o.r.peak?.[0] || 0) < 50000) return false;
  if (relief) return true;
  const [x0, y0, x1, y1] = routeBox ||= worldBox(0);
  return o.box[0] < x1 && o.box[2] > x0 && o.box[1] < y1 && o.box[3] > y0;
}
function routeStyle(o) {
  const near = view.s > 0.3 ? 1.5 : 1;
  if (o.kind === "lane") return [ROUTE_C.lane, 1, .55, []];
  if (o.kind === "sail") return [ROUTE_C.sail, .7, focus ? .5 : .16, []];
  if (o.kind === "ferry") return [ROUTE_C.ferry, 1.4, .9, [2, 3]];
  if (o.kind === "air") {
    if (o.former) return [ROUTE_C.closed, 1, .6, [5, 4]];
    return [ROUTE_C[o.r.s], .7 + Math.sqrt(o.r.seats || 0) / 380, o.r.seats ? .6 : .3, []];
  }
  const k = routeKind(o.r);
  return [ROUTE_C[k], (k === "open" ? 1.7 : 1.4) * near, .95, k === "closed" ? [5, 3] : k === "building" ? [2, 3] : []];
}
let wasWide = null, routeBox = null;     // what is in view, worked out once per drawing
function drawRoutes() {
  routeBox = null;
  if (!ROUTES || !routesOn()) return;
  if (layersOn.air && wasWide !== wideView()) { wasWide = wideView(); renderLegend(); }   // the note on hidden flights
  ctx.save(); ctx.lineCap = "butt"; ctx.lineJoin = "round";
  for (const layer of ["sea", "air", "rail"]) {
    if (!layersOn[layer]) continue;
    for (const o of ROUTES.items[layer]) {
      if (!routeShown(o)) continue;
      const [c, w, a, dash] = routeStyle(o);
      ctx.beginPath(); for (const l of o.lines) polyline(l);
      if (layer === "rail") { ctx.strokeStyle = "rgba(6,14,18,.75)"; ctx.lineWidth = w + 1.8; ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.stroke(); }   // keeps the line clear of the map below
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.globalAlpha = a; ctx.setLineDash(dash); ctx.stroke();
    }
  }
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  if (layersOn.sea) for (const p of ROUTES.ports) {
    if (focus && p.iso !== focus.iso) continue;
    const [sx, sy] = toScreen(p.x, p.y);
    ctx.fillStyle = "rgba(108,192,234,.45)"; ctx.strokeStyle = "#d8f1ff"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(sx, sy, portSize(p), 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
const portSize = p => 2 + Math.sqrt((p.tons || 0) / 1e6) * (view.s > 0.16 ? 1.2 : .7);

// ------------------------------------------------------------------ words
const tons = v => v >= 1e6 ? fmt(v / 1e6, 1) + " " + t("million tonnes") : fmt(v) + " " + t("tonnes");
const airName = id => { const [name, city, , code] = ROUTES.airports[id]; return `${city || name}${code ? " (" + code + ")" : ""}`; };
function airWords(r) {
  const ways = r.ways === 1 ? t("one direction") : t("both directions");
  if (r.s === "open") return tf("{n} seats in {y}, {w}", { n: fmt(r.seats), y: r.year, w: ways });
  if (r.s === "moved") return tf("Moved to another airport of the same city. Last seats here: {n} in {y}", { n: fmt(r.seats), y: r.year });
  if (r.s === "closed") return tf("Former route: no seats reported in {l}. Last {n} in {y}, most {p} in {q}", { l: ROUTES.air_latest, n: fmt(r.seats), y: r.year, p: fmt(r.peak[0]), q: r.peak[1] });
  return r.seats ? tf("{n} seats in {y}, {w}. No later figure", { n: fmt(r.seats), y: r.year, w: ways }) : tf("Listed in {y}. Seats not published here, and not known if it still flies", { y: r.year });
}
const portWords = p => [p.tons ? tf("ships able to carry {n} a year", { n: tons(p.tons) }) : t("no capacity figure published"), p.calls ? tf("{c} calls a year", { c: fmt(p.calls) }) : ""].filter(Boolean).join(", ");
function railWords(r) {
  const gauge = /^\d+$/.test(r.g || "") ? tf("{n} mm track", { n: r.g }) : r.g === "dual" ? t("dual-gauge track") : "";
  const use = { freight: t("freight"), passenger: t("passengers"), mixed: t("freight and passengers") }[r.m] || "";
  const state = r.src === "osm" && r.d === "open" ? t("In use on OpenStreetMap only, not confirmed") : r.now === "open" && r.s === "unknown" ? t("In use on OpenStreetMap, being built in the 2025 database")
    : t(RAIL_WORD[r.d]) + (r.now ? ` (${t(r.now === "open" ? "OpenStreetMap shows it in use" : "OpenStreetMap shows it closed")})` : "");
  return [state, tf("{n} km", { n: fmt(r.km) }), gauge, use, r.e ? t("electric") : ""].filter(Boolean).join(" · ");
}
function routeTip(o) {
  const r = o.r, head = (a, b) => `<b>${esc(a)}</b><br>${esc(b)}`;
  if (o.kind === "port") return head(tf("Port of {p}", { p: r.n }), portWords(r) + (r.tons ? ` (${t("average 2019 to 2024")})` : ""));
  if (o.kind === "rail") return head(r.n || t(r.metro ? "City railway" : "Unnamed railway"), railWords(r)) + `<br><span style="color:var(--muted)">${t("Line capacity: not published")}</span>`;
  if (o.kind === "air") return head(`${airName(r.a)} – ${airName(r.b)}`, airWords(r));
  if (o.kind === "ferry") return head(r.n || t("Ferry"), `${t("Ferry")} · ${tf("{n} km", { n: fmt(r.km) })} · ${t("capacity not published")}`);
  if (o.kind === "sail") return head(`${r.ship}, ${r.y}`, `${tf("{n} sailing ship, {d} days", { n: r.nation, d: r.days })}${r.a || r.b ? ` · ${r.a || "?"} – ${r.b || "?"}` : ""}`);
  return head(t("Shipping lane"), t("Modelled path between ports, not a ship's track. Capacity is given at the ports"));
}
function routeAt(px, py) {
  if (!ROUTES || !routesOn() || relief || (street && view.s >= STREET_LINES)) return null;
  if (layersOn.sea) {
    const p = ROUTES.ports.find(p => { const [sx, sy] = toScreen(p.x, p.y); return (!focus || p.iso === focus.iso) && Math.hypot(sx - px, sy - py) < portSize(p) + 3; });
    if (p) return { kind: "port", r: p };
  }
  const [x, y] = toWorld(px, py), reach = 6 / view.s;
  let best = null, at = reach * reach;
  for (const layer of ["rail", "air", "sea"]) {
    if (!layersOn[layer]) continue;
    for (const o of ROUTES.items[layer]) {
      if (x < o.box[0] - reach || x > o.box[2] + reach || y < o.box[1] - reach || y > o.box[3] + reach || !routeShown(o)) continue;
      for (const c of o.lines) for (let k = 0; k + 3 < c.length; k += 2) {
        const dx = c[k + 2] - c[k], dy = c[k + 3] - c[k + 1], u = Math.max(0, Math.min(1, ((x - c[k]) * dx + (y - c[k + 1]) * dy) / (dx * dx + dy * dy || 1)));
        const d = (x - c[k] - u * dx) ** 2 + (y - c[k + 1] - u * dy) ** 2;
        if (d < at) { at = d; best = o; }
      }
    }
    if (best) return best;
  }
  return null;
}

// ------------------------------------------------------------------ key and country panel
function routeKey() {
  if (!routesOn()) return "";
  if (routesFailed) return `<div class="caution">${t("The routes could not be loaded. Reload to try again.")}</div>`;
  if (!ROUTES) return `<div class="caution">${t("Loading routes…")}</div>`;
  const line = (c, dash, name) => `<span><svg width="22" height="8" aria-hidden="true"><path d="M0 4h22" stroke="${c}" stroke-width="2.5" stroke-dasharray="${dash}"/></svg> ${esc(name)}</span>`;
  const rows = [], old = layersOn.former, C = ROUTE_C;
  if (layersOn.rail) rows.push([t("Railways"), line(C.open, "", t("in use")) + (old ? line(C.closed, "5 3", t("closed")) : "") + line(C.building, "2 3", t("being built, repaired or planned")) + line(C.unknown, "", t("not confirmed"))]);
  if (layersOn.sea) rows.push([t("Sea"), line(C.lane, "", t("shipping lanes")) + line(C.ferry, "2 3", t("ferries")) + (old ? line(C.sail, "", tf("sailing ships, {a} to {b}", { a: ROUTES.sailing[0].y, b: ROUTES.sailing.at(-1).y })) : "")]);
  if (layersOn.air) rows.push([t("Flights"), line(C.open, "", tf("seats reported in {y}", { y: ROUTES.air_latest })) + line(C.dated, "", t("last known up to 2019")) + (old ? line(C.closed, "5 4", t("former")) : "")]);
  const hints = [layersOn.air && wideView() ? t("Showing flights with 50,000 seats a year or more. Zoom in or pick a country for the rest.") : "", layersOn.sea ? t("Port circles show how much the ships that called could carry.") : ""].filter(Boolean).join(" ");
  return `<div class="routekey">${rows.map(([n, h]) => `<div><b>${esc(n)}</b> ${h}</div>`).join("")}${hints ? `<small class="hints">${esc(hints)}</small>` : ""}<small>${t("Railways and ferries")} © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></small></div>`;
}
function routesBlock(c) {
  const head = `<div class="sec">${t("Rail, sea and air routes")}</div>`;
  if (!ROUTES) return head + `<p class="note">${t(routesFailed ? "The routes could not be loaded. Reload to try again." : "Loading routes…")}</p>`;
  const now = ROUTES.countries[c.iso], row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
  const total = (key, name, unit) => now[key] ? row(name, `${esc(fmt(now[key][0]))}${unit ? " " + esc(unit) : ""} <span class="chip">${now[key][1]}</span>`) : "";
  const rail = ROUTES.rail.filter(r => r.iso === c.iso).sort((a, b) => b.km - a.km), km = s => rail.filter(r => r.s === s).reduce((a, r) => a + r.km, 0);
  const ports = ROUTES.ports.filter(p => p.iso === c.iso).sort((a, b) => b.tons - a.tons);
  const air = ROUTES.items.air.filter(o => o.isos.includes(c.iso)).map(o => o.r).reverse(), ferries = ROUTES.ferries.filter(f => f.iso.includes(c.iso)), sail = ROUTES.sailing.filter(s => s.iso.includes(c.iso));
  const list = (name, items, say) => items.length ? `<details class="more"><summary>${esc(name)} (${fmt(items.length)})</summary><ul class="routes">${items.map(x => `<li>${say(x)}</li>`).join("")}</ul></details>` : "";
  const railRow = r => `<b>${esc(r.n || t(r.metro ? "City railway" : "Unnamed railway"))}</b>: ${esc(railWords(r))}`, airRow = r => `<b>${esc(airName(r.a))} – ${esc(airName(r.b))}</b>: ${esc(airWords(r))}`;
  const lengths = [["open", "Railway in use, mapped"], ["closed", "Railway closed, mapped"], ["building", "Railway being built or repaired"], ["planned", "Railway planned"], ["unknown", "Railway not confirmed"]];
  const pick = (rows, ...s) => rows.filter(r => s.includes(r.s));
  return head + `<dl class="kv" id="routes">${lengths.filter(([s]) => km(s)).map(([s, n]) => row(t(n), tf("{n} km", { n: fmt(km(s)) }))).join("") || row(t("Railways"), t("none mapped"))}
      ${total("rail_goods", t("Rail freight carried"), t("million tonne-km"))}${total("rail_people", t("Rail passengers carried"), t("million passenger-km"))}
      ${total("containers", t("Containers handled at ports"), "TEU")}${total("air_people", t("Passengers on the country's airlines"), "")}</dl>
    ${list(t("Railways in use"), pick(rail, "open"), railRow)}${list(t("Railways closed"), pick(rail, "closed"), railRow)}${list(t("Railways being built, repaired or planned"), pick(rail, "building", "planned"), railRow)}${list(t("Railways not confirmed"), pick(rail, "unknown"), railRow)}
    ${list(t("Seaports"), ports, p => `<b>${esc(p.n)}</b>: ${esc(portWords(p))}`)}
    ${list(t("Ferries"), ferries, f => `<b>${esc(f.n || t("Unnamed ferry"))}</b>: ${esc(tf("{n} km", { n: fmt(f.km) }))}`)}
    ${list(t("Former sailing-ship passages"), sail, s => `<b>${esc(s.ship)}, ${s.y}</b>: ${esc(s.nation)}, ${esc(tf("{n} days", { n: s.days }))}`)}
    ${list(tf("Flights with seats reported in {y}", { y: ROUTES.air_latest }), pick(air, "open"), airRow)}${list(t("Flights last known up to 2019"), pick(air, "dated"), airRow)}${list(t("Former flights"), pick(air, "closed", "moved"), airRow)}
    <p class="note">${t("Capacity is shown only where a publisher gives it: seats for flights, and the size of ships that called for ports. No open source gives the capacity of single railway lines or ferries, so those are blank and only national totals are shown. Totals are what was carried, not the most that could be.")}</p>
    <p class="note">${t("Data: African Transport Systems Database, OpenStreetMap, Eurostat, OpenFlights, CLIWOC logbooks and the World Bank. Details are under About.")}</p>`;
}
