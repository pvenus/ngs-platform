"""Compile an explicitly authored memory action without reading a legacy recipe or fixture."""
from copy import deepcopy
from production_inspection import MARKET_INSPECTION, SINGLE_FOCUS_SCHEMA, compile_inspection
import re

def need(value,message):
    if not value:
        raise ValueError('Memory action: '+message)

def key(value):
    return isinstance(value,str) and re.fullmatch(r'[a-zA-Z0-9_.-]{1,160}',value) and value not in ('.','..')

def map_identity(row):
    return row.get('mapId') or row.get('backgroundId')

def indexed(rows):
    out={}
    for row in rows:
        i=row['id']
        need(key(i) and i not in out,'invalid or duplicate ID '+str(i))
        out[i]=row
    return out

def project_puzzle_scenes(graph, mounts=()):
    """Resolve authored puzzle frames into a private execution graph.

    This projection is not written back to the catalog. Compiler consumers can
    use their common state, arrival and dialogue resolvers without imposing the
    old host/editor layout or a second definition of the puzzle's transitions.
    """
    if 'puzzleScenes' not in graph:
        need(not any(a.get('type')=='memory' and 'puzzleSceneId' in a.get('params',{})
                     for a in graph['playback']['actions']), 'missing puzzle scene frames')
        return graph
    result=deepcopy(graph)
    frames=result.pop('puzzleScenes')
    need(type(frames) is list and bool(frames),'puzzleScenes must be a nonempty list')
    by_frame={}
    hosted={}
    main_ids=set()
    for m in result['mainStates']:
        name=m['id']
        need(key(name) and name not in main_ids,'invalid or duplicate host main state '+str(name))
        main_ids.add(name)
        for state in m['subStates']:
            id=state['id']
            need(key(id) and id not in hosted,'invalid or duplicate host substate '+str(id))
            hosted[id]=m
    need(not main_ids.intersection(hosted),'main and substate IDs must not alias')
    all_states=set(hosted)|main_ids
    host_targets={(m['id'],e['from'],e['to']) for m in result['mainStates'] for e in m['subTransitions']}
    need(len(host_targets)==sum(len(m['subTransitions']) for m in result['mainStates']),'duplicate host transition')
    need(all(a in hosted and b in hosted and hosted[a]['id']==m==hosted[b]['id'] for m,a,b in host_targets),
         'host transition crosses into a puzzle frame or another host')
    global_edges=result['mainTransitions']
    need(all(e['from'] in main_ids and e['to'] in main_ids for e in global_edges),
         'main transition cannot cross into a puzzle frame')
    need(len({(e['from'],e['to']) for e in global_edges})==len(global_edges),'duplicate main transition')
    dialogue_owner=set()
    for b in result.get('dialogueBindings',[]):
        id=b['stateId']
        need(id in hosted and id not in dialogue_owner,'duplicate or non-host dialogue in the host scene')
        dialogue_owner.add(id)
    puzzle_shape={'id','title','entryStateId','completionStateId','states','transitions','dialogueBindings','puzzle'}
    market_shape={'graphControl','coins','props','inspection','stateBridge','noticeStates'}
    for f in frames:
        need(type(f) is dict and puzzle_shape<=set(f)<=puzzle_shape|{'reactions'} and key(f['id']) and f['id'] not in by_frame and
             f['id'] not in all_states and type(f['title']) is str and bool(f['title'].strip()),
             'invalid or duplicate puzzle scene frame')
        by_frame[f['id']]=f
        need(type(f['states']) is list and all(type(s) is dict and key(s.get('id')) and 'parentId' not in s
                for s in f['states']),'puzzle scene cards cannot be linked to a host parent')
        cards=indexed(f['states'])
        need(not ({f['id']}|cards.keys())&all_states and f['id'] not in cards,
             'puzzle scene card ID already belongs to a host or another puzzle: '+f['id'])
        all_states.update(cards)
        all_states.add(f['id'])
        need(f['entryStateId'] in cards and f['completionStateId'] in cards and f['entryStateId']!=f['completionStateId'],
             'puzzle frame is missing an internal entry or completion: '+f['id'])
        need(type(f['transitions']) is list and all(type(e) is dict and set(e)=={'from','to','trigger'} and
                key(e['from']) and key(e['to']) and e['from'] in cards and e['to'] in cards and e['from']!=e['to']
                and type(e['trigger']) is dict for e in f['transitions']),
             'puzzle transition leaves its frame or is missing a visible trigger: '+f['id'])
        need(len({(e['from'],e['to']) for e in f['transitions']})==len(f['transitions']),
             'duplicate puzzle transition: '+f['id'])
        need(type(f['dialogueBindings']) is list and all(type(b) is dict and key(b.get('stateId')) and b['stateId'] in cards
                for b in f['dialogueBindings']),
             'puzzle dialogue is bound outside its frame: '+f['id'])
        for b in f['dialogueBindings']:
            id=b['stateId']
            need(id not in dialogue_owner,'duplicate puzzle dialogue binding: '+id)
            dialogue_owner.add(id)
        puzzle=f['puzzle']
        need(type(puzzle) is dict and set(puzzle)=={'type','params'} and puzzle['type']=='market' and
             type(puzzle['params']) is dict and set(puzzle['params'])==market_shape and puzzle['params']['graphControl'] is True,
             'unsupported independent puzzle definition: '+f['id'])
    # Resolve local reaction references only after collecting all real state IDs.
    for f in frames:
        if 'reactions' not in f:continue
        cards={s['id'] for s in f['states']}
        rows=f['reactions']
        need(type(rows) is list and not f['puzzle']['params']['stateBridge'].get('previewRoles'),
             'a scoped reaction list replaces the legacy preview roles')
        seen=set()
        for r in rows:
            need(type(r) is dict and set(r)=={'id','title','stateId','trigger','dialogue'} and
                 key(r['id']) and r['id'] not in all_states and isinstance(r['title'],str) and r['title'].strip() and
                 key(r['stateId']) and r['stateId'] in cards and r['stateId']!=f['completionStateId'],
                 'invalid scoped reaction in '+f['id'])
            all_states.add(r['id'])
            t=r['trigger'];d=r['dialogue']
            need(type(t) is dict and key(t.get('propId')) and type(d) is dict and
                 set(d)=={'presentation','lines'} and d['presentation']=='portrait' and
                 type(d['lines']) is list and bool(d['lines']),'invalid reaction trigger or dialogue')
            if t.get('type')=='prop-state':
                need(set(t)=={'type','propId','state'} and key(t['state']),'invalid reaction prop state')
                token=(r['stateId'],t['propId'],'prop-state',t['state'])
            else:
                stateful=t.get('type')=='prop-button-state'
                fields={'type','propId','buttonIndex'}|({'state'} if stateful else set())
                need(t.get('type') in ('prop-button','prop-button-state') and fields<=set(t)<=fields|(set() if stateful else {'propState'}) and
                     type(t['buttonIndex']) is int and 1<=t['buttonIndex']<=9999 and
                     (not stateful or key(t['state'])) and ('propState' not in t or key(t['propState'])),
                     'invalid reaction button index, output state or condition')
                token=(r['stateId'],t['propId'],t['type'],t['buttonIndex'],t.get('state'),t.get('propState'))
            need(token not in seen,'ambiguous reaction event in '+f['id'])
            seen.add(token)
    used_frames=set()
    seen_memory_ids=set()
    used_sources=set()
    used_returns=set()
    mount_shape={'id','puzzleSceneId','triggerProp','returnStateId','continuationStateId'}
    for a in result['playback']['actions']:
        if a['type']!='memory':continue
        p=a['params']
        need(key(p.get('id')) and p['id'] not in seen_memory_ids,'invalid or duplicate memory episode')
        seen_memory_ids.add(p['id'])
        if 'puzzleSceneId' not in p:continue
        need(mount_shape<=set(p)<=mount_shape|{'gatedPortals'},'pure puzzle scene mount contains hidden puzzle data')
        scope=p['puzzleSceneId']
        need(key(scope) and scope in by_frame and scope not in used_frames,'unresolved or duplicate puzzle scene mount: '+str(scope))
        used_frames.add(scope)
        source,returned,continuation=a['stateId'],p['returnStateId'],p['continuationStateId']
        need(all(key(x) and x in hosted for x in (source,returned,continuation)) and
             len({source,returned,continuation})==3 and hosted[source] is hosted[returned] is hosted[continuation],
             'puzzle mount, return and continuation must belong to the same host: '+scope)
        need(source not in used_returns and returned not in used_returns|used_sources,
             'duplicate or aliased puzzle mount return: '+scope)
        used_sources.add(source)
        used_returns.add(returned)
        host=hosted[source]
        need((host['id'],returned,continuation) in host_targets or any(
            m['stateId']==returned and m['continuationStateId']==continuation for m in mounts),
            'missing host return continuation: '+scope)
        need(key(p['triggerProp']) and type(p.get('gatedPortals',[])) is list and
             all(key(x) for x in p.get('gatedPortals',[])),'invalid mount prop or portal binding: '+scope)
        f=by_frame[scope]
        entry,done=f['entryStateId'],f['completionStateId']
        # Keep the legacy runtime label order for a mounted subtree: primary
        # path through completion, host return, then visual response branches.
        i=next(i for i,st in enumerate(host['subStates']) if st['id']==returned)
        j=next(j for j,st in enumerate(f['states']) if st['id']==done)+1
        host['subStates'][i:i+1]=f['states'][:j]+[host['subStates'][i]]+f['states'][j:]
        host['subTransitions'].extend(f['transitions'])
        host['subTransitions'].extend(({'from':source,'to':entry},{'from':done,'to':returned}))
        result.setdefault('dialogueBindings',[]).extend(f['dialogueBindings'])
        if 'reactions' in f:
            # Reuse the published dialogue resolver by lookup ID. Reaction IDs
            # are never projected as states or as routing edges.
            result['dialogueBindings'].extend({'id':'reaction-dialogue-'+r['id'],'stateId':r['id'],
                                                'trigger':'onEnter',**r['dialogue']} for r in f['reactions'])
        a['params']={**{k:v for k,v in p.items() if k!='puzzleSceneId'},**f['puzzle']['params'],
                     'entryStateId':entry,'completionStateId':done,
                     **({'scopedReactions':f['reactions']} if 'reactions' in f else {})}
    need(used_frames==by_frame.keys(),'unmounted puzzle scene frame: '+', '.join(sorted(by_frame.keys()-used_frames)))
    return result

def scene_graph_plan(p, graph):
    """Project the authored graph without consulting the legacy episode recipe."""
    authored=indexed([s for m in graph['mainStates'] for s in m['subStates']])
    entry,done,returned=(p[k] for k in ('entryStateId','completionStateId','returnStateId'))
    need(len({entry,done,returned})==3 and {entry,done,returned}<=authored.keys(),'missing market entry, completion or return state')
    edges=[e for m in graph['mainStates'] for e in m['subTransitions']]
    owned={entry}
    queue=[entry]
    while queue:
        source=queue.pop()
        if source==done:continue
        lines=[e for e in edges if e['from']==source]
        need(bool(lines),'missing outgoing scene edge from '+authored[source]['title'])
        for e in lines:
            dest=e['to']
            need(dest in authored and dest not in (returned,p['continuationStateId']) and type(e.get('trigger')) is dict,
                 'unbound transition: '+authored[source]['title']+' → '+authored.get(dest,{}).get('title',str(dest)))
            if dest not in owned:owned.add(dest);queue.append(dest)
    need(done in owned,'market completion is disconnected from entry')
    transitions=[e for e in edges if e['from'] in owned and e['from']!=done]
    need(all(e['to'] in owned for e in transitions),'transition leaves market graph')
    return authored,owned,transitions

def memory_owned_states(action,graph=None):
    p=action['params']
    if p.get('graphControl') is True:
        return scene_graph_plan(p,graph)[1]|{p['returnStateId']}
    return {x['id'] for x in p['scenes']+p.get('reactions',[])}|{p['returnStateId']}

def compile_memory(out,action,graph,*,book,groups,placements,map_for,put,player_actor_id,mounts=()):
    p=deepcopy(action['params']); ident=p['id'];source=action['stateId']
    need(action['type']=='memory' and key(ident),'invalid action or episode ID')
    inspection = {}
    is_graph=p.get('graphControl') is True
    compact='scopedReactions' in p
    stateful='buttonState' in p.get('stateBridge',{}).get('unlock',{})
    need(not stateful or compact and is_graph,'button state requires an independently authored compact puzzle scene')
    if is_graph:
        need('scenes' not in p and 'reactions' not in p,'remove the legacy parallel market scene recipe')
        authored,owned,transitions=scene_graph_plan(p,graph)
        entry,done=(p[k] for k in ('entryStateId','completionStateId'))
        def signal(name):
            rows=[e for e in transitions if e['trigger'].get('type')=='puzzle-signal' and e['trigger'].get('signal')==name]
            need(len(rows)==1,'market signal must have exactly one connected edge: '+name)
            return rows[0]
        opening,request,finish=map(signal,('purchase-open','purchase-requested','purchase-complete'))
        buy=opening['to']
        need(opening['from']==entry and request['from']==buy and finish['to']==done,
             'market purchase signals are connected to the wrong scene states')
        notice_states=indexed(p.get('noticeStates',[]))
        need(set(notice_states)=={finish['from']},'purchase completion must follow its visible notice state')
        if compact:
            need(finish['from']==request['to'] and request['to'] in groups,
                 'the final purchase phase must own its dialogue and notice')
            need(not any(e['trigger']['type']!='puzzle-signal' for e in transitions),
                 'scoped reactions are not transitions in the compact market')
            p['reactions']=[
                {'id':r['id'],'scene':r['stateId'],'propId':t['propId'],'dialogueStateId':r['id'],
                 **({'propState':t['state']} if t['type']=='prop-state' else
                    {'buttonIndex':t['buttonIndex'],**({'propState':t['propState']} if 'propState' in t else {}),
                     **({'buttonState':t['state']} if t['type']=='prop-button-state' else {})})}
                for r in p['scopedReactions'] for t in (r['trigger'],)]
        order=[st for st in authored if st in owned]
        p['scenes']=[{'id':st,**({'dialogueStateId':st} if st in groups else {}),
                      **({'reaction':True} if st not in (entry,buy,done) else {}),
                      **({k:v for k,v in notice_states[st].items() if k!='id'} if st in notice_states else {})} for st in order]
        need('offerState' not in p['stateBridge']['transaction'] and 'nextStateId' not in p['stateBridge']['unlock'],
             'purchase destination must be configured only on the scene graph')
        p['stateBridge']['unlock']['nextStateId']=buy
        p['stateBridge']['transaction']['offerState']=request['to']
        # Legacy aliases are never emitted as progression in graph mode.
        inspection.update(graphSchema='ngs.market-scene-graph.v3' if stateful else 'ngs.market-scene-graph.v2' if compact else 'ngs.market-scene-graph.v1',graphPuzzleId=ident,graphCompletionStateId=done,graphTransitions=transitions)
    button_scope = {
        'propId': {q['id'] for q in p['props']},
        'sceneState': {q['id'] for q in p['scenes']+([] if compact else p.get('reactions',[]))},
        'puzzleType': {x['type'] for q in p['props'] for x in q.get('puzzles',[])},
    }
    if 'inspection' in p:
        try:
            inspection['inspection'] = compile_inspection(p['inspection'], MARKET_INSPECTION, button_scope=button_scope)
        except ValueError as exc:
            raise ValueError(f'Memory action {ident}: {exc}') from exc
    authored=indexed([s for m in graph['mainStates'] for s in m['subStates']])
    owned=memory_owned_states(action,graph)
    need(owned|{source,p['continuationStateId']}<=authored.keys() and source not in owned
         and p['continuationStateId'] not in owned,'episode references an unknown or aliased scene state')
    scenes=indexed(deepcopy(p['scenes']));reactions=indexed(deepcopy(p.get('reactions',[])))
    entry=p['entryStateId']; returned=p['returnStateId'];done=p['completionStateId']
    need(entry in scenes and done in scenes and entry!=done and returned not in scenes and not(scenes.keys()&reactions.keys()),'invalid entry/completion/reaction states')
    edges={(x['from'],x['to']) for m in graph['mainStates'] for x in m['subTransitions']}
    chain={(source,entry),(done,returned),(returned,p['continuationStateId'])}
    if any(m['stateId']==returned and m['continuationStateId']==p['continuationStateId'] for m in mounts):
        chain.remove((returned,p['continuationStateId']))
    need(chain<=edges,'episode entry and return links differ from the published scene graph')
    def reaches(start,end):
        seen={start};front=[start]
        while front:
            from_id=front.pop()
            for a,b in edges:
                if a!=from_id or b in seen:continue
                if b==end:return True
                if b in reactions:seen.add(b);front.append(b)
        return False
    need(all(reaches(s['id'],s['next']) for s in scenes.values() if s.get('next')),
         'episode progress sequence differs from the published scene graph')
    need(all(s.get('next') in scenes for s in scenes.values() if s.get('next')),'episode transition leaves its own scene states')
    arrivals={}
    for state in (entry,returned):
        matching=[r for r in graph['mapArrivals'] if r['stateId']==state and r['kind']=='travel']
        need(len(matching)==1,'exactly one travel position is required for '+state)
        r=matching[0]
        need({'outMs','inMs'}<=r.get('fade',{}).keys(),'travel fade is not defined for '+state)
        arrivals[state]={'mapId':map_for(map_identity(r)),'x':r['x'],'y':r['y'],'facing':r['facing'],**r['fade']}
    source_map=arrivals[returned]['mapId']; memory_map=arrivals[entry]['mapId']
    placement=placements if isinstance(placements,dict) else indexed(placements)
    trigger=p['triggerProp'];need(trigger in placement and placement[trigger]['mapId']==source_map,'trigger prop not placed on origin map')
    props=indexed(deepcopy(p['props']))
    need(bool(props),'no authored memory props')
    if 'stateBridge' in p:
        for row in props.values():row.setdefault('puzzles',[])
    puzzles=indexed([x for q in props.values() for x in q['puzzles']])
    used=set()
    def cue(row,overlay):
        dialogue_state=row.pop('dialogueStateId',None)
        if dialogue_state is None:return
        need(dialogue_state in groups,'missing published dialogue for '+str(dialogue_state))
        group,mode=groups[dialogue_state]
        need(mode=='portrait','memory dialogue must use portrait presentation')
        used.add(group)
        row['onEnter']={'dialogueId':group,'groupId':group,'presentation':mode,'overlay':overlay}
    for row in scenes.values():
        need(all(i in puzzles for i in row.get('required',[])) and
             all(q['propId'] in props and key(q['state']) for q in row.get('requiredPropStates',[])),'unknown scene completion reference')
        cue(row,'keep-detail' if row.get('reaction') else 'world')
    for row in reactions.values():
        need(row['scene'] in scenes and row['propId'] in props and
             (key(row.get('propState')) or compact and 'buttonIndex' in row and 'propState' not in row),
             'invalid reaction reference')
        cue(row,'keep-detail')
        need(bool(row.get('notice')) != bool(row.get('onEnter')),'reaction needs exactly one notice or dialogue')
    for row in props.values():
        ident_prop=row['id'];pp=placement.get(ident_prop)
        if 'inspection' in row:
            raw=row['inspection']
            need(type(raw) is dict and raw.get('schemaVersion') == SINGLE_FOCUS_SCHEMA,
                 'child inspection requires the v3 schema: '+ident_prop)
            try:
                row['inspection']=compile_inspection(raw, MARKET_INSPECTION,
                                                     button_scope={**button_scope,'dimTargetPropId':ident_prop})
            except ValueError as exc:
                raise ValueError(f'Memory action {ident}, prop {ident_prop}: {exc}') from exc
        need(pp and pp['mapId']==memory_map,'memory prop not placed on entrance map: '+ident_prop)
        sm=pp['stateMachine']; first=next((x for x in sm['states'] if x['id']==sm['initialState']),None)
        need(first and first.get('visual'),'memory prop lacks default image: '+ident_prop)
        visual=first['visual']; image=visual.get('inspection',{}).get('path') or visual.get('path')
        need(bool(image),'memory prop lacks detail image: '+ident_prop)
        bounds=pp['bounds'];w=bounds['width'];h=bounds['height']
        row.update(label=pp['label'],description=pp.get('description',''),color='#FFFFFF',disableOnSceneState=done,
                   placement={'x':(bounds['x']+w/2)/1000,'y':(bounds['y']+h)/1000,'width':w/1000,'height':h/1000},
                   images={'detail':image})
        local={x['id'] for x in row['puzzles']}
        need(all(x['scene'] in scenes and (not x.get('nextPuzzle') or x['nextPuzzle'] in local)
                 and x['type'] in ('event','rub','browse','offer','put-down') for x in row['puzzles']),'invalid authored puzzle')
    if 'stateBridge' in p:
        if is_graph:
            shared=inspection.get('inspection',{})
            action_plans=[shared,*[prop.get('inspection',{}) for prop in props.values()]]
            need(stateful or not any(b['action']['type']=='set-button-state'
                                     for plan in action_plans for b in plan.get('buttons',[])),
                 'bind the stateful purchase button before enabling button-state actions')
            if stateful:
                for prop in props.values():
                    buttons=prop.get('inspection',{}).get('buttons',shared.get('buttons',[]))
                    need(all(b.get('index',0)>0 and b['action']['type'] not in ('market-buy','market-put-down') and
                             (not b.get('escape') or b['action']['type']=='close-detail') for b in buttons),
                         'stateful market buttons require indices, and Escape must use close-detail')
            if compact:
                for row in reactions.values():
                    prop=props[row['propId']]
                    need(row['scene'] not in (done, p['stateBridge']['transaction']['offerState']),
                         'reaction cannot interrupt the final purchase')
                    if 'buttonIndex' in row:
                        buttons=prop.get('inspection',{}).get('buttons',shared.get('buttons',[]))
                        needs_output='buttonState' in row
                        need(needs_output==stateful,'button reactions must use the active puzzle scene button model')
                        need(any(b.get('index')==row['buttonIndex'] and
                                 (b['action']=={'type':'set-button-state','stateId':row['buttonState']} if needs_output
                                  else b['action']['type']=='market-buy') for b in buttons),
                             'reaction references a missing button or its unproduced output state')
                        unlock=p['stateBridge']['unlock']
                        need(row['scene']!=buy or (row['propId'],row['buttonIndex'])!=(unlock['propId'],unlock['buttonIndex']),
                             'reaction conflicts with the final purchase button')
            validate_graph_market(p,scenes,transitions,props,shared,entry,done)
            # Keep a compatibility shape for typed market price/condition validation only;
            # graph states do not have a separate authored next field.
            typed=deepcopy(scenes)
            typed[entry]['next']=buy;typed[buy]['next']=done
            bridge=deepcopy(p['stateBridge'])
            roles=bridge.pop('previewRoles',[])
            compiled_bridge=compile_state_bridge(bridge,props,typed,entry,done,shared,reactions)
            compiled_bridge['previewRoles']=roles
            inspection['stateBridge']=compiled_bridge
        else:
            inspection['stateBridge']=compile_state_bridge(p['stateBridge'], props, scenes, entry, done,
                                                          inspection.get('inspection',{}), reactions)
    dialogue=[x for x in book['dialogues'] if x['id'] in used]
    need({x['id'] for x in dialogue}==used,'memory dialogue group was not compiled')
    roles={x['roleId'] for script in dialogue for x in script['lines']}
    role_rows=[x for x in book['roles'] if x['id'] in roles];actors={x['actorId'] for x in role_rows}
    clip={**book,'roles':role_rows,'actors':[x for x in book['actors'] if x['id'] in actors],'dialogues':dialogue}
    coins=p['coins'];need(type(coins) is int and coins>=0,'coins must be a nonnegative integer')
    dst='Memory/'+ident;recipe=dst+'.json';dialogue_file=dst+'-dialogue.json'
    (out/'Memory').mkdir(exist_ok=True)
    put(out/recipe,{'entry':entry,'sceneStates':list(scenes.values()),'reactionStates':list(reactions.values()),'props':list(props.values()),'coins':coins,**inspection})
    put(out/dialogue_file,clip)
    return {'id':ident,'triggerProp':trigger,'sourceMap':source_map,'sourceState':source,'recipe':recipe,'dialogue':dialogue_file,
            'actorId':player_actor_id,'gatedPortals':p.get('gatedPortals',[]),'props':list(props),
            'enter':arrivals[entry],'leave':arrivals[returned]}


def compile_state_bridge(bridge, props, scenes, entry, done, shared, reactions=None):
    required={'requires','unlock','complete','transaction'}
    need(type(bridge) is dict and required<=set(bridge)<=required|{'previewRoles'}, 'invalid market stateBridge')
    conditions=bridge['requires']
    need(type(conditions) is list and bool(conditions), 'stateBridge requires at least one prop state')

    def prop_state(row):
        return (type(row) is dict and set(row)=={'propId','state'} and key(row['propId'])
                and row['propId'] in props and key(row['state']))

    need(all(prop_state(q) for q in conditions), 'invalid stateBridge requirement prop/state')
    need(len({q['propId'] for q in conditions})==len(conditions), 'duplicate stateBridge requirement prop')
    unlock=bridge['unlock']
    unlock_fields={'propId','buttonIndex','nextStateId','allowPreview'}
    need(type(unlock) is dict and unlock_fields<=set(unlock)<=unlock_fields|{'buttonState'}
         and ('buttonState' not in unlock or key(unlock['buttonState'])) and key(unlock['propId']) and unlock['propId'] in props
         and type(unlock['buttonIndex']) is int and 1<=unlock['buttonIndex']<=9999
         and key(unlock['nextStateId']) and type(unlock['allowPreview']) is bool,
         'invalid stateBridge unlock')
    selected=unlock['propId']
    complete=bridge['complete']
    need(prop_state(complete) and complete['propId']==selected, 'stateBridge completion must come from its unlock prop')
    transaction=bridge['transaction']
    need(type(transaction) is dict and set(transaction)=={'price','offerState'}
         and type(transaction['price']) is int and 0<=transaction['price']<=1000000
         and key(transaction['offerState']) and transaction['offerState']!=complete['state'],
         'invalid stateBridge transaction price or offer state')
    next_id=unlock['nextStateId']
    need(next_id in scenes and next_id not in (entry,done) and scenes[entry].get('next')==next_id
         and scenes[next_id].get('next')==done, 'stateBridge does not match the authored market entry/purchase/completion chain')
    children=props[selected].get('inspection',{})
    buttons=children.get('buttons',shared.get('buttons',[]))
    matches=[button for button in buttons if button.get('index')==unlock['buttonIndex']]
    expected={'type':'set-button-state','stateId':unlock['buttonState']} if 'buttonState' in unlock else {'type':'market-buy'}
    need(len(matches)==1 and matches[0]['action']==expected,
         'stateBridge unlock must link the effective indexed button and its authored output')
    for state_id in (entry,next_id):
        for field in ('required','requiredPropStates'):
            need(not scenes[state_id].get(field), 'stateBridge replaces legacy '+field+' on '+state_id)
            scenes[state_id].pop(field,None)
    out={'schemaVersion':'ngs.market-state-bridge.v1',**deepcopy(bridge)}
    if 'previewRoles' in bridge:
        roles=bridge['previewRoles']
        need(type(roles) is list and 'buttonState' not in unlock,'previewRoles are legacy raw-click bindings only')
        reactions=reactions or {}
        seen=set()
        for row in roles:
            need(type(row) is dict and set(row)=={'propId','buttonIndex','reactionId'} and
                 key(row['propId']) and row['propId'] in props and key(row['reactionId']) and
                 type(row['buttonIndex']) is int and 1<=row['buttonIndex']<=9999,'invalid preview role binding')
            prop,index=row['propId'],row['buttonIndex']
            reaction=reactions.get(row['reactionId'])
            need(reaction and reaction['scene']==entry and reaction.get('onEnter'),'preview role needs an entry dialogue reaction')
            buttons=props[prop].get('inspection',{}).get('buttons',shared.get('buttons',[]))
            need(any(b.get('index')==index and b['action']['type']=='market-buy' for b in buttons),
                 'preview role needs an effective indexed market-buy button')
            need((prop,index) not in seen,'duplicate preview role button')
            seen.add((prop,index))
        out['explicitPreviewRoles']=True
    return out


def validate_graph_market(p,scenes,transitions,props,shared,entry,done):
    roles=indexed([{'id':r['reactionId'],**r} for r in p['stateBridge'].get('previewRoles',[])])
    keys=set()
    for role in roles.values():
        prop,button=role.get('propId'),role.get('buttonIndex')
        need(prop in props and type(button) is int and button>0,'preview role is missing a prop or button')
        buttons=props[prop].get('inspection',{}).get('buttons',shared.get('buttons',[]))
        need(any(b.get('index')==button and b['action']['type']=='market-buy' for b in buttons),'preview role references a missing buy button')
        need((prop,button) not in keys,'same prop button is bound to two market roles')
        keys.add((prop,button))
    seen=set(); used=set(); adj={}
    for e in transitions:
        a,b,t=e['from'],e['to'],e['trigger'];k=t.get('type')
        if k=='prop-button':
            slot=t.get('slotId')
            need(set(t)=={'type','slotId'} and slot in roles,'scene edge references an unbound market role')
            need(a==entry,'a preview role must start from market inspection')
            used.add(slot); value=slot
        elif k=='prop-state':
            pid,state=t.get('propId'),t.get('state')
            need(set(t)=={'type','propId','state'} and pid in props and key(state),'scene edge references an unbound prop state')
            value=(pid,state)
        elif k=='puzzle-signal':
            need(set(t)=={'type','puzzleId','signal'} and t['puzzleId']==p['id'] and
                 t['signal'] in ('purchase-open','purchase-requested','purchase-complete'),'unknown market puzzle signal')
            value=t['signal']
        elif k=='dialogue-complete':
            need(set(t)=={'type'} and bool(scenes[a].get('onEnter')),'dialogue-complete edge has no dialogue on its source state')
            value=None
        else:raise ValueError('Memory action: unsupported scene transition trigger '+str(k))
        token=(a,k,value)
        need(token not in seen,'ambiguous scene transitions for the same event')
        seen.add(token)
        adj.setdefault(a,set()).add(b)
    need(used==set(roles),'a market preview role is disconnected from the scene graph')
    for st in scenes:
        if 'scopedReactions' not in p and scenes[st].get('reaction') and scenes[st].get('onEnter'):
            need((st,'dialogue-complete',None) in seen,'missing dialogue-complete transition from '+st)
        reached={st};q=[st]
        while q:
            for b in adj.get(q.pop(),()):
                if b not in reached:reached.add(b);q.append(b)
        need(done in reached,'market graph state cannot reach completion: '+st)
