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
    const found = [];
    for (const [country, word] of places) {
      const token = " " + word + " ";
      if (!s.includes(token)) continue;
      if (word === "congo" || found.includes(country)) return null;
      found.push(country);
      s = s.replace(token, " ");
    }
    if (!found.length || found.length > 2) return null;
    found.sort((a, b) => text.toLowerCase().indexOf(a.name.toLowerCase()) - text.toLowerCase().indexOf(b.name.toLowerCase()));
    const phrase = s.trim().replace(/^(?:what is |what was |what s |compare |show me |show |give me )/, "")
      .replace(/^(?:the )?(?:latest )?(?:figure for )?/, "")
      .replace(/^(?:(?:in|for|and|vs|versus|with|between) )+/, "")
      .replace(/(?: (?:in|for|of|and|vs|versus|with|between))+$/, "").trim();
    const key = measures.get(phrase);
    return key ? { countries: found, key, year: years.length ? Number(years[0]) : null } : null;
  }

  function answer(text) {
    const query = parse(text, CIVS);
    if (!query) return "Choose one listed indicator and one or two AU countries. For Congo, specify COD or COG. City, regional and forecast questions are outside this lookup.";
    const { key, countries, year } = query;
    const rows = countries.map(c => nationalFigure(c, key));
    const mixed = year === null && new Set(rows.filter(r => r.value !== null).map(r => r.year)).size > 1;
    return rows.map(r => {
      const name = esc(r.country);
      if (r.value === null || (year !== null && r.year !== year))
        return `<p><b>${name}</b> · No ${esc(terms[key].split("|")[0])} observation in this national snapshot${year === null ? "" : " for " + year}.</p>`;
      if (!r.source) return `<p><b>${name}</b> · Source or year unavailable. No figure shown.</p>`;
      const { measure, unit, url, code, publisher } = r.source;
      const warning = r.status === "update under review" ? "<br><strong>Revision under review. This is the earlier Atlas value.</strong>" : "";
      return `<p><b>${name} · ${r.year}</b><br>${esc(measure)}<br><b>${r.value.toLocaleString("en-US", { maximumSignificantDigits: 5 })} ${esc(unit)}</b>${warning}<br><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(publisher)} · ${esc(code)}</a></p>`;
    }).join("") + (mixed ? "<p>Different observation years. Compare with care.</p>" : "");
  }
  return { labels, parse, answer };
})();
