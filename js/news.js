"use strict";
// News outlets for the country a tile, city or country panel belongs to. Written by scripts/data/news.py.
// Shares its names with the script in hex-map.html. The map works without this file's data.
let NEWS = null;
const NEWS_CONTROL = { state: "state-controlled", private: "private", independent: "independent", exile: "run from exile", un: "run by the UN" };
fetch("data/news.json").then(r => r.ok ? r.json() : null).then(d => { NEWS = d; if (d && !$("#inspector").hidden) renderInspector(); }).catch(() => {});

function newsBlock(c) {
  const n = NEWS?.countries[c.iso];
  if (!n) return "";
  const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>`;
  const rows = n.outlets.map(o => `<li>${o.site ? link(o.site, esc(o.name)) : `<b>${esc(o.name)}</b>`} · ${t(o.medium)}${o.control ? ` <span class="chip">${t(NEWS_CONTROL[o.control])}</span>` : ""}${o.remark ? `<br><span class="sub">${esc(t(o.remark))}</span>` : ""}</li>`).join("");
  return `<div class="news"><div class="sec">${tf("News sources for people in {p}", { p: esc(c.name) })}</div>
    ${rows ? `<ul class="list">${rows}</ul>` : `<p class="note">${esc(t(n.gap))}</p>`}
    <p class="note">${rows ? t("Outlets named by Reporters Without Borders (RSF). A listing does not mean every story is right, so compare more than one.") + " " : ""}${n.rank ? tf("Press freedom here ranks {r} of {n} ({y}).", { r: n.rank, n: NEWS.ranked, y: NEWS.year }) + " " + link(n.page, t("RSF country page")) : ""}</p></div>`;
}
