"""Fetch expected answers for the benchmark's election questions and draw them.

Run from the repo root: python3 scripts/data/bench_elections.py   (needs pip install pyreadr)
A result is used only where two publishers agree: IFES ElectionGuide and V-Dem for presidents and turnout.
Seats come from IPU Parline alone. It never reads data/elections.json, and reads the pages with its own
code, so a misreading in the atlas cannot leak into the answer key. Writes bench/elections.json.
Set BENCH_CACHE to a folder to reuse downloads while working on the script.
"""
import datetime
import hashlib
import html
import json
import os
import random
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from elections import PLACES  # each country's number on ElectionGuide and code at IPU, no figures

BENCH = Path("bench")
CACHE = Path(os.environ.get("BENCH_CACHE") or tempfile.mkdtemp())
GUIDE = "https://www.electionguide.org"
VDEM = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/master/data/vdem.RData"
IPU = "https://api.data.ipu.org/v1/elections"
TODAY = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
AGREE = 0.5  # points two publishers may differ by
OTHER = re.compile(r"Referend|Senat|National Council|Council of (States|the Nation|Provinces)|Local|Municip|Region")
SEEN = {"electionguide": {}, "vdem": {}, "ipu": {}}


def fetch(source, url):
    path = CACHE / hashlib.sha256(url.encode()).hexdigest()[:20]
    if not path.exists():
        body = subprocess.check_output(["curl", "-fsSL", "--max-time", "100", "--retry", "2", "-A", "ubuntu-atlas benchmark script", url])
        path.write_bytes(body)
        time.sleep(0.4)
    SEEN[source][url] = hashlib.sha256(path.read_bytes()).hexdigest()
    return path


def held(number):
    """National elections that took place, newest first: (date, page number, name)."""
    page = fetch("electionguide", f"{GUIDE}/countries/id/{number}/").read_text()
    out = []
    for block in re.split(r"(?=\d{4}-\d\d-\d\d) *", page):
        m = re.match(r"(\d{4}-\d\d-\d\d) \|\s*Status: Held", block)
        link = re.search(r'href="/elections/id/(\d+)/">([^<]+)<', block)
        if m and link and m[1] <= TODAY:
            out.append((m[1], int(link[1]), html.unescape(link[2]).strip()))
    return sorted(set(out), reverse=True)


def result(number):
    page = fetch("electionguide", f"{GUIDE}/elections/id/{number}/").read_text()
    words = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", page))

    def total(name):
        m = re.search(name + r" ?: ?([\d,]+)", words)
        return int(m[1].replace(",", "")) if m else None
    votes = [int(v.replace(",", "")) for v in re.findall(r"<span>([\d,]+)</span></p>\s*<div class=\"progress\">", page)] \
        if "Vote Share by Candidate" in page else []
    return {"cast": total("Cast Votes"), "valid": total("Valid Votes"), "registered": total("Registered Voters"), "votes": sorted(votes, reverse=True)}


def vdem():
    import pyreadr
    frame = next(iter(pyreadr.read_r(str(fetch("vdem", VDEM))).values()))
    keep = {"v2eltype_6": "presidential", "v2elvotlrg": "first", "v2elvotsml": "second", "v2eltrnout": "turnout"}
    frame = frame[frame["country_text_id"].isin(PLACES) & (frame["year"] >= 2000)]
    return {(r["country_text_id"], int(r["year"])): {new: None if r[old] != r[old] else float(r[old]) for old, new in keep.items()}
            for r in frame.to_dict("records")}


def seats(code):
    """Largest party's share of seats in the lower or only chamber, by year."""
    rows = json.loads(fetch("ipu", f"{IPU}?filters%5B%5D=election_code:contains:{code}-LC01-&page%5Bsize%5D=100").read_text())["data"]
    out = {}
    for row in rows:
        stake, parties = (row["attributes"].get(k) for k in ("number_of_seats_at_stake", "seats_per_parties"))
        stake, parties = ((x.get("value") if isinstance(x, dict) else x) for x in (stake, parties))
        won = [int(p["total_number_of_seats"]) for p in parties or [] if p.get("total_number_of_seats") not in (None, "")]
        if row["id"].startswith(code + "-LC01-") and stake and won and sum(won) <= stake:
            out[row["id"][-8:-4]] = round(100 * max(won) / stake, 2)
    return out


def main():
    spec = json.loads((BENCH / "spec.json").read_text())["elections"]
    names = {c["iso"]: c["name"] for c in json.loads(Path("data/meta.json").read_text())["countries"]}
    known = vdem()
    with ThreadPoolExecutor(2) as pool:
        lists = dict(zip(PLACES, pool.map(lambda p: held(p[0]) if p[0] else [], PLACES.values())))
        chambers = dict(zip(PLACES, pool.map(lambda p: seats(p[1]), PLACES.values())))
    series = {k: {iso: {} for iso in sorted(names)} for k in ("el_win", "el_margin", "el_turnout", "el_seats")}
    dropped, never = [], []
    for iso in sorted(names):
        national = [e for e in lists[iso] if not OTHER.search(e[2])]
        presidents = [e for e in national if "Presiden" in e[2]]
        if lists[iso] and not any(e[0] >= "2010" for e in presidents) and not any(known.get((iso, y), {}).get("presidential") for y in range(2010, 2026)):
            never.append(iso)
        if presidents:
            last = presidents[0]
            runoff = len(presidents) > 1 and (datetime.date.fromisoformat(last[0]) - datetime.date.fromisoformat(presidents[1][0])).days <= 120
            r, v = result(last[1]), known.get((iso, int(last[0][:4])), {})
            if not runoff and r["valid"] and len(r["votes"]) > 1 and v.get("first") is not None and v.get("second") is not None:
                mine = [100 * n / r["valid"] for n in r["votes"][:2]]
                if abs(mine[0] - v["first"]) <= AGREE and abs(mine[1] - v["second"]) <= AGREE:
                    series["el_win"][iso][last[0][:4]] = round(mine[0], 2)
                    series["el_margin"][iso][last[0][:4]] = round(mine[0] - mine[1], 2)
                else:
                    dropped.append((iso, last[0], "president", [round(x, 2) for x in mine], [v["first"], v["second"]]))
        if national:
            date, year = national[0][0], national[0][0][:4]
            pages = [result(e[1]) for e in sorted((e for e in national if e[0] == date), key=lambda e: "Presiden" not in e[2])]
            r = next((p for p in pages if p["cast"] and p["registered"]), None)
            v = known.get((iso, int(year)), {}).get("turnout")
            if r and v is not None:
                mine = 100 * r["cast"] / r["registered"]
                if abs(mine - v) <= AGREE:
                    series["el_turnout"][iso][year] = round(mine, 2)
                else:
                    dropped.append((iso, date, "turnout", round(mine, 2), v))
            chamber = next((e for e in national if "Presiden" not in e[2]), None)
            if chamber and chamber[0][:4] in chambers[iso] and chamber[0][:4] == max(chambers[iso]):
                series["el_seats"][iso] = {chamber[0][:4]: chambers[iso][chamber[0][:4]]}
    for d in dropped:
        print("Publishers differ, not asked:", *d)

    rng, questions, used = random.Random(spec["seed"]), [], {}
    ask = lambda kind, ind, iso: questions.append({"id": f"{kind}-{ind['key']}-{iso}", "kind": kind, "key": ind["key"], "iso": iso, "country": names[iso],
                                                   "publisher": ind["publisher"], "q": spec["ask"].format(label=ind["label"], country=names[iso])})
    for ind in spec["indicators"]:
        have = [iso for iso, s in series[ind["key"]].items() if s]
        print(ind["key"], len(have), "countries:", " ".join(have))
        rng.shuffle(have)
        # Countries not asked about yet come first.
        for iso in sorted(have, key=lambda c: used.get(c, 0))[:ind["questions"]]:
            used[iso] = used.get(iso, 0) + 1
            ask("election", ind, iso)
    print("No direct presidential election since 2010 in either publisher:", " ".join(never))
    for iso in rng.sample(never, spec["no_election_questions"]):
        ask("no_election", spec["indicators"][0], iso)

    about = {"electionguide": ("ElectionGuide", "International Foundation for Electoral Systems (IFES)", GUIDE + "/", "Free for non-commercial use with attribution to IFES ElectionGuide"),
             "vdem": ("V-Dem Country-Year dataset", "V-Dem Institute, University of Gothenburg", VDEM, "CC BY-SA 4.0"),
             "ipu": ("Parline: elections to lower and single chambers", "Inter-Parliamentary Union", IPU, "CC BY-NC-SA 4.0")}
    ledger = [{"id": "bench_" + k, "name": name, "publisher": publisher, "url": url, "license": licence, "retrieved": TODAY, "n_records": len(SEEN[k]),
               "sha256": hashlib.sha256(json.dumps(sorted(SEEN[k].items())).encode()).hexdigest(), "notes": "n_records counts files read. The digest covers all of them."}
              for k, (name, publisher, url, licence) in about.items()]
    (BENCH / "elections.json").write_text(json.dumps({"sources": ledger, "series": series, "questions": questions}, ensure_ascii=False, indent=1) + "\n")
    print(len(questions), "questions")


if __name__ == "__main__":
    main()
