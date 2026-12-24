// The Map | Trends switch: take the country and figure on the map along to Trends.
// Layers not listed here have no yearly series, so Trends opens on its first one.
const TREND_OF = { electric: "electricity", internet: "internet" };
function trendsLink() {
  const p = new URLSearchParams(), iso = hereIso();
  if (TREND_OF[curLens?.id]) p.set("layer", TREND_OF[curLens.id]);
  if (iso) p.set("a", iso);
  return "index.html" + (p.size ? "?" + p : "");
}
for (const kind of ["pointerdown", "focus", "click"]) $("#toTrends").addEventListener(kind, e => { e.currentTarget.href = trendsLink(); });
