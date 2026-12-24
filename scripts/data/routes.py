"""Railway, sea and air routes, in use and former. Run from the repo root: python3 scripts/data/routes.py

pip install pyarrow shapely numpy "fsspec[http]". A first run reads a few GB and takes several minutes.
Writes data/routes.json and its records in data/sources.json. Set ROUTES_CACHE to a folder to keep downloads.
Review the printed summary, then accept the files with `npm run hash`.

Capacity is copied from a publisher or left out. Nothing here estimates one.
"""
import csv
import datetime
import hashlib
import json
import math
import os
import sqlite3
import subprocess
import tempfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import shapely
from shapely.ops import linemerge

import routes_osm

DATA = Path("data")
CACHE = Path(os.environ.get("ROUTES_CACHE") or tempfile.mkdtemp())
TODAY = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
OUTLINES = json.loads((DATA / "outlines.json").read_text())["polygons"]
CODES = sorted(OUTLINES)
AFTS = "https://zenodo.org/records/17861120"
SAIL = "https://zenodo.org/records/24136613"
FLIGHTS = "https://raw.githubusercontent.com/jpatokal/openflights/master/data/"
EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_par_"
WDI = "https://api.worldbank.org/v2/country/all/indicator/"
REPORTERS = "be bg dk de ee ie el es fr hr it cy lv lt lu hu mt nl at pl pt ro si sk fi se is no ch uk me mk rs tr ba".split()
INDICATORS = {"rail_km": "IS.RRS.TOTL.KM", "rail_goods": "IS.RRS.GOOD.MT.K6", "rail_people": "IS.RRS.PASG.KM",
              "containers": "IS.SHP.GOOD.TU", "air_people": "IS.AIR.PSGR", "air_goods": "IS.AIR.GOOD.MT.K1"}
RAIL_STATUS = {"open": "open", "disused": "closed", "abandoned": "closed", "razed": "closed", "suspended": "closed",
               "construction": "building", "rehabilitation": "building", "planned": "planned", "proposed": "planned", "unknown": "unknown"}
# Eurostat location codes that OpenFlights lists under another code: Enfidha, Johannesburg, Khartoum.
RECODED = {"DTNZ": "NBE", "FAJS": "JNB", "HSSK": "KRT"}
DIGESTS = defaultdict(dict)


def download(source, url, name):
    path = CACHE / name
    if not path.exists():
        part = path.with_name(name + ".part")
        subprocess.check_call(["curl", "-fsSL", "--max-time", "300", "--retry", "2", "-o", str(part), url])
        part.rename(path)
    DIGESTS[source][url] = hashlib.sha256(path.read_bytes()).hexdigest()
    return path


# ---------------------------------------------------------------- geometry
E2 = 0.0066943799901413165
E1 = math.sqrt(E2)


def authalic(lat):
    s = np.sin(lat)
    return (1 - E2) * (s / (1 - E2 * s * s) - np.log((1 - E1 * s) / (1 + E1 * s)) / (2 * E1))


def project(points):
    """Longitude and latitude to the atlas grid: +proj=laea +lat_0=5 +lon_0=20 +datum=WGS84, in km."""
    points = np.asarray(points, float)
    lon, lat = np.radians(points[:, 0]) - math.radians(20), np.radians(points[:, 1])
    lat0, qp = math.radians(5), authalic(np.float64(math.pi / 2))
    beta, beta0, rq = np.arcsin(authalic(lat) / qp), np.arcsin(authalic(np.float64(lat0)) / qp), 6378.137 * np.sqrt(qp / 2)
    d = 6378.137 * math.cos(lat0) / math.sqrt(1 - E2 * math.sin(lat0) ** 2) / (rq * np.cos(beta0))
    b = rq * np.sqrt(2 / (1 + np.sin(beta0) * np.sin(beta) + np.cos(beta0) * np.cos(beta) * np.cos(lon)))
    return np.column_stack([b * d * np.cos(beta) * np.sin(lon),
                            b / d * (np.cos(beta0) * np.sin(beta) - np.sin(beta0) * np.cos(beta) * np.cos(lon))])


SHAPES = [shapely.union_all([shapely.Polygon(p[0], p[1:]).buffer(0) for p in OUTLINES[iso]]) for iso in CODES]
TREE = shapely.STRtree(SHAPES)


def country_of(points, reach=0.15):
    """ISO3 of the African Union member at or within `reach` degrees of each point, else None."""
    out = [None] * len(points)
    for i, k in TREE.query_nearest(points, max_distance=reach, all_matches=False).T:
        out[i] = CODES[k]
    return out


def flat(line, tolerance):
    return [round(float(v), 1) for v in shapely.get_coordinates(shapely.simplify(line, tolerance)).ravel()]


def arc(a, b, steps=8):
    """Points along the great circle between two lon/lat places."""
    def vector(p):
        lon, lat = map(math.radians, p)
        return np.array([math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat)])
    u, v = vector(a), vector(b)
    w = math.acos(max(-1, min(1, float(u @ v))))
    if w < 1e-6:
        return [a, b]
    n = max(1, min(steps, round(w * 6371 / 700)))
    pts = [(math.sin((1 - k / n) * w) * u + math.sin(k / n * w) * v) / math.sin(w) for k in range(n + 1)]
    return [(math.degrees(math.atan2(p[1], p[0])), math.degrees(math.asin(p[2]))) for p in pts]


def rows(path, table):
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    for r in db.execute(f"select * from {table}"):
        r = dict(r)
        blob = r.pop("geom", None) or r.pop("geometry", None)
        skip = 8 + [0, 32, 48, 48, 64][blob[3] >> 1 & 7]  # GeoPackage puts a header in front of the WKB
        r["shape"] = shapely.from_wkb(blob[skip:])
        yield r


# ---------------------------------------------------------------- railways
def railways():
    path = download("afts", AFTS + "/files/africa_railways_network.gpkg?download=1", "afts_rail.gpkg")
    grouped, length = defaultdict(list), defaultdict(float)
    for r in rows(path, "edges"):
        iso = r["from_iso3"] if r["from_iso3"] in OUTLINES else r["to_iso3"]
        if iso not in OUTLINES:
            raise ValueError(("Railway outside the African Union", r["id"], iso))
        detail = (r["status"] or "unknown").strip()
        name = " ".join((r["line"] or "").split()) or None
        key = name, iso, detail, r["gauge"], r["mode"], r["electrified"]
        length[key] += r["length_m"] / 1000
        for line in shapely.get_parts(shapely.force_2d(r["shape"])):
            grouped[key].append(shapely.LineString(project(shapely.get_coordinates(line))))
    ours = [line for found in grouped.values() for line in found]
    ours_tree = shapely.STRtree(ours)
    release, osm, ferries = routes_osm.build(CACHE, project, country_of)
    trees = {s: shapely.STRtree([o["line"] for o in osm if o["s"] == s]) for s in ("open", "closed", "building")}

    def beside(shapes, tree, reach):
        """Share of points, one a km, that lie within `reach` km of a line in the tree."""
        pts = np.concatenate([shapely.line_interpolate_point(s, np.arange(0, s.length, 1) + min(0.5, s.length / 2)) for s in shapes])
        return len(set(tree.query_nearest(pts, max_distance=reach, all_matches=False)[0].tolist())) / len(pts)
    out = []
    for (name, iso, detail, gauge, mode, power), found in grouped.items():
        status, km = RAIL_STATUS[detail], length[name, iso, detail, gauge, mode, power]
        row = dict(n=name, iso=iso, s=status, d=detail, g=gauge, m=mode if mode != "railway_use" else None,
                   e={"y": 1, "n": 0}.get(power), km=round(km, 1), src="afts")
        # The database's railway layer starts from a 2021 map. Say where the newer map
        # disagrees. A line it shows as finished is moved out of "being built", but one source is not enough to call it open.
        if km >= 5:
            now = {s: beside(found, trees[s], 0.06) for s in trees}
            if detail == "construction" and now["open"] >= 0.8:
                row.update(s="unknown", now="open")
            elif status == "open" and now["closed"] >= 0.8 and now["open"] < 0.2:
                row["now"] = "closed"
            elif status == "closed" and now["open"] >= 0.8 and now["closed"] < 0.2:
                row["now"] = "open"
        merged = linemerge(shapely.MultiLineString(found)) if len(found) > 1 else found[0]
        row["c"] = [flat(p, 0.3) for p in shapely.get_parts(merged)]
        out.append(row)
    for o in osm:
        if o["km"] >= 10 and beside([o["line"]], ours_tree, 0.5) < 0.2:
            # Only volunteers' mapping says these are in use, and some never carried a train, so they are not called open.
            out.append(dict(n=o["n"], iso=o["iso"], s="unknown" if o["s"] == "open" else o["s"], d=o["s"], g=None, m=None, e=None, km=round(o["km"], 1),
                            src="osm", **({"metro": 1} if o["city"] else {}), c=[flat(o["line"], 0.3)]))
    out.sort(key=lambda r: (r["iso"], r["s"], -r["km"], r["n"] or "", r["c"][0]))
    boats = [dict(n=f["n"], iso=f["iso"], km=round(f["km"], 1), c=flat(f["line"], 0.3)) for f in ferries]
    return release, out, sorted(boats, key=lambda f: (-f["km"], f["c"]))


# ---------------------------------------------------------------- sea
def sea():
    path = download("afts", AFTS + "/files/africa_maritime_network.gpkg?download=1", "afts_sea.gpkg")
    kinds = ["container", "drybulk", "generalcargo", "roro", "tanker"]
    ports = []
    for r in rows(path, "nodes"):
        if r["infra"] != "port" or r["iso3"] not in OUTLINES:
            continue
        # This layer's points are in metres on the World Mercator ellipsoid (EPSG:3395).
        x, y = r["shape"].x, r["shape"].y
        lat = math.pi / 2 - 2 * math.atan(math.exp(-y / 6378137))
        for _ in range(8):
            s = E1 * math.sin(lat)
            lat = math.pi / 2 - 2 * math.atan(math.exp(-y / 6378137) * ((1 - s) / (1 + s)) ** (E1 / 2))
        spot = project([[math.degrees(x / 6378137), math.degrees(lat)]])[0]
        tons = [r[f"capacity_{k}_tons"] for k in kinds]
        ports.append(dict(n=r["name"], iso=r["iso3"], x=round(float(spot[0]), 1), y=round(float(spot[1]), 1),
                          # The source writes 0 calls where it has no record, at busy ports such as Port Elizabeth too.
                          calls=round(r["vessel_count_total"]) or None,
                          tons=round(sum(t or 0 for t in tons)) or None))
    lanes = [shapely.LineString(project(shapely.get_coordinates(p))) for r in rows(path, "edges") for p in shapely.get_parts(r["shape"])]
    joined = linemerge(shapely.union_all(lanes))
    return sorted(ports, key=lambda p: (p["iso"], p["n"])), [flat(p, 2) for p in shapely.get_parts(joined)]


def sailing():
    """Logbook passages from the age of sail that began or ended within about 300 km of an African Union member."""
    shapes = json.loads(download("cliwoc", SAIL + "/files/passages.geojson?download=1", "passages.geojson").read_text())["features"]
    table = {int(r["passage"]): r for r in csv.DictReader(download("cliwoc", SAIL + "/files/passages.csv?download=1", "passages.csv").open())}
    ends = [[shapely.Point(f["geometry"]["coordinates"][k]) for f in shapes] for k in (0, -1)]
    # Ships for Cádiz and Gibraltar also ended close to Morocco, so the Spanish side is left out.
    near = [[None if p.y > 35.9 and p.x < 0.5 else iso for p, iso in zip(e, country_of(e, 3))] for e in ends]
    out = []
    for f, a, b in zip(shapes, *near):
        p, r = f["properties"], table[f["properties"]["passage"]]
        path = np.array(f["geometry"]["coordinates"])
        # Leave out harbour stays and records with a jump no ship could make between two daily positions.
        steps = np.abs(np.diff(path, axis=0)).max(axis=1)
        if not (a or b) or int(r["km"]) < 1000 or steps.max() > 15:
            continue
        out.append(dict(ship=p["ship"].title(), nation=p["nation"], y=int(p["start"][:4]), days=p["days"], a=r["start_place"] or None,
                        b=r["end_place"] or None,
                        iso=sorted({a, b} - {None}), c=[round(v) for v in shapely.get_coordinates(shapely.simplify(shapely.LineString(project(path)), 40)).ravel().tolist()]))
    return sorted(out, key=lambda s: (s["y"], s["ship"], s["c"]))


# ---------------------------------------------------------------- air
def air():
    names = {c["name"]: c["iso"] for c in json.loads((DATA / "countries.json").read_text())}
    alias = {"Congo (Kinshasa)": "COD", "Congo (Brazzaville)": "COG", "Cote d'Ivoire": "CIV", "Swaziland": "SWZ", "Cape Verde": "CPV",
             "Sao Tome and Principe": "STP", "Gambia": "GMB", "Western Sahara": "ESH", "Central African Republic": "CAF", "South Sudan": "SSD",
             "Tanzania": "TZA", "Equatorial Guinea": "GNQ", "Guinea-Bissau": "GNB"}
    field = {}
    by_code = {}
    for r in csv.reader(download("openflights", FLIGHTS + "airports.dat", "airports.dat").open(encoding="utf8")):
        a = dict(id=r[0], n=r[1], city=r[2], land=r[3], iata=r[4] if r[4] != "\\N" else None, icao=r[5], at=(float(r[7]), float(r[6])))
        a["iso"] = alias.get(r[3]) or names.get(r[3])
        field[r[0]] = a
        for code in (a["iata"], a["icao"]):
            if code and code != "\\N":
                by_code[code] = a
    if {a["iso"] for a in field.values()} - {None} != set(CODES):
        raise ValueError(("Countries with no airport matched", set(CODES) - {a["iso"] for a in field.values()}))
    by_code |= {new: by_code[old] for new, old in RECODED.items()}
    pairs = defaultdict(lambda: dict(listed=None, seats={}))

    def pair(a, b):
        return pairs[tuple(sorted((a["id"], b["id"]), key=int))]
    for r in csv.reader(download("openflights", FLIGHTS + "routes.dat", "routes.dat").open(encoding="utf8")):
        a, b = field.get(r[3]), field.get(r[5])
        if r[6] != "Y" and a and b and a is not b and (a["iso"] or b["iso"]):  # Y marks a codeshare, sold but not flown by that airline
            p = pair(a, b)
            p["listed"] = sorted({*(p["listed"] or []), r[0]})
    lost = defaultdict(int)
    path = download("afts", AFTS + "/files/africa_airport_network.gpkg?download=1", "afts_air.gpkg")
    seen = set()
    for r in rows(path, "edges"):
        a, b = by_code.get(r["Orig"]), by_code.get(r["Dest"])
        if not a or not b:
            lost["afts"] += 1
            continue
        if (r["Orig"], r["Dest"]) in seen:
            raise ValueError(("Route listed twice", r["Orig"], r["Dest"]))
        seen.add((r["Orig"], r["Dest"]))
        p = pair(a, b)
        p.setdefault("ways", {})[r["Orig"]] = r["TotalSeats"]
    last = {}

    def report(land):
        url = f"{EUROSTAT}{land}?format=JSON&freq=A&unit=SEAT&tra_meas=ST_PAS&lang=EN"
        return land, json.loads(download("eurostat", url, f"eurostat_{land}.json").read_text())
    with ThreadPoolExecutor(6) as pool:
        for land, j in pool.map(report, REPORTERS):
            if j["id"][-2:] != ["airp_pr", "time"] or any(n != 1 for n in j["size"][:-2]):
                raise ValueError(("Eurostat layout changed", land))
            years = sorted(j["dimension"]["time"]["category"]["index"], key=j["dimension"]["time"]["category"]["index"].get)
            last[land] = max(int(years[int(k) % len(years)]) for k in j["value"])
            for code, at in j["dimension"]["airp_pr"]["category"]["index"].items():
                _, home, _, away = code.split("_")
                a, b = by_code.get(home), by_code.get(away)
                values = {int(y): j["value"].get(str(at * len(years) + k)) for k, y in enumerate(years)}
                values = {y: v for y, v in values.items() if v}
                if not values:
                    continue
                if not a or not b:
                    lost["eurostat"] += home[0] in "DFGH" or away[0] in "DFGH"  # the first letters of African location codes
                    continue
                if a["iso"] or b["iso"]:
                    p = pair(a, b)
                    p["land"] = land
                    p["seats"] = {y: max(v, p["seats"].get(y, 0)) for y, v in {**p["seats"], **values}.items()}
    latest = max(last.values())
    # A pair can end because a city changed airport, as Istanbul did in 2019. Those are not lost routes.
    live = [(field[i]["at"], field[k]["at"]) for (i, k), p in pairs.items() if p["seats"] and max(p["seats"]) == latest]

    def still_served(a, b):
        def close(p, q):
            return math.hypot((p[0] - q[0]) * math.cos(math.radians(p[1])), p[1] - q[1]) * 111.2 < 60
        return any(close(a, x) and close(b, y) or close(a, y) and close(b, x) for x, y in live)
    out, used = [], {}
    for (i, k), p in pairs.items():
        a, b = field[i], field[k]
        r = dict(a=i, b=k)
        if p["seats"]:
            top = max(p["seats"], key=p["seats"].get)
            end = max(p["seats"])
            stopped = last[p["land"]]
            r.update(s="open" if end == latest else "closed" if stopped == latest else "dated", seats=p["seats"][end], year=end,
                     since=min(p["seats"]), peak=[p["seats"][top], top], src="eurostat")
            if r["s"] == "closed" and still_served(a["at"], b["at"]):
                r["s"] = "moved"
        elif "ways" in p:
            r.update(s="dated", seats=round(sum(p["ways"].values())), year=2019, ways=len(p["ways"]), src="afts")
        else:
            r.update(s="dated", seats=None, year=2014, src="openflights")
        if p["listed"]:
            r["lines"] = len(p["listed"])
        r["c"] = [round(float(v)) for v in project(arc(a["at"], b["at"])).ravel()]
        out.append(r)
        for f in (a, b):
            used[f["id"]] = [f["n"], f["city"], f["land"], f["iata"], f["iso"], *(round(float(v), 1) for v in project([f["at"]])[0])]
    return latest, dict(lost), used, sorted(out, key=lambda r: (-(r["seats"] or 0), int(r["a"]), int(r["b"])))


# ---------------------------------------------------------------- national totals
def totals():
    out = {iso: {} for iso in CODES}
    for key, code in INDICATORS.items():
        url = f"{WDI}{code}?format=json&date=1990:{TODAY[:4]}&per_page=20000"
        head, found = json.loads(download("wdi_transport", url, f"wdi_{key}.json").read_text())
        if head["pages"] != 1 or head["total"] != len(found):
            raise ValueError(f"{key}: incomplete World Bank reply")
        for r in found:
            iso, year = r["countryiso3code"], int(r["date"])
            if iso in out and r["value"] is not None and year > out[iso].get(key, [0, 0])[1]:
                out[iso][key] = [round(r["value"], 1), year]
    return out


def main():
    CACHE.mkdir(exist_ok=True)
    release, rail, ferries = railways()
    ports, lanes = sea()
    voyages = sailing()
    latest, lost, airports, flights = air()
    national = totals()
    result = dict(retrieved=TODAY, osm=release, air_latest=latest, rail=rail, ferries=ferries, lanes=lanes, ports=ports,
                  sailing=voyages, airports=airports, air=flights, countries=national)
    (DATA / "routes.json").write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    count = lambda src: sum(r["src"] == src for r in [*rail, *flights])
    ledger = [
        ("afts", "The African Transport Systems Database", "Colombo and others, University of Oxford and University of Southampton", "international", AFTS,
         "Routes: railways, shipping lanes, seaports and 2019 airline seats", "CC BY 4.0", count("afts") + len(ports) + len(lanes),
         "Railway lines by status, gauge and use. Seaport figures come from IMF PortWatch, 2019 to 2024. Airline seats come from the World Bank's Global Airports data for 2019. Shipping lanes are modelled, not ship tracks."),
        ("osm_overture", f"OpenStreetMap railways and ferries, Overture Maps release {release}", "OpenStreetMap contributors, through the Overture Maps Foundation", "international",
         "https://docs.overturemaps.org/guides/transportation/", "Routes: ferry lines, railways missing from the database above, and a newer check on its line status", "ODbL 1.0", count("osm") + len(ferries),
         "Mapped by volunteers. Trams, yards, sidings and ferries under 3 km are left out."),
        ("eurostat_air", "Air passenger transport routes: passenger seats available (avia_par)", "Eurostat", "international",
         "https://ec.europa.eu/eurostat/web/transport/information-data/air-transport", "Routes: yearly seats between Africa and Europe", "CC BY 4.0", count("eurostat"),
         f"Seats in both directions, 1993 to {latest}, for the main airports of each reporting country. The United Kingdom's figures end in 2019. A route that drops below the reporting size can look closed."),
        ("openflights", "OpenFlights route and airport tables", "OpenFlights", "international", "https://openflights.org/data.php",
         "Routes: flights listed in 2014, and airport names and positions", "ODbL 1.0", count("openflights"),
         "The route table has not been updated since June 2014. Codeshares are left out."),
        ("cliwoc", f"Ships' logbook passages, {voyages[0]['y']} to {voyages[-1]['y']} (CLIWOC 2.1, cut into passages by T. Hotham)", "CLIWOC project; Tristan Hotham", "international", SAIL,
         "Routes: former sailing-ship routes", "CC BY 4.0; CLIWOC 2.1 CC BY 3.0", len(voyages),
         "British, Dutch, Spanish and French logbooks that survived, mostly naval. A sample, not all sailings."),
        ("wdi_transport", "Rail, container port and air transport totals", "World Bank", "international", "https://data.worldbank.org/topic/infrastructure",
         "Routes: national rail, port and air totals", "CC BY 4.0", sum(map(len, national.values())), "World Development Indicators: " + ", ".join(INDICATORS.values()) + ". Latest year reported by each country."),
    ]
    digest_key = {"eurostat_air": "eurostat"}
    sources = json.loads((DATA / "sources.json").read_text())
    new = [dict(id=i, name=n, publisher=p, kind=k, url=u, used_for=f, license=l, retrieved=TODAY, n_records=c, notes=t,
                **({"sha256": hashlib.sha256(json.dumps(DIGESTS[digest_key.get(i, i)], sort_keys=True).encode()).hexdigest()} if i != "osm_overture" else {}))
           for i, n, p, k, u, f, l, c, t in ledger]
    fresh = {s["id"] for s in new}
    kept = [s for s in sources if s["id"] not in fresh]
    (DATA / "sources.json").write_text(json.dumps(kept + new, ensure_ascii=False, indent=1))
    km = defaultdict(float)
    for r in rail:
        km[r["src"], r["s"]] += r["km"]
    states = defaultdict(int)
    for r in flights:
        states[r["src"], r["s"]] += 1
    print("Rail km", {k: round(v) for k, v in km.items()})
    for flag in ("open", "closed"):
        print("Rail, OpenStreetMap says", flag, [(r["n"], r["iso"], r["d"], r["km"]) for r in rail if r.get("now") == flag])
    print("Ports", len(ports), "without capacity", sum(p["tons"] is None for p in ports), "lanes", len(lanes), "ferries", len(ferries), "logbook passages", len(voyages))
    print("Air", dict(states), "not matched", lost)


if __name__ == "__main__":
    main()
