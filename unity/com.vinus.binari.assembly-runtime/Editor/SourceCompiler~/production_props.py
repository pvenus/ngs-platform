"""Compile official scene prop recipes to Unity payload, never prototype data.

The scene's mapObjects props own identity, map, position, scale, scopes and
image slots. playback.propRecipes provides authored physical bounds and
mechanics. Inputs carry catalog identity only, not paths. Only the resolver may
turn a pinned source into the generated Media/<sha256>.png package path.

compile_props(graph, resolve_map, resolve_art) returns a new dict with the
surfaces, looks, assets and placements arrays for scene-runtime.json.

Recipe: {propId, type, params}. params always has size {width,height} in map
thousandths before scale; optional description and approachPropId. Collision
must be explicitly authored with collision:{type,bounds?}, or disabled on the
graph prop. Built-in inspect/switch may specify completion ('interact'/'close').
Advanced recipes use stateMachine:{initialState,states,transitions}.
Visual media fields are slot names (base, detail, start, placement, complete)
or explicit official image pins. Compiled paths in output are never accepted as
input. For dig see _dig; 'rubbing' is owned by a formal memory-episode module.
"""
from math import isfinite
from production_inspection import PROP_INSPECTION, compile_inspection
import re

HASH = re.compile(r'[0-9a-f]{64}')
PROP_ID = re.compile(r'[a-z0-9]+(?:[._-][a-z0-9]+)*')
COLOR = re.compile(r'#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?')
SLOTS = frozenset({'base', 'detail', 'start', 'placement', 'complete'})
TYPES = frozenset({'inspect', 'switch', 'dig', 'ritual', 'soul', 'rubbing'})
FORMAL_TRIGGERS = {
    'interact': 'interact', 'close': 'inspection-closed',
    'complete': ('puzzle-completed', 'soul-erasure-completed', 'confirm'),
}

class PropRecipeError(ValueError):
    pass

def _need(condition, message):
    if not condition:
        raise PropRecipeError(message)

def _obj(value, required=(), optional=(), label='item'):
    _need(type(value) is dict, f'Invalid {label}: object required.')
    _need(set(required) <= value.keys() <= set(required) | set(optional),
          f'Invalid {label}: missing or unexpected fields.')
    return value

def _text(value, label, maxlen=120):
    _need(isinstance(value, str) and bool(value.strip()) and len(value) <= maxlen and
          not any(ord(c) < 32 for c in value), f'Invalid {label}.')
    return value

def _num(value, low, high, label, *, positive=False):
    _need(type(value) in (int, float) and isfinite(value)
          and (low < value if positive else low <= value) and value <= high,
          f'Invalid {label}: expected {low} to {high}.')
    return value

def _boolean(value, label):
    _need(type(value) is bool, f'Invalid {label}: boolean required.')
    return value

def _seq(value, label, maxlen=240):
    _need(type(value) is list and len(value) <= maxlen, f'Invalid {label}: array required.')
    return value

def _rect(value, label):
    box = _obj(value, ('x', 'y', 'width', 'height'), label=label)
    x, y = (_num(box[k], 0, 1, label) for k in ('x', 'y'))
    width, height = (_num(box[k], 0, 1, label, positive=True) for k in ('width', 'height'))
    _need(x + width <= 1 and y + height <= 1, f'Invalid {label}: outside normalized image.')
    return dict(box)

def _collision(spec):
    spec = _obj(spec, ('type',), ('bounds',), 'prop collision')
    shape = spec['type']
    _need(shape in ('none', 'box', 'ellipse', 'puzzle-footprint'), 'Unsupported prop collision shape.')
    if shape in ('box', 'ellipse'):
        return {'collision': shape, 'bounds': _rect(spec.get('bounds'), 'prop collision bounds')}
    _need('bounds' not in spec, 'Only box or ellipse collision takes local bounds.')
    return {'collision': shape, **({'collisionOverride': 'pass'} if shape == 'none' else {})}

def _source(source):
    if isinstance(source, str):
        _need(source in SLOTS, f'Unsupported prop art slot {source!r}.')
        return source
    pin = _obj(source, ('propId', 'revision', 'sha256', 'imageSha256'), label='prop media reference')
    _need(isinstance(pin['propId'], str) and PROP_ID.fullmatch(pin['propId']) and
          type(pin['revision']) is int and pin['revision'] >= 1 and
          all(isinstance(pin[k], str) and HASH.fullmatch(pin[k]) for k in ('sha256', 'imageSha256')),
          'Invalid official prop media pin.')
    return pin

def _art(prop, source, resolve_art):
    ref = _source(source)
    data = _obj(resolve_art(prop, ref), ('path', 'sha256'), label='compiled prop art')
    digest = data['sha256']
    _need(isinstance(digest, str) and HASH.fullmatch(digest) and data['path'] == f'Media/{digest}.png',
          'Prop resolver did not emit an exact package-local PNG pin.')
    if isinstance(ref, dict):
        _need(ref['imageSha256'] == digest, 'Compiled PNG differs from its official image pin.')
    return dict(data)

def _visual(prop, data, base_collision, resolve_art):
    row = _obj(data, ('image',), (
        'media', 'inspection', 'placementMedia', 'collision', 'disabled', 'retainAfterDeactivation', 'discovered',
    ), 'prop visual state')
    mode = row['image']
    _need(mode in ('asset', 'hidden', 'inspection-only', 'puzzle-marker', 'puzzle-interior'),
          f'Unsupported prop visual mode {mode!r}.')
    if mode in ('asset', 'inspection-only'):
        art = _art(prop, row.get('media', 'base'), resolve_art)
    else:
        _need('media' not in row, f'{mode} does not take a direct PNG.')
        art = {}
    chosen_collision = _collision(row['collision']) if 'collision' in row else base_collision
    result = {'image': mode, **chosen_collision, **art}
    if 'disabled' in row or mode == 'hidden':
        result['interactionDisabled'] = _boolean(row.get('disabled', True), 'prop interaction lock')
    _need(mode != 'hidden' or result.get('interactionDisabled') is True,
          'A hidden prop state must disable interaction.')
    if 'retainAfterDeactivation' in row:
        result['retainVisualAfterDeactivation'] = _boolean(row['retainAfterDeactivation'], 'retain prop image')
    if 'placementMedia' in row:
        _need(mode in ('asset', 'inspection-only'), 'Only an asset state takes placement art.')
        result['placement'] = _art(prop, row['placementMedia'], resolve_art)
    if 'inspection' in row:
        inspection = _obj(row['inspection'], (), ('media', 'title', 'description'), 'prop inspection')
        result['inspection'] = {**_art(prop, inspection.get('media', 'detail'), resolve_art)}
        for key, maximum in (('title', 120), ('description', 2000)):
            if key in inspection:
                result['inspection'][key] = _text(inspection[key], f'prop inspection {key}', maximum)
    elif mode in ('asset', 'inspection-only', 'hidden'):
        # Explicitly compile each state's detail PNG. A prototype state image
        # or the displayed-on-map image can never win this fallback order.
        result['inspection'] = _art(prop, 'detail', resolve_art)
    if 'discovered' in row:
        d = _obj(row['discovered'], ('image',), ('media',), 'discovered prop art')
        _need(d['image'] in ('asset', 'puzzle-discovery'), 'Unsupported discovery art type.')
        _need((d['image'] == 'asset') == ('media' in d), 'Discovery art media differs from its declared mode.')
        result['discovered'] = {'image': d['image'], **(_art(prop, d['media'], resolve_art) if 'media' in d else {})}
    return result

def _soul(prop, value, resolve_art):
    data = _obj(value, ('nodes', 'activeMedia', 'completedMedia', 'subjectSize', 'eraseSeconds', 'breakSeconds'),
                ('activeHint', 'completeHint'), 'soul erasure recipe')
    result = {
        'activeImage': _art(prop, data['activeMedia'], resolve_art),
        'completedImage': _art(prop, data['completedMedia'], resolve_art),
        'subjectSize': _num(data['subjectSize'], 0, 1440, 'soul subject size', positive=True),
        'eraseSeconds': _num(data['eraseSeconds'], 0, 12, 'soul erase seconds', positive=True),
        'breakSeconds': _num(data['breakSeconds'], 0, 12, 'soul break seconds', positive=True),
    }
    points = set()
    result['nodes'] = []
    for node in _seq(data['nodes'], 'soul targets', maxlen=80):
        node = _obj(node, ('x', 'y', 'radius'), label='soul target')
        r = _num(node['radius'], 0, 720, 'soul target radius', positive=True)
        x, y = (_num(node[k], r, extent - r, 'soul target centre')
                for k, extent in (('x', 2560), ('y', 1440)))
        _need((x, y) not in points, 'Soul targets cannot share a centre.')
        points.add((x, y))
        result['nodes'].append(dict(node))
    _need(points, 'Soul erasure needs at least one authored target.')
    for key in ('activeHint', 'completeHint'):
        if key in data:
            result[key] = _text(data[key], f'soul {key}', 240)
    return result

def _trigger(prop, value, scene_ids, resolve_art, hosted_event):
    _need(type(value) is dict, 'Invalid prop trigger.')
    kind = value.get('type')
    names = (('openHint', 'inputHint') if kind not in
             ('scene-state-entered', 'puzzle-completed', 'prop-event') else ())
    reqs = {
        'interact': (), 'confirm': (), 'inspection-closed': (),
        'scene-state-entered': ('sceneState',),
        'puzzle-completed': ('eventId',), 'prop-event': ('eventId', 'sourcePropId'),
        'hold-f': ('preparedMedia', 'holdSeconds', 'mouseThreshold', 'mouseCap', 'decayPerSecond'),
        'soul-erasure-completed': ('soul',),
    }
    _need(kind in reqs, f'Unsupported prop trigger {kind!r}.')
    row = _obj(value, ('type', *reqs[kind]), (*names, *(
        ('preparedImageScale',) if kind == 'hold-f' else ())), 'prop trigger')
    result = {'type': kind}
    for key in (*names, 'sceneState', 'eventId', 'sourcePropId'):
        if key in row:
            result[key] = _text(row[key], f'prop trigger {key}', 240 if key in names else 120)
    if kind == 'scene-state-entered':
        _need(row['sceneState'] in scene_ids, f"Unknown prop scene state: {row['sceneState']}.")
    if kind == 'puzzle-completed':
        _need(hosted_event == row['eventId'], 'Dig completion must reference its authored found event.')
    if kind == 'hold-f':
        _need(hosted_event is None, 'Dig and hold rituals cannot be combined on one prop.')
        result.update({
            'preparedImage': _art(prop, row['preparedMedia'], resolve_art),
            'holdSeconds': _num(row['holdSeconds'], .35, 12, 'ritual hold time'),
            'mouseThreshold': _num(row['mouseThreshold'], 40, 9950, 'ritual mouse threshold'),
            'mouseCap': _num(row['mouseCap'], 0, 10000, 'ritual mouse cap'),
            'decayPerSecond': _num(row['decayPerSecond'], .05, 2, 'ritual decay'),
        })
        _need(result['mouseCap'] > result['mouseThreshold'] + 50, 'Ritual mouse cap must exceed threshold by more than 50.')
        if 'preparedImageScale' in row:
            result['preparedImageScale'] = _num(row['preparedImageScale'], .5, 1.35, 'ritual image scale')
    if kind == 'soul-erasure-completed':
        result['soulErasure'] = _soul(prop, row['soul'], resolve_art)
    return result

def _machine(prop, value, collision, scene_ids, resolve_art, hosted_event=None):
    row = _obj(value, ('initialState', 'states', 'transitions'), label='prop state machine')
    states, transitions, by_id, signatures = [], [], {}, set()
    for node in _seq(row['states'], 'prop states', maxlen=80):
        node = _obj(node, ('id', 'visual'), label='prop state')
        sid = _text(node['id'], 'prop state ID')
        _need(sid not in by_id, f'Duplicate prop state: {sid}.')
        visual = _visual(prop, node['visual'], collision, resolve_art)
        states.append({'id': sid, 'visual': visual})
        by_id[sid] = visual
    initial = row['initialState']
    _need(initial in by_id and by_id[initial]['image'] in ('asset', 'inspection-only', 'hidden') and
          by_id[initial]['collision'] != 'puzzle-footprint' and
          by_id[initial].get('discovered',{}).get('image') != 'puzzle-discovery',
          'Initial prop state lacks its required formal popup image.')
    for edge in _seq(row['transitions'], 'prop transitions'):
        edge = _obj(edge, ('from', 'to', 'trigger'), ('actions', 'consumeInput'), 'prop transition')
        frm, to = edge['from'], edge['to']
        _need(isinstance(frm,str) and isinstance(to,str) and frm != to and frm in by_id and to in by_id,
              'Prop transition must connect two distinct authored states.')
        trigger = _trigger(prop, edge['trigger'], scene_ids, resolve_art, hosted_event)
        sig = (frm, *(trigger.get(k) for k in ('type', 'eventId', 'sourcePropId', 'sceneState')))
        _need(sig not in signatures, 'Ambiguous prop transition.')
        signatures.add(sig)
        compiled = {'from': frm, 'to': to, 'trigger': trigger}
        if 'consumeInput' in edge:
            compiled['consumeInput'] = _boolean(edge['consumeInput'], 'consume prop input')
        if 'actions' in edge:
            actions = []
            for action in _seq(edge['actions'], 'prop actions'):
                action = _obj(action, ('type', 'targetPropId', 'eventId'), label='prop action')
                _need(action['type'] == 'send-prop-event', 'Unsupported prop action.')
                _text(action['targetPropId'], 'target prop ID')
                _text(action['eventId'], 'prop action event')
                actions.append(dict(action))
            compiled['actions'] = actions
        if trigger['type'] == 'soul-erasure-completed':
            _need(not by_id[frm].get('interactionDisabled') and by_id[to].get('interactionDisabled'),
                  'Soul erasure completion must deactivate interaction.')
        transitions.append(compiled)
    if hosted_event is None:
        _need(all(s['visual']['image'] not in ('puzzle-marker','puzzle-interior') and
                  s['visual']['collision'] != 'puzzle-footprint' and
                  s['visual'].get('discovered',{}).get('image') != 'puzzle-discovery' for s in states),
              'Dig visuals need a formal excavation recipe.')
    return {'initialState': initial, 'states': states, 'transitions': transitions}

def _dig(prop, value, resolve_art, output):
    row = _obj(value, ('surface', 'find'), ('look',), 'dig recipe')
    surface = _obj(row['surface'], ('maxDepth','brushRadius','scoopSeconds'), label='dig surface')
    maxdepth = _num(surface['maxDepth'], 3, 12, 'dig depth layers')
    _num(surface['brushRadius'], .05, .19, 'dig brush radius')
    _num(surface['scoopSeconds'], .12, 1, 'dig scoop interval')
    find = _obj(row['find'], ('asset','label','bounds','exposeDepth','clearDepth','clearFraction','onFoundEvent'), label='dig discovery')
    _rect(find['bounds'], 'dig discovery bounds')
    expose = _num(find['exposeDepth'], 1, maxdepth, 'dig expose depth')
    _num(find['clearDepth'], expose + .6, maxdepth, 'dig clear depth')
    _num(find['clearFraction'], .2, .9, 'dig clear fraction')
    event = _text(find['onFoundEvent'], 'dig found event')
    source = _source(find['asset'])
    _need(isinstance(source,dict), 'Dig discovery must pin an official asset, not an implicit image slot.')
    pid = prop['id']
    sid, aid, lid = f'{pid}.surface', f'{pid}.find', f'{pid}.look'
    output['surfaces'].append({'id': sid, **surface})
    output['assets'].append({'id':aid,'resource':{
       'propId':source['propId'],'revision':source['revision'],'label':_text(find['label'],'dig discovery label'),
       **_art(prop,source,resolve_art)}})
    exported_find = {'assetId':aid, **{k: v for k, v in find.items() if k not in ('asset','label')}}
    more = {'surfaceId':sid,'find':exported_find}
    if 'look' in row:
        ranges = {'radiusX':(.34,.57),'radiusY':(.24,.48),'angle':(-28,28),'irregularity':(0,.25),'grain':(0,.6),'pebbles':(0,1)}
        colors = ('topColor','subsoilColor','rimColor')
        look = _obj(row['look'], ('label','shape',*colors,*ranges),('groundArt',),'dig appearance')
        _text(look['label'],'dig appearance label')
        _need(look['shape'] in ('round','furrow','rocky'),'Invalid dig appearance shape.')
        for key in colors:
            _need(isinstance(look[key], str) and COLOR.fullmatch(look[key]), 'Invalid dig appearance color.')
        for key,(a,b) in ranges.items():
            _num(look[key],a,b,f'dig appearance {key}')
        if 'groundArt' in look:
            gd = _obj(look['groundArt'],('layerId','surface','subsoil'),label='dig ground art')
            _text(gd['layerId'],'dig ground layer ID')
            for key in ('surface','subsoil'):
                _rect(gd[key], f'dig ground art {key}')
        output['looks'].append({'id':lid,**look})
        more['lookId'] = lid
    return event, more

def _ordinary(prop, params, mode, linked):
    images = prop.get('images',{})
    start = {'image':'asset','media':'start' if 'start' in images else 'base'}
    if 'placement' in images and 'start' not in images:
        start['placementMedia'] = 'placement'
    states = [{'id':'available','visual':start}]
    edges = []
    requested = (prop.get('endSceneOn') or {}).get('when') or params.get('completeOn')
    _need(mode != 'rubbing' or requested in (None, 'complete'), 'Only the formal rubbing episode can complete a cloth prop.')
    if mode != 'rubbing':
        _need(requested in (None,'interact','close'),f'Unsupported {mode} completion: {requested}.')
        if requested is None and mode == 'switch':
            requested = 'interact'
        if requested is None and 'close' in linked:
            requested = 'close'
        if requested is None and 'interact' in linked:
            requested = 'interact'
        if requested is not None:
            complete = {'image':'asset','media':'complete' if 'complete' in images else start['media'],'disabled':True}
            if 'complete' in images:
                complete['retainAfterDeactivation'] = True
            elif 'placementMedia' in start:
                complete['placementMedia'] = start['placementMedia']
            states.append({'id':'complete','visual':complete})
            edges.append({'from':'available','to':'complete','trigger':{'type':FORMAL_TRIGGERS[requested]},
                          **({'consumeInput':True} if requested == 'interact' else {})})
    return {'initialState':'available','states':states,'transitions':edges}

def _references(rows):
    placed = {p['id']:p for p in rows}
    for prop in rows:
        pid, owner = prop['id'], prop['mapId']
        if other := prop.get('approachPropId'):
            _need(other in placed and other!=pid and placed[other]['mapId']==owner,
                  f'Invalid approach prop for {pid}: {other}.')
        for edge in prop['stateMachine']['transitions']:
            t = edge['trigger']
            if t['type']=='prop-event':
                src = t['sourcePropId']
                _need(src in placed and placed[src]['mapId']==owner,
                      f'Prop event source must exist on the same map: {src}.')
            for a in edge.get('actions',()):
                target = placed.get(a['targetPropId'])
                _need(target is not None and target['mapId']==owner and any(
                    dest['trigger'].get('type')=='prop-event' and
                    dest['trigger'].get('sourcePropId')==pid and dest['trigger'].get('eventId')==a['eventId']
                    for dest in target['stateMachine']['transitions']),
                    f"Unresolved prop event {pid} -> {a['targetPropId']}.")

def compile_props(graph, resolve_map, resolve_art):
    """Compile placements; callback resolve_map takes an official map ID."""
    output = {k:[] for k in ('surfaces','looks','assets','placements')}
    props = graph.get('mapObjects',{}).get('props',[])
    by_id = {p['id']:p for p in props}
    _need(len(by_id)==len(props),'Duplicate authored prop ID.')
    raw_recipes = graph.get('playback',{}).get('propRecipes',[])
    recipes={}
    for recipe in _seq(raw_recipes,'formal prop recipes'):
        recipe=_obj(recipe,('propId','type','params'),label='formal prop recipe')
        pid=recipe['propId']
        _need(pid in by_id and pid not in recipes,f'Duplicate or unresolved formal prop recipe: {pid}.')
        recipes[pid]=recipe
    scene_ids = {m['id'] for m in graph['mainStates']} | {
        s['id'] for m in graph['mainStates'] for s in m.get('subStates',())}
    events = graph.get('mapObjects',{}).get('events',())
    for pid,prop in by_id.items():
        try:
            recipe = recipes.get(pid)
            _need(recipe is not None,'Missing formal playback.propRecipes entry.')
            mode=recipe['type']
            _need(mode in TYPES,f'Unsupported formal prop recipe {mode!r}.')
            _need((prop['behavior'] == mode) if mode in ('inspect','switch') else prop['behavior']=='puzzle',
                  'Formal recipe type does not match the prop behavior.')
            params=_obj(recipe['params'],('size',),('collision','description','approachPropId','completeOn','stateMachine','dig','inspectionPuzzles'),
                        'formal prop recipe params')
            size=_obj(params['size'],('width','height'),label='prop footprint size')
            scale=_num(prop.get('scalePercent',100),25,400,'prop scale')/100
            w,h=(_num(size[k],0,4000,'prop footprint',positive=True)*scale for k in ('width','height'))
            _need(w<=4000 and h<=4000,'Scaled prop footprint is too large.')
            x,y=(_num(prop[k],0,1000,'prop bottom centre') for k in ('x','y'))
            _need('collision' in params or prop.get('collisionDisabled') is True,
                  'Author prop collision or explicitly disable it.')
            collision=_collision(params.get('collision',{'type':'none'}))
            hosted=None
            extra={}
            if mode=='dig':
                _need(x-w/2>=0 and x+w/2<=1000 and y-h>=0,'Excavation footprint must fit on its map.')
                hosted,extra=_dig(prop,params.get('dig'),resolve_art,output)
            else:
                _need('dig' not in params,'Only a dig prop accepts excavation values.')
            linked={e['when'] for e in events if e.get('sourceId')==pid}
            machine=params.get('stateMachine')
            if machine is None:
                _need(mode in ('inspect','switch','rubbing'),'Missing authored prop state machine.')
                machine=_ordinary(prop,params,mode,linked)
            _need(mode!='rubbing' or not machine['transitions'],'Rubbing transitions belong to the formal episode.')
            machine=_machine(prop,machine,collision,scene_ids,resolve_art,hosted)
            if mode in ('dig','ritual','soul'):
                kinds={x['trigger']['type'] for x in machine['transitions']}
                required={'dig':'puzzle-completed','ritual':'hold-f','soul':'soul-erasure-completed'}[mode]
                _need(required in kinds,f'{mode} needs its authored {required} transition.')
            end=prop.get('endSceneOn')
            if end and end.get('when') in FORMAL_TRIGGERS and mode!='rubbing':
                need_kinds=FORMAL_TRIGGERS[end['when']]
                _need(any(t['trigger']['type'] in ((need_kinds,) if isinstance(need_kinds,str) else need_kinds)
                          for t in machine['transitions']),
                      'Prop endSceneOn has no corresponding authored state transition.')
            visuals={s['id']:s['visual'] for s in machine['states']}
            final_edges = [e for e in machine['transitions'] if e['trigger']['type'] in (
                'confirm', 'puzzle-completed', 'soul-erasure-completed', 'inspection-closed', 'interact',
            )]
            for state,is_solid in prop.get('collisionByState',{}).items():
                if state=='start':
                    targets=[visuals[machine['initialState']]]
                    if machine['initialState'] not in {e['from'] for e in final_edges}:
                        targets.extend(visuals[e['to']] for e in machine['transitions'] if
                                       e['from']==machine['initialState'] and e['trigger']['type']=='scene-state-entered')
                else:
                    targets=[visuals[e['to']] for e in final_edges]
                _need(bool(targets),f'No prop state for collision override {state}.')
                for visual in targets:
                    visual['collisionOverride']='solid' if _boolean(is_solid,'state collision override') else 'pass'
            height=prop.get('heightMm',0)
            _need(type(height) is int and 0 <= height <= 10000, 'Invalid prop mount height in whole millimetres.')
            r={'id':pid,'mapId':resolve_map(prop.get('mapId',prop.get('backgroundId'))),
               'label':prop['title'],'bounds':{'x':x-w/2,'y':y-h,'width':w,'height':h},
               'heightMm':height,
               'collisionDisabled':_boolean(prop.get('collisionDisabled',False),'collision override'),
               'stateMachine':machine,**extra}
            if 'inspectionPuzzles' in params:
                try:
                    r['inspectionPuzzles']=compile_inspection(
                        params['inspectionPuzzles'], PROP_INSPECTION, mode=mode,
                        kinds={t['trigger']['type'] for t in machine['transitions']},
                        consumes_interaction=any(t['trigger']['type']=='interact' and t.get('consumeInput')
                                                 for t in machine['transitions']),
                        button_scope={'propId': {pid}, 'propState': visuals.keys(), 'sceneState': scene_ids})
                except ValueError as exc:
                    raise PropRecipeError(str(exc)) from exc
            if 'description' in params:r['description']=_text(params['description'],'prop description',2000)
            if 'approachPropId' in params:r['approachPropId']=_text(params['approachPropId'],'approach prop ID')
            # Canonical graph owns these activation limits; a custom machine
            # does not invent a substitute if one side is missing.
            if prop.get('activationStateId') or prop.get('deactivationStateId'):
                aa,dd=prop.get('activationStateId'),prop.get('deactivationStateId')
                _need(aa in scene_ids and dd in scene_ids and aa!=dd,'Missing or invalid prop activation boundaries.')
                r.update(enableOnSceneStates=[aa],disableOnSceneStates=[dd])
            output['placements'].append(r)
        except PropRecipeError as e:
            raise PropRecipeError(f"Prop {prop.get('title',pid)} ({pid}): {e}") from e
    _references(output['placements'])
    return output
