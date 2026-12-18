"""Compile only published dialogue and cinematic resources into portable Unity playback data."""
import hashlib
import re

def sha(data):
    return hashlib.sha256(data).hexdigest()

def need(condition,message):
    if not condition:
        raise ValueError(message)

def inside(root,relative):
    path=(root/relative).resolve(strict=True)
    need(path.is_relative_to(root.resolve()),f'Asset outside published catalog: {relative}')
    return path

def direction_asset(catalog,out,story,cut,*,asset,read,oid):
    need('directionId' in cut and not any(k in cut for k in ('videoId','sequenceId','clipId')),
         'Only pinned Story direction images are supported in Assembly Play cinematic cuts.')
    did=cut['directionId'];need(re.fullmatch(oid,did),'Invalid cinematic direction ID')
    need(re.fullmatch(oid,story),'Invalid published story ID')
    paths=[catalog/'stories'/story/'directions'/did,catalog/'stories'/'directions'/did]
    p=next((p for p in paths if (p/'metadata.json').is_file()),None)
    need(p,'Cinematic direction missing: '+did)
    meta=read(inside(catalog,(p/'metadata.json').relative_to(catalog)))
    need(meta['storyOwnerId']==story and meta['officialRequestId']==did and meta['sha256']==cut['sha256'],'Cinematic source pin changed')
    return asset(out,inside(catalog,(p/'source.png').relative_to(catalog)),cut['sha256'])
def compile_cinematic(catalog,out,story,row,title,*,asset,read,oid):
    seconds=lambda n:n/1000
    cuts=[]
    for c in row['cuts']:
        cuts.append({**direction_asset(catalog,out,story,c,asset=asset,read=read,oid=oid),'seconds':seconds(c['durationMs']),
            'framing':c['framing'] if c['framing']=='cover-to-fit' else '',
            'push':c['pushPercent']/100 if c['framing']=='push-in' else 0})
    action={'title':title,'type':'cinematic','authoredTiming':True,'shots':cuts,'fadeInSeconds':seconds(row['fadeInMs']),
        'fadeOutSeconds':seconds(row['fadeOutMs']),'crossfadeSeconds':seconds(row['crossfadeMs']),
        'subtitleCues':[{'text':x['text'],'startSeconds':seconds(x['startMs']),'endSeconds':seconds(x['endMs'])} for x in row['subtitles']]}
    for kind in ('bgm','effect'):
        if kind not in row:continue
        x=row[kind]
        need(re.fullmatch(oid,x['id']),'This offline exporter needs a published canonical '+kind+' resource')
        a=asset(out,inside(catalog,kind+'/'+x['id']+'/audio.wav'),x['sha256'])
        if kind=='bgm':a.update(gain=x['gainPercent']/100,afterCinematicGain=x['afterGainPercent']/100,loop=x['loop'],
            fadeInSeconds=seconds(x['fadeInMs']),fadeOutSeconds=seconds(x['fadeOutMs']),loopEndSeconds=seconds(x['loopEndMs']),loopBlendSeconds=seconds(x['loopBlendMs']))
        else:a.update(minGain=x['minGainPercent']/100,maxGain=x['maxGainPercent']/100,cycleSeconds=seconds(x['cycleMs']))
        action[kind]=a
    return action
def compile_dialogue(catalog,out,graph,*,asset,read,verified,pin,oid):
    cast={a['speaker']:a for a in graph['actorBindings']}
    need(len(cast)==len(graph['actorBindings']), 'Duplicate dialogue speaker binding')
    actors={};roles={};docs={};runtime=[];action_groups={}
    for b in graph['dialogueBindings']:
        lines=[]
        for ref in b['lines']:
            did=ref['dialogueId']
            need(re.fullmatch(oid,did),'Invalid dialogue ID')
            need(re.fullmatch(oid,graph['storyId']),'Invalid published story ID')
            base='stories/'+graph['storyId']+'/dialogues/'+did
            if did not in docs:
                row=pin(inside(catalog,base+'/metadata.json'),ref['revision'],ref['officialRequestId'])
                raw=verified(inside(catalog,base+'/dialogue.md'),row['markdownSha256'])
                docs[did]=(ref['revision'],ref['officialRequestId'],re.findall(r'^- \*\*(.+?)\*\*\s*\[감정:\s*([^\]]+)\]\s*\\?:\s*(.+?)\s*$',raw.decode(),re.M))
            r,o,parsed=docs[did]
            need((r,o)==(ref['revision'],ref['officialRequestId']) and re.fullmatch(r'line-[1-9][0-9]*',ref['lineId']),'Invalid or mismatched chapter dialogue pin')
            n=int(ref['lineId'][5:])-1
            need(n<len(parsed), f'Published dialogue line is missing: {did} / {ref["lineId"]}')
            speaker,emotion,text=parsed[n]
            actor=cast.get(speaker)
            if b['presentation']=='portrait':
                need(actor, f'Portrait dialogue has no linked character actor: {speaker}')
            id=actor['characterId'] if actor else 'speaker-'+sha(speaker.encode())[:20]
            if id not in actors:
                portraits=[];expressions=[]
                for pose in (actor or {}).get('portraits',[]):
                    media=pose['media']; stem={'portrait/representative/portrait':'assets/portraits/representative/portrait.png'}.get(media)
                    if stem is None:
                        # Named and generated portraits still require the selected exact hash.
                        npc=inside(catalog, 'npcs/'+pose['npcId'])
                        files=(npc.portraits(pose['sha256']) if hasattr(npc,'portraits') else
                               sorted(q for q in npc.glob('assets/portraits/**/*.png')
                                      if q.resolve().is_relative_to(npc) and sha(q.read_bytes())==pose['sha256']))
                        need(files,f'Published portrait unavailable: {media}')
                        file=files[0]
                    else:file=inside(catalog,'npcs/'+pose['npcId']+'/'+stem)
                    p={**asset(out,file,pose['sha256']),'id':pose['sha256']}
                    if p not in portraits:portraits.append(p)
                    expressions.append({'emotion':pose['emotion'],'portraitId':p['id']})
                actors[id]={'id':id,'npcId':actor['portraits'][0]['npcId'] if actor and actor['portraits'] else id,
                    'portraits':portraits,'expressions':expressions,'defaultPortraitId':portraits[0]['id'] if portraits else None}
                roles[id]={'id':id,'label':speaker,'actorId':id,'portraitSide':(actor or {}).get('portraitSide') or ('left' if len(roles)%2==0 else 'right')}
            lines.append({'id':ref['lineId'],'roleId':id,'emotion':emotion,'text':text})
        need(lines, f'No published dialogue lines in binding: {b["id"]}')
        need(len({x['id'] for x in lines})==len(lines), f'Duplicate line identifier in binding: {b["id"]}')
        need(b['stateId'] not in action_groups, f'Duplicate dialogue binding for scene state: {b["stateId"]}')
        gid=b['id']
        runtime.append({'id':gid,'lines':lines,'groups':[{'id':gid,'lineIds':[l['id'] for l in lines],'portraitsOptional':True}]})
        action_groups[b['stateId']]=(gid,b['presentation'])
    return {'schemaVersion':'ngs.dialogue-playback.v1','actors':list(actors.values()),'roles':list(roles.values()),'dialogues':runtime},action_groups
