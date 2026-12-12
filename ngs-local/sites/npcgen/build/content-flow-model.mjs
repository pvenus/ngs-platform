// The graph is a read-only projection of published catalogs, not a second source of truth.
export const flowKinds={
 story:['스토리','story'],chapter:['챕터','story'],dialogue:['대사','story'],direction:['연출 이미지','story'],
 character:['캐릭터 개요','character-design'],plan:['캐릭터 기획','character-design'],concept:['마스터 컨셉','concept'],
 npc:['NPC','npcs'],actor:['Actor','actors'],motion:['모션 프리셋','motion-presets'],scene:['시네마틱 장면','cinematic'],
 animation:['시네마틱 영상','cinematic'],background:['배경','resources'],layer:['배경 레이어','background-layers'],
 propDocument:['프랍 문서','prop-documents'],prop:['프랍 이미지','props'],assemblyProp:['조립 프랍','assembly-props'],ui:['UI','ui'],title:['타이틀','title'],
 map:['맵','maps'],start:['시작 맵','maps'],portal:['이동 연결','maps'],puzzle:['제작 퍼즐','puzzle-production'],
 assembly:['조립 플레이','assembly'],bgm:['BGM','bgm'],effect:['효과음','effect'],voice:['TTS 음색','tts'],speech:['TTS 대사','tts'],
};
const idOK=id=>typeof id==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/u.test(id);
export const flowKey=(kind,id)=>kind+':'+id;
const catalog=(key,path,extra={})=>({key,path,extra});
export const flowCatalogs=[
 catalog('stories','/api/story-workspace'),catalog('characters','/api/story-workspace',{view:'characters'}),
 catalog('propDocument','/api/story-workspace',{view:'prop-documents'}),catalog('directions','/api/story-workspace',{view:'directions'}),
 catalog('concept','/api/project-workspace',{tab:'concept'}),catalog('motion','/api/project-workspace',{tab:'motion-presets'}),
 catalog('npc','/api/npc-workspace'),catalog('actor','/api/actor-workspace'),catalog('scene','/api/cinematic-workspace',{grouped:'2'}),
 catalog('background','/api/background-workspace'),catalog('layer','/api/background-layers'),catalog('prop','/api/prop-workspace'),
 catalog('assemblyProp','/api/assembly-props'),catalog('ui','/api/ui-workspace'),catalog('title','/api/title-workspace'),
 catalog('map','/api/map-workspace'),catalog('start','/api/map-start'),catalog('portal','/api/map-start',{portals:'1'}),
 catalog('puzzle','/api/map-start',{puzzles:'1'}),catalog('assembly','/api/assembly-workspace'),
 catalog('bgm','/api/audio-workspace'),catalog('effect','/api/audio-workspace',{kind:'effect'}),catalog('voice','/api/audio-workspace',{kind:'tts'}),
];
export const flowReadUrl=(spec,projectId,extra={})=>spec.path+'?'+new URLSearchParams({projectId,...spec.extra,...extra});
const array=v=>Array.isArray(v)?v:[];
const refKinds={story:'story',chapter:'chapter',dialogue:'dialogue','character-overview':'character','character-plan':'plan'};
const rosterFields={concept:['items','id','title','label'],motion:['items','id','label'],npc:['npcs','id','name'],actor:['actors','actorId','title'],
 background:['backgrounds','backgroundId','displayTitle','title'],layer:['sets','id','title'],prop:['props','propId','title'],assemblyProp:['items','id','name'],
 ui:['assets','id','title'],title:['titles','id','displayName'],map:['maps','mapId','title'],assembly:['assemblies','assemblyId','title']};
function audioId(row,kind){
 if(idOK(row?.id))return row.id;
 if(typeof row?.url!=='string'||!row.url.startsWith('/api/audio-workspace?'))return null;
 const url=new URL(row.url,'https://ngs.invalid'),id=url.searchParams.get('id');
 return idOK(id)&&(url.searchParams.get('kind')??'bgm')===kind?id:null;
}
function storyRoute(row,kind){
 const root=kind==='story'?row.storyId:row.design?.story?.id;
 if(kind==='chapter')return {item:root,storyTab:'chapter',storyChapter:row.storyId};
 if(kind==='dialogue')return {item:root,storyTab:'dialogue',storyChapter:row.design?.chapter?.id,storyVariant:row.storyId};
 return {item:root};
}
export function composeContentFlow(catalogs){
 const nodes=new Map(),rules=[],key=flowKey;
 function add(kind,id,title,raw,route={item:id}){
  if(!idOK(id)||!Object.hasOwn(flowKinds,kind))return null;
  const ref=key(kind,id);
  if(nodes.has(ref))return ref;
  const [type,area]=flowKinds[kind];
  nodes.set(ref,{key:ref,kind,id,type,area,title:typeof title==='string'&&title.trim()?title:type,
   revision:Number.isSafeInteger(raw?.revision)?raw.revision:null,requestId:raw?.officialRequestId??null,route,raw});
  return ref;
 }
 function edge(fromKind,fromId,toKind,toId,label,mode='reference',pin=null){
  if(!idOK(fromId)||!idOK(toId))return;
  const from=key(fromKind,fromId),to=key(toKind,toId);
  if(from!==to)rules.push({from,to,fromKind,fromId,label,mode,pin});
 }
 for(const [kind,[field,idField,...titles]] of Object.entries(rosterFields)){
  for(const row of array(catalogs[kind]?.[field])){
   const id=row[idField],title=kind==='actor'?row.settings?.name:titles.map(x=>row[x]).find(x=>typeof x==='string'&&x.trim());
   add(kind,id,title,row,kind==='layer'?{item:id,layerTab:'detail'}:{item:id});
  }
 }
 const docs=[
  ...array(catalogs.stories?.stories).map(r=>['story',r]),
  ...array(catalogs.stories?.variants).map(r=>[r.design?.kind,r]),
  ...array(catalogs.characters?.characters).map(r=>['character',r]),
  ...array(catalogs.characters?.plans).map(r=>['plan',r]),
  ...array(catalogs.propDocument?.rows).map(r=>['propDocument',r]),
 ];
 for(const [kind,r] of docs){
  const id=r.storyId;
  const route=kind==='plan'?{item:r.character?.base?.id,characterTab:'plan',characterPlan:id}:
   ['character','propDocument'].includes(kind)?{item:id}:storyRoute(r,kind);
  add(kind,id,r.title,r,route);
  if(kind==='story')for(const layerId of array(r.backgroundReferences))edge('layer',layerId,kind,id,'배경 참조','reference',{id:layerId});
  if(kind==='story')for(const docId of array(r.propDocumentReferences))edge('propDocument',docId,kind,id,'프랍 문서 참조','reference',{id:docId});
  if(kind==='propDocument')for(const propId of array(r.propDocument?.imagePropIds))edge('prop',propId,kind,id,'프랍 이미지 연결','reference',{id:propId});
  if(kind==='chapter')edge('story',r.design.story?.id,kind,id,'챕터','child',r.design.story);
  if(kind==='dialogue'){
   edge('chapter',r.design.chapter?.id,kind,id,'대사 생성','provenance',r.design.chapter);
   edge('story',r.design.story?.id,kind,id,'대사 생성','provenance',r.design.story);
  }
  for(const ref of array(r.references)){
   const refKind=refKinds[ref.kind];if(!refKind)continue;
   edge(refKind,ref.id,kind,id,refKind==='story'?'스토리 이어짐':flowKinds[refKind][0]+' 참조',kind==='dialogue'?'provenance':'reference',ref);
  }
  if(kind==='plan')edge('character',r.character?.base?.id,kind,id,'개요 기반 기획','provenance',r.character?.base);
  if(kind==='character'){
   edge('npc',r.character?.sourceNpcId,kind,id,'개요 생성 참조','provenance');
   for(const npcId of array(r.character?.imageNpcIds))edge('npc',npcId,kind,id,'캐릭터 이미지 연결');
  }
  for(const a of array(r.bindings?.actors))edge('actor',a.actorId,kind,id,'배역 연결');
  for(const a of array(r.bindings?.tts))edge('speech',a.voiceId,kind,id,'대사 음성');
  for(const a of array(r.bindings?.cinematics))edge('animation',a.cinematicId,kind,id,'시네마틱');
 }
 for(const r of array(catalogs.directions?.directions)){
  const id=r.officialRequestId,chapter=r.storyDirection?.storyId;
  add('direction',id,r.title,r,{item:r.storyOwnerId,storyTab:'direction',storyChapter:chapter,storyVariant:id});
  edge('chapter',chapter,'direction',id,'장면 참조','provenance',r.storyDirection);
  edge('story',r.storyOwnerId,'direction',id,'연출 생성','provenance');
 }
 for(const r of array(catalogs.scene?.scenes)){
  const source=r.sourceSha256;
  add('scene',source,r.title,r,{cineSource:source});
  for(const id of new Set([...array(r.sequences),...array(r.clips)])){
   add('animation',id,r.animationTitles?.[id]??r.title,r,{cineSource:source,item:id});
   edge('scene',source,'animation',id,'장면에서 제작','child');
  }
 }
 for(const kind of ['bgm','effect','voice']){
  for(const r of array(catalogs[kind]?.results)){
   const id=audioId(r,kind==='voice'?'tts':kind),isSpeech=kind==='voice'&&['dialogue','dialogue-direct'].includes(r.ttsKind);
   const variant=isSpeech?'speech':kind, parent=r.voice?.id;
   add(variant,id,r.title,r,isSpeech&&idOK(parent)?{item:parent,ttsTab:'dialogue',dialogue:id}:{item:id});
   if(isSpeech){
    edge('voice',parent,'speech',id,'사용한 음색');
    edge('actor',r.actorId,'speech',id,'사용한 Actor');
    edge('dialogue',r.story?.id,'speech',id,'음성 생성','provenance',r.story);
    edge('story',r.story?.id,'speech',id,'음성 생성','provenance',r.story);
   }
  }
 }
 const start=catalogs.start?.startMap;
 if(start){
  add('start','start','시작 맵',start,{item:'start'});
  for(const pin of array(start.content?.layers))edge('layer',pin.bundleId,'start','start','맵에 포함된 배경 레이어');
 }
 for(const r of array(catalogs.portal?.mapPortals?.content?.portals)){
  const mapRef=v=>typeof v==='string'?v:v?.bundleId??v?.mapId;
  const from=mapRef(r.from),to=mapRef(r.to);
  const name=id=>nodes.get(key('layer',id))?.title??nodes.get(key('map',id))?.title;
  add('portal',r.id,name(from)&&name(to)?name(from)+' → '+name(to):'이동 연결',r,{item:'start'});
  edge('start','start','portal',r.id,'이동 연결','child');
  for(const [value,label] of [[from,'출발'],[to,'도착']])for(const k of ['layer','map'])if(nodes.has(key(k,value)))edge(k,value,'portal',r.id,label);
 }
 for(const r of array(catalogs.puzzle?.puzzleRecipes?.content?.recipes))add('puzzle',r.id,r.title??r.name,r);
 for(const n of nodes.values()){
  const r=n.raw,id=n.id;
  if(n.kind==='actor'){
   edge('npc',r.settings?.npcId,n.kind,id,'사용한 NPC');
   edge('voice',r.settings?.tts?.id,n.kind,id,'기준 음색');
  }
  if(n.kind==='assembly'){
   edge('map',r.mapId??r.map?.mapId,n.kind,id,'조립 맵');
   edge('story',r.storyFlow?.storyId,n.kind,id,'조립에 쓰인 스토리','reference',{revision:r.storyFlow?.storyRevision});
   edge('bgm',r.bgm?.id,n.kind,id,'배경 음악');
   edge('bgm',r.outro?.bgm?.id,n.kind,id,'아웃트로 음악');
   for(const clip of array(r.outro?.clips))edge('animation',clip.sequenceId,n.kind,id,'아웃트로');
   for(const p of array(r.puzzles)){
    edge('prop',p.prop?.propId,n.kind,id,'퍼즐 프랍','reference',p.prop);
    if(nodes.has(key('puzzle',p.recipeId)))edge('puzzle',p.recipeId,n.kind,id,'조립 퍼즐');
   }
  }
  if(n.kind==='layer'){
   if(nodes.has(key('background',r.scene?.backgroundId)))edge('background',r.scene.backgroundId,n.kind,id,'배경 원본');
   else if(nodes.has(key('background',r.scene?.sha256)))edge('background',r.scene.sha256,n.kind,id,'배경 원본');
  }
  if(n.kind==='assemblyProp'&&r.reference?.kind==='background-layer')edge('layer',r.reference.bundleId,n.kind,id,'배경 레이어 참조','provenance');
 }
 const edges=[],seen=new Set();
 for(const r of rules){
  if(!nodes.has(r.to))continue;
  // Missing explicit reference stays visible; don't infer edges from titles.
  if(!nodes.has(r.from)){
   if(r.mode==='provenance'||r.pin)edges.push({...r,unavailable:true});
   continue;
  }
  const stamp=[r.from,r.to,r.label,r.mode].join('|');
  if(!seen.has(stamp)){seen.add(stamp);edges.push(r);}
 }
 const stories=[...nodes.values()].filter(n=>n.kind==='story').sort((a,b)=>a.title.localeCompare(b.title,'ko')||a.id.localeCompare(b.id));
 return {nodes,edges,stories};
}
export function scopeStoryFlow(graph,storyKeys){
 const selected=new Set(storyKeys),keys=new Set(storyKeys);
 const expandable=new Set(['story','chapter','dialogue','direction','assembly','character','plan','propDocument','actor','speech']);
 const queue=[...selected];
 while(queue.length){
  const item=queue.shift();
  for(const edge of graph.edges){
   if(edge.from!==item&&edge.to!==item)continue;
   const other=edge.from===item?edge.to:edge.from,node=graph.nodes.get(other);
   if(!node||keys.has(other))continue;
   if(node.kind==='story'&&!selected.has(other))continue;
   keys.add(other);
   if(expandable.has(node.kind))queue.push(other);
  }
 }
 return keys;
}
export function groupedFlowLinks(graph,focus,scope){
 const groups=new Map(),selected=graph.nodes.get(focus);
 if(!selected)return groups;
 for(const edge of graph.edges){
  const incoming=edge.to===focus;
  if(!incoming&&edge.from!==focus)continue;
  const other=incoming?edge.from:edge.to,node=graph.nodes.get(other);
  if(node&&scope&&!scope.has(other))continue;
  const group=incoming?(edge.mode==='provenance'?'생성 당시 참조':'참조·원본'):
    (edge.mode==='child'?'하위 콘텐츠':edge.mode==='provenance'?'독립 생성 결과':'이 항목을 쓰는 곳');
  const bucket=groups.get(group)??new Map();
  const catalog=bucket.get(other)??{node,labels:new Set(),pins:new Set()};
  catalog.labels.add(edge.label);
  if(incoming&&Number.isSafeInteger(edge.pin?.revision)&&node?.revision!==edge.pin.revision)catalog.pins.add('참조 r'+edge.pin.revision);
  bucket.set(other,catalog);groups.set(group,bucket);
 }
 return groups;
}
