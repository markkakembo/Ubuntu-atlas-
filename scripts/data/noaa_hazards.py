"""Import tsunamis recorded on African coasts and tropical cyclones that crossed African land, both from NOAA.

    python3 scripts/data/noaa_hazards.py <cache folder>      # downloads about 145 MB the first time

Tsunamis: every place in an African Union member state where NOAA lists a wave whose source event it rates probable
or definite. Cyclones: every storm since 1980, when satellites first covered both oceans, whose centre passed over a
tile of the atlas. Writes the `tsunamis` and `cyclones` parts of data/hazards.json. A missing height or wind stays null.
"""
import csv, datetime, json, math, sys, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'agents'))
from update import laea  # noqa: E402

TSUNAMI = 'https://www.ngdc.noaa.gov/hazel/hazard-service/api/v1/tsunamis/'
STORMS = 'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.since1980.list.v04r01.csv'
SINCE, KMH = 1980, 1.852
NAMES = {'CAPE VERDE': 'CPV', 'IVORY COAST': 'CIV', 'CONGO': 'COD', 'EGYPT': 'EGY', 'TANZANIA': 'TZA', 'SAO TOME AND PRINCIPE': 'STP'}
# NOAA's one record for "Congo" is Lake Kivu, 1938. Its cause codes:
CAUSE = {0: 'unknown cause', 1: 'earthquake', 2: 'possible earthquake', 3: 'earthquake and landslide', 4: 'volcano and earthquake', 5: 'volcano, earthquake and landslide',
         6: 'volcano', 7: 'volcano and landslide', 8: 'landslide', 9: 'weather', 10: 'explosion', 11: 'tide'}


def pages(kind, **query):
    out, page, last = [], 1, 1
    while page <= last:
        with urllib.request.urlopen(TSUNAMI + kind + '?' + urllib.parse.urlencode(query | {'page': page}), timeout=60) as r:
            d = json.load(r)
        out += d['items']
        last, page = d['totalPages'], page + 1
    assert len(out) == d['totalItems']
    return out


def tidy(name):
    return ' '.join(w if w in ('DR', 'II') else w.capitalize() for w in name.split())


def tsunamis(names):
    events, placed, weak, other = {e['id']: e for e in pages('events')}, [], 0, set()
    for r in pages('runups', minLatitude=-36, maxLatitude=38, minLongitude=-27, maxLongitude=60):
        iso = names.get(r['country'])
        if not iso:
            other.add(r['country'])
            continue
        if r['sourceEventValidity'] < 3 or r.get('doubtful') == 'y':
            weak += 1
            continue
        e, (x, y) = events[r['tsunamiEventId']], laea(r['longitude'], r['latitude'])
        placed.append({'name': tidy(r['locationName']), 'iso': iso, 'x': round(x, 1), 'y': round(y, 1), 'event': e['id'], 'year': r['year'],
                       'date': '-'.join(f'{r[k]:02}' for k in ('year', 'month', 'day') if r.get(k)), 'height': r.get('runupHt'), 'deaths': r.get('deaths'),
                       'cause': CAUSE[r['sourceCauseCode']], 'magnitude': r.get('sourceEqMagnitude'), 'origin': tidy(e['locationName']) + ', ' + tidy(e['country']), 'sure': r['sourceEventValidity'] == 4})
    print('Countries left out:', sorted(other))
    return {'source': 'noaa_tsunamis', 'placed': sorted(placed, key=lambda r: (r['date'], r['name'])), 'unplaced': [], 'left_out': weak}


def tiles():
    meta, h = (json.loads((ROOT / 'data' / f).read_text()) for f in ('meta.json', 'hexes.json'))
    d, owner = meta['spacing_km'], {(q, r): meta['countries'][c]['iso'] for q, r, c in zip(h['q'], h['r'], h['c'])}

    def land(x, y):
        r = y / (d * math.sqrt(3) / 2)
        q = x / d - r / 2
        a, b, c = round(q), round(r), round(-q - r)
        da, db, dc = abs(a - q), abs(b - r), abs(c + q + r)
        if da > db and da > dc:
            a = -b - c
        elif db > dc:
            b = -a - c
        return owner.get((a, b))
    return land


def cyclones(cache):
    file = cache / 'ibtracs.csv'
    if not file.exists():
        file.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(STORMS, file)
    land, storms = tiles(), {}
    with open(file, encoding='utf-8') as f:
        rows = csv.DictReader(f)
        next(rows)                                               # the row of units
        for r in rows:
            lat, lon = float(r['LAT']), float(r['LON'])
            if -45 < lat < 40 and -40 < lon < 85 and not r['TRACK_TYPE'].startswith('spur'):
                s = storms.setdefault(r['SID'], {'name': r['NAME'], 'date': r['ISO_TIME'][:10], 'pts': []})
                s['pts'].append((lon, lat, float(r['USA_WIND']) if r['USA_WIND'].strip() else None, r['ISO_TIME'][:10]))
    placed = []
    for sid, s in storms.items():
        path, hit = [(*laea(p[0], p[1]), p[2], p[3]) for p in s['pts']], {}
        for a, b in zip(path, path[1:]):
            n = max(1, math.ceil(math.hypot(b[0] - a[0], b[1] - a[1]) / 5))
            for k in range(n + 1):                               # every 5 km between two reported positions
                iso = land(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                if iso:
                    wind = max((w for w in (a[2], b[2]) if w is not None), default=None)
                    old = hit.setdefault(iso, [b[3], None])
                    if wind is not None:
                        old[1] = max(old[1] or 0, wind)
        if not hit:
            continue
        top = max((p[2] for p in path if p[2] is not None), default=None)
        name = None if s['name'] in ('UNNAMED', 'NOT_NAMED') else ', '.join(tidy(n) for n in s['name'].split(':'))
        keep = [p for k, p in enumerate(path) if k % 2 == 0 or k == len(path) - 1]        # six-hourly is enough to draw
        placed.append({'id': sid, 'name': name, 'date': next(iter(hit.values()))[0], 'year': int(next(iter(hit.values()))[0][:4]), 'top': round(top * KMH) if top else None,
                       'over': {iso: round(w * KMH) if w else None for iso, (_, w) in hit.items()}, 'c': [round(v) for p in keep for v in p[:2]]})
    return {'source': 'ibtracs', 'since': SINCE, 'placed': sorted(placed, key=lambda s: s['date']), 'unplaced': []}


def main():
    names = {c['name'].upper(): c['iso'] for c in json.loads((ROOT / 'data' / 'meta.json').read_text())['countries']} | NAMES
    waves, storms, today = tsunamis(names), cyclones(Path(sys.argv[1])), datetime.date.today().isoformat()
    file, ledger = ROOT / 'data' / 'hazards.json', ROOT / 'data' / 'sources.json'
    data = json.loads(file.read_text()) if file.exists() else {}
    file.write_text(json.dumps(data | {'tsunamis': waves, 'cyclones': storms}, ensure_ascii=False, separators=(',', ':')) + '\n')
    new = [{'id': 'noaa_tsunamis', 'name': 'NCEI/WDS Global Historical Tsunami Database', 'publisher': 'NOAA National Centers for Environmental Information', 'kind': 'international',
            'url': 'https://doi.org/10.7289/V5PN93H7', 'used_for': 'Tsunamis layer: places where a wave was recorded', 'license': 'Public domain', 'retrieved': today, 'n_records': len(waves['placed']),
            'notes': 'Only events NOAA rates probable or definite. Records depend on who was there to write them down, so early centuries and thinly settled coasts are under-counted.'},
           {'id': 'ibtracs', 'name': 'International Best Track Archive for Climate Stewardship (IBTrACS) v04r01', 'publisher': 'NOAA National Centers for Environmental Information', 'kind': 'international',
            'url': 'https://doi.org/10.25921/82ty-9e16', 'used_for': 'Cyclones layer: storms whose centre crossed African land', 'license': 'Public domain', 'retrieved': today, 'n_records': len(storms['placed']),
            'notes': 'Since 1980. Winds are one-minute averages from United States agencies. Storms that passed offshore can do great damage too and are not counted.'}]
    kept = [s for s in json.loads(ledger.read_text()) if s['id'] not in {n['id'] for n in new}] + new
    ledger.write_text(json.dumps(kept, ensure_ascii=False, indent=1) + '\n')
    print(len(waves['placed']), 'tsunami records from', len({r['event'] for r in waves['placed']}), 'events;', waves['left_out'], 'doubtful left out')
    print(len(storms['placed']), 'cyclones')


if __name__ == '__main__':
    main()
