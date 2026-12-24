"""Latest national election results per country, from V-Dem. Run from the repo root.

Needs pyreadr and pandas (pip install pyreadr pandas), because V-Dem publishes the file for R.
Writes data/elections.json and the `vdem` record in data/sources.json. Review the printed
summary, then accept the files with `npm run hash`.
"""
import datetime
import hashlib
import json
import math
import subprocess
import tempfile
from pathlib import Path

DATA = Path("data")
URL = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/master/data/vdem.RData"
RELEASE = "16"
SINCE = 2010
# Checked against the official result and found to differ. Withheld, never replaced by hand.
HOLD = {
    ("CIV", 2025, "president"): "winner 91.23 leaves out blank ballots; the Constitutional Council proclaimed 89.77 "
        "(https://www.conseil-constitutionnel.ci/sites/default/files/decision_2025-ep-007_du_04.11.2025.pdf)",
    ("GHA", 2024, "turnout"): "60.88 was replaced by 63.97 in the Electoral Commission's update "
        "(https://www.graphic.com.gh/news/politics/electoral-commission-updates-2024-presidential-results-outcome-unchanged.html)",
}
LEGISLATIVE, PRESIDENTIAL = ("v2eltype_0", "v2eltype_1"), ("v2eltype_6", "v2eltype_7")


def number(row, key):
    v = row[key]
    if v is None or math.isnan(v):
        return None
    if not 0 <= v <= 100:
        raise ValueError((row["country_text_id"], row["year"], key, v))
    return round(float(v), 2)


def held(row, kinds):
    return any(row[k] == 1 for k in kinds)


def president(votes):
    """The latest presidential election. Shares belong to the first round, even if the runoff fell in the next year."""
    rounds = [r for r in votes if held(r, PRESIDENTIAL)]
    if not rounds:
        return None
    last = first = rounds[-1]
    if last["v2eltype_6"] != 1 and len(rounds) > 1 and rounds[-2]["year"] == last["year"] - 1:
        first = rounds[-2]
    win, second = number(first, "v2elvotlrg"), number(first, "v2elvotsml")
    if win is not None and second is not None and win + second > 100.5:
        raise ValueError((last["country_text_id"], "shares add to more than 100"))
    return dict(year=int(last["year"]), winner=win, second=second, runoff=last["v2eltype_7"] == 1)


def country(iso, rows):
    """rows: one dict per year, oldest first. Returns the latest elections and what was held back."""
    votes = [r for r in rows if r["year"] >= SINCE and held(r, LEGISLATIVE + PRESIDENTIAL)]
    out, notes = dict(president=president(votes), legislature=None, turnout=None), []
    for r in votes:
        if held(r, LEGISLATIVE):
            out["legislature"] = dict(year=int(r["year"]), votes=number(r, "v2ellovtlg"),
                                      seats=number(r, "v2ellostsl"))
    if votes:
        last, value = votes[-1], number(votes[-1], "v2eltrnout")
        year = int(last["year"])
        if value is not None and len(votes) > 1 and value == number(votes[-2], "v2eltrnout"):
            notes.append(f"{year} turnout: {value} repeats the {int(votes[-2]['year'])} figure")
            value = None
        if value is not None and held(last, PRESIDENTIAL) and out["president"]["winner"] is None:
            notes.append(f"{year} turnout: {value} has no presidential result beside it")
            value = None
        out["turnout"] = dict(year=year, value=value)
    for (code, year, kind), why in HOLD.items():
        if code == iso and out[kind] and out[kind]["year"] == year:
            for key in {"winner", "second", "value"} & set(out[kind]):
                out[kind][key] = None
            notes.append(f"{year} {kind}: {why}")
    return out, notes


def main():
    import pyreadr
    codes = sorted(c["iso"] for c in json.loads((DATA / "meta.json").read_text())["countries"])
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "vdem.RData"
        subprocess.check_call(["curl", "-fsSL", "--max-time", "300", "--retry", "2", "-o", str(path), URL])
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        frame = next(iter(pyreadr.read_r(str(path)).values()))
    columns = ["country_text_id", "year", *LEGISLATIVE, *PRESIDENTIAL, "v2elvotlrg", "v2elvotsml",
               "v2ellovtlg", "v2ellostsl", "v2eltrnout"]
    through = int(frame["year"].max())
    frame = frame[frame["country_text_id"].isin(codes)][columns].sort_values("year")
    results, held_back = {}, {}
    for iso in codes:
        results[iso], notes = country(iso, frame[frame["country_text_id"] == iso].to_dict("records"))
        if notes:
            held_back[iso] = notes
    for iso, r in results.items():
        print(iso, json.dumps(r))
    print("Held back:", json.dumps(held_back, indent=1))
    count = sum(r[k] is not None for r in results.values() for k in ("president", "legislature"))
    entry = dict(
        id="vdem", name=f"V-Dem Country-Year dataset v{RELEASE}: national election results",
        publisher="Varieties of Democracy (V-Dem) Institute, University of Gothenburg", kind="international",
        url="https://github.com/vdeminstitute/vdemdata",
        used_for="Elections: winner's vote share, winning margin, turnout, largest party's seats",
        license="CC BY-SA 4.0 (dataset)", retrieved=datetime.datetime.now(datetime.timezone.utc).date().isoformat(),
        n_records=count, sha256=sha,
        notes=f"Latest national election {SINCE}–{through} as compiled by V-Dem, not taken directly from each electoral commission. "
              "Vote shares are for the first or only round. Records = elections.")
    (DATA / "elections.json").write_text(json.dumps(
        dict(source="vdem", since=SINCE, through=through, held_back=held_back, countries=results),
        ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf8")
    ledger = [s for s in json.loads((DATA / "sources.json").read_text()) if s["id"] != "vdem"] + [entry]
    (DATA / "sources.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
