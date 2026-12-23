#!/usr/bin/env python3
"""Ubuntu Atlas update crew.

Scouts fetch newer figures from official sources, the verifier decides what may
change, and the publisher writes data/live.json, which the page lays over the
published build. No language model touches a number here.

    python3 agents/update.py            # run the crew and write data/live.json
    python3 agents/update.py --dry-run  # run it, write nothing
"""
import csv, hashlib, io, json, math, statistics, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

# key in countries.json: (World Bank code, lowest and highest believable value,
#                         largest believable change between two readings)
# A change is relative (0.5 = 50%) unless written as ("pts", n) percentage points.
WDI = {
    "gdp_usd": ("NY.GDP.MKTP.CD", 1e8, 2e12, .5), "gdp_pc": ("NY.GDP.PCAP.CD", 100, 60000, .5),
    "gdp_pc_ppp": ("NY.GDP.PCAP.PP.CD", 300, 90000, .5), "growth": ("NY.GDP.MKTP.KD.ZG", -60, 90, ("pts", 15)),
    "inflation": ("FP.CPI.TOTL.ZG", -20, 700, ("pts", 40)), "urban_pct": ("SP.URB.TOTL.IN.ZS", 0, 100, ("pts", 5)),
    "elec_access": ("EG.ELC.ACCS.ZS", 0, 100, ("pts", 15)), "internet": ("IT.NET.USER.ZS", 0, 100, ("pts", 20)),
    "mobile_subs": ("IT.CEL.SETS.P2", 0, 250, ("pts", 35)), "tertiary_enrol": ("SE.TER.ENRR", 0, 120, ("pts", 12)),
    "literacy": ("SE.ADT.LITR.ZS", 0, 100, ("pts", 20)), "life_exp": ("SP.DYN.LE00.IN", 35, 90, ("pts", 5)),
    "fertility": ("SP.DYN.TFRT.IN", 1, 8, ("pts", .7)), "pop_0_14": ("SP.POP.0014.TO.ZS", 10, 55, ("pts", 3)),
    "agri_gdp": ("NV.AGR.TOTL.ZS", 0, 80, ("pts", 15)), "manuf_gdp": ("NV.IND.MANF.ZS", 0, 60, ("pts", 10)),
    "industry_gdp": ("NV.IND.TOTL.ZS", 0, 90, ("pts", 15)), "emp_agri": ("SL.AGR.EMPL.ZS", 0, 100, ("pts", 10)),
    "emp_ind": ("SL.IND.EMPL.ZS", 0, 100, ("pts", 10)), "emp_srv": ("SL.SRV.EMPL.ZS", 0, 100, ("pts", 10)),
    "resource_rents": ("NY.GDP.TOTL.RT.ZS", 0, 90, ("pts", 20)), "remit_gdp": ("BX.TRF.PWKR.DT.GD.ZS", 0, 60, ("pts", 10)),
    "remit_usd": ("BX.TRF.PWKR.CD.DT", 0, 1e11, 1.0), "fdi_gdp": ("BX.KLT.DINV.WD.GD.ZS", -60, 120, ("pts", 25)),
    "mil_gdp": ("MS.MIL.XPND.GD.ZS", 0, 40, ("pts", 5)), "armed_forces": ("MS.MIL.TOTL.P1", 0, 2e6, .8),
    "rnd_gdp": ("GB.XPD.RSDV.GD.ZS", 0, 5, ("pts", .8)), "poverty": ("SI.POV.DDAY", 0, 100, ("pts", 25)),
    "gini": ("SI.POV.GINI", 20, 70, ("pts", 12)), "forest_pct": ("AG.LND.FRST.ZS", 0, 100, ("pts", 5)),
    "arable_pct": ("AG.LND.ARBL.ZS", 0, 80, ("pts", 8)), "renew_share": ("EG.FEC.RNEW.ZS", 0, 100, ("pts", 15)),
    "water_basic": ("SH.H2O.BASW.ZS", 0, 100, ("pts", 12)), "tourists": ("ST.INT.ARVL", 0, 1e8, 3.0),
    "primary_completion": ("SE.PRM.CMPT.ZS", 0, 140, ("pts", 25)), "unemployment": ("SL.UEM.TOTL.ZS", 0, 60, ("pts", 10)),
    "debt_gdp": ("GC.DOD.TOTL.GD.ZS", 0, 500, ("pts", 40)), "hiv_prev": ("SH.DYN.AIDS.ZS", 0, 40, ("pts", 4)),
    "tb_inc": ("SH.TBS.INCD", 0, 1500, .6), "u5_mort": ("SH.DYN.MORT", 1, 250, ("pts", 30)),
    "malaria_inc": ("SH.MLR.INCD.P3", 0, 800, 1.5),
}
# Left alone on purpose: population calibrates every hexagon, so a new count needs a full rebuild.


CACHE = Path(__file__).resolve().parent / ".cache"      # today's answers, so a rerun only fetches what is missing


def get(url, tries=2, wait=20):
    CACHE.mkdir(exist_ok=True)
    kept = CACHE / f"{date.today()}-{hashlib.sha256(url.encode()).hexdigest()[:20]}"
    if kept.exists():
        return kept.read_bytes()
    req = urllib.request.Request(url, headers={"User-Agent": "ubuntu-atlas-updater/1.0"})
    for k in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=wait) as r:
                body = r.read()
            if body.lstrip()[:1] == b"<":
                raise ValueError("an error page, not data")
            kept.write_bytes(body)
            return body
        except Exception as e:
            if k == tries - 1 or getattr(e, "code", 0) in (401, 403, 404):
                raise
            time.sleep(2)


# ---------------------------------------------------------------- scouts
def stats_scout(bb):
    """World Development Indicators, every country, last twelve years."""
    found, names, failed, stamp, down = {}, {}, [], "", []

    def pull(key):
        if len(down) >= 6:          # the service is out: stop asking
            raise ConnectionError("service down")
        try:
            return json.loads(get("https://api.worldbank.org/v2/country/all/indicator/"
                                  f"{WDI[key][0]}?format=json&mrv=12&per_page=6000"))
        except Exception:
            down.append(key)
            raise

    with ThreadPoolExecutor(3) as pool:
        jobs = {key: pool.submit(pull, key) for key in WDI}
    for key, job in jobs.items():
        try:
            head, rows = job.result()
        except Exception as e:
            failed.append(f"{key}: {type(e).__name__}")
            continue
        stamp = max(stamp, head.get("lastupdated", ""))
        names[key] = rows[0]["indicator"]["value"] if rows else WDI[key][0]
        series = {}
        for r in rows or []:
            if r["countryiso3code"] in bb["civs"] and r["value"] is not None:
                series.setdefault(r["countryiso3code"], {})[int(r["date"])] = float(r["value"])
        found[key] = series
    if not found:
        raise ConnectionError("World Bank did not answer; run again later")
    bb["wdi"], bb["wdi_names"] = found, names
    return {"fetched": sum(len(s) for s in found.values()), "source_date": stamp, "failed": failed}


def epidemic_scout(bb):
    """Mpox running totals and annual cholera cases (WHO, via Our World in Data)."""
    mpox, cholera = {}, {}
    text = get("https://catalog.ourworldindata.org/explorers/who/latest/monkeypox/monkeypox.csv").decode()
    for r in csv.DictReader(io.StringIO(text)):
        iso = r["iso_code"]
        if iso in bb["civs"] and r["total_cases"] and r["date"] > mpox.get(iso, ("",))[0]:
            mpox[iso] = (r["date"], int(float(r["total_cases"])))
    text = get("https://ourworldindata.org/grapher/number-reported-cases-of-cholera.csv").decode()
    for r in csv.DictReader(io.StringIO(text)):
        v = r.get("Reported cholera cases")
        if r["Code"] in bb["civs"] and v:
            cholera.setdefault(r["Code"], {})[int(r["Year"])] = int(float(v))
    bb["mpox"], bb["cholera"] = mpox, cholera
    return {"fetched": len(mpox) + len(cholera), "source_date": max((d for d, _ in mpox.values()), default=""), "failed": []}


def quake_scout(bb):
    """Earthquakes of magnitude 4.5 or more on the map since the build (USGS)."""
    js = json.loads(get("https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=4.5"
                        f"&starttime={bb['built']}&minlatitude=-36&maxlatitude=38&minlongitude=-26&maxlongitude=58"))
    out = []
    for f in js["features"]:
        lon, lat = f["geometry"]["coordinates"][:2]
        x, y = laea(lon, lat)
        h = bb["hex_at"](x, y)
        if h is None:
            continue
        p = f["properties"]
        out.append({"mag": p["mag"], "place": p["place"], "time": datetime.fromtimestamp(p["time"] / 1000, timezone.utc).strftime("%Y-%m-%d"),
                    "x": round(x, 1), "y": round(y, 1), "h": h, "url": p["url"], "reviewed": p["status"] == "reviewed"})
    bb["quakes"] = out
    return {"fetched": len(js["features"]), "source_date": date.today().isoformat(), "failed": []}


# ---------------------------------------------------------------- verifier
def verifier(bb):
    """Accept, hold or refuse every reading. A reading it cannot vouch for never reaches the map."""
    ok, held, refused, same = {}, [], [], 0
    for key, series in bb.get("wdi", {}).items():
        code, lo, hi, jump = WDI[key]
        pairs = [(c[key], series[i][c["years"][key]]) for i, c in bb["civs"].items()
                 if num(c.get(key)) and c.get("years", {}).get(key) in series.get(i, {})]
        # Is this the same indicator the build used? For the same year most countries must agree.
        drift = statistics.median(abs(a - b) / max(abs(a), 1e-6) for a, b in pairs) if pairs else 9
        if len(pairs) < 5 or drift > .03:
            refused.append({"key": key, "why": f"does not match the published series (median gap {drift:.0%} over {len(pairs)} countries)"})
            continue
        for iso, by_year in series.items():
            c = bb["civs"][iso]
            year = max(by_year)
            new, old, old_year = by_year[year], c.get(key), c.get("years", {}).get(key)
            row = {"iso": iso, "key": key, "old": old, "old_year": old_year, "new": new, "year": year}
            if old_year and year < old_year:
                refused.append({**row, "why": "older than what the map already shows"})
            elif not num(old) and year < date.today().year - 10:
                refused.append({**row, "why": "too old to fill a gap with"})
            elif not lo <= new <= hi:
                refused.append({**row, "why": f"outside the believable range {lo:g} to {hi:g}"})
            elif num(old) and year == old_year and abs(new - old) <= .005 * max(abs(old), .1):
                same += 1
            elif num(old) and too_far(old, new, jump):
                held.append({**row, "why": "changed too much to accept without a person looking"})
            else:
                ok.setdefault(iso, {})[key] = [new, year, old if num(old) else None, old_year, "wdi"]
    for iso, (day, cases) in bb.get("mpox", {}).items():
        was = bb["civs"][iso].get("mpox") or {}
        row = {"iso": iso, "key": "mpox_cases", "old": was.get("cases"), "old_year": was.get("through"), "new": cases, "year": day}
        if was.get("through") and day <= was["through"]:
            if day < was["through"]:
                refused.append({**row, "why": "older than what the map already shows"})
            else:
                same += 1
        elif was.get("cases") and cases < was["cases"]:
            refused.append({**row, "why": "a running total cannot fall"})
        else:
            ok.setdefault(iso, {})["mpox_cases"] = [cases, day, was.get("cases"), was.get("through"), "mpox"]
    for iso, by_year in bb.get("cholera", {}).items():
        c = bb["civs"][iso]
        total, old = sum(v for y, v in by_year.items() if 2020 <= y <= 2024), c.get("cholera_2020_24")
        if not c.get("cholera"):
            continue
        if total == old:
            same += 1
        elif total < (old or 0) * .8 or total > (old or 0) * 2 + 500:
            held.append({"iso": iso, "key": "cholera_2020_24", "old": old, "old_year": "2020–24", "new": total, "year": "2020–24",
                         "why": "changed too much to accept without a person looking"})
        else:
            ok.setdefault(iso, {})["cholera_2020_24"] = [total, "2020–24", old, "2020–24", "cholera"]
    bb["ok"], bb["held"], bb["refused"], bb["same"] = ok, held, refused, same
    bb["quakes_ok"] = [q for q in bb.get("quakes", []) if q["reviewed"]]
    return {"accepted": sum(len(v) for v in ok.values()), "held": len(held), "refused": len(refused), "unchanged": same,
            "quakes": len(bb["quakes_ok"])}


def num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def too_far(old, new, jump):
    if isinstance(jump, tuple):
        return abs(new - old) > jump[1]
    return abs(new - old) > jump * max(abs(old), 1e-9)


# ---------------------------------------------------------------- publisher
def publisher(bb):
    """Write the overlay. The build files stay as they are, so any update can be undone."""
    out = {"updated": date.today().isoformat(), "build": bb["built"], "values": bb["ok"], "quakes": bb["quakes_ok"],
           "held": bb["held"], "refused": bb["refused"], "unchanged": bb["same"], "names": bb.get("wdi_names", {}),
           "crew": bb["log"]}
    bb["out"] = out
    if not bb["dry"]:
        tmp = DATA / "live.json.part"
        tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
        tmp.replace(DATA / "live.json")
    return {"wrote": "nothing (dry run)" if bb["dry"] else "data/live.json"}


CREW = [("stats-scout", stats_scout, [], ["wdi"]), ("epidemic-scout", epidemic_scout, [], ["mpox", "cholera"]),
        ("quake-scout", quake_scout, [], ["quakes"]), ("verifier", verifier, ["wdi"], ["ok"]), ("publisher", publisher, ["ok"], ["out"])]


# ---------------------------------------------------------------- map maths
def laea(lon, lat, lat0=5.0, lon0=20.0):
    """Lambert azimuthal equal-area on WGS84, in km: the projection of the hex grid."""
    a, e2 = 6378.137, 0.00669437999014
    e = math.sqrt(e2)
    q = lambda p: (1 - e2) * (math.sin(p) / (1 - e2 * math.sin(p) ** 2) - math.log((1 - e * math.sin(p)) / (1 + e * math.sin(p))) / (2 * e))
    p0, p, dl, qp = math.radians(lat0), math.radians(lat), math.radians(lon - lon0), q(math.pi / 2)
    b0, b, rq = math.asin(q(p0) / qp), math.asin(q(p) / qp), a * math.sqrt(qp / 2)
    d = a * math.cos(p0) / math.sqrt(1 - e2 * math.sin(p0) ** 2) / (rq * math.cos(b0))
    k = rq * math.sqrt(2 / (1 + math.sin(b0) * math.sin(b) + math.cos(b0) * math.cos(b) * math.cos(dl)))
    return k * d * math.cos(b) * math.sin(dl), k / d * (math.cos(b0) * math.sin(b) - math.sin(b0) * math.cos(b) * math.cos(dl))


def hex_finder(hexes, size):
    index = {(a, b): i for i, (a, b) in enumerate(zip(hexes["q"], hexes["r"]))}

    def at(x, y):
        r = y / (size * math.sqrt(3) / 2)
        q = x / size - r / 2
        s = -q - r
        rq, rr, rs = round(q), round(r), round(s)
        dq, dr, ds = abs(rq - q), abs(rr - r), abs(rs - s)
        if dq > dr and dq > ds:
            rq = -rr - rs
        elif dr > ds:
            rr = -rq - rs
        return index.get((rq, rr))
    return at


# ---------------------------------------------------------------- orchestrator
def run(dry=False, crew=CREW, say=print):
    """Run each agent once what it needs is on the blackboard. One failed scout never stops the rest."""
    read = lambda f: json.loads((DATA / f).read_text())
    meta = read("meta.json")
    bb = {"civs": {c["iso"]: c for c in read("countries.json")}, "built": meta["built"], "dry": dry, "log": [],
          "hex_at": hex_finder(read("hexes.json"), meta["spacing_km"])}
    todo = list(crew)
    while todo:
        ready = next((a for a in todo if all(n in bb for n in a[2])), None)
        if not ready:
            say("stopped: nothing can supply " + ", ".join(a[0] for a in todo))
            return None
        todo.remove(ready)
        name, work, _, makes = ready
        t0 = time.time()
        entry = {"agent": name, "job": (work.__doc__ or "").strip().split("\n")[0]}
        bb["log"].append(entry)
        try:
            entry["result"] = work(bb)
        except Exception as e:
            entry["error"] = f"{type(e).__name__}: {e}"[:200]
        entry["seconds"] = round(time.time() - t0, 1)
        say(f"{name:15} {entry['seconds']:6}s  {entry.get('error') or entry['result']}")
    return bb.get("out")


if __name__ == "__main__":
    sys.exit(0 if run("--dry-run" in sys.argv) else 1)
