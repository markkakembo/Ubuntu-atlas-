"""Latest national election results per country. Run from the repo root: python3 scripts/data/elections.py

Presidents and turnout: IFES ElectionGuide. Parliament seats: IPU Parline. Where ElectionGuide has no
result, or not the final one, the figures are read from the document that the country's election
commission or constitutional court published (AUTHORITIES). Failing that, V-Dem's first-round shares
are used and labelled. Needs pdftotext and pdftoppm (poppler), and pip install pyreadr pandas
rapidocr-onnxruntime: V-Dem publishes for R, and Mozambique's ruling is a scan. Writes
data/elections.json and its records in data/sources.json. Review the printed summary, then accept the
files with `npm run hash`.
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
import unicodedata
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
    "COD": (2023, "V-Dem has the provisional result. The Constitutional Court's final figure differs",
            "https://acp.cd/nation/rdc-felix-tshisekedi-proclame-officiellement-president-de-la-republique-7347/"),
    "CAF": (2025, "V-Dem has the provisional result. The final figure differs", "https://africa24tv.com/?p=183461"),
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


# ---------------------------------------------------------------- documents of election commissions and courts
def number(s):
    return int(re.sub(r"\D", "", s))


def plain(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)).upper()


def words_of(path, *options):
    # Some of these files have damaged font streams, which poppler reports and skips.
    out = subprocess.run(["pdftotext", *options, str(path), "-"], check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return out.stdout.decode("utf8")


def one(pattern, doc):
    found = {tuple(m) if isinstance(m, tuple) else m for m in re.findall(pattern, doc)}
    if len(found) != 1:
        raise ValueError(f"Expected one value for {pattern!r}, found {sorted(found)}")
    return number(found.pop())


def read_ben(paths):
    doc = re.sub(r"\s+", " ", words_of(paths[0]))
    if "élection présidentielle du 12 avril 2026" not in doc or "finitive" not in words_of(paths[1]):
        raise ValueError("BEN: not the expected rulings")
    votes = re.findall(r"- ?duo (.+?) ?/.+?: ([\d ]+) voix, soit ([\d, ]+)%", doc)
    return dict(registered=one(r"total d[’']inscrits est de ([\d ]+\d)", doc), cast=one(r"total de votants de ([\d ]+\d)", doc),
                valid=one(r"exprimés étant de ([\d ]+) voix", doc), votes=votes)


def read_civ(paths):
    doc = re.sub(r"\s+", " ", words_of(paths[0], "-layout"))
    # The ruling repeats the commission's provisional figures first, then gives the final ones.
    doc = doc[doc.index("proclamer le résultat définitif de l’élection du Président de la République du 25 octobre 2025"):]
    votes = re.findall(r"− (?:Monsieur|Madame) (.+?) : ([\d ]+) voix, soit ([\d,]+) %", doc)
    return dict(registered=one(r"inscrits : ([\d ]+\d)", doc), cast=one(r"votants : ([\d ]+\d)", doc),
                valid=one(r"exprimés : ([\d ]+\d)", doc), blank=one(r"blancs : ([\d ]+\d)", doc), votes=votes)


def read_cog(paths):
    doc = re.sub(r"\s+", " ", words_of(paths[0]))
    doc = doc[doc.index("Article 7 - Les résultats définitifs"):]
    if "scrutin des 12 et 15 mars 2026" not in doc[:200]:
        raise ValueError("COG: not the March 2026 election")
    votes = [(f"{given} {family}", n, share) for family, given, n, share in
             re.findall(r"\d\. ([^\d()]+?) \(([^)]+)\) : ([\d ]+) voix, soit ([\d,]+)%", doc)]
    return dict(registered=one(r"inscrits : ([\d ]+\d)", doc), cast=one(r"Votants : ([\d ]+\d)", doc),
                valid=one(r"exprimés : ([\d ]+\d)", doc), votes=votes)


def read_cpv(paths):
    if "realizada no dia 15 de novembro de 2026" not in re.sub(r"\s+", " ", words_of(paths[0])):
        raise ValueError("CPV: not the November 2026 election")
    page = words_of(paths[0], "-layout")
    page = next(p for p in page.split("\f") if "TOTAL GERAL" in p)
    lines = [line for line in page.split("\n") if line.strip()]
    at = next(i for i, line in enumerate(lines) if "TOTAL GERAL" in line)
    shares = list(re.finditer(r"[\d,]+%", lines[at + 1]))
    counts = re.split(r"\s{2,}", lines[at - 1].strip())
    # Each name is stacked over three lines above its column, so give every word to the nearest column.
    start = next(i for i, line in enumerate(lines) if "CÍRCULO ELEITORAL" in line)
    end = next(i for i, line in enumerate(lines) if line.strip() == "NACIONAL")
    names = [[] for _ in shares]
    for line in lines[start + 1:end]:
        for w in re.finditer(r"\S+", line):
            middle = sum(w.span()) / 2
            if w.start() >= shares[0].start() - 14:
                names[min(range(len(shares)), key=lambda k: abs(sum(shares[k].span()) / 2 - middle))].append(w[0])
    registered, cast, _, _, _, valid = re.split(r"\s{2,}", lines[at].replace("TOTAL GERAL", "").strip())
    if len(counts) != len(shares):
        raise ValueError("CPV: table layout changed")
    return dict(registered=number(registered), cast=number(cast), valid=number(valid),
                votes=[(" ".join(n), c, m[0].rstrip("%")) for n, c, m in zip(names, counts, shares)])


def read_moz(paths):
    from rapidocr_onnxruntime import RapidOCR
    with tempfile.TemporaryDirectory() as folder:
        subprocess.check_call(["pdftoppm", "-r", "200", "-f", "32", "-l", "32", "-png", "-singlefile", str(paths[0]), folder + "/page"])
        found, _ = RapidOCR()(folder + "/page.png")
    rows = []
    for box, words, _ in sorted(found, key=lambda f: f[0][0][1]):
        if rows and box[0][1] - rows[-1][0] < 25:
            rows[-1][1].append((box[0][0], words))
        else:
            rows.append((box[0][1], [(box[0][0], words)]))
    rows = [[w for _, w in sorted(r[1])] for r in rows]
    doc = " | ".join(" ; ".join(r) for r in rows)
    if "Eleicao Presidencial de 9 de Outubro de 2024" not in doc:
        raise ValueError("MOZ: page 32 is not the presidential result")
    president = doc[doc.index("ELEICAO PRESIDENCIAL"):doc.index("ELEICOES PARA DEPUTADOS")]
    cast, stayed = one(r"Total de votantes ; ([\d ]+)", president), one(r"abstencoes ; ([\d ]+)", president)
    registered = one(r"eleitores inscritos ; ([\d ]+)", doc)
    if cast + stayed != registered:
        raise ValueError("MOZ: voters and abstentions do not add up to the register")
    # The scan loses accents. Take the spelling from ElectionGuide, which lists the same candidates.
    spelling = {plain(name): name for name, _, _ in guide_result(4328)["votes"]}
    votes = [(spelling[plain(r[0])], r[1], r[2].rstrip("%")) for r in rows if len(r) == 3 and r[2].endswith("%")]
    return dict(registered=registered, cast=cast, valid=one(r"votos validos ; ([\d ]+)", president), votes=votes)


def read_uga(paths):
    doc = words_of(paths[0], "-layout")
    # The table of contents names the table too, so take the last mention.
    table = doc[doc.rindex("Table 28: Presidential Election Results as declared on 17th January, 2026"):]
    table = table[:table.index("The declared results were then published")]
    votes = re.findall(r"^ +(\S+(?: \S+)+?) {2,}[A-Z]{2,4} {2,}([\d,]+) +([\d.]+)%", table, re.M)
    return dict(registered=one(r"turnout\s+of\s+[\d,]+\s+\(52\.50%\)\s+out\s+of\s+the\s+([\d,]+)\s+registered", doc), cast=one(r"Total Votes cast +([\d,]+)", table),
                valid=one(r"Valid Votes Cast for Candidates +([\d,]+)", table), votes=votes)


def read_zmb(paths):
    doc = words_of(paths[0], "-layout")
    if "Thursday, 13th August 2026" not in doc:
        raise ValueError("ZMB: not the August 2026 election")
    local, national = doc.split("NATIONAL SUMMARY", 1)
    total = {party: number(n) for party, n in re.findall(r"^([A-Z]+) {2,}([\d,]+) +[\d.]+%", national, re.M)}
    rejected = total.pop("REJECTED")
    # The national table names only parties. Names come from the 226 constituency tables, which must add up to it.
    rows = re.findall(r"^\s*(\S[^\n,]*), ([A-Z]+) +([\d,]+) +[\d.]+%", local, re.M)
    rows += [(name, party, n) for name, n, party in
             re.findall(r"^\s*(\S[^\n,]*),\n\s*([\d,]+) +[\d.]+% +[\d.]+%\n\s*([A-Z]+)\n", local, re.M)]
    names, added = {}, dict.fromkeys(total, 0)
    for name, party, n in rows:
        added[party] += number(n)
        names.setdefault(party, set()).add(re.sub(r"\s+", " ", name.strip()))
    if added != total or any(len(n) != 1 for n in names.values()):
        raise ValueError("ZMB: the constituencies do not add up to the national summary")
    cast = one(r"TOTAL VOTES CAST +([\d,]+)", national)
    # The document's shares count rejected papers. The atlas shows shares of valid votes everywhere.
    valid = cast - rejected
    return dict(registered=one(r"ELIGIBLE VOTERS +([\d,]+)", national), cast=cast, valid=valid,
                votes=[(names[p].copy().pop(), str(n), f"{100 * n / valid:.2f}") for p, n in total.items()])


AUTHORITIES = {
    "BEN": dict(date="2026-04-12", read=read_ben, publisher="Cour constitutionnelle du Bénin",
                title="Rulings EP 26-001 and EP 26-002: presidential election of 12 April 2026",
                page="https://courconstitutionnelle.bj/files/decisions/EP26-001_16_avril_2026.pdf",
                files=["https://courconstitutionnelle.bj/files/decisions/EP26-001_16_avril_2026.pdf",
                       "https://courconstitutionnelle.bj/files/decisions/EP26-002_23_avril_2026.pdf"],
                note="The figures are in the ruling of 16 April 2026. The ruling of 23 April declares the winner definitively elected and prints no new figures."),
    "CIV": dict(date="2025-10-25", read=read_civ, publisher="Conseil constitutionnel de Côte d'Ivoire",
                title="Decision 2025-EP-007 of 4 November 2025: final presidential result",
                page="https://www.conseil-constitutionnel.ci/sites/default/files/decision_2025-ep-007_du_04.11.2025.pdf",
                note="Votes cast for candidates and blank ballots are both counted as valid."),
    "COG": dict(date="2026-03-15", read=read_cog, publisher="Cour constitutionnelle du Congo, in the Journal officiel",
                title="Decision 003/DCC/EL/PR/26: final presidential result",
                page="https://sgg.cg/JO/2026/congo-jo-2026-5-4.pdf", note="Special edition 5-2026 of the official gazette, 31 March 2026."),
    "CPV": dict(date="2026-11-15", read=read_cpv, publisher="Comissão Nacional de Eleições de Cabo Verde",
                title="Edital 02/EleiçãoPresidencial/2026: national results table",
                page="https://cne.cv/tipo_eleicao_resultados/presidenciais/",
                files=["https://drive.google.com/uc?export=download&id=1KWi38RURKlKIdrgp9Z6BPFl8_02kzTVt"],
                note="The commission's results page links to this file. Its valid, blank and spoiled votes add up to one more than its voters."),
    "MOZ": dict(date="2024-10-09", read=read_moz, publisher="Conselho Constitucional de Moçambique",
                title="Acórdão 24/CC/2024 of 22 December 2024: final presidential result",
                page="https://cconstitucional.org.mz/wp-content/uploads/2024/12/Acordao-50-2024-Proclamacao.pdf",
                note="A scanned ruling. Page 32 is read by text recognition and accepted only because its totals and percentages agree."),
    "UGA": dict(date="2026-01-15", read=read_uga, publisher="Electoral Commission of Uganda",
                title="Report on the 2025/2026 general elections, Table 28",
                page="https://www.ec.or.ug/sites/default/files/docs/EC%20_General_Elections_Report_2025_2026.pdf",
                note="Results as declared on 17 January 2026. Table 30 of the report gives a slightly different share for some candidates."),
    "ZMB": dict(date="2026-08-13", read=read_zmb, publisher="Electoral Commission of Zambia",
                title="2026 presidential election results by constituency, public notice of 25 August 2026",
                page="https://www.elections.org.zm/wp-content/uploads/2026-Presidential-Election-Results-By-Constituency-FINAL.pdf",
                note="The document gives shares of all votes cast. The atlas divides by valid votes, as for every other country."),
}


def authority(iso):
    a = AUTHORITIES[iso]
    key = f"election_{iso.lower()}"
    DIGESTS[key] = {}
    r = a["read"]([download(key, url)[0] for url in a.get("files", [a["page"]])])
    votes = sorted(((name, number(n), float(share.replace(" ", "").replace(",", "."))) for name, n, share in r["votes"]), key=lambda v: -v[1])
    # A misread digit cannot pass all three: the candidates add up to the valid votes, each printed share fits, and the totals nest.
    if sum(v[1] for v in votes) + r.get("blank", 0) != r["valid"]:
        raise ValueError(f"{iso}: candidates' votes do not add up to the valid votes")
    if any(abs(100 * n / r["valid"] - share) > 0.011 for _, n, share in votes):
        raise ValueError(f"{iso}: a printed percentage does not fit its votes")
    if not r["valid"] <= r["cast"] <= r["registered"]:
        raise ValueError(f"{iso}: totals out of order")
    return dict(key=key, date=a["date"], registered=r["registered"], cast=r["cast"], valid=r["valid"], votes=votes, link=[a["publisher"], a["page"]])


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
def president(iso, elections, results, vdem, rulings, notes):
    held = [e for e in elections if e[1] == "Held" and "Presiden" in e[3] and day(e[0]) <= TODAY]
    if not held:
        return None
    last = held[0]
    first = held[1] if len(held) > 1 and (day(last[0]) - day(held[1][0])).days <= 120 else last
    out = dict(date=last[0], runoff=first is not last, names=None, votes=None, shares=None, first=None, source=None,
               id=last[2], official=None)
    final, opening = results[last[2]], results[first[2]]
    ruling = rulings.get(iso)
    if ruling and ruling["date"] == last[0]:
        top = ruling["votes"][:2]
        shares = [round(100 * v[1] / ruling["valid"], 2) for v in top]
        return dict(out, source=ruling["key"], names=[v[0] for v in top], votes=[v[1] for v in top], shares=shares, first=shares,
                    official=ruling["link"])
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


def turnout(iso, elections, results, chamber, ipu_value, vdem, rulings, notes):
    held = [e for e in elections if e[1] == "Held" and day(e[0]) <= TODAY and ("Presiden" in e[3] or not NOT_LOWER.search(e[3]))]
    if not held:
        return None
    date = held[0][0]
    same = sorted((e for e in held if e[0] == date), key=lambda e: "Presiden" not in e[3])
    out = dict(date=date, value=None, cast=None, registered=None, source=None)
    year = int(date[:4])
    ruling = rulings.get(iso)
    if ruling and ruling["date"] == date:
        cast, registered = ruling["cast"], ruling["registered"]
        return dict(out, value=round(100 * cast / registered, 2), cast=cast, registered=registered, source=ruling["key"])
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

    rulings = {iso: authority(iso) for iso in AUTHORITIES}
    for iso, r in rulings.items():
        if r["date"] != next(e[0] for e in lists[iso] if e[1] == "Held" and "Presiden" in e[3] and day(e[0]) <= TODAY):
            print(f"Not used: the {iso} document is for {r['date']}, and ElectionGuide lists a different latest election")
    countries, held_back = {}, {}
    for iso in codes:
        notes = []
        chamber, ipu_value = parliament(iso, lists[iso], ipu[iso], parties, notes)
        due = [e for e in lists[iso] if e[1] in ("Confirmed", "Date not confirmed") and day(e[0]) <= TODAY]
        countries[iso] = dict(president=president(iso, lists[iso], results, vdem, rulings, notes), parliament=chamber,
                              turnout=turnout(iso, lists[iso], results, chamber or {"date": None}, ipu_value, vdem, rulings, notes),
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

    def entry(key, name, publisher, url, licence, used, notes, kind="international"):
        n = sum(1 for c in countries.values() for part in ("president", "parliament", "turnout") if c[part] and c[part]["source"] == key)
        digest = hashlib.sha256(json.dumps(sorted(DIGESTS[key].items())).encode()).hexdigest()
        return dict(id=key, name=name, publisher=publisher, kind=kind, url=url, used_for=used, license=licence,
                    retrieved=TODAY.isoformat(), n_records=n, sha256=digest, notes=notes + " Digest covers every file read.")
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
    ] + [
        entry(rulings[iso]["key"], a["title"], a["publisher"], a["page"], "Official document, no licence stated",
              "Elections: president and turnout", a["note"], "african")
        for iso, a in AUTHORITIES.items()
    ]
    (DATA / "elections.json").write_text(json.dumps(
        dict(sources=[e["id"] for e in entries], since=SINCE, checked=TODAY.isoformat(), held_back=held_back, countries=countries),
        ensure_ascii=False, allow_nan=False, separators=(",", ":")), encoding="utf8")
    ledger = [s for s in json.loads((DATA / "sources.json").read_text()) if s["id"] not in {e["id"] for e in entries}]
    (DATA / "sources.json").write_text(json.dumps(ledger + entries, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    main()
