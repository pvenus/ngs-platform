"""Compile only official, pinned map data into offline Unity artifacts.

Readers receive (absolute API path, keyword query fields). A Filex adapter may
supply the same JSON shape after verifying canonical file digests, and omit
placementMeta, which is recomputed from the canonical map-presentation document.
No checked-out AdventurePlaytest, seeded layout, or compiled map is consulted.
"""
from hashlib import sha256
import json
from pathlib import Path
import os
import re
import shutil
import subprocess

_LAYER_ID = re.compile(r'background[.]layers[.][0-9a-f]{64}')
_SHA = re.compile(r'[0-9a-f]{64}')
_REQUEST = re.compile(r'request[.]official[.][0-9a-f]{64}')
_HELPER = Path(__file__).resolve().with_name('production_map_compile.mjs')


def _need(condition, message):
    if not condition:
        raise ValueError(message)


def _node():
    configured = os.environ.get('NGS_MAP_NODE')
    path = shutil.which(configured or 'node')
    if path:
        return path
    if not configured:
        home = Path.home() / '.nvm' / 'versions' / 'node'
        nvm = sorted((x for x in home.glob('v*') if re.fullmatch(r'v\d+[.]\d+[.]\d+', x.name)),
                     key=lambda x: tuple(map(int, x.name[1:].split('.'))), reverse=True)
        for candidate in [Path('/opt/homebrew/bin/node'), Path('/usr/local/bin/node'),
                          *[x / 'bin' / 'node' for x in nvm]]:
            if candidate.is_file() and os.access(candidate, os.X_OK):
                return str(candidate)
    raise ValueError('Node.js 20+ is required on the map export machine (set NGS_MAP_NODE if needed).')


def _compile(data):
    try:
        p = subprocess.run([_node(), str(_HELPER)], input=json.dumps(data, separators=(',', ':')),
                           capture_output=True, text=True, timeout=90, check=False)
    except FileNotFoundError as exc:
        raise ValueError('Node.js is required on the map export machine.') from exc
    except subprocess.TimeoutExpired as exc:
        raise ValueError('Official map geometry compilation did not finish.') from exc
    if p.returncode:
        raise ValueError(next((line.removeprefix('Error: ') for line in p.stderr.splitlines()
                               if line.startswith('Error: ')), 'Official map geometry could not be compiled.'))
    return json.loads(p.stdout)


def _read_inputs(item, project_id, read_json, reference):
    query = {'projectId': project_id}
    pin, ref = item.pin, reference or item.background
    _need(project_id == 'binari' and _LAYER_ID.fullmatch(pin['bundleId'])
          and type(pin['placementRevision']) is int and pin['placementRevision'] > 0
          and _REQUEST.fullmatch(pin['placementOfficialRequestId'])
          and _LAYER_ID.fullmatch(ref.get('backgroundId', '')) and _SHA.fullmatch(ref.get('sourceSha256', '')),
          'Formal map compilation requires an exact logical map and placement pin.')
    r = read_json('/api/background-layers', **query, placementBundleId=pin['bundleId'])
    p = read_json('/api/map-start', **query).get('mapPresentation')
    _need(isinstance(r, dict) and isinstance(r.get('set'), dict) and isinstance(r.get('placement'), dict),
          'Official map placement is unavailable: ' + pin['bundleId'])
    return dict(binding=pin, reference=ref, response=r, presentation=p)


def compile_production_map(folder, item, project_id, read_json, read_png, *, reference=None):
    """Create the new output folder; return a callback to recheck pinned inputs.

    read_json(path, **query) returns a JSON object; read_png(path, **query)
    returns bytes. The destination must be a private export staging folder;
    the parent compiler publishes it only after all map callbacks succeed.
    """
    def current():
        return _read_inputs(item, project_id, read_json, reference)

    data = current()
    preview = _compile(data)
    folder = Path(folder)
    folder.mkdir()
    for l in preview['plan']['layers']:
        digest = l['sha256']
        _need(_SHA.fullmatch(digest) and l['png'] == digest + '.png', 'Map layer locator differs from its checksum.')
        target = folder / l['png']
        if target.exists():
            continue
        raw = read_png('/api/background-layers', projectId=project_id, assetSha256=digest)
        _need(isinstance(raw, bytes) and len(raw) == l['bytes'] and sha256(raw).hexdigest() == digest,
              'Published map layer checksum mismatch: ' + l['id'])
        target.write_bytes(raw)
    output = _compile(dict(data, folder=str(folder.resolve())))
    for key, filename in (('plan', 'placement-render-plan.json'), ('spatial', 'map-spatial-placement.json')):
        (folder / filename).write_text(json.dumps(output[key], separators=(',', ':')) + '\n', encoding='utf-8')

    def verify_current():
        _need(current() == data, 'Official map placement changed while exporting. Retry the exact assembly.')

    verify_current()
    return verify_current
