"""Bake public/region.json: real methane-relevant infrastructure around Halton from OpenStreetMap (ODbL).

Facilities: landfills, wastewater plants, gas plants, compressor/pipeline stations, refineries, steel works.
Pipelines: OSM man_made=pipeline (gas/oil). Towns: approximate 2021 census populations (rounded).
"""
import json, math

sites = json.load(open('data/sites.json'))['elements']
pipes = json.load(open('data/pipes.json'))['elements']

def kind(t):
    n = (t.get('name', '') + ' ' + t.get('operator', '')).lower()
    if t.get('landuse') == 'landfill' or 'landfill' in n: return 'landfill'
    if t.get('man_made') == 'wastewater_plant': return 'wastewater'
    if t.get('man_made') == 'compressor_station' or 'compressor' in n: return 'compressor'
    if 'biogas' in n: return 'biogas'
    if 'sugar' in n: return None
    if t.get('power') == 'plant' or 'generating' in n or 'power' in n or 'energy centre' in n: return 'gasplant'
    if t.get('pipeline') == 'substation' or any(w in n for w in ('enbridge', 'union gas', 'tc energy', 'junction', 'feeder', 'interconnect', 'transfer station', 'terminal', 'pumping')): return 'pipeline'
    if 'refin' in n or 'petro' in n or 'imperial' in n: return 'refinery'
    if any(w in n for w in ('arcelor', 'dofasco', 'stelco', 'steel')): return 'steel'
    if 'biogas' in n: return 'biogas'
    return None

out, seen = [], set()
for e in sites:
    t = e.get('tags', {})
    k = kind(t)
    if not k: continue
    c = (e['lat'], e['lon']) if 'lat' in e else (e['center']['lat'], e['center']['lon']) if 'center' in e else None
    if not c: continue
    name = t.get('name') or {'landfill': 'Landfill', 'wastewater': 'Wastewater plant'}.get(k, 'Facility')
    key = (name, round(c[0], 2), round(c[1], 2))
    if key in seen: continue
    seen.add(key)
    out.append({'id': len(out), 'name': name, 'kind': k, 'operator': t.get('operator', ''), 'pos': [round(c[1], 5), round(c[0], 5)]})

def simplify(g, step=0.004):
    pts = [(p['lon'], p['lat']) for p in g]
    res = [pts[0]]
    for p in pts[1:]:
        if math.hypot(p[0] - res[-1][0], p[1] - res[-1][1]) >= step: res.append(p)
    if res[-1] != pts[-1]: res.append(pts[-1])
    return [[round(x, 4), round(y, 4)] for x, y in res]

pl = [{'op': w['tags'].get('operator', ''), 'sub': w['tags'].get('substance', 'gas'), 'path': simplify(w['geometry'])} for w in pipes if 'geometry' in w]

# Approximate 2021 census populations (rounded) and town centres.
TOWNS = [
    ('Toronto', -79.38, 43.65, 2794000), ('Mississauga', -79.64, 43.59, 718000), ('Brampton', -79.76, 43.69, 656000),
    ('Hamilton', -79.87, 43.26, 569000), ('Kitchener', -80.49, 43.45, 257000), ('Vaughan', -79.51, 43.84, 323000),
    ('Oakville', -79.69, 43.45, 214000), ('Burlington', -79.80, 43.33, 187000), ('Guelph', -80.25, 43.55, 144000),
    ('Cambridge', -80.31, 43.36, 138000), ('St. Catharines', -79.24, 43.16, 137000), ('Milton', -79.88, 43.52, 133000),
    ('Niagara Falls', -79.08, 43.09, 94000), ('Halton Hills', -79.92, 43.65, 63000), ('Grimsby', -79.56, 43.19, 29000),
]
LAKE = [[-80.0, 43.30], [-79.87, 43.30], [-79.78, 43.32], [-79.67, 43.44], [-79.58, 43.55], [-79.38, 43.63], [-79.2, 43.71], [-79.0, 43.82],
        [-79.0, 43.27], [-79.07, 43.26], [-79.25, 43.20], [-79.56, 43.20], [-79.75, 43.25], [-80.0, 43.30]]
json.dump({'bbox': [-80.4, 43.0, -79.0, 44.0], 'facilities': out, 'pipelines': pl,
           'towns': [{'name': n, 'pos': [x, y], 'pop': p} for n, x, y, p in TOWNS], 'lake': LAKE},
          open('public/region.json', 'w'), separators=(',', ':'))
from collections import Counter
print(len(out), Counter(f['kind'] for f in out), 'pipelines', len(pl))
for f in out:
    if f['kind'] in ('compressor', 'gasplant', 'pipeline', 'landfill') and f['pos'][0] > -80.0 and f['pos'][0] < -79.6 and f['pos'][1] < 43.7: print(' ', f['kind'], f['name'], f['pos'])
