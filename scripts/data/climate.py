"""Import typical weather, average winds, dryness and named deserts.

    pip install numpy numcodecs tifffile imagecodecs pyogrio shapely
    python3 scripts/data/climate.py <cache folder>      # downloads about 1.5 GB the first time

Writes data/climate.json and its records in data/sources.json. Every figure is a 20-year average, either
computed by the publisher or taken here over the publisher's own months and cells. Nothing is filled in: a tile the
source does not cover stays null. Afterwards review the diff, then run `npm run hash`.
"""
import concurrent.futures, datetime, json, math, sys, urllib.request, zipfile
from pathlib import Path

import numcodecs, numpy as np, pyogrio, shapely, tifffile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'agents'))
from update import laea  # noqa: E402  the atlas's own projection

POWER = 'https://nasa-power.s3.us-west-2.amazonaws.com/'
MERRA = POWER + 'merra2/spatial/power_merra2_climatology_spatial_utc.zarr/'
CHIRPS = 'https://deafrica-input-datasets.s3.af-south-1.amazonaws.com/rainfall_chirps_monthly/'
YEARS = range(2001, 2021)                                      # the period of the NASA averages
ZONES = 'https://zenodo.org/records/21808912'
EARTH = 'https://naturalearth.s3.amazonaws.com/10m_physical/ne_10m_geography_regions_polys.zip'
CLASSES = ['Hyper-arid', 'Arid', 'Semi-arid', 'Dry sub-humid', 'Humid']   # UN limits: rain is under 5, 20, 50 and 65% of what could evaporate
BOX = (-27.5, 62.5, -38, 40)                                   # west, east, south, north of the wind arrows


def fetch(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix('.part')
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    return path


def zarr(base, name, cache):
    """A whole variable from a zarr store, decoded as its own metadata says. Months are 0 to 11."""
    folder = cache / base.split('/')[-2]
    about = json.loads(fetch(base + '.zmetadata', folder / 'zmetadata.json').read_text())['metadata']
    spec = about[name + '/.zarray']
    shape, chunks = spec['shape'], spec['chunks']
    assert chunks[1:] == shape[1:] and (len(shape) == 1 or chunks[0] == 1)
    codec, filters = numcodecs.get_codec(spec['compressor']), [numcodecs.get_codec(f) for f in spec['filters'] or []]
    sep = spec.get('dimension_separator', '.')

    def chunk(k):
        key = sep.join([str(k)] + ['0'] * (len(shape) - 1))
        raw = np.frombuffer(codec.decode(fetch(f'{base}{name}/{key}', folder / name / str(k)).read_bytes()), spec['dtype'])
        for f in reversed(filters):
            raw = f.decode(raw)
        return np.asarray(raw).reshape(shape[1:] or shape)
    if len(shape) == 1:
        return chunk(0)
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        return np.stack(list(pool.map(chunk, range(12))))


def lonlat(x, y):
    """The inverse of the atlas projection, refined against `laea` itself until it agrees to a metre."""
    lon, lat = 20 + x / 111, 5 + y / 111
    for _ in range(60):
        px, py = laea(lon, lat)
        dx, dy = x - px, y - py
        if math.hypot(dx, dy) < 1e-3:
            return lon, lat
        lon, lat = lon + dx / (111 * max(.3, math.cos(math.radians(lat)))), lat + dy / 111
    raise ValueError(f'No position for {x}, {y}')


class Grid:
    """Tile centres, and which tile a point falls in."""

    def __init__(self):
        meta, h = (json.loads((ROOT / 'data' / f).read_text()) for f in ('meta.json', 'hexes.json'))
        self.d, self.n = meta['spacing_km'], h['n']
        self.at = {(q, r): i for i, (q, r) in enumerate(zip(h['q'], h['r']))}
        self.xy = [(self.d * (q + r / 2), self.d * math.sqrt(3) / 2 * r) for q, r in zip(h['q'], h['r'])]
        self.ll = np.array([lonlat(*p) for p in self.xy])

    def tile(self, x, y):
        r = y / (self.d * math.sqrt(3) / 2)
        q = x / self.d - r / 2
        a, b, c = round(q), round(r), round(-q - r)
        da, db, dc = abs(a - q), abs(b - r), abs(c + q + r)
        if da > db and da > dc:
            a = -b - c
        elif db > dc:
            b = -a - c
        return self.at.get((a, b))

    def mean(self, lons, lats, layers):
        """The mean of the source cells whose centre lies in each tile, or the cell under its centre if none does."""
        total, count = np.zeros((len(layers), self.n)), np.zeros((len(layers), self.n))
        cols = np.flatnonzero((lons > -26.5) & (lons < 60.5))
        rows = np.flatnonzero((lats > -36) & (lats < 38.5))
        where = np.array([[-1 if (i := self.tile(*laea(float(lons[c]), float(lats[r])))) is None else i for c in cols] for r in rows])
        for k, a in enumerate(layers):
            v = a[np.ix_(rows, cols)].astype(float)
            ok = (where >= 0) & np.isfinite(v)
            np.add.at(total[k], where[ok], v[ok])
            np.add.at(count[k], where[ok], 1)
        near = [np.array([np.abs(axis - p).argmin() for p in self.ll[:, k]]) for k, axis in ((0, lons), (1, lats))]
        alone = np.array([a[near[1], near[0]] for a in layers], float)
        off = (np.abs(lons[near[0]] - self.ll[:, 0]) > .1) | (np.abs(lats[near[1]] - self.ll[:, 1]) > .1)
        alone[:, off] = np.nan                                        # the source does not reach this tile
        return np.where(count > 0, total / np.maximum(count, 1), alone)


def ints(a, scale=1):
    return [None if not math.isfinite(v) else int(round(float(v) * scale)) for v in a]


def rainfall(grid, folder):
    """The mean rain of each calendar month, in mm. A month missing from any year leaves the cell empty."""
    def month(m):
        total = 0
        for y in YEARS:
            a = tifffile.imread(fetch(f'{CHIRPS}chirps-v2.0_{y}.{m:02}.tif', folder / f'{y}.{m:02}.tif')).astype(float)
            assert a.shape == (1600, 1500)
            total = total + np.where(a < 0, np.nan, a)
        return total / len(YEARS)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        months = list(pool.map(month, range(1, 13)))
    return grid.mean(-20 + .05 * np.arange(1500) + .025, 40 - .05 * np.arange(1600) - .025, months)


def zones(grid, path):
    """The dryness class covering most of each tile: 0 to 4 as in CLASSES. The source splits humid land in three."""
    a = tifffile.imread(path)
    assert a.shape == (18000, 43200)                             # 90 north to 60 south
    step = 360 / a.shape[1]
    out = []
    for lon, lat in grid.ll:
        high = grid.d / 2 / 111 / step                            # source cells within half a tile of its centre
        wide = high / math.cos(math.radians(lat))
        r, c = (90 - lat) / step - .5, (lon + 180) / step - .5
        rows, cols = np.arange(math.ceil(r - high), r + high).astype(int), np.arange(math.ceil(c - wide), c + wide).astype(int)
        near = ((rows[:, None] - r) / high) ** 2 + ((cols - c) / wide) ** 2 <= 1
        part = a[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1][near]
        n = np.bincount(np.minimum(part[np.isfinite(part)], 5).astype(int) - 1, minlength=5)
        out.append(int(n.argmax()) if n.sum() else None)
    return out


def deserts(cache):
    pack = fetch(EARTH, cache / 'ne_regions.zip')
    folder = cache / 'ne_regions'
    if not folder.exists():
        zipfile.ZipFile(pack).extractall(folder)
    meta, _, shapes, cols = pyogrio.raw.read(next(folder.glob('*.shp')), encoding='utf-8')
    col = {k.lower(): c for k, c in zip(meta['fields'], cols)}
    out = []
    for k, shape in enumerate(shapes):
        if col['featurecla'][k] != 'Desert' or col['region'][k] != 'Africa' or col['name_en'][k] == 'Negev':   # not an African Union member state
            continue
        area = shapely.from_wkb(shape)
        rings = []
        for part in shapely.get_parts(area):
            ring = shapely.LinearRing([laea(x, y) for x, y in part.exterior.coords]).simplify(6)
            rings.append([round(v) for xy in ring.coords for v in xy])
        middle = laea(*shapely.point_on_surface(area).coords[0])
        out.append({'name': col['name_en'][k], 'x': round(middle[0]), 'y': round(middle[1]), 'rank': int(col['scalerank'][k]), 'rings': rings})
    return sorted(out, key=lambda d: (d['rank'], d['name']))


def main():
    cache, grid = Path(sys.argv[1]), Grid()
    lon, lat = zarr(MERRA, 'lon', cache), zarr(MERRA, 'lat', cache)
    m = {k: zarr(MERRA, k, cache) for k in ('T2M', 'WS10M', 'U10M', 'V10M')}
    # The warmest and coolest hour of the average day. The source's own T2M_MAX_AVG is not used: it is described as
    # the average daily high but holds the average of each month's hottest day (42 C for Cairo in July, not 35 to 39).
    m['high'] = m['low'] = zarr(MERRA, 'T2M_00', cache)
    for hour in range(1, 24):
        a = zarr(MERRA, f'T2M_{hour:02}', cache)
        m['high'], m['low'] = np.maximum(m['high'], a), np.minimum(m['low'], a)
    # one entry for each source cell that lies under a tile centre
    under = [(int(np.abs(lat - b).argmin()), int(np.abs(lon - a).argmin())) for a, b in grid.ll]
    cells = {c: k for k, c in enumerate(dict.fromkeys(under))}
    r, c = np.array(list(cells)).T
    take = lambda k, scale: [ints(month[r, c], scale) for month in m[k]]

    rain = [ints(month) for month in rainfall(grid, cache / 'chirps')]
    dry = zones(grid, fetch(f'{ZONES}/files/CMI_classes_via_ET0.tif', cache / 'zones' / 'CMI_classes_via_ET0.tif'))

    # arrows: every third source column and row, land and sea, turned to match the map's own north
    arrows = []
    for j in np.flatnonzero((lat >= BOX[2]) & (lat <= BOX[3]))[::3]:
        for i in np.flatnonzero((lon >= BOX[0]) & (lon <= BOX[1]))[::3]:
            a, b = float(lon[i]), float(lat[j])
            x, y = laea(a, b)
            nx, ny = laea(a, b + .01)
            turn = math.atan2(nx - x, ny - y)                                    # map direction of true north, clockwise
            u, v = m['U10M'][:, j, i], m['V10M'][:, j, i]
            cos, sin = math.cos(turn), math.sin(turn)
            arrows.append([round(x), round(y), ints(u * cos + v * sin, 10), ints(v * cos - u * sin, 10), ints(m['WS10M'][:, j, i], 10)])

    data = {'sources': ['nasa_power_weather', 'chirps', 'dry_zones', 'natural_earth_deserts'], 'years': [2001, 2020], 'dry_years': [1970, 2000],
            'cell': [cells[c] for c in under], 'mean': take('T2M', 1), 'high': take('high', 1), 'low': take('low', 1),
            'wind': take('WS10M', 10), 'u': take('U10M', 10), 'v': take('V10M', 10), 'rain': rain,
            'dry': dry, 'arrow_cols': len(np.flatnonzero((lon >= BOX[0]) & (lon <= BOX[1]))[::3]), 'classes': CLASSES, 'arrows': arrows, 'deserts': deserts(cache)}
    (ROOT / 'data' / 'climate.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')

    today, ledger = datetime.date.today().isoformat(), ROOT / 'data' / 'sources.json'
    new = [
        {'id': 'nasa_power_weather', 'name': 'NASA POWER climatology 2001 to 2020: MERRA-2 temperature and wind', 'publisher': 'NASA Langley Research Center, POWER Project', 'kind': 'international',
         'url': 'https://power.larc.nasa.gov/', 'used_for': 'Typical temperature and wind for each month, and the wind arrows', 'license': 'CC BY 4.0', 'retrieved': today,
         'n_records': len(cells), 'notes': 'Read from the project\'s public bucket on AWS. A weather model corrected by observations, in cells of about 55 by 65 km, so valleys, coasts and cities can differ. High and low are the warmest and coolest hour of the average day.'},
        {'id': 'chirps', 'name': 'CHIRPS v2.0 monthly rainfall, 2001 to 2020', 'publisher': 'Climate Hazards Center, UC Santa Barbara, served by Digital Earth Africa', 'kind': 'research',
         'url': 'https://registry.opendata.aws/deafrica-chirps/', 'used_for': 'Typical rainfall for each month', 'license': 'Public domain', 'retrieved': today,
         'n_records': sum(v is not None for v in rain[0]), 'notes': 'Satellite estimates blended with rain gauges, 5 km cells averaged over each tile. Few gauges report in much of Africa. This edition stops at 20 west and 55 east, so Cabo Verde, Mauritius and most of Seychelles have no figure.'},
        {'id': 'dry_zones', 'name': 'Global Climatic Moisture Index Zones, from the Global Aridity Index and ET0 Database v3.1', 'publisher': 'Roeland Kindt, CIFOR-ICRAF, on Zenodo', 'kind': 'research',
         'url': ZONES, 'used_for': 'Drylands layer', 'license': 'CC BY 4.0', 'retrieved': today, 'n_records': sum(v is not None for v in dry),
         'notes': 'Climate of 1970 to 2000. Rain compared with the water the air could evaporate, in 1 km cells. Each tile takes the class that covers most of it. Zone limits match those of the UN Environment Programme.'},
        {'id': 'natural_earth_deserts', 'name': 'Natural Earth geography regions, 1:10m', 'publisher': 'Natural Earth', 'kind': 'reference',
         'url': 'https://www.naturalearthdata.com/downloads/10m-physical-vectors/10m-physical-labels/', 'used_for': 'Names and approximate outlines of deserts', 'license': 'Public domain', 'retrieved': today,
         'n_records': len(data['deserts']), 'notes': 'Outlines are drawn for labels, not surveyed. Smaller deserts lie inside larger ones.'}]
    ids = {s['id'] for s in new}
    old = ledger.read_text()
    kept = [s for s in json.loads(old) if s['id'] not in ids] + new
    ledger.write_text(json.dumps(kept, ensure_ascii=False, indent=1 if '\n' in old.strip() else None) + '\n')

    n = [dry.count(k) for k in range(5)]
    print(len(cells), 'weather cells;', dry.count(None), 'tiles without a dryness class;', len(arrows), 'arrows;', [d['name'] for d in data['deserts']])
    print('Share of tiles by class, %:', {k: round(100 * v / sum(n), 1) for k, v in zip(CLASSES, n)})


if __name__ == '__main__':
    main()
