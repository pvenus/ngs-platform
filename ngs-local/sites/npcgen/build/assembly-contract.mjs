import {exactScale} from './assembly-sprite-layout.mjs';
import {mapFields,officialId,mapText,regionId,validRoleZOrder,validImageScalePercent} from './map-contract.mjs';
import {propSlug,propSha,propRevision} from './prop-workspace-contract.mjs';
export const assemblyTypes=['assembly.generate','assembly.update'];
export const assemblyPath='/api/assembly-workspace',assemblyRoot='cinematics/assemblies';
export const assemblyPds='/v1/assemblies/ownership/workflow-assembly',assemblyCapability='workflow.assembly.v1';
export const assemblyPuzzleType='binari.ritual-well-water-demo',spiritPuzzleType='binari.ritual-spirit-manifestation';
const coordinate=(p,lo,hi)=>['x','y'].every(k=>Number.isInteger(p[k])&&p[k]>=lo&&p[k]<=hi);
const roleNames=['table','bowl','well','lid'];
export const bowlStates=Object.freeze(['altar-empty','carried-empty','carried-filled','altar-filled']);
export const validPortalConditions=rows=>Array.isArray(rows)&&rows.length<=16&&
 new Set(rows.map(row=>row?.portalId)).size===rows.length&&rows.every(row=>
  mapFields(row,['portalId','propRole','requiredState'])&&regionId(row.portalId)&&row.propRole==='bowl'&&bowlStates.includes(row.requiredState));
export const portalsMatchGraph=(graph,puzzles)=>puzzles.every(p=>
 (p.portalConditions??[]).every(c=>graph.connections.some(e=>e.id===c.portalId)));
export function permitsAssemblyPortal(conditions,id,propState){
 const matches=(conditions??[]).filter(c=>c.portalId===id);
 return matches.every(c=>propState(c.propRole)===c.requiredState);
}
const validBindingPin=q=>mapFields(q,['propId','revision','sha256',...(q&&Object.hasOwn(q,'imageScalePercent')?['imageScalePercent']:[])])&&
 propSlug(q.propId)&&propRevision(q.revision)&&propSha(q.sha256)&&(!Object.hasOwn(q,'imageScalePercent')||validImageScalePercent(q.imageScalePercent));
const validManifestation=p=>mapFields(p,['id','type','layout','attachments','bindings',...(p&&Object.hasOwn(p,'zOrder')?['zOrder']:[]),...(p&&Object.hasOwn(p,'scale')?['scale']:[])])&&
 typeof p.id==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/u.test(p.id)&&
 mapFields(p.layout,['spirit'])&&mapFields(p.layout.spirit,['regionId','x','y'])&&regionId(p.layout.spirit.regionId)&&coordinate(p.layout.spirit,10,90)&&
 mapFields(p.attachments,[])&&mapFields(p.bindings,['spirit'])&&validBindingPin(p.bindings.spirit)&&
 (!Object.hasOwn(p,'zOrder')||validRoleZOrder(p.zOrder,['spirit']))&&
 (!Object.hasOwn(p,'scale')||mapFields(p.scale,['spirit'])&&exactScale(p.scale.spirit));
const actions=['pickup','drop','activate'],modules=['inventory.move.v1','prop.interact.v1','switch.v1'];
const label=v=>typeof v==='string'&&v.length>=1&&v.length<=64&&/^[a-z][a-z0-9]*(?:[-._][a-z0-9]+)*$/u.test(v);
const stateRef=v=>mapFields(v,['role','state'])&&label(v.role)&&label(v.state);
const action=v=>mapFields(v,['kind','target','item'])&&actions.includes(v.kind)&&label(v.target)&&(v.item===null||label(v.item));
const waterRules=[
 ['inventory.move.v1','pickup','bowl',null,'bowl','altar-empty','carried-empty',[]],
 ['switch.v1','activate','lid',null,'lid','closed','open',[]],
 ['prop.interact.v1','drop','well','bowl','bowl','carried-empty','carried-filled',[['lid','open']]],
 ['inventory.move.v1','drop','altar','bowl','bowl','carried-filled','altar-filled',[]],
];
const waterRoles={bowl:['altar-empty','carried-empty','carried-filled','altar-filled'],well:['ready'],altar:['ready'],lid:['closed','open']};
export function validPuzzleDefinition(v){
 if(!mapFields(v,['schemaVersion','entities','rules','goal','solution'])||v.schemaVersion!=='ngs.puzzle-definition.v1'||
 !Array.isArray(v.entities)||v.entities.length!==4||!Array.isArray(v.rules)||v.rules.length!==4||
 !Array.isArray(v.solution)||v.solution.length!==4)return false;
 const seen=new Set();
 for(const entity of v.entities){
  if(!mapFields(entity,['role','initial','states'])||!Object.hasOwn(waterRoles,entity.role)||seen.has(entity.role)||
     entity.initial!==waterRoles[entity.role][0]||!Array.isArray(entity.states)||entity.states.length!==waterRoles[entity.role].length)return false;
  const ids=new Set();
  for(const state of entity.states){
   if(!mapFields(state,['id','held','payload'])||!waterRoles[entity.role].includes(state.id)||ids.has(state.id)||
      state.held!==(entity.role==='bowl'&&state.id.startsWith('carried-'))||
      state.payload!==(entity.role==='bowl'?state.id.split('-')[1]:state.id))return false;
   ids.add(state.id);
  }
  seen.add(entity.role);
 }
 const known=v=>stateRef(v)&&Object.hasOwn(waterRoles,v.role)&&waterRoles[v.role].includes(v.state);
 const knownAction=v=>action(v)&&Object.hasOwn(waterRoles,v.target)&&(v.item===null||Object.hasOwn(waterRoles,v.item));
 if(!known(v.goal)||v.goal.role!=='bowl'||v.goal.state!=='altar-filled'||!v.solution.every(knownAction))return false;
 const expected=new Set(waterRules.map(r=>JSON.stringify(r)));
 for(const r of v.rules){
  if(!mapFields(r,Object.keys({module:0,action:0,from:0,to:0,requires:0}))||!modules.includes(r.module)||!knownAction(r.action)||
     !known(r.from)||!known(r.to)||r.from.role!==r.to.role||!Array.isArray(r.requires)||r.requires.length>32||!r.requires.every(known)||
     !expected.delete(JSON.stringify([r.module,r.action.kind,r.action.target,r.action.item,r.from.role,r.from.state,r.to.state,
      r.requires.map(c=>[c.role,c.state])])))return false;
 }
 return expected.size===0;
}
const sprinkleId=id=>typeof id==='string'&&/^[a-z][a-z0-9-]{0,63}$/u.test(id);
export function assemblyCompletionIds(puzzles){
 return puzzles.flatMap(p=>[p.id,...(p.sprinkle?[p.sprinkle.id]:[]),...(p.trail?[p.trail.points.at(-1).id]:[]),...(p.trail?.epilogue?[p.trail.epilogue.id]:[])]);
}
const uniqueAssemblyIds=puzzles=>{
 const ids=puzzles.flatMap(p=>[p.id,...(p.sprinkle?[p.sprinkle.id]:[]),...(p.trail?.points??[]).map(pt=>pt.id),...(p.trail?.epilogue?[p.trail.epilogue.id]:[])]);
 return new Set(ids).size===ids.length;
};
export function validAssemblyTrailLinks(puzzles,flow){
 const triggers=flow?.triggers??[],cueIndexes=new Map(triggers.map((t,i)=>[t.id,i]));
 return puzzles.every(p=>{
  const unlock=p.sprinkle?.afterOfferingTriggerId;
  if(unlock){
   const oi=cueIndexes.get(unlock),offer=triggers[oi];
   if(offer?.kind!=='puzzle.completed'||offer.targetId!==p.id||
    !triggers.slice(oi+1).some(t=>t.kind==='puzzle.completed'&&t.targetId===p.sprinkle.id)||
    triggers.slice(0,oi).some(t=>t.kind==='puzzle.completed'&&t.targetId===p.sprinkle.id))return false;
  }
  if(!p.trail)return true;
  const i=cueIndexes.get(p.trail.afterTriggerId),cue=triggers[i],final=p.trail.points.at(-1).id;
  if(cue?.kind!=='puzzle.completed'||cue.targetId!==p.sprinkle.id||
   triggers.slice(0,i).some(t=>t.kind==='puzzle.completed'&&t.targetId===final))return false;
  const epilogue=p.trail.epilogue;
  if(!epilogue)return true;
  const j=cueIndexes.get(epilogue.afterTriggerId),later=triggers[j];
  return j>i&&later?.kind==='puzzle.completed'&&later.targetId===final&&
   !triggers.slice(0,j).some(t=>t.kind==='puzzle.completed'&&t.targetId===epilogue.id);
 });
}
const validSprinkle=v=>mapFields(v,['id','layout','binding'])&&sprinkleId(v.id)&&
 mapFields(v.layout,['regionId','x','y'])&&regionId(v.layout.regionId)&&coordinate(v.layout,10,90)&&
 mapFields(v.binding,['propId','revision','sha256'])&&validBindingPin(v.binding);
const validSprinkleStep=v=>{
 const order=Object.hasOwn(v??{},'afterOfferingTriggerId'),sight=Object.hasOwn(v??{},'requiresSpiritSight');
 const generated=v?.visual==='spirit-trace';
 return mapFields(v,['id','layout',generated?'visual':'binding',...(order?['afterOfferingTriggerId']:[]),...(sight?['requiresSpiritSight']:[])])&&
  (!order||sprinkleId(v.afterOfferingTriggerId))&&(!sight||typeof v.requiresSpiritSight==='boolean')&&
  (generated?v.requiresSpiritSight===true&&sprinkleId(v.id)&&mapFields(v.layout,['regionId','x','y'])&&regionId(v.layout.regionId)&&coordinate(v.layout,10,90):
   validSprinkle({id:v.id,layout:v.layout,binding:v.binding}));
};
const validGeneratedGround=(v,style)=>mapFields(v,['id','layout','visual'])&&v.visual===style&&sprinkleId(v.id)&&
 mapFields(v.layout,['regionId','x','y'])&&regionId(v.layout.regionId)&&coordinate(v.layout,10,90);
const validEpilogue=v=>{
 const generated=v?.visual==='gate-puddle';
 if(!mapFields(v,['id','layout',generated?'visual':'binding','afterTriggerId'])||!sprinkleId(v.afterTriggerId))return false;
 const {afterTriggerId,...point}=v;
 return generated?validGeneratedGround(point,'gate-puddle'):validSprinkle(point);
};
const validTrail=v=>{
 const cinematic=Object.hasOwn(v??{},'encounter'),epilogue=Object.hasOwn(v??{},'epilogue');
 return mapFields(v,['afterTriggerId','points',...(epilogue?['epilogue']:[]),...(cinematic?['encounter','encounterEndBeat']:[])])&&sprinkleId(v.afterTriggerId)&&
  (!cinematic||v.encounter==='cinematic-skip'&&sprinkleId(v.encounterEndBeat))&&Array.isArray(v.points)&&v.points.length>=2&&v.points.length<=8&&
  v.points.every((p,i)=>validSprinkle(p)||validGeneratedGround(p,i===v.points.length-1?'door-omen':'footprint'))&&
  (!epilogue||validEpilogue(v.epilogue));
};
export function validAssemblyPuzzle(p){
 if(p?.type===spiritPuzzleType)return validManifestation(p);
 return mapFields(p,['id','type','layout','attachments','bindings',...(p&&Object.hasOwn(p,'zOrder')?['zOrder']:[]),...(p&&Object.hasOwn(p,'scale')?['scale']:[]),...(p&&Object.hasOwn(p,'portalConditions')?['portalConditions']:[]),...(p&&Object.hasOwn(p,'definition')?['definition']:[]),...(p&&Object.hasOwn(p,'sprinkle')?['sprinkle']:[]),...(p&&Object.hasOwn(p,'trail')?['trail']:[])])&&
  (!Object.hasOwn(p,'zOrder')||validRoleZOrder(p.zOrder,roleNames))&&
  (!Object.hasOwn(p,'definition')||validPuzzleDefinition(p.definition))&&
  (!Object.hasOwn(p,'portalConditions')||validPortalConditions(p.portalConditions))&&
  (!Object.hasOwn(p,'sprinkle')||validSprinkleStep(p.sprinkle))&&
  (!Object.hasOwn(p,'trail')||Boolean(p.sprinkle)&&validTrail(p.trail))&&
  (!Object.hasOwn(p,'scale')||mapFields(p.scale,roleNames)&&roleNames.every(k=>exactScale(p.scale[k])))&&typeof p.id==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/u.test(p.id)&&p.type===assemblyPuzzleType&&
  mapFields(p.layout,['altar','well'])&&['altar','well'].every(k=>mapFields(p.layout[k],['regionId','x','y'])&&regionId(p.layout[k].regionId)&&coordinate(p.layout[k],10,90))&&
  mapFields(p.attachments,['bowl','lid'])&&['bowl','lid'].every(k=>mapFields(p.attachments[k],['x','y'])&&coordinate(p.attachments[k],-12,12))&&
  mapFields(p.bindings,roleNames)&&roleNames.every(k=>validBindingPin(p.bindings[k]));
}
export const puzzleList=p=>Array.isArray(p)&&p.length<=16&&p.every(validAssemblyPuzzle)&&uniqueAssemblyIds(p);
export function validAssemblyRequest(p,type){
 if(!assemblyTypes.includes(type)||p?.projectId!=='binari')return false;
 if(type==='assembly.generate'){
  const shared=officialId(p.mapId)&&mapText(p.title,100)&&mapText(p.intent,2000);
  if(p.schemaVersion==='ngs.assembly-generate.v1')
   return shared&&mapFields(p,['schemaVersion','projectId','title','mapId','puzzleType','intent'])&&p.puzzleType===assemblyPuzzleType;
  const v3=p.schemaVersion==='ngs.assembly-generate.v3', v4=p.schemaVersion==='ngs.assembly-generate.v4';
  return shared&&(v3||v4||p.schemaVersion==='ngs.assembly-generate.v2')&&mapFields(p,['schemaVersion','projectId','title','mapId','intent','puzzles'])&&
   Array.isArray(p.puzzles)&&p.puzzles.length>=1&&p.puzzles.length<=(v4?1:8)&&p.puzzles.every(q=>{
    const spirit=v3&&q?.type===spiritPuzzleType;
    return mapFields(q,['id','type','intent',...(spirit?['prop']:[])])&&typeof q.id==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/u.test(q.id)&&
     (spirit?mapFields(q.prop,['propId','revision','sha256'])&&propSlug(q.prop.propId)&&propRevision(q.prop.revision)&&propSha(q.prop.sha256):q.type===assemblyPuzzleType)&&
     (q.intent===''||mapText(q.intent,1000));
   })&&
   new Set(p.puzzles.map(q=>q.id)).size===p.puzzles.length;
 }
 return mapFields(p,['schemaVersion','projectId','assemblyId','expectedRevision','puzzles'])&&p.schemaVersion==='ngs.assembly-update.v1'&&
  officialId(p.assemblyId)&&propRevision(p.expectedRevision)&&puzzleList(p.puzzles);
}
export const validAssemblyBgm=v=>v===null||mapFields(v,['id','sha256'])&&typeof v.id==='string'&&
 /^(?:request\.official|audio\.import)\.[a-f0-9]{64}$/u.test(v.id)&&propSha(v.sha256);
export const assemblyOutroAudioFadeMs=3000;
const titleCardText=text=>typeof text==='string'&&text.isWellFormed()&&text===text.trim()&&
 [...text].length>=1&&[...text].length<=60&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text);
export function validCinematicTransitions(value,flow,outro){
 if(!Array.isArray(value)||value.length>128)return false;
 const edges=new Set(),scopes=new Set((Array.isArray(flow?.triggers)?flow.triggers:[]).map(t=>t?.id));
 const ending=Array.isArray(outro?.clips)?outro.clips:[];
 for(const row of value){
  if(!mapFields(row,['scopeId','fromSequenceId','toSequenceId','mode','durationMs'])||
     !(row.scopeId==='outro'||scopes.has(row.scopeId))||
     !officialId(row.fromSequenceId)||!officialId(row.toSequenceId)||
     !['fade','paperTurn','burnDissolve'].includes(row.mode)||
     !Number.isInteger(row.durationMs)||!(row.mode==='fade'?row.durationMs===0:row.durationMs>=100&&row.durationMs<=1800))return false;
  if(row.scopeId==='outro'&&!ending.some((clip,i)=>clip?.sequenceId===row.fromSequenceId&&ending[i+1]?.sequenceId===row.toSequenceId))return false;
  const id=JSON.stringify([row.scopeId,row.fromSequenceId,row.toSequenceId]);
  if(edges.has(id))return false;
  edges.add(id);
 }
 return true;
}
export function validAssemblyOutro(outro){
 const hasAudioFade=Object.hasOwn(outro??{},'audioFadeMs');
 const validMs=ms=>Number.isInteger(ms)&&ms>=0&&ms<=10000;
 const clips=outro?.clips;
 return mapFields(outro,['clips','bgm',...(hasAudioFade?['audioFadeMs']:[])])&&
  outro.bgm!==null&&validAssemblyBgm(outro.bgm)&&(!hasAudioFade||validMs(outro.audioFadeMs))&&
  Array.isArray(clips)&&clips.length>=1&&clips.length<=8&&new Set(clips.map(c=>c?.sequenceId)).size===clips.length&&
  clips.every((c,i)=>{
   const titleCard=Object.hasOwn(c??{},'titleCard');
   return mapFields(c,['sequenceId','playbackRate','fade',...(titleCard?['titleCard']:[])])&&
    typeof c.sequenceId==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(c.sequenceId)&&
    Number.isFinite(c.playbackRate)&&c.playbackRate>=.5&&c.playbackRate<=.7&&
    mapFields(c.fade,['inMs','outMs','overlap'])&&validMs(c.fade.inMs)&&validMs(c.fade.outMs)&&typeof c.fade.overlap==='boolean'&&
    (!titleCard||i===clips.length-1&&mapFields(c.titleCard,['title','subtitle'])&&titleCardText(c.titleCard.title)&&titleCardText(c.titleCard.subtitle));
  });
}
export function validAssemblyState(p){
 const hasOutro=Object.hasOwn(p??{},'outro');
 return (!hasOutro||Boolean(p.storyFlow?.finishAfterTriggerId)&&validAssemblyOutro(p.outro))&&
  mapFields(p,['schemaVersion','projectId','assemblyId','revision','updatedAt','officialRequestId','title','map','puzzles',...(Object.hasOwn(p??{},'storyFlow')?['storyFlow']:[]),...(Object.hasOwn(p??{},'bgm')?['bgm']:[]),...(hasOutro?['outro']:[]),...(Object.hasOwn(p??{},'cinematicTransitions')?['cinematicTransitions']:[])])&&(!Object.hasOwn(p??{},'cinematicTransitions')||validCinematicTransitions(p.cinematicTransitions,p.storyFlow,p.outro))&&(!Object.hasOwn(p??{},'bgm')||validAssemblyBgm(p.bgm))&&(!Object.hasOwn(p??{},'storyFlow')||validStoryFlow(p.storyFlow))&&
  p.schemaVersion==='ngs.assembly.v1'&&p.projectId==='binari'&&officialId(p.assemblyId)&&officialId(p.officialRequestId)&&
  propRevision(p.revision)&&Number.isSafeInteger(p.updatedAt)&&p.updatedAt>=0&&mapText(p.title,100)&&
  mapFields(p.map,['mapId','revision','officialRequestId'])&&officialId(p.map.mapId)&&propRevision(p.map.revision)&&officialId(p.map.officialRequestId)&&puzzleList(p.puzzles)&&validAssemblyTrailLinks(p.puzzles,p.storyFlow)&&validAssemblySceneStateLinks(p.puzzles,p.storyFlow);
}
export function assemblyReachable(graph,puzzles){
 const reaches=(from,to)=>{
  const seen=new Set([from]),pending=[from];
  while(pending.length){const id=pending.shift();if(id===to)return true;
   for(const edge of graph.connections)if(edge.from===id&&!seen.has(edge.to)){seen.add(edge.to);pending.push(edge.to);}}
  return false;
 };
 return puzzles.every(p=>{
  if(p.type===spiritPuzzleType){const {regionId}=p.layout.spirit;return graph.regions.some(r=>r.id===regionId)&&reaches(graph.startRegionId,regionId);}
  const a=p.layout.altar.regionId,b=p.layout.well.regionId;
  const progression=[b,...(p.sprinkle?.afterOfferingTriggerId?[a]:[]),...(p.sprinkle?[p.sprinkle.layout.regionId]:[]),...(p.trail?.points??[]).map(pt=>pt.layout.regionId),...(p.trail?.epilogue?[p.trail.epilogue.layout.regionId]:[])];
  return progression.every((id,i)=>graph.regions.some(r=>r.id===id)&&(i===0||reaches(progression[i-1],id)))&&
   graph.regions.some(r=>r.id===a)&&graph.regions.some(r=>r.id===b)&&reaches(graph.startRegionId,a)&&reaches(a,b)&&reaches(b,a);
 });
}

export const validStoryPlaybackRate=v=>Number.isFinite(v)&&v>=0.1&&v<=2;
const storyWarpFacings=['n','ne','e','se','s','sw','w','nw'];
export const validStoryWarp=v=>mapFields(v,['regionId','x','y','facing'])&&regionId(v.regionId)&&
 ['x','y'].every(k=>Number.isInteger(v[k])&&v[k]>=0&&v[k]<=100)&&storyWarpFacings.includes(v.facing);
const propEventTarget=/^[a-z0-9][a-z0-9-]{0,63}:[a-z][a-z0-9-]{0,63}$/u;
const sceneFlagList=v=>Array.isArray(v)&&v.length>=1&&v.length<=16&&v.every(sprinkleId)&&new Set(v).size===v.length;
export function validAssemblySceneState(v,triggers=[]){
 if(!mapFields(v,['rules','waypoints'])||!Array.isArray(v.rules)||v.rules.length>64||!Array.isArray(v.waypoints)||v.waypoints.length>32)return false;
 const triggerIds=new Set(triggers.map(t=>t?.id)),events=new Set(),flags=new Set(),portals=new Set();
 for(const rule of v.rules){
  const prop=rule?.event==='prop.state';
  if(!mapFields(rule,['event','targetId','set',...(prop?['state']:[])])||
   !['prop.state','puzzle.completed','story.completed'].includes(rule.event)||!sceneFlagList(rule.set)||
   (prop?typeof rule.targetId!=='string'||!propEventTarget.test(rule.targetId)||!sprinkleId(rule.state):!sprinkleId(rule.targetId))||
   rule.event==='story.completed'&&!triggerIds.has(rule.targetId))return false;
  const key=[rule.event,rule.targetId,rule.state??''].join('|');
  if(events.has(key))return false;
  events.add(key);for(const flag of rule.set)flags.add(flag);
 }
 return v.waypoints.every(w=>{
  if(!mapFields(w,['portalId','requires'])||!regionId(w.portalId)||portals.has(w.portalId)||!sceneFlagList(w.requires)||!w.requires.every(id=>flags.has(id)))return false;
  portals.add(w.portalId);return true;
 });
}
export function validAssemblySceneStateLinks(puzzles,flow,graph=null){
 const config=flow?.sceneState;
 if(config===undefined)return true;
 if(!validAssemblySceneState(config,flow.triggers))return false;
 const puzzlesIds=new Set(puzzles.map(p=>p.id)),completionIds=new Set(assemblyCompletionIds(puzzles));
 return config.rules.every(r=>r.event==='prop.state'?puzzlesIds.has(r.targetId.split(':',1)[0]):
    r.event!=='puzzle.completed'||completionIds.has(r.targetId))&&
  (!graph||config.waypoints.every(w=>graph.connections.some(portal=>portal.id===w.portalId)));
}
const validCutBgm=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=32&&
 Object.entries(v).every(([beat,pin])=>label(beat)&&pin!==null&&validAssemblyBgm(pin));
export function validStoryFlow(v){
 if(v===null)return true;
 const fields=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
 const oid=x=>typeof x==='string'&&/^request\.official\.[a-f0-9]{64}$/u.test(x);
 const key=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{0,63}$/u.test(x);
 const bounded=(n,l,r)=>Number.isInteger(n)&&n>=l&&n<=r;
 const sceneState=Object.hasOwn(v??{},'sceneState'),finish=Object.hasOwn(v??{},'finishAfterTriggerId');
 if(!fields(v,['storyId','storyRevision','storyOfficialId','triggers',...(sceneState?['sceneState']:[]),...(finish?['finishAfterTriggerId']:[])])||!oid(v.storyId)||!oid(v.storyOfficialId)||
    !Number.isSafeInteger(v.storyRevision)||v.storyRevision<1||!Array.isArray(v.triggers)||!v.triggers.length||v.triggers.length>32||sceneState&&!validAssemblySceneState(v.sceneState,v.triggers))return false;
 if(finish&&(!key(v.finishAfterTriggerId)||v.triggers.at(-1)?.id!==v.finishAfterTriggerId))return false;
 const validFades=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length>=1&&Object.keys(v).length<=32&&
  Object.entries(v).every(([id,f])=>key(id)&&fields(f,['inMs','outMs','overlap'])&&bounded(f.inMs,0,10000)&&bounded(f.outMs,0,10000)&&typeof f.overlap==='boolean');
 const seen=new Set();
 return v.triggers.every(t=>{
  const area=t?.kind==='area.enter';
  const warp=Object.hasOwn(t??{},'warp'),lock=Object.hasOwn(t??{},'lockControls'),rate=Object.hasOwn(t??{},'playbackRate'),fades=Object.hasOwn(t??{},'cinematicFades'),music=Object.hasOwn(t??{},'cinematicBgm');
  if(!fields(t,['id','kind','targetId','fromBeatId','toBeatId',...(area?['area']:[]),...(warp?['warp']:[]),...(lock?['lockControls']:[]),...(rate?['playbackRate']:[]),...(fades?['cinematicFades']:[]),...(music?['cinematicBgm']:[])])||
     music&&!validCutBgm(t.cinematicBgm)||
     fades&&!validFades(t.cinematicFades)||
     warp&&!validStoryWarp(t.warp)||lock&&typeof t.lockControls!=='boolean'||rate&&!validStoryPlaybackRate(t.playbackRate)||
     !['region.enter','area.enter','puzzle.completed'].includes(t.kind)||!['id','targetId','fromBeatId','toBeatId'].every(k=>key(t[k]))||seen.has(t.id)||
     area&&(!fields(t.area,['x','y','radius'])||!bounded(t.area.x,0,100)||!bounded(t.area.y,0,100)||!bounded(t.area.radius,1,35)))return false;
  seen.add(t.id);return true;
 });
}
