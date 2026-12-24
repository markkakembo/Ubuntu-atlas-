"""Railways and ferry lines from OpenStreetMap, as published by the Overture Maps Foundation.

Used by scripts/data/routes.py. Needs pyarrow, shapely, numpy and fsspec[http].
Overture keeps only its latest releases, so a rerun reads a newer map than the one in git.
"""
import json
import re
import threading
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import fsspec
import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely
from shapely.ops import linemerge, substring

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
WEST, SOUTH, EAST, NORTH = -26, -36, 60, 38
RAIL = {"standard_gauge", "narrow_gauge", "unknown", "subway", "light_rail"}  # trams, monorails and funiculars are left out
CITY_RAIL = {"subway", "light_rail"}


def keys(prefix, tag):
    with urllib.request.urlopen(f"{BUCKET}?list-type=2&prefix={prefix}&delimiter=/", timeout=60) as reply:
        page = reply.read().decode()
    if "<IsTruncated>true" in page:
        raise ValueError("Overture listing is longer than one page")
    return re.findall(f"<{tag}>([^<]*)</{tag}>", page)


def segments(cache):
    """Every rail and water segment in the box around Africa. Reads only the parts of the files that can hold one."""
    release = max(k for k in keys("release/", "Prefix") if k != "release/").split("/")[1]
    saved = cache / f"overture-{release}.parquet"
    if saved.exists():
        return release, pq.read_table(saved)
    files = keys(f"release/{release}/theme=transportation/type=segment/", "Key")

    def groups(key):
        meta = pq.ParquetFile(fsspec.open(BUCKET + key, block_size=2**20).open()).metadata
        column = {meta.row_group(0).column(i).path_in_schema: i for i in range(meta.num_columns)}
        for g in range(meta.num_row_groups):
            stat = {c: meta.row_group(g).column(column[c]).statistics for c in ("subtype", "bbox.xmin", "bbox.xmax", "bbox.ymin", "bbox.ymax")}
            near = (stat["bbox.xmin"].min < EAST and stat["bbox.xmax"].max > WEST and
                    stat["bbox.ymin"].min < NORTH and stat["bbox.ymax"].max > SOUTH)
            if near and (stat["subtype"].min == "rail" or stat["subtype"].max == "water"):  # rail < road < water
                yield key, g
    opened = threading.local()

    def rows(job):
        key, g = job
        held = opened.__dict__.setdefault("files", {})
        if key not in held:
            held[key] = pq.ParquetFile(fsspec.open(BUCKET + key, block_size=2**18).open(), pre_buffer=True)
        head = held[key].read_row_group(g, columns=["subtype", "bbox"])
        box = head["bbox"].combine_chunks()
        keep = pc.and_(pc.is_in(head["subtype"], pa.array(["rail", "water"])),
                       pc.and_(pc.and_(pc.greater(box.field("xmax"), WEST), pc.less(box.field("xmin"), EAST)),
                               pc.and_(pc.greater(box.field("ymax"), SOUTH), pc.less(box.field("ymin"), NORTH))))
        if not pc.any(keep).as_py():
            return None
        return held[key].read_row_group(g, columns=["subtype", "class", "names", "rail_flags", "geometry"]).filter(keep)
    with ThreadPoolExecutor(24) as pool:
        jobs = [j for found in pool.map(lambda k: list(groups(k)), files) for j in found]
        table = pa.concat_tables([t for t in pool.map(rows, jobs) if t is not None])
    pq.write_table(table, saved)
    return release, table


def pieces(line, flags):
    """Split one segment where its status changes along the way."""
    marks = {"is_abandoned": "closed", "is_disused": "closed", "is_under_construction": "building"}
    spans = [(marks[v], *(f["between"] or (0, 1))) for f in flags or [] for v in f["values"] if v in marks]
    cuts = sorted({0, 1, *(x for s in spans for x in s[1:])})
    for a, b in zip(cuts, cuts[1:]):
        here = {s for s, lo, hi in spans if lo <= (a + b) / 2 <= hi}
        status = "closed" if "closed" in here else "building" if here else "open"
        yield status, line if (a, b) == (0, 1) else substring(line, a, b, normalized=True)


def length_km(line):
    """Length on the ground. The atlas grid keeps areas true, not distances."""
    lon, lat = np.radians(shapely.get_coordinates(line)).T
    h = np.sin(np.diff(lat) / 2) ** 2 + np.cos(lat[:-1]) * np.cos(lat[1:]) * np.sin(np.diff(lon) / 2) ** 2
    return float(2 * 6371.009 * np.arcsin(np.sqrt(h)).sum())


def lines(geometry):
    merged = linemerge(geometry) if geometry.geom_type == "MultiLineString" else geometry
    return [merged] if merged.geom_type == "LineString" else list(merged.geoms)


def build(cache, project, country_of):
    """project: lon/lat array to map km. country_of: points to ISO3 or None."""
    release, table = segments(cache)
    rows = [r for r in table.to_pylist()]
    for r in rows:
        names = r["names"] or {}
        local = dict(names.get("common") or [])
        r["name"] = local.get("en") or local.get("fr") or names.get("primary")
        r["line"] = shapely.from_wkb(r["geometry"])
    # ------------------------------------------------ rail
    parts = [(s, r["class"] in CITY_RAIL, r["name"], g) for r in rows if r["subtype"] == "rail" and r["class"] in RAIL
             for s, g in pieces(r["line"], r["rail_flags"]) if g.length]
    where = country_of(shapely.line_interpolate_point([p[3] for p in parts], 0.5, normalized=True))
    grouped = defaultdict(list)
    for (status, city, name, line), iso in zip(parts, where):
        if iso:
            grouped[status, city, name, iso].append(line)
    rail = []
    for (status, city, name, iso), found in grouped.items():
        for line in lines(shapely.MultiLineString(found)):
            rail.append([status, city, name, iso, shapely.LineString(project(shapely.get_coordinates(line))), length_km(line)])
    # Yards and sidings: drop short groups of track that touch nothing longer.
    shapes = [r[4] for r in rail]
    tree = shapely.STRtree(shapes)
    parent = list(range(len(shapes)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for a, b in tree.query(shapes, predicate="intersects").T:
        parent[root(a)] = root(b)
    size = defaultdict(float)
    for i, s in enumerate(shapes):
        size[root(i)] += s.length
    ends = defaultdict(int)
    for s in shapes:
        for p in (s.coords[0], s.coords[-1]):
            ends[p] += 1

    def spur(s):
        return s.length < 1.5 and min(ends[s.coords[0]], ends[s.coords[-1]]) < 2
    out = []
    for i, (status, city, name, iso, line, km) in enumerate(rail):
        if size[root(i)] < 5 or (spur(line) and not city):
            continue
        out.append(dict(s=status, city=city, n=name, iso=iso, km=km, line=line))
    # ------------------------------------------------ ferries
    ferries = []
    boats = [r for r in rows if r["subtype"] == "water"]
    first, last = (shapely.points([r["line"].coords[k] for r in boats]) for k in (0, -1))
    for r, a, b in zip(boats, country_of(first), country_of(last)):
        line = shapely.LineString(project(shapely.get_coordinates(r["line"])))
        km = length_km(r["line"])
        if (a or b) and km >= 3:
            ferries.append(dict(n=r["name"], iso=sorted({a, b} - {None}), line=line, km=km))
    return release, out, ferries
