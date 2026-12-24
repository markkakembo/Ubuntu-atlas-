"""Latest national election results per country. Run from the repo root: python3 scripts/data/elections.py

Presidents and turnout: IFES ElectionGuide. Parliament seats: IPU Parline. Where ElectionGuide has no
result yet, V-Dem's first-round shares are used and labelled. V-Dem publishes for R, so this needs
pyreadr and pandas (pip install pyreadr pandas). Writes data/elections.json and three records in
data/sources.json. Review the printed summary, then accept the files with `npm run hash`.
Set ELECTIONS_CACHE to a folder to reuse downloads while working on the script.
"""
import datetime
import hashlib
import html
import json
import math
import os
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DATA = Path("data")
GUIDE = "https://www.electionguide.org"
IPU = "https://api.data.ipu.org/v1"
VDEM = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/master/data/vdem.RData"
SINCE = 2010
TODAY = datetime.datetime.now(datetime.timezone.utc).date()

# ISO3: (ElectionGuide country number, IPU country code). ElectionGuide does not list Eritrea or Western Sahara.
PLACES = {
    "AGO": (7, "AO"), "BDI": (36, "BI"), "BEN": (24, "BJ"), "BFA": (35, "BF"), "BWA": (29, "BW"),
    "CAF": (42, "CF"), "CIV": (54, "CI"), "CMR": (38, "CM"), "COD": (51, "CD"), "COG": (50, "CG"),
    "COM": (49, "KM"), "CPV": (40, "CV"), "DJI": (60, "DJ"), "DZA": (4, "DZ"), "EGY": (65, "EG"),
    "ERI": (None, "ER"), "ESH": (None, "EH"), "ETH": (70, "ET"), "GAB": (79, "GA"), "GHA": (83, "GH"),
    "GIN": (91, "GN"), "GMB": (80, "GM"), "GNB": (92, "GW"), "GNQ": (67, "GQ"), "KEN": (112, "KE"),
    "LBR": (122, "LR"), "LBY": (123, "LY"), "LSO": (121, "LS"), "MAR": (146, "MA"), "MDG": (129, "MG"),
    "MLI": (133, "ML"), "MOZ": (147, "MZ"), "MRT": (137, "MR"), "MUS": (138, "MU"), "MWI": (130, "MW"),
    "NAM": (149, "NA"), "NER": (157, "NE"), "NGA": (158, "NG"), "RWA": (180, "RW"), "SDN": (202, "SD"),
    "SEN": (190, "SN"), "SLE": (192, "SL"), "SOM": (197, "SO"), "SSD": (255, "SS"), "STP": (188, "ST"),
    "SWZ": (205, "SZ"), "SYC": (191, "SC"), "TCD": (43, "TD"), "TGO": (213, "TG"), "TUN": (217, "TN"),
    "TZA": (211, "TZ"), "UGA": (222, "UG"), "ZAF": (198, "ZA"), "ZMB": (239, "ZM"), "ZWE": (240, "ZW"),
}
# IPU files Uganda's January 2026 election under 2025.
IPU_DATES = {"UG-LC01-E20250115": "2026-01-15"}
# V-Dem figures checked against the final official result and found to differ. Withheld, never replaced by hand.
HOLD = {
    "CIV": (2025, "V-Dem leaves out blank ballots. The Constitutional Council's own figure is in its decision",
            "https://www.conseil-constitutionnel.ci/sites/default/files/decision_2025-ep-007_du_04.11.2025.pdf"),
    "COD": (2023, "V-Dem has the provisional result. The Constitutional Court's final figure differs",
            "https://acp.cd/nation/rdc-felix-tshisekedi-proclame-officiellement-president-de-la-republique-7347/"),
    "CAF": (2025, "V-Dem has the provisional result. The final figure differs", "https://africa24tv.com/?p=183461"),
}
# ElectionGuide results replaced by a later final result that neither source holds in full.
HOLD_GUIDE = {
    "MOZ": (2024, "ElectionGuide has the election commission's result. The Constitutional Council's final figures differ",
            "https://www.dnoticias.pt/2024/12/23/431925-daniel-chapo-proclamado-presidente-da-republica-de-mocambique-com-6517-dos-votos/"),
}
# Turnout replaced by a later official update that is not in the sources.
HOLD_TURNOUT = {
    "GHA": (2024, "The Electoral Commission later updated this figure",
            "https://www.graphic.com.gh/news/politics/electoral-commission-updates-2024-presidential-results-outcome-unchanged.html"),
}
NOT_LOWER = re.compile(r"Presiden|Referend|Senat|National Council|Council of (States|the Nation|Provinces)|Local|Municip|Region")
CACHE = Path(os.environ.get("ELECTIONS_CACHE") or tempfile.mkdtemp())
DIGESTS = {"electionguide": {}, "ipu_parline": {}, "vdem": {}}


def download(source, url):
    path = CACHE / hashlib.sha256(url.encode()).hexdigest()[:24]
    if not path.exists():
        part = path.with_suffix(".part")
        subprocess.check_call(["curl", "-fsSL", "--max-time", "300", "--retry", "2", "-A", "ubuntu-atlas data script",
                               "-o", str(part), url])
        part.rename(path)
        time.sleep(0.4)
    payload = path.read_bytes()
    DIGESTS[source][url] = hashlib.sha256(payload).hexdigest()
    return path, payload


def text(fragment):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", fragment))).strip()


def day(value):
    return datetime.date.fromisoformat(value)


# ---------------------------------------------------------------- ElectionGuide
def guide_list(number):
    if number is None:
        return []
    page = download("electionguide", f"{GUIDE}/countries/id/{number}/")[1].decode("utf8")
    found = re.findall(r'(\d{4}-\d\d-\d\d) \|\s*Status: ([^<]+?)<br>\s*<strong><a href="/elections/id/(\d+)/">(.*?)</a>', page, re.S)
    if not found and "Elections" in page and re.search(r"/elections/id/\d+/", page):
        raise ValueError(f"ElectionGuide page layout changed: country {number}")
    return sorted({(d, status.strip(), int(i), text(name)) for d, status, i, name in found if int(d[:4]) >= SINCE}, reverse=True)


def guide_result(number):
    page = download("electionguide", f"{GUIDE}/elections/id/{number}/")[1].decode("utf8")

    def count(label):
        m = re.search(label + r":(?:</a>)?<span[^>]*>\s*([\d,]+)\s*<", page)
        return int(m[1].replace(",", "")) if m else None
    cast, valid, registered = count("Cast Votes"), count("Valid Votes"), count("Registered Voters")
    bars = re.findall(r'<p>((?:(?!</p>).)*?)<span>([\d,]+)</span></p>\s*<div class="progress">.*?showpct">\s*([\d.]+)%', page, re.S)
    votes = []
    if "Vote Share by Candidate" in page:
        for name, n, shown in bars:
            n = int(n.replace(",", ""))
            # Some pages divide by registered voters, so work the share out from valid votes when they are given.
            votes.append((text(name), n, round(100 * n / valid, 2) if valid else float(shown)))
        # The printed share should match one of the totals. If none fits, a vote count was mistyped at the source.
        shown, bases = [float(b[2]) for b in bars], [b for b in (valid, cast, registered) if b]
        agrees = not bases or not votes or any(abs(100 * votes[0][1] / b - shown[0]) <= 0.3 for b in bases)
        votes.sort(key=lambda v: -v[1])
        if valid and sum(v[1] for v in votes) > valid * 1.001:
            raise ValueError(f"ElectionGuide {number}: candidates have more votes than were valid")
    notes = re.search(r"Results source:(.*?)</section>", page, re.S)
    link = re.search(r'href="(https?://[^"]+)"[^>]*>(.*?)</a>', notes[1], re.S) if notes else None
    return dict(id=number, cast=cast, registered=registered, votes=votes, agrees=not votes or agrees,
                official=[text(link[2]), html.unescape(link[1])] if link else None)


# ---------------------------------------------------------------- V-Dem
def vdem_rows():
    import pyreadr
    path, _ = download("vdem", VDEM)
    frame = next(iter(pyreadr.read_r(str(path)).values()))
    keep = ["country_text_id", "year", "v2eltype_6", "v2eltype_7", "v2elvotlrg", "v2elvotsml", "v2eltrnout"]
    frame = frame[frame["country_text_id"].isin(PLACES) & (frame["year"] >= SINCE)][keep]
    rows = {}
    for r in frame.to_dict("records"):
        rows[r["country_text_id"], int(r["year"])] = {k: None if isinstance(v, float) and math.isnan(v) else v for k, v in r.items()}
    return rows


# ---------------------------------------------------------------- one country
def president(iso, elections, results, vdem, notes):
    held = [e for e in elections if e[1] == "Held" and "Presiden" in e[3] and day(e[0]) <= TODAY]
    if not held:
        return None
    last = held[0]
    first = held[1] if len(held) > 1 and (day(last[0]) - day(held[1][0])).days <= 120 else last
    out = dict(date=last[0], runoff=first is not last, names=None, votes=None, shares=None, first=None, source=None,
               id=last[2], official=None)
    final, opening = results[last[2]], results[first[2]]
    if iso in HOLD_GUIDE and HOLD_GUIDE[iso][0] == int(last[0][:4]):
        notes.append(["president", *HOLD_GUIDE[iso][1:]])
        return dict(out, names=[v[0] for v in final["votes"][:2]])
    if not final["agrees"]:
        notes.append(["votes", "ElectionGuide's vote count does not match its own percentage", None])
        out["names"] = [v[0] for v in final["votes"][:2]]
    elif len(final["votes"]) > 1:
        top = final["votes"][:2]
        start = {name: share for name, _, share in opening["votes"]}
        out.update(source="electionguide", names=[v[0] for v in top], votes=[v[1] for v in top], shares=[v[2] for v in top],
                   first=[start.get(v[0]) for v in top], official=final["official"])
        return out
    base = vdem.get((iso, int(first[0][:4])))
    if base and base["v2eltype_6"] == 1 and base["v2elvotlrg"] is not None:
        if iso in HOLD and HOLD[iso][0] == int(last[0][:4]):
            notes.append(["president", *HOLD[iso][1:]])
        else:
            out.update(source="vdem", first=[round(base["v2elvotlrg"], 2), round(base["v2elvotsml"], 2)])
    return out


def parliament(iso, elections, ipu, parties, notes):
    held = [e for e in elections if e[1] == "Held" and not NOT_LOWER.search(e[3]) and day(e[0]) <= TODAY]
    if not held:
        return None, None
    last = held[0]
    out = dict(date=last[0], party=None, seats=None, total=None, source=None, id=None)
    # IPU also lists appointed assemblies, so use its record only when ElectionGuide has an election at that time.
    match = [(abs((day(last[0]) - when(e)).days), e) for e in ipu]
    match = min((m for m in match if m[0] <= 60), key=lambda m: m[0], default=None)
    if not match:
        return out, None
    e = match[1]
    value = {k: v.get("value") if isinstance(v, dict) else v for k, v in e["attributes"].items()}
    out.update(id=e["id"], total=value.get("number_of_seats_at_stake"))
    seats = sorted(((int(p["total_number_of_seats"]), p["party"]) for p in value.get("seats_per_parties") or []
                    if p.get("total_number_of_seats") not in (None, "")), reverse=True)
    if seats and out["total"]:
        if sum(s[0] for s in seats) > out["total"]:
            notes.append(["parliament", f"IPU lists more seats won than the {out['total']} at stake", f"https://data.ipu.org/election-summary/HTML/{e['id']}"])
        else:
            out.update(seats=seats[0][0], party=parties[seats[0][1]], source="ipu_parline")
    return out, value


def when(e):
    return day(IPU_DATES.get(e["id"]) or f"{e['id'][-8:-4]}-{e['id'][-4:-2]}-{e['id'][-2:]}")


def turnout(iso, elections, results, chamber, ipu_value, vdem, notes):
    held = [e for e in elections if e[1] == "Held" and day(e[0]) <= TODAY and ("Presiden" in e[3] or not NOT_LOWER.search(e[3]))]
    if not held:
        return None
    date = held[0][0]
    same = sorted((e for e in held if e[0] == date), key=lambda e: "Presiden" not in e[3])
    out = dict(date=date, value=None, cast=None, registered=None, source=None)
    year = int(date[:4])
    if iso in HOLD_GUIDE and HOLD_GUIDE[iso][0] == year:
        return out
    if iso in HOLD_TURNOUT and HOLD_TURNOUT[iso][0] == year:
        notes.append(["turnout", *HOLD_TURNOUT[iso][1:]])
        return out
    options = [("electionguide", results[e[2]]["cast"], results[e[2]]["registered"]) for e in same]
    if ipu_value and chamber["date"] == date:
        options.append(("ipu_parline", ipu_value.get("number_of_voters"), ipu_value.get("number_registered_electors")))
    for source, cast, registered in options:
        if not cast or not registered:
            continue
        if cast > registered:
            raise ValueError((iso, "more votes than registered voters"))
        if cast % 10000 == 0 and registered % 10000 == 0:
            notes.append(["turnout", "The votes and the register are both round numbers, so they look like estimates", None])
            return out
        out.update(value=round(100 * cast / registered, 2), cast=cast, registered=registered, source=source)
        return out
    row = vdem.get((iso, year))
    if row and row["v2eltrnout"] is not None and len({e[0] for e in held if e[0][:4] == date[:4]}) == 1:
        before = max((y for (i, y), r in vdem.items() if i == iso and y < year and r["v2eltrnout"] is not None), default=None)
        if "Presiden" in same[0][3] and row["v2elvotlrg"] is None and row["v2eltype_7"] != 1:
            notes.append(["turnout", "V-Dem has a turnout but no declared result", None])
        elif iso in HOLD and HOLD[iso][0] == year:
            pass
        elif before and vdem[iso, before]["v2eltrnout"] == row["v2eltrnout"]:
            notes.append(["turnout", f"V-Dem repeats its {before} figure", None])
        else:
            out.update(value=round(row["v2eltrnout"], 2), source="vdem")
    return out


def main():
    codes = sorted(c["iso"] for c in json.loads((DATA / "meta.json").read_text())["countries"])
    if codes != sorted(PLACES):
        raise ValueError("PLACES does not match the atlas roster")
    vdem = vdem_rows()
    with ThreadPoolExecutor(2) as pool:
        lists = dict(zip(codes, pool.map(lambda iso: guide_list(PLACES[iso][0]), codes)))
        need = set()
        for rows in lists.values():
            held = [e for e in rows if e[1] == "Held" and day(e[0]) <= TODAY]
            need |= {e[2] for e in [x for x in held if "Presiden" in x[3]][:2] + [x for x in held if x[0] == held[0][0] or not NOT_LOWER.search(x[3])][:3]}
        need = sorted(need)
        results = dict(zip(need, pool.map(guide_result, need)))

        def ipu_list(iso):
            code = PLACES[iso][1]
            url = f"{IPU}/elections?filters%5B%5D=election_code:contains:{code}-LC01-&page%5Bsize%5D=100"
            return [e for e in json.loads(download("ipu_parline", url)[1])["data"] if e["id"].startswith(code + "-LC01-")]
        ipu = dict(zip(codes, pool.map(ipu_list, codes)))
        first = json.loads(download("ipu_parline", f"{IPU}/political_parties?page%5Bsize%5D=1000&page%5Bnumber%5D=1")[1])
        rest = pool.map(lambda n: json.loads(download("ipu_parline", f"{IPU}/political_parties?page%5Bsize%5D=1000&page%5Bnumber%5D={n}")[1]),
                        range(2, math.ceil(first["meta"]["total"] / first["meta"]["row_count"]) + 1))
        parties = {p["political_party_code"]: p["party_name"]["en"].strip() for page in [first, *rest] for p in page["data"]}

    countries, held_back = {}, {}
    for iso in codes:
        notes = []
        chamber, ipu_value = parliament(iso, lists[iso], ipu[iso], parties, notes)
        due = [e for e in lists[iso] if e[1] in ("Confirmed", "Date not confirmed") and day(e[0]) <= TODAY]
        countries[iso] = dict(president=president(iso, lists[iso], results, vdem, notes), parliament=chamber,
                              turnout=turnout(iso, lists[iso], results, chamber or {"date": None}, ipu_value, vdem, notes),
                              due=due[-1][0] if due else None)
        if notes:
            held_back[iso] = notes

    print("Compare with V-Dem (first-round winner share, more than 0.5 points apart):")
    for iso, c in countries.items():
        p = c["president"]
        v = p and vdem.get((iso, int(p["date"][:4])))
        if p and p["source"] == "electionguide" and v and v["v2elvotlrg"] is not None and p["first"][0] is not None and abs(p["first"][0] - v["v2elvotlrg"]) > 0.5:
            print(" ", iso, p["date"], "ElectionGuide", p["first"][0], "V-Dem", round(v["v2elvotlrg"], 2))
    for iso, c in countries.items():
        print(iso, json.dumps(c, ensure_ascii=False))
    print("Held back:", json.dumps(held_back, ensure_ascii=False, indent=1))

    def entry(key, name, publisher, url, licence, used, notes):
        n = sum(1 for c in countries.values() for part in ("president", "parliament", "turnout") if c[part] and c[part]["source"] == key)
        digest = hashlib.sha256(json.dumps(sorted(DIGESTS[key].items())).encode()).hexdigest()
        return dict(id=key, name=name, publisher=publisher, kind="international", url=url, used_for=used, license=licence,
                    retrieved=TODAY.isoformat(), n_records=n, sha256=digest, notes=notes + " Digest covers every page read.")
    entries = [
        entry("electionguide", "ElectionGuide: national election results", "International Foundation for Electoral Systems (IFES)", GUIDE + "/",
              "Free for non-commercial use with attribution to IFES ElectionGuide", "Elections: presidents, votes and turnout",
              "IFES takes results from election authorities and other official sources. Shares recalculated by the atlas from votes and valid votes, and turnout from votes cast and registered voters."),
        entry("ipu_parline", "Parline: elections to lower and single chambers", "Inter-Parliamentary Union", "https://data.ipu.org/",
              "CC BY-NC-SA 4.0", "Elections: parliament seats, and turnout where ElectionGuide has none",
              "Seats at stake can include reserved and co-opted seats."),
        entry("vdem", "V-Dem Country-Year dataset v16", "Varieties of Democracy (V-Dem) Institute, University of Gothenburg",
              "https://github.com/vdeminstitute/vdemdata", "CC BY-SA 4.0", "Elections: first-round shares and turnout where ElectionGuide has none",
              "A compilation that can hold provisional results. Ends in 2025."),
    ]
    (DATA / "elections.json").write_text(json.dumps(
        dict(sources=[e["id"] for e in entries], since=SINCE, checked=TODAY.isoformat(), held_back=held_back, countries=countries),
        ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf8")
    ledger = [s for s in json.loads((DATA / "sources.json").read_text()) if s["id"] not in {e["id"] for e in entries}]
    (DATA / "sources.json").write_text(json.dumps(ledger + entries, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
