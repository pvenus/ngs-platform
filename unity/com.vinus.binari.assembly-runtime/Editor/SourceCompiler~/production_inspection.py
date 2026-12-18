"""Validate and copy the ordered inspection stages for Unity playback."""
from math import isfinite
import re

SCHEMA = 'ngs.inspection-puzzles.v1'
COMPOSITION_SCHEMA = 'ngs.inspection-puzzles.v2'
SINGLE_FOCUS_SCHEMA = 'ngs.inspection-puzzles.v3'
PROP_INSPECTION = {
    'detail': frozenset({'focus-image'}),
    'focused': frozenset({'draw-strokes', 'excavate', 'erase-spirit', 'confirm-ritual', 'rub'}),
    'afterClose': frozenset({'inspection-closed', 'confirm'}),
}
MARKET_INSPECTION = {
    'detail': frozenset({'focus-image', 'buy', 'put-down'}),
    'focused': frozenset({'rub'}),
    'afterClose': frozenset({'memory-completed'}),
}


def compile_inspection(value, stages, *, mode=None, kinds=(), consumes_interaction=False, button_scope=None):
    if type(value) is dict and value.get('schemaVersion') == SINGLE_FOCUS_SCHEMA:
        return compile_single_focus(value, stages, mode, kinds, consumes_interaction, button_scope)
    if type(value) is dict and value.get('schemaVersion') == COMPOSITION_SCHEMA:
        return compile_composition(value, stages, mode, kinds, consumes_interaction)
    name = 'inspection puzzles'
    required = {'schemaVersion', *stages}
    if type(value) is not dict or not required <= value.keys() <= required | {'rubbing'}:
        raise ValueError(f'Invalid {name}: expected schemaVersion, detail, focused and afterClose.')
    if value['schemaVersion'] != SCHEMA:
        raise ValueError(f'Invalid {name} schemaVersion.')
    result = {'schemaVersion': SCHEMA}
    for stage, allowed in stages.items():
        items = value[stage]
        if type(items) is not list:
            raise ValueError(f'Invalid {name} {stage}: array required.')
        seen = set()
        for item in items:
            if not isinstance(item, str) or item not in allowed:
                raise ValueError(f'Unknown {name} action in {stage}: {item!r}.')
            if item in seen:
                raise ValueError(f'Duplicate {name} action in {stage}: {item!r}.')
            seen.add(item)
        result[stage] = list(items)
    rubbing_actions = {'rub', 'excavate', 'draw-strokes'}.intersection(result['focused'])
    if len(rubbing_actions) > 1 and ('rubbing' in value or 'rub' in rubbing_actions):
        raise ValueError('Inspection has ambiguous focused rubbing actions.')
    if stages == PROP_INSPECTION and 'rub' in rubbing_actions and (
        'rubbing' not in value or 'erase-spirit' in result['focused']
    ):
        raise ValueError('World rubbing needs its own focused interaction and explicit settings.')
    if 'rubbing' in value:
        if not rubbing_actions:
            raise ValueError('Rubbing settings require a focused rubbing action.')
        adapter, = rubbing_actions
        result['rubbing'] = compile_rubbing(value['rubbing'], adapter, stages == PROP_INSPECTION)
        if 'focus-image' not in result['detail']:
            result['detail'].insert(0, 'focus-image')
    return result


def compile_rubbing(value, adapter, world, *, composition=False):
    required = {'input', 'gauge', 'completion'}
    if type(value) is not dict or not required <= value.keys() <= required | {'seconds','effects','progress'}:
        raise ValueError('Invalid rubbing settings: expected input, gauge, completion and optional seconds.')
    if value['input'] not in ('pressed', 'free-pointer'):
        raise ValueError('Invalid rubbing input.')
    gauge = value['gauge']
    if gauge not in ('cursor-ring', 'hidden', 'drawn-strokes'):
        raise ValueError('Invalid rubbing gauge.')
    if not composition and gauge == 'drawn-strokes' and adapter != 'draw-strokes':
        raise ValueError('Drawn-strokes gauge requires the draw-strokes adapter.')
    def particles(key):
        rows=value.get(key,[])
        if type(rows) is not list:
            raise ValueError(f'Invalid rubbing {key}: array required.')
        if len(rows)>1:
            raise ValueError(f'Select at most one rubbing particle preset for {key}.')
        for effect in rows:
            if type(effect) is not dict or set(effect)!={'type','preset'} or (
                effect['type']!='particles' or effect['preset'] not in ('soft','rough')
            ):
                raise ValueError(f'Invalid rubbing particle effect in {key}.')
        return [dict(r) for r in rows]
    result = {'input': value['input'], 'gauge': gauge, 'completion': particles('completion')}
    if 'effects' in value:
        result['effects']=particles('effects')
    if 'progress' in value:
        if adapter == 'excavate':
            raise ValueError('Excavation uses automatic scoops, not continuous rubbing progress.')
        progress=value['progress']
        if type(progress) is not dict or set(progress)!={'target','risePerSecond','autoDecay','decayPerSecond'} or type(progress['autoDecay']) is not bool:
            raise ValueError('Invalid rubbing progress: target, risePerSecond, autoDecay and decayPerSecond are required.')
        for key in ('target','risePerSecond','decayPerSecond'):
            number=progress[key]; minimum=0.000001 if key!='decayPerSecond' or progress['autoDecay'] else 0
            if type(number) not in (float,int) or not isfinite(number) or not minimum<=number<=1e9:
                raise ValueError(f'Invalid rubbing progress number: {key}.')
        result['progress']=dict(progress)
    if 'seconds' in value:
        seconds = value['seconds']
        if adapter == 'excavate':
            raise ValueError('Excavation completion is depth-driven, not time-driven.')
        if type(seconds) not in (int, float) or not 0.25 <= seconds <= 60 or not isfinite(seconds):
            raise ValueError('Rubbing seconds must be between 0.25 and 60.')
        result['seconds'] = seconds
    elif world and adapter == 'rub':
        result['seconds'] = 3.25
    return result


def compile_composition(value, stages, mode, kinds, consumes_interaction):
    if set(value) != {'schemaVersion', *stages}:
        raise ValueError('Invalid inspection composition fields.')
    world = stages == PROP_INSPECTION
    adapter = {'inspect': 'rub', 'ritual': 'draw-strokes', 'dig': 'excavate'}.get(mode) if world else 'rub'
    result = {'schemaVersion': SCHEMA}
    settings = None
    for stage, allowed in stages.items():
        if type(value[stage]) is not list:
            raise ValueError(f'Invalid inspection composition {stage}: array required.')
        result[stage] = []
        seen = set()
        for node in value[stage]:
            kind = node.get('type') if type(node) is dict else None
            rubbing = kind == 'rubbing' and stage == 'focused'
            if not isinstance(kind, str) or set(node) not in (
                ({'type'}, {'type','settings'}) if rubbing else ({'type'},)
            ):
                raise ValueError(f'Invalid inspection composition action in {stage}.')
            if kind in seen:
                raise ValueError(f'Duplicate inspection composition action in {stage}: {kind}.')
            seen.add(kind)
            if rubbing:
                if adapter is None or (world and consumes_interaction):
                    raise ValueError('Focused rubbing requires an inspectable prop with a supported formal recipe.')
                if 'settings' in node:
                    settings = compile_rubbing(node['settings'], adapter, world, composition=True)
                elif world and adapter == 'rub':
                    raise ValueError('Generic focused rubbing requires explicit settings.')
                result[stage].append(adapter)
            else:
                palette = {'confirm-ritual','erase-spirit'} & allowed if stage == 'focused' else allowed
                if kind not in palette:
                    raise ValueError(f'Unknown inspection composition action in {stage}: {kind}.')
                if kind == 'confirm-ritual' and 'confirm' not in kinds:
                    raise ValueError('Confirm ritual requires a formal confirm transition.')
                if kind == 'erase-spirit' and 'soul-erasure-completed' not in kinds:
                    raise ValueError('Erase spirit requires a formal soul-erasure-completed transition.')
                if stage == 'focused' and consumes_interaction:
                    raise ValueError('Focused actions require an inspectable prop.')
                result[stage].append(kind)
    if world and adapter == 'draw-strokes' and 'confirm' in kinds and (
        'draw-strokes' in result['focused'] and 'confirm-ritual' not in result['focused']
    ):
        result['autoConfirmRitual'] = True
    if result['focused'] and 'focus-image' not in result['detail']:
        result['detail'].insert(0, 'focus-image')
    if settings is not None:
        result['rubbing'] = settings
    return result


def compile_single_focus(value, stages, mode, kinds, consumes_interaction, button_scope):
    required = {'schemaVersion', *stages}
    if not required <= value.keys() <= required | {'buttons'}:
        raise ValueError('Invalid single-focus inspection fields.')
    node = value['focused']
    focused = []
    after = None
    if node is not None:
        if type(node) is not dict:
            raise ValueError('Select at most one focused puzzle.')
        if node == {'type': 'erase-spirit'}:
            focused = [node]
        elif node.get('type') == 'rubbing' and set(node) in (
            {'type','after'}, {'type','after','settings'},
        ):
            after = node['after']
            if type(after) is not dict or (
                after != {'mode':'auto-close'} and not (
                    set(after) == {'mode','action'} and after['mode'] == 'wait'
                    and after['action'] in ('none','confirm-ritual')
                )
            ):
                raise ValueError('Invalid rubbing completion: choose auto-close or wait with an action.')
            focused = [{key: val for key,val in node.items() if key != 'after'}]
            if after.get('action') == 'confirm-ritual':
                if mode != 'ritual' or 'confirm' not in kinds:
                    raise ValueError('Wait to confirm requires a formal ritual confirm transition.')
                focused.append({'type':'confirm-ritual'})
        else:
            raise ValueError('Invalid focused puzzle.')
    result = compile_composition({**{k:v for k,v in value.items() if k != 'buttons'}, 'focused': focused}, stages, mode, kinds, consumes_interaction)
    if after is not None:
        result['rubAfterMode'] = after['mode']
        if after['mode'] == 'wait':
            result['rubWaitAction'] = after['action']
            result.pop('autoConfirmRitual', None)
    if value.get('buttons') is not None:
        result['buttons'] = compile_buttons(value['buttons'], stages == MARKET_INSPECTION, button_scope)
    return result


def compile_buttons(rows, market, scope):
    if type(rows) is not list:
        raise ValueError('Inspection buttons must be an array.')
    scope = scope or {}
    ids = set()
    indices = set()
    escape = False
    output = []

    def token(value):
        return isinstance(value,str) and re.fullmatch(r'[a-zA-Z0-9_.-]{1,160}', value) and value not in ('.','..')

    allowed = {'id','label','escape','visibleWhen','enabledWhen','action','dimEvents','index','initialState'}
    condition_keys = {'propId','propState','sceneState'} | ({'puzzleType'} if market else set())
    actions = {'set-prop-state','close-detail'} | ({'market-buy','market-put-down','set-button-state'} if market else set())
    for row in rows:
        if type(row) is not dict or not {'id','label','action'} <= row.keys() <= allowed:
            raise ValueError('Invalid inspection button fields.')
        id, label = row['id'], row['label']
        if not token(id) or id in ids or not isinstance(label,str) or not label.strip() or len(label)>120 or not label.isprintable():
            raise ValueError('Invalid inspection button ID/label or duplicate ID.')
        ids.add(id)
        indexed = 'index' in row
        if indexed:
            index = row['index']
            if type(index) is not int or not 1 <= index <= 9999 or index in indices:
                raise ValueError(f'Invalid or duplicate inspection button index on {id}.')
            indices.add(index)
        if 'escape' in row:
            if type(row['escape']) is not bool or (row['escape'] and escape):
                raise ValueError('Only one inspection button can handle Escape.')
            escape = escape or row['escape']
        button = dict(row)
        for name in ('visibleWhen','enabledWhen'):
            if name not in row:
                continue
            condition = row[name]
            if type(condition) is not dict or not condition.keys() <= condition_keys:
                raise ValueError(f'Invalid {name} fields on button {id}.')
            for key, value in condition.items():
                if not token(value) or (key in scope and value not in scope[key]):
                    raise ValueError(f'Invalid {name}.{key} on button {id}.')
            button[name] = dict(condition)
        action = row['action']
        kind = action.get('type') if type(action) is dict else None
        if not isinstance(kind,str) or kind not in actions:
            raise ValueError(f'Unsupported inspection button action on {id}.')
        if kind == 'set-button-state':
            if not indexed or set(action) != {'type','stateId'} or not token(row.get('initialState')) or not token(action.get('stateId')) or row['initialState']==action['stateId']:
                raise ValueError(f'Button state action needs an index and distinct initial and click states on {id}.')
        elif 'initialState' in row:
            raise ValueError(f'Initial state belongs only to a stateful button on {id}.')
        elif kind == 'set-prop-state':
            if set(action) != {'type','stateId'} or not token(action['stateId']) or (
                not market and action['stateId'] not in scope.get('propState',())
            ):
                raise ValueError(f'Unknown inspection button state target on {id}.')
        elif set(action) != {'type'}:
            raise ValueError(f'Unexpected inspection button action arguments on {id}.')
        button['action'] = dict(action)
        if 'dimEvents' in row:
            events = row['dimEvents']
            if type(events) is not list or len(events)>120:
                raise ValueError(f'Invalid dim events on button {id}.')
            seen_events = set()
            compiled_events = []
            event_keys = {'targetPropId','when','dimmed'} | ({'targetIndex'} if indexed else set())
            for event in events:
                if type(event) is not dict or set(event) != event_keys or type(event['dimmed']) is not bool:
                    raise ValueError(f'Invalid dim event on button {id}.')
                if indexed and (type(event['targetIndex']) is not int or event['targetIndex'] != index):
                    raise ValueError(f'Dim event targetIndex must match its button index on {id}.')
                target = event['targetPropId']
                if not token(target) or target not in scope.get('propId',()) or (
                    'dimTargetPropId' in scope and target != scope['dimTargetPropId']
                ):
                    raise ValueError(f'Unknown dim event target prop on button {id}.')
                when = event['when']
                event_type = when.get('type') if type(when) is dict else None
                source = None
                if event_type == 'prop-state-entered' and set(when) == {'type','propId','stateId'}:
                    source = when['propId']
                    if not token(source) or source not in scope.get('propId',()):
                        raise ValueError(f'Unknown dim event source prop on button {id}.')
                    state = when['stateId']
                    if not token(state) or (not market and state not in scope.get('propState',())):
                        raise ValueError(f'Unknown dim event source prop state on button {id}.')
                elif event_type == 'scene-state-entered' and set(when) == {'type','stateId'}:
                    state = when['stateId']
                    if not token(state) or state not in scope.get('sceneState',()):
                        raise ValueError(f'Unknown dim event scene state on button {id}.')
                else:
                    raise ValueError(f'Invalid dim event source on button {id}.')
                key = (target,event_type,source,state)
                if key in seen_events:
                    raise ValueError(f'Duplicate dim event on button {id}.')
                seen_events.add(key)
                compiled_events.append({**event,'when':dict(when)})
            button['dimEvents'] = compiled_events
        output.append(button)
    return output
