"""Compile logical assembly map identity separately from pinned art + spatial placement."""
from dataclasses import dataclass
import hashlib
import json
import re

MAP_ID = re.compile(r'map[.]instance[.][a-f0-9]{64}')
LAYER_ID = re.compile(r'background[.]layers[.][a-f0-9]{64}')
REQUEST_ID = re.compile(r'request[.]official[.][a-f0-9]{64}')
PLACEMENT_PIN = ('bundleId', 'placementRevision', 'placementOfficialRequestId')
BACKGROUND_FIELDS = frozenset((*PLACEMENT_PIN, 'backgroundId', 'sourceSha256'))

def ensure(condition, reason):
    if not condition:
        raise ValueError(reason)

def map_identity(row):
    ensure('mapId' in row and 'backgroundId' not in row,'Production requires a map ID, not a background ID.')
    return row['mapId']

@dataclass(frozen=True)
class Layout:
    identity: str
    background: dict
    explicit: bool

    @property
    def bundle(self):
        return self.background['bundleId']

    @property
    def pin(self):
        return {key: self.background[key] for key in PLACEMENT_PIN}

    @property
    def runtime_id(self):
        return self.identity if self.explicit else self.bundle

    @property
    def folder(self):
        if not self.explicit:
            return self.bundle
        key = json.dumps([self.pin[k] for k in PLACEMENT_PIN], separators=(',', ':')).encode()
        return 'art-' + hashlib.sha256(key).hexdigest()

    def route_binding(self):
        return {**self.pin, **({'mapId': self.identity, 'resourceKey': self.folder} if self.explicit else {})}

    def matches(self, row):
        return (row.get('bundleId'), row.get('revision'), row.get('officialRequestId')) == tuple(
            self.pin[k] for k in PLACEMENT_PIN)

def resolve_map_layouts(graph):
    ensure('maps' in graph,'Production requires published independent maps.')
    layouts = {}
    def add(identity, background):
        item = Layout(identity, background, True)
        ensure(identity not in layouts,'Duplicate logical map: ' + identity)
        layouts[identity] = item
    ensure(isinstance(graph['maps'], list), 'Invalid logical map catalog.')
    for row in graph['maps']:
        ensure(isinstance(row, dict) and set(row) == {'id', 'title', 'background'}
               and isinstance(row['id'], str) and MAP_ID.fullmatch(row['id'])
               and isinstance(row['title'], str) and row['title'].strip()
               and isinstance(row['background'], dict) and set(row['background']) == BACKGROUND_FIELDS,
               'Invalid logical map definition.')
        background = row['background']
        for k in ('backgroundId', 'bundleId'):
            ensure(isinstance(background[k], str) and LAYER_ID.fullmatch(background[k]), 'Invalid background reference.')
        ensure(background['backgroundId'] != background['bundleId']
               and isinstance(background['sourceSha256'], str) and re.fullmatch(r'[0-9a-f]{64}', background['sourceSha256'])
               and type(background['placementRevision']) is int and background['placementRevision'] > 0
               and isinstance(background['placementOfficialRequestId'], str) and REQUEST_ID.fullmatch(background['placementOfficialRequestId']),
               'Invalid exact background placement pin.')
        add(row['id'], background)
    ensure(0 < len(layouts) <= 24, 'The Unity route supports one to 24 maps.')
    for b in graph['mapBindings']:
        ensure(set(b) == {'stateId', 'mapId'}, 'Scene state must reference a map ID, not artwork.')
    location_rows = [*graph['mapBindings'], *graph['mapArrivals']]
    for key in ('props', 'zones', 'stateWarps'):
        location_rows.extend(graph['mapObjects'].get(key, []))
    for row in location_rows:
        ensure('mapId' in row and 'backgroundId' not in row and row['mapId'] in layouts,
               'Unresolved logical map: ' + str(row.get('mapId')))
    for warp in graph.get('mapWarps', []):
        ensure(warp['from'] in layouts and warp['to'] in layouts, 'Unresolved logical warp map: ' + warp['id'])
    return layouts

def map_storage_entries(layouts):
    """One copy of immutable image + collider inputs for each exact placement."""
    unique = {}
    for item in layouts.values():
        unique.setdefault(item.folder, item)
    return tuple(unique.values())
