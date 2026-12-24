"""Draw the benchmark's mineral questions, with expected answers read straight from the USGS file.

    pip install pyogrio
    python3 scripts/data/bench_minerals.py            # downloads 138 MB
    python3 scripts/data/bench_minerals.py file.zip   # uses a copy already downloaded

It never reads data/minerals.json. It asks only about minerals that the USGS spells one way, so the
count needs none of the atlas's own merging. Writes bench/minerals.json.
"""
import collections
import datetime
import hashlib
import json
import random
import sys
import tempfile
import urllib.request
import warnings
import zipfile
from pathlib import Path

import pyogrio

BENCH = Path("bench")
ITEM = "https://www.sciencebase.gov/catalog/item/607611a9d34e018b3201cbbf"
TYPOS = {"Colbalt": "Cobalt"}
TONS = {"Metric tons": 1, "Thousand metric tons": 1000}


def rows(gdb, layer):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        meta, _, _, columns = pyogrio.raw.read(gdb, layer=layer, read_geometry=False)
    return [dict(zip(meta["fields"], r)) for r in zip(*columns)]


def main():
    spec = json.loads((BENCH / "spec.json").read_text())["minerals"]
    codes = {c["name"]: c["iso"] for c in json.loads(Path("data/meta.json").read_text())["countries"]} | spec["usgs_names"]
    names = {c["iso"]: c["name"] for c in json.loads(Path("data/meta.json").read_text())["countries"]}
    with tempfile.TemporaryDirectory() as tmp:
        pack = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp) / "gdb.zip"
        if len(sys.argv) < 2:
            with urllib.request.urlopen(ITEM + "?format=json") as r:
                urllib.request.urlretrieve(next(f["url"] for f in json.load(r)["files"] if f["name"] == "Africa_GIS.gdb.zip"), pack)
        digest = hashlib.sha256(pack.read_bytes()).hexdigest()
        with zipfile.ZipFile(pack) as z:
            z.extractall(Path(tmp) / "gdb")
        gdb = next((Path(tmp) / "gdb").rglob("*.gdb"))
        deposits = rows(gdb, "AFR_Mineral_Deposits")
        mines = [r for r in rows(gdb, "AFR_Mineral_Facilities") if r["FeatureTyp"] == "Mines and Quarries"]

    sites = collections.defaultdict(set)  # (deposits or mines, mineral, country) -> site ids
    for r in deposits:
        for k in range(1, 9):
            m = r[f"DsgAttr0{k}"]
            sites["deposits", TYPOS.get(m, m), codes.get(r["Country"])].add(r["FeatureUID"])
    for r in mines:
        sites["mines", TYPOS.get(r["DsgAttr02"], r["DsgAttr02"]), codes.get(r["Country"])].add(r["FeatureUID"])

    rng, series, questions = random.Random(spec["seed"]), {}, []

    def ask(key, iso, year, value, **more):
        series.setdefault(key, {})[iso] = {str(year): value}
        questions.append({"id": f"mineral-{key}-{iso}", "kind": "mineral", "key": key, "iso": iso, "country": names[iso], "publisher": "usgs", **more})

    # Small counts are often written as words, so only counts of 10 or more are asked.
    for kind, wanted in spec["counts"].items():
        have = sorted((m, iso, len(ids)) for (k, m, iso), ids in sites.items() if k == kind and iso and m in spec["single_spelling"] and len(ids) >= 10)
        print(kind, len(have), "to draw from:", have)
        rng.shuffle(have)
        seen = collections.Counter()
        for m, iso, n in have:
            if wanted and seen[m] < 2 and seen[iso] < 2:
                seen[m] += 1
                seen[iso] += 1
                wanted -= 1
                ask(f"{kind}_{m.lower()}", iso, spec["published"], n, undated=True, unit="count", q=spec[f"ask_{kind}"].format(mineral=m.lower(), country=names[iso]))
        if wanted:
            raise ValueError(f"Too few {kind} to draw from")

    lines, name_count = collections.Counter((r["FeatureUID"], r["DsgAttr02"]) for r in mines), collections.Counter()
    for iso, name, _ in {(codes.get(r["Country"]), r["FeatureNam"], r["FeatureUID"]) for r in mines}:
        name_count[iso, name] += 1
    able = [r for r in mines if codes.get(r["Country"]) and r["DsgAttr02"] in spec["single_spelling"] and r["DsgAttr08"] in TONS and float(r["DsgAttr07"]) > 0
            and {r["DsgAttr09"], r["DsgAttr10"]} <= {None, "<null>"}  # neither estimated nor shared
            and lines[r["FeatureUID"], r["DsgAttr02"]] == 1
            and name_count[codes[r["Country"]], r["FeatureNam"]] == 1 and len(sites["mines", r["DsgAttr02"], codes[r["Country"]]]) <= 12]
    print("capacities to draw from:", len(able))
    rng.shuffle(able)
    used = set()
    for r in able:
        iso, m = codes[r["Country"]], r["DsgAttr02"]
        if len(used) < spec["capacities"] and iso not in used:
            used.add(iso)
            ask(f"capacity_{r['FeatureUID']}", iso, int(r["DsgAttr06"]), float(r["DsgAttr07"]) * TONS[r["DsgAttr08"]], unit="metric_tons",
                q=spec["ask_capacity"].format(mineral=m.lower(), mine=r["FeatureNam"], country=names[iso]))
    if len(used) < spec["capacities"]:
        raise ValueError("Too few capacities to draw from")
    ledger = [{"id": "bench_usgs_africa", "name": "Compilation of Geospatial Data for the Mineral Industries and Related Infrastructure of Africa (2021)",
               "publisher": "U.S. Geological Survey", "url": "https://doi.org/10.5066/P97EQWXP", "license": "Public domain",
               "retrieved": datetime.datetime.now(datetime.timezone.utc).date().isoformat(), "n_records": len(deposits) + len(mines), "sha256": digest}]
    (BENCH / "minerals.json").write_text(json.dumps({"sources": ledger, "series": series, "questions": questions}, ensure_ascii=False, indent=1) + "\n")
    for q in questions:
        print(q["q"], series[q["key"]][q["iso"]])


if __name__ == "__main__":
    main()
