#!/usr/bin/env python3
"""Rebuild the malaria layer (parasite rate, children 2-10) from the Malaria Atlas Project raster.

    python3 agents/rebuild_malaria.py            # rewrite data/hexes.json and data/regions.json
    python3 agents/rebuild_malaria.py --check    # compare only, write nothing

Each hexagon is the plain mean of the ~5 km pixels whose centre falls inside it.
Regions are the mean of their hexagons, weighted by population.
"""
import array, json, struct, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from update import DATA, get, hex_finder, laea

COVER, YEAR, LON0, LAT1 = "Malaria__202608_Global_Pf_Parasite_Rate", 2025, -26, 38
URL = ("https://data.malariaatlas.org/geoserver/Malaria/ows?service=WCS&version=2.0.1&request=GetCoverage"
       f"&coverageId={COVER}&format=image/geotiff&rangesubset=Data&subset=Long({LON0},58)&subset=Lat(-36,{LAT1})"
       f"&subset=time(%22{YEAR}-01-01T00:00:00.000Z%22)")


def read_tiff(b):
    """One uncompressed float32 band, in strips or tiles, plus its position."""
    e = ">" if b[:2] == b"MM" else "<"
    at, = struct.unpack(e + "I", b[4:8])
    count, = struct.unpack(e + "H", b[at:at + 2])
    size, tags = {3: ("H", 2), 4: ("I", 4), 12: ("d", 8)}, {}
    for k in range(count):
        tag, kind, n = struct.unpack(e + "HHI", b[at + 2 + 12 * k:at + 10 + 12 * k])
        if kind not in size:
            continue
        code, w = size[kind]
        raw = b[at + 10 + 12 * k:at + 14 + 12 * k]
        if n * w > 4:
            p, = struct.unpack(e + "I", raw)
            raw = b[p:p + n * w]
        tags[tag] = struct.unpack(e + code * n, raw[:n * w])
    w, h = tags[256][0], tags[257][0]
    assert tags.get(258, (0,))[0] == 32 and tags.get(259, (1,))[0] == 1 and tags.get(277, (1,))[0] == 1, "unexpected TIFF layout"
    tw, th = (tags[322][0], tags[323][0]) if 322 in tags else (w, tags.get(278, (h,))[0])
    rows, across = [array.array("f", bytes(4 * w)) for _ in range(h)], -(-w // tw)
    for k, off in enumerate(tags.get(324) or tags[273]):
        x0, y0 = k % across * tw, k // across * th
        for r in range(min(th, h - y0)):
            line = array.array("f")
            line.frombytes(b[off + r * tw * 4:off + (r + 1) * tw * 4])
            if (e == ">") != (sys.byteorder == "big"):
                line.byteswap()
            rows[y0 + r][x0:min(x0 + tw, w)] = line[:min(tw, w - x0)]
    if 34264 in tags:                       # one matrix, or a pixel size plus a corner
        m = tags[34264]
        return rows, m[3], m[7], m[0], -m[5]
    px, py = tags[33550][:2]
    tie = tags[33922]
    return rows, tie[3], tie[4], px, py


def main(check):
    rows, lon0, lat0, px, py = read_tiff(get(URL, wait=90))
    hexes, regions = json.loads((DATA / "hexes.json").read_text()), json.loads((DATA / "regions.json").read_text())
    at, total, seen = hex_finder(hexes, 25.0), [0.0] * hexes["n"], [0] * hexes["n"]
    for r, row in enumerate(rows):
        lat = lat0 - (r + .5) * py
        for c, v in enumerate(row):
            if 0 <= v <= 1:
                i = at(*laea(lon0 + (c + .5) * px, lat))
                if i is not None:
                    total[i] += v
                    seen[i] += 1
    new = [round(1000 * t / n) if n else -1 for t, n in zip(total, seen)]
    old = hexes["pf"]
    both = [i for i in range(hexes["n"]) if new[i] >= 0 and old[i] >= 0]
    print(f"tiles with data: was {sum(v >= 0 for v in old)}, now {sum(v >= 0 for v in new)}")
    print(f"mean rate: was {sum(old[i] for i in both) / len(both) / 10:.1f}%, now {sum(new[i] for i in both) / len(both) / 10:.1f}%; highest now {max(new) / 10}%")
    for name, lon, lat in [("Kotido", 34.1, 3.0), ("Kampala", 32.58, .35), ("Bangui", 18.56, 4.4), ("Ouagadougou", -1.52, 12.37), ("Gulu", 32.3, 2.78), ("Algiers", 3.05, 36.6)]:
        i = at(*laea(lon, lat))
        r, c = int((lat0 - lat) / py), int((lon - lon0) / px)
        print(f"  {name:12} publisher pixel {rows[r][c] * 100:7.1f}   tile was {old[i] / 10}, now {new[i] / 10}")
    if check:
        return
    hexes["pf"] = new
    by = {}
    for i, v in enumerate(new):
        if v >= 0:
            s = by.setdefault(hexes["a"][i], [0, 0])
            w = max(hexes["p"][i], 1)
            s[0] += v * w
            s[1] += w
    for g in regions:
        g["pfpr"] = round(by[g["id"]][0] / by[g["id"]][1] / 10, 1) if g["id"] in by else None
    (DATA / "hexes.json").write_text(json.dumps(hexes, separators=(",", ":"), ensure_ascii=False))
    (DATA / "regions.json").write_text(json.dumps(regions, ensure_ascii=False))
    print("wrote data/hexes.json and data/regions.json")


if __name__ == "__main__":
    main("--check" in sys.argv)
