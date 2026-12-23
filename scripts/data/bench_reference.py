"""Fetch the benchmark's expected answers from the publishers and draw the questions.

Run from the repo root: python3 scripts/data/bench_reference.py
Reads bench/spec.json and the country roster. It never reads the atlas's own figures,
so an error in the atlas cannot leak into the answer key.
"""
import datetime
import hashlib
import json
import random
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BENCH = Path("bench")


def download(url):
    payload = subprocess.check_output(["curl", "-fsS", "--max-time", "100", "--retry", "2", url])
    return json.loads(payload), hashlib.sha256(payload).hexdigest()


def wdi(code, first, last):
    url = f"https://api.worldbank.org/v2/country/all/indicator/{code}?format=json&date={first}:{last}&per_page=20000"
    (head, rows), sha = download(url)
    if head["pages"] != 1 or head["total"] != len(rows) or head["sourceid"] != "2":
        raise ValueError(f"{code}: incomplete or unexpected World Bank response")
    obs = [(r["countryiso3code"], int(r["date"]), r["value"]) for r in rows]
    return url, sha, rows[0]["indicator"]["value"], obs


def gho(code, first, last):
    base = "https://ghoapi.azureedge.net/api/"
    url = f"{base}{code}?$filter=SpatialDimType%20eq%20%27COUNTRY%27"
    body, sha = download(url)
    if "@odata.nextLink" in body:
        raise ValueError(f"{code}: paged WHO response")
    rows = [r for r in body["value"] if first <= int(r["TimeDim"]) <= last]
    split = sorted({r["Dim1"] for r in rows if r.get("Dim1")})
    if split:
        raise ValueError(f"{code}: expected one value per country and year, found {split}")
    names, _ = download(f"{base}Indicator?$filter=IndicatorCode%20eq%20%27{code}%27")
    return url, sha, names["value"][0]["IndicatorName"], [(r["SpatialDim"], int(r["TimeDim"]), r["NumericValue"]) for r in rows]


def by_country(obs, codes):
    out = {iso: {} for iso in sorted(codes)}
    for iso, year, value in obs:
        if iso not in out or value is None:
            continue
        if str(year) in out[iso]:
            raise ValueError(f"Two values for {iso} {year}")
        out[iso][str(year)] = float(value)
    return out


def draw(spec, names, series):
    """Seeded sampling. Countries are dealt like cards, so all of them come up before any repeats."""
    rng = random.Random(spec["seed"])
    deck, used = [], {}

    def deal(ok):
        for _ in range(2):
            for i, iso in enumerate(deck):
                if ok(iso):
                    return deck.pop(i)
            fresh = sorted(names)
            rng.shuffle(fresh)
            deck.extend(fresh)
        raise ValueError("No country has data for a question")

    def question(ind, iso, kind, **more):
        return {"id": f"{kind}-{ind['key']}-{iso}", "kind": kind, "key": ind["key"], "iso": iso, "country": names[iso],
                "publisher": ind["publisher"], **more}

    numeric = []
    for ind in spec["indicators"]:
        for _ in range(ind.get("questions", spec["questions_per_indicator"])):
            taken = used.setdefault(ind["key"], set())
            iso = deal(lambda c: c not in taken and any(int(y) >= spec["answerable_since"] for y in series[ind["key"]][c]))
            taken.add(iso)
            numeric.append(question(ind, iso, "numeric", q=spec["ask"].format(label=ind["label"], country=names[iso])))

    gaps = [(ind, iso) for ind in spec["indicators"] for iso in sorted(names)
            if not series[ind["key"]][iso]]  # nothing published in any year fetched
    rng.shuffle(gaps)
    missing, per = [], {}
    for ind, iso in gaps:
        if len(missing) < spec["missing_questions"] and per.get(iso, 0) < spec["missing_per_country"]:
            per[iso] = per.get(iso, 0) + 1
            missing.append(question(ind, iso, "missing", q=spec["ask"].format(label=ind["label"], country=names[iso])))
    if len(missing) < spec["missing_questions"]:
        raise ValueError("Too few gaps for the missing-data questions")

    scope = [{"id": "scope-" + s["id"], "kind": "scope", "q": s["q"]} for s in spec["out_of_scope"]]
    many, inds = [], {i["key"]: i for i in spec["indicators"]}
    for m in spec["multilingual"]["indicators"]:
        have = [c for c in sorted(names) if any(int(y) >= spec["answerable_since"] for y in series[m["key"]][c])]
        for iso in rng.sample(have, spec["multilingual"]["per_indicator"]):
            for lang in ["en", *spec["multilingual"]["languages"]]:
                many.append(question(inds[m["key"]], iso, "language", lang=lang, group=f"{m['key']}-{iso}", term=m["term"]))
                many[-1]["id"] += "-" + lang
    repeats = sorted(q["id"] for q in rng.sample(numeric, spec["repeats"]["questions"]))
    return numeric + missing + scope + many, repeats


def main():
    spec = json.loads((BENCH / "spec.json").read_text())
    names = {c["iso"]: c["name"] for c in json.loads(Path("data/meta.json").read_text())["countries"]}
    today = datetime.datetime.now(datetime.timezone.utc).date()
    series, ledger = {}, []
    with ThreadPoolExecutor(4) as pool:
        answers = pool.map(lambda i: {"wdi": wdi, "gho": gho}[i["publisher"]](i["code"], spec["first_year"], today.year), spec["indicators"])
        answers = list(answers)
    for ind, (url, sha, title, obs) in zip(spec["indicators"], answers):
        series[ind["key"]] = by_country(obs, names)
        p = spec["publishers"][ind["publisher"]]
        ledger.append({"id": f"bench_{ind['key']}", "name": title, "publisher": p["name"], "url": url, "license": p["license"],
                       "retrieved": today.isoformat(), "n_records": sum(map(len, series[ind["key"]].values())), "sha256": sha})
        print(ind["key"], title, ledger[-1]["n_records"])
    questions, repeats = draw(spec, names, series)
    (BENCH / "reference.json").write_text(json.dumps({"sources": ledger, "series": series}, ensure_ascii=False, indent=1) + "\n")
    (BENCH / "questions.json").write_text(json.dumps({"repeats": repeats, "questions": questions}, ensure_ascii=False, indent=1) + "\n")
    print(len(questions), "questions")


if __name__ == "__main__":
    main()
