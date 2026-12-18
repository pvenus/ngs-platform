"""Validate and compile the authored independent mechanics graphs used by Unity."""
from copy import deepcopy
from production_memory import key,need,scene_graph_plan
from production_map_identity import map_identity

KINDS = ('cut', 'paint', 'assemble', 'connect', 'kite-flight')
PART = dict(cut='cut', paint='paint', assemble='assembly', connect='connection')

def split_mechanics(source):
    graph=deepcopy(source)
    scopes={s['id']:s for s in graph.get('puzzleScenes',[]) if s['puzzle']['type']=='mechanics'}
    mounts=graph.pop('puzzleMounts',[])
    if not scopes:
        need(not mounts,'puzzle mounts without mechanics scopes')
        return graph,[]
    graph['puzzleScenes']=[x for x in graph['puzzleScenes'] if x['id'] not in scopes]
    if not graph['puzzleScenes']: graph.pop('puzzleScenes')
    main={s['id']:m for m in graph['mainStates'] for s in m['subStates']}
    need(len(mounts)==len(scopes) and len({m['id'] for m in mounts})==len(mounts) and
         len({m['returnStateId'] for m in mounts})==len(mounts),'duplicate or missing explicit mechanics mount')
    live=[]
    for mount in mounts:
        scope=scopes.pop(mount['puzzleSceneId'])
        a,b,c=(mount[k] for k in ('stateId','returnStateId','continuationStateId'))
        need(len({a,b,c})==3 and a in main and main.get(b) is main[a] and main.get(c) is main[a],
             'mechanics mount, return and continuation must share one host: '+mount['id'])
        need(any(e=={'from':b,'to':c} for e in main[a]['subTransitions']),
             'mechanics return is not connected visibly to continuation: '+mount['id'])
        live.append((mount,scope))
    return graph,live

def expand_mechanics(graph, batch):
    """Use the common asset resolvers, while the private puzzle cursor stays separate."""
    for mount,scope in batch:
        host=next(m for m in graph['mainStates'] if mount['stateId'] in {s['id'] for s in m['subStates']})
        host['subStates'].extend(scope['states'])
        graph['dialogueBindings'].extend(scope['dialogueBindings'])
        # Adapt the *visible* scope's prop declarations to the common compiler.
        # Do not persist these derived rows in the assembly's playback source.
        recipes=graph['playback']['propRecipes']
        owned={q['propId'] for q in recipes}
        for q in scope['puzzle']['params'].get('placements',[]):
            id=q['placementId']
            need(id not in owned,'mechanics prop cannot also own a legacy recipe: '+id)
            owned.add(id)
            collision={'type':'none'} if q['collision']=='none' else {
                'type':'box','bounds':{'x':.12,'y':.72,'width':.76,'height':.27}}
            recipes.append({'propId':id,'type':'inspect','params':{'size':q['size'],'collision':collision,
              'stateMachine':{'initialState':q['initialState'],'transitions':[],
                 'states':[{'id':st['id'],'visual':{'image':'asset','media':'base','disabled':st['disabled']}} for st in q['states']]}}})
    return graph

def compile_mechanics(out,mount,scope,graph,*,groups,placements,map_for,put,actors):
    ids={s['id'] for s in scope['states']}
    entry,done=scope['entryStateId'],scope['completionStateId']
    need(entry in ids and done in ids and entry!=done,'missing mechanics entry/completion')
    props=scope['puzzle']['params'];rows=props['mechanics']
    contexts={}
    graph_edges={}
    for e in scope['transitions']:
        a,b,t=e['from'],e['to'],e['trigger']
        need(a in ids and b in ids and a!=b and a!=done, 'mechanics transition crosses scope or leaves its terminal state')
        token=(a,t['type'],t.get('puzzleId'),t.get('signal'))
        need(token not in graph_edges,'duplicate mechanics signal from '+a)
        graph_edges[token]=b
    for m in rows:
        s=m['stateId']
        need(s in ids and s!=done and s not in contexts and key(m['id']) and m['kind'] in KINDS,'invalid or duplicate mechanics state')
        contexts[s]=m
        for field in ('completedSignal','failedSignal'):
            if field in m:
                need((s,'puzzle-signal',m['id'],m[field]) in graph_edges,'unconnected '+field+' on '+m['id'])
    dlg={d['stateId']:groups[d['stateId']] for d in scope['dialogueBindings']}
    need(set(dlg)<=ids,'mechanics dialogue leaves its scope')
    for a,t,p,s in graph_edges:
        if t=='dialogue-complete':
            need(a in dlg and a not in contexts and p is None and s is None,'dialogue completion must belong to its own dialogue-only state')
        else:
            m=contexts.get(a)
            need(t=='puzzle-signal' and m is not None and m['id']==p and s in (m['completedSignal'],m.get('failedSignal')),'unproduced puzzle signal')
    used=set();path=[];pos=entry
    while pos!=done:
        need(pos not in used,'primary mechanics path does not reach completion')
        used.add(pos)
        if (m:=contexts.get(pos)) is not None:
            path.append(m)
            pos=graph_edges[pos,'puzzle-signal',m['id'],m['completedSignal']]
        else:
            need(pos in dlg,'state has neither dialogue nor mechanic')
            pos=graph_edges[pos,'dialogue-complete',None,None]
    need(bool(path),'empty mechanics path')
    craft=[m for m in path if m['kind'] in PART]
    flights=[m for m in path if m['kind']=='kite-flight']
    need(len(flights)<=1 and (not flights or craft and path[-1]==flights[0]),'flight requires completed crafted art')
    need(len({m['kind'] for m in craft})==len(craft),'duplicate craft stage')
    need(not craft or len({m['placementId'] for m in craft})==1,'craft stages must share the same work surface placement')
    need(all(s in used for s in contexts),'mechanic is not on the primary path')
    surface=None
    settings={'stages':[m['kind'] for m in craft]}
    for i,m in enumerate(craft):
        data=m['settings'];part=PART[m['kind']]
        need(type(data) is dict and set(data)==({part,'surface'} if i==0 else {part}),'author '+part+(' and surface' if i==0 else '')+' on '+m['id'])
        if i==0:settings['surface']=data['surface']
        settings[part]=data[part]
    arrivals={r['stateId']:r for r in graph['mapArrivals'] if r['kind']=='travel'}
    def arrival(s):
        need(s in arrivals,'mount needs a pinned arrival point: '+s)
        a=arrivals[s];f=a.get('fade',{'outMs':240,'inMs':280})
        return {'mapId':map_for(map_identity(a)),'x':a['x'],'y':a['y'],'facing':a['facing'],**f}
    enter,leave=arrival(entry),arrival(mount['returnStateId'])
    ps={m['placementId'] for m in rows}
    need(all(id in placements and placements[id]['mapId']==enter['mapId'] for id in ps),'mechanic prop does not belong to the destination map')
    need(mount['triggerProp'] in placements and placements[mount['triggerProp']]['mapId']==leave['mapId'],'mount trigger does not belong to the origin map')
    effects=props.get('propEffects',[])
    seen=set()
    for e in effects:
        pid,s,st=e['placementId'],e['stateId'],e['propState'];need((pid,s) not in seen,'duplicate prop effect')
        seen.add((pid,s))
        need(pid in ps and s in ids and any(q['id']==st for q in placements[pid]['stateMachine']['states']),
             'puzzle effect references a prop state that is not authored: '+pid+' / '+st)
    selectable=[{'stateId':s,'dialogueId':g,'groupId':g,'mode':mode} for s,(g,mode) in dlg.items()]
    need(not(set(dlg)&set(contexts)),'use a distinct dialogue state to avoid hiding pointer capture')
    recipe='Memory/'+scope['id']+'.json';(out/'Memory').mkdir(exist_ok=True)
    put(out/recipe,{'entry':entry,'done':done,'states':sorted(ids),'edges':scope['transitions'],'mechanics':rows,
                    'propEffects':effects,'dialogue':selectable,'craft':settings if craft else None})
    return {'id':scope['id'],'triggerProp':mount['triggerProp'],'sourceMap':leave['mapId'],'sourceState':mount['stateId'],
            'recipe':recipe,'dialogue':'dialogue-runtime.json','sessionKind':'mechanics',
            'actorId':actors.states.get(entry,actors.default),'props':sorted(ps),'enter':enter,'leave':leave}
