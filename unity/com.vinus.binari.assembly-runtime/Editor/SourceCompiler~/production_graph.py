"""Compile NGS scene topology with no chapter-specific profile or scene template."""
from collections import defaultdict
from hashlib import sha256
from production_map_identity import map_identity

def require(ok,what):
    if not ok: raise ValueError(what)

def only(rows,what):
    require(len(rows)==1,what)
    return rows[0]

def memory_return_groups(memory,mounts,edges,edge_triggers):
    """Same host source + join defines a parallel, all-memories-required group.

    The visible host must wire every return to the shared source (incomplete)
    and forward to the join (complete). Nothing is stored in hidden gameplay
    authoring data; the output is only a resolved runtime predicate.
    """
    by_source=defaultdict(list)
    for episode in memory:
        by_source[episode['stateId']].append(episode['params'])
    for mount in mounts:
        by_source[mount['stateId']].append(mount)
    groups={}
    for source,rows in by_source.items():
        if len(rows)<2:continue
        ids={m['id'] for m in rows}
        returns={m['returnStateId'] for m in rows}
        triggers={m['triggerProp'] for m in rows}
        joins={m['continuationStateId'] for m in rows}
        require(len(ids)==len(returns)==len(triggers)==len(rows) and len(joins)==1,
                'Memories sharing a source need unique return states and trigger props, and one shared continuation: '+source)
        join=next(iter(joins))
        require(source!=join and source not in returns and join not in returns and (source,join) not in edges,
                'A parallel memory group may only enter the continuation through its return states: '+source)
        for ret in returns:
            expected={(ret,source),(ret,join)}
            require({e for e in edges if e[0]==ret}==expected and expected.isdisjoint(edge_triggers),
                    'Author both return links (to the entry and to the continuation): '+ret)
            require(ret not in groups and ret not in by_source,
                    'Parallel memory return may not be another memory source: '+ret)
            groups[ret]=(source,join,sorted(ids))
    return groups

def state_plan(graph,layouts,dialogues,cinematics,prop_states,memory_states=(),mechanics_mounts=(),mechanics_states=()):
    data=graph['playback'];require(data['schemaVersion']=='ngs.scene-playback.v1','Formal playback v1 is required.')
    outer={m['id']:m for m in graph['mainStates']}
    all_states={s['id']:s for m in outer.values() for s in m['subStates']}
    states={k:v for k,v in all_states.items() if k not in memory_states}
    edge_triggers={(e['from'],e['to']):e['trigger'] for m in outer.values() for e in m['subTransitions'] if 'trigger' in e}
    edges={(e['from'],e['to']) for m in outer.values() for e in m['subTransitions']}
    edges.update((outer[e['from']]['exitStateId'],outer[e['to']]['entryStateId']) for e in graph['mainTransitions'])
    start=only([r for r in graph['mapArrivals'] if r['kind']=='start'],'Formal playback needs one persisted start position.')
    start_id=outer[graph['initialMainStateId']]['entryStateId']
    require(start['stateId']==start_id and start_id in states,'Start position does not belong to the first substate.')
    arr={r['stateId']:r for r in graph['mapArrivals'] if r['kind']=='travel'}
    owners={r['stateId']:map_identity(r) for r in graph['mapBindings'] if r['stateId'] in states}
    owners[start_id]=map_identity(start)
    explicit={};initial={};authored_edges={};warps_by_state=defaultdict(list);memory=[];walk_tuning={};walk_targets={};trigger_tuning={}
    for row in data['actions']:
        require(isinstance(row,dict) and set(row)=={'type','stateId','params'} and isinstance(row['params'],dict),'Invalid formal action metadata.')
        state,k,p=row['stateId'],row['type'],row['params']
        require(state in all_states,'Formal action references an unknown scene state: '+str(state))
        if k=='bindState':
            require(set(p)<= {'mapId','initial'} and p.get('mapId') in layouts and state not in explicit and type(p.get('initial',False)) is bool,'Bad or duplicate map owner: '+state)
            require(state not in owners or owners[state]==p['mapId'],'Map owner conflicts with scene binding: '+state)
            explicit[state]=p['mapId']
            if state not in states:continue
            owners[state]=p['mapId']
            if p.get('initial'):
                require(p['mapId'] not in initial,'Several formal first states on one map.')
                initial[p['mapId']]=state
        elif k=='edge':
            require((state,p.get('toStateId')) in edges and (state,p['toStateId']) not in authored_edges,'Bad or duplicate formal transition: '+state)
            authored_edges[state,p['toStateId']]=p
        elif k=='warp':
            require(state in states and set(p)<= {'arrivalStateId','enterStateId','style'} and p.get('arrivalStateId') in arr and p.get('enterStateId') in states,'Warp requires an explicit arrival pin and target state: '+state)
            warps_by_state[state].append(p)
        elif k=='walkTarget':
            require(state in states and state not in walk_targets,'Unsupported or duplicate walk target: '+state)
            required={'mapId','x','y','facing','speedScale'}
            require(required<=p.keys()<=required|{'interactionPropId'}
                    and isinstance(p['mapId'],str)
                    and all(type(p[axis]) is int and 0<=p[axis]<=1000 for axis in ('x','y'))
                    and p['facing'] in ('n','ne','e','se','s','sw','w','nw')
                    and type(p['speedScale']) in (int,float) and 0<p['speedScale']<=1
                    and ('interactionPropId' not in p or isinstance(p['interactionPropId'],str)),
                    'Invalid formal walk target: '+state)
            walk_targets[state]=p
        elif k=='walkTuning':
            require(set(p)=={'speedScale'} and type(p['speedScale']) in (int,float) and 0<p['speedScale']<=1 and state not in walk_tuning,
                    'Invalid formal scripted walk speed.')
            walk_tuning[state]=p['speedScale']
        elif k=='triggerTuning':
            require(set(p)=={'triggerId','range'} and type(p['range']) is int and 8<=p['range']<=360 and p['triggerId'] not in trigger_tuning,
                    'Invalid scene trigger range.')
            trigger_tuning[p['triggerId']]=p['range']
        elif k=='memory':
            memory.append(row)
        else:raise ValueError('Unsupported formal action: '+str(k))
    memory_returns=memory_return_groups(memory,mechanics_mounts,edges,edge_triggers)
    require(not any(a in memory_returns for a,b in authored_edges),'Memory return links cannot also have an action override.')
    require(set(owners)==set(states),'Missing formal map owners: '+', '.join(states[s]['title'] for s in states if s not in owners))
    require(all(id in layouts for id in owners.values()),'Unknown formal map owner.')
    if walk_targets:
        props=graph.get('mapObjects',{}).get('props',[])
        for state,p in walk_targets.items():
            require(p['mapId']==owners[state],'Walk target must use the state map: '+state)
            require(sum(a['type']=='walk' for a in states[state].get('onEnterActions',[]))==1,
                    'Walk target needs exactly one source walk: '+state)
            if 'interactionPropId' in p:
                prop=only([q for q in props if q['id']==p['interactionPropId']],
                          'Walk target requires an existing unique interaction prop: '+state)
                require(map_identity(prop)==p['mapId'],'Walk interaction prop must use the state map: '+state)
    initial.setdefault(owners[start_id],start_id)
    for id in mechanics_states:
        if id in owners:
            owner=owners[id]
            require(owner not in initial or initial[owner]==id,'A mechanics destination needs a separate logical map: '+owner)
            initial[owner]=id
    require(initial[owners[start_id]]==start_id,'First scene state differs from the start position.')
    for owner in owners.values():require(owner in initial,'Missing initial state for map '+owner)
    def runtime(id):return layouts[id].runtime_id
    route=[];fades={}
    for x in graph.get('mapWarps',[]):
        require(x['from'] in layouts and x['to'] in layouts,'Unresolved ordinary warp map.')
        route.append({'id':x['id'],'from':runtime(x['from']),'to':runtime(x['to']),'point':x['point'],'arrival':{**x['arrival'],'direction':x['facing']},'range':x['range']})
        fades[x['id']]=x.get('fade',{'outMs':240,'inMs':280})
    machines={map_id:{'mapId':runtime(map_id),'initialState':initial[map_id],'states':[id for id in states if owners[id]==map_id],
                      'transitions':[],'actions':[],'stateOptions':[],'portalGates':[]} for map_id in dict.fromkeys(owners.values())}
    warp_actions={}
    full_heading=dict(zip('n ne e se s sw w nw'.split(),'north north-east east south-east south south-west west north-west'.split()))
    for id,s in states.items():
        owner=owners[id];m=machines[owner]
        if s.get('movementLocked'):m['stateOptions'].append({'stateId':id,'lockMovement':True})
        actions=[]
        for a in s.get('onEnterActions',[]):
            k=a['type']
            if k=='align':
                require(id in arr,'Align has no saved position: '+id)
                point=arr[id]
                if map_identity(point)==owner:
                    # An explicit same-map warp is the same data-defined effect as a cross-map one.
                    wid='portal-'+sha256(('align:'+id).encode()).hexdigest()[:28]
                    fades[wid]=point.get('fade',{'outMs':240,'inMs':280})
                    route.append({'id':wid,'from':runtime(owner),'to':runtime(owner),'arrival':{'x':point['x'],'y':point['y'],'direction':point['facing']},'sceneOnly':True})
                    actions.append({'type':'align','warpId':wid,'warpFadeOutSeconds':fades[wid]['outMs']/1000,'fadeInSeconds':fades[wid]['inMs']/1000})
                else:require(any(q.get('enterStateId')==id for rr in warps_by_state.values() for q in rr),'Cross-map align is missing its formal warp: '+id)
            elif k=='dialogue':require(id in dialogues,'Scene dialogue action has no published range: '+id)
            elif k=='walk':
                if target:=walk_targets.get(id):
                    q={'type':'walk-to-point','targetX':target['x'],'targetY':target['y'],
                       'direction':target['facing'],'speedScale':target['speedScale']}
                    if 'interactionPropId' in target:q['interactionPropId']=target['interactionPropId']
                    actions.append(q)
                    continue
                require(id in walk_tuning,'Scripted walk needs an authored speed: '+id)
                actions.append({'type':'walk','durationSeconds':a['durationMs']/1000,'direction':full_heading[a['direction']],'speedScale':walk_tuning[id]})
            elif k in ('fadeIn','fadeOut'):actions.append({'type':'fade-in' if k=='fadeIn' else 'fade-out','durationSeconds':a['durationMs']/1000})
            else:raise ValueError('Unsupported authored scene action: '+k)
        if id in cinematics:actions.append(cinematics[id])
        if id in dialogues and id not in mechanics_states:
            group,mode=dialogues[id];actions.append({'type':'play-dialogue','mode':mode,'dialogueId':group,'groupId':group})
        for i,p in enumerate(warps_by_state[id]):
            point=arr[p['arrivalStateId']];to=p['enterStateId']
            require(owners[to]==map_identity(point),'Warp destination state must belong to the pinned arrival map.')
            wid='portal-'+sha256(('warp:'+id+':'+str(i+1)).encode()).hexdigest()[:28]
            route.append({'id':wid,'from':runtime(owner),'to':runtime(owners[to]),'arrival':{'x':point['x'],'y':point['y'],'direction':point['facing']},'sceneOnly':True})
            fade=point.get('fade',{'outMs':240,'inMs':280});fades[wid]=fade
            actions.append({'type':'warp','warpId':wid,'arrivalStateId':to,'authoredTiming':True,'style':p.get('style',''),
                            'warpFadeOutSeconds':fade['outMs']/1000,'fadeInSeconds':fade['inMs']/1000})
            warp_actions[id,to]=wid
        for i,q in enumerate(actions):q['actionId']='action-'+id+'-'+str(i+1)
        if actions:m['actions'].append({'stateId':id,'onEnter':actions,'onExit':[]})
    triggers=[]
    for obj in graph['mapObjects'].get('stateWarps',[]):
        require(obj['id'] in trigger_tuning,'Scene trigger needs an authored range: '+obj['id'])
        row={**obj,'mapId':runtime(map_identity(obj)),'range':trigger_tuning[obj['id']]};row.pop('backgroundId',None);triggers.append(row)
    actions_for={b['stateId']:b['onEnter'] for m in machines.values() for b in m['actions']}
    for a,b in sorted(edges):
        if a in memory_returns or a in mechanics_states or b in mechanics_states or any((a,b)==(m['returnStateId'],m['continuationStateId']) for m in mechanics_mounts) or a in memory_states or b in memory_states or any((a,b)==(m['params']['returnStateId'],m['params']['continuationStateId']) for m in memory):continue
        trigger=edge_triggers.get((a,b))
        if owners[a]!=owners[b]:
            require(trigger is None,'Cross-map edge cannot use a same-scene signal: '+states[a]['title'])
            require((a,b) in warp_actions,'Missing explicit cross-map transition: '+states[a]['title']+' → '+states[b]['title']);continue
        row={'from':a,'to':b};spec=authored_edges.get((a,b))
        mapped=[{'propId':p['id'],'stateId':prop_states[p['id']]} for p in graph['mapObjects']['props']
                if p.get('endSceneOn',{}).get('stateId')==a and p['id'] in prop_states]
        event=next((e for e in graph['mapObjects'].get('events',[]) if (e['from'],e['to'])==(a,b)),None)
        # Explicit graph signals are authoritative and never fall back to a hidden action.
        if trigger is not None:
            k=trigger.get('type')
            if k=='prop-state':
                pid=trigger.get('propId')
                prop=next((p for p in graph['mapObjects']['props'] if p['id']==pid),None)
                require(prop is not None and map_identity(prop)==owners[a] and isinstance(trigger.get('state'),str),
                        'Unbound same-map prop state: '+states[a]['title'])
                row['whenAll']=[{'propId':pid,'stateId':trigger['state']}]
            elif k=='dialogue-complete':
                complete=[q for q in actions_for.get(a,[]) if q['type']=='play-dialogue']
                require(len(complete)==1,'Dialogue completion has no matching dialogue: '+states[a]['title'])
                row['onActionCompleted']=complete[0]['actionId']
            else:
                raise ValueError('No runtime emitter for '+str(k)+' outside a scoped puzzle: '+states[a]['title'])
        # Required completion count comes from the separately authored prop conditions.
        elif spec:
            k=spec.get('when')
            if k=='props':
                criteria=spec.get('propStates') or mapped;require(criteria,'Empty formal prop condition: '+a);row['whenAll']=criteria
            elif k=='complete':
                q=actions_for.get(a,[]);require(q,'Action completion has no action: '+a);row['onActionCompleted']=q[-1]['actionId']
            elif k in ('propInteracted','propClosed','stateWarp','portal','zone'):
                field={'propInteracted':'onPropInteracted','propClosed':'onPropClosed','stateWarp':'onSelfPortalUsed','portal':'onPortalUsed','zone':'onZoneEntered'}[k]
                row[field]=spec['triggerId']
            elif k=='auto':row['automatic']=True
            else:raise ValueError('Invalid transition trigger: '+str(k))
        elif event and event['when'] in ('interact','close'):
            row['onPropInteracted' if event['when']=='interact' else 'onPropClosed']=event['sourceId']
        elif mapped and sum(1 for x,y in edges if x==a)==1:row['whenAll']=mapped
        elif actions_for.get(a) and sum(1 for x,y in edges if x==a)==1:row['onActionCompleted']=actions_for[a][-1]['actionId']
        else:raise ValueError('Missing formal transition condition: '+states[a]['title']+' → '+states[b]['title'])
        machines[owners[a]]['transitions'].append(row)
    for episode in memory:
        src=episode['stateId']; cfg=episode['params']; cont=cfg['returnStateId']
        require(src in owners and cont in owners and owners[src]==owners[cont],'Memory continuation must return to its origin map.')
        # Existing generic memory runner sends inspection-closed once after
        # it returns, not when entering or leaving a normal prop preview.
        machines[owners[src]]['transitions'].append({'from':src,'to':cont,'onPropClosed':cfg['triggerProp']})
        after=cfg['continuationStateId']
        if cont in memory_returns or any(m['stateId']==cont and m['continuationStateId']==after for m in mechanics_mounts):continue
        spec=authored_edges.get((cont,after))
        require(spec and spec['when']=='propClosed','Memory return must author the next inspection before its continuation.')
        machines[owners[cont]]['transitions'].append({'from':cont,'to':after,'onPropClosed':spec['triggerId']})
    for m in mechanics_mounts:
        a,b,c=(m[k] for k in ('stateId','returnStateId','continuationStateId'))
        require(a in owners and owners[a]==owners.get(b)==owners.get(c),'Puzzle mount return must use its origin map.')
        machines[owners[a]]['transitions'].append({'from':a,'to':b,'onPropClosed':m['triggerProp']})
        if b not in memory_returns:
            machines[owners[a]]['transitions'].append({'from':b,'to':c,'automatic':True})
    for ret,(source,join,required) in sorted(memory_returns.items()):
        require(owners[source]==owners[ret]==owners[join],'Shared memory host return link crosses a map: '+ret)
        machines[owners[ret]]['transitions'].extend([
            {'from':ret,'to':join,'requiredMemories':required,'whenMemoriesComplete':True},
            {'from':ret,'to':source,'requiredMemories':required}])
    return {'labels':[{'id':id,'title':s['title']} for id,s in all_states.items()],'memory':memory,'triggers':triggers,
            'start':start,'routes':route,'fades':fades,'machines':list(machines.values())}
