"use strict";
// The land in 3D: every 25 km tile raised to its average elevation, seen from any side and
// cut through. It draws into the same canvas as the flat map, so layers, places, search and
// tapping work in both. Shares its names with the script in hex-map.html.

let relief = null;                   // null while the map is flat
const HEIGHTS = [1, 2, 5, 10, 15, 25, 40, 60, 80, 100, 150, 200];
const FLOOR = -200;                  // metres: where the block of land ends, a little under the lowest land tile
let reliefMore = null;                // whether the sliders are open; at first, only on wide screens
let RELIEF_H = null, RELIEF_LIT = null, reliefGl = null;

// 135 tiles on the coast average in the sea floor and come out below zero. They are drawn at sea level.
// Land that really lies below the sea (Qattara, Danakil) keeps its depth.
function reliefHeights() {
  if (RELIEF_H) return;
  RELIEF_H = new Float32Array(N); RELIEF_LIT = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const e = HEX.e[i];
    RELIEF_H[i] = e < 0 && AX.some(([q, r]) => !keyToHex.has((HEX.q[i] + q) * 100000 + HEX.r[i] + r)) ? 0 : e;
  }
  for (let i = 0; i < N; i++) {      // slope towards the light in the north-west
    let gx = 0, gy = 0;
    for (const [q, r, a] of AX) {
      const j = keyToHex.get((HEX.q[i] + q) * 100000 + HEX.r[i] + r), d = (j === undefined ? RELIEF_H[i] : RELIEF_H[j]) - RELIEF_H[i];
      gx += d * Math.cos(a * Math.PI / 180); gy += d * Math.sin(a * Math.PI / 180);
    }
    RELIEF_LIT[i] = Math.max(.62, Math.min(1.3, 1 + (gx - gy) / 2600));
  }
}

// ------------------------------------------------------------------ projection: parallel, so equal heights look equal everywhere
function reliefFrame() {
  const yaw = relief.yaw * Math.PI / 180, tilt = relief.tilt * Math.PI / 180;
  Object.assign(relief, { c: Math.cos(yaw), s: Math.sin(yaw), up: Math.sin(tilt), rise: Math.cos(tilt) });
  relief.k = relief.tall / 1000;     // metres to drawn kilometres
  const [lo, hi] = reliefDepth();
  relief.edge = relief.cut ? lo + (hi - lo) * relief.cut / 100 : -Infinity;
}
const reliefBack = (x, y) => -relief.s * x + relief.c * y;      // distance away from the viewer
function reliefDepth() {
  const key = [relief.yaw, focus?.key].join();
  if (relief.depthKey !== key) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < N; i++) if (!focus || focus.mask[i]) { const b = reliefBack(HX[i], HY[i]); if (b < lo) lo = b; if (b > hi) hi = b; }
    relief.depth = [lo, hi]; relief.depthKey = key;
  }
  return relief.depth;
}
function reliefPoint(x, y, metres) {
  const dx = x - view.cx, dy = y - view.cy;
  return [(relief.c * dx + relief.s * dy) * view.s + W / 2, H / 2 - ((-relief.s * dx + relief.c * dy) * relief.up + metres * relief.k * relief.rise) * view.s];
}
const reliefShown = i => i !== undefined && (!focus || focus.mask[i]) && reliefBack(HX[i], HY[i]) >= relief.edge;
const HIDDEN = [-1e5, -1e5];
// Where a place is on screen, or far off screen if it is cut away or behind higher land
function reliefScreen(x, y) {
  if (relief.flat) return reliefPoint(x, y, 0);
  const i = hexAt(x, y), z = i === undefined ? 0 : RELIEF_H[i];
  if (relief.drape) return reliefPoint(x, y, z);                // lines lie on the land and are never broken
  if (reliefBack(x, y) < relief.edge) return HIDDEN;
  const slope = relief.up / Math.max(relief.rise, .01) / relief.k;
  for (let d = D; z + d * slope < 4000; d += D) {               // walk towards the viewer
    const j = hexAt(x + relief.s * d, y - relief.c * d);
    if (reliefShown(j) && RELIEF_H[j] > z + d * slope + 60) return HIDDEN;
  }
  return reliefPoint(x, y, z);
}
function reliefWorld(px, py) {
  const a = (px - W / 2) / view.s, b = (H / 2 - py) / view.s / relief.up;
  return [relief.c * a - relief.s * b + view.cx, relief.s * a + relief.c * b + view.cy];
}
// The tile under the pointer: the nearest one whose top or side covers it
function reliefHit(px, py) {
  let best = null, bd = Infinity;
  const R = D / S3 * view.s, a = px - W / 2, b = H / 2 - py;
  for (let i = 0; i < N; i++) {
    const dx = HX[i] - view.cx, dy = HY[i] - view.cy, x = (relief.c * dx + relief.s * dy) * view.s;
    if (Math.abs(x - a) > R || !reliefShown(i)) continue;
    const back = -relief.s * dx + relief.c * dy, base = back * relief.up * view.s, lift = relief.k * relief.rise * view.s;
    if (back < bd && b <= base + RELIEF_H[i] * lift + R * relief.up && b >= base + FLOOR * lift - R * relief.up) {
      const w = reliefWorld(px, py + RELIEF_H[i] * lift);       // the same point, dropped to the ground
      if (hexAt(...w) === i || b < base + RELIEF_H[i] * lift) { bd = back; best = i; }
    }
  }
  return best;
}

// ------------------------------------------------------------------ drawing
const VS = `#version 300 es
in vec3 corner; in vec3 side; in vec3 tile; in vec4 colour;
uniform vec4 cam; uniform vec4 turn; uniform vec2 size; uniform float k, radius, edge, low;
out vec3 tint;
void main() {
  float back = -turn.y * tile.x + turn.x * tile.y;
  if (back < edge) { gl_Position = vec4(2., 2., 2., 1.); tint = vec3(0.); return; }
  vec2 p = tile.xy + corner.xy * radius - cam.xy;
  float z = mix(low, tile.z, corner.z) * k;
  vec2 v = vec2(turn.x * p.x + turn.y * p.y, -turn.y * p.x + turn.x * p.y);
  gl_Position = vec4(v.x * cam.z / size.x * 2., (v.y * turn.z + z * turn.w) * cam.z / size.y * 2., (v.y * turn.w - z * turn.z) / 14000., 1.);
  float facing = side.z > .5 ? colour.a * 2. : .5 + .2 * dot(side.xy, vec2(-.7, .7));
  tint = min(colour.rgb * facing, vec3(1.));
}`;
const LINE_VS = `#version 300 es
in vec3 at;
uniform vec4 cam; uniform vec4 turn; uniform vec2 size; uniform float k;
out float back;
void main() {
  back = -turn.y * at.x + turn.x * at.y;
  vec2 p = at.xy - cam.xy; float z = at.z * k;
  vec2 v = vec2(turn.x * p.x + turn.y * p.y, -turn.y * p.x + turn.x * p.y);
  gl_Position = vec4(v.x * cam.z / size.x * 2., (v.y * turn.z + z * turn.w) * cam.z / size.y * 2., (v.y * turn.w - z * turn.z - 12.) / 14000., 1.);
}`;
const FS = `#version 300 es
precision mediump float; in vec3 tint; out vec4 px; void main() { px = vec4(tint, 1.); }`;
const LINE_FS = `#version 300 es
precision highp float; uniform vec4 ink; uniform float edge; in float back; out vec4 px; void main() { if (back < edge - 13.) discard; px = ink; }`;
function reliefSetup() {
  const cv = document.createElement("canvas"), gl = cv.getContext("webgl2", { antialias: true, alpha: true });
  if (!gl) return null;
  const program = (v, f, names) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    names.forEach((n, k) => gl.bindAttribLocation(p, k, n));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("3D view: " + gl.getProgramInfoLog(p));
    return { p, u: n => gl.getUniformLocation(p, n) };
  };
  const attr = (slot, buf, size, type, norm, step) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, size, type, norm, 0, 0); gl.vertexAttribDivisor(slot, step); };
  const shape = [], face = [];
  for (let k = 0; k < 6; k++) {
    const a = CORN[k], b = CORN[(k + 1) % 6], n = [(a[0] + b[0]) / S3, (a[1] + b[1]) / S3, 0];
    if (k && k < 5) { shape.push(...CORN[0], 1, ...a, 1, ...b, 1); face.push(0, 0, 1, 0, 0, 1, 0, 0, 1); }
    shape.push(...a, 0, ...b, 0, ...b, 1, ...a, 0, ...b, 1, ...a, 1); for (let j = 0; j < 6; j++) face.push(...n);
  }
  const fixed = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW); return b; };
  const g = { cv, gl, land: program(VS, FS, ["corner", "side", "tile", "colour"]), line: program(LINE_VS, LINE_FS, ["at"]), tiles: gl.createBuffer(), colours: gl.createBuffer(), lines: gl.createBuffer(), corners: shape.length / 3 };
  g.landVao = gl.createVertexArray(); gl.bindVertexArray(g.landVao);
  attr(0, fixed(shape), 3, gl.FLOAT, false, 0); attr(1, fixed(face), 3, gl.FLOAT, false, 0);
  attr(2, g.tiles, 3, gl.FLOAT, false, 1); attr(3, g.colours, 4, gl.UNSIGNED_BYTE, true, 1);
  g.lineVao = gl.createVertexArray(); gl.bindVertexArray(g.lineVao); attr(0, g.lines, 3, gl.FLOAT, false, 0);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  cv.addEventListener("webglcontextlost", () => { reliefGl = null; });
  return g;
}
function reliefFill(g) {
  const { gl } = g, ids = focus ? focus.ids : [...Array(N).keys()], shape = focus?.key || "";
  if (g.shape !== shape) {
    const at = new Float32Array(ids.length * 3), line = [[], []], Rr = D / S3;
    ids.forEach((i, k) => at.set([HX[i], HY[i], RELIEF_H[i]], k * 3));
    for (const i of ids) for (const [q, r, ang] of AX) {
      const j = keyToHex.get((HEX.q[i] + q) * 100000 + HEX.r[i] + r), out = j === undefined || (focus && !focus.mask[j]);
      if (!out && (j < i || HEX.a[j] === HEX.a[i] && HEX.c[j] === HEX.c[i])) continue;
      const strong = out || HEX.c[j] !== HEX.c[i];
      if (!strong && !focus) continue;                          // region borders only once a place is isolated
      const a0 = (ang - 30) * Math.PI / 180, a1 = (ang + 30) * Math.PI / 180, z = Math.max(RELIEF_H[i], out ? -Infinity : RELIEF_H[j]);
      line[strong ? 0 : 1].push(HX[i] + Rr * Math.cos(a0), HY[i] + Rr * Math.sin(a0), z, HX[i] + Rr * Math.cos(a1), HY[i] + Rr * Math.sin(a1), z);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, g.tiles); gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.lines); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(line.flat()), gl.STATIC_DRAW);
    g.count = ids.length; g.strong = line[0].length / 3; g.faint = line[1].length / 3; g.shape = shape; g.lens = null;
  }
  if (g.lens !== lensKey()) {
    const f = colorFn(curLens), seenCol = new Map(), col = new Uint8Array(ids.length * 4);
    const rgb = s => { if (!seenCol.has(s)) seenCol.set(s, s[0] === "#" ? hex2rgb(s) : s.match(/[\d.]+/g).slice(0, 3).map(Number)); return seenCol.get(s); };
    ids.forEach((i, k) => { col.set(rgb(f(i)), k * 4); col[k * 4 + 3] = RELIEF_LIT[i] * 127; });
    gl.bindBuffer(gl.ARRAY_BUFFER, g.colours); gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    g.lens = lensKey();
  }
}
function paintRelief() {
  const g = reliefGl ||= reliefSetup();
  if (!g) { setRelief(false); return; }
  const { gl, cv } = g, place = focus?.key || "";
  if (relief.place !== place) { relief.place = place; relief.tall = reliefTall(); reliefPanel(); }
  reliefHeights(); reliefFrame(); reliefFill(g);
  if (layersOn.neighbours) { relief.flat = true; drawNeighbours(); relief.flat = false; }
  if (cv.width !== canvas.width || cv.height !== canvas.height) { cv.width = canvas.width; cv.height = canvas.height; }
  gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const common = q => { gl.useProgram(q.p); gl.uniform4f(q.u("cam"), view.cx, view.cy, view.s, 0); gl.uniform4f(q.u("turn"), relief.c, relief.s, relief.up, relief.rise);
    gl.uniform2f(q.u("size"), W, H); gl.uniform1f(q.u("k"), relief.k); gl.uniform1f(q.u("edge"), Math.max(relief.edge, -1e6)); };
  common(g.land); gl.uniform1f(g.land.u("radius"), D / S3 * 1.004); gl.uniform1f(g.land.u("low"), FLOOR);
  gl.bindVertexArray(g.landVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, g.corners, g.count);
  if (layersOn.borders) {
    common(g.line); gl.bindVertexArray(g.lineVao);
    gl.uniform4f(g.line.u("ink"), .98, .94, .84, .8); gl.drawArrays(gl.LINES, 0, g.strong);
    gl.uniform4f(g.line.u("ink"), .98, .94, .84, .35); gl.drawArrays(gl.LINES, g.strong, g.faint);
  }
  ctx.drawImage(cv, 0, 0, W, H);
  if (!relief.cut) { relief.drape = true; drawRoutes(); relief.drape = false; }
  if (layersOn.water) { relief.flat = true; drawWater(); relief.flat = false; }
  if (layersOn.flags && !focus) drawFlags();
  if (layersOn.cities) drawCities();
  drawClimate(); drawPoints();
  if (typeof drawSlice === "function") drawSlice();
  if (sel != null && reliefShown(sel)) {
    ctx.strokeStyle = "#ffd77a"; ctx.lineWidth = 2.5; ctx.beginPath();
    CORN.forEach(([x, y], k) => { const p = reliefPoint(HX[sel] + x * D / S3, HY[sel] + y * D / S3, RELIEF_H[sel]); k ? ctx.lineTo(...p) : ctx.moveTo(...p); });
    ctx.closePath(); ctx.stroke();
  }
  reliefRuler();
}
// A height scale, so a side view can be read and not only looked at
function reliefRuler() {
  const px = 1000 * relief.k * relief.rise * view.s;            // screen height of 1,000 m
  if (px < 5) return;
  const top = px < 14 ? 4 : Math.min(4, Math.max(1, Math.floor(H * .4 / px))), step = px < 7 ? 4 : px < 14 ? 2 : 1, x = 26, y = H * (W > 760 ? .55 : .5);
  ctx.save(); ctx.strokeStyle = ctx.fillStyle = "#f6efdc"; ctx.lineWidth = 1.5; ctx.font = "500 11px Inter, sans-serif"; ctx.textAlign = "left"; ctx.shadowColor = "#000"; ctx.shadowBlur = 3;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - top * px);
  for (let m = 0; m <= top; m += step) { ctx.moveTo(x, y - m * px); ctx.lineTo(x + 6, y - m * px); ctx.fillText(m ? fmt(m * 1000) + " m" : t("sea level"), x + 10, y - m * px + 4); }
  ctx.stroke(); ctx.restore();
}

// ------------------------------------------------------------------ controls
function reliefTall() {              // taller for a continent than for a small country, so hills show in both
  const w = focus ? Math.max(focus.box[2] - focus.box[0], focus.box[3] - focus.box[1]) : BB[2] - BB[0];
  return HEIGHTS.reduce((a, b) => Math.abs(b - w / 70) < Math.abs(a - w / 70) ? b : a);
}
function setRelief(on) {
  if (on && (street || streetWait)) closeStreet();
  if (on && !(reliefGl ||= reliefSetup())) {
    $("#v3dBox").hidden = false; $("#v3dBox").innerHTML = `<p class="note">${t("This browser cannot draw 3D (it needs WebGL 2). The flat map works as before.")}</p>`;
    relief = null; $("#v3dBtn").setAttribute("aria-pressed", "false"); return;
  }
  relief = on ? { yaw: 0, tilt: 45, cut: 0, tall: reliefTall(), place: focus?.key || "" } : null;
  if (relief) { reliefHeights(); reliefFrame(); }
  $("#v3dBtn").setAttribute("aria-pressed", String(!!on));
  if (!$("#v3dBox").hidden && !on) $("#v3dBtn").focus();
  reliefPanel(); fit(false); draw();
}
function reliefPanel() {
  const box = $("#v3dBox");
  box.hidden = !relief;
  if (!relief) { document.body.classList.remove("adjusting"); return; }
  const row = (id, name, min, max, v, text) => `<label for="${id}">${t(name)}</label><input type="range" id="${id}" min="${min}" max="${max}" value="${v}"><output for="${id}">${text}</output>`;
  box.innerHTML = `<div class="v3dset"><button class="btn" data-v="45">${t("Tilted")}</button><button class="btn" data-v="8">${t("Side view")}</button><button class="btn" data-v="cut">${t("Cut through")}</button><button class="btn" id="v3dMore" aria-controls="v3dRows">${t("Adjust")}</button></div>
    <div class="v3drows" id="v3dRows">${row("v3dYaw", "Turn", -180, 180, relief.yaw, relief.yaw + "°")}${row("v3dTilt", "Tilt", 3, 89, relief.tilt, relief.tilt + "°")}
    ${row("v3dTall", "Height", 0, HEIGHTS.length - 1, HEIGHTS.indexOf(relief.tall), relief.tall + "×")}${row("v3dCut", "Cut", 0, 98, relief.cut, relief.cut + "%")}</div>
    <p class="note">${tf("Heights are drawn {n} times taller than life. Each tile is the average of 25 km, so single peaks look lower.", { n: relief.tall })} ${t("The sides are plain because the atlas has no data on what lies underground.")}</p>`;
  const sliders = () => { $("#v3dRows").hidden = !reliefMore; $("#v3dMore").setAttribute("aria-expanded", String(reliefMore)); document.body.classList.toggle("adjusting", reliefMore); document.documentElement.style.setProperty("--rows-h", $("#v3dRows").offsetHeight + "px"); };
  reliefMore ??= W > 760; sliders();
  $("#v3dMore").onclick = () => { reliefMore = !reliefMore; sliders(); };
  const bind = (id, set, show) => { $("#" + id).oninput = e => { set(+e.target.value); e.target.nextElementSibling.textContent = show(); draw(); }; };
  bind("v3dYaw", v => { relief.yaw = v; }, () => relief.yaw + "°"); bind("v3dTilt", v => { relief.tilt = v; }, () => relief.tilt + "°");
  bind("v3dCut", v => { relief.cut = v; }, () => relief.cut + "%"); bind("v3dTall", v => { relief.tall = HEIGHTS[v]; }, () => relief.tall + "×");
  $("#v3dTall").onchange = () => { reliefPanel(); $("#v3dTall").focus(); };
  box.querySelectorAll("[data-v]").forEach(b => b.onclick = () => {
    const cut = b.dataset.v === "cut";
    relief.tilt = cut ? 20 : +b.dataset.v; relief.cut = cut ? 50 : 0;
    const usual = HEIGHTS.indexOf(reliefTall());                // seen from the side, land needs more height to read
    relief.tall = HEIGHTS[Math.min(HEIGHTS.length - 1, usual + (relief.tilt < 30 ? 2 : 0))];
    reliefPanel(); $(`#v3dBox [data-v="${b.dataset.v}"]`).focus(); draw(); });
}
function turnRelief(dx, dy) {
  relief.yaw = Math.round(((relief.yaw + dx * .4 + 540) % 360) - 180); relief.tilt = Math.max(3, Math.min(89, Math.round(relief.tilt + dy * .3)));
  for (const [id, v] of [["v3dYaw", relief.yaw], ["v3dTilt", relief.tilt]]) { $("#" + id).value = v; $("#" + id).nextElementSibling.textContent = v + "°"; }
  draw();
}
function setupViews() {
  $("#v3dBtn").onclick = () => { $("#hint").hidden = true; setRelief(!relief); };
  $("#minBtn").onclick = () => { $("#hint").hidden = true; setMinerals(!layersOn.mines); };
  const q = new URLSearchParams(location.search), want = q.get("minerals");      // a link can open either one
  if (want) { readMinerals(); const kind = q.get("kind"); if (minKinds[kind] != null) for (const k in minKinds) minKinds[k] = k === kind;
    setMinerals(true, want === "rare" ? "g:rare" : minAll.some(p => p.found.includes(want)) ? want : "all"); }
  if (q.get("view") === "3d") setRelief(true);
  if (want || relief) $("#hint").hidden = true;
}
