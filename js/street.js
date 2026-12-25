"use strict";
// The street map: a familiar road map with streets, towns and place names, under the same panels, search and
// layers as the hexagon map. Shares its names with the script in hex-map.html.
// The map itself is OpenStreetMap data served by OpenFreeMap (no key, no cookies, no request limit), drawn by
// MapLibre. Neither is loaded until someone opens this view. The atlas draws its own layers on the canvas above.

const STREET_STYLE = "https://tiles.openfreemap.org/styles/liberty";
const STREET_LINES = 25;             // px per km: closer than this, lines drawn for a 25 km grid would look falsely exact
let street = null;                   // null while the hexagons show, as `relief` is while the map is flat
let streetWait = null;               // the view is loading

// ------------------------------------------------------------------ the grid's projection and its inverse
// Same formula as project() in logic.js: +proj=laea +lat_0=5 +lon_0=20 +datum=WGS84, in km
const GEO = (() => {
  const A = 6378.137, E2 = 0.00669437999014, E = Math.sqrt(E2), rad = Math.PI / 180;
  const q = p => (1 - E2) * (Math.sin(p) / (1 - E2 * Math.sin(p) ** 2) - Math.log((1 - E * Math.sin(p)) / (1 + E * Math.sin(p))) / (2 * E));
  const QP = q(Math.PI / 2), P0 = 5 * rad, B0 = Math.asin(q(P0) / QP), RQ = A * Math.sqrt(QP / 2);
  const DD = A * Math.cos(P0) / Math.sqrt(1 - E2 * Math.sin(P0) ** 2) / (RQ * Math.cos(B0)), sin0 = Math.sin(B0), cos0 = Math.cos(B0);
  const a2 = E2 / 3 + 31 * E2 ** 2 / 180 + 517 * E2 ** 3 / 5040, a4 = 23 * E2 ** 2 / 360 + 251 * E2 ** 3 / 3780, a6 = 761 * E2 ** 3 / 45360;
  return {
    toGrid(lon, lat) {
      const dl = (lon - 20) * rad, b = Math.asin(q(lat * rad) / QP), k = RQ * Math.sqrt(2 / (1 + sin0 * Math.sin(b) + cos0 * Math.cos(b) * Math.cos(dl)));
      return [k * DD * Math.cos(b) * Math.sin(dl), k / DD * (cos0 * Math.sin(b) - sin0 * Math.cos(b) * Math.cos(dl))];
    },
    toLonLat(x, y) {
      const u = x / DD, v = y * DD, rho = Math.hypot(u, v);
      if (rho < 1e-9) return [20, 5];
      const c = 2 * Math.asin(Math.min(1, rho / (2 * RQ))), sc = Math.sin(c), cc = Math.cos(c);
      const b = Math.asin(cc * sin0 + v * sc * cos0 / rho);
      const lat = b + a2 * Math.sin(2 * b) + a4 * Math.sin(4 * b) + a6 * Math.sin(6 * b);
      return [20 + Math.atan2(u * sc, rho * cos0 * cc - v * sin0 * sc) / rad, lat / rad];
    },
  };
})();
// Web Mercator, the projection of road maps, with the world 1 wide
const mercX = lon => lon / 360 + .5, mercY = lat => .5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
const zoomOf = (s, lat) => Math.log2(s * 40075.017 * Math.cos(lat * Math.PI / 180) / 512);
const scaleOf = (zoom, lat) => 512 * 2 ** zoom / (40075.017 * Math.cos(lat * Math.PI / 180));

function streetScreen(x, y) {
  const [lon, lat] = GEO.toLonLat(x, y);
  return [(mercX(lon) - street.mx) * street.size + W / 2, (mercY(lat) - street.my) * street.size + H / 2];
}
function streetLonLat(px, py) {
  const x = (px - W / 2) / street.size + street.mx, y = (py - H / 2) / street.size + street.my;
  return [(x - .5) * 360, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
}
const streetWorld = (px, py) => GEO.toGrid(...streetLonLat(px, py));
// The grid is curved on this map, so what is in view is found along the edges, not from two corners
function streetBox(m) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    const [x, y] = streetWorld(-m + (W + 2 * m) * i / 4, -m + (H + 2 * m) * j / 4);
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  const slack = (b[2] - b[0]) * .03;
  return [b[0] - slack, b[1] - slack, b[2] + slack, b[3] + slack];
}

// ------------------------------------------------------------------ camera
function streetSync() {
  const { lng, lat } = street.map.getCenter(), zoom = street.map.getZoom();
  Object.assign(street, { mx: mercX(lng), my: mercY(lat), size: 512 * 2 ** zoom });
  [view.cx, view.cy] = GEO.toGrid(lng, lat); view.s = scaleOf(zoom, lat);
}
const streetCalm = smooth => smooth && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 520 : 0;
function streetCentre(x, y, s, smooth) {
  const p = insets(), center = GEO.toLonLat(x, y);
  street.map.easeTo({ center, zoom: s === view.s ? street.map.getZoom() : zoomOf(s, center[1]), offset: [(p.l - p.r) / 2, (p.t - p.b) / 2], duration: streetCalm(smooth) });
}
function streetFit(smooth) {
  const p = insets(), b = focus ? focus.box : home(), at = [];
  for (let i = 0; i <= 6; i++) for (const [x, y] of [[b[0] + (b[2] - b[0]) * i / 6, b[1]], [b[0] + (b[2] - b[0]) * i / 6, b[3]], [b[0], b[1] + (b[3] - b[1]) * i / 6], [b[2], b[1] + (b[3] - b[1]) * i / 6]]) at.push(GEO.toLonLat(x, y));
  const lon = at.map(a => a[0]), lat = at.map(a => a[1]);
  street.map.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], { padding: { top: p.t, bottom: p.b, left: p.l, right: p.r }, duration: streetCalm(smooth), maxZoom: 12 });
}

// ------------------------------------------------------------------ the figure picked under "Show me", as colours under the roads
const TINT_W = 3072, TINT_LON = [-27, 61], TINT_LAT = [40, -37];
let tintXY = null;
function tintCorners() {             // every tile's six corners on the picture, worked out once
  if (tintXY) return;
  const x0 = mercX(TINT_LON[0]), y0 = mercY(TINT_LAT[0]), k = TINT_W / (mercX(TINT_LON[1]) - x0), R1 = D / S3 * 1.03;
  tintXY = new Float32Array(N * 12);
  for (let i = 0; i < N; i++) for (let j = 0; j < 6; j++) {
    const [lon, lat] = GEO.toLonLat(HX[i] + CORN[j][0] * R1, HY[i] + CORN[j][1] * R1);
    tintXY[i * 12 + j * 2] = (mercX(lon) - x0) * k; tintXY[i * 12 + j * 2 + 1] = (mercY(lat) - y0) * k;
  }
}
function tintFill() {
  tintCorners();
  const cv = street.tintCanvas, c = cv.getContext("2d"), cf = colorFn(curLens), groups = new Map();
  for (let i = 0; i < N; i++) { if (focus && !focus.mask[i]) continue; const col = cf(i); if (!groups.has(col)) groups.set(col, []); groups.get(col).push(i); }
  c.clearRect(0, 0, cv.width, cv.height);
  for (const [col, ids] of groups) {
    c.fillStyle = col;
    for (let k = 0; k < ids.length; k += 200) {
      c.beginPath();
      for (const i of ids.slice(k, k + 200)) { c.moveTo(tintXY[i * 12], tintXY[i * 12 + 1]); for (let j = 1; j < 6; j++) c.lineTo(tintXY[i * 12 + j * 2], tintXY[i * 12 + j * 2 + 1]); c.closePath(); }
      c.fill();
    }
  }
}
function streetTint() {
  const { map } = street, key = street.tint ? lensKey() : "";
  if (street.tintKey === key) return;
  street.tintKey = key;
  if (map.getLayer("atlas")) map.setLayoutProperty("atlas", "visibility", key ? "visible" : "none");
  if (!key) return;
  if (!map.getSource("atlas")) {
    const h = Math.round((mercY(TINT_LAT[1]) - mercY(TINT_LAT[0])) * TINT_W / (mercX(TINT_LON[1]) - mercX(TINT_LON[0])));
    street.tintCanvas = Object.assign(document.createElement("canvas"), { width: TINT_W, height: h });
    tintFill();
    const [w, e] = TINT_LON, [n, s] = TINT_LAT;
    map.addSource("atlas", { type: "canvas", canvas: street.tintCanvas, animate: false, coordinates: [[w, n], [e, n], [e, s], [w, s]] });
    // Under the roads, borders and names. It fades out close up, where a 25 km tile says nothing about one street.
    const under = map.getStyle().layers.find(l => l["source-layer"] === "transportation" || l["source-layer"] === "boundary" || l.type === "symbol")?.id;
    map.addLayer({ id: "atlas", type: "raster", source: "atlas", paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, .62, 11, .3, 13, 0], "raster-fade-duration": 0 } }, under);
  } else { tintFill(); const src = map.getSource("atlas"); src.play(); src.pause(); }
}

// ------------------------------------------------------------------ drawing the atlas layers above the street map
function paintStreet() {
  ctx.clearRect(0, 0, W, H);
  if (street.lang !== LANG) streetNames();
  streetTint();
  const near = view.s < STREET_LINES, was = { rivers: layersOn.rivers, lakes: layersOn.lakes };
  if (near) {
    drawDisputed();
    if (focus) strokeSegs(focus.edge, "#d9541e", 2.4);
    layersOn.rivers = layersOn.lakes = false;                     // the street map has its own
    drawLandmarks();
    Object.assign(layersOn, was);
    drawRoutes(); drawClimate();
    if (sel != null) {
      ctx.strokeStyle = "#d9541e"; ctx.lineWidth = 2; ctx.beginPath();
      CORN.forEach(([x, y], k) => { const p = toScreen(HX[sel] + x * D / S3, HY[sel] + y * D / S3); k ? ctx.lineTo(...p) : ctx.moveTo(...p); });
      ctx.closePath(); ctx.stroke();
    }
  }
  drawPoints();
  if (typeof drawSlice === "function") drawSlice();
  streetPin();
}
function streetPin() {               // the place tapped or found; gone when nothing is picked
  if (sel == null) street.at = null;
  else if (!street.at || street.at.h !== sel) { const c = cityByHex.get(sel); street.at = { h: sel, ll: c ? [c.lon, c.lat] : GEO.toLonLat(HX[sel], HY[sel]) }; }
  const key = street.at ? street.at.ll.join() : "";
  if (street.pinKey === key) return;
  street.pinKey = key;
  if (key) street.pin.setLngLat(street.at.ll).addTo(street.map); else street.pin.remove();
}
const plainName = f => JSON.stringify(f).includes('"name');
function streetNames() {             // place names in the language chosen in the menu, where OpenStreetMap has them
  street.lang = LANG;
  for (const l of street.labels) street.map.setLayoutProperty(l.id, "text-field", LANG === "en" ? l.field : ["coalesce", ["get", "name:" + LANG], ["get", "name:latin"], ["get", "name"]]);
}
// For what the atlas does not have: directions, opening hours, photographs of the street
function streetActs() {
  if (!street || sel == null) return "";
  if (street.at?.h !== sel) streetPin();
  const [lon, lat] = street.at.ll;
  return `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)}%2C${lon.toFixed(5)}">${t("Open in Google Maps")}</a>`;
}

// The street map leaves Western Sahara without a name (its outline is in drawDisputed). The atlas has 55 members, so it is named here.
function nameWesternSahara(map) {
  const like = map.getStyle().layers.find(l => l.id === "label_country_3"), m = META.countries.find(m => m.iso === "ESH");
  if (!like || !m) return;
  map.addLayer({ id: "atlas-esh", type: "symbol", minzoom: 3, maxzoom: 8, layout: { ...like.layout, "text-field": civByIso.ESH.name }, paint: like.paint,
    source: { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: GEO.toLonLat(m.lx, m.ly) } } } });
}

// ------------------------------------------------------------------ opening and closing
const streetNote = text => { $("#streetNote").textContent = text || ""; $("#streetNote").hidden = !text; };
function streetButtons() {
  $("#streetBtn").setAttribute("aria-pressed", String(!!(street || streetWait)));
  $("#tintBtn").hidden = !street;
  if (street) $("#tintBtn").setAttribute("aria-pressed", String(street.tint));
  document.body.classList.toggle("streets", !!street);
}
function setTint(on) { if (!street || street.tint === on) return; street.tint = on; streetButtons(); renderLegend(); draw(); }
function rememberStreet(on) { try { localStorage.setItem("afciv-base", on ? "street" : "hex"); } catch (e) { /* storage unavailable */ } }
async function openStreet() {
  if (street || streetWait) return;
  const mine = streetWait = {};
  streetButtons(); streetNote(t("Loading the street map…"));
  let map;
  try {
    if (!$("#streetCss")) document.head.append(Object.assign(document.createElement("link"), { id: "streetCss", rel: "stylesheet", href: "vendor/maplibre/maplibre-gl.css" }));
    const gl = await import(new URL("vendor/maplibre/maplibre-gl.mjs", document.baseURI));
    if (streetWait !== mine) return;
    if (relief) setRelief(false);
    stopFly();
    const center = GEO.toLonLat(view.cx, view.cy);
    $("#street").hidden = false;
    map = mine.map = new gl.Map({ container: "street", style: STREET_STYLE, center, zoom: zoomOf(view.s, center[1]), minZoom: 1, maxZoom: 19, renderWorldCopies: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: W <= 760 } });
    map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation();
    map.addControl(new gl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new gl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), "bottom-right");
    map.addControl(new gl.ScaleControl({ maxWidth: 90 }), "bottom-right");
    await new Promise((ok, no) => {
      const late = setTimeout(() => no(new Error("The street map took too long")), 20000);
      map.once("style.load", () => { clearTimeout(late); ok(); });
      map.on("error", e => { clearTimeout(late); no(e.error); });      // after loading, a missing tile changes nothing here
    });
    if (streetWait !== mine) { map.remove(); return; }
    street = { map, tint: curLens.id !== "terrain", tintKey: "", lang: "en", at: null, pinKey: "", pin: new gl.Marker({ color: "#d93a2b" }),
      labels: map.getStyle().layers.filter(l => l.type === "symbol" && plainName(l.layout?.["text-field"] ?? "")).map(l => ({ id: l.id, field: l.layout["text-field"] })) };
    nameWesternSahara(map);
    map.on("move", () => { streetSync(); paint(); });
    map.on("movestart", () => { $("#tip").hidden = true; });
    map.on("mousedown", closeMenus); map.on("touchstart", closeMenus);
    map.on("click", e => streetTap(e));
    map.on("mousemove", e => { if (!e.originalEvent.buttons) hover({ clientX: e.point.x, clientY: e.point.y, pointerType: "mouse" }); });
    map.on("mouseout", () => { $("#tip").hidden = true; });
    streetWait = null;
    streetSync(); streetButtons(); streetNote(""); rememberStreet(true);
    renderLegend(); if (!$("#inspector").hidden && sel != null) renderInspector();
    if (focus) fit(); else paint();
  } catch (e) {
    if (streetWait !== mine) return;
    console.error(e); map?.remove(); streetWait = null; street = null;
    $("#street").hidden = true; streetButtons(); draw();
    streetNote(t("The street map could not be loaded. The hexagon map still works."));
  }
}
function closeStreet() {
  const map = street?.map || streetWait?.map;
  street = streetWait = null;
  map?.remove();
  $("#street").hidden = true;
  view.s = Math.max(.03, Math.min(6, view.s));
  rememberStreet(false); streetButtons(); streetNote("");
  renderLegend(); if (!$("#inspector").hidden && sel != null) renderInspector();
  if (focus) fit(); draw();
}
function setStreet(on) { if (on) openStreet(); else closeStreet(); }
function streetTap(e) {
  const { x, y } = e.point, mouse = e.originalEvent.pointerType !== "touch" && matchMedia("(pointer: fine)").matches, i = tileAt(x, y);
  if (typeof slicePick !== "undefined" && slicePick && sliceTap(x, y)) return;
  if (i != null && (!focus || focus.mask[i])) street.at = { h: i, ll: [e.lngLat.lng, e.lngLat.lat] };
  if (i == null && !focus && !mineralAt(x, y, 18) && !hazardAt(x, y, 18) && !street.map.queryRenderedFeatures(e.point).some(f => f.sourceLayer === "water")) return select(null);
  tapAt(x, y, mouse);
}
function setupStreet() {
  new ResizeObserver(() => document.documentElement.style.setProperty("--lg-h", $("#legend").offsetHeight + "px")).observe($("#legend"));
  $("#streetBtn").onclick = () => { $("#hint").hidden = true; setStreet(!(street || streetWait)); };
  $("#tintBtn").onclick = () => setTint(!street.tint);
  const asked = new URLSearchParams(location.search).get("view");
  let kept = null; try { kept = localStorage.getItem("afciv-base"); } catch (e) { /* storage unavailable */ }
  if (asked === "street" || (!asked && kept === "street")) setStreet(true);
}
