#!/usr/bin/env python3
"""Compile a published NGS scene into an offline portable Unity playback bundle.

No prototype baseline, project asset directory, per-story profile, or fallback input.
"""
import argparse,json,re,sys,tempfile,shutil
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import production_io as io
from production_io import read,verified,pin,asset,inside,sha,put,need
from production_actor_frames import resolve_player_actors
from production_map_identity import map_identity,map_storage_entries,resolve_map_layouts
from production_graph import state_plan
from production_memory import compile_memory,memory_owned_states,project_puzzle_scenes
from production_story import compile_cinematic,compile_dialogue
from production_props import compile_props
from production_mechanics import split_mechanics, expand_mechanics, compile_mechanics
from production_maps import compile_production_map

def snapshot(catalog,aid,live):
    if hasattr(catalog,'source_catalog'):
        meta=live.scene(aid)
        g=meta['content']
        need(meta['id']==aid and set(meta['files'])<=io.PARTS and 'playback.json' in meta['files'],
             'Official assembly is missing its authored scene action data.')
        return None,None,meta,g
    root=inside(catalog,'assemblies/'+aid)
    head=(root/'metadata.json').read_bytes()
    meta=json.loads(head)
    need(meta['id']==aid and set(meta['files'])<=io.PARTS,'Unsupported assembly head or file list.')
    need('playback.json' in meta['files'],'Published formal playback.json is missing. The production player will not load a test profile.')
    directory=root/'data'/str(meta['revision'])
    graph={'title':meta['title']}
    for name,digest in meta['files'].items():
        value=json.loads(verified(inside(directory,name),digest))
        if name=='playback.json': graph['playback']=value
        elif name=='puzzle-scenes.json':
            need(type(value) is dict and {'puzzleScenes'}<=set(value)<={'puzzleScenes','puzzleMounts'} and type(value['puzzleScenes']) is list,
                 'Invalid independent puzzle scene file.')
            graph.update(value)
        else:
            need(type(value) is dict and not ({'puzzleScenes','puzzleMounts'}&set(value)),
                 'Puzzle scenes must be stored in their own file, not in the host.')
            graph.update(value)
    match=live.scene(aid)
    need(match['content']==graph and match['files']==meta['files'] and (match['revision'],match['officialRequestId'])==(meta['revision'],meta['officialRequestId']),
         'NGS latest edition differs from the local catalog. Wait for sync; no older content will be used.')
    return root,head,meta,graph

def art_resolver(catalog,out,graph):
    verified_bases={}
    linked_docs={p['propDocumentId'] for p in graph['mapObjects']['props']}
    linked_roots={pid for id in linked_docs for pid in read(inside(catalog,'prop-documents/'+id+'/overview/metadata.json'))['propDocument']['imagePropIds']}
    def fetch(prop,key):
        docid=prop['propDocumentId']
        need(re.fullmatch(io.OID,docid),'Invalid prop document ID.')
        docfolder=inside(catalog,'prop-documents/'+docid+'/overview')
        doc=read(docfolder/'metadata.json')
        roots=doc['propDocument']['imagePropIds']
        need(roots,'No published art on '+prop['title'])
        if isinstance(key,dict):ref=key
        elif key=='base':ref=None
        else:
            ref=prop.get('images',{}).get(key)
            if ref is None and key=='detail':return fetch(prop,'base')
            if ref is None:return None
        if ref is not None: return io.prop_variant_image(catalog,out,linked_roots if isinstance(key,dict) else set(roots),ref)
        if docid not in verified_bases:
            folder=inside(catalog,'props/'+roots[0]); meta=read(folder/'metadata.json')
            mf=json.loads(verified(inside(folder,'releases/'+str(meta['revision'])+'/manifest.json'),meta['sha256']))
            need(mf['propId']==roots[0],'Invalid base prop owner.')
            part=mf['media']['detail'];need(part['mediaType']=='image/png','Base prop needs a PNG.')
            verified_bases[docid]=asset(out,inside(folder,'assets/'+part['assetId']),part['sha256'])
        return verified_bases[docid]
    return fetch

def compile_world_actors(graph,memory,map_for,pin,clip_book):
    rows=graph.get('worldActorFrames',[])
    need(type(rows) is list and len(rows)<=160,'Invalid world Actor frames.')
    known={episode['id']:episode['enter']['mapId'] for episode in memory}
    result=[];ids=set()
    for row in rows:
        need(type(row) is dict and set(row)=={'id','title','actorId','placement'} and
             isinstance(row['id'],str) and re.fullmatch('world-actor-frame-[a-f0-9]{32}',row['id']) and
             row['id'] not in ids and isinstance(row['title'],str) and 0<len(row['title'])<=100 and row['title']==row['title'].strip(),
             'Invalid world Actor frame.')
        ids.add(row['id'])
        if row['placement'] is None:continue
        location=row['placement']
        need(type(location) is dict and set(location)=={'mapId','x','y','facing','memoryId'} and
             all(type(location[k]) is int and 0<=location[k]<=1000 for k in ('x','y')) and location['facing'] in io.DIRECTIONS,
             'Invalid world Actor placement: '+row['title'])
        need(isinstance(location['mapId'],str),'Invalid world Actor map: '+row['title'])
        map_id=map_for(location['mapId']);scope=location['memoryId']
        need(scope is None or isinstance(scope,str) and known.get(scope)==map_id,
             'World Actor puzzle scope does not enter its placed map: '+row['title'])
        need(isinstance(row['actorId'],str) and re.fullmatch(io.OID,row['actorId']),
             'Select a published Actor for: '+row['title'])
        actor=pin(row['actorId'])
        need(any(clip['direction']==location['facing'] and clip['motion'] in ('idle','walk')
                 for clip in clip_book(actor['actorId'])), 'No idle or standing frame for world Actor: '+row['title'])
        result.append({'id':row['id'],'title':row['title'],**actor,**location,'mapId':map_id})
    return result

def compile_into(catalog,aid,out,live):
    need(re.fullmatch(r'assembly[.]scene[.][0-9a-f]{64}',aid),'Invalid assembly ID.')
    src,head,meta,g=snapshot(catalog,aid,live)
    g,mechanics=split_mechanics(g)
    mounts=[m for m,_ in mechanics]
    g=expand_mechanics(project_puzzle_scenes(g,mounts),mechanics)
    actors=resolve_player_actors(g)
    for k in ('Actor','Map','Media'): (out/k).mkdir()
    layouts=resolve_map_layouts(g)
    def rm(key):
        need(key in layouts,'No published map found: '+str(key))
        return layouts[key].runtime_id
    exact_maps=[]
    for layout in map_storage_entries(layouts):
        dest=out/'Map'/layout.folder
        verify=compile_production_map(dest,layout,'binari',lambda p,**q:json.loads(live.get(p,**q)),getattr(live,'map_media',live.get))
        exact_maps.append(verify)
    book,groups=compile_dialogue(catalog,out,g,asset=asset,read=read,verified=verified,pin=pin,oid=io.OID)
    put(out/'dialogue-runtime.json',book)
    names={s['id']:s['title'] for m in g['mainStates'] for s in m['subStates']}
    cines={r['stateId']:compile_cinematic(catalog,out,g['storyId'],r,names[r['stateId']],asset=asset,read=read,oid=io.OID) for r in g.get('cinematicBindings',[])}
    need(len(cines)==len(g.get('cinematicBindings',[])),'Duplicate published cinematic state.')
    settings=g['playback'];need(not settings['audioCues'],'Standalone audio cue is not supported: place timed effects and music on a cinematic.')
    props=compile_props(g,rm,art_resolver(catalog,out,g))
    placements={p['id']:p for p in props['placements']}
    prop_states={}
    for p in g['mapObjects'].get('props',[]):
        if p.get('endSceneOn'):
            o=placements.get(p['id'])
            if o:
                sm=o['stateMachine']; kind={'close':'inspection-closed','interact':'interact','complete':('puzzle-completed','confirm','soul-erasure-completed')}[p['endSceneOn']['when']]
                kinds=(kind,) if isinstance(kind,str) else kind
                end=next((e['to'] for e in sm['transitions'] if e['trigger']['type'] in kinds),None)
                if end:prop_states[p['id']]=end
    memory_defs=[row for row in settings['actions'] if row['type']=='memory']
    owned=set().union(*(memory_owned_states(m,g)-{m['params']['returnStateId']} for m in memory_defs))
    owned.update(s['id'] for _,p in mechanics for s in p['states'])
    for mount,scope in mechanics:
        # Map-local placeholder is the same authored entry ID. The puzzle cursor
        # alone runs mechanics states; host receives only mount completion.
        owned.remove(scope['entryStateId'])
    route=state_plan(g,layouts,groups,cines,prop_states,owned,mounts,
                     {s['id'] for _,scope in mechanics for s in scope['states']})
    # The memory episode owns its scoped cloth flow. Those images/placements
    # are required, but its local substate names are not global scene states.
    memory=[]
    for row in memory_defs:
        compiled=compile_memory(out,row,g,book=book,groups=groups,placements=placements,map_for=rm,put=put,
                                player_actor_id=actors.memory(row,memory_owned_states(row,g)-{row['params']['returnStateId']}),mounts=mounts)
        memory.append(compiled)
        actor_trigger=placements[row['params']['triggerProp']]
        # A destination-memory substate does not exist on the origin machine.
        # Origin props react when that episode returns to the origin instead.
        target=row['params']['returnStateId']
        hidden=actor_trigger.get('disableOnSceneStates',[])
        actor_trigger['disableOnSceneStates']=[target if id in memory_owned_states(row,g) else id for id in hidden]
        for q in row['params']['props']:
            p=placements[q['id']];p.pop('enableOnSceneStates',None);p.pop('disableOnSceneStates',None)
    for mount,scope in mechanics:
        result=compile_mechanics(out,mount,scope,g,groups=groups,placements=placements,map_for=rm,put=put,actors=actors)
        memory.append(result)
    need(not g['mapObjects'].get('zones'),'Formal rectangular event zones require runtime support; no fallback was used.')
    triples={k:meta[k] for k in ('revision','officialRequestId')}
    start=route['start'];owner=layouts[map_identity(start)]
    spawn={('mapId' if owner.explicit else 'bundleId'):owner.runtime_id,'x':start['x'],'y':start['y']}
    put(out/'Map'/'route.json',{'presentationMode':'3d','start':{**triples,'content':{'layers':[x.route_binding() for x in layouts.values()],'start':spawn}},
        'portals':{**triples,'schemaVersion':'ngs.map-point-portals','projectId':'binari','content':{'startMap':triples,'portals':route['routes']}}})
    marks=[{'id':row['id'],'mapId':row['mapId'],'point':{'x':row['x'],'y':row['y']},'range':row.get('range',48),
            'arrivalDirection':row.get('snapFacing','s')} for row in route['triggers']]
    if marks:put(out/'Map'/'self-portals.json',{'schemaVersion':'ngs.map-self-portals.v1','portals':marks})
    put(out/'scene-runtime.json',{'schemaVersion':'ngs.assembly-scene-runtime.v1',**props,'sceneMachines':route['machines']})
    player,actor=io.hydrate_actor(catalog,out,actors.default)
    other={}
    def actor_pin(id,*,require_walking=True):
        if id==actors.default:return player
        if id not in other: other[id]=io.hydrate_actor(catalog,out,id,descriptor=id+'.json',require_walking=require_walking)[0]
        return other[id]
    for episode in memory:actor_pin(episode['actorId'])
    state_players=[{'stateId':state_id,**actor_pin(id)} for state_id,id in actors.states.items()
                   if state_id not in owned and all(state_id!=p['entryStateId'] for _,p in mechanics)]
    world_actors=compile_world_actors(g,memory,rm,lambda id:actor_pin(id,require_walking=False),
        lambda id:read(out/'Actor'/('PointRouteActor.json' if id==actors.default else id+'.json'))['clips'])
    story=read(inside(catalog,'stories/'+g['storyId']+'/overview/metadata.json'))
    put(out/'actors-runtime.json',{'schemaVersion':'ngs.assembly-actors-runtime.v1','storyId':g['storyId'],'storyRevision':story['revision'],
        'storyOfficialRequestId':story['officialRequestId'],'player':player,'actors':[actor],'roles':[],'lines':[],'props':[]})
    put(out/'assembly-package.json',{'schemaVersion':'ngs.unity-assembly-package.v2','assemblyId':aid,'revision':meta['revision'],
        'playerActorId':player['actorId'],'statePlayers':state_players,'startFacing':start['facing'],'states':route['labels'],'memoryEpisodes':memory,
        **({'worldActors':world_actors} if world_actors else {}),
        'warps':[{'id':k,**v} for k,v in route['fades'].items()]})
    for verify in exact_maps:verify()
    latest=live.scene(aid)
    stable=(latest==meta if src is None else
            (src/'metadata.json').read_bytes()==head and (latest['revision'],latest['officialRequestId'])==(meta['revision'],meta['officialRequestId']))
    need(stable,'Published assembly changed during export.')
    need(all(sha(p.read_bytes())==d for p,d in io.PINNED_READS.items()),'Published resource changed during export; retry with latest data.')
    io.write_preload_manifest(out)
    return meta
