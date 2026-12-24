"use strict";
// A closed vocabulary for the static site. Unmatched words matter: a city,
// subgroup, forecast, or extra measure must never silently become a national answer.
const nationalAsk = (() => {
  const terms = {
    life_exp: "Life expectancy|life expectancy at birth",
    fertility: "Fertility rate|births per woman|fertility",
    u5_mort: "Under-five mortality|under 5 mortality|under five deaths per 1000 live births",
    urban_pct: "Urban population|urban population share|urbanization",
    pop_0_14: "Population aged 0 to 14|population ages 0 to 14",
    elec_access: "Electricity access|access to electricity|electricity",
    internet: "Internet use|internet access|internet",
    mobile_subs: "Mobile subscriptions|mobile subscriptions per 100 people",
    water_basic: "Basic drinking water|access to basic drinking water|drinking water",
    literacy: "Adult literacy|adult literacy rate|literacy|literacy rate",
    primary_completion: "Primary school completion|primary school completion rate",
    gdp_usd: "GDP|gross domestic product|GDP in current US dollars",
    gdp_pc: "GDP per capita|GDP per person|GDP per person in current US dollars",
    gdp_pc_ppp: "GDP per capita PPP|GDP per person PPP|GDP per person at purchasing power parity",
    growth: "GDP growth|annual GDP growth|economic growth",
    inflation: "Inflation|inflation rate|consumer price inflation|annual consumer price inflation",
    agri_gdp: "Agriculture share of GDP|agriculture as a share of GDP",
    manuf_gdp: "Manufacturing share of GDP|manufacturing as a share of GDP",
    industry_gdp: "Industry share of GDP",
    emp_agri: "Employment in agriculture|agricultural employment",
    emp_ind: "Employment in industry",
    emp_srv: "Employment in services",
    unemployment: "Unemployment|unemployment rate",
    remit_gdp: "Remittances as a share of GDP",
    remit_usd: "Remittances in US dollars",
    fdi_gdp: "Foreign direct investment as a share of GDP|FDI share of GDP",
    mil_gdp: "Military spending as a share of GDP",
    poverty: "Extreme poverty|poverty rate|poverty",
    gini: "Gini index|Gini coefficient|Gini",
    forest_pct: "Forest area|forest share of land area",
    arable_pct: "Arable land|arable share of land area",
    renew_share: "Renewable energy share|renewables as a share of final energy use",
    hiv_prev: "HIV prevalence|adult HIV prevalence|HIV prevalence among adults aged 15 to 49",
    tb_inc: "Tuberculosis incidence|TB incidence|new tuberculosis cases per 100000 people",
    uhc_index: "Universal health coverage index|UHC index|universal health coverage service index",
    doctors_10k: "Doctors per 10000 people|medical doctors per 10000 people|doctors per 10000|doctor density",
    malaria_inc: "Malaria incidence|malaria cases per 1000 at risk",
    debt_gdp: "Central government debt as a share of GDP",
    rnd_gdp: "Research spending as a share of GDP|R and D share of GDP",
    armed_forces: "Armed forces personnel",
    resource_rents: "Natural resource rents as a share of GDP",
    tertiary_enrol: "Tertiary enrollment|tertiary enrolment",
    tourists: "Tourist arrivals|international tourism arrivals"
  };
  const normalize = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/['’]s\b/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = { COD: ["DRC","Democratic Republic of the Congo","DR Congo"], COG: ["Republic of the Congo","Congo Brazzaville"],
    ESH: ["Western Sahara"], CIV: ["Ivory Coast"], CAF: ["Central African Republic"], CPV: ["Cape Verde"] };
  const labels = Object.entries(terms).map(([key, words]) => [key, words.split("|")[0]]).sort((a,b) => a[1].localeCompare(b[1],"en"));
  const measures = new Map(Object.entries(terms).flatMap(([key, words]) => words.split("|").map(word => [normalize(word), key])));
  function parse(text, countries) {
    let s = " " + normalize(text) + " ";
    const years = s.match(/\b(?:18|19|20|21)\d{2}\b/g) || [];
    if (years.length > 1) return null;
    if (years.length) s = s.replace(" " + years[0] + " ", " ");
    const places = countries.flatMap(c => [c.name, c.iso, ...(aliases[c.iso] || [])]
      .map(n => [c, normalize(n)])).sort((a,b) => b[1].length - a[1].length);
    const found = [], positions = new Map();
    for (const [country, word] of places) {
      const token = " " + word + " ";
      if (!s.includes(token)) continue;
      if (word === "congo" || found.includes(country)) return null;
      positions.set(country, s.indexOf(token));
      found.push(country);
      s = s.replace(token, " ".repeat(token.length));
    }
    if (!found.length || found.length > 2) return null;
    found.sort((a, b) => positions.get(a) - positions.get(b));
    s = s.replace(/ +/g, " ");
    const phrase = s.trim().replace(/^(?:what is |what was |what s |compare |show me |show |give me )/, "")
      .replace(/^(?:the )?(?:latest )?(?:figure for )?/, "")
      .replace(/^(?:(?:in|for|and|vs|versus|with|between) )+/, "")
      .replace(/(?: (?:in|for|of|and|vs|versus|with|between))+$/, "").trim();
    const key = measures.get(phrase);
    return key ? { countries: found, key, year: years.length ? Number(years[0]) : null } : null;
  }

  // A follow-up can change one field only. Never discard qualifiers or infer
  // which country the user meant after a comparison.
  function resolve(text, countries, previous) {
    const direct = parse(text, countries);
    if (direct || !previous) return direct;
    const match = text.trim().match(/^(and|what about|how about|compare with) +(.+?)\??$/i);
    if (!match) return null;
    const tail = normalize(match[2]), compare = match[1].toLowerCase() === "compare with";
    const prior = countries.find(c => c.iso === previous.iso);
    if (!prior || !Object.hasOwn(terms, previous.key) || tail === "congo") return null;
    const places = countries.filter(c => [c.iso, c.name, ...(aliases[c.iso] || [])].some(n => normalize(n) === tail));
    if (places.length === 1) {
      if (compare && prior === places[0]) return null;
      return { key: previous.key, countries: compare ? [prior, places[0]] : places, year: null };
    }
    const key = measures.get(tail);
    return key && !compare ? { key, countries: [prior], year: null } : null;
  }

  function lookup(text, previous) {
    const query = resolve(text, CIVS, previous);
    if (!query) return { html: "Choose one listed indicator and one or two AU countries. For Congo, specify COD or COG. City, regional and forecast questions are outside this lookup.", context: null, citation: null };
    const rows = query.countries.map(c => nationalFigure(c, query.key));
    const context = rows.length === 1 && query.year === null && rows[0].source
      ? { iso: rows[0].iso, key: query.key } : null;
    const { key, year } = query;
    const evidence = [], years = new Set();
    const paragraphs = rows.map(r => {
      const missing = r.value === null || (year !== null && r.year !== year);
      if (missing || !r.source) {
        const reason = missing
          ? `No ${terms[key].split("|")[0]} observation in this national snapshot${year === null ? "" : " for " + year}.`
          : "Source or year unavailable. No figure shown.";
        evidence.push(r.country + " · " + reason);
        return `<p><b>${esc(r.country)}</b> · ${esc(reason)}</p>`;
      }
      years.add(r.year);
      const { measure, unit, url, code, publisher } = r.source;
      const title = r.country + " · " + r.year;
      const value = r.value.toLocaleString("en-US", { maximumSignificantDigits: 5 }) + " " + unit;
      const source = publisher + " · " + code;
      const warning = r.status === "update under review" ? "Revision under review. This is the earlier Atlas value." : "";
      evidence.push([title, measure, value, warning, source, url].filter(Boolean).join("\n"));
      return `<p><b>${esc(title)}</b><br>${esc(measure)}<br><b>${esc(value)}</b>${warning ? "<br><strong>" + warning + "</strong>" : ""}<br><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source)}</a></p>`;
    });
    if (years.size > 1) {
      const caution = "Different observation years. Compare with care.";
      paragraphs.push("<p>" + caution + "</p>");
      evidence.push(caution);
    }
    const citation = years.size ? ["Ubuntu Atlas · National snapshot", ...evidence,
      "Publisher records may have changed since this snapshot."].join("\n\n") : null;
    return { html: paragraphs.join(""), context, citation };
  }
  return { labels, parse, lookup, answer: text => lookup(text).html };
})();
