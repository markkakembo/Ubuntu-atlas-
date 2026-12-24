"""Give Western Sahara its whole territory, marked as disputed. Run from the repo root.

    pip install rasterio                        # reads the satellite land cover
    python3 scripts/data/western_sahara.py

The atlas counts all 55 African Union members. Natural Earth's borders follow control on the ground,
so the grid gave Western Sahara only the land east of the sand wall and counted the rest as Morocco.
Natural Earth also publishes the disputed area itself, which is what this script uses.

- Tiles, cities, mines, airports, ports and power stations inside the area move to Western Sahara.
- Each country keeps its published totals. Both were spread over tiles by one method (built-up land
  seen by satellite) at two scales, so the area is put on one scale and spread again.
- Nothing is estimated. Western Sahara still has no GDP figure, so its tiles show none.

It runs once: a second run stops, because the tiles have already moved.
Afterwards review the diff, then run `npm run hash`.
"""
import datetime
import hashlib
import json
import math
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "agents"))
from update import laea  # noqa: E402  the atlas's own projection

NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
AREAS, LANDS = NE + "ne_10m_admin_0_disputed_areas.geojson", NE + "ne_10m_admin_0_countries_iso.geojson"
COVER = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{:02d}W{:03d}_Map.tif"
WHOLE, SOUTH = 19, 21            # region ids: Western Sahara, and Oued el Dahab, which lies entirely inside it
SPACED = {"countries", "regions", "meta", "points", "cities"}
MINE, AIRPORT, PORT, RAIL = 64, 32, 16, 8


def shapes():
    """The outlines of Western Sahara and Morocco, and the sand wall between the two parts, in degrees."""
    def fetch(url):
        payload = subprocess.check_output(["curl", "-fsS", "--max-time", "100", "--retry", "2", url])
        return json.loads(payload)["features"], hashlib.sha256(payload).hexdigest()

    def edges(feature):
        shape = feature["geometry"]["coordinates"]
        if feature["geometry"]["type"] == "MultiPolygon":
            shape, = shape
        if len(shape) != 1:
            raise ValueError("Expected no holes")
        return {frozenset((tuple(a), tuple(b))) for a, b in zip(shape[0], shape[0][1:])}

    def trace(lines):
        near = defaultdict(list)
        for line in lines:
            a, b = line
            near[a].append(b)
            near[b].append(a)
        ends = sorted(p for p in near if len(near[p]) == 1)
        path = [ends[0] if ends else min(near)]
        before = None
        while len(path) <= len(lines):
            onward = [p for p in near[path[-1]] if p != before]
            before = path[-1]
            path.append(onward[0])
        if not ends and path[0] != path[-1]:
            raise ValueError("The outline does not close")
        return [[round(v, 6) for v in p] for p in path]

    areas, sha = fetch(AREAS)
    lands, _ = fetch(LANDS)
    west, = (f for f in areas if "Claimed by Western Sahara" in (f["properties"]["NOTE_BRK"] or ""))
    east, = (f for f in areas if f["properties"]["ADM0_A3"] == "SAH")
    morocco, = (f for f in lands if f["properties"]["ADM0_A3"] == "MAR")
    west, east, morocco = edges(west), edges(east), edges(morocco)
    # A line that two neighbours share is inside their union, and drops out of it.
    return dict(ESH=trace(west ^ east), MAR=trace(morocco ^ west), wall=trace(west & east), west=trace(west), sha=sha)


def inside(x, y, ring):
    hit = False
    for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
            hit = not hit
    return hit


def land_cover(tiles, at, km):
    """Satellite pixels of each class on the given tiles, read at about 270 m."""
    import numpy as np
    import rasterio
    seen = defaultdict(Counter)
    for lat in (18, 21, 24, 27):
        for lon in (18, 15, 12, 9):
            with rasterio.open(COVER.format(lat, lon)) as src:
                k = src.width // 32
                cover = src.read(1, out_shape=(k, k))
            for row in range(k):
                # Along one line of latitude the grid position changes smoothly, so 26 points place 1,125 pixels.
                marks = np.linspace(0, k - 1, 26)
                spots = [laea(-lon + (m + .5) * 3 / k, lat + 3 - (row + .5) * 3 / k) for m in marks]
                x = np.interp(np.arange(k), marks, [p[0] for p in spots])
                y = np.interp(np.arange(k), marks, [p[1] for p in spots])
                r = y / (km * math.sqrt(3) / 2)
                q = x / km - r / 2
                a, b, c = np.rint(q), np.rint(r), np.rint(-q - r)
                da, db, dc = abs(a - q), abs(b - r), abs(c + q + r)
                left, up = (da > db) & (da > dc), (db >= da) & (db > dc)
                a, b = np.where(left, -b - c, a), np.where(up, -a - c, b)
                for key, n in Counter(zip(a.astype(int).tolist(), b.astype(int).tolist(), cover[row].tolist())).items():
                    i = at.get(key[:2])
                    if i in tiles and key[2]:
                        seen[i][key[2]] += n
    return seen


def main():
    data = ROOT / "data"
    load = {f: json.loads((data / f"{f}.json").read_text(encoding="utf8")) for f in
            ("hexes", "countries", "regions", "meta", "points", "cities", "landmarks", "peoples", "minerals", "outlines", "sources")}
    hexes, countries, regions, meta = (load[f] for f in ("hexes", "countries", "regions", "meta"))
    codes = [c["iso"] for c in countries]
    esh, mar = codes.index("ESH"), codes.index("MAR")
    sahara, morocco = countries[esh], countries[mar]
    n, km = hexes["n"], meta["spacing_km"]
    X = [km * (q + r / 2) for q, r in zip(hexes["q"], hexes["r"])]
    Y = [km * math.sqrt(3) / 2 * r for r in hexes["r"]]
    at = {(q, r): i for i, (q, r) in enumerate(zip(hexes["q"], hexes["r"]))}

    shape = shapes()
    grid = lambda line: [laea(*p) for p in line]
    west = grid(shape["west"])
    moved = {i for i in range(n) if hexes["c"][i] == mar and inside(X[i], Y[i], west)}
    if not moved:
        raise SystemExit("Nothing to move: the tiles already belong to Western Sahara.")
    split = {hexes["a"][i] for i in moved} - {SOUTH}
    old = [i for i in range(n) if hexes["c"][i] == esh]
    kept = [i for i in range(n) if hexes["c"][i] == mar and i not in moved]
    if any(hexes["a"][i] == SOUTH for i in kept):
        raise ValueError("Oued el Dahab was expected to lie inside the area")

    # People. An empty tile and the first step above it show the scale each country was spread at.
    pop = hexes["p"]
    step = lambda ids: (lambda v: v[1] - v[0])(sorted({pop[i] for i in ids}))
    ratio = step(old) / step(kept + sorted(moved))
    raw = {i: pop[i] / ratio for i in old} | {i: pop[i] for i in moved}
    whole = sorted(raw)
    up = morocco["pop"] / sum(pop[i] for i in kept)
    share = sahara["pop"] / sum(raw.values())
    rate = sum(hexes["gold"][i] for i in range(n) if hexes["c"][i] == mar) / morocco["pop"]
    for i in kept:
        pop[i] = round(pop[i] * up)
        hexes["gold"][i] = round(pop[i] * rate, 1)
    for i in whole:
        pop[i], hexes["gold"][i], hexes["c"][i], hexes["a"][i] = round(raw[i] * share), 0.0, esh, WHOLE

    # Regions
    by_id = {r["id"]: r for r in regions}
    count = dict(mines=MINE, airports=AIRPORT, ports=PORT, rail_hexes=RAIL)
    before = {iso: [dict(r) for r in regions if r["iso"] == iso] for iso in ("ESH", "MAR")}
    parts = {WHOLE: whole} | {k: [i for i in kept if hexes["a"][i] == k] for k in split}
    cover = land_cover({i for ids in parts.values() for i in ids}, at, km)
    tile_km2 = sahara["area_km2"] / sahara["hexes"]
    mean = lambda ids, v: sum(v[i] for i in ids) / len(ids)
    for r in regions:
        if r["iso"] == "MAR":
            r["pop"], r["gdp_musd"] = round(r["pop"] * up), round(r["gdp_musd"] * up, 1)
            r["density"] = round(r["pop"] / r["area_km2"], 1)
    for k, ids in parts.items():
        r, land = by_id[k], sum((cover[i] for i in ids), Counter())
        people = sum(pop[i] for i in ids)
        r.update(hexes=len(ids), area_km2=round(len(ids) * tile_km2), pop=people, density=round(people / (len(ids) * tile_km2), 1),
                 gdp_musd=round(sum(hexes["gold"][i] for i in ids), 1), elev_m=round(mean(ids, hexes["e"])),
                 crop_pct=round(mean(ids, hexes["crop"]), 1), forest_pct=round(mean(ids, hexes["tree"]), 1),
                 desert_pct=round(100 * land[60] / land.total(), 1), built_pct=round(100 * land[50] / land.total(), 2),
                 power_mw=sum(hexes["pw"][i] for i in ids), quakes=sum(hexes["qe"][i] > 0 for i in ids),
                 **{f: sum(bool(hexes["f"][i] & bit) for i in ids) for f, bit in count.items()})
    # The Afrobarometer survey of Morocco asked people in regions here. Its answers stay with the place.
    survey = load["peoples"]["regions"]
    split_by = lambda ids: Counter(hexes["abr"][i] for i in ids if hexes["abr"][i] >= 0)
    ours, theirs = split_by(moved), split_by(kept)
    asked = [k for k in ours if ours[k] > theirs[k]]             # a survey region belongs where most of its tiles are
    print("Survey regions:", {survey[k]["region"]: (ours[k], theirs[k]) for k in ours})
    here = [i for i in whole if hexes["abr"][i] >= 0]
    for k in asked:
        survey[k]["iso"] = "ESH"
    weigh = lambda f: round(sum(f(survey[hexes["abr"][i]]) * pop[i] for i in here) / sum(pop[i] for i in here), 1)
    christian = lambda s: s["rel"]["catholic"] + s["rel"]["protestant"] + s["rel"]["christian_other"]
    by_id[WHOLE].update(ab_muslim=weigh(lambda s: s["rel"]["muslim"]), ab_christian=weigh(christian),
                        ab_traditional=weigh(lambda s: s["rel"]["traditional"]), ab_eth_frac=weigh(lambda s: s["eth_frac"]))
    regions[:] = [r for r in regions if r["id"] != SOUTH]

    # Countries: what stands on the land is counted again, and national statistics stay as published.
    for c, ids in ((morocco, kept), (sahara, whole)):
        own = [r for r in regions if r["iso"] == c["iso"]]
        c.update(hexes=len(ids), area_km2=round(len(ids) * tile_km2), power_mw_gppd=sum(r["power_mw"] for r in own),
                 crop_pct=round(mean(ids, hexes["crop"]), 1), forest_cover_pct=round(mean(ids, hexes["tree"]), 1),
                 desert_pct=round(sum(r["desert_pct"] * r["hexes"] for r in own) / len(ids), 1))
        for f in ("mines", "airports", "ports", "quakes"):
            c[f] += sum(r[f] for r in own) - sum(r[f] for r in before[c["iso"]])
        line = next(m for m in meta["countries"] if m["iso"] == c["iso"])
        line["area"] = c["area_km2"]
        if c is sahara:
            line["lx"], line["ly"] = (round(mean(ids, v)) for v in (X, Y))

    # Places
    names = {i: "ESH" for i in moved}
    for kind in load["points"].values():
        for p in kind:
            if p.get("h") in names:
                p["iso"] = "ESH"
    for c in load["cities"]:
        if c["h"] in names:
            c.update(iso="ESH", adm1=by_id[WHOLE]["name"])
    for place in load["landmarks"]["hotspots"]:
        if place["h"] in names:
            raise ValueError("A crowded area crosses the border: " + place["name"])
        if place["iso"] == "MAR":
            place["pop"] = round(place["pop"] * up)
            place["density"] = round(place["pop"] / place["area_km2"])
    for kind in ("deposits", "mines", "exploration"):
        for p in load["minerals"][kind]:                         # sites that had no tile of their own country nearby
            if p["iso"] == "ESH" and p["h"] is None:
                gap, i = min((math.hypot(X[i] - p["x"], Y[i] - p["y"]), i) for i in whole)
                p["h"] = i if gap < 40 else None

    # The sentences that quote a recounted figure
    def say(c, topic, start, text, source):
        rows = c["briefings"][topic]
        k = next((k for k, row in enumerate(rows) if start in row[0]), None)
        if k is None:
            rows.append([text, source])
        else:
            rows[k] = [text, source]
    for c in (morocco, sahara):
        say(c, "food", "Satellites see", f"Satellites see cropland on {c['crop_pct']}% of our land, forest on {c['forest_cover_pct']}%, bare desert on {c['desert_pct']}%.", "worldcover")
        say(c, "industry", "mapped power plants", f"{c['power_mw_gppd']:,} MW of mapped power plants stand on our hexes.", "gppd")
        say(c, "industry", "major mineral deposits", f"USGS lists {c['mines']} major mineral deposits in our territory.", "usgs_deposits")
        say(c, "military", "earthquakes of M4.5+", f"{c['quakes']} earthquakes of M4.5+ have struck our land since 1975.", "usgs_eq")
    city = max((c for c in load["cities"] if c["iso"] == "ESH"), key=lambda c: c["pop"])
    say(sahara, "culture", "largest city", f"Our largest city is {city['name']} ({city['pop']:,}).", "ne")

    # What the maps draw: outlines for Trends, and the area and wall in grid kilometres for every view.
    load["outlines"]["polygons"].update(ESH=[[shape["ESH"]]], MAR=[[shape["MAR"]]])
    meta["disputed"] = [dict(iso="ESH", source="ne_disputed", **{k: [round(v, 1) for p in grid(shape[s]) for v in p] for k, s in (("area", "ESH"), ("wall", "wall"))})]
    base = next(s for s in load["sources"] if s["id"] == "ne")
    ledger = [s for s in load["sources"] if s["id"] != "ne_disputed"]
    ledger.append(dict(id="ne_disputed", name="Natural Earth 1:10m disputed areas", publisher=base["publisher"], kind=base["kind"], url=AREAS,
                       used_for="Western Sahara: the whole territory, and the sand wall that divides it", license=base["license"],
                       retrieved=datetime.datetime.now(datetime.timezone.utc).date().isoformat(), n_records=2,
                       notes="Two areas: the west, administered by Morocco, and the east, held by the Sahrawi Republic. Shown whole as an African Union member and marked as disputed. "
                             "Boundaries do not imply recognition.", sha256=shape["sha"]))
    load["sources"] = ledger

    for name, value in load.items():                             # each file keeps the layout it has
        path = data / f"{name}.json"
        end = "\n" if path.read_text(encoding="utf8").endswith("\n") else ""
        style = dict(indent=1) if name == "sources" else {} if name in SPACED else dict(separators=(",", ":"))
        path.write_text(json.dumps(value, ensure_ascii=False, **style) + end, encoding="utf8")
    print(len(moved), "tiles moved;", "one empty tile was", round(ratio, 2), "times as full in Western Sahara;", "Morocco's other tiles x", round(up, 5))


if __name__ == "__main__":
    main()
