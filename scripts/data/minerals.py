"""Import deposits, exploration sites and mines from the USGS compilation for Africa (2021).

    pip install pyogrio                         # reads the USGS file format
    python3 scripts/data/minerals.py            # downloads 138 MB
    python3 scripts/data/minerals.py file.zip   # uses a copy already downloaded

Writes data/minerals.json and its record in data/sources.json. Nothing is filled in: a field
the source leaves empty stays empty. Afterwards review the diff, then run `npm run hash`.
"""
import datetime, json, math, re, sys, tempfile, urllib.request, warnings, zipfile
from pathlib import Path

import pyogrio

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'agents'))
from update import laea  # noqa: E402  the atlas's own projection

ITEM = 'https://www.sciencebase.gov/catalog/item/607611a9d34e018b3201cbbf'
NAMES = {'Congo (Kinshasa)': 'COD', 'Congo (Brazzaville)': 'COG',
         'Cabo Verde': 'CPV', 'Eswatini': 'SWZ', 'Western Sahara': 'ESH', 'Central African Republic': 'CAF', 'Equatorial Guinea': 'GNQ',
         'Sao Tome and Principe': 'STP', 'São Tomé and Príncipe': 'STP', 'South Sudan': 'SSD', 'Gambia, The': 'GMB', 'The Gambia': 'GMB', 'Guinea-Bissau': 'GNB'}
OUTSIDE = {'Reunion', 'Réunion', 'Mayotte', 'Saint Helena'}      # not African Union member states
EMPTY = {None, '', 'None', '<null>', 'NA', 'nan'}


def text(v):
    if v is not None:                                            # the source mixes in Windows-1252 quotes and dashes
        v = ' '.join(re.sub('[\x80-\x9f]', lambda m: m[0].encode('latin1').decode('cp1252', 'ignore'), str(v)).split())
    return None if v in EMPTY else v


def rows(gdb, layer):
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')                          # the unused M value of each point
        meta, _, _, cols = pyogrio.raw.read(gdb, layer=layer, read_geometry=False)
    return [dict(zip(meta['fields'], r)) for r in zip(*cols)]


class Places:
    """Puts a point on the atlas grid and names its country."""

    def __init__(self):
        meta, hexes = (json.loads((ROOT / 'data' / f).read_text()) for f in ('meta.json', 'hexes.json'))
        self.d = meta['spacing_km']
        self.at = {(q, r): i for i, (q, r) in enumerate(zip(hexes['q'], hexes['r']))}
        self.owner = [meta['countries'][c]['iso'] for c in hexes['c']]
        self.iso = {c['name']: c['iso'] for c in meta['countries']} | NAMES

    def tile(self, x, y, iso):
        """The tile a point falls in, or the nearest one of its own country within 40 km (coasts and borders)."""
        d, r = self.d, y / (self.d * math.sqrt(3) / 2)
        q = x / d - r / 2
        near = []
        for a in range(round(q) - 2, round(q) + 3):
            for b in range(round(r) - 2, round(r) + 3):
                i = self.at.get((a, b))
                if i is not None and self.owner[i] == iso:
                    near.append((math.hypot(d * (a + b / 2) - x, d * math.sqrt(3) / 2 * b - y), i))
        best = min(near, default=(99, None))
        return best[1] if best[0] <= 40 else None

    def put(self, row, name):
        country = text(row['Country'])
        if country in OUTSIDE:
            return None
        lat, lon = float(row['Latitude']), float(row['Longitude'])
        x, y = laea(lon, lat)
        iso = 'CIV' if country.startswith('Côte d') else self.iso[country]
        return {'id': text(row['FeatureUID']), 'name': name, 'iso': iso, 'x': round(x, 1), 'y': round(y, 1), 'h': self.tile(x, y, iso)}


def metals(row, count=8):
    out = [text(row[f'DsgAttr0{k}']) for k in range(1, count + 1)]
    return list(dict.fromkeys(m for m in out if m))


def number(v):
    v = float(v)
    return None if v == -999 else int(v) if v == int(v) else v


def build(gdb):
    at, out = Places(), {'deposits': [], 'exploration': [], 'mines': []}
    for r in rows(gdb, 'AFR_Mineral_Deposits'):
        if p := at.put(r, text(r['FeatureNam'])):
            src = [k for k, mark in (('2005', 'OFR2005-1294'), ('2017', 'PP1802')) if mark in r['InfSource1']]
            out['deposits'].append(p | {'metals': metals(r), 'type': text(r['DsgAttr09']), 'list': src[-1] if src else None})
    for r in rows(gdb, 'AFR_Mineral_Exploration'):
        if p := at.put(r, text(r['FeatureNam'])):
            out['exploration'].append(p | {'metals': metals(r), 'status': text(r['LocOpStat']), 'year': text(r['DsgAttr11'])})
    sites = {}
    for r in rows(gdb, 'AFR_Mineral_Facilities'):
        if r['FeatureTyp'] != 'Mines and Quarries':
            continue
        if p := at.put(r, text(r['FeatureNam'])):
            s = sites.setdefault(p['id'], p | {'metals': [], 'year': text(r['DsgAttr06']), 'about': text(r['LocConfid']) == 'A', 'operator': text(r['OperateNam']), 'output': []})
            m = text(r['DsgAttr02'])
            if m not in s['metals']:
                s['metals'].append(m)
            # [mineral, product, capacity a year, unit, status, shared with other sites, estimated]
            s['output'].append([m, text(r['DsgAttr03']), number(r['DsgAttr07']), text(r['DsgAttr08']), text(r['LocOpStat']),
                                bool(text(r['DsgAttr10'])) or 'c' in (text(r['DsgAttr09']) or ''), 'e' in (text(r['DsgAttr09']) or '')])
    out['mines'] = list(sites.values())
    return out


def main():
    with tempfile.TemporaryDirectory() as tmp:
        pack = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp) / 'gdb.zip'
        if len(sys.argv) < 2:
            with urllib.request.urlopen(ITEM + '?format=json') as r:
                url = next(f['url'] for f in json.load(r)['files'] if f['name'] == 'Africa_GIS.gdb.zip')
            urllib.request.urlretrieve(url, pack)
        with zipfile.ZipFile(pack) as z:
            z.extractall(Path(tmp) / 'gdb')
        data = build(next((Path(tmp) / 'gdb').rglob('*.gdb')))
    today = datetime.date.today().isoformat()
    ledger = ROOT / 'data' / 'sources.json'
    sources = [s for s in json.loads(ledger.read_text()) if s['id'] != 'usgs_africa']
    sources.append({'id': 'usgs_africa', 'name': 'Compilation of Geospatial Data for the Mineral Industries and Related Infrastructure of Africa (2021)',
                    'publisher': 'U.S. Geological Survey', 'kind': 'international', 'url': 'https://doi.org/10.5066/P97EQWXP',
                    'used_for': 'Minerals layer: deposits, exploration sites, mines and their yearly capacity', 'license': 'Public domain', 'retrieved': today,
                    'n_records': sum(map(len, data.values())),
                    'notes': 'Deposits are from USGS lists of 2005 and 2017. Mines and capacities are for 2018 (Zambia 2017). Exploration sites carry the year they were last seen active.'})
    (ROOT / 'data' / 'minerals.json').write_text(json.dumps({'source': 'usgs_africa'} | data, ensure_ascii=False, separators=(',', ':')) + '\n')
    ledger.write_text(json.dumps(sources, ensure_ascii=False, indent=None if '\n' not in ledger.read_text().strip() else 1) + '\n')
    print({k: len(v) for k, v in data.items()}, 'off the grid:', [p['name'] for v in data.values() for p in v if p['h'] is None])


if __name__ == '__main__':
    main()
