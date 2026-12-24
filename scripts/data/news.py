"""News outlets for each country, from the country pages of Reporters Without Borders (RSF). Run from the repo root.

An outlet is listed only if RSF names it on that country's page. The script opens every page and stops
if a name is no longer there. The labels (state, private, independent...) follow RSF's wording and are left
blank where RSF gives none. Being named is not an endorsement: RSF also names state broadcasters it criticises.

`site` is filled only after a person or agent has opened the address and seen the outlet's own current news.
Leave it None otherwise, and where the page carries hidden or casino links. News domains lapse: lasemaineafricaine.net now holds a gambling blog.

Writes data/news.json and the `rsf` record in data/sources.json. Review the diff, then run `npm run hash`.
"""
import csv
import datetime
import hashlib
import html
import io
import json
import re
import subprocess
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DATA = Path("data")
YEAR = 2026
PAGE = "https://rsf.org/en/country/"
INDEX = f"https://rsf.org/sites/default/files/import_classement/{YEAR}.csv"
SITES_CHECKED = "2026-12-24"
KINDS = {"state", "private", "independent", "exile", "un", None}
# iso: (RSF page, [(name, medium, control, site)]). Independent and private outlets first, state outlets last.
# A name written "shown|text on the page" is spelled differently by RSF.
OUTLETS = {
    "AGO": ("angola", [("Radio Ecclesia", "radio", "independent", None), ("Radio MFM", "radio", "independent", None),
                       ("O País", "newspaper", "state", None), ("TV Zimbo", "TV", "state", None)]),
    "BDI": ("burundi", [("Iwacu", "newspaper", "independent", "https://www.iwacu-burundi.org/"), ("Isanganiro", "radio and TV", "independent", None),
                        ("Bonesha FM", "radio", "independent", None), ("RTNB", "radio and TV", "state", None)]),
    "BEN": ("benin", [("La Nouvelle Tribune", "newspaper", "private", "https://lanouvelletribune.info/"), ("Le Matinal", "newspaper", "private", "https://lematinal.bj/"),
                      ("Fraternité", "newspaper", "private", None), ("La Nation", "newspaper", "state", "https://lanation.bj/"), ("SRTB", "radio and TV", "state", None)]),
    "BFA": ("burkina-faso", [("LeFaso.net|faso.net", "website", None, "https://lefaso.net/"), ("Burkina 24", "website", None, "https://burkina24.com/"),
                             ("Omega FM", "radio", None, None), ("Sidwaya", "newspaper", None, "https://www.sidwaya.info/")]),
    "BWA": ("botswana", [("The Botswana Gazette|Botswana Gazette", "newspaper", None, "https://www.thegazette.news/"), ("The Voice", "newspaper", None, "https://thevoicebw.com/")]),
    "CAF": ("central-african-republic", [("Radio Ndeke Luka", "radio", None, "https://www.radiondekeluka.org/")]),
    "CIV": ("ivory-coast", [("L'Eléphant déchaîné|L'Eléphant dechaîné", "newspaper", None, None), ("RTI", "radio and TV", "state", None)]),
    "CMR": ("cameroon", [("Le Messager", "newspaper", "private", None), ("Le Jour", "newspaper", "private", None), ("Equinoxe", "radio and TV", "private", None),
                         ("Cameroon Tribune", "newspaper", "state", "https://www.cameroon-tribune.cm/"), ("CRTV", "radio and TV", "state", "https://www.crtv.cm/")]),
    "COD": ("democratic-republic-congo", [("Radio Okapi", "radio", "un", "https://www.radiookapi.net/"), ("Actualité.cd", "website", None, "https://actualite.cd/"),
                                          ("7sur7.cd", "website", None, None), ("Top Congo", "radio", None, None), ("RTNC", "radio and TV", "state", None)]),
    "COG": ("congo-brazzaville", [("La Semaine Africaine", "newspaper", None, None), ("Les Dépêches de Brazzaville", "newspaper", None, "https://www.adiac-congo.com/"), ("Radio Mucodec", "radio", "private", None)]),
    "COM": ("comoros", [("La Gazette des Comores", "newspaper", "private", None), ("Al Watwan", "newspaper", "state", "https://alwatwan.net/"), ("ORTC", "radio and TV", "state", None)]),
    "CPV": ("cabo-verde", [("Infopress", "news agency", "state", None), ("Televisão de Cabo Verde", "TV", "state", None), ("Radio de Cabo Verde", "radio", "state", None)]),
    "DJI": ("djibouti", [("La Voix de Djibouti", "radio", "exile", "https://lavoixdedjibouti.info/"), ("La Nation", "newspaper", "state", "https://www.lanation.dj/"), ("RTD", "radio and TV", "state", None)]),
    "DZA": ("algeria", [("El Watan", "newspaper", None, None), ("TSA", "website", None, "https://www.tsa-algerie.com/"), ("Interlignes", "website", None, None),
                        ("Echorouk TV", "TV", "private", None)]),
    "EGY": ("egypt", [("Al-Ahram", "newspaper", "state", "https://english.ahram.org.eg/"), ("Al-Akhbar", "newspaper", "state", None), ("Al-Gomhuriya", "newspaper", "state", None)]),
    "ERI": ("eritrea", [("Radio Erena", "radio", "exile", None), ("Eri TV", "TV", "state", None)]),
    "ETH": ("ethiopia", [("The Reporter", "newspaper", "independent", "https://www.thereporterethiopia.com/"), ("Sheger FM", "radio", None, None), ("Kana", "TV", "private", None), ("EBS", "TV", "private", None)]),
    "GAB": ("gabon", [("Gabonreview", "website", None, "https://www.gabonreview.com/"), ("Gabon Media Time", "website", None, "https://gabonmediatime.com/"),
                      ("Gabonactu", "website", None, None), ("L'Union", "newspaper", None, None), ("Gabon 24", "TV", "state", None)]),
    "GHA": ("ghana", [("Myjoyonline", "website", "private", "https://www.myjoyonline.com/"), ("Joy News", "TV", "private", None), ("Peace FM", "radio", "private", None),
                      ("Ghana Broadcasting Corporation", "radio and TV", "state", "https://www.gbcghanaonline.com/")]),
    "GIN": ("guinea", [("Le Lynx", "newspaper", None, "https://lelynx.net/"), ("L'Indépendant", "newspaper", None, None)]),
    "GMB": ("gambia", [("The Point", "newspaper", None, "https://thepoint.gm/")]),
    "GNB": ("guinea-bissau", [("No Pintcha", "newspaper", "state", None)]),
    "GNQ": ("equatorial-guinea", [("Asonga", "TV", None, None), ("RTVGE", "radio and TV", "state", None)]),
    "KEN": ("kenya", [("Daily Nation", "newspaper", None, None), ("Citizen TV", "TV", None, "https://www.citizen.digital/"), ("Kameme TV", "TV", None, None)]),
    "LBR": ("liberia", [("New Dawn", "newspaper", "private", "https://thenewdawnliberia.com/"), ("Spoon Network", "radio and TV", "independent", None)]),
    "LBY": ("libya", [("Libyan News Agency (LANA)|LANA", "news agency", None, "https://lana.gov.ly/")]),
    "LSO": ("lesotho", [("Newsday", "newspaper", None, None)]),
    "MAR": ("morocco-western-sahara", [("Lakome", "website", "independent", "https://lakome2.com/"), ("Badil", "website", "independent", "https://badil.info/"), ("Enass", "website", "independent", "https://enass.ma/")]),
    "MDG": ("madagascar", [("RNM", "radio", "state", None), ("TVM", "TV", "state", None)]),
    "MLI": ("mali", [("L'Essor", "newspaper", "state", "https://www.lessor.ml/"), ("ORTM", "radio and TV", "state", None)]),
    "MOZ": ("mozambique", [("O País", "newspaper", "independent", None), ("Savana", "newspaper", "independent", None), ("Canal de Moçambique", "newspaper", "independent", None),
                           ("Notícias|Noticias", "newspaper", "state", "https://www.jornalnoticias.co.mz/")]),
    "MRT": ("mauritania", [("Alakhbar", "website", "private", "https://alakhbar.info/"), ("Cridem", "website", "private", "https://www.cridem.org/"),
                           ("Saharamedias", "website", "private", None), ("Radio Mauritanie", "radio", "state", None)]),
    "MUS": ("mauritius", [("Mauritius Broadcasting Corporation", "radio and TV", "state", None)]),
    "MWI": ("malawi", [("Zodiak Broadcasting Station", "radio", "private", None), ("Platform for Investigative Journalism", "website", None, None),
                       ("Malawi Broadcasting Corporation", "radio and TV", "state", "https://mbc.mw/")]),
    "NAM": ("namibia", [("The Namibian", "newspaper", "independent", None), ("One Africa TV", "TV", "private", None), ("New Era", "newspaper", "state", "https://neweralive.na/"),
                        ("Namibian Broadcasting Corporation", "radio and TV", "state", None)]),
    "NER": ("niger", [("Haské", "newspaper", "independent", None), ("Le Républicain", "newspaper", "independent", None), ("Le Démocrate", "newspaper", "independent", None)]),
    "NGA": ("nigeria", [("Premium Times", "newspaper", None, None), ("The Punch", "newspaper", None, None), ("The Guardian|Guardian", "newspaper", None, "https://guardian.ng/"),
                        ("Vanguard", "newspaper", None, None), ("The Nation", "newspaper", None, None)]),
    "SDN": ("sudan", [("Sudan National Radio Corporation", "radio", "state", None), ("Sudan National Broadcasting Corporation", "TV", "state", None)]),
    "SEN": ("senegal", [("Sud Communication", "media group", None, None), ("Futurs Médias", "media group", None, None), ("Emedia", "media group", None, None)]),
    "SLE": ("sierra-leone", [("Awoko", "newspaper", "private", None), ("AYV", "TV", "private", None), ("Radio Democracy|Democracy", "radio", "private", None), ("SLBC", "radio and TV", "state", None)]),
    "SOM": ("somalia", [("Universal TV", "TV", "private", None)]),
    "SSD": ("south-sudan", [("Eye Radio", "radio", None, "https://www.eyeradio.org/"), ("City Review", "newspaper", "independent", None), ("Catholic Radio Network", "radio", None, None),
                            ("South Sudan Broadcasting Corporation", "TV", "state", None)]),
    "SWZ": ("eswatini", [("Times of Swaziland", "newspaper", None, "https://www.times.co.sz/"), ("Swaziland News", "website", None, None)]),
    "SYC": ("seychelles", [("Today in Seychelles", "newspaper", "private", None), ("TéléSesel", "TV", "private", None), ("Nation", "newspaper", "state", "https://www.nation.sc/"), ("SBC", "radio and TV", "state", None)]),
    "TCD": ("chad", [("FM/Liberté", "radio", None, None), ("N'Djaména Hebdo", "newspaper", None, None), ("L'Observateur", "newspaper", None, None)]),
    "TGO": ("togo", [("L'Alternative", "newspaper", "independent", "https://lalternative.info/"), ("Liberté", "newspaper", "private", None), ("L'Union pour la Patrie", "newspaper", None, None),
                     ("Télévision Togolaise", "TV", "state", None)]),
    "TUN": ("tunisia", [("Nawaat", "website", None, "https://nawaat.org/"), ("Alqatiba", "website", None, None), ("Mosaïque FM", "radio", None, None), ("Diwan FM", "radio", None, None),
                        ("Al Wataniya 1", "TV", "state", None)]),
    "UGA": ("uganda", [("Daily Monitor", "newspaper", "private", None), ("NTV Uganda", "TV", "private", None), ("NBS TV", "TV", "private", None), ("UBC TV", "TV", "state", None)]),
    "ZAF": ("south-africa", [("Daily Maverick", "website", "independent", "https://www.dailymaverick.co.za/"), ("News24|News 24", "website", None, None), ("Sunday Times", "newspaper", None, None)]),
    "ZMB": ("zambia", [("News Diggers", "newspaper", None, None), ("Diamond TV", "TV", "private", None), ("Prime TV", "TV", "private", None), ("ZNBC", "radio and TV", "state", None)]),
    "ZWE": ("zimbabwe", [("NewsDay", "newspaper", None, None), ("Zimlive", "website", "independent", None), ("Daily News|Daily New s", "newspaper", "private", "https://dailynews.co.zw/"),
                         ("The Herald", "newspaper", "state", None)]),
}
# Countries with nothing to list, and why. RSF pages are still linked where there is one.
GAPS = {
    "ESH": ("morocco-western-sahara", "RSF covers Morocco and Western Sahara on one page and names no Sahrawi outlet."),
    "RWA": ("rwanda", "RSF names no current outlet for Rwanda."),
    "STP": (None, "RSF does not cover São Tomé and Príncipe."),
    "TZA": ("tanzania", "RSF names only two YouTube channels, and says they favour entertainment over quality news."),
}


# RSF's own remark on an outlet, shortened, and the words on its page that it rests on.
REMARKS = {
    ("CAF", "Radio Ndeke Luka"): ("RSF: one of the few that respects facts and sources", "one of the few media outlets that respects facts and sources"),
    ("DZA", "El Watan"): ("RSF: among the most serious and credible", "regarded as the most serious and credible"),
    ("DZA", "TSA"): ("RSF: among the most serious and credible", "regarded as the most serious and credible"),
    ("DZA", "Interlignes"): ("RSF: among the most serious and credible", "regarded as the most serious and credible"),
    ("ERI", "Radio Erena"): ("RSF: independent and apolitical", "independent and apolitical radio station"),
    ("ETH", "The Reporter"): ("RSF: the most respected independent weekly", "most respected independent weekly newspaper"),
    ("GNQ", "Asonga"): ("owned by the president's son", "belongs to the president's son"),
    ("MWI", "Zodiak Broadcasting Station"): ("owned by a former information minister", "owned by former Minister of Information"),
    ("SWZ", "Times of Swaziland"): ("RSF: strives to maintain its independence", "strives to maintain its independence"),
    ("TGO", "L'Union pour la Patrie"): ("RSF: well respected", "is also well respected"),
    ("TUN", "Diwan FM"): ("RSF: balanced, critical political coverage", "maintain a balanced, critical approach"),
}


def plain(text):
    text = unicodedata.normalize("NFC", html.unescape(text)).replace("’", "'").replace("‘", "'")
    return re.sub(r"\s+", " ", text)


def download(url):
    return subprocess.check_output(["curl", "-fsSL", "--compressed", "--max-time", "60", "--retry", "2", url])


def mentions(page, name):
    return re.search(r"(?<!\w)" + re.escape(plain(name)) + r"(?!\w)", page, re.I) is not None


def outlets(iso, page):
    rows = []
    for name, medium, control, site in OUTLETS[iso][1]:
        shown, _, spelled = name.partition("|")
        if not mentions(page, spelled or shown):
            raise ValueError((iso, name, "is not named on the RSF page"))
        if control not in KINDS or (site and not site.startswith("https://")):
            raise ValueError((iso, name, control, site))
        remark, basis = REMARKS.get((iso, shown), (None, ""))
        if basis not in page:
            raise ValueError((iso, shown, "RSF no longer says", basis))
        rows.append({k: v for k, v in dict(name=shown, medium=medium, control=control, remark=remark, site=site).items() if v})
    return rows


def ranks(text):
    """RSF's file: one row per country, semicolon separated, with an ISO code and a rank."""
    rows = list(csv.DictReader(io.StringIO(text), delimiter=";"))
    if any(r["Year (N)"] != str(YEAR) for r in rows):
        raise ValueError("Unexpected year in the RSF index")
    return {r["ISO"]: int(r["Rank"]) for r in rows}, len(rows)


def main():
    codes = sorted(c["iso"] for c in json.loads((DATA / "meta.json").read_text())["countries"])
    if sorted([*OUTLETS, *GAPS]) != codes:
        raise ValueError("Every country needs outlets or a stated gap")
    slugs = {iso: (OUTLETS.get(iso) or GAPS[iso])[0] for iso in codes}
    with ThreadPoolExecutor(max_workers=4) as pool:
        index = pool.submit(download, INDEX)
        raw = dict(zip(codes, pool.map(lambda iso: download(PAGE + slugs[iso]) if slugs[iso] else b"", codes)))
        rank, total = ranks(index.result().decode("latin-1"))
    out = {}
    for iso in codes:
        page = plain(re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", raw[iso].decode("utf8"), flags=re.S))
        out[iso] = dict(outlets=outlets(iso, page) if iso in OUTLETS else [])
        if iso in GAPS:
            out[iso]["gap"] = GAPS[iso][1]
        if slugs[iso]:
            out[iso].update(page=PAGE + slugs[iso], rank=rank[iso if iso != "ESH" else "MAR"])
    today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
    count = sum(len(c["outlets"]) for c in out.values())
    (DATA / "news.json").write_text(json.dumps(dict(source="rsf", year=YEAR, ranked=total, retrieved=today, sites_checked=SITES_CHECKED, countries=out),
                                               ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    ledger = json.loads((DATA / "sources.json").read_text())
    record = dict(id="rsf", name=f"World Press Freedom Index {YEAR}: country pages and ranks", publisher="Reporters Without Borders (RSF)", kind="international",
                  url="https://rsf.org/en/index", used_for="News sources in each country", license="All rights reserved; outlet names and ranks cited with a link",
                  retrieved=today, n_records=count, sha256=hashlib.sha256(b"".join(raw[i] for i in codes) + index.result()).hexdigest(),
                  notes=f"Outlets RSF names on each country page. Being named is not an endorsement. Websites were opened and checked on {SITES_CHECKED}.")
    ledger = [s for s in ledger if s["id"] != "rsf"] + [record]
    (DATA / "sources.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=1), encoding="utf8")
    print(count, "outlets,", sum("site" in o for c in out.values() for o in c["outlets"]), "with a checked website,", len(GAPS), "countries without any")


if __name__ == "__main__":
    main()
