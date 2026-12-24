"""Run from the repo root. Refresh country observations and outlines together."""
import datetime
import hashlib
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from western_sahara import shapes as western_sahara

DATA = Path("data")
COUNTRIES = json.loads((DATA / "meta.json").read_text())["countries"]
CODES = {c["iso"] for c in COUNTRIES}
LEDGER = json.loads((DATA / "sources.json").read_text())
DATE = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
BASE = "https://api.worldbank.org/v2/country/all/indicator/"
SHAPES = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson"
SERIES = {
    "electricity": ("EG.ELC.ACCS.ZS", "Electricity access"),
    "internet": ("IT.NET.USER.ZS", "Internet use"),
    "water": ("SH.H2O.BASW.ZS", "Basic drinking water"),
    "cooking": ("EG.CFT.ACCS.ZS", "Clean cooking"),
    "urban": ("SP.URB.TOTL.IN.ZS", "Urban population"),
    "sanitation": ("SH.STA.BASS.ZS", "Basic sanitation"),
}
YEARS = list(range(2000, 2026))


def download(url):
    payload = subprocess.check_output(["curl", "-fsS", "--max-time", "100", "--retry", "2", url])
    return json.loads(payload), hashlib.sha256(payload).hexdigest()


def entry(key, parent, name, url, sha, count, notes):
    base = next(e for e in LEDGER if e["id"] == parent)
    return dict(id=key, name=name, publisher=base["publisher"], kind=base["kind"],
                url=url, used_for="Country explorer", license=base["license"],
                retrieved=DATE, n_records=count, notes=notes, sha256=sha)


def observations(key):
    code, label = SERIES[key]
    url = f"{BASE}{code}?format=json&date={YEARS[0]}:{YEARS[-1]}&per_page=20000"
    (head, rows), sha = download(url)
    if head["pages"] != 1 or head["total"] != len(rows) or head["sourceid"] != "2":
        raise ValueError(f"{key}: incomplete or unexpected World Bank response")
    title = rows[0]["indicator"]["value"]
    by_iso = {iso: {} for iso in sorted(CODES)}
    for row in rows:
        iso, year, value = row["countryiso3code"], int(row["date"]), row["value"]
        if iso not in CODES or value is None:
            continue
        if (row["indicator"]["id"] != code or year not in YEARS or
                year in by_iso[iso] or not 0 <= value <= 100):
            raise ValueError((key, iso, year, value))
        by_iso[iso][year] = value
    count = sum(map(len, by_iso.values()))
    years = sorted({y for values in by_iso.values() for y in values})
    if not years:
        raise ValueError(key)
    source = entry("wdi_" + key, "wdi", title, url, sha, count,
                   f"World Development Indicators, updated {head['lastupdated']}. Missing observations omitted.")
    return key, dict(label=label, code=code, source=source["id"], years=years, values=by_iso), source


def boundaries():
    geo, sha = download(SHAPES)
    outlines = {iso: [] for iso in sorted(CODES)}
    for f in geo["features"]:
        props, geometry = f["properties"], f["geometry"]
        iso = "SOM" if props["ADM0_A3"] == "SOL" else props["ISO_A3"]
        if iso not in CODES:
            continue
        coords = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            coords = [coords]
        elif geometry["type"] != "MultiPolygon":
            raise ValueError(iso)
        outlines[iso].extend(coords)
    # Natural Earth draws these two by control on the ground. The atlas shows the whole of Western Sahara.
    whole = western_sahara()
    outlines.update(ESH=[[whole["ESH"]]], MAR=[[whole["MAR"]]])
    if not all(outlines.values()):
        raise ValueError("Missing country geometry")
    source = entry("ne50", "ne", "Natural Earth 1:50m Admin 0 countries", SHAPES, sha, len(outlines),
                   "AU units. Somaliland grouped with Somalia. Western Sahara shown whole, from the 1:10m disputed areas. Boundaries do not imply recognition.")
    return outlines, source


def write(name, obj, pretty=False):
    out = DATA / (name + ".json")
    text = json.dumps(obj, ensure_ascii=False, allow_nan=False,
                      **({"indent": 1} if pretty else {"separators": (",", ":")}))
    out.write_text(text, encoding="utf8")


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=4) as pool:
        geo = pool.submit(boundaries)
        results = list(pool.map(observations, SERIES))
        outlines, shapes = geo.result()
    additions = [shapes] + [s for _, _, s in results]
    for s in additions:
        print(s["id"], s["name"], s["n_records"])
    write("outlines", dict(source=shapes["id"], polygons=outlines))
    write("series", {key: series for key, series, _ in results})
    write("sources", [s for s in LEDGER if s["id"] not in {a["id"] for a in additions}] + additions, True)
