"""Import the notable African tornadoes listed on Wikipedia.

    python3 scripts/data/tornadoes.py

No national weather service or open archive publishes a tornado list for the continent that may be reused, so this
is a tertiary source and FOLLOWUPS.md says so. Position: the article on the town named in the entry. An entry whose
town cannot be found that way is written to `unplaced`, never guessed. Writes the `tornadoes` part of data/hazards.json.
"""
import datetime, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'agents'))
sys.path.insert(0, str(ROOT / 'scripts' / 'data'))
from update import laea  # noqa: E402

PAGE = 'List of African tornadoes and tornado outbreaks'
WIKI = 'https://en.wikipedia.org/w/'


def get(path, **query):
    req = urllib.request.Request(WIKI + path + '?' + urllib.parse.urlencode(query), headers={'User-Agent': 'atlas-data-script/1.0'})
    for wait in (20, 60, None):                                  # the site asks busy callers to slow down
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode()
        except urllib.error.HTTPError as e:
            if e.code != 429 or wait is None:
                raise
            time.sleep(max(wait, int(e.headers.get('Retry-After') or 0)))


def plain(text):
    text = re.sub(r'<ref[^>]*/>|<ref.*?</ref>', '', text, flags=re.S)
    text = re.sub(r'\{\{Citation needed span\|(?:date=[^|}]*\|)?([^|}]*)[^}]*\}\}', r'\1', text, flags=re.I)
    text = re.sub(r'\{\{[^}]*\}\}', '', text)
    text = re.sub(r'\[\[(?:[^|\]]*\|)?([^\]]*)\]\]', r'\1', text)
    return ' '.join(re.sub("'{2,}|&nbsp;", lambda m: ' ' if '&' in m[0] else '', text).split())


def table_rows(wiki):
    """(country heading, cells) for every row of every table, whether the cells share a line or not."""
    for country, body in re.findall(r'^==\s*([^=]+?)\s*==\s*$(.*?)(?=^==[^=]|\Z)', wiki, flags=re.M | re.S):
        for table in re.findall(r'^\{\|.*?^\|\}', body, flags=re.M | re.S):
            for row in re.split(r'^\|-.*$', table, flags=re.M)[1:]:
                clean = re.sub(r'<ref[^>]*/>|<ref.*?</ref>', '', row, flags=re.S)
                cells = [c for line in re.split(r'^\|(?!\})', clean, flags=re.M)[1:] for c in line.split('||')]
                if len(cells) >= 5:
                    yield country, cells


def places(names):
    """The position Wikipedia gives for each article name, following redirects."""
    out, names = {}, sorted(names)
    for k in range(0, len(names), 40):
        d = json.loads(get('api.php', action='query', prop='coordinates', redirects=1, format='json', formatversion=2, colimit='max', titles='|'.join(names[k:k + 40])))['query']
        moved = {m['from']: m['to'] for key in ('normalized', 'redirects') for m in d.get(key, [])}
        at = {p['title']: p['coordinates'][0] for p in d['pages'] if p.get('coordinates')}
        for n in names[k:k + 40]:
            end = moved.get(n, n)
            end = moved.get(end, end)
            if end in at:
                out[n] = (at[end]['lon'], at[end]['lat'], end)
    return out


def number(text, word):
    m = re.search(r'([\d,]+)\s*\+?\s*' + word, text)
    return int(m[1].replace(',', '')) if m else None


def main():
    wiki, today = get('index.php', title=PAGE, action='raw'), datetime.date.today().isoformat()
    codes = {c['name']: c['iso'] for c in json.loads((ROOT / 'data' / 'meta.json').read_text())['countries']} | {'Democratic Republic of the Congo': 'COD'}
    rows = []
    for country, cells in table_rows(wiki):
        name, date, area, count, harm = map(plain, cells[:5])
        when = re.fullmatch(r'(?:(\d{1,2}) )?(?:([A-Z][a-z]+) )?(\d{4})', date)
        town = re.sub(r'\s*\([^)]*\)', '', re.sub(r'^\d{4} |,.*$| ?tornado(es)?( outbreak)?\s*$', '', name)).split(' – ')[0].strip()
        region = {'Mpumalanga'}                                       # an entry named for a province has no point
        tries = [] if town in region else [f'{town}, {country}', town]
        rows.append({'name': town, 'iso': codes[country], 'country': country, 'date': date if when else None, 'year': int(when[3]) if when else None,
                     'count': int(count) if count.isdigit() else None, 'deaths': number(harm, 'fatalit'), 'injured': number(harm, 'injur'), 'area': area,
                     'force': (re.search(r'\bE?F\d(?:-\d)?\b', plain(cells[5])) or [None])[0] if len(cells) > 5 else None, 'tries': tries})
    found = places({t for r in rows for t in r['tries']})
    out, lost = [], []
    for r in rows:
        spot = next((found[t] for t in r.pop('tries') if t in found and -26 < found[t][0] < 60 and -36 < found[t][1] < 38), None)
        r.pop('country')
        if spot:
            x, y = laea(spot[0], spot[1])
            out.append(r | {'x': round(x, 1), 'y': round(y, 1), 'article': spot[2]})
        else:
            lost.append(r)
    file = ROOT / 'data' / 'hazards.json'
    data = json.loads(file.read_text()) if file.exists() else {}
    data['tornadoes'] = {'source': 'wikipedia_tornadoes', 'placed': out, 'unplaced': lost}
    file.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    ledger = ROOT / 'data' / 'sources.json'
    kept = [s for s in json.loads(ledger.read_text()) if s['id'] != 'wikipedia_tornadoes']
    kept.append({'id': 'wikipedia_tornadoes', 'name': PAGE, 'publisher': 'Wikipedia contributors', 'kind': 'tertiary',
                 'url': 'https://en.wikipedia.org/wiki/' + PAGE.replace(' ', '_'), 'used_for': 'Tornadoes layer', 'license': 'CC BY-SA 4.0', 'retrieved': today, 'n_records': len(rows),
                 'notes': 'Notable tornadoes only, listed by volunteers from news and weather service reports. Most tornadoes in Africa are never recorded. Points are towns, not tracks.'})
    ledger.write_text(json.dumps(kept, ensure_ascii=False, indent=1) + '\n')
    for r in out + lost:
        print({k: v for k, v in r.items() if k not in ('x', 'y')})
    print(len(out), 'placed,', len(lost), 'without a position')


if __name__ == '__main__':
    main()
