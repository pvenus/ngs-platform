import {attachMechanics,detachMechanics,openMechanicsEditor,mechanicLabels} from './assembly-mechanics-editor.mjs';
import {drawSavedBackgroundPlacement} from './background-layer-placement-ui.mjs';
import {storyPath} from './story-contract.mjs';
import {sceneDialogueDocuments,sceneDialogueDocumentLabel,sceneDialogueLineRef,sceneDialogueDocKey,displaySceneDialogueLine,sceneDialogueSpeakers,sceneActorPortraitOptions,scenePortraitKey,scenePortraitUrl,scenePortraitTabMedia} from './scene-dialogue-lines.mjs';
import {bindFlowCamera,bindFlowDivider} from './flow-canvas-controls.mjs';
import {assemblyPath} from './assembly-contract.mjs';
import {assemblyUpdateRoot,fileUpdateSchema,fileUpdateType,sceneAssemblyFromRequest,sceneAssemblyId,sceneAssemblyKind,validSceneAssemblyGraph,flattenSceneAssemblyGraph,projectIndependentPuzzleScenes,sceneCanvasCoordinateLimit,validSceneCanvasCoordinate,maxPlayerActorFrames} from './file-update-envelope.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {actorPath,validActorRecord} from './actor-contract.mjs';
import {propWorkspacePath,propSlug} from './prop-workspace-contract.mjs';
import {openSceneCinematicEditor} from './scene-cinematic-editor.mjs';

export function edgePath(from,to){
 // Arrow ends meet the boundary of each card, including backward and vertical links.
 const aw=(from.width??176)/2,bw=(to.width??176)/2,ah=(from.height??64)/2,bh=(to.height??64)/2;
 const ax=from.x+aw,bx=to.x+bw,ay=from.y+ah,by=to.y+bh;
 const dx=(bx-ax)||.0001,dy=by-ay;
 const a=Math.min(aw/Math.abs(dx),ah/(Math.abs(dy)||.0001));
 const b=Math.min(bw/Math.abs(dx),bh/(Math.abs(dy)||.0001));
 const x1=ax+dx*a,y1=ay+dy*a,x2=bx-dx*b,y2=by-dy*b;
 const bend=Math.min(56,Math.hypot(dx,dy)*.16),len=Math.hypot(dx,dy);
 const cx=(x1+x2)/2-dy/len*bend,cy=(y1+y2)/2+dx/len*bend;
 return 'M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2;
}
// The assembly's saved refs select portal IDs only. Direction and endpoints
// come from the map route; a scene-state edge never implies map travel.
export function reciprocalMapRoutes(portals,references,maps){
 const selected=new Set(references.filter(r=>r.kind==='warp').map(r=>r.id));
 const backgroundOf=new Map(maps.map(r=>[r.bundleId,r.backgroundId]));
 const directed=new Map();
 for(const p of portals){
  if(!p||!selected.has(p.id)||p.sceneOnly||p.from===p.to||!backgroundOf.has(p.from)||!backgroundOf.has(p.to)||backgroundOf.get(p.from)===backgroundOf.get(p.to))continue;
  directed.set(JSON.stringify([p.from,p.to]),p);
 }
 return [...directed.values()].filter(p=>p.from<p.to&&directed.has(JSON.stringify([p.to,p.from])))
  .map(p=>({from:p.from,to:p.to,forward:p.id,returnPortal:directed.get(JSON.stringify([p.to,p.from])).id}));
}
const buttonStateOutput=b=>b?.action?.type==='set-button-state'?b.action.stateId:null;
const sceneTriggerNames={'prop-button':'프랍 버튼','prop-state':'프랍 상태','puzzle-signal':'퍼즐 신호','dialogue-complete':'대사 완료'};
export function sceneTransitionResources(graph){
 const props=new Map((graph.mapObjects?.props??[]).map(p=>[p.id,p.title]));
 const titles=new Map((graph.states??[]).map(s=>[s.id,s.title]));
 const slots=new Map(),puzzles=new Map(),propStates=new Map();
 const add=(id,state)=>{
  if(typeof state!=='string'||!state)return;
  if(!propStates.has(id))propStates.set(id,new Set());
  propStates.get(id).add(state);
 };
 const labels={'purchase-open':'구매 가능','purchase-requested':'구매 요청','purchase-complete':'구매 완료'};
 for(const a of graph.playback?.actions??[]){
  const p=a.params;
  if(a.type!=='memory'||typeof p?.id!=='string')continue;
  puzzles.set(p.id,{title:p.stateBridge?'장터 퍼즐':(titles.get(a.stateId)??p.id),signals:labels});
  const inherited=p.inspection?.buttons??[];
  const buttonFor=(id,index)=>{
   const child=p.props?.find(x=>x.id===id);
   return child&&(child.inspection?.buttons??inherited).find(x=>x.index===index&&x.action?.type==='market-buy');
  };
  const rows=p.stateBridge?.previewRoles??(p.reactions??[]).flatMap(r=>{
   const child=p.props?.find(x=>x.id===r.propId);
   const button=(child?.inspection?.buttons??inherited).find(x=>x.action?.type==='market-buy'&&x.index>0);
   return button&&child.puzzles?.some(n=>n.onRejectPropState===r.propState)?
    [{reactionId:r.id,propId:r.propId,buttonIndex:button.index}]:[];
  });
  for(const row of rows){
   const button=buttonFor(row.propId,row.buttonIndex);
   slots.set(row.reactionId,{title:(props.get(row.propId)??row.propId)+' · #'+row.buttonIndex+' '+(button?.label??'사기'),
    valid:props.has(row.propId)&&Boolean(button)});
  }
  for(const r of p.reactions??[])add(r.propId,r.propState);
  for(const child of p.props??[])for(const puzzle of child.puzzles??[])
   for(const k of ['onEnterPropState','onRejectPropState','onOfferPropState','onPurchasePropState'])add(child.id,puzzle[k]);
  for(const q of [...(p.stateBridge?.requires??[]),p.stateBridge?.complete].filter(Boolean))add(q.propId,q.state);
 }
 for(const r of graph.playback?.propRecipes??[]){
  const id=r.propId??r.id;
  for(const row of r.params?.stateMachine?.states??[])add(id,row.id);
 }
 const dialogues=new Set((graph.dialogueBindings??[]).map(d=>d.stateId));
 return {props,slots,puzzles,propStates,dialogues};
}
export function describeSceneTransition(edge,resources){
 const t=edge.trigger;
 if(!t)return {label:'씬 전이',problem:null};
 if(t.type==='prop-button'){
  const slot=resources.slots.get(t.slotId);
  return {label:'프랍 버튼 · '+(slot?.title??t.slotId),problem:slot?.valid?null:'연결된 프랍 또는 버튼 슬롯을 찾을 수 없어요.'};
 }
 if(t.type==='prop-state')return {label:'프랍 상태 · '+(resources.props.get(t.propId)??t.propId)+' · '+t.state,
  problem:resources.props.has(t.propId)&&resources.propStates.get(t.propId)?.has(t.state)?null:'프랍 또는 해당 상태를 찾을 수 없어요.'};
 if(t.type==='puzzle-signal'){
  const p=resources.puzzles.get(t.puzzleId);
  return {label:'퍼즐 신호 · '+(p?.title??t.puzzleId)+' · '+(p?.signals[t.signal]??t.signal),
   problem:p&&Object.hasOwn(p.signals,t.signal)?null:'퍼즐 또는 해당 신호를 찾을 수 없어요.'};
 }
 if(t.type==='dialogue-complete')return {label:'대사 완료',
  problem:resources.dialogues.has(edge.from)?null:'출발 상태에 연결된 대사가 없어요.'};
 return {label:t.type,problem:'지원하지 않는 전이 신호예요.'};
}
export function sceneTransitionDiagnostics(graph,resources=sceneTransitionResources(graph)){
 const edges=graph.transitions??[];
 const issues=edges.flatMap(e=>{
  const {problem}=describeSceneTransition(e,resources);
  return problem?[{from:e.from,to:e.to,problem}]:[];
 });
 for(const action of graph.playback?.actions??[]){
  const p=action.params;
  if(action.type!=='memory'||p?.graphControl!==true)continue;
  const signals=['purchase-open','purchase-requested','purchase-complete'];
  const routes=Object.fromEntries(signals.map(signal=>[signal,edges.filter(e=>e.trigger?.type==='puzzle-signal'&&e.trigger.puzzleId===p.id&&e.trigger.signal===signal)]));
  for(const signal of signals){
   const rows=routes[signal];
   if(rows.length!==1)issues.push({from:rows[0]?.from??p.entryStateId,problem:(resources.puzzles.get(p.id)?.signals[signal]??signal)+
    (rows.length?' 신호가 여러 전이에 연결돼 있어요.':' 신호가 연결되지 않았어요.')});
  }
  if(p.stateBridge?.unlock?.allowPreview)for(const role of p.stateBridge.previewRoles??[]){
   const rows=edges.filter(e=>e.from===p.entryStateId&&e.trigger?.type==='prop-button'&&e.trigger.slotId===role.reactionId);
   const label=resources.slots.get(role.reactionId)?.title??role.reactionId;
   if(rows.length!==1)issues.push({from:p.entryStateId,problem:label+(rows.length?' 버튼 반응 전이가 여러 개예요.':' 버튼 반응 전이가 빠졌어요.')});
  }
  for(const edge of edges){
   if((edge.trigger?.type!=='prop-button'&&edge.trigger?.type!=='prop-state')||!resources.dialogues.has(edge.to))continue;
   const belongs=edge.from===p.entryStateId||routes['purchase-requested'].some(r=>r.from===edge.from);
   if(!belongs)continue;
   const returns=edges.filter(e=>e.from===edge.to&&e.trigger?.type==='dialogue-complete');
   if(returns.length!==1)issues.push({from:edge.to,problem:returns.length?'대사 완료 전이가 여러 개예요.':'대사 완료 후 이어질 전이가 빠졌어요.'});
  }
  const scope=graph.independentPuzzleScenes?.find(row=>row.actionId===p.id);
  for(const edge of routes['purchase-requested'])if(resources.dialogues.has(edge.to)&&
    !edges.some(e=>e.from===edge.to&&(e.trigger?.type==='dialogue-complete'||
     Array.isArray(scope?.reactions)&&e.trigger?.type==='puzzle-signal'&&e.trigger.puzzleId===p.id&&e.trigger.signal==='purchase-complete')))
   issues.push({from:edge.to,problem:'구매 대사 완료 후 이어질 전이가 빠졌어요.'});
 }
 const groups=puzzleSceneGroups(graph),owners=new Map();
 for(const g of groups){
  if([...g.members].some(id=>owners.has(id))){
   issues.push({from:g.entry,problem:'다른 퍼즐 씬과 같은 서브 상태를 사용하고 있어요.'});
   continue;
  }
  for(const state of g.members)owners.set(state,g);
  if(!g.completionReachable)issues.push({from:g.entry,to:g.completion,problem:'퍼즐 씬 진입에서 완료까지 연결되지 않았어요.'});
 }
 for(const e of edges)if(puzzleSceneBoundary(e,owners)?.valid===false)
  issues.push({from:e.from,to:e.to,problem:'퍼즐 씬은 진입·완료 상태에서만 바깥 씬과 이어져요.'});
 return issues;
}
// The frame is a view over real host-scene states and links, not a new data
// hierarchy. Exclude other episodes and never follow past the completion pin.
export function puzzleSceneGroups(graph){
 const states=new Map((graph.states??[]).map(s=>[s.id,s]));
 const edges=graph.transitions??[];
 const episodes=(graph.playback?.actions??[]).filter(a=>a.type==='memory'&&a.params?.graphControl===true);
 const entries=new Set(episodes.map(a=>a.params.entryStateId));
 const groups=[],independent=graph.independentPuzzleScenes??[];
 for(const action of episodes){
  const p=action.params,scope=independent.find(row=>row.actionId===p.id),entry=states.get(p.entryStateId),done=states.get(p.completionStateId);
  if(!entry?.parentId||!done||done.parentId!==entry.parentId||done.id===entry.id)continue;
  const protectedIds=new Set([action.stateId,p.returnStateId,p.continuationStateId,...entries]);
  protectedIds.delete(entry.id);
  const explicit=scope?new Set(scope.stateIds):null;
  const members=new Set([entry.id]),pending=[entry.id];
  while(pending.length){
   const id=pending.pop();
   if(id===done.id)continue;
   for(const e of edges){
    if(e.from!==id||!e.trigger||protectedIds.has(e.to)||states.get(e.to)?.parentId!==entry.parentId||
       explicit&&!explicit.has(e.to)||e.trigger.type==='puzzle-signal'&&e.trigger.puzzleId!==p.id||members.has(e.to))continue;
    members.add(e.to);pending.push(e.to);
   }
  }
  const completionReachable=members.has(done.id);
  members.add(done.id);
  groups.push({id:p.id,title:scope?.title??(p.stateBridge?'장터':entry.title),action,parentId:entry.parentId,
   entry:entry.id,completion:done.id,returnId:p.returnStateId,members:explicit??members,completionReachable,scope});
 }
 return groups;
}
export function puzzleSceneBoundary(edge,owners){
 const origin=owners.get(edge.from),destination=owners.get(edge.to);
 if(origin===destination)return null;
 const exits=!origin||edge.from===origin.completion&&edge.to===origin.returnId;
 const enters=!destination||edge.to===destination.entry&&edge.from===destination.action.stateId;
 return {valid:exits&&enters,origin,destination};
}
export function separateIndependentPuzzleScenes(content,scopes){
 if(!scopes?.length)return content;
 const byState=new Map(),byAction=new Map(scopes.map(row=>[row.actionId,row])),connectors=new Set();
 const pair=e=>JSON.stringify([e.from,e.to]);
 const rows=new Map(scopes.map(scope=>{
  scope.stateIds.forEach(id=>byState.set(id,scope.id));
  scope.connectors.forEach(e=>connectors.add(pair(e)));
  return [scope.id,{id:scope.id,title:scope.title,entryStateId:scope.entryStateId,completionStateId:scope.completionStateId,
   states:[],transitions:[],dialogueBindings:[],puzzle:null,...(Array.isArray(scope.reactions)?{reactions:structuredClone(scope.reactions)}:{})}];
 }));
 const mainStates=content.mainStates.map(main=>{
  const subStates=main.subStates.filter(state=>{
   const owner=rows.get(byState.get(state.id));
   if(owner){owner.states.push(state);return false;}
   return true;
  });
  const subTransitions=main.subTransitions.filter(edge=>{
   const owner=rows.get(byState.get(edge.from));
   if(owner&&owner.id===byState.get(edge.to)){owner.transitions.push(edge);return false;}
   // Only the exact view-only connector pairs are omitted.
   return !connectors.has(pair(edge));
  });
  return {...main,subStates,subTransitions};
 });
 const dialogueBindings=content.dialogueBindings.filter(binding=>{
  const owner=rows.get(byState.get(binding.stateId));
  if(owner){owner.dialogueBindings.push(binding);return false;}
  return true;
 });
 const playback={...content.playback,actions:content.playback.actions.map(action=>{
  const scope=action.type==='memory'?byAction.get(action.params?.id):null;
  if(!scope)return action;
  const {id,triggerProp,returnStateId,continuationStateId,gatedPortals,entryStateId,completionStateId,...params}=action.params;
  rows.get(scope.id).puzzle={type:'market',params};
  return {...action,params:{id,puzzleSceneId:scope.id,triggerProp,returnStateId,continuationStateId,
   ...(gatedPortals===undefined?{}:{gatedPortals})}};
 })};
 return {...content,mainStates,dialogueBindings,playback,puzzleScenes:[...rows.values()]};
}
const empty=()=>({playback:null,maps:[],title:'새 조립',initialStateId:null,states:[],transitions:[],references:[],dialogueBindings:[],actorBindings:[],mapBindings:[],mapArrivals:[],mapWarps:null,mapObjects:{props:[],zones:[],events:[]},cinematicBindings:[],playerActorFrames:[],worldActorFrames:[],defaultPlayerActorFrameId:null,storyId:null});
// Editing uses one flat canvas model; only the nested shape is sent on save.
export function nestSceneAssemblyGraph({maps=null,playback=null,title,initialStateId,states,transitions,references,dialogueBindings=[],actorBindings=[],mapBindings=[],mapArrivals=[],mapWarps=null,mapObjects={props:[],zones:[],events:[]},cinematicBindings=[],playerActorId=null,playerActorFrames=null,worldActorFrames=[],defaultPlayerActorFrameId=null,storyId=null,independentPuzzleScenes=[],mechanicsScenes=[],puzzleMounts=[]}){
 // The legacy memory recipe copied the same Actor ID. In frame mode the
 // memory entry state resolves its frame; don't publish a second assignment.
 if(playerActorFrames!==null&&Array.isArray(playback?.actions)){
  playback={...playback,actions:playback.actions.map(action=>{
   if(action?.type!=='memory'||!Object.hasOwn(action.params??{},'actorId'))return action;
   const {actorId,...params}=action.params;
   return {...action,params};
  })};
 }
 const byId=new Map(states.map(s=>[s.id,s]));
 const mainStates=states.filter(s=>!s.parentId).map(main=>({
  ...main,entryStateId:main.entryStateId??null,exitStateId:main.exitStateId??null,
  subStates:states.filter(s=>s.parentId===main.id).map(({parentId,...s})=>s),
  subTransitions:transitions.filter(e=>byId.get(e.from)?.parentId===main.id),
 }));
 const packMap=row=>{const {backgroundId,...rest}=row;return {...rest,mapId:backgroundId};};
 if(maps!==null){
  mapBindings=mapBindings.map(({stateId,backgroundId})=>({stateId,mapId:backgroundId}));
  mapArrivals=mapArrivals.map(packMap);
  mapObjects={...mapObjects,...Object.fromEntries(['props','zones','stateWarps'].filter(k=>mapObjects[k]).map(k=>[k,mapObjects[k].map(packMap)]))};
 }
 return attachMechanics(separateIndependentPuzzleScenes({title,initialMainStateId:initialStateId,mainStates,...(maps!==null?{maps}:{}),...(playback!==null?{playback}:{}),
   mainTransitions:transitions.filter(e=>!byId.get(e.from)?.parentId),references,dialogueBindings,actorBindings,mapBindings,...(mapArrivals.length?{mapArrivals}:{}),...(mapWarps!==null?{mapWarps}:{}),...(Object.values(mapObjects).some(rows=>rows.length)?{mapObjects}:{}),...(cinematicBindings.length?{cinematicBindings}:{}),...(playerActorFrames!==null?{playerActorFrames,defaultPlayerActorFrameId}:playerActorId?{playerActorId}:{}),...(worldActorFrames.length?{worldActorFrames}:{}),...(storyId?{storyId}:{})},independentPuzzleScenes),mechanicsScenes,puzzleMounts);
}
// Legacy references are materialized only in the editor until the next explicit save.
export function migrateScenePlayerActors(graph,legacyDefault,keepPosition=()=>{}){
 if(Array.isArray(graph.playerActorFrames)){
  graph.defaultPlayerActorFrameId??=null;
  return graph;
 }
 const frames=[],seen=new Set();
 function add(id,title,actorId,oldKey){
  while(seen.has(id))id='actor-frame-'+browserRequestId().replaceAll('-','');
  seen.add(id);frames.push({id,title:title.replace(/[\x00-\x1f\x7f]/gu,' ').trim()||'플레이 액터',actorId});
  keepPosition(oldKey,'player-actor-frame:'+id);
  return id;
 }
 // Reserve an extra slot for the legacy default without indexing Actor IDs.
 graph.defaultPlayerActorFrameId=legacyDefault?add('actor-frame-'+'0'.repeat(32),'조립 기본',legacyDefault,'player-actor'):null;
 for(const state of graph.states){
  if(state.playerActorId)state.playerActorFrameId=add('actor-frame-'+state.id.slice(6).replaceAll('-',''),state.title,state.playerActorId,'state-player-actor:'+state.id);
  delete state.playerActorId;
 }
 delete graph.playerActorId;graph.playerActorFrames=frames;
 return graph;
}
const canvasCoordinate=value=>Math.max(-sceneCanvasCoordinateLimit,Math.min(sceneCanvasCoordinateLimit,Math.round(value)));
const labels={scene:'씬',prop:'프랍',cinematic:'시네마틱',map:'맵',warp:'워프'};
export async function mountAssemblySceneEditor({items,detail,tools,request,projectId,item,navigate,signal,submit}){
 const doc=detail.ownerDocument,el=(tag,text,cls)=>{
  const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
 };
 const button=(label,fn)=>{const b=el('button',label,'flow-control');b.type='button';if(fn)b.addEventListener('click',fn,{signal});return b;};
 const get=(p,extra={})=>request(p+'?'+new URLSearchParams({projectId,...extra}));
 const getAssembly=(extra={})=>get(assemblyPath,{view:'scene-graph',...extra});
 const hint=el('p','프레임 제목을 끌어 이동 · 서브 카드는 개별 이동 · 휠 버튼 드래그로 판 이동 · 휠·핀치로 확대','scene-editor-hint');
 hint.id='scene-editor-hint';
 const canvas=el('div',undefined,'scene-editor-canvas'),world=el('div',undefined,'scene-editor-world'),inspector=el('aside',undefined,'scene-editor-inspector');
 canvas.tabIndex=0;canvas.setAttribute('aria-label','씬 상태 연결 캔버스');canvas.setAttribute('aria-describedby',hint.id);canvas.append(world);
 const status=el('p','','flow-status');status.setAttribute('role','status');
 const title=el('input');title.maxLength=100;title.setAttribute('aria-label','조립 이름');
 const sheet=el('link');sheet.rel='stylesheet';sheet.href=new URL('./assembly-scene-editor.css',import.meta.url).href;
 const storySelect=el('select');storySelect.setAttribute('aria-label','연결 스토리');
 const storyBar=el('div',undefined,'scene-editor-story-bar');
 const storyHelp=el('p','','scene-editor-story-help');storyHelp.setAttribute('aria-live','polite');
 const retryStories=button('스토리 목록 다시 읽기',()=>void readStories());
 storyBar.append(field('연결 스토리',storySelect),storyHelp,retryStories);
 const bar=el('header',undefined,'flow-toolbar'),layout=el('div',undefined,'scene-editor-layout');
 const divider=el('div',undefined,'scene-editor-divider');
 divider.tabIndex=0;divider.setAttribute('role','separator');divider.setAttribute('aria-orientation','vertical');
 divider.setAttribute('aria-label','상세 보기 너비 조절');inspector.id='scene-editor-inspector';divider.setAttribute('aria-controls',inspector.id);
 const shell=el('section',undefined,'scene-editor');layout.append(canvas,divider,inspector);shell.append(sheet,storyBar,bar,status,hint,layout);
 bindFlowDivider({workspace:layout,divider,signal});
 detail.replaceChildren(shell);
 const ro=el('ul',undefined,'scene-editor-roster');items.replaceChildren(ro);
 const add=button('메인 상태 추가',()=>addState()),save=button('저장',saveGraph),newButton=button('새 조립',newGraph);
 tools?.append(newButton);
 if(!tools)bar.append(newButton);
 const zoomIn=button('+'),zoomOut=button('−'),reset=button('100%');
 zoomIn.setAttribute('aria-label','확대');zoomOut.setAttribute('aria-label','축소');
 const check=button('참조 확인',checkRefs);
 const addMap=button('맵 추가',()=>void editLogicalMap(null));
 const addActorFrame=button('플레이 액터 프레임 추가',newPlayerActorFrame);
 const addWorldActorFrame=button('비조작 액터 프레임 추가',newWorldActorFrame);
 const puzzleFrameKey=id=>'puzzle-scene:'+id;
 function editMechanics(scopeId=null,section=null){
  if(!allowed())return;
  const opened=graph;
  openMechanicsEditor(doc,graph,(scenes,mounts)=>{
   if(opened!==graph||!allowed())return;
   graph.mechanicsScenes=scenes;graph.puzzleMounts=mounts;setDirty();paint();
  },dialogueDocs.map(row=>({key:sceneDialogueDocKey(row),title:sceneDialogueDocumentLabel(row),
   lines:row.lines.map(l=>({ref:sceneDialogueLineRef(row,l),label:l.ordinal+'. '+l.speaker+' · '+l.text}))})),{scopeId,section});
 }
 const addPuzzleScene=button('퍼즐 씬 추가',()=>editMechanics(null,'create'));
 const focusPuzzleScene=button('퍼즐 씬 보기',()=>{
  const targets=[...world.querySelectorAll('[data-puzzle-scene-frame]')];
  if(!targets.length)return;
  const next=targets[(targets.findIndex(f=>f.dataset.puzzleSceneFrame===lastPuzzleFocus)+1)%targets.length];
  lastPuzzleFocus=next.dataset.puzzleSceneFrame;camera.fit(next);
  next.querySelector('.scene-puzzle-scene-grip')?.focus({preventScroll:true});
 });
 let lastPuzzleFocus=null;
 bar.append(title,add,addMap,addActorFrame,addWorldActorFrame,addPuzzleScene,focusPuzzleScene,save,zoomOut,reset,zoomIn,check);
 const playerFrameBar=el('div',undefined,'scene-editor-story-bar');shell.insertBefore(playerFrameBar,status);
 reset.setAttribute('aria-label','캔버스 위치와 확대 초기화');
 const camera=bindFlowCamera({board:canvas,world,zoomIn,zoomOut,reset,signal,minZoom:.12});
 let graph=empty(),record=null,selected=null,changed=false,busy=false,pending=null,results=new Map(),catalog=[],lastSave=null;
 let playerActors=[],playerActorCatalogState='idle';
 let dialogueDocs=[],dialogueCatalogState='idle',dialogueSourceSelection=new Map();
 let storyCatalog=[],storyCatalogState='idle',dialogueStoryScope=null,storyCharacters=[],storyProps=[];
 const npcPortraitChoices=new Map();
 let placementCatalog=[],referencedBackgrounds=[],placementState="idle",placementStoryScope=null,mapPortals=[],backgroundForBundle={};
 // Resource-frame positions are a personal canvas preference, not scene playback data.
 let positions=new Map(),sizeObserver=null;
 const positionKey=id=>'ngs.scene.frame-layout.v1:'+JSON.stringify([projectId,id]);
 function readPositions(id){
  if(!id)return new Map();
  try{
   const value=JSON.parse(doc.defaultView.localStorage.getItem(positionKey(id)));
   return new Map(Object.entries(value??{}).filter(([,p])=>p&&['x','y'].every(k=>validSceneCanvasCoordinate(p[k]))));
  }catch{return new Map();}
 }
 function retainPositions(){
  if(!record?.id)return;
  try{doc.defaultView.localStorage.setItem(positionKey(record.id),JSON.stringify(Object.fromEntries(positions)));}catch{}
 }
 signal.addEventListener('abort',()=>sizeObserver?.disconnect(),{once:true});
 const setStatus=text=>{status.textContent=text;};
 const writable=()=>Boolean(submit&&!busy&&!pending);
 const allowed=()=>writable()&&Boolean(graph.storyId);
 const choose=id=>{selected=id;paint();};
 const playerFrameKey=id=>'player-actor-frame:'+id,worldActorFrameKey=id=>'world-actor-frame:'+id;
 function showPlayerFrame(id,keyFn=playerFrameKey){
  const frame=world.querySelector('[data-resource-frame="'+keyFn(id)+'"]');
  if(frame)focusCanvasFrame(frame);
 }
 function focusCanvasFrame(frame){
  const board=canvas.getBoundingClientRect(),bounds=frame.getBoundingClientRect();
  camera.panBy(board.left+(board.width-bounds.width)/2-bounds.left,board.top+(board.height-bounds.height)/2-bounds.top);
  (frame.querySelector('select:enabled')??frame.querySelector('input')??frame.querySelector('button'))?.focus({preventScroll:true});
 }
 function setDirty(){changed=true;results=new Map();save.disabled=!allowed();}
 function load(row){
  if(record?.id!==row?.id){
   positions=row&&record===null&&positions.size?positions:readPositions(row?.id);
  }else if(!row){positions=new Map();}
  record=row;retainPositions();const separated=detachMechanics(row?.content);
  graph=row?structuredClone(flattenSceneAssemblyGraph(separated.legacy)??separated.legacy):empty();
  graph.mechanicsScenes=structuredClone(separated.scenes);graph.puzzleMounts=structuredClone(separated.mounts);
  const projection=projectIndependentPuzzleScenes(separated.legacy);
  graph.independentPuzzleScenes=structuredClone(projection?.scopes??[]);
  title.value=graph.title;selected=graph.initialStateId;pending=null;changed=false;
  graph.storyId=row?.content.storyId??null;graph.dialogueBindings=structuredClone(projection?.content?.dialogueBindings??[]);
  graph.cinematicBindings=structuredClone(row?.content.cinematicBindings??[]);
  if(row){
   if(Array.isArray(row.content.playerActorFrames)){
    graph.playerActorFrames=structuredClone(row.content.playerActorFrames);
    graph.defaultPlayerActorFrameId=row.content.defaultPlayerActorFrameId??null;
   }
   migrateScenePlayerActors(graph,row.content.playerActorId,(before,after)=>{
    if(positions.has(before)&&!positions.has(after))positions.set(after,positions.get(before));
   });
  }

  graph.worldActorFrames=structuredClone(row?.content.worldActorFrames??[]);
  graph.actorBindings=structuredClone(row?.content.actorBindings??[]);graph.mapBindings=structuredClone(row?.content.mapBindings??[]);graph.mapArrivals=structuredClone(row?.content.mapArrivals??[]);graph.mapWarps=structuredClone(row?row.content.mapWarps??null:[]);graph.mapObjects=structuredClone(row?.content.mapObjects??{props:[],zones:[],events:[]});
  graph.playback=projection?.content?.playback?structuredClone(projection.content.playback):null;
  graph.maps=row?(Array.isArray(row.content.maps)?structuredClone(row.content.maps):null):[];
  if(graph.maps!==null){
   const unpackMap=({mapId,...rest})=>({...rest,backgroundId:mapId});
   graph.mapBindings=graph.mapBindings.map(unpackMap);
   graph.mapArrivals=graph.mapArrivals.map(unpackMap);
   for(const k of ['props','zones','stateWarps'])if(graph.mapObjects[k])graph.mapObjects[k]=graph.mapObjects[k].map(unpackMap);
  }
  dialogueSourceSelection.clear();paint();if(graph.storyId){void readDialogue();void readPlayerActors();}if(graph.storyId&&(graph.maps?.length||graph.mapBindings.length||graph.mapArrivals.length||graph.mapWarps?.length||graph.mapObjects.props.length||graph.mapObjects.zones.length||graph.mapObjects.stateWarps?.length||graph.worldActorFrames.length))void readPlacements();
 }
 function newGraph(){
  if(pending)return;
  if(changed&&!doc.defaultView.confirm('저장하지 않은 편집 내용을 버리고 새 조립을 열까요?'))return;
  if(navigate&&record){doc.defaultView.location.href=navigate({item:null});return;}
  load(null);camera.home();
 }
 title.addEventListener('input',()=>{graph.title=title.value;setDirty();},{signal});
 const spacing={left:16,top:76,cardWidth:176,cardHeight:64};
 const childrenOf=id=>graph.states.filter(s=>s.parentId===id);
 const bounds=(s,children=childrenOf(s.id))=>{
  const left=Math.min(0,...children.map(q=>q.x)),top=Math.min(0,...children.map(q=>q.y));
  return {left,top,width:Math.max(192,...children.map(q=>spacing.left*2+q.x-left+spacing.cardWidth)),
   height:Math.max(72,...children.map(q=>spacing.top+q.y-top+spacing.cardHeight+12))};
 };
 const puzzleSceneScope=id=>(graph.independentPuzzleScenes??[]).find(scope=>scope.stateIds.includes(id));
 const projectedConnector=e=>(graph.independentPuzzleScenes??[]).some(scope=>scope.connectors.some(c=>c.from===e.from&&c.to===e.to));
 function addState(parentId,scope=null){
  if(!allowed()||graph.states.length>=80)return;
  const siblings=childrenOf(parentId).filter(state=>puzzleSceneScope(state.id)===scope||!scope&&!puzzleSceneScope(state.id)),index=siblings.length;
  const s={id:'state-'+browserRequestId(),title:(parentId?'서브 상태 ':'메인 상태 ')+(index+1),x:0,y:0};
  if(parentId){
   s.parentId=parentId;
   const parent=graph.states.find(q=>q.id===parentId);
   s.x=(index%3)*216;
   s.y=index===0?0:canvasCoordinate(Math.max(...siblings.map(q=>q.y))+96);
   if(scope)scope.stateIds.push(s.id);
   else{
    if(!parent.entryStateId)parent.entryStateId=s.id;
    if(!parent.exitStateId)parent.exitStateId=s.id;
   }
  }else{
   s.x=28;
   s.y=canvasCoordinate(Math.max(0,...siblings.map(q=>q.y+bounds(q).top+bounds(q).height))+36);
   if(!graph.initialStateId)graph.initialStateId=s.id;
  }
  graph.states.push(s);setDirty();choose(s.id);inspector.querySelector('input')?.focus();
 }
 function field(label,control){const wrap=el('label',label,'scene-editor-field');wrap.append(control);return wrap;}
 function options(rows,placeholder){
  const select=el('select');for(const [v,t] of [['',placeholder],...rows]){const option=el('option',t);option.value=v;select.append(option);}
  return select;
 }
 async function readStories(){
  if(storyCatalogState==='loading')return;
  storyCatalogState='loading';drawStoryChoice();
  try{
   const data=await get(storyPath,{view:'scene-story-roster'});
   if(signal.aborted)return;
   storyCatalog=data.stories??[];storyCatalogState='ready';
  }catch{if(signal.aborted)return;storyCatalogState='error';}
  drawStoryChoice();
 }
 function drawStoryChoice(){
  const visible=storyCatalog.map(story=>[story.storyId,story.title]);
  if(graph.storyId&&!visible.some(([id])=>id===graph.storyId))visible.push([graph.storyId,'기존 연결 스토리 (목록에서 확인 필요)']);
  const emptyLabel=storyCatalogState==='loading'?'스토리 목록 읽는 중…':!visible.length&&storyCatalogState==='ready'?'게시된 스토리 없음':'스토리를 먼저 선택하세요';
  const choice=options(visible,emptyLabel);
  storySelect.replaceChildren(...choice.children);
  storySelect.value=graph.storyId??'';
  if(graph.storyId)storySelect.querySelector('option[value=""]').disabled=true;
  const locked=Boolean(record?.content.storyId&&(graph.maps?.length||graph.cinematicBindings.length||graph.dialogueBindings.length||graph.actorBindings.length||graph.mapBindings.length||graph.mapArrivals.length||graph.mapWarps?.length||graph.mapObjects.props.length||graph.mapObjects.zones.length||graph.mapObjects.stateWarps?.length||graph.worldActorFrames.length));
  storySelect.disabled=!writable()||storyCatalogState!=='ready'||!visible.length||locked;
  retryStories.hidden=storyCatalogState!=='error';
  storyHelp.textContent=locked?'대사·액터·맵·시네마틱 연결을 해제하면 스토리를 변경할 수 있어요.':
   storyCatalogState==='error'?'스토리 목록을 불러오지 못했어요.':
   !graph.storyId?'스토리 연결이 씬 생성·저장의 첫 단계예요.':'이 스토리에 게시된 대사만 선택할 수 있어요.';
 }
 storySelect.addEventListener('change',()=>{
  const id=storySelect.value;
  if(!writable()||!storyCatalog.some(x=>x.storyId===id)||graph.storyId===id||(record?.content.storyId&&(graph.maps?.length||graph.cinematicBindings.length||graph.dialogueBindings.length||graph.actorBindings.length||graph.mapBindings.length||graph.mapArrivals.length||graph.mapWarps?.length||graph.mapObjects.props.length||graph.mapObjects.zones.length||graph.mapObjects.stateWarps?.length||graph.worldActorFrames.length)))return;
  graph.storyId=id;dialogueDocs=[];storyCharacters=[];placementCatalog=[];referencedBackgrounds=[];placementStoryScope=null;placementState="idle";dialogueSourceSelection.clear();setDirty();void readDialogue();void readPlayerActors();
 },{signal});
 async function readPlayerActors(force=false){
  if(playerActorCatalogState==='loading'||!force&&playerActorCatalogState==='ready')return;
  playerActorCatalogState='loading';paint();
  try{
   const {actors}=await get(actorPath);
   if(signal.aborted)return;
   if(!Array.isArray(actors))throw Error('ACTOR_CATALOG_MISSING');
   playerActors=actors.filter(validActorRecord).sort((a,b)=>a.settings.name.localeCompare(b.settings.name,'ko')||a.actorId.localeCompare(b.actorId));
   playerActorCatalogState='ready';
  }catch{if(signal.aborted)return;playerActorCatalogState='error';}
  paint();
 }
 async function readDialogue(){
  const scope=graph.storyId;
  if(!scope)return;
  if(dialogueStoryScope===scope&&['loading','ready'].includes(dialogueCatalogState))return;
  dialogueDocs=[];storyCharacters=[];dialogueStoryScope=scope;dialogueCatalogState='loading';paint();
  try{
   const rows=await get(storyPath,{view:'scene-dialogue-sources',item:scope});
   if(signal.aborted||graph.storyId!==scope)return;
   storyProps=rows.propDocuments??[];storyCharacters=rows.characters??[];dialogueDocs=sceneDialogueDocuments({...rows,variants:(rows.variants??[]).filter(r=>r.design?.story?.id===scope)});dialogueCatalogState='ready';
  }catch{if(signal.aborted||graph.storyId!==scope)return;dialogueCatalogState='error';}
  paint();
 }
 const placementKey=m=>[m.bundleId,m.placementRevision,m.placementOfficialRequestId,m.sourceSha256].join('|');
 const placementFor=m=>placementCatalog.find(row=>placementKey(row)===placementKey(m));
 const makeMapId=()=> 'map.instance.'+crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
 const oldMapId=id=>'map.instance.'+id.slice(-64);
 const backgroundPin=({backgroundId,bundleId,sourceSha256,placementRevision,placementOfficialRequestId})=>
  ({backgroundId,bundleId,sourceSha256,placementRevision,placementOfficialRequestId});
 const mapArtwork=map=>({...map.background,backgroundId:map.id,backgroundTitle:map.title});
 function upgradeLogicalMaps(){
  if(graph.maps!==null)return true;
  const rows=new Map();
  for(const b of graph.mapBindings){
   const prior=rows.get(b.backgroundId);
   if(prior&&placementKey(prior)!==placementKey(b)){
    setStatus('같은 배경에 서로 다른 배치가 연결돼 있어요. 각 씬의 배치를 먼저 정리한 후 맵을 분리해 주세요.');return false;
   }
   rows.set(b.backgroundId,b);
  }
  const oldChoices=logicalMapChoices();
  const used=new Set([...rows.keys(),...graph.mapArrivals.map(r=>r.backgroundId),...(graph.mapWarps??[]).flatMap(r=>[r.from,r.to]),
   ...['props','zones','stateWarps'].flatMap(k=>(graph.mapObjects[k]??[]).map(r=>r.backgroundId))]);
  graph.maps=[...used].flatMap(id=>{
   const row=rows.get(id)??oldChoices.get(id);
   return row?[{id:oldMapId(id),title:placementFor(row)?.backgroundTitle??row.backgroundTitle??('기존 맵 · '+id.slice(-8)),background:backgroundPin(row)}]:[];
  });
  graph.mapBindings=graph.mapBindings.map(({stateId,backgroundId})=>({stateId,backgroundId:oldMapId(backgroundId)}));
  const convert=row=>({...row,backgroundId:oldMapId(row.backgroundId)});
  graph.mapArrivals=graph.mapArrivals.map(convert);
  for(const k of ['props','zones','stateWarps'])if(graph.mapObjects[k])graph.mapObjects[k]=graph.mapObjects[k].map(convert);
  if(graph.mapWarps!==null)graph.mapWarps=graph.mapWarps.map(r=>({...r,from:oldMapId(r.from),to:oldMapId(r.to)}));
  for(const id of used)if(positions.has('background:'+id))positions.set('map:'+oldMapId(id),positions.get('background:'+id));
  return true;
 }
 async function editLogicalMap(map){
  if(!allowed())return;
  if(placementState!=='ready')await readPlacements();
  if(signal.aborted||!allowed()||placementState!=='ready')return;
  const scope=graph,dialog=el('dialog',undefined,'scene-map-detail-dialog'),life=new AbortController();
  const local=AbortSignal.any([signal,life.signal]);
  dialog.setAttribute('aria-label',map?'맵 배경 변경':'맵 만들기');
  const name=el('input');name.maxLength=80;name.value=map?.title??'';
  const bg=options(referencedBackgrounds.map(row=>[row.id,row.title]),'스토리에서 참조한 배경 선택');
  const pick=el('select');
  const preview=el('div',undefined,'scene-map-preview'),help=el('p','','meta');
  const rowsForBackground=()=>placementCatalog.filter(r=>r.backgroundId===bg.value);
  const selectedRow=()=>rowsForBackground().find(r=>placementKey(r)===pick.value);
  if(map)bg.value=map.background.backgroundId;
  const apply=button(map?'맵 변경 적용':'맵 만들기',()=>{
   const row=selectedRow(),label=name.value.trim();
   if(graph!==scope||!allowed()||!row||!label||!upgradeLogicalMaps())return;
   if(!map&&graph.maps.length>=80){setStatus('맵은 조립당 최대 80개까지 만들 수 있어요.');return;}
   const next={id:map?.id??makeMapId(),title:label,background:backgroundPin(row)};
   graph.maps=map?graph.maps.map(r=>r.id===map.id?next:r):[...graph.maps,next];
   if(!map&&selected&&!graph.mapBindings.some(r=>r.stateId===selected))graph.mapBindings.push({stateId:selected,backgroundId:next.id});
   setDirty();dialog.close();paint();
  });
  function update(){apply.disabled=!name.value.trim()||!selectedRow();}
  function changeArt(){
   const row=selectedRow();
   const host=el('div',undefined,'scene-map-preview');preview.replaceChildren(host);
   if(row)drawMapPreview(row,host);update();
  }
  function changeBackground(previous){
   const rows=rowsForBackground();
   const choices=options(rows.map(r=>[placementKey(r),r.title+' · 배치 r'+r.placementRevision]),'저장된 상세 배치 선택');
   pick.replaceChildren(...choices.options);
   pick.value=rows.some(r=>placementKey(r)===previous)?previous:'';
   pick.disabled=!rows.length;
   help.textContent=!bg.value?(referencedBackgrounds.length?'배경 레이어를 먼저 선택하세요.':'스토리에 연결된 배경 레이어가 없어요.'):
    !rows.length?'이 배경에 저장된 상세 레이어 배치가 없어요.':'';
   changeArt();
  }
  name.addEventListener('input',update,{signal:local});bg.addEventListener('change',()=>changeBackground(),{signal:local});
  pick.addEventListener('change',changeArt,{signal:local});
  const heading=el('header');heading.append(el('h2',map?'맵 배경 변경':'맵 추가'),button('닫기',()=>dialog.close()));
  dialog.append(heading,el('p','다른 배경 배치를 골라도 맵의 워프·프랍 연결은 유지돼요.','meta'),
   field('맵 이름',name),field('1. 배경 레이어',bg),field('2. 상세 레이어 분리',pick),help,preview,apply);
  dialog.addEventListener('close',()=>{life.abort();dialog.remove();},{once:true});signal.addEventListener('abort',()=>{life.abort();dialog.remove();},{once:true,signal:life.signal});
  shell.append(dialog);dialog.showModal();changeBackground(map?placementKey(map.background):null);
 }
 function logicalMapChoices(){
  if(graph.maps!==null)return new Map(graph.maps.map(map=>[map.id,mapArtwork(map)]));
  const rows=new Map();
  for(const p of placementCatalog)if(!rows.has(p.backgroundId)||rows.get(p.backgroundId).placementRevision<p.placementRevision)rows.set(p.backgroundId,p);
  const shown=new Set();
  for(const binding of graph.mapBindings){
   const known=placementFor(binding);
   if(known&&!shown.has(known.backgroundId)){rows.set(known.backgroundId,known);shown.add(known.backgroundId);}
  }
  return rows;
 }
 const objectBehaviors=[['inspect','상세 팝업'],['switch','상호작용으로 상태 변경'],['puzzle','퍼즐 완료']];
 const triggerLabels={interact:'상호작용',close:'상세 닫힘',complete:'퍼즐 완료',enter:'구역 진입'};
 const objectTriggers=r=>r.id.startsWith('zone-')?['enter']:r.behavior==='inspect'?['interact','close']:r.behavior==='switch'?['interact']:['complete'];
 const defaultWarpFade=Object.freeze({outMs:240,inMs:280});
 const fadeText=row=>{const f=row?.fade??defaultWarpFade;return '페이드 '+f.outMs+'ms → 이동 → '+f.inMs+'ms';};
 function warpFadeControls(prior,life,change){
  const group=el('fieldset');group.append(el('legend','워프 페이드'));
  const inputs={};
  for(const [key,label] of [['outMs','페이드아웃 (ms)'],['inMs','페이드인 (ms)']]){
   const fieldInput=el('input');fieldInput.type='number';fieldInput.min='0';fieldInput.max='30000';fieldInput.step='1';fieldInput.required=true;
   fieldInput.value=String(prior?.outMs!==undefined?prior[key]:defaultWarpFade[key]);fieldInput.disabled=!allowed();
   fieldInput.addEventListener('input',change,{signal:life});inputs[key]=fieldInput;group.append(field(label,fieldInput));
  }
  const valid=()=>Object.values(inputs).every(i=>Number.isInteger(i.valueAsNumber)&&i.valueAsNumber>=0&&i.valueAsNumber<=30000);
  return {group,valid,value:()=>({outMs:inputs.outMs.valueAsNumber,inMs:inputs.inMs.valueAsNumber})};
 }
 function editMapObject(backgroundId,kind,prior=null,section='all'){
  const maps=logicalMapChoices(),art=maps.get(backgroundId),scope=graph;
  const dialog=el('dialog',undefined,'scene-map-detail-dialog'),ctl=new AbortController(),local=AbortSignal.any([signal,ctl.signal]);
  const stateWarp=kind==='state-warp',pointOnly=kind!=='zone',imageOnly=kind==='prop'&&prior&&section==='images';
  const key=stateWarp?'stateWarps':kind==='prop'?'props':'zones';
  dialog.setAttribute('aria-label',stateWarp?'씬 종료 워프 편집':kind==='prop'?(imageOnly?'프랍 외형 이미지 편집':'프랍 위치·동작 편집'):'이벤트 구역 편집');
  const titleInput=el('input');titleInput.maxLength=80;titleInput.value=prior?.title??'';
  const prop=options(storyProps.map(p=>[p.storyId,p.title]),'연결된 스토리 프랍 선택');
  prop.value=prior?.propDocumentId??'';
  const height=el('input');height.type='number';height.min='0';height.max='10';height.step='0.001';height.value=String((prior?.heightMm??0)/1000);
  height.disabled=!allowed();height.setAttribute('aria-label','프랍 높이 (m)');
  const heightMm=()=>Math.round(height.valueAsNumber*1000);
  const collision=el('input');collision.type='checkbox';collision.checked=prior?.collisionDisabled!==true;collision.disabled=!allowed();
  collision.setAttribute('aria-label','프랍 충돌');
  const scale=el('input');scale.type='number';scale.min='25';scale.max='400';scale.step='1';scale.value=String(prior?.scalePercent??100);
  scale.disabled=!allowed();scale.setAttribute('aria-label','프랍 배치 크기 (%)');
  const collisionOptions=[['solid','충돌'],['pass','통과']];
  const slotCollisions=Object.fromEntries(['start','complete'].map(k=>{
   const select=options(collisionOptions,'프랍 기본값 따름');
   const v=prior?.collisionByState?.[k];select.value=v===true?'solid':v===false?'pass':'';
   select.disabled=!allowed();
   return [k,select];
  }));
  const specificCollisions=()=>Object.fromEntries(Object.entries(slotCollisions).filter(([,n])=>n.value).map(([k,n])=>[k,n.value==='solid']));

  const imageSlotLabels={detail:'상세 팝업',placement:'맵 배치 전용',start:'시작 상태',complete:'완료 상태'};
  const imageBlock=el('fieldset',undefined,'scene-prop-image-slots');
  imageBlock.append(el('legend','프랍 이미지'));
  const slotChoice=options(Object.entries(imageSlotLabels),'이미지 적용 위치');
  slotChoice.firstElementChild.remove();slotChoice.value='detail';
  slotChoice.setAttribute('aria-label','프랍 이미지 적용 위치');
  const imageSummary=el('div'),imageList=el('div',undefined,'scene-prop-image-gallery'),imageStatus=el('p','','meta');
  imageStatus.setAttribute('role','status');
  imageBlock.append(field('이미지 적용 위치',slotChoice),imageSummary,imageStatus,imageList);
  let chosenImages=structuredClone(prior?.images??{}),variants=[],variantState='idle',imageRequest=0,catalogPromise;
  function imageKey(x){return [x.propId,x.revision,x.sha256,x.imageSha256].join(':');}
  function drawImageSlots(){
   if(kind!=='prop')return;
   const slot=slotChoice.value;
   imageSummary.replaceChildren(...Object.entries(imageSlotLabels).map(([key,label])=>
    el('p',label+' · '+(chosenImages[key]?.propId??(key==='placement'?'미지정 · 메인 이미지 사용':'미지정')),'meta')));
   imageList.replaceChildren();
   const missing=chosenImages[slot]&&variantState==='ready'&&!variants.some(x=>imageKey(x.pin)===imageKey(chosenImages[slot]));
   imageStatus.textContent=variantState==='loading'?'연결된 원본과 변형을 불러오는 중…':
    variantState==='error'?'이미지 목록을 불러오지 못했어요. 기존 선택은 유지돼요.':
    missing?'저장된 이미지는 목록에서 확인이 필요해요. 변경하지 않으면 유지돼요.':
    variants.length?'원본 또는 변형 하나를 선택하세요. 맵 배치 전용 이미지는 상세 팝업에 쓰지 않아요. 비워두면 메인 이미지를 쓰고, 시작/완료 상태 이미지가 있으면 해당 상태가 우선이에요.':
    prop.value?'연결된 프랍에 게시된 상세 이미지가 없어요.':'스토리 프랍을 먼저 선택하세요.';
   const reset=el('button','선택 해제','flow-control');reset.type='button';reset.disabled=!allowed()||!chosenImages[slot];
   reset.addEventListener('click',()=>{if(allowed()){delete chosenImages[slot];drawImageSlots();}},{signal:local});
   if(chosenImages[slot])imageList.append(reset);
   if(variantState==='error'){
    const retry=el('button','이미지 목록 다시 읽기','flow-control');retry.type='button';
    retry.addEventListener('click',()=>{catalogPromise=undefined;void readVariants();},{signal:local});imageList.append(retry);
   }
   for(const row of variants){
    const selected=chosenImages[slot]&&imageKey(row.pin)===imageKey(chosenImages[slot]);
    const choice=el('button',undefined,'scene-prop-image-choice flow-control');choice.type='button';
    choice.dataset.variantId=row.pin.propId;choice.disabled=!allowed();choice.setAttribute('aria-pressed',String(Boolean(selected)));
    const img=el('img');img.src=row.url;img.loading='lazy';img.alt='';choice.append(img,el('span',row.title));
    choice.addEventListener('click',()=>{
     if(!allowed())return;chosenImages[slot]={...row.pin};drawImageSlots();
     [...imageList.querySelectorAll('button[data-variant-id]')].find(x=>x.dataset.variantId===row.pin.propId)?.focus({preventScroll:true});
    },{signal:local});
    imageList.append(choice);
   }
  }
  async function readVariants(){
   const version=++imageRequest,id=prop.value;
   const roots=new Set(storyProps.find(p=>p.storyId===id)?.imagePropIds??[]);
   variants=[];variantState=roots.size?'loading':'ready';drawImageSlots();
   if(!roots.size)return;
   try{
    catalogPromise??=get(propWorkspacePath);
    const catalog=await catalogPromise;
    if(local.aborted||version!==imageRequest)return;
    if(!Array.isArray(catalog?.props))throw Error('Missing prop catalog');
    const rows=catalog.props.filter(x=>propSlug(x.propId)&&(roots.has(x.propId)||
     [x.sourceProp?.propId,x.familyProp?.propId].some(r=>roots.has(r))))
     .sort((a,b)=>Number(roots.has(b.propId))-Number(roots.has(a.propId)));
    const found=[];
    for(let i=0;i<rows.length;i+=8){
     const batch=await Promise.allSettled(rows.slice(i,i+8).map(async row=>{
      const {prop:asset}=await get(propWorkspacePath,{propId:row.propId,revision:String(row.revision),sha256:row.sha256});
      const m=asset?.media?.detail;
      if(asset?.propId!==row.propId||asset.source?.revision!==row.revision||asset.source?.sha256!==row.sha256||
         m?.mediaType!=='image/png'||typeof m.url!=='string')return null;
      const mediaUrl=new URL(m.url,window.location.origin);
      const params=mediaUrl.searchParams,imageSha256=params.get('asset');
      if(mediaUrl.origin!==window.location.origin||mediaUrl.pathname!==propWorkspacePath||
         params.get('projectId')!==projectId||params.get('propId')!==row.propId||
         params.get('revision')!==String(row.revision)||params.get('sha256')!==row.sha256||
         !/^[a-f0-9]{64}$/u.test(imageSha256??''))return null;
      const pin={propId:row.propId,revision:row.revision,sha256:row.sha256,imageSha256};
      const url=propWorkspacePath+'?'+new URLSearchParams({projectId,propId:pin.propId,revision:pin.revision,sha256:pin.sha256,asset:pin.imageSha256});
      return {pin,url,title:(roots.has(row.propId)?'원본 · ':'변형 · ')+(asset.title??row.title??row.propId)};
     }));
     if(local.aborted||version!==imageRequest)return;
     found.push(...batch.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[]));
    }
    variants=found;variantState='ready';
   }catch{if(local.aborted||version!==imageRequest)return;variantState='error';}
   drawImageSlots();
  }
  slotChoice.addEventListener('change',drawImageSlots,{signal:local});
  const behavior=options(objectBehaviors,'프랍 동작');behavior.firstElementChild.remove();behavior.value=prior?.behavior??'inspect';
  const stateName=s=>{
   const parent=graph.states.find(x=>x.id===s.parentId);
   return parent?parent.title+' / '+s.title:s.title;
  };
  const boundary=(id,placeholder)=>{
   const rows=graph.states.map(s=>[s.id,stateName(s)]);
   if(id&&!rows.some(([key])=>key===id))rows.push([id,'연결 확인 필요 · '+id]);
   const select=options(rows,placeholder);select.value=id??'';return select;
  };
  const ends=boundary(prior?.endsStateId,'종료할 씬 상태 선택');
  const propEnd=boundary(prior?.endSceneOn?.stateId,'씬을 종료하지 않음');
  const propEndWhen=options([],'종료 시점 선택');
  const propEndStatus=el('p','','meta');
  function refreshEndWhen(value=propEndWhen.value){
   const triggers=objectTriggers({id:'prop-',behavior:behavior.value});
   const choice=options(triggers.map(k=>[k,triggerLabels[k]]),'종료 시점 선택');
   propEndWhen.replaceChildren(...choice.childNodes);
   propEndWhen.value=triggers.includes(value)?value:triggers.length===1?triggers[0]:'';
  }
  if(kind==='prop')refreshEndWhen(prior?.endSceneOn?.when);
  const snap=options(arrivalDirections,'위치 보정 안 함');snap.value=prior?.snapFacing??'';
  const fades=stateWarp?warpFadeControls(prior?.fade,local,refresh):null;
  const activation=boundary(prior?.activationStateId,'처음부터 활성화'),deactivation=boundary(prior?.deactivationStateId,'종료 상태 없음');
  const lifecycle=el('p','켜진 프랍은 다음 상태로 넘어가도 유지돼요. 지정한 종료 상태에 진입하면 비활성화돼요.','meta');
  const stage=el('div',undefined,'scene-arrival-stage'),host=el('div',undefined,'scene-map-preview'),mark=el('span');
  mark.className=pointOnly?'scene-arrival-pin':'scene-object-zone';mark.textContent=stateWarp?'↦':kind==='prop'?'◆':'';
  host.append(el('span',art?'배경 이미지 불러오는 중…':'저장된 배경 배치 확인 필요','meta'));
  stage.append(host,mark);if(art&&!imageOnly)drawMapPreview(art,host);
  let corner=null,coords=prior?pointOnly?{x:prior.x,y:prior.y}:{x:prior.x,y:prior.y,width:prior.width,height:prior.height}:null;
  const briefing=el('p','','meta'),heading=el('header'),closing=button('닫기',()=>dialog.close());
  const save=button(imageOnly?'이미지 적용':stateWarp?'씬 종료 워프 적용':kind==='prop'?'프랍 적용':'구역 적용',()=>{
   if(save.disabled||!allowed()||graph!==scope)return;
   const title=titleInput.value.trim(),rows=graph.mapObjects[key]??=[];
   if(imageOnly){
    const index=rows.indexOf(prior);if(index<0)return;
    const next={...prior};delete next.images;
    if(Object.keys(chosenImages).length)next.images=structuredClone(chosenImages);
    rows[index]=next;setDirty();dialog.close();paint();return;
   }
   const item={id:prior?.id??kind+'-'+crypto.randomUUID().replaceAll('-',''),backgroundId,title,...coords,...(stateWarp?{endsStateId:ends.value,fade:fades.value(),...(snap.value?{snapFacing:snap.value}:{})}:{}),
    ...(kind==='prop'?{propDocumentId:prop.value,behavior:behavior.value,
      ...(heightMm()?{heightMm:heightMm()}:{}),
      ...(!collision.checked?{collisionDisabled:true}:{}),
      ...(Object.keys(specificCollisions()).length?{collisionByState:specificCollisions()}:{}),
      ...(scale.valueAsNumber!==100?{scalePercent:scale.valueAsNumber}:{}),
      ...(activation.value?{activationStateId:activation.value}:{}),
      ...(deactivation.value?{deactivationStateId:deactivation.value}:{}),
      ...(propEnd.value?{endSceneOn:{stateId:propEnd.value,when:propEndWhen.value}}:{}),
      ...(Object.keys(chosenImages).length?{images:structuredClone(chosenImages)}:{})}:{})};
   if(prior){
    // Changing a behavior may invalidate its completion triggers; explicitly avoid an implicit unlink.
    const actions=stateWarp?[]:objectTriggers(item);
    if(graph.mapObjects.events.some(r=>r.sourceId===item.id&&!actions.includes(r.when))){briefing.textContent='연결된 씬 전이 조건을 먼저 해제해 주세요.';return;}
    rows.splice(rows.indexOf(prior),1,item);
   }else rows.push(item);
   setDirty();dialog.close();paint();
  });
  function refresh(){
   if(imageOnly){save.disabled=!allowed()||!prop.value;return;}
   const duplicate=Boolean(activation.value&&activation.value===deactivation.value);
   const missing=[activation.value,deactivation.value].some(id=>id&&!graph.states.some(s=>s.id===id));
   if(duplicate)lifecycle.textContent='켜지는 상태와 꺼지는 상태는 서로 달라야 해요.';
   else if(missing)lifecycle.textContent='연결 확인 필요: 삭제되었거나 찾을 수 없는 씬 상태가 있어요.';
   else lifecycle.textContent='켜진 프랍은 중간 상태에서도 유지되고, 꺼지는 상태에 진입하면 비활성화돼요.';
   const doubleEnd=Boolean(propEnd.value&&prior&&graph.mapObjects.events.some(e=>e.sourceId===prior.id&&e.from===propEnd.value&&e.when===propEndWhen.value));
   propEndWhen.disabled=!allowed()||!propEnd.value;
   propEndStatus.textContent=doubleEnd?'같은 동작에 다음 상태 전이가 연결돼 있어요. 기존 전이를 먼저 해제하세요.':
    propEnd.value&&!graph.states.some(s=>s.id===propEnd.value)?'종료할 씬 상태 연결 확인 필요':
    '지정한 상태가 진행 중일 때만 종료해요. 다음 상태는 여기서 선택하지 않아요.';
   save.disabled=!allowed()||!coords||!titleInput.value.trim()||stateWarp&&(!ends.value||!fades.valid())||
    kind==='prop'&&(!storyProps.some(x=>x.storyId===prop.value)||!height.validity.valid||!Number.isFinite(height.valueAsNumber)||!scale.validity.valid||!Number.isInteger(scale.valueAsNumber)||duplicate||Boolean(propEnd.value&&!propEndWhen.value)||doubleEnd);
   briefing.textContent=stateWarp&&ends.value&&!graph.states.some(s=>s.id===ends.value)?'종료할 씬 상태 연결 확인 필요':coords?(pointOnly?coords.x+', '+coords.y:coords.x+', '+coords.y+' · '+coords.width+' × '+coords.height):
    pointOnly?'맵에서 배치 지점을 클릭하세요.':corner?'구역의 반대쪽 모서리를 클릭하세요.':'맵에서 구역 모서리 두 곳을 클릭하세요.';
   mark.hidden=!coords;if(!coords)return;
   Object.assign(mark.style,{left:coords.x/10+'%',top:coords.y/10+'%',...(kind==='zone'?{width:coords.width/10+'%',height:coords.height/10+'%'}:{})});
  }
  prop.addEventListener('change',()=>{const row=storyProps.find(r=>r.storyId===prop.value);if(row&&(!prior||!titleInput.value.trim()))titleInput.value=row.title;chosenImages={};refresh();if(kind==='prop'&&section==='all')void readVariants();},{signal:local});
  titleInput.addEventListener('input',refresh,{signal:local});
  stage.addEventListener('click',e=>{
   const box=host.querySelector('canvas')?.getBoundingClientRect();
   if(!allowed()||!box?.width||e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)return;
   const x=Math.round((e.clientX-box.left)*1000/box.width),y=Math.round((e.clientY-box.top)*1000/box.height);
   if(pointOnly)coords={x,y};
   else if(!corner){corner={x,y};coords=null;}
   else if(x!==corner.x&&y!==corner.y){coords={x:Math.min(x,corner.x),y:Math.min(y,corner.y),width:Math.abs(x-corner.x),height:Math.abs(y-corner.y)};corner=null;}
   refresh();
  },{signal:local});
  heading.append(el('h2',dialog.getAttribute('aria-label')+' · '+(art?.backgroundTitle??'배경 프레임')),closing);
  dialog.append(heading);
  if(imageOnly){
   dialog.append(el('p',prior.title,'meta'),imageBlock);void readVariants();
  }else dialog.append(field('이름',titleInput));
  if(kind==='prop'&&!imageOnly){
   height.addEventListener('input',refresh,{signal:local});
   scale.addEventListener('input',refresh,{signal:local});
   dialog.append(field('프랍 높이 (m)',height),el('p','맵에서 보이는 프랍과 충돌을 띄워요. 맵 배치점과 상호작용 위치는 그대로예요.','meta'),field('프랍 배치 크기 (%)',scale),field('프랍 기본 충돌',collision),
    field('시작 상태 충돌',slotCollisions.start),field('완료 상태 충돌',slotCollisions.complete));
   lifecycle.setAttribute('role','status');
   activation.addEventListener('change',refresh,{signal:local});deactivation.addEventListener('change',refresh,{signal:local});
   behavior.addEventListener('change',()=>{refreshEndWhen();refresh();},{signal:local});
   propEnd.addEventListener('change',refresh,{signal:local});propEndWhen.addEventListener('change',refresh,{signal:local});
   propEndStatus.setAttribute('role','status');
   dialog.append(field('스토리 프랍',prop),...(section==='all'?[imageBlock]:[]),field('프랍 동작',behavior),
    field('켜지는 씬 상태',activation),field('꺼지는 씬 상태',deactivation),lifecycle,
    field('종료할 씬 상태',propEnd),field('씬 종료 시점',propEndWhen),propEndStatus);
   if(section==='all')void readVariants();
   if(!storyProps.length)dialog.append(el('p','연결 스토리의 프랍 목록에 등록된 문서가 없어요.','meta'));
  }
  if(stateWarp){
   ends.addEventListener('change',refresh,{signal:local});
   snap.addEventListener('change',refresh,{signal:local});
   dialog.append(field('종료할 씬 상태',ends),field('발동점으로 제자리 보정할 때의 방향',snap),fades.group,
    el('p','보정 방향을 고르면 페이드아웃 → 발동점으로 보정 → 페이드인 뒤 상태를 끝내요. 위치 보정 안 함은 종료 신호만 보내요.','meta'));
  }
  dialog.append(...(imageOnly?[]:[stage,briefing]),save);
  if(prior&&!imageOnly){
   const remove=button(stateWarp?'씬 종료 워프 해제':kind==='prop'?'프랍 배치 해제':'이벤트 구역 해제',()=>{
    if(!allowed()||graph!==scope||!doc.defaultView.confirm('이 배치와 연결된 전이 조건을 해제할까요? 프랍 원본과 씬 상태는 유지돼요.'))return;
    graph.mapObjects[key]=graph.mapObjects[key].filter(r=>r!==prior);
    graph.mapObjects.events=graph.mapObjects.events.filter(r=>r.sourceId!==prior.id);
    setDirty();dialog.close();paint();
   });
   remove.disabled=!allowed();dialog.append(remove);
  }
  dialog.addEventListener('close',()=>{ctl.abort();dialog.remove();},{once:true});
  signal.addEventListener('abort',()=>{ctl.abort();dialog.remove();},{once:true,signal:ctl.signal});
  shell.append(dialog);dialog.showModal();refresh();
 }
 function openMapPlacement(binding,label,focusPortalId){
  const maps=logicalMapChoices(),origin=binding.backgroundId,graphAtOpen=graph;
  const dialog=el('dialog',undefined,'scene-map-detail-dialog'),life=new AbortController(),local=AbortSignal.any([signal,life.signal]);
  dialog.setAttribute('aria-label','맵 상세 편집');
  const heading=el('header'),body=el('section'),chooser=el('div',undefined,'map-row');
  const focusedId=id=>graph.mapWarps?.find(p=>p.id===id);
  const related=()=> (graph.mapWarps??[]).filter(p=>p.from===origin||p.to===origin);
  let selected=focusedId(focusPortalId)??related()[0];
  function drawLink(link){
   body.replaceChildren();if(!link){body.append(el('p','이 배경에 연결된 일반 이동 워프가 없어요.','meta'));return;}
   const draft=structuredClone(link),names=[...maps.values()].map(p=>[p.backgroundId,p.backgroundTitle]);
   const controls=el('div',undefined,'map-row'),boards=el('div',undefined,'map-portal-boards'),notice=el('p','','meta');
   const fades=warpFadeControls(draft.fade,local,()=>update());
   const save=button('워프 적용',()=>{
    if(graph!==graphAtOpen||!allowed()||save.disabled)return;
    graph.mapWarps=[...(graph.mapWarps??[]).filter(p=>p.id!==draft.id),{...structuredClone(draft),fade:fades.value()}];
    setDirty();dialog.close();paint();
   });
   const update=()=>{
    save.disabled=!allowed()||draft.from===draft.to||!maps.has(draft.from)||!maps.has(draft.to)||!draft.point||!draft.arrival||!fades.valid();
    notice.textContent=save.disabled?'두 맵을 고른 뒤 출발점과 도착점을 찍으세요.':'조립을 저장하면 워프 위치가 게시돼요.';
   };
   const board=(key,coord,caption)=>{
    const section=el('section');section.append(el('h4',caption));const pick=options(names,'배경 프레임 선택');
    pick.value=draft[key]??'';pick.disabled=!allowed();section.append(field(caption+' 맵',pick));
    const preview=el('div',undefined,'scene-arrival-stage'),output=el('output'),pin=el('span','●','scene-arrival-pin');
    function paintPoint(){
     const p=draft[coord];pin.hidden=!p;
     if(p)Object.assign(pin.style,{left:p.x/10+'%',top:p.y/10+'%'});
     output.textContent=p?p.x+', '+p.y+' / 1000':'좌표 미지정';update();
    }
    function art(){
     const host=el('div',undefined,'scene-map-preview');
     preview.replaceChildren(host,pin);
     const layer=maps.get(draft[key]);host.append(el('span',layer?'배경 이미지 불러오는 중…':'배경 프레임 확인 필요','meta'));
     if(layer)drawMapPreview(layer,host);
     paintPoint();
    }
    pick.addEventListener('change',()=>{draft[key]=pick.value;draft[coord]=null;art();},{signal:local});
    preview.addEventListener('click',e=>{
     const b=preview.querySelector('canvas')?.getBoundingClientRect();
     if(!allowed()||!b?.width||!b?.height||e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)return;
     draft[coord]={x:Math.round((e.clientX-b.left)*1000/b.width),y:Math.round((e.clientY-b.top)*1000/b.height)};paintPoint();
    },{signal:local});
    section.append(preview,output);art();return section;
   };
   const direction=options(arrivalDirections,'도착 방향');direction.firstElementChild.remove();direction.value=draft.facing;direction.disabled=!allowed();
   direction.addEventListener('change',()=>{draft.facing=direction.value;},{signal:local});
   const range=el('input');range.type='number';range.min=8;range.max=360;range.value=draft.range;range.disabled=!allowed();
   range.addEventListener('change',()=>{if(range.checkValidity())draft.range=range.valueAsNumber;else range.value=draft.range;},{signal:local});
   controls.append(field('도착 방향',direction),field('진입 반경 (QHD px)',range));
   boards.append(board('from','point','출발점'),board('to','arrival','도착점'));body.append(controls,boards,fades.group,notice,save);
   if(graph.mapWarps?.some(p=>p.id===draft.id)){
    const remove=button('이 방향 연결 해제',()=>{
     if(graph!==graphAtOpen||!allowed()||!doc.defaultView.confirm('이 방향의 워프 연결을 해제할까요?'))return;
     graph.mapWarps=graph.mapWarps.filter(p=>p.id!==draft.id);setDirty();dialog.close();paint();
    });remove.disabled=!allowed();body.append(remove);
   }
  }
  const existing=options(related().map(r=>[r.id,(maps.get(r.from)?.backgroundTitle??'미연결')+' → '+(maps.get(r.to)?.backgroundTitle??'미연결')]),'워프 방향 선택');
  existing.value=selected?.id??'';
  existing.addEventListener('change',()=>{selected=focusedId(existing.value);drawLink(selected);},{signal:local});
  const create=button('일반 이동 워프 추가',()=>{
   const to=[...maps.keys()].find(id=>id!==origin);
   if(!allowed()||!to||!maps.has(origin))return;
   existing.value='';drawLink({id:'portal-'+crypto.randomUUID().replaceAll('-',''),from:origin,to,point:null,arrival:null,range:70,facing:'s'});
  });create.disabled=!allowed()||maps.size<2||!maps.has(origin)||(graph.mapWarps?.length??0)>=96;
  chooser.append(field('기존 워프',existing),create);
  heading.append(el('h2',label+' · 맵 상세'),button('닫기',()=>dialog.close()));
  const overview=el('section',undefined,'scene-map-event-overview');
  overview.append(el('h3','이 맵의 이동 위치'));
  const stage=el('div',undefined,'scene-arrival-stage'),host=el('div',undefined,'scene-map-preview');
  const list=el('ol',undefined,'scene-map-event-list');
  const selectedArtwork=maps.get(origin);
  host.append(el('span',selectedArtwork?'배경 이미지 불러오는 중…':'배경 프레임 확인 필요','meta'));
  stage.append(host);
  if(selectedArtwork)drawMapPreview(selectedArtwork,host);
  let n=0;
  const addPoint=({point,title,kind,radius,info,onEdit})=>{
   if(!point)return;
   const order=String(++n);
   if(radius){
    const range=el('span',undefined,'map-portal-range scene-event-area');range.setAttribute('aria-hidden','true');
    Object.assign(range.style,{left:point.x/10+'%',top:point.y/10+'%',width:radius*200/2560+'%'});
    stage.append(range);
   }
   const marker=el('span',order,'scene-map-event-pin');
   marker.dataset.eventKind=kind;marker.setAttribute('title',title);
   Object.assign(marker.style,{left:point.x/10+'%',top:point.y/10+'%'});
   stage.append(marker);
   const row=el('li',undefined,'scene-map-event-row');row.dataset.eventKind=kind;
   row.append(el('strong',title),el('span',point.x+', '+point.y+(info?' · '+info:''),'meta'));
   if(onEdit){const edit=button('편집',onEdit);row.append(edit);}
   list.append(row);
  };
  const arrowFor=key=>arrivalDirections.find(([dir])=>dir===key)?.[1]??'';
  for(const arrival of graph.mapArrivals.filter(p=>p.backgroundId===origin)){
   const state=graph.states.find(s=>s.id===arrival.stateId);
   addPoint({point:arrival,title:arrivalNames[arrival.kind]+(state?' · '+state.title:''),kind:arrival.kind,info:arrowFor(arrival.facing),
    onEdit:state?()=>{dialog.close();editMapArrival(state,arrival.kind);}:null});
  }
  for(const route of related()){
   const from=maps.get(route.from)?.backgroundTitle??'출발 배경',to=maps.get(route.to)?.backgroundTitle??'도착 배경';
   if(route.from===origin)addPoint({point:route.point,title:'포털 출발 · → '+to,kind:'departure',radius:route.range,info:'진입 반경 '+route.range+' px',
    onEdit:()=>{existing.value=route.id;drawLink(route);chooser.scrollIntoView({block:'nearest'});}});
   if(route.to===origin)addPoint({point:route.arrival,title:'포털 도착 · ← '+from,kind:'arrival',info:arrowFor(route.facing),
    onEdit:()=>{existing.value=route.id;drawLink(route);chooser.scrollIntoView({block:'nearest'});}});
  }
  for(const prop of graph.mapObjects.props.filter(r=>r.backgroundId===origin))
   addPoint({point:prop,title:'프랍 · '+prop.title,kind:'prop',info:objectBehaviors.find(([k])=>k===prop.behavior)?.[1],
    onEdit:()=>{dialog.close();editMapObject(origin,'prop',prop);}});
  for(const zone of graph.mapObjects.zones.filter(r=>r.backgroundId===origin)){
   const region=el('span',undefined,'scene-object-zone');
   Object.assign(region.style,{left:zone.x/10+'%',top:zone.y/10+'%',width:zone.width/10+'%',height:zone.height/10+'%'});
   stage.append(region);
   addPoint({point:{x:zone.x+zone.width/2,y:zone.y+zone.height/2},title:'이벤트 구역 · '+zone.title,kind:'zone',
    onEdit:()=>{dialog.close();editMapObject(origin,'zone',zone);}});
  }
  for(const warp of (graph.mapObjects.stateWarps??[]).filter(r=>r.backgroundId===origin)){
   const state=graph.states.find(s=>s.id===warp.endsStateId);
   addPoint({point:warp,title:'씬 종료 워프 · '+warp.title,kind:'state-warp',info:state?'종료: '+state.title:'상태 연결 확인 필요',
    onEdit:()=>{dialog.close();editMapObject(origin,'state-warp',warp);}});
  }
  const addWarp=button('씬 종료 워프 추가',()=>{dialog.close();editMapObject(origin,'state-warp');});
  addWarp.disabled=!allowed()||!selectedArtwork||!graph.states.length||(graph.mapObjects.stateWarps?.length??0)>=64;
  const addProp=button('프랍 배치',()=>{dialog.close();editMapObject(origin,'prop');});
  const addZone=button('이벤트 구역 추가',()=>{dialog.close();editMapObject(origin,'zone');});
  addProp.disabled=!allowed()||!selectedArtwork||!storyProps.length||graph.mapObjects.props.length>=64;
  addZone.disabled=!allowed()||!selectedArtwork||graph.mapObjects.zones.length>=64;
  overview.append(addProp,addZone,addWarp);
  if(n)overview.append(stage,list);else overview.append(el('p','이 맵에 지정된 위치가 아직 없어요.','meta'));
  dialog.append(heading,overview,el('h3','일반 이동 워프'),el('p','배경 이미지에 출발점과 도착점을 찍어요. 이 연결은 씬 상태를 바꾸지 않아요.','meta'),chooser,body);
  dialog.addEventListener('close',()=>{life.abort();dialog.remove();},{once:true});
  signal.addEventListener('abort',()=>{life.abort();dialog.remove();},{once:true,signal:life.signal});
  shell.append(dialog);dialog.showModal();drawLink(selected);
 }
 const placementPreviews=new Map();
 let previewQueue=Promise.resolve();
 function drawMapPreview(binding,host){
  const key=placementKey(binding);
  let job=placementPreviews.get(key);
  if(!job){
   const previewStory=graph.storyId;
   job=previewQueue.then(async()=>{
    signal.throwIfAborted();
    if(graph.storyId!==previewStory||!placementFor(binding))return null;
    const {set,placement}=await request('/api/background-layers?'+new URLSearchParams({projectId,placementBundleId:binding.bundleId}),{signal});
    if(set?.id!==binding.bundleId||placement?.bundleId!==binding.bundleId||
     placement.revision!==binding.placementRevision||placement.officialRequestId!==binding.placementOfficialRequestId||
     placement.source?.sha256!==binding.sourceSha256)return null;
    const canvas=el('canvas');
    const assetUrl=assetSha256=>'/api/background-layers?'+new URLSearchParams({projectId,assetSha256});
    return await drawSavedBackgroundPlacement({canvas,set:{...set,placement},assetUrl,signal,previewWidth:480})?canvas:null;
   }).catch(()=>null);
   placementPreviews.set(key,job);
   previewQueue=job;
  }
  void job.then(bitmap=>{
   if(signal.aborted||!host.isConnected)return;
   if(!bitmap){host.replaceChildren(el('span','저장된 배치 미리보기를 열 수 없어요.','meta'));return;}
   const canvas=el('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
   canvas.setAttribute('role','img');canvas.setAttribute('aria-label','저장된 최종 배경 배치');
   canvas.getContext('2d')?.drawImage(bitmap,0,0);
   host.replaceChildren(canvas);
  });
 }
 async function readPlacements(){
  const scope=graph.storyId;if(!scope||placementStoryScope===scope&&placementState==='loading')return;
  placementStoryScope=scope;placementState='loading';paint();
  try{
   const data=await get('/api/background-layers',{mapStoryId:scope});
   if(signal.aborted||graph.storyId!==scope)return;
   if(data.storyId!==scope||!Array.isArray(data.maps))throw Error('MAP_STORY_SCOPE_MISMATCH');
   placementCatalog=data.maps;referencedBackgrounds=data.backgrounds??[...new Map(data.maps.map(r=>[r.backgroundId,{id:r.backgroundId,title:r.backgroundTitle}])).values()];backgroundForBundle=data.backgroundForBundle??{};placementState='ready';
  }catch{if(signal.aborted||graph.storyId!==scope)return;placementCatalog=[];referencedBackgrounds=[];backgroundForBundle={};placementState='error';}
  paint();
 }
 async function readCharacterPortraits(character){
  const id=character.storyId;
  if(npcPortraitChoices.get(id)?.status==='loading')return;
  npcPortraitChoices.set(id,{status:'loading',rows:[]});paint();
  const rows=[],sources=character.imageNpcIds,errors=[];
  for(let i=0;i<sources.length;i+=6)await Promise.all(sources.slice(i,i+6).map(async npcId=>{
   try{rows.push(...sceneActorPortraitOptions(npcId,await get('/api/npc-workspace',{npcId})));}
   catch{errors.push(npcId);}
  }));
  if(signal.aborted)return;
  rows.sort((a,b)=>a.title.localeCompare(b.title,'ko')||scenePortraitKey(a).localeCompare(scenePortraitKey(b)));
  npcPortraitChoices.set(id,{status:errors.length?'partial':'ready',rows});paint();
 }
 const sourceFor=ref=>dialogueDocs.find(x=>sceneDialogueDocKey(x)===sceneDialogueDocKey(ref));
 function dialogueTile(line,ordinal){
  const tile=el('div',undefined,'scene-dialogue-tile');
  tile.append(el('small',ordinal+'. '+(line?[line.speaker,line.emotion].filter(Boolean).join(' · '):'원본 줄 확인 필요')),
              el('span',line?.text??'선택한 대사 버전을 확인할 수 없어요.'));
  if(line)tile.title=line.text;
  return tile;
 }
 function dialogueSequence(rows){
  const list=el('div',undefined,'scene-dialogue-sequence');
  rows.forEach((row,i)=>{
   if(i){const link=el('span','↓','scene-dialogue-line-arrow');link.setAttribute('aria-label','다음 대사');list.append(link);}
   list.append(dialogueTile(row.line,row.ordinal));
  });
  return list;
 }
 function paint(){
  addActorFrame.disabled=!allowed()||graph.playerActorFrames.length>=maxPlayerActorFrames;
  addWorldActorFrame.disabled=!allowed()||graph.maps===null||graph.worldActorFrames.length>=160;drawDefaultFrame();
  drawStoryChoice();
  title.disabled=!allowed();add.disabled=!allowed()||graph.states.length>=80;save.disabled=!allowed()||!changed;
  check.disabled=!graph.references.length;addMap.disabled=!allowed();addPuzzleScene.disabled=!allowed();
  const byId=new Map(graph.states.map(s=>[s.id,s]));
  const mainStates=childrenOf(undefined),frames=new Map(),resourceFrames=[],resourceLinks=[],mapRoutes=[];
  const puzzleOwners=new Map(),puzzleFrames=new Map(),puzzles=[],reactionCards=new Map();
  for(const group of puzzleSceneGroups(graph)){
   if([...group.members].some(id=>puzzleOwners.has(id)))continue;
   puzzles.push(group);
   for(const id of group.members)puzzleOwners.set(id,group);
  }
  focusPuzzleScene.hidden=!(puzzles.length||graph.mechanicsScenes?.length);
  const mechanicsStates=new Map(),mechanicsCards=new Map();
  function puzzleStateBounds(group){
   const children=[...group.members].map(id=>byId.get(id)).filter(s=>puzzleOwners.get(s.id)===group);
   const left=Math.min(...children.map(s=>s.x))-22,top=Math.min(...children.map(s=>s.y))-54;
   return {left:left+spacing.left,top:top+spacing.top,width:Math.max(...children.map(s=>s.x))-left+spacing.cardWidth+22,
    height:Math.max(...children.map(s=>s.y))-top+spacing.cardHeight+22};
  }
  function layoutPuzzleItems(panel,base){
   const columns=new Map(),bottoms=new Map();
   let width=Math.max(380,base.width),height=base.height;
   for(const {node,key,kind} of panel.items){
    const lane=['button','reaction','mechanic','transition'].includes(kind)?kind:'link';
    if(!columns.has(lane))columns.set(lane,columns.size);
    const x=base.width+12+columns.get(lane)*216,y=bottoms.get(lane)??58;
    const pos=positions.get(key)??{x,y};
    node.style.left=pos.x+'px';node.style.top=pos.y+'px';
    const itemWidth=node.offsetWidth,itemHeight=node.offsetHeight;
    bottoms.set(lane,y+itemHeight+12);
    width=Math.max(width,pos.x+itemWidth+14);height=Math.max(height,pos.y+itemHeight+14);
   }
   return {...base,width,height};
  }
  function mainGeometry(main){
   return bounds(main,childrenOf(main.id).filter(s=>!puzzleOwners.has(s.id)));
  }
  sizeObserver?.disconnect();
  function geometry(s){
   const p=byId.get(s.parentId);
   if(p)return {x:p.x+spacing.left+s.x,y:p.y+spacing.top+s.y};
   const b=mainGeometry(s);
   return {...s,x:s.x+b.left,y:s.y+b.top,width:b.width};
  }
  function layoutWorld(){
   for(const main of mainStates){
    const frame=frames.get(main.id);
    if(!frame)continue;
    const size=mainGeometry(main);
    Object.assign(frame.style,{left:main.x+size.left+'px',top:main.y+size.top+'px',width:size.width+'px',height:size.height+'px'});
    for(const card of frame.querySelectorAll('.scene-editor-sub-card')){
     const child=byId.get(card.dataset.stateId);
     card.style.left=child.x+spacing.left-size.left+'px';card.style.top=child.y+spacing.top-size.top+'px';
    }
   }
   let w=Math.max(790,...mainStates.map(s=>s.x+mainGeometry(s).left+mainGeometry(s).width+30));
   let h=Math.max(440,...mainStates.map(s=>s.y+mainGeometry(s).top+mainGeometry(s).height+30));
   for(const group of puzzles){
    const nodes=puzzleFrames.get(group.id),host=byId.get(group.parentId);
    if(!nodes||!host)continue;
    const b=layoutPuzzleItems(nodes,puzzleStateBounds(group)),left=host.x+b.left,top=host.y+b.top;
    Object.assign(nodes.frame.style,{left:left+'px',top:top+'px',width:b.width+'px',height:b.height+'px'});
    for(const card of nodes.frame.querySelectorAll('.scene-editor-sub-card')){
     const child=byId.get(card.dataset.stateId);
     card.style.left=child.x+spacing.left-b.left+'px';card.style.top=child.y+spacing.top-b.top+'px';
    }
    w=Math.max(w,left+b.width+30);h=Math.max(h,top+b.height+30);
   }
   const dock=w+44,sceneBottom=h,rows=new Map();
   const occupied=[...frames.values(),...[...puzzleFrames.values()].map(row=>row.frame)].map(frame=>
    ({x:frame.offsetLeft,y:frame.offsetTop,width:frame.offsetWidth,height:frame.offsetHeight}));
   for(const {key,kind,frame,scope} of resourceFrames){
    const defaultY=kind==='background'?36:['actor','prop','prop-art','puzzle'].includes(kind)?sceneBottom+24:Math.max(260,rows.get('background')??36,kind==='dialogue'?(rows.get('cinematic')??0):0);
    const y=rows.get(kind)??defaultY;
    const legacyPosition=kind==='dialogue'&&!rows.has(kind)?positions.get('dialogue'):null;
    let nearby=null;
    if(scope){
     const panel=puzzleFrames.get(scope.id);
     const area=panel.stateArea();
     const bounds=layoutPuzzleItems(panel,area);
     Object.assign(frame.style,{width:bounds.width+'px',height:bounds.height+'px'});
    }
    if(scope&&!positions.has(key)){
     const mount=(graph.puzzleMounts??[]).find(row=>row.puzzleSceneId===scope.id);
     const state=byId.get(mount?.stateId);
     const anchor=state&&geometry(state);
     // Keep new puzzle scenes close to their entry rather than in the
     // resource column. Prefer clear space above the host and keep the
     // entire frame clear of manually placed cards.
     const x=anchor?.x??950,width=frame.offsetWidth,height=frame.offsetHeight,pad=26;
     let top=(anchor?.y??sceneBottom)-height-pad;
     const overlap=r=>r.x<x+width+pad&&r.x+r.width+pad>x&&r.y<top+height+pad&&r.y+r.height+pad>top;
     for(let step=0;step<occupied.length;step++){
      const hits=occupied.filter(overlap);if(!hits.length)break;
      top=Math.min(...hits.map(r=>r.y))-height-pad;
     }
     nearby={x,y:top};
    }
    const pos=positions.get(key)??legacyPosition??nearby??{x:kind==='actor'?24:kind==='prop'?350:kind==='prop-art'?650:kind==='puzzle'?950:dock,y};
    rows.set(kind,y+frame.offsetHeight+24);
    Object.assign(frame.style,{left:pos.x+'px',top:pos.y+'px'});
    occupied.push({x:pos.x,y:pos.y,width:frame.offsetWidth,height:frame.offsetHeight});
    w=Math.max(w,pos.x+frame.offsetWidth+30);h=Math.max(h,pos.y+frame.offsetHeight+30);
   }
   const origin=world.getBoundingClientRect(),zoom=camera.zoom;
   const box=node=>{
    const b=node.getBoundingClientRect();
    return {x:(b.left-origin.left)/zoom,y:(b.top-origin.top)/zoom,width:b.width/zoom,height:b.height/zoom};
   };
   const region=node=>node?.closest('[data-puzzle-scene-frame]')?.dataset.puzzleSceneFrame??null;
   for(const {binding,source,target,path,dependency} of resourceLinks){
    const fromRegion=source?region(source):puzzleOwners.get(binding.stateId)?.id??null;
    const toRegion=region(target);
    // Scene flow crosses at entry/completion. Authored prop inputs, dialogue
    // and player actor references remain visible as separate resource arrows.
    path.hidden=fromRegion!==toRegion&&!['market-input','dialogue-reference','player-actor-reference','world-actor-reference','mechanics-mount','mechanics-return','mechanics-input'].includes(dependency);
    if(path.hidden){path.setAttribute('display','none');continue;}
    path.removeAttribute('display');
    const from=source?box(source):geometry(byId.get(binding.stateId));
    path.setAttribute('d',edgePath(from,box(target)));
   }
   for(const path of svg.querySelectorAll('[data-from]'))
    path.setAttribute('d',edgePath(geometry(byId.get(path.dataset.from)),geometry(byId.get(path.dataset.to))));
   for(const {source,target,path,label} of mapRoutes){
    const a=box(source),b=box(target),rightA=a.x+a.width,rightB=b.x+b.width;
    const stacked=Math.min(rightA,rightB)>Math.max(a.x,b.x);
    if(stacked){
     // Route outside both thumbnails when the background panels are stacked.
     const y1=a.y+Math.min(a.height/2,27),y2=b.y+Math.min(b.height/2,27),bend=Math.max(rightA,rightB)+42;
     path.setAttribute('d',`M ${rightA} ${y1} C ${bend} ${y1} ${bend} ${y2} ${rightB} ${y2}`);
     w=Math.max(w,bend+90);
    }else path.setAttribute('d',edgePath({...a,height:54},{...b,height:54}));
    const at=path.getPointAtLength(path.getTotalLength()/2);
    label.setAttribute('text-anchor',stacked?'start':'middle');
    label.setAttribute('x',String(at.x+(stacked?6:0)));label.setAttribute('y',String(at.y-7));
   }
   world.style.width=w+'px';world.style.height=h+'px';
  }
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),defs=doc.createElementNS(ns,'defs'),marker=doc.createElementNS(ns,'marker');
  svg.classList.add('scene-editor-arrows');svg.setAttribute('aria-label','씬 상태 전이 방향');
  for(const [k,v] of Object.entries({id:'scene-assembly-arrow',markerWidth:'8',markerHeight:'8',refX:'7',refY:'4',orient:'auto',viewBox:'0 0 8 8'}))marker.setAttribute(k,v);
  const arrow=doc.createElementNS(ns,'path');arrow.setAttribute('d','M0 0 L8 4 L0 8 Z');arrow.setAttribute('fill','currentColor');
  marker.append(arrow);defs.append(marker);
  const travelMarker=marker.cloneNode(true);
  travelMarker.id='scene-map-travel-arrow';travelMarker.setAttribute('orient','auto-start-reverse');
  travelMarker.style.color='#9de869';defs.append(travelMarker);svg.append(defs);
  const transitionResources=sceneTransitionResources(graph);
  for(const e of graph.transitions){
   const path=doc.createElementNS(ns,'path');path.setAttribute('d',edgePath(geometry(byId.get(e.from)),geometry(byId.get(e.to))));
   path.setAttribute('marker-end','url(#scene-assembly-arrow)');path.dataset.from=e.from;path.dataset.to=e.to;
   if(projectedConnector(e))path.dataset.puzzleSceneProjection='true';
   const boundary=puzzleSceneBoundary(e,puzzleOwners);
   if(boundary){
    path.dataset.puzzleSceneBoundary=boundary.valid?(boundary.origin?'exit':'entry'):'broken';
    path.classList.add(boundary.valid?'scene-puzzle-boundary-edge':'scene-signal-broken');
   }
   if(e.trigger||boundary&&!boundary.valid){
    const {label,problem:linkProblem}=describeSceneTransition(e,transitionResources);
    const problem=boundary&&!boundary.valid?'퍼즐 씬은 진입·완료 상태에서만 바깥 씬과 이어져요.':linkProblem;
    if(e.trigger)path.dataset.trigger=e.trigger.type;
    path.classList.add('scene-signal-edge');
    if(problem){path.dataset.broken='true';path.classList.add('scene-signal-broken');}
    path.setAttribute('aria-label',label+(problem?' · '+problem:''));
    const title=doc.createElementNS(ns,'title');title.textContent=label+(problem?' · '+problem:'');path.append(title);
   }
   svg.append(path);
  }
  world.replaceChildren(svg);
  if(!graph.states.length)world.append(el('p','메인 상태 추가로 첫 씬 상태를 만들어 주세요.','flow-status scene-editor-empty'));
  for(const main of mainStates){
   const frame=el('section',undefined,'scene-editor-main-frame');
   frame.dataset.mainStateId=main.id;
   if(allowed())frame.classList.add('scene-editor-frame-movable');
   frame.classList.toggle('scene-editor-frame-selected',selected===main.id||byId.get(selected)?.parentId===main.id&&!puzzleOwners.has(selected));
   frame.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.scene-editor-sub-card'))startDrag(event,main,frame);
   },{signal});
   frame.setAttribute('aria-label',main.title+' 메인 상태');
   frames.set(main.id,frame);world.append(frame);
  }
  function makePuzzleFrame(id,title,count,onOpen){
   const frame=el('section',undefined,'scene-puzzle-scene-frame');
   frame.dataset.puzzleSceneFrame=id;frame.setAttribute('aria-label','퍼즐 씬 · '+title);
   const header=el('header',undefined,'scene-puzzle-scene-header');
   const grip=button('퍼즐 씬 · '+title,onOpen);
   grip.classList.add('scene-puzzle-scene-grip');
   grip.title='눌러 편집 · 끌어 퍼즐 씬 전체 이동';
   header.append(grip,el('small',count+' · 진입 → 완료'));
   frame.append(header);puzzleFrames.set(id,{frame,items:[]});world.append(frame);
   return {frame,header,grip};
  }
  function makePuzzleStateCard(state,onOpen){
   const card=button(state.title,onOpen);
   card.classList.add('scene-editor-card','scene-editor-sub-card');
   card.dataset.stateId=state.id;card.setAttribute('aria-pressed',String(selected===state.id));
   return card;
  }
  for(const group of puzzles){
   const count=[...group.members].filter(id=>puzzleOwners.get(id)===group).length;
   const usesReactions=Array.isArray(group.scope?.reactions);
   const {frame,header,grip}=makePuzzleFrame(group.id,group.title,
    usesReactions?(count-1)+'개 진행 단계':count+'개 서브 상태',()=>choose(group.entry));
   frame.classList.toggle('scene-puzzle-scene-selected',puzzleOwners.get(selected)===group);
   if(!group.completionReachable)header.append(el('small','완료까지 끊긴 전이가 있어요.','scene-editor-warning'));
   if(group.scope)drawPuzzleReactions(group,header);
   grip.addEventListener('pointerdown',event=>{
    if(!allowed())return;
    const rows=[...group.members].filter(id=>puzzleOwners.get(id)===group).map(id=>{const state=byId.get(id);return [state,state.x,state.y];});
    let fixedResources=false;
    trackCanvasDrag(event,grip,(dx,dy)=>{
     if(!fixedResources){
      for(const {key,frame} of resourceFrames)if(!positions.has(key))positions.set(key,{x:frame.offsetLeft,y:frame.offsetTop});
      fixedResources=true;
     }
     // Clamp the group as a unit to keep internal offsets intact at the canvas limit.
     const tx=boundedDelta(dx,rows.map(([,x])=>x)),ty=boundedDelta(dy,rows.map(([, ,y])=>y));
     for(const [state,x,y] of rows){state.x=x+tx;state.y=y+ty;}
     layoutWorld();
    },()=>{retainPositions();setDirty();choose(group.entry);});
   },{signal});
  }
  layoutWorld();
  for(const s of graph.states){
   const card=makePuzzleStateCard(s,()=>choose(s.id));
   const parent=byId.get(s.parentId),puzzle=puzzleOwners.get(s.id);
   if(parent){
    card.classList.add('scene-editor-sub-card');
    card.style.left=s.x+spacing.left+'px';card.style.top=s.y+spacing.top+'px';
    const structural=puzzle?.completion===s.id&&Array.isArray(puzzle.scope?.reactions);
    if(structural){
     card.dataset.puzzleCompletionPort=puzzle.id;card.classList.add('scene-puzzle-completion-port');
     card.textContent='완료 신호';card.title=s.title;
    }
    const phase=[puzzle?.entry===s.id?'퍼즐 진입':'',puzzle?.completion===s.id&&!structural?'퍼즐 완료':'',
     parent.entryStateId===s.id?'시작':'',parent.exitStateId===s.id?'종료':''].filter(Boolean).join(' · ');
    if(phase)card.prepend(el('small',phase));
   }else{
    card.classList.remove('scene-editor-sub-card');card.classList.add('scene-editor-main-card');
    card.title=s.title;
    card.replaceChildren(el('small',s.id===graph.initialStateId?'메인 상태 · 시작':'메인 상태'),
                         el('strong',s.title,'scene-editor-frame-title'),
                         el('span','⠿','scene-editor-frame-grip'));
    card.lastElementChild.setAttribute('aria-hidden','true');
   }
   if(graph.references.some(r=>r.stateId===s.id&&results.get(r.kind+'|'+r.id)==='missing'))card.append(el('small','참조 확인 필요','scene-editor-reference-badge'));
   if(parent)card.addEventListener('pointerdown',event=>startDrag(event,s,card),{signal});
   (puzzleFrames.get(puzzle?.id)?.frame??frames.get(parent?.id??s.id)).append(card);
  }
  for(const {group,reaction,card} of reactionCards.values()){
   if(!group.members.has(reaction.stateId))continue;
   const source=cardsForState(reaction.stateId);
   if(source)resourceEdge('scene-cinematic-edge',{'data-puzzle-reaction-phase':reaction.id,'aria-label':'진행 단계 → '+reaction.title},
    {source,target:card,dependency:'market-input'});
  }
  function cardsForState(id){return [...world.querySelectorAll('[data-state-id]')].find(node=>node.dataset.stateId===id);}
  function possibleReactionInputs(group){
   const p=group.action.params,resources=sceneTransitionResources(graph);
   const buttons=(id,type='prop-button')=>{
    const child=p.props?.find(prop=>prop.id===id);
    const action=type==='prop-button-state'?'set-button-state':'market-buy';
    return (child?.inspection?.buttons??p.inspection?.buttons??[]).filter(b=>Number.isInteger(b.index)&&b.action?.type===action);
   };
   return {props:(p.props??[]).map(prop=>[prop.id,resources.props.get(prop.id)??prop.id]),
    propStates:id=>[...(resources.propStates.get(id)??[])],buttons,resources};
  }
  function reactionIssue(group,row,withDialogue=true){
   const {props,propStates,buttons,resources}=possibleReactionInputs(group),t=row.trigger;
   if(!group.members.has(row.stateId)||row.stateId===group.completion)return '유효한 퍼즐 진행 단계에 연결해 주세요.';
   if(!props.some(([id])=>id===t.propId)||!resources.props.has(t.propId))return '퍼즐에 배치된 프랍을 찾을 수 없어요.';
   if(t.type==='prop-state'&&!propStates(t.propId).includes(t.state))return '해당 프랍의 상태를 찾을 수 없어요.';
   if(t.type==='prop-button'&&group.action.params.stateBridge?.unlock?.buttonState)
    return '이 장터는 버튼 상태로 구매해요. 이전 버튼 누름 반응을 버튼 상태 연결로 바꿔 주세요.';
   if(t.type==='prop-button'&&(!buttons(t.propId).some(b=>b.index===t.buttonIndex)||
      t.propState&&!propStates(t.propId).includes(t.propState)))return '해당 버튼 또는 프랍 상태를 찾을 수 없어요.';
   if(t.type==='prop-button-state'&&!buttons(t.propId,t.type).some(b=>b.index===t.buttonIndex&&buttonStateOutput(b)===t.state))
    return '해당 버튼이 내보내는 상태를 찾을 수 없어요.';
   if(withDialogue&&dialogueCatalogState==='ready'&&row.dialogue?.lines.some(ref=>!displaySceneDialogueLine(sourceFor(ref),ref)))
    return '연결된 대사 원본 또는 줄을 찾을 수 없어요.';
   return null;
  }
  function drawPuzzleReactions(group,header){
   if(!Array.isArray(group.scope.reactions)){
    header.append(el('small','이전 대사 상태 방식','meta'));return;
   }
   const add=button('반응 연결 추가',()=>editPuzzleReaction(group));
   add.disabled=!allowed();add.classList.add('scene-puzzle-header-action');header.append(add);
   for(const reaction of group.scope.reactions){
    const t=reaction.trigger,inputs=possibleReactionInputs(group);
    const card=puzzleItem(group.id,'reaction',reaction.id,reaction.title,()=>editPuzzleReaction(group,reaction));
    card.dataset.puzzleReaction=reaction.id;
    const phase=byId.get(reaction.stateId)?.title??reaction.stateId,prop=new Map(inputs.props).get(t.propId)??t.propId;
    const event=t.type==='prop-state'?t.state:'#'+t.buttonIndex+' '+(inputs.buttons(t.propId,t.type).find(b=>b.index===t.buttonIndex)?.label??'버튼')+
     (t.type==='prop-button-state'?' → '+t.state:(t.propState?' · '+t.propState:''));
    const issue=reactionIssue(group,reaction);
    card.append(el('small',phase+' · '+prop+' · '+event,'meta'));
    if(issue){card.dataset.broken='true';card.append(el('small',issue,'scene-editor-warning'));}
    reactionCards.set(group.id+'|'+reaction.id,{group,reaction,card});
   }
  }
  function editPuzzleReaction(group,original){
   const ownerGraph=graph,scope=group.scope,inputs=possibleReactionInputs(group),dialog=el('dialog',undefined,'scene-map-detail-dialog scene-puzzle-reaction-editor');
   dialog.setAttribute('aria-label','퍼즐 씬 반응 연결');
   const form=el('form');form.addEventListener('submit',e=>e.preventDefault());
   const name=el('input');name.maxLength=100;name.value=original?.title??'';
   const phases=[...group.members].filter(id=>id!==group.completion).map(id=>[id,byId.get(id)?.title??id]);
   function choice(rows,placeholder,selected){
    const select=options(rows,placeholder);
    if(selected&&!rows.some(([value])=>value===selected))
     select.append(Object.assign(el('option',selected+' · 연결 확인 필요'),{value:selected}));
    select.value=selected??'';return select;
   }
   const phase=choice(phases,'단계 선택',original?.stateId??group.entry);
   const kind=choice([['prop-state','프랍 상태 도달'],['prop-button-state','버튼 상태 변경'],['prop-button','프랍 버튼 누름 (이전 방식)']],
    '반응 신호 선택',original?.trigger.type??'prop-state');
   const prop=choice(inputs.props,'프랍 선택',original?.trigger.propId);
   const bits=el('div'),range=el('div'),message=el('p','','scene-editor-warning');
   const startRefs=original?.dialogue?.lines??[];
   // Show the stored pin even when it is no longer in the current story list.
   const documents=dialogueDocs.map(row=>[sceneDialogueDocKey(row),sceneDialogueDocumentLabel(row)]);
   const source=choice(documents,'스토리 대사 원본 선택',startRefs[0]&&sceneDialogueDocKey(startRefs[0]));
   const close=button('닫기',()=>dialog.close());
   let trigger=null,lines=structuredClone(startRefs);
   const apply=button('반응 연결 적용',()=>{
    if(ownerGraph!==graph||!allowed()||!valid())return;
    const row={id:original?.id??'reaction-'+browserRequestId(),title:name.value.trim(),stateId:phase.value,
     trigger,dialogue:{presentation:'portrait',lines}};
    scope.reactions??=[];
    if(original)scope.reactions.splice(scope.reactions.indexOf(original),1,row);else scope.reactions.push(row);
    setDirty();dialog.close();paint();
   });
   const remove=button('반응 연결 해제',()=>{
    if(!allowed()||ownerGraph!==graph||!original)return;
    scope.reactions=scope.reactions.filter(r=>r!==original);setDirty();dialog.close();paint();
   });
   function valid(){
    if(!name.value.trim()||!trigger||!lines.length){message.textContent='이름, 진행 단계, 프랍 신호와 대사 구간을 선택하세요.';return false;}
    const issue=reactionIssue(group,{stateId:phase.value,trigger,dialogue:{lines}});
    if(issue){message.textContent=issue;return false;}
    const same=(scope.reactions??[]).some(r=>r!==original&&r.stateId===phase.value&&r.trigger.type===trigger.type&&r.trigger.propId===trigger.propId&&
     (trigger.type==='prop-state'?r.trigger.state===trigger.state:r.trigger.buttonIndex===trigger.buttonIndex&&
      (trigger.type==='prop-button-state'?r.trigger.state===trigger.state:(r.trigger.propState??null)===(trigger.propState??null))));
    if(same){message.textContent='같은 단계에서 같은 프랍 신호에 연결된 반응이 있어요.';return false;}
    message.textContent='';return true;
   }
   const check=()=>{apply.disabled=!allowed()||!valid();};
   function drawTrigger(initial=null){
    bits.replaceChildren();trigger=null;
    const states=inputs.propStates(prop.value).map(id=>[id,id]);
    if(kind.value==='prop-state'){
     const state=choice(states,'도달 상태 선택',initial?.state);
     bits.append(field('프랍 상태',state));
     const update=()=>{trigger=prop.value&&state.value?{type:'prop-state',propId:prop.value,state:state.value}:null;check();};
     state.addEventListener('change',update,{signal});update();
    }else if(kind.value==='prop-button-state'){
     const rows=inputs.buttons(prop.value,kind.value);
     const buttonIndex=choice(rows.map(b=>[String(b.index),'#'+b.index+' · '+b.label]),'버튼 선택',initial?.buttonIndex&&String(initial.buttonIndex));
     const destination=el('div');bits.append(field('버튼',buttonIndex),destination);
     const chooseState=(pinned=null)=>{
      const output=buttonStateOutput(rows.find(b=>String(b.index)===buttonIndex.value));
      const state=choice(output?[[output,output]]:[],'버튼 출력 상태 선택',pinned??output);
      const update=()=>{trigger=prop.value&&buttonIndex.value&&state.value?{
       type:'prop-button-state',propId:prop.value,buttonIndex:Number(buttonIndex.value),state:state.value}:null;check();};
      state.disabled=!allowed();state.addEventListener('change',update,{signal});
      destination.replaceChildren(field('도달할 버튼 상태',state));update();
     };
     buttonIndex.addEventListener('change',()=>chooseState(),{signal});chooseState(initial?.state);
    }else{
     const buttonIndex=choice(inputs.buttons(prop.value).map(b=>[String(b.index),'#'+b.index+' · '+b.label]),'버튼 선택',initial?.buttonIndex&&String(initial.buttonIndex));
     const state=choice(states,'모든 프랍 상태',initial?.propState);
     bits.append(field('버튼',buttonIndex),field('프랍 상태 조건 (선택)',state));
     const update=()=>{trigger=prop.value&&buttonIndex.value?{type:'prop-button',propId:prop.value,buttonIndex:Number(buttonIndex.value),
      ...(state.value?{propState:state.value}:{})}:null;check();};
     buttonIndex.addEventListener('change',update,{signal});state.addEventListener('change',update,{signal});update();
    }
   }
   function drawRange(initial=false){
    range.replaceChildren();
    const row=dialogueDocs.find(d=>sceneDialogueDocKey(d)===source.value);
    if(!row){
     if(!initial)lines=[];
     range.append(el('p',source.value?'연결된 원본 리비전을 찾을 수 없어요.':'대사 원본을 선택하세요.','meta'));check();return;
    }
    const rows=row.lines.map(l=>[l.id,l.ordinal+'. '+l.speaker+' · '+l.text]);
    const start=choice(rows,'시작 줄 선택',initial?startRefs[0]?.lineId:null),end=choice(rows,'끝 줄 선택',initial?startRefs.at(-1)?.lineId:null);
    const update=()=>{
     const a=row.lines.findIndex(l=>l.id===start.value),b=row.lines.findIndex(l=>l.id===end.value);
     lines=a>=0&&b>=a?row.lines.slice(a,b+1).map(l=>sceneDialogueLineRef(row,l)):[];
     check();
    };
    start.addEventListener('change',update,{signal});end.addEventListener('change',update,{signal});
    range.append(field('시작 줄',start),field('끝 줄',end));if(!initial||!startRefs.length)update();
   }
   form.append(field('반응 이름',name),field('퍼즐 진행 단계',phase),field('신호',kind),field('프랍',prop),bits,field('대사 원본',source),range,message);
   dialog.append(el('h2','퍼즐 씬 반응 연결'),close,form,apply);if(original)dialog.append(remove);
   name.addEventListener('input',check,{signal});phase.addEventListener('change',check,{signal});
   kind.addEventListener('change',()=>drawTrigger(),{signal});prop.addEventListener('change',()=>drawTrigger(),{signal});
   source.addEventListener('change',()=>drawRange(),{signal});
   dialog.addEventListener('close',()=>dialog.remove(),{once:true,signal});
   signal.addEventListener('abort',()=>dialog.remove(),{once:true});
   drawTrigger(original?.trigger);drawRange(true);check();
   for(const input of form.querySelectorAll('input,select'))input.disabled=!allowed();
   remove.disabled=!allowed();shell.append(dialog);dialog.showModal();
  }
  function puzzleItem(id,kind,itemId,label,open){
   const panel=puzzleFrames.get(id),key='puzzle-item:'+id+':'+kind+':'+itemId;
   const node=el('section',undefined,'scene-puzzle-item');
   const title=button(label,()=>{
    if(!moved)open();
   });
   let moved=false;
   node.dataset.puzzleItem=kind;node.dataset.puzzleItemKey=key;
   title.dataset.puzzleItemGrip='true';title.title='클릭해 편집 · 끌거나 방향키로 이동';
   node.append(title);panel.items.push({key,node,kind});panel.frame.append(node);
   if(!allowed())title.title='연결 보기';
   function move(x,y){
    positions.set(key,{x:Math.max(8,canvasCoordinate(x)),y:Math.max(54,canvasCoordinate(y))});
    layoutWorld();
   }
   function stabilize(){
    // Growing this frame must not push unrelated external resource frames.
    for(const {key,frame} of resourceFrames)if(!positions.has(key))positions.set(key,{x:frame.offsetLeft,y:frame.offsetTop});
   }
   title.addEventListener('pointerdown',event=>{
    if(!allowed())return;
    const x=node.offsetLeft,y=node.offsetTop;
    trackCanvasDrag(event,node,(dx,dy)=>{
     if(!moved){stabilize();moved=true;}
     move(x+dx,y+dy);
    },()=>{retainPositions();setTimeout(()=>{moved=false;},0);});
   },{signal});
   title.addEventListener('keydown',event=>{
    const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if(!allowed()||!direction)return;
    event.preventDefault();stabilize();
    const step=event.shiftKey?1:12;
    move(node.offsetLeft+direction[0]*step,node.offsetTop+direction[1]*step);
    retainPositions();
   },{signal});
   return node;
  }
  function frameHeader(frame,key,kind,label){
   frame.classList.add('scene-resource-frame');
   frame.dataset.resourceFrame=key;frame.setAttribute('aria-label',label);
   const grip=el('h3',label,'scene-resource-grip');
   frame.prepend(grip);resourceFrames.push({key,kind,frame});
   grip.addEventListener('pointerdown',event=>{
    const x=frame.offsetLeft,y=frame.offsetTop;
    trackCanvasDrag(event,frame,(dx,dy)=>{
     positions.set(key,{x:canvasCoordinate(x+dx),y:canvasCoordinate(y+dy)});
     layoutWorld();
    },retainPositions);
   },{signal});
   world.append(frame);
   return grip;
  }
  function resourceEdge(cls,attrs,link){
   const path=doc.createElementNS(ns,'path');path.classList.add(cls);
   if(link.dependency==='market-input')path.classList.add('scene-market-input-edge');
   for(const [k,v] of Object.entries(attrs))path.setAttribute(k,v);
   if(attrs['aria-label']){
    const label=doc.createElementNS(ns,'title');label.textContent=attrs['aria-label'];path.append(label);
   }
   path.setAttribute('marker-end','url(#scene-assembly-arrow)');
   svg.append(path);resourceLinks.push({...link,path});
  }
  function drawMechanicsFrames(){for(const scope of graph.mechanicsScenes??[]){
   const key=puzzleFrameKey(scope.id),oldKey='mechanics:'+scope.id;
   if(!positions.has(key)&&positions.has(oldKey))positions.set(key,positions.get(oldKey));
   let frameDragged=false;
   const {frame,header,grip}=makePuzzleFrame(scope.id,scope.title,scope.states.length+'개 진행 단계',()=>{if(!frameDragged)editMechanics(scope.id);});
   const panel=puzzleFrames.get(scope.id);
   resourceFrames.push({key,kind:'puzzle-scene',frame,scope});
   grip.addEventListener('pointerdown',event=>{
    const x=frame.offsetLeft,y=frame.offsetTop;
    trackCanvasDrag(event,frame,(dx,dy)=>{
     frameDragged=true;positions.set(key,{x:canvasCoordinate(x+dx),y:canvasCoordinate(y+dy)});layoutWorld();
    },()=>{retainPositions();setTimeout(()=>{frameDragged=false;},0);});
   },{signal});
   const edit=button('씬 연결 편집',()=>editMechanics(scope.id,'mount'));
   edit.classList.add('scene-puzzle-header-action');edit.disabled=!allowed();header.append(edit);
   const props=new Map((graph.mapObjects?.props??[]).map(p=>[p.id,p]));
   const states=new Map(),moves=new Map(scope.puzzle.params.mechanics.map(m=>[m.id,m]));
   function item(kind,id,title,detail,section,broken=false){
    const card=puzzleItem(scope.id,kind,id,title,()=>editMechanics(scope.id,section));
    if(broken)card.dataset.broken='true';
    if(detail)card.append(el('small',detail,broken?'scene-editor-warning':'meta'));
    return card;
   }
   for(const state of scope.states){
    let dragged=false;
    const node=makePuzzleStateCard(state,()=>{if(!dragged)editMechanics(scope.id,'state:'+state.id);});
    const phase=scope.entryStateId===state.id?'퍼즐 진입':scope.completionStateId===state.id?'퍼즐 완료':'';
    if(phase)node.prepend(el('small',phase));
    if(scope.completionStateId===state.id)node.classList.add('scene-puzzle-completion-port');
    states.set(state.id,node);mechanicsStates.set(state.id,{state,scope});mechanicsCards.set(state.id,node);frame.append(node);
    node.addEventListener('pointerdown',event=>{
     if(!allowed())return;
     const x=state.x,y=state.y;
     trackCanvasDrag(event,node,(dx,dy)=>{
      dragged=true;
      if(!positions.has(key))positions.set(key,{x:frame.offsetLeft,y:frame.offsetTop});
      state.x=canvasCoordinate(x+dx);state.y=canvasCoordinate(y+dy);layoutWorld();
     },()=>{retainPositions();setDirty();setTimeout(()=>{dragged=false;},0);});
    },{signal});
   }
   panel.stateArea=()=>{
    const rows=scope.states;
    const x=Math.min(...rows.map(s=>s.x),0),y=Math.min(...rows.map(s=>s.y),0);
    for(const row of rows)Object.assign(states.get(row.id).style,{left:(row.x-x+22)+'px',top:(row.y-y+54)+'px'});
    return {width:Math.max(370,...rows.map(s=>s.x-x+spacing.cardWidth+44)),height:Math.max(124,...rows.map(s=>s.y-y+spacing.cardHeight+76))};
   };
   for(const [i,edge] of scope.transitions.entries()){
    const a=states.get(edge.from),b=states.get(edge.to),t=edge.trigger,move=moves.get(t?.puzzleId);
    const valid=Boolean(a&&b&&t&&(t.type==='dialogue-complete'||move?.stateId===edge.from&&[move.completedSignal,move.failedSignal].filter(Boolean).includes(t.signal)));
    const label=t?.type==='puzzle-signal'?t.signal:t?.type==='dialogue-complete'?'대사 완료':'전이 신호 미선택';
    if(a&&b&&a!==b)resourceEdge('scene-signal-edge',{'aria-label':label,'data-trigger':t?.type??'always',...(valid?{}:{'data-broken':'true'})},
      {source:a,target:b,dependency:'mechanics-signal'});
    item('transition',i,'상태 전이 · '+label,(a?.textContent??edge.from)+' → '+(b?.textContent??edge.to),'transition:'+i,!valid);
   }
   for(const m of moves.values()){
    const state=states.get(m.stateId),from=resourceFrames.find(f=>f.key==='prop:'+m.placementId)?.frame;
    const label=mechanicLabels[m.kind]??m.kind;
    const card=item('mechanic',m.id,label,props.get(m.placementId)?.title??m.placementId,'mechanic:'+m.id,!props.has(m.placementId)||!state);
    if(from)resourceEdge('scene-prop-edge',{'aria-label':'배치 프랍 → '+label},{source:from,target:card,dependency:'mechanics-input'});
    if(state)resourceEdge('scene-cinematic-edge',{'aria-label':label+' → 상태'},{source:card,target:state,dependency:'mechanics-signal'});
   }
   for(const state of scope.states){
    if(!state.playerActorFrameId&&state.id!==scope.entryStateId)continue;
    const frameId=state.playerActorFrameId??graph.defaultPlayerActorFrameId;
    const actor=resourceFrames.find(f=>f.key===playerFrameKey(frameId))?.frame;
    if(actor)resourceEdge('scene-actor-edge',{'aria-label':'플레이 액터 → 퍼즐 씬'},{source:actor,target:states.get(state.id),dependency:'player-actor-reference'});
   }
   const placements=new Map((scope.puzzle.params.placements??[]).map(p=>[p.placementId,p]));
   for(const [id,p] of placements)
    item('placement',id,props.get(id)?.title??id,p.states.map(s=>s.id+(s.id===p.initialState?' (시작)':'')+(s.disabled?' (비활성)':'')).join(' / '),'placement:'+id,!props.has(id)||!p.states.some(s=>s.id===p.initialState));
   for(const [i,effect] of (scope.puzzle.params.propEffects??[]).entries()){
    const from=states.get(effect.stateId),target=placements.get(effect.placementId);
    const card=item('reaction',i,'프랍 상태 변경', (props.get(effect.placementId)?.title??effect.placementId)+' → '+effect.propState,'effect:'+i,!from||!target?.states.some(s=>s.id===effect.propState));
    if(from)resourceEdge('scene-cinematic-edge',{'aria-label':'진행 단계 → 프랍 상태 변경'},{source:from,target:card,dependency:'mechanics-signal'});
   }
   const mounts=(graph.puzzleMounts??[]).filter(m=>m.puzzleSceneId===scope.id);
   for(const mount of mounts){
    const target=states.get(scope.entryStateId),source=byId.get(mount.stateId),returned=byId.get(mount.returnStateId);
    const ok=Boolean(source&&target&&props.has(mount.triggerProp)&&returned&&byId.has(mount.continuationStateId));
    const link=item('mount',mount.id,'진입·복귀 연결',(source?.title??mount.stateId)+' → '+(props.get(mount.triggerProp)?.title??mount.triggerProp),'mount',!ok);
    const propFrame=resourceFrames.find(f=>f.key==='prop:'+mount.triggerProp)?.frame;
    if(propFrame&&target)resourceEdge('scene-prop-edge',{'aria-label':'발동 프랍 → 퍼즐 씬'},{source:propFrame,target,dependency:'mechanics-mount'});
    if(source&&target)resourceEdge('scene-puzzle-boundary-edge',{'aria-label':'프랍으로 퍼즐 씬 진입'},{binding:{stateId:mount.stateId},target,dependency:'mechanics-mount'});
    const done=states.get(scope.completionStateId),returnCard=returned&&cardsForState(returned.id);
    if(done&&returnCard)resourceEdge('scene-puzzle-boundary-edge',{'aria-label':'퍼즐 완료 → 메인 씬 복귀'},{source:done,target:returnCard,dependency:'mechanics-return'});
    const entryState=scope.states.find(s=>s.id===scope.entryStateId);
    for(const [label,state] of [['진입 위치',entryState],['복귀 위치',returned]]){
     if(!state)continue;
     const arrival=graph.mapArrivals.find(q=>q.stateId===state.id&&q.kind==='travel');
     const map=logicalMapChoices().get(arrival?.backgroundId);
     const pick=button(label+' 편집',()=>editMapArrival(state,'travel',true));
     pick.disabled=!allowed()||placementState!=='ready';
     link.append(el('small',label+' · '+(map?.backgroundTitle??'지도 위치 미선택')+(arrival?' ('+arrival.x+', '+arrival.y+')':''),'meta'),pick);
    }
   }
   if(!mounts.length)header.append(el('small','진입 연결 없음','scene-editor-warning'));
  }}
  const backgrounds=new Map(),instances=graph.maps!==null,logical=logicalMapChoices();
  const displayRows=instances?[...logical.values(),...graph.mapBindings.map(({stateId,backgroundId})=>({...logical.get(backgroundId),stateId,backgroundId}))]:[...graph.mapBindings];
  for(const id of new Set([...graph.mapArrivals.map(r=>r.backgroundId),...['props','zones','stateWarps'].flatMap(k=>(graph.mapObjects[k]??[]).map(r=>r.backgroundId)),...(graph.mapWarps??[]).flatMap(r=>[r.from,r.to])])){
   if(!displayRows.some(row=>row.backgroundId===id)){
    const placement=instances?logical.get(id):placementCatalog.find(row=>row.backgroundId===id);
    displayRows.push(placement??{backgroundId:id,bundleId:null});
   }
  }
  for(const binding of displayRows){
   const state=byId.get(binding.stateId);
   const {backgroundId,bundleId}=binding,known=placementFor(binding),key=placementKey(binding);
   let card=backgrounds.get(backgroundId);
   if(!card){
    const frame=el('section',undefined,'scene-map-area');
    frame.dataset.backgroundFrame=backgroundId;
    const map=graph.maps?.find(r=>r.id===backgroundId)??(!instances&&known?
     {id:oldMapId(backgroundId),title:known.backgroundTitle,background:backgroundPin(known)}:null);
    if(instances)frame.dataset.mapFrame=backgroundId;
    frameHeader(frame,(instances?'map:':'background:')+backgroundId,'background',map?.title??known?.backgroundTitle??(instances?'연결된 맵 확인 필요':'배경 프레임'));
    if(map){
     const change=button('참조 배경 변경',()=>void editLogicalMap(map));change.disabled=!allowed();
     frame.append(change);
    }
    card={frame,placements:new Map()};backgrounds.set(backgroundId,card);
   }
   if(!bundleId)continue;
   if(!card.placements.has(key)){
    const box=el('section',undefined,'scene-map-placement');box.dataset.mapPlacement=bundleId;
    const header=el('strong',known?.title??(placementState==='loading'?'배치 맵 읽는 중…':'저장한 배치 버전 확인 필요'));
    const preview=button('',()=>void openMapPlacement(binding,known?.title??'배경 배치'));
    preview.classList.add('scene-map-preview');preview.title='맵 상세 편집';
    preview.setAttribute('aria-label',(known?.title??'배경 배치')+' · 맵 상세 편집');preview.disabled=!known;
    preview.append(el('span',known?'배치 미리보기 불러오는 중…':'연결된 배치 버전 확인 필요','meta'));
    box.append(header,preview,el('p','배치 r'+binding.placementRevision,'meta'));
    if(known)drawMapPreview(binding,preview);
    card.frame.append(box);card.placements.set(key,header);
   }
   const header=card.placements.get(key);
   if(state)resourceEdge('scene-map-edge',{'data-map-from':state.id,'data-map-to':bundleId,'aria-label':state.title+' → '+header.textContent},{binding,target:header});
  }
  for(const arrival of graph.mapArrivals){
   const card=backgrounds.get(arrival.backgroundId),state=byId.get(arrival.stateId);
   if(!card||!state)continue;
   const panel=el('section',undefined,'scene-map-warp-card');
   panel.dataset.mapArrivalKind=arrival.kind;
   const caption=arrivalNames[arrival.kind];
   const edit=button(caption+' 편집',()=>editMapArrival(state,arrival.kind));
   edit.disabled=placementState!=='ready';panel.append(edit);
   panel.append(el('small',arrival.x+', '+arrival.y+' · '+arrivalDirections.find(([id])=>id===arrival.facing)?.[1],'meta'));
   if(arrival.kind==='travel')panel.append(el('small',fadeText(arrival),'meta'));
   card.frame.append(panel);
   resourceEdge('scene-map-arrival-edge',{'data-arrival-from':state.id,'data-arrival-to':arrival.backgroundId,'aria-label':state.title+' → '+caption},{binding:arrival,target:edit});
  }
  for(const warp of graph.mapObjects.stateWarps??[]){
   const card=backgrounds.get(warp.backgroundId);
   if(!card)continue;
   const panel=el('section',undefined,'scene-map-warp-card');panel.dataset.sceneEndWarp=warp.id;
   const state=byId.get(warp.endsStateId);
   const edit=button(warp.title,()=>editMapObject(warp.backgroundId,'state-warp',warp));
   edit.disabled=placementState!=='ready'||!logicalMapChoices().has(warp.backgroundId);
   panel.append(edit,el('small',state?'씬 종료: '+state.title:'종료 상태 연결 확인 필요','meta'));if(warp.snapFacing)panel.append(el('small',fadeText(warp),'meta'));
   card.frame.append(panel);
   const target=world.querySelector('[data-state-id="'+warp.endsStateId+'"]');
   if(target)resourceEdge('scene-end-warp-edge',{'data-end-warp':warp.id,'data-ends-state':warp.endsStateId,'aria-label':warp.title+' → '+state.title+' 종료'},{source:edit,target});
  }
  const legacyAliases=new Map(Object.entries(backgroundForBundle));
  if(instances){
   for(const [key,id] of legacyAliases)legacyAliases.set(key,oldMapId(id));
   for(const map of graph.maps)if(map.id===oldMapId(map.background.backgroundId))legacyAliases.set(map.background.bundleId,map.id);
  }else for(const binding of graph.mapBindings)legacyAliases.set(binding.bundleId,binding.backgroundId);
  const logicalIds=[...backgrounds.keys()].map(id=>({bundleId:id,backgroundId:id}));
  const slots=graph.mapWarps??[];
  const names=slots.map(row=>({kind:'warp',id:row.id}));
  const paired=graph.mapWarps===null?
    reciprocalMapRoutes(mapPortals,graph.references,[...legacyAliases].filter(([,bg])=>backgrounds.has(bg)).map(([bundleId,backgroundId])=>({bundleId,backgroundId})))
      .map(p=>({...p,from:legacyAliases.get(p.from),to:legacyAliases.get(p.to)})):
    reciprocalMapRoutes(slots,names,logicalIds);
  const seen=new Set();
  for(const route of [...paired,...slots.filter(r=>!paired.some(p=>p.forward===r.id||p.returnPortal===r.id)).map(r=>({...r,forward:r.id}))]){
   const home=backgrounds.get(route.from)?.frame,target=backgrounds.get(route.to)?.frame;
   if(!home||!target)continue;
   const key=route.returnPortal?[route.from,route.to].sort().join('|'):route.forward;
   if(seen.has(key))continue;seen.add(key);
   const source=el('section',undefined,'scene-map-warp-card');source.dataset.mapTravelCard=route.forward;
   const caption=route.returnPortal?'양방향 이동 포털':'단방향 이동 워프';
   const open=button(caption+' 편집',()=>openMapPlacement({backgroundId:route.from},home.getAttribute('aria-label'),route.forward));
   open.disabled=placementState!=='ready';source.append(open);
   home.append(source);
   const path=doc.createElementNS(ns,'path');path.classList.add('scene-map-travel-edge');
   path.setAttribute('data-map-travel-from',route.from);path.setAttribute('data-map-travel-to',route.to);
   path.setAttribute('aria-label',home.getAttribute('aria-label')+' '+(route.returnPortal?'↔':'→')+' '+target.getAttribute('aria-label')+' '+caption);
   path.setAttribute('marker-end','url(#scene-map-travel-arrow)');
   if(route.returnPortal)path.setAttribute('marker-start','url(#scene-map-travel-arrow)');
   const label=doc.createElementNS(ns,'text');label.classList.add('scene-map-travel-label');label.textContent=route.returnPortal?'맵 이동 ↔':'맵 이동 →';
   label.setAttribute('text-anchor','middle');label.setAttribute('aria-hidden','true');
   svg.append(path,label);mapRoutes.push({source,target,path,label});
  }
  const visualFrames=new Map(), propFrames=new Map();
  const recipes=new Map((graph.playback?.propRecipes??[]).map(r=>[r.propId,r.params]));
  for(const prop of graph.mapObjects.props){
   const frame=el('section',undefined,'scene-prop-frame');
   frame.dataset.sceneProp=prop.id;propFrames.set(prop.id,frame);
   const title=frameHeader(frame,'prop:'+prop.id,'prop','프랍 · '+prop.title);
   const description=storyProps.find(p=>p.storyId===prop.propDocumentId)?.title??'스토리 프랍 연결 확인 필요';
   const map=backgrounds.get(prop.backgroundId)?.frame;
   const edit=button('위치·동작 편집',()=>editMapObject(prop.backgroundId,'prop',prop,'behavior'));
   edit.disabled=!allowed()||!logicalMapChoices().has(prop.backgroundId);
   frame.append(el('p',description+' · '+(objectBehaviors.find(([k])=>k===prop.behavior)?.[1]??''),'meta'),edit);
   const visual=el('section',undefined,'scene-prop-art-frame');
   visual.dataset.propArtFrame=prop.id;
   const artTitle=frameHeader(visual,'prop-art:'+prop.id,'prop-art','프랍 외형 · '+prop.title);
   visualFrames.set(prop.id,artTitle);
   const artEdit=button('이미지 편집',()=>editMapObject(prop.backgroundId,'prop',prop,'images'));artEdit.disabled=edit.disabled;
   const copy=recipes.get(prop.id)?.description;
   visual.append(el('p',description,'meta'));
   if(copy)visual.append(el('p',copy));
   for(const [key,label] of [['detail','상세'],['placement','맵 배치'],['start','시작'],['complete','완료']]){
    const pin=prop.images?.[key];
    if(!pin)continue;
    const row=el('div',undefined,'scene-prop-art-slot');
    const thumb=el('img');thumb.alt=label;thumb.loading='lazy';
    thumb.src=propWorkspacePath+'?'+new URLSearchParams({
     projectId,propId:pin.propId,revision:pin.revision,sha256:pin.sha256,asset:pin.imageSha256});
    row.append(thumb,el('span',label+' · '+pin.propId,'meta'));visual.append(row);
   }
   if(!Object.keys(prop.images??{}).length)visual.append(el('p','별도 선택 없음 · 원본 참조','meta'));
   visual.append(artEdit);
   resourceEdge('scene-prop-art-edge',{'data-prop-art-link':prop.id,'aria-label':prop.title+' → 프랍 외형'},{source:title,target:artTitle});
   const boundaryLabel=(id,fallback)=>id?(byId.get(id)?.title??'연결 확인 필요'):fallback;
   frame.append(el('p','켜짐: '+boundaryLabel(prop.activationStateId,'처음부터')+' / 꺼짐: '+boundaryLabel(prop.deactivationStateId,'지정 없음'),'meta'));
   if(prop.endSceneOn){
    const {stateId,when}=prop.endSceneOn,state=byId.get(stateId);
    const caption=state?'씬 종료: '+state.title+' · '+triggerLabels[when]:'종료 상태 연결 확인 필요';
    const trigger=button(caption,()=>editMapObject(prop.backgroundId,'prop',prop));trigger.disabled=edit.disabled;
    frame.append(trigger);
    const target=state&&world.querySelector('[data-state-id="'+stateId+'"]');
    if(target)resourceEdge('scene-end-prop-edge',{'data-end-prop':prop.id,'data-ends-state':stateId,'aria-label':prop.title+' · '+triggerLabels[when]+' → '+state.title+' 종료'},{source:trigger,target});
   }
   if(map)resourceEdge('scene-prop-edge',{'data-prop-map':prop.backgroundId,'aria-label':prop.title+' · 배치 맵 연결'},{source:title,target:map.firstElementChild});
   for(const e of graph.mapObjects.events.filter(e=>e.sourceId===prop.id)){
    const from=byId.get(e.from),to=byId.get(e.to);
    if(from&&to)frame.append(el('p',from.title+' → '+to.title+' · '+triggerLabels[e.when],'meta'));
   }
  }
  const puzzleStages=[['detail','상세 보기'],['focused','이미지 클릭 후'],['afterClose','상세 닫힌 후']];
  const inspectionSchema='ngs.inspection-puzzles.v3';
  const legacyRub=new Set(['rub','excavate','draw-strokes']);
  const puzzleType=id=>legacyRub.has(id)?'rubbing':id;
  const rubbingIn=plan=>plan.focused?.type==='rubbing'?plan.focused:null;
  const requiresDetail=plan=>!!plan.focused;
  const rubbingDefaults=(adapter,generic)=>({input:adapter==='draw-strokes'?'free-pointer':'pressed',
   gauge:adapter==='draw-strokes'?'drawn-strokes':'cursor-ring',completion:[],...(generic?{seconds:3.25}:{})});
  const puzzleActionNames={'focus-image':'이미지 클릭으로 시작',buy:'사기','put-down':'내려놓기',
   rubbing:'비비기','confirm-ritual':'문양 확인','erase-spirit':'영혼 흔적 지우기',
   'inspection-closed':'씬에 완료 알림',confirm:'씬에 의식 완료 알림','memory-completed':'씬에 장터 완료 알림'};
  const builtinButtonTypes = new Set(['buy','put-down']);
  const buttonActionLabels={'set-prop-state':'프랍 상태 변경','set-button-state':'버튼 상태만 변경','close-detail':'상세 닫기',
   'market-buy':'장터 구매 처리','market-put-down':'장터 내려놓기 처리'};
  function builtInButtons(detail){
   return detail.filter(x=>builtinButtonTypes.has(x.type)).map(x=>({id:'builtin-'+x.type,index:x.type==='buy'?1:2,label:puzzleActionNames[x.type],
    ...(x.type==='put-down'?{escape:true}:{}),action:{type:x.type==='buy'?'market-buy':'market-put-down'}}));
  }
  const gaugeNames={'cursor-ring':'커서를 따라가는 원형','drawn-strokes':'부적 획','hidden':'표시하지 않음'};
  function legacySteps(input,stage){
   const raw=input[stage];
   if(input.schemaVersion===inspectionSchema&&stage==='focused')return raw?[structuredClone(raw)]:[];
   const unique=new Map();
   for(const value of raw??[]){
    const item=typeof value==='string'?{type:puzzleType(value),...(legacyRub.has(value)&&input.rubbing?{settings:input.rubbing}:{})}:value;
    if(!unique.has(item.type))unique.set(item.type,structuredClone(item));
   }
   return [...unique.values()];
  }
  function typedPuzzlePlan(input,canConfirm=false){
   if(input.schemaVersion===inspectionSchema)return {plan:structuredClone(input),conflict:false};
   const rows=legacySteps(input,'focused'),steps=rows.filter(x=>x.type!=='confirm-ritual');
   const hasConfirm=rows.some(x=>x.type==='confirm-ritual'),conflict=steps.length>1;
   const focused=conflict?null:steps[0]??null;
   if(focused?.type==='rubbing')focused.after=hasConfirm?{mode:'wait',action:'confirm-ritual'}:
    canConfirm&&input.schemaVersion==='ngs.inspection-puzzles.v2'?{mode:'auto-close'}:{mode:'wait',action:'none'};
   return {plan:{schemaVersion:inspectionSchema,detail:legacySteps(input,'detail'),
    focused,afterClose:legacySteps(input,'afterClose')},conflict};
  }
  function editPuzzleStages(label,defaults,stored,commit,{generic=false,newInspect=false,market=null,prop=null,recipe=null,child=false,allowRub=false,view='all',buttonId=null}={}){
   const dialog=el('dialog',undefined,'scene-map-detail-dialog scene-puzzle-editor');
   dialog.setAttribute('aria-label',view==='buttons'?'버튼 퍼즐 편집':'퍼즐 단계 편집');
   const scope=graph,body=el('form'),close=button('닫기',()=>dialog.close());
   body.addEventListener('submit',e=>e.preventDefault());
   const capability=Object.fromEntries(puzzleStages.map(([stage])=>[stage,legacySteps(defaults,stage)]));
   const adapter=defaults.focused.find(id=>legacyRub.has(id));
   const canConfirm=capability.focused.some(x=>x.type==='confirm-ritual');
   const canFocus=new Set(capability.focused.map(step=>step.type));
   canFocus.delete('confirm-ritual');
   if(generic||allowRub)canFocus.add('rubbing');
   const initial=typedPuzzlePlan(stored??defaults,canConfirm);
   let edited=initial.plan,conflict=initial.conflict,rememberedRub=rubbingIn(edited);
   let autoDetail=!edited.detail.some(step=>step.type==='focus-image');
   const footprint={width:80,height:100};
   let nextButtonIndex=1;
   function numberButtons(){
    nextButtonIndex=Math.max(nextButtonIndex,1+Math.max(0,...(edited.buttons??[]).map(b=>b.index??0)));
    for(const b of edited.buttons??[]){
     b.index??=nextButtonIndex++;
     for(const rule of b.dimEvents??[])rule.targetIndex=b.index;
    }
   }
   numberButtons();
   const linkedProps=new Map(graph.mapObjects.props.map(p=>[p.id,p.title]));
   const targets=market?(market.props??[]).map(p=>[p.id,linkedProps.get(p.id)??p.id]):prop?[[prop.id,prop.title]]:[];
   const eventTargets=child?targets.filter(([id])=>id===prop?.id):targets;
   const states=market?[...new Set([
    ...(market.reactions??[]).map(r=>r.propState),
    ...(market.props??[]).flatMap(p=>(p.puzzles??[]).flatMap(q=>[q.onEnterPropState,q.onRejectPropState,q.onOfferPropState,q.onPurchasePropState]))
   ].filter(Boolean))]:recipe?.stateMachine?.states?.map(r=>r.id)??['available',...(prop?.endSceneOn||recipe?.completeOn?['complete']:[])];
   const sceneIds=market?[...new Set([...(market.scenes??[]).map(s=>s.id),...graph.transitions
    .filter(e=>e.trigger?.puzzleId===market.id||market.stateBridge?.previewRoles?.some(r=>r.reactionId===e.trigger?.slotId))
    .flatMap(e=>[e.from,e.to]),market.entryStateId,market.completionStateId].filter(Boolean))]:
    [...byId.keys()];
   const sceneRows=sceneIds.map(id=>[id,byId.get(id)?.title??id]);
   const stateRows=states.map(id=>[id,id]);
   const marketPuzzleKinds=new Set((market?.props??[]).flatMap(p=>(p.puzzles??[]).map(x=>x.type)));
   const gameStatePattern='[a-zA-Z0-9_.\\-]{1,100}';
   function addRequiredDetail(){
    if(requiresDetail(edited)&&!edited.detail.some(step=>step.type==='focus-image')){edited.detail.unshift({type:'focus-image'});autoDetail=true;}
    if(!requiresDetail(edited)&&autoDetail)edited.detail=edited.detail.filter(step=>step.type!=='focus-image');
   }
   addRequiredDetail();
   const apply=button('퍼즐 단계 적용',()=>{
    if(!allowed()||scope!==graph||conflict||!body.reportValidity())return;
    addRequiredDetail();
    const authored=structuredClone(edited);
    authored.detail=authored.detail.filter(step=>(!autoDetail||step.type!=='focus-image')&&
     (!authored.buttons||!builtinButtonTypes.has(step.type)));
    if(authored.buttons)for(const b of authored.buttons)b.label=b.label.trim();
    commit(authored,footprint);setDirty();dialog.close();paint();
   });
   const reset=button('기본 구성으로 되돌리기',()=>{
    const base=typedPuzzlePlan(defaults,canConfirm);
    if(view==='focus'){edited.focused=base.plan.focused;conflict=base.conflict;}
    else if(view==='buttons'){
     if(market?.inspection?.buttons){
      edited.buttons=structuredClone(market.inspection.buttons);
      if(child)for(const b of edited.buttons)if(b.dimEvents)b.dimEvents=b.dimEvents.filter(rule=>rule.targetPropId===prop.id);
     }else{
      delete edited.buttons;
      edited.detail=edited.detail.filter(step=>!builtinButtonTypes.has(step.type));
      edited.detail.push(...base.plan.detail.filter(step=>builtinButtonTypes.has(step.type)));
     }
    }else{edited=base.plan;conflict=base.conflict;autoDetail=false;}
    rememberedRub=rubbingIn(edited);numberButtons();addRequiredDetail();draw();
   });
   apply.disabled=reset.disabled=!allowed();
   function rubbingFields(step){
    const fields=el('fieldset');fields.dataset.rubbingSettings='rubbing';
    fields.append(el('legend',adapter==='excavate'?'흙 파기 · 자동 클릭':'비비기 조합'));
    fields.append(el('p','상세 확인은 비비기에 필수라 자동으로 켜져요.','meta'));
    function select(label,rows,value,change){
     const input=options(rows,'선택');input.firstElementChild.remove();input.value=value;
     input.disabled=!allowed();input.addEventListener('change',()=>change(input.value));
     fields.append(field(label,input));return input;
    }
    select('완료 후 처리',[['wait','대기'],['auto-close','자동 닫기']],step.after.mode,value=>{
     step.after=value==='wait'?{mode:'wait',action:canConfirm?'confirm-ritual':'none'}:{mode:'auto-close'};draw();
    });
    if(step.after.mode==='wait')
     select('대기 중 후속 동작',[['none','추가 동작 없음'],...(canConfirm?[['confirm-ritual','문양 확인']]:[])],
      step.after.action,value=>{step.after.action=value;});
    if(!step.settings){
     fields.append(el('p','현재 게이지: '+gaugeNames[rubbingDefaults(adapter,generic).gauge],'meta'));
     const customize=button('비비기 옵션 편집',()=>{step.settings=rubbingDefaults(adapter,generic);draw();});
     customize.disabled=!allowed();fields.append(customize);return fields;
    }
    const config=step.settings;
    select('비비기 입력',[['pressed','누른 채 움직이기'],['free-pointer','클릭 없이 움직이기']],config.input,value=>{config.input=value;});
    select('게이지 표시',Object.entries(gaugeNames),config.gauge,value=>{config.gauge=value;});
    if(adapter!=='excavate'){
     select('진행량 설정',[['existing','기존 수치 유지'],['custom','직접 입력']],config.progress?'custom':'existing',value=>{
      if(value==='custom')config.progress={target:100,risePerSecond:100/(config.seconds??3.25),autoDecay:false,decayPerSecond:0};
      else delete config.progress;
      draw();
     });
     if(config.progress){
      const progress=config.progress;
      function amount(key,label,min){
       const input=el('input');input.type='number';input.min=String(min);input.max='1000000000';input.step='any';
       input.required=true;input.value=progress[key];input.disabled=!allowed()||(key==='decayPerSecond'&&!progress.autoDecay);
       input.addEventListener('input',()=>{progress[key]=input.valueAsNumber;});
       fields.append(field(label,input));
      }
      amount('target','완료 목표량',.000001);
      amount('risePerSecond','상승 속도 (진행량/초)',.000001);
      select('자동 하락',[['off','사용 안 함'],['on','멈추면 하락']],progress.autoDecay?'on':'off',value=>{
       progress.autoDecay=value==='on';
       if(progress.autoDecay&&!(progress.decayPerSecond>0))progress.decayPerSecond=progress.risePerSecond/2;
       draw();
      });
      amount('decayPerSecond','하락 속도 (진행량/초)',progress.autoDecay ? .000001 : 0);
      fields.append(el('p','게이지 100%는 목표량이에요. 움직이지 않으면 자동 하락 설정만 적용돼요.','meta'));
     }
    }else{
     fields.append(el('p','흙 파기는 한 삽씩 반복하는 자동 클릭형이에요. 삽질 간격과 흙 깊이는 기존 설정을 사용해요.','meta'));
    }
    if(generic&&!config.progress){
     const duration=el('input');duration.type='number';duration.min='.25';duration.max='60';duration.step='any';
     duration.required=true;duration.value=config.seconds??3.25;duration.disabled=!allowed();
     duration.addEventListener('input',()=>{config.seconds=duration.valueAsNumber;});
     fields.append(field('완료에 필요한 비비기 시간 (초)',duration));
    }
    const particleChoices=[['none','없음'],['soft','파티클 · 부드러운 바람'],['rough','파티클 · 거친 불티']];
    const updateParticles=(key,value)=>{
     const effects=(config[key]??=[]);
     const index=effects.findIndex(x=>x.type==='particles');
     if(value==='none'){if(index!==-1)effects.splice(index,1);}
     else if(index===-1)effects.push({type:'particles',preset:value});
     else effects[index]={type:'particles',preset:value};
    };
    select('비비는 중 추가 효과',particleChoices,
     config.effects?.find(x=>x.type==='particles')?.preset??'none',value=>updateParticles('effects',value));
    if(!config.effects?.some(x=>x.type==='particles'))fields.append(el('p','선택하지 않으면 비비는 중 파티클은 나오지 않아요.','meta'));
    select('100% 완료 파티클',particleChoices,
     config.completion.find(x=>x.type==='particles')?.preset??'none',value=>updateParticles('completion',value));
    const hasSight=config.completion.some(x=>x.type==='spirit-sight');
    const sight=el('input');sight.type='checkbox';sight.checked=hasSight;sight.disabled=true;
    sight.title='영안은 정식 플레이 기능 연결 후 선택할 수 있어요.';
    fields.append(field('100% 완료 시 영안 발동 (플레이 연결 전)',sight));
    return fields;
   }
   function detailButtons(){
    const group=el('fieldset');group.dataset.detailButtons='true';
    group.append(el('legend','상세 버튼'));
    group.append(el('p','버튼은 정해진 이름이 아니라 데이터로 추가해요. 상태에 연결된 대사는 그대로 재생돼요.','meta'));
    if(buttonId&&!edited.buttons){edited.buttons=builtInButtons(edited.detail);numberButtons();}
   if(!edited.buttons){
     if(market)group.append(el('p','현재는 기존 장터 버튼을 사용해요. 직접 설정하면 현재 버튼을 복사해 시작해요.','meta'));
     const configure=button('버튼 직접 설정',()=>{
      edited.buttons=market?builtInButtons(edited.detail):[];numberButtons();draw();
     });
     configure.disabled=!allowed();group.append(configure);return group;
    }
    function selection(label,rows,value,onChange,{optional=false}={}){
     const control=options(rows,optional?'조건 없음':'선택');
     if(!optional){control.firstElementChild.disabled=true;control.required=true;}
     control.value=value??'';control.disabled=!allowed();
     control.addEventListener('change',()=>onChange(control.value));
     return field(label,control);
    }
    function stateValue(label,value,onChange,optional){
     if(!market)return selection(label,stateRows,value,onChange,{optional});
     const input=el('input');input.value=value??'';input.required=!optional;input.pattern=gameStatePattern;
     input.placeholder=optional?'조건 없음':'예: sale-confirmation';input.disabled=!allowed();
     const suggestions=el('datalist');suggestions.id='button-state-'+crypto.randomUUID();
     for(const id of states){const option=el('option');option.value=id;suggestions.append(option);}
     input.setAttribute('list',suggestions.id);input.addEventListener('input',()=>onChange(input.value));
     const out=field(label,input);out.append(suggestions);return out;
    }
    function conditions(entry,key,name){
     const set=el('fieldset');set.append(el('legend',name));
     const previous=entry[key]??{};
     function change(k,value){
      const row=entry[key]??={};
      if(value)row[k]=value;else delete row[k];
      if(!Object.keys(row).length)delete entry[key];
     }
     if(market&&targets.length)set.append(selection('대상 프랍',targets,previous.propId,v=>change('propId',v),{optional:true}));
     if(sceneRows.length)set.append(selection('씬 상태',sceneRows,previous.sceneState,v=>change('sceneState',v),{optional:true}));
     set.append(stateValue('프랍 상태',previous.propState,v=>change('propState',v),true));
     if(market)set.append(selection('현재 퍼즐 단계',[['rub','비비기'],['browse','둘러보기'],
      ['offer','구매 제안'],['put-down','내려놓기']].filter(([type])=>marketPuzzleKinds.has(type)),previous.puzzleType,v=>change('puzzleType',v),{optional:true}));
     return set;
    }
    function dimEvents(entry){
     const set=el('fieldset');set.append(el('legend','이벤트로 버튼 비활성·활성'));
     const entries=entry.dimEvents??[];
     set.append(el('p','이벤트는 대상 프랍과 버튼 인덱스로 잠가요. 화면에 보이는 순서를 바꿔도 인덱스는 그대로예요.','meta'));
     for(const [index,event] of entries.entries()){
      const rule=el('fieldset');rule.dataset.buttonDimEvent=String(index);rule.append(el('legend','이벤트 '+(index+1)));
      rule.append(selection('대상 프랍',eventTargets,event.targetPropId,v=>{event.targetPropId=v;}),el('p','대상 버튼 인덱스: '+event.targetIndex,'meta'));
      rule.append(selection('이벤트 발생 조건',[['prop-state-entered','프랍 상태 진입'],['scene-state-entered','씬 상태 진입']],
       event.when.type,type=>{event.when={type,stateId:'',...(type==='prop-state-entered'?{propId:targets[0]?.[0]??''}:{})};draw();}));
      if(event.when.type==='prop-state-entered'){
       rule.append(selection('이벤트를 보내는 프랍',targets,event.when.propId,v=>{event.when.propId=v;}));
       rule.append(stateValue('시작될 프랍 상태',event.when.stateId,v=>{event.when.stateId=v;},false));
      }else rule.append(selection('시작될 씬 상태',sceneRows,event.when.stateId,v=>{event.when.stateId=v;}));
      rule.append(selection('대상 버튼 처리',[['dim','비활성화'],['undim','비활성화 해제']],event.dimmed?'dim':'undim',
       value=>{event.dimmed=value==='dim';}));
      const remove=button('이벤트 제거',()=>{entries.splice(index,1);if(!entries.length)delete entry.dimEvents;draw();});
      remove.disabled=!allowed();rule.append(remove);set.append(rule);
     }
     const add=button('딤드 이벤트 추가',()=>{
      (entry.dimEvents??=[]).push({targetPropId:eventTargets[0][0],targetIndex:entry.index,when:{type:'prop-state-entered',propId:targets[0][0],stateId:''},dimmed:true});
      draw();
     });
     add.disabled=!allowed()||!eventTargets.length||entries.length>=16;
     set.append(add);return set;
    }
    for(const [i,b] of edited.buttons.entries()){
     if(buttonId&&buttonId!==b.id)continue;
     const row=el('fieldset');row.dataset.inspectionButton=b.id;
     row.append(el('legend','버튼 #'+b.index));
     const label=el('input');label.value=b.label;label.required=true;label.maxLength=60;label.pattern='.*[^ ].*';
     label.disabled=!allowed();label.addEventListener('input',()=>{b.label=label.value;});
     row.append(field('버튼 이름',label));
     const usesButtonState=Array.isArray(graph.independentPuzzleScenes?.find(scope=>scope.actionId===market?.id)?.reactions);
     const actionTypes=['set-prop-state','close-detail',...(market?['market-buy','market-put-down']:[]),
      ...(usesButtonState||b.action.type==='set-button-state'?['set-button-state']:[])];
     row.append(selection('누르면 실행',actionTypes.map(x=>[x,buttonActionLabels[x]]),b.action.type,value=>{
      if(value==='set-button-state'){b.initialState='idle';b.action={type:value,stateId:'pressed'};}
      else{delete b.initialState;b.action=value==='set-prop-state'?{type:value,stateId:''}:{type:value};}
      draw();
     }));
     if(b.action.type==='set-button-state'){
      const start=el('input'),end=el('input');
      for(const input of [start,end]){
       input.required=true;input.pattern=gameStatePattern;input.maxLength=100;input.disabled=!allowed();
      }
      start.value=b.initialState??'';end.value=b.action.stateId??'';
      function updateButtonStates(){
       b.initialState=start.value;b.action.stateId=end.value;
       end.setCustomValidity(start.value===end.value?'처음과 다른 상태를 지정하세요.':'');
      }
      start.addEventListener('input',updateButtonStates);end.addEventListener('input',updateButtonStates);updateButtonStates();
      row.append(field('버튼의 시작·복귀 상태',start),field('누른 뒤의 버튼 상태',end));
      row.append(el('p','누르면 이 버튼의 상태만 바뀌어요. 퍼즐 씬에 연결된 반응이 끝난 뒤 시작 상태로 돌아와요.','meta'));
     }
     if(b.action.type==='set-prop-state'){
      row.append(stateValue('바뀔 프랍 상태',b.action.stateId,v=>{b.action.stateId=v;},false));
      if(market)row.append(el('p','연결된 반응 대사가 없으면 상태만 바뀌어요.','meta'));
     }
     row.append(conditions(b,'visibleWhen','보이는 조건'),conditions(b,'enabledWhen','눌러도 되는 조건'),dimEvents(b));
     const usesStateSignals=Boolean(market?.stateBridge?.unlock?.buttonState);
     if(usesStateSignals&&['market-buy','market-put-down'].includes(b.action.type))
      row.append(el('p','이전 장터 동작이에요. 버튼 상태 변경 또는 상세 닫기로 바꿔야 플레이할 수 있어요.','scene-editor-warning'));
     if(usesStateSignals&&b.escape===true&&b.action.type!=='close-detail')
      row.append(el('p','Esc는 상세 닫기 버튼에만 연결할 수 있어요.','scene-editor-warning'));
     const escape=el('input');escape.type='checkbox';escape.checked=b.escape===true;
     escape.disabled=!allowed()||usesStateSignals&&!escape.checked&&b.action.type!=='close-detail';
     escape.addEventListener('change',()=>{
      for(const x of edited.buttons)delete x.escape;
      if(escape.checked)b.escape=true;draw();
     });
     row.append(field('Esc도 이 버튼으로 처리',escape));
     for(const [offset,title] of [[-1,'위로'],[1,'아래로']]){
      const move=button(title,()=>{[edited.buttons[i],edited.buttons[i+offset]]=[edited.buttons[i+offset],edited.buttons[i]];draw();});
      move.disabled=!allowed()||i+offset<0||i+offset>=edited.buttons.length;if(!buttonId)row.append(move);
     }
     const remove=button('버튼 제거',()=>{edited.buttons.splice(i,1);draw();});remove.disabled=!allowed();row.append(remove);
     group.append(row);
    }
    const add=button('버튼 추가',()=>{edited.buttons.push({id:'button-'+crypto.randomUUID(),index:nextButtonIndex++,label:'',action:{type:'close-detail'}});draw();});
    add.disabled=!allowed()||edited.buttons.length>=12||nextButtonIndex>9999;
    if(!buttonId)group.append(add);
    if(market&&!buttonId){
     const restore=button('기존 장터 버튼 사용',()=>{
      delete edited.buttons;
      edited.detail=edited.detail.filter(x=>!builtinButtonTypes.has(x.type));
      edited.detail.push({type:'buy'},{type:'put-down'});draw();
     });
     restore.disabled=!allowed();group.append(restore);
    }
    return group;
   }
   function draw(){
    body.replaceChildren();apply.disabled=!allowed()||conflict;
    if(newInspect&&(rubbingIn(edited)||edited.buttons?.length)){
     const size=el('fieldset');size.append(el('legend','프랍 기본 크기 (맵 1000 기준)'));
     for(const [key,label,max] of [['width','배치 너비',1000],['height','배치 높이',1000]]){
      const input=el('input');input.type='number';input.min='1';input.max=String(max);input.step='any';
      input.required=true;input.value=footprint[key];input.disabled=!allowed();
      input.addEventListener('input',()=>{footprint[key]=input.valueAsNumber;});size.append(field(label,input));
     }
     body.append(size);
    }
    if(view==='buttons'){body.append(detailButtons());return;}
    for(const [stage,name] of puzzleStages){
     if(view==='focus'&&stage!=='focused')continue;
     const group=el('fieldset');group.dataset.editPuzzleStage=stage;group.append(el('legend',name));
     if(stage==='focused'){
      const values=[['none','없음'],...['rubbing','erase-spirit'].filter(type=>canFocus.has(type)).map(type=>[type,type==='rubbing'&&adapter==='excavate'?'흙 파기 · 자동 클릭':puzzleActionNames[type]])];
      const choice=options(values,'하나 선택');choice.firstElementChild.disabled=true;
      choice.value=conflict?'':edited.focused?.type??'none';choice.disabled=!allowed();
      choice.setAttribute('aria-label','이미지 클릭 후 퍼즐 종류');
      choice.addEventListener('change',()=>{
       if(!allowed()||!values.some(([value])=>value===choice.value))return;
       conflict=false;edited.focused=choice.value==='none'?null:choice.value==='rubbing'?
        rememberedRub??={type:'rubbing',after:{mode:'wait',action:canConfirm?'confirm-ritual':'none'},
         ...(generic?{settings:rubbingDefaults(adapter,generic)}:{})}:{type:choice.value};
       addRequiredDetail();draw();
      });
      group.append(field('퍼즐 종류',choice));
      if(conflict)group.append(el('p','기존 설정에 퍼즐이 여러 개 있어요. 유지할 퍼즐을 직접 골라 주세요.','meta'));
      if(rubbingIn(edited))group.append(rubbingFields(edited.focused));
      body.append(group);continue;
     }
     const items=edited[stage],list=el('ol');
     if(stage==='detail'&&edited.buttons)group.append(detailButtons());
     for(const [index,step] of items.entries()){
      if(stage==='detail'&&edited.buttons&&builtinButtonTypes.has(step.type))continue;
      const id=step.type,row=el('li');row.dataset.puzzleAction=id;row.append(el('strong',puzzleActionNames[id]??id));
      const remove=button('제거',()=>{items.splice(index,1);addRequiredDetail();draw();});
      const required=stage==='detail'&&id==='focus-image'&&requiresDetail(edited);
      remove.disabled=!allowed()||required;
      const up=button('위로',()=>{[items[index-1],items[index]]=[items[index],items[index-1]];draw();});
      const down=button('아래로',()=>{[items[index+1],items[index]]=[items[index],items[index+1]];draw();});
      up.disabled=!allowed()||index===0;down.disabled=!allowed()||index===items.length-1;
      row.append(up,down,remove);
      if(required)row.append(el('span',' · 이미지 클릭 후 퍼즐에 필요','meta'));
      list.append(row);
     }
     group.append(list);
     const available=capability[stage].map(step=>step.type).filter(id=>!items.some(step=>step.type===id)&&
      (stage!=='detail'||!edited.buttons||!builtinButtonTypes.has(id)));
     if(available.length){
      const choose=options(available.map(id=>[id,puzzleActionNames[id]]),'선택');
      choose.firstElementChild.remove();choose.setAttribute('aria-label',name+' 동작 선택');
      const add=button('동작 추가',()=>{if(available.includes(choose.value)){items.push({type:choose.value});addRequiredDetail();draw();}});
      add.disabled=choose.disabled=!allowed();group.append(choose,add);
     }
     if(stage==='detail'&&!edited.buttons)group.append(detailButtons());
     body.append(group);
    }
   }
   dialog.append(el('h2',label+(view==='buttons'?' · 버튼 퍼즐':' · 퍼즐 단계')),close,body);
   if(!buttonId)dialog.append(reset);
   dialog.append(apply);
   dialog.addEventListener('close',()=>dialog.remove(),{once:true,signal});
   signal.addEventListener('abort',()=>dialog.remove(),{once:true});
   draw();shell.append(dialog);dialog.showModal();
  }
  function puzzleFrame(id,label,defaults,stored,propIds,commit,settings){
   const frame=el('section',undefined,'scene-puzzle-frame');
   frame.dataset.puzzleFrame=id;
   const title=frameHeader(frame,'puzzle:'+id,'puzzle','퍼즐 · '+label);
   if(commit)frame.append(button('퍼즐 단계 편집',()=>editPuzzleStages(label,defaults,stored,commit,settings)));
   else frame.append(el('p','기존 씬 전이에서 관리하는 동작이에요.','meta'));
   const {plan:stages,conflict}=typedPuzzlePlan(stored??defaults,defaults.focused.includes('confirm-ritual')),rub=rubbingIn(stages);
   if(requiresDetail(stages)&&!stages.detail.some(step=>step.type==='focus-image'))stages.detail.unshift({type:'focus-image'});
   if(rub){
    const config=rub.settings??rubbingDefaults(defaults.focused.find(id=>legacyRub.has(id)),settings?.generic);
    const effects=config.completion.map(effect=>effect.type==='particles'?(effect.preset==='soft'?'부드러운 바람':'거친 불티'):'영안 발동');
    const extra=config.effects?.find(effect=>effect.type==='particles')?.preset;
    frame.append(el('p',['비비기 게이지: '+gaugeNames[config.gauge],...(extra?['비비는 중: '+(extra==='soft'?'부드러운 바람':'거친 불티')]:[]),
     ...effects.map(x=>'완료: '+x)].join(' · '),'meta'));
   }
   for(const [key,name] of puzzleStages){
    if(settings?.view==='focus'&&key!=='focused')continue;
    const group=el('section',undefined,'scene-puzzle-stage');group.dataset.puzzleStage=key;
    group.append(el('strong',name));
    const list=el('ul');
    if(key==='focused'){
     if(conflict)list.append(el('li','기존 퍼즐 여러 개 · 편집에서 선택'));
     else if(stages.focused){
      const item=el('li',stages.focused.type==='rubbing'&&defaults.focused.includes('excavate')?'흙 파기 · 자동 클릭':puzzleActionNames[stages.focused.type]);item.dataset.puzzleAction=stages.focused.type;
      if(rub)item.append(el('div',rub.after.mode==='auto-close'?'완료 후 자동 닫기':
       rub.after.action==='confirm-ritual'?'완료 후 대기 · 문양 확인':'완료 후 대기','meta'));
      list.append(item);
     }
    }else{
     for(const {type} of stages[key])if(key!=='detail'||!stages.buttons||!builtinButtonTypes.has(type))
      list.append(el('li',puzzleActionNames[type]??type));
     if(key==='detail'&&stages.buttons)for(const b of stages.buttons)list.append(el('li',(b.index?'#'+b.index+' ':'')+b.label+' · '+buttonActionLabels[b.action.type]));
    }
    group.append(list);frame.append(group);
   }
   for(const propId of new Set(propIds)){
    const visual=visualFrames.get(propId);if(!visual)continue;
    resourceEdge('scene-prop-art-edge',{'data-puzzle-prop-ref':propId,'aria-label':label+' → '+visual.textContent},{source:title,target:visual});
   }
   return title;
  }
  const marketDefaults={detail:['focus-image','buy','put-down'],focused:['rub'],afterClose:['memory-completed']};
  function marketLinks(p){
   const rows=p.props??[],labels=new Map(graph.mapObjects.props.map(r=>[r.id,r.title]));
   const props=rows.map(r=>[r.id,labels.get(r.id)??r.id]);
   const controlled=p.graphControl===true;
   const signal=k=>graph.transitions.find(e=>e.trigger?.type==='puzzle-signal'&&e.trigger.puzzleId===p.id&&e.trigger.signal===k);
   const scene=p.scenes?.find(s=>s.id===p.entryStateId);
   const purchaseOpen=signal('purchase-open');
   const next=controlled?(purchaseOpen?{id:purchaseOpen.to}:null):p.scenes?.find(s=>s.id===scene?.next);
   const states=id=>[...new Set([
    ...(p.reactions??[]).filter(r=>r.propId===id).map(r=>r.propState),
    ...(rows.find(r=>r.id===id)?.puzzles??[]).flatMap(x=>[x.onEnterPropState,x.onRejectPropState,x.onOfferPropState,x.onPurchasePropState]),
   ].filter(Boolean))];
   const usesButtonStates=Array.isArray(graph.independentPuzzleScenes?.find(scope=>scope.actionId===p.id)?.reactions);
   const purchaseButtons=id=>(rows.find(r=>r.id===id)?.inspection?.buttons??p.inspection?.buttons??[])
    .filter(b=>Number.isInteger(b.index)&&(b.action.type==='market-buy'||usesButtonStates&&buttonStateOutput(b)));
   const indices=id=>purchaseButtons(id).map(b=>[String(b.index),'#'+b.index+' · '+b.label]);
   const linkedButton=(id,index)=>purchaseButtons(id).find(b=>b.index===index);
   const original=next?.required??[];
   const purchase=rows.find(r=>r.puzzles?.some(x=>original.includes(x.id)&&x.type==='offer'))??null;
   const offer=purchase?.puzzles?.find(x=>original.includes(x.id)&&x.type==='offer');
   const previewSlots=(p.reactions??[]).filter(r=>r.scene===p.entryStateId&&r.dialogueStateId&&
    rows.some(child=>child.id===r.propId&&(child.puzzles??[]).some(node=>node.onRejectPropState===r.propState)));
   const previewLabel=r=>byId.get(r.dialogueStateId)?.title??byId.get(r.id)?.title??r.propState;
   const legacyRoles=previewSlots.flatMap(r=>{
    const index=indices(r.propId)[0]?.[0];
    return index?[{reactionId:r.id,propId:r.propId,buttonIndex:Number(index)}]:[];
   });
   return {props,scene,next,indices,states,previewSlots,previewLabel,legacyRoles,controlled,linkedButton,defaults:{
    requires:(scene?.requiredPropStates??[]).map(r=>({...r})),
    unlock:{propId:purchase?.id??'',buttonIndex:Number(indices(purchase?.id)[0]?.[0]??0),nextStateId:next?.id??'',allowPreview:true},
    complete:{propId:purchase?.id??'',state:offer?.onPurchasePropState??''},
    transaction:{price:offer?.salePrice??0,offerState:offer?.onOfferPropState??''}
   }};
  }
  function editMarketBridge(p,focus=null){
   const scope=graph,links=marketLinks(p),dialog=el('dialog',undefined,'scene-map-detail-dialog scene-market-bridge-editor');
   dialog.setAttribute('aria-label','장터 연결 편집');
   const body=el('form');body.addEventListener('submit',e=>e.preventDefault());
   const row=structuredClone(p.stateBridge??links.defaults);
   const roles=structuredClone(row.previewRoles??links.legacyRoles);
   const originalRoles=structuredClone(roles), requirementSlots=new Map(row.requires.map(r=>[r,originalRoles.findIndex(slot=>slot.propId===r.propId)]));
   const originalBuyer=row.unlock.propId, originalOffer=row.transaction.offerState, originalCompletion=row.complete.state;
   const slotFor=id=>originalRoles.findIndex(r=>r.propId===id);
   function bindSlot(i,id){
    roles[i].propId=id;
    for(const r of row.requires){const slot=roles[requirementSlots.get(r)];if(slot)r.propId=slot.propId;}
    const buy=roles[slotFor(originalBuyer)];
    if(buy){
     row.unlock.propId=buy.propId;row.unlock.buttonIndex=buy.buttonIndex;
     row.complete.propId=buy.propId;
    }
    draw();
   }
   const stableState=/^[a-zA-Z0-9_.-]{1,160}$/;
   function valid(){
    const ids=new Set(links.props.map(([id])=>id));
    return new Set(roles.map(r=>r.propId+':'+r.buttonIndex)).size===roles.length&&roles.every(r=>
     ids.has(r.propId)&&links.indices(r.propId).some(([n])=>Number(n)===r.buttonIndex))&&
     row.requires.length>0&&row.requires.every(r=>ids.has(r.propId)&&stableState.test(r.state))&&
     new Set(row.requires.map(r=>r.propId)).size===row.requires.length&&ids.has(row.unlock.propId)&&
     links.indices(row.unlock.propId).some(([index])=>Number(index)===row.unlock.buttonIndex)&&
     (buttonStateOutput(links.linkedButton(row.unlock.propId,row.unlock.buttonIndex))??null)===(row.unlock.buttonState??null)&&
     (links.controlled||Boolean(links.next)&&row.unlock.nextStateId===links.next.id&&links.next.next===p.completionStateId)&&
     row.complete.propId===row.unlock.propId&&stableState.test(row.complete.state)&&
     Number.isInteger(row.transaction.price)&&row.transaction.price>=0&&row.transaction.price<=999999&&
     (links.controlled||stableState.test(row.transaction.offerState)&&row.transaction.offerState!==row.complete.state);
   }
   const apply=button('장터 연결 적용',()=>{
    if(!allowed()||scope!==graph||!valid()||!body.reportValidity())return;
    p.stateBridge=structuredClone(roles.length||Object.hasOwn(row,'previewRoles')?{...row,previewRoles:roles}:row);
    if(links.controlled){delete p.stateBridge.unlock.nextStateId;delete p.stateBridge.transaction.offerState;setDirty();dialog.close();paint();return;}
    const purchaseStates=new Map([[originalOffer,row.transaction.offerState],[originalCompletion,row.complete.state]]);
    for(const reaction of p.reactions??[])if(reaction.scene===row.unlock.nextStateId&&reaction.propId===originalBuyer&&purchaseStates.has(reaction.propState)){
     reaction.propId=row.unlock.propId;reaction.propState=purchaseStates.get(reaction.propState);
    }
    for(const s of p.scenes)if(s.id===p.entryStateId||s.id===row.unlock.nextStateId){
     delete s.required;delete s.requiredPropStates;
    }
    setDirty();dialog.close();paint();
   });
   function check(){apply.disabled=!allowed()||!valid();}
   function select(label,choices,value,onChange){
    const control=options(choices,'선택');control.firstElementChild.disabled=true;control.required=true;
    control.value=value;control.disabled=!allowed()||!onChange;if(onChange)control.addEventListener('change',()=>onChange(control.value));
    return field(label,control);
   }
   function stateInput(label,propId,value,onChange){
    const input=el('input');input.required=true;input.maxLength=160;input.value=value;input.disabled=!allowed();
    input.placeholder='예: 확인 완료 상태 ID';
    const data=el('datalist');data.id='market-state-options-'+crypto.randomUUID();
    for(const state of links.states(propId)){const candidate=el('option');candidate.value=state;data.append(candidate);}
    input.setAttribute('list',data.id);
    input.addEventListener('input',()=>{onChange(input.value.trim());check();});
    const wrap=field(label,input);wrap.append(data);return wrap;
   }
   function resetButtonState(){
    const output=buttonStateOutput(links.linkedButton(row.unlock.propId,row.unlock.buttonIndex));
    if(output)row.unlock.buttonState=output;else delete row.unlock.buttonState;
   }
   function draw(){
    body.replaceChildren();
    const requirements=el('fieldset');requirements.append(el('legend','필수 프랍 상태'));
    requirements.append(el('p','모든 연결이 완료되어야 구매가 열려요. 어떤 퍼즐이 그 상태를 만들었는지는 보지 않아요.','meta'));
    for(const [i,r] of row.requires.entries()){
     const item=el('div');item.dataset.marketRequirement=String(i);item.dataset.marketBridgeField='requirement:'+r.propId;
     item.append(select('확인할 프랍',links.props,r.propId,requirementSlots.get(r)>=0?null:id=>{r.propId=id;r.state='';draw();}),
      stateInput('필요한 프랍 상태',r.propId,r.state,state=>{r.state=state;}));
     const del=button('조건 제거',()=>{row.requires.splice(i,1);draw();});del.disabled=!allowed();item.append(del);requirements.append(item);
    }
    const add=button('필수 프랍 연결',()=>{
     const [id]=links.props.find(([x])=>!row.requires.some(r=>r.propId===x))??[];
     if(id){row.requires.push({propId:id,state:''});draw();}
    });
    add.disabled=!allowed()||row.requires.length>=links.props.length;add.dataset.marketBridgeField='requirements-add';requirements.append(add);
    const purchase=el('fieldset');purchase.dataset.marketBridgeField='purchase';purchase.append(el('legend','구매 연결'));
    purchase.append(select('구매 대상 프랍',links.props,row.unlock.propId,slotFor(originalBuyer)>=0?null:id=>{
     row.unlock.propId=id;row.unlock.buttonIndex=Number(links.indices(id)[0]?.[0]??0);row.complete={propId:id,state:''};resetButtonState();draw();
    }),select('필수 구매 버튼 인덱스',links.indices(row.unlock.propId),String(row.unlock.buttonIndex),slotFor(originalBuyer)>=0?null:index=>{
     row.unlock.buttonIndex=Number(index);resetButtonState();draw();
    }));
    const output=buttonStateOutput(links.linkedButton(row.unlock.propId,row.unlock.buttonIndex));
    if(output){
     const choices=[[output,output]];
     if(row.unlock.buttonState&&row.unlock.buttonState!==output)choices.unshift([row.unlock.buttonState,row.unlock.buttonState+' · 연결 확인 필요']);
     purchase.append(select('구매를 요청할 버튼 상태',choices,row.unlock.buttonState??'',value=>{row.unlock.buttonState=value;check();}));
    }
    if(!links.indices(row.unlock.propId).length)purchase.append(el('p','이 프랍의 상세 버튼에 고정 인덱스와 상태 출력을 먼저 설정하세요.','meta'));
    if(row.unlock.buttonState&&graph.independentPuzzleScenes?.find(scope=>scope.actionId===p.id)?.reactions?.some(r=>r.trigger.type==='prop-button'))
     purchase.append(el('p','저장 후 기존 버튼 누름 반응도 버튼 상태 연결로 바꿔 주세요. 두 방식을 섞으면 플레이할 수 없어요.','scene-editor-warning'));
    const price=el('input');price.type='number';price.min='0';price.max='999999';price.step='1';price.required=true;
    price.value=row.transaction.price;price.disabled=!allowed();
    price.addEventListener('input',()=>{row.transaction.price=price.valueAsNumber;check();});
    purchase.append(field('구매 가격',price));
    if(!links.controlled)purchase.append(stateInput('구매 버튼을 누르면 바꿀 프랍 상태',row.unlock.propId,row.transaction.offerState,state=>{row.transaction.offerState=state;}));
    const preview=el('input');preview.type='checkbox';preview.checked=row.unlock.allowPreview;preview.disabled=!allowed();
    preview.addEventListener('change',()=>{row.unlock.allowPreview=preview.checked;});
    if(!row.unlock.buttonState)purchase.append(field('조건 전 눌러보기 허용 (구매는 잠김)',preview));
    purchase.append(el('p','구매가 열리면: '+(byId.get(links.controlled?links.next?.id:row.unlock.nextStateId)?.title??'씬 전이에서 구매 가능 신호 연결 필요'),'meta'));
    const complete=el('fieldset');complete.dataset.marketBridgeField='completion';complete.append(el('legend','씬 완료 신호'));
    complete.append(stateInput('구매 완료로 읽을 프랍 상태',row.complete.propId,row.complete.state,state=>{row.complete.state=state;}),
     el('p','완료 후: '+(byId.get(p.returnStateId)?.title??p.returnStateId),'meta'));
    const previewRoles=el('fieldset');previewRoles.append(el('legend','장터 프랍 슬롯'));
    previewRoles.append(el('p','각 자리에 배치된 프랍만 연결하세요. 사기 반응과 확인 조건은 해당 역할을 따라가요.','meta'));
    let compare=0;
    for(const [i,role] of roles.entries()){
     const reaction=(p.reactions??[]).find(r=>r.id===role.reactionId);
     const wrap=el('div');wrap.dataset.marketPreviewRole=role.reactionId;
     const name=reaction?links.previewLabel(reaction):byId.get(role.reactionId)?.title??role.reactionId;
     const choices=links.props.filter(([id])=>links.indices(id).some(([n])=>Number(n)===role.buttonIndex));
     const slot=originalRoles[i].propId===originalBuyer?'구매 대상':'비교용 천 '+String.fromCharCode(65+compare++);
     wrap.append(select(slot,choices,role.propId,id=>bindSlot(i,id)),el('p','구매 전 반응: '+name+' · 버튼 #'+role.buttonIndex,'meta'));
     previewRoles.append(wrap);
    }
    if(!roles.length)previewRoles.append(el('p','이 장터에 미리 정의된 구매 전 반응 역할이 없어요.','meta'));
    if(!Array.isArray(graph.independentPuzzleScenes?.find(scope=>scope.actionId===p.id)?.reactions))body.append(previewRoles);
    body.append(requirements,purchase,complete);check();
   }
   dialog.append(el('h2','장터 연결 편집'),button('닫기',()=>dialog.close()),body,apply);
   dialog.addEventListener('close',()=>dialog.remove(),{once:true,signal});
   signal.addEventListener('abort',()=>dialog.remove(),{once:true});
   draw();shell.append(dialog);dialog.showModal();
   if(focus){
    const section=[...body.querySelectorAll('[data-market-bridge-field]')].find(node=>node.dataset.marketBridgeField===focus);
    (section?.matches('button')?section:section?.querySelector('select:enabled,input:enabled'))?.focus();
    section?.scrollIntoView?.({block:'nearest'});
   }
  }
  for(const action of graph.playback?.actions??[]){
   if(action.type!=='memory')continue;
   const p=action.params,state=byId.get(action.stateId);
   const isMarket=(p.graphControl===true||(p.scenes?.length??0)>1)&&(p.props?.length??0)>0;
   if(!isMarket||!p.stateBridge){
    const title=puzzleFrame(p.id,byId.get(p.entryStateId)?.title??p.id,marketDefaults,p.inspection,
     [p.triggerProp,...(p.props??[]).map(r=>r.id)],plan=>{p.inspection=plan;},{market:p});
    if(state)resourceEdge('scene-cinematic-edge',{'data-puzzle-from':state.id,'aria-label':state.title+' → 기억 퍼즐'},{binding:action,target:title});
   }
   if(!isMarket)continue;
   const panel=puzzleFrames.get(p.id),links=marketLinks(p),current=p.stateBridge??links.defaults,names=new Map(links.props);
   const createLink=(kind,id,label,focus)=>puzzleItem(p.id,kind,id,label,()=>editMarketBridge(p,focus));
   const frame=panel?createLink('purchase','market-purchase','장터 구매 입력','purchase'):el('section',undefined,'scene-puzzle-frame');
   frame.dataset.marketBridge=p.id;
   const title=panel?frame:frameHeader(frame,'puzzle:market-bridge:'+p.id,'puzzle','상위 퍼즐 · 장터');
   if(!panel){
    const edit=button('장터 연결 편집',()=>editMarketBridge(p));edit.disabled=!allowed();
    frame.append(el('p','개별 프랍의 상태를 받아 구매를 열고, 완료를 씬에 알려요.','meta'),edit);
    if(!p.stateBridge)frame.append(el('p','기존 장터 연결 · 전환 전','meta'));
   }
   const summary=el('ul'),requirementRows=new Map();
   for(const r of current.requires){
    const name=names.get(r.propId)??r.propId;
    const item=panel?createLink('requirement',r.propId,'확인 조건 · '+name,'requirement:'+r.propId):el('li',name+' → '+r.state);
    if(panel)item.append(el('small',r.state,'meta'));else summary.append(item);
    item.dataset.marketRequirementProp=r.propId;item.dataset.marketRequirementState=r.state;
    requirementRows.set(r.propId,item);
   }
   if(panel&&current.requires.length<links.props.length)
    createLink('requirement','market-add-required','필수 프랍 연결 추가','requirements-add');
   if(current.unlock.propId){
    const purchaseText=(names.get(current.unlock.propId)??current.unlock.propId)+' #'+current.unlock.buttonIndex+
     (current.unlock.buttonState?' → '+current.unlock.buttonState:'');
    if(panel)frame.append(el('small',purchaseText,'meta'));else summary.append(el('li','구매: '+purchaseText));
    const output=buttonStateOutput(links.linkedButton(current.unlock.propId,current.unlock.buttonIndex));
    if(!links.linkedButton(current.unlock.propId,current.unlock.buttonIndex)||(output??null)!==(current.unlock.buttonState??null)){
     const warning=el(panel?'small':'li','구매 버튼 또는 상태 연결을 확인해 주세요.','scene-editor-warning');
     (panel?frame:summary).append(warning);
    }
   }
   const returnLabel=byId.get(p.returnStateId)?.title??'복귀',completion=panel?createLink('completion','market-complete','장터 완료 출력','completion'):title;
   if(panel)completion.append(el('small',current.complete.state+' → '+returnLabel,'meta'));
   else{
    if(current.complete.state)summary.append(el('li','씬 완료: '+current.complete.state));
    frame.append(summary);
   }
   if(state)resourceEdge('scene-cinematic-edge',{'data-market-from':state.id,'aria-label':state.title+' → 장터 상위 퍼즐'},{binding:action,target:title});
   if(links.controlled)for(const e of graph.transitions){
    if(e.trigger?.type!=='puzzle-signal'||e.trigger.puzzleId!==p.id)continue;
    const node=cardsForState(e.from);
    const label=describeSceneTransition(e,transitionResources).label+' → '+(byId.get(e.from)?.title??e.from);
    if(node)for(const source of e.trigger.signal==='purchase-open'&&panel&&requirementRows.size?[...requirementRows.values()]:
     [e.trigger.signal==='purchase-complete'?completion:title]){
     resourceEdge('scene-cinematic-edge',{'data-market-signal-source':e.trigger.signal,'aria-label':label},{source,target:node});
    }
   }
   const returnState=cardsForState(p.returnStateId);
   if(returnState)resourceEdge('scene-end-prop-edge',{'data-market-return':p.returnStateId,'aria-label':'장터 완료 → '+returnLabel},
    {source:completion,target:returnState,...(panel?{dependency:'market-input'}:{})});
   const knownStateProducers=new Map(),buttonControls=[];
   const producerKey=(propId,state)=>JSON.stringify([propId,state]);
   for(const child of p.props){
    const prop=graph.mapObjects.props.find(r=>r.id===child.id);
    if(!prop)continue;
    const childDefaults={...marketDefaults,focused:(child.puzzles??[]).some(x=>x.type==='rub')?['rub']:[]};
    const inherited=p.inspection&&p.inspection.schemaVersion===inspectionSchema&&!childDefaults.focused.length?
     {...p.inspection,focused:null}:p.inspection;
    const label=prop.title,optionsForChild={market:p,prop,child:true,allowRub:childDefaults.focused.length>0};
    const saveChild=plan=>{
     // Only the owner's button may be targeted by a per-child rule.
     if(!child.inspection&&plan.buttons)for(const b of plan.buttons)if(b.dimEvents)
      b.dimEvents=b.dimEvents.filter(rule=>rule.targetPropId===child.id);
     child.inspection=plan;
    };
    const src=propFrames.get(prop.id)?.firstElementChild;
    const inspectTitle=puzzleFrame('market-child:'+child.id,label+' · 이미지 클릭 퍼즐',
     childDefaults,child.inspection??inherited,[],saveChild,{...optionsForChild,view:'focus'});
    const openButton=(buttonId=null)=>editPuzzleStages(label,childDefaults,child.inspection??inherited,saveChild,{...optionsForChild,view:'buttons',buttonId});
    const editButtons=button('버튼 퍼즐 편집',()=>openButton());editButtons.disabled=!allowed();
    let buttons=null,buttonTitle=null;
    if(panel)inspectTitle.parentElement.append(editButtons);
    else{
     buttons=el('section',undefined,'scene-puzzle-frame');buttons.dataset.marketButtonFrame=child.id;
     buttonTitle=frameHeader(buttons,'puzzle:market-buttons:'+child.id,'puzzle','버튼 퍼즐 · '+label);
     buttons.append(editButtons);
    }
    const effective=child.inspection?.buttons??p.inspection?.buttons??builtInButtons(legacySteps(child.inspection??p.inspection??childDefaults,'detail'));
    const list=buttons?el('ul'):null;
    const stateTransitions=links.controlled?graph.transitions.filter(e=>
     puzzleOwners.get(e.from)?.id===p.id&&e.trigger?.type==='prop-state'&&e.trigger.propId===child.id):[];
    const stateDependencies=(source,stateValue,producer)=>{
     knownStateProducers.set(producerKey(child.id,stateValue),source);
     for(const {group,reaction,card} of reactionCards.values())if(group.id===p.id&&
       reaction.trigger.type==='prop-state'&&reaction.trigger.propId===child.id&&reaction.trigger.state===stateValue)
      resourceEdge('scene-prop-art-edge',{'data-puzzle-reaction-prop':reaction.id,'aria-label':label+' '+stateValue+' → '+reaction.title},
       {source,target:card,dependency:'market-input'});
     for(const e of stateTransitions.filter(e=>e.trigger.state===stateValue)){
      const node=world.querySelector('[data-state-id="'+e.from+'"]');
      if(node)resourceEdge('scene-prop-art-edge',{'data-market-property-source':child.id,'data-market-property-state':stateValue,
       'data-market-property-producer':producer,'data-market-property-from':e.from,'data-market-property-to':e.to,
       'aria-label':label+' · '+producer+' · '+stateValue+' → '+(byId.get(e.from)?.title??e.from)},
       {source,target:node,dependency:'market-input'});
     }
    };
    const rubNode=inspectTitle.parentElement.querySelector('[data-puzzle-stage="focused"] [data-puzzle-action="rubbing"]');
    if(rubNode){
     const steps=new Map((child.puzzles??[]).map(x=>[x.id,x]));
     for(const step of steps.values())if(step.type==='rub'){
      const successor=steps.get(step.nextPuzzle);
      if(successor?.onEnterPropState)stateDependencies(rubNode,successor.onEnterPropState,'비비기');
     }
    }
    for(const b of effective){
     const buttonLabel=(b.index?'#'+b.index+' ':'')+b.label;
     const item=panel?puzzleItem(p.id,'button',prop.id+'#'+(b.index??b.id),buttonLabel,()=>openButton(b.id)):el('li',buttonLabel);
     item.dataset.marketButtonIndex=String(b.index??'');
     item.dataset.marketButtonProp=prop.id;
     if(panel){
      item.append(el('small',label,'meta'));
      if(src)resourceEdge('scene-prop-art-edge',{'data-market-child-buttons':child.id,'data-market-child-button-index':String(b.index??''),
       'aria-label':label+' → '+buttonLabel},{source:src,target:item,dependency:'market-input'});
     }
     if(b.action.type==='set-prop-state'&&b.action.stateId)
      stateDependencies(item,b.action.stateId,'버튼 #'+(b.index??b.label));
     const output=buttonStateOutput(b);
     if(current.unlock.buttonState&&(['market-buy','market-put-down'].includes(b.action.type)||b.escape&&b.action.type!=='close-detail')){
      item.dataset.broken='true';
      item.append(el('small',b.escape&&b.action.type!=='close-detail'?'Esc는 상세 닫기에만 연결해 주세요.':'이전 장터 동작을 교체해 주세요.','scene-editor-warning'));
     }
     for(const rule of b.dimEvents??[])if(rule.targetPropId===prop.id&&rule.targetIndex===b.index)
      buttonControls.push({rule,target:item,label:label+' #'+b.index});
     if(output){
      item.dataset.marketButtonOutput=output;
      item.append(el('small',' · '+b.initialState+' → '+output,'meta'));
     }
     if(current.unlock.propId===prop.id&&current.unlock.buttonIndex===b.index&&
        (current.unlock.buttonState?output===current.unlock.buttonState:b.action.type==='market-buy'))
      resourceEdge('scene-end-prop-edge',{'data-market-purchase-index':String(b.index),'data-market-purchase-prop':prop.id,
       ...(output?{'data-market-purchase-button-state':output}:{}),
       'aria-label':label+' #'+b.index+(output?' '+output:'')+' → 장터 구매'}, {source:item,target:title});
     for(const {group,reaction,card} of reactionCards.values()){
      const t=reaction.trigger;
      if(group.id!==p.id||t.propId!==prop.id||t.buttonIndex!==b.index)continue;
      const isState=t.type==='prop-button-state'&&output===t.state;
      if(!isState&&!(t.type==='prop-button'&&b.action.type==='market-buy'))continue;
      resourceEdge('scene-prop-art-edge',{'data-puzzle-reaction-button':reaction.id,...(isState?{'data-puzzle-reaction-button-state':t.state}:{}),
       'aria-label':label+' #'+b.index+(isState?' '+t.state:'')+' → '+reaction.title},
       {source:item,target:card,dependency:'market-input'});
     }
     if(links.controlled)for(const role of current.previewRoles??[]){
      if(role.propId!==prop.id||role.buttonIndex!==b.index||b.action.type!=='market-buy')continue;
      for(const e of graph.transitions){
       if(e.trigger?.type!=='prop-button'||e.trigger.slotId!==role.reactionId||puzzleOwners.get(e.from)?.id!==p.id)continue;
       const node=world.querySelector('[data-state-id="'+e.to+'"]');
       if(node)resourceEdge('scene-prop-art-edge',{'data-market-button-source':role.reactionId,'data-market-button-prop':prop.id,
        'data-market-button-from':e.from,'data-market-button-to':e.to,
        'aria-label':label+' #'+b.index+' 버튼 → '+(byId.get(e.to)?.title??e.to)},{source:item,target:node,dependency:'market-input'});
      }
     }
     for(const role of links.controlled?[]:(current.previewRoles??links.legacyRoles)){
      if(role.propId!==prop.id||role.buttonIndex!==b.index||b.action.type!=='market-buy'||!current.unlock.allowPreview)continue;
      const r=(p.reactions??[]).find(x=>x.id===role.reactionId);
      if(!r)continue;
      const target=world.querySelector('[data-state-id="'+r.dialogueStateId+'"]')??world.querySelector('[data-state-id="'+r.id+'"]')??title;
      resourceEdge('scene-cinematic-edge',{'data-market-preview-role-edge':r.id,'stroke-dasharray':'5 4',
       'aria-label':label+' #'+b.index+' → '+links.previewLabel(r)},{source:item,target});
     }
     if(list)list.append(item);
    }
    if(list){
     if(!effective.length)list.append(el('li','설정된 버튼 없음'));
     buttons.append(list);
    }
    if(src){
     resourceEdge('scene-prop-art-edge',{'data-market-child':child.id,'aria-label':label+' → 이미지 클릭 퍼즐'},{source:src,target:inspectTitle,dependency:'market-input'});
     if(buttonTitle)resourceEdge('scene-prop-art-edge',{'data-market-child-buttons':child.id,'aria-label':label+' → 버튼 퍼즐'},{source:src,target:buttonTitle,dependency:'market-input'});
     const requirement=requirementRows.get(child.id);
     if(requirement)
      resourceEdge('scene-cinematic-edge',{'data-market-required-prop':child.id,'data-market-required-state':requirement.dataset.marketRequirementState,
       'aria-label':label+' · '+requirement.dataset.marketRequirementState+' → 장터 조건'},
       {source:src,target:requirement,dependency:'market-input'});
    }
   }
   if(current.unlock.buttonState)for(const {rule,target,label} of buttonControls){
    const from=rule.when.type==='scene-state-entered'?cardsForState(rule.when.stateId):
     knownStateProducers.get(producerKey(rule.when.propId,rule.when.stateId));
    const caption=(rule.when.type==='scene-state-entered'?(byId.get(rule.when.stateId)?.title??rule.when.stateId):rule.when.stateId)+
     ' → '+label+' '+(rule.dimmed?'비활성화':'비활성화 해제');
    if(from)resourceEdge('scene-cinematic-edge',{'data-market-button-dim':rule.dimmed?'dim':'undim',
     'data-market-button-dim-target':rule.targetPropId+'#'+rule.targetIndex,'data-market-button-dim-source':rule.when.stateId,'aria-label':caption},
     {source:from,target,dependency:'market-input'});
    else target.append(el('small',caption+' · 상태를 내보내는 연결 확인 필요','scene-editor-warning'));
   }
  }
  for(const prop of graph.mapObjects.props){
   const recipe=recipes.get(prop.id);
   const edges=recipe?.stateMachine?.transitions??[];
   const stages={detail:[],focused:[],afterClose:[]};
   if(recipe?.dig)stages.focused.push('excavate');
   if(edges.some(e=>e.trigger?.type==='hold-f'))stages.focused.push('draw-strokes');
   if(edges.some(e=>e.trigger?.type==='confirm'))stages.focused.push('confirm-ritual');
   if(edges.some(e=>e.trigger?.type==='soul-erasure-completed'))stages.focused.push('erase-spirit');
   if(stages.focused.length)stages.detail.push('focus-image');
   if(prop.endSceneOn?.when==='close'||graph.mapObjects.events.some(e=>e.sourceId===prop.id&&e.when==='close'))stages.afterClose.push('inspection-closed');
   if(edges.some(e=>e.trigger?.type==='confirm'))stages.afterClose.push('confirm');
   const canAddRub=prop.behavior==='inspect'&&prop.endSceneOn?.when!=='interact'&&
    !graph.mapObjects.events.some(e=>e.sourceId===prop.id&&e.when==='interact');
   const newInspect=!recipe&&canAddRub,settings={generic:canAddRub,newInspect,prop,recipe};
   const commit=recipe||newInspect?(plan,size)=>{
    if(recipe){recipe.inspectionPuzzles=plan;return;}
    if(!rubbingIn(plan)&&!plan.buttons?.length)return;
    graph.playback??={schemaVersion:'ngs.scene-playback.v1',actions:[],propRecipes:[],audioCues:[]};
    graph.playback.propRecipes.push({propId:prop.id,type:'inspect',params:{size:{...size},
     collision:prop.collisionDisabled?{type:'none'}:{type:'ellipse',bounds:{x:.18,y:.72,width:.64,height:.26}},
     inspectionPuzzles:plan}});
   }:null;
   if(stages.focused.length||stages.afterClose.length||recipe?.inspectionPuzzles)
    puzzleFrame(prop.id,prop.title,stages,recipe?.inspectionPuzzles,[prop.id],commit,settings);
   else if(canAddRub){
    const add=button('퍼즐 추가',()=>editPuzzleStages(prop.title,stages,null,commit,settings));
    add.disabled=!allowed();propFrames.get(prop.id)?.append(add);
   }
  }
  // The binding array is updated when a group is edited; it does not define canvas order.
  const cinematicsByState=new Map(graph.cinematicBindings.map(group=>[group.stateId,group]));
  for(const state of mainStates.flatMap(main=>[main,...childrenOf(main.id)])){
   const group=cinematicsByState.get(state.id);if(!group)continue;
   const frame=el('section',undefined,'scene-cinematic-frame');
   frame.dataset.cinematicGroup=state.id;
   const heading=frameHeader(frame,'cinematic:'+state.id,'cinematic','시네마틱 · '+state.title);
   const edit=button('묶음 편집 · '+group.cuts.length+'컷',()=>editCinematic(state));
   frame.append(edit);
   const cuts=el('ol',undefined,'scene-cinematic-frame-cuts');
   cuts.setAttribute('aria-label','시네마틱 컷 재생 순서');
   group.cuts.forEach((cut,i)=>{
    const row=el('li',undefined,'scene-cinematic-frame-cut');row.dataset.directionId=cut.directionId;
    row.append(el('strong','컷 '+(i+1)),el('span',cut.durationMs/1000+'초','meta'));
    cuts.append(row);
   });
   frame.append(cuts);
   resourceEdge('scene-cinematic-edge',{'data-cinematic-from':state.id,'aria-label':state.title+' → 시네마틱 묶음'}, {binding:group,target:heading});
  }
  for(const actorFrame of graph.playerActorFrames){
   const {id,title:name,actorId}=actorFrame, key=playerFrameKey(id);
   const frame=el('section',undefined,'scene-player-actor-frame');
   frame.dataset.playerActorFrame=id;
   frame.dataset.actorId=actorId??'';
   const grip=frameHeader(frame,key,'actor','플레이 액터');
   frame.setAttribute('aria-label','플레이 액터 프레임 · '+name);
   const label=el('input');label.value=name;label.maxLength=100;label.disabled=!allowed();
   label.setAttribute('aria-label','프레임 이름');
   label.addEventListener('change',()=>{
    const next=label.value.replace(/[\x00-\x1f\x7f]/gu,' ').trim();
    if(!allowed()||!next){label.value=actorFrame.title;return;}
    if(next===actorFrame.title)return;
    actorFrame.title=next;setDirty();paint();
    world.querySelector('[data-resource-frame="'+key+'"] input')?.focus({preventScroll:true});
   },{signal});
   const select=playerActorPicker({id:actorId,label:'Actor 제작에서 플레이 액터 선택',emptyLabel:'액터 연결 안 함',
    change:value=>{
     actorFrame.actorId=value||null;setDirty();paint();
     world.querySelector('[data-resource-frame="'+key+'"] select')?.focus({preventScroll:true});
    }});
   const ownDefault=graph.defaultPlayerActorFrameId===id;
   const users=graph.states.filter(state=>state.playerActorFrameId===id);
   const used=ownDefault||users.length>0;
   const message=playerActorCatalogState==='loading'?'Actor 제작 목록을 읽는 중이에요.':
    playerActorCatalogState==='error'?'Actor 제작 목록을 읽지 못했어요. 기존 연결은 유지돼요.':
    actorId&&!findPlayerActor(actorId)?'연결된 액터가 목록에 없어요. Actor 제작에서 확인해 주세요.':
    used&&!actorId?'사용 중인 프레임에는 재생본을 만들기 전에 액터를 연결해 주세요.':null;
   frame.append(field('프레임 이름',label),field('Actor 제작',select),
    el('p',[ownDefault?'조립 기본':null,...users.map(state=>state.title)].filter(Boolean).join(' · ')||'참조하는 씬 상태 없음','scene-player-actor-scope'));
   if(message)frame.append(el('p',message,'meta'));
   if(playerActorCatalogState!=='loading')frame.append(button('Actor 목록 새로고침',()=>void readPlayerActors(true)));
   const remove=button('프레임 삭제',()=>{
    if(!allowed()||frameInUse(id))return;
    graph.playerActorFrames=graph.playerActorFrames.filter(f=>f.id!==id);
    positions.delete(key);retainPositions();setDirty();paint();addActorFrame.focus({preventScroll:true});
   });
   remove.disabled=!allowed()||used;
   if(used)remove.title='씬 연결을 먼저 해제해 주세요.';
   frame.append(remove);
   if(ownDefault){
    const start=byId.get(graph.initialStateId);
    const from=start&&world.querySelector('[data-state-id="'+(start.entryStateId??start.id)+'"]');
    if(from)resourceEdge('scene-actor-edge',{'data-default-player-arrow':id,'aria-label':'시작 상태 → '+name},{source:from,target:grip,dependency:'player-actor-reference'});
   }
   for(const state of users){
    const from=world.querySelector('[data-state-id="'+state.id+'"]');
    if(from)resourceEdge('scene-actor-edge',{'data-state-player-arrow':state.id,'aria-label':state.title+' → '+name},{source:from,target:grip,dependency:'player-actor-reference'});
   }
  }
  for(const row of graph.worldActorFrames){
   const key=worldActorFrameKey(row.id),frame=el('section',undefined,'scene-player-actor-frame scene-world-actor-frame');
   frame.dataset.worldActorFrame=row.id;
   const grip=frameHeader(frame,key,'actor','비조작 액터 · '+row.title);
   const name=el('input');name.value=row.title;name.maxLength=100;name.disabled=!allowed();
   name.setAttribute('aria-label','비조작 액터 이름');
   name.addEventListener('change',()=>{
    const next=name.value.replace(/[\x00-\x1f\x7f]/gu,' ').trim();
    if(!allowed()||!next){name.value=row.title;return;}
    row.title=next;setDirty();paint();
   },{signal});
   const actor=playerActorPicker({id:row.actorId,label:'Actor 제작에서 비조작 액터 선택',
    emptyLabel:'액터 연결 안 함',change:value=>{row.actorId=value||null;setDirty();paint();}});
   const map=row.placement&&logical.get(row.placement.mapId),
    scope=row.placement?.memoryId&&(graph.independentPuzzleScenes??[]).find(p=>p.actionId===row.placement.memoryId);
   const description=row.placement
    ?(map?.backgroundTitle??'저장한 맵을 확인해 주세요')+' · '+row.placement.x+', '+row.placement.y+(scope?' · '+scope.title:row.placement.memoryId?' · 연결된 퍼즐 씬을 확인해 주세요':'')
    :'맵에 배치되지 않았어요.';
   const edit=button('맵에 배치',()=>editWorldActorPlacement(row));edit.disabled=!allowed()||!graph.maps?.length;
   const remove=button('프레임 삭제',()=>{
    if(!allowed())return;
    graph.worldActorFrames=graph.worldActorFrames.filter(x=>x.id!==row.id);
    positions.delete(key);retainPositions();setDirty();paint();
   });remove.disabled=!allowed();
   frame.append(field('프레임 이름',name),field('Actor 제작',actor),el('p',description,'meta'),edit,remove);
   if(row.placement&&(!row.actorId||row.actorId&&playerActorCatalogState==='ready'&&!findPlayerActor(row.actorId)))
    frame.append(el('p','플레이에 표시하려면 Actor 제작에서 액터를 연결해 주세요.','meta'));
   const from=map&&backgrounds.get(row.placement.mapId)?.frame.querySelector('.scene-resource-grip');
   if(from)resourceEdge('scene-actor-edge',{'data-world-actor-map':row.id,'aria-label':description+' → '+row.title},
    {source:from,target:grip,dependency:'world-actor-reference'});
   const puzzle=scope&&puzzleFrames.get(scope.actionId)?.frame;
   if(puzzle)resourceEdge('scene-actor-edge',{'data-world-actor-memory':row.id,'aria-label':scope.title+' → '+row.title},
    {source:puzzle,target:grip,dependency:'world-actor-reference'});
  }
  drawMechanicsFrames();
  const actorHeaders=new Map(),actorElements=el('div');
  const presentationBindings=[...graph.dialogueBindings,...(graph.mechanicsScenes??[]).flatMap(scope=>scope.dialogueBindings),...[...reactionCards.values()].map(({reaction,group})=>({
   id:'reaction-dialogue:'+group.id+':'+reaction.id,stateId:reaction.stateId,...reaction.dialogue,reactionKey:group.id+'|'+reaction.id
  }))];
  if(presentationBindings.length||graph.actorBindings.length)renderActorFrames(actorElements,presentationBindings);
  const dialogueFrames=new Map();
  for(const actor of [...actorElements.querySelectorAll('[data-dialogue-speaker]')]){
   const speaker=actor.dataset.dialogueSpeaker;
   actor.firstElementChild.remove();
   const header=frameHeader(actor,'actor:'+speaker,'actor','액터 · '+speaker);
   actorHeaders.set(speaker,header);
  }
  for(const binding of presentationBindings){
   const reactionLink=reactionCards.get(binding.reactionKey);
   const mechanic=mechanicsStates.get(binding.stateId);
   const state=binding.reactionKey?reactionLink?.reaction:byId.get(binding.stateId)??mechanic?.state;if(!state)continue;
   // Keep state playback order and exact source pins intact; only split the canvas presentation.
   const segments=[];
   for(const ref of binding.lines){
    const key=sceneDialogueDocKey(ref);
    if(segments.at(-1)?.key!==key)segments.push({key,refs:[]});
    segments.at(-1).refs.push(ref);
   }
   const linkedSpeakers=new Set();
   segments.forEach(({refs},index)=>{
    const ref=refs[0],source=sourceFor(ref),documentId=ref.dialogueId;
    const frameId=documentId;
    let frame=dialogueFrames.get(frameId);
    if(!frame){
     const known=source??dialogueDocs.find(row=>row.id===documentId);
     frame=el('section',undefined,'scene-dialogue-area');
     frame.dataset.dialogueDocument=documentId;
     const label=known?.title??'대사 원본 확인 필요 · '+documentId.slice(-8);
     frameHeader(frame,'dialogue:'+frameId,'dialogue',label).title=label;
     dialogueFrames.set(frameId,frame);
    }
    const group=el('section',undefined,'scene-dialogue-group');
    const groupId=index?binding.id+':'+(index+1):binding.id;
    group.dataset.dialogueGroupId=groupId;
    const header=button(state.title,()=>reactionLink?editPuzzleReaction(reactionLink.group,reactionLink.reaction):mechanic?editMechanics(mechanic.scope.id,'dialogue:'+binding.id):choose(binding.stateId));
    header.classList.add('scene-dialogue-group-head');
    const mode=binding.presentation==='portrait'?'포트레이트':'빌보드 독백';
    header.prepend(el('small',mode+' · 리비전 '+ref.revision+(segments.length>1?' · 구간 '+(index+1):'')));
    const lines=refs.map(line=>displaySceneDialogueLine(source,line));
    group.append(header,dialogueSequence(lines.map((line,i)=>({ordinal:i+1,line:line?{...line,speaker:'원본 '+line.ordinal+'번 · '+line.speaker}:null}))));
    frame.append(group);
    resourceEdge('scene-dialogue-edge',{'data-dialogue-from':state.id,'data-dialogue-to':groupId,'aria-label':state.title+' 대사 묶음 연결'},
     {...(reactionLink?{source:reactionLink.card}:mechanic?{source:mechanicsCards.get(state.id)}:{binding}),target:header,dependency:'dialogue-reference'});
    for(const speaker of new Set(lines.flatMap(l=>l?[l.speaker]:[]))){
     const target=actorHeaders.get(speaker),speakerKey=JSON.stringify([documentId,speaker]);
     if(target&&!linkedSpeakers.has(speakerKey)){
      linkedSpeakers.add(speakerKey);
      resourceEdge('scene-actor-edge',{'data-actor-from':groupId,'data-actor-to':speaker,'aria-label':state.title+' → '+speaker+' 액터'},{source:header,target});
     }
    }
   });
  }
  layoutWorld();
  if(doc.defaultView.ResizeObserver&&(resourceFrames.length||puzzleFrames.size)){
   sizeObserver=new doc.defaultView.ResizeObserver(()=>layoutWorld());
   for(const {frame} of resourceFrames)sizeObserver.observe(frame);
   for(const {items} of puzzleFrames.values())for(const {node} of items)sizeObserver.observe(node);
  }
  function boundedDelta(value,coordinates){
   const limit=sceneCanvasCoordinateLimit;
   return Math.min(limit-Math.max(...coordinates),Math.max(-limit-Math.min(...coordinates),Math.round(value)));
  }
  function startDrag(event,s,handle){
   if(!allowed())return;
   const x=s.x,y=s.y;
   const stationary=s.parentId?[]:childrenOf(s.id).filter(child=>puzzleOwners.has(child.id)).map(child=>[child,child.x,child.y]);
   const group=puzzleOwners.get(s.id),anchor=group?puzzleStateBounds(group):null;
   const items=group?puzzleFrames.get(group.id).items.map(({node,key})=>[key,node.offsetLeft,node.offsetTop]):[];
   // Keep unrelated panels in place while the scene geometry grows.
   let fixedResources=false;
   trackCanvasDrag(event,handle,(dx,dy)=>{
    if(!fixedResources){
     for(const {key,frame} of resourceFrames)if(!positions.has(key))positions.set(key,{x:frame.offsetLeft,y:frame.offsetTop});
     fixedResources=true;
    }
    // State coordinates remain relative to their owning main state in JSON.
    // Compensate only independent puzzle-scene members when the main frame moves.
    const tx=boundedDelta(dx,[x,...stationary.map(([,cx])=>-cx)]);
    const ty=boundedDelta(dy,[y,...stationary.map(([, ,cy])=>-cy)]);
    s.x=x+tx;s.y=y+ty;
    for(const [child,cx,cy] of stationary){child.x=cx-tx;child.y=cy-ty;}
    if(anchor){
     const next=puzzleStateBounds(group);
     for(const [key,px,py] of items)positions.set(key,{x:Math.max(8,px+anchor.left-next.left),y:Math.max(54,py+anchor.top-next.top)});
    }
    layoutWorld();
   },()=>{retainPositions();setDirty();choose(s.id);});
  }
  function trackCanvasDrag(event,handle,apply,finish){
   if(event.button!==0)return;
   event.stopPropagation();
   const win=doc.defaultView,pid=event.pointerId,zoom=camera.zoom,captureTarget=event.target;
   const startX=event.clientX,startY=event.clientY;
   const endEvents=['pointerup','pointercancel','lostpointercapture'];
   let clientX=startX,clientY=startY,panX=0,panY=0,moved=false,raf=null,lastTick=0;
   try{captureTarget.setPointerCapture(pid);}catch{}
   function update(){apply((clientX-startX-panX)/zoom,(clientY-startY-panY)/zoom);}
   function edgePan(now){
    const r=canvas.getBoundingClientRect(),margin=36;
    const speed=(v,min,max)=>v<min+margin?Math.min(1,(min+margin-v)/margin):v>max-margin?-Math.min(1,(v-max+margin)/margin):0;
    const dt=lastTick?Math.min(32,now-lastTick):16;
    lastTick=now;
    const dx=speed(clientX,r.left,r.right)*.9*dt,dy=speed(clientY,r.top,r.bottom)*.9*dt;
    if(dx||dy){panX+=dx;panY+=dy;camera.panBy(dx,dy);update();}
    raf=win.requestAnimationFrame(edgePan);
   }
   function move(e){
    if(e.pointerId!==pid)return;
    clientX=e.clientX;clientY=e.clientY;
    if(!moved&&Math.hypot(clientX-startX,clientY-startY)/zoom<4)return;
    moved=true;handle.classList.add('scene-editor-frame-dragging');update();
    if(raf===null&&e.isTrusted)raf=win.requestAnimationFrame(edgePan);
   }
   function stop(e){
    if(e.type!=='blur'&&e.type!=='abort'&&e.pointerId!==pid)return;
    if(raf!==null)win.cancelAnimationFrame(raf);
    win.removeEventListener('pointermove',move,true);
    for(const type of endEvents)win.removeEventListener(type,stop,true);
    win.removeEventListener('blur',stop);
    signal.removeEventListener('abort',stop);
    handle.classList.remove('scene-editor-frame-dragging');
    if(moved&&e.type!=='abort')finish();
   }
   win.addEventListener('pointermove',move,{capture:true,signal});
   for(const type of endEvents)win.addEventListener(type,stop,{capture:true,signal});
   win.addEventListener('blur',stop,{signal});
   signal.addEventListener('abort',stop,{once:true});
  }
  drawInspector(byId);
 }
 function renderActorFrames(container,bindings=graph.dialogueBindings){
  const speakers=sceneDialogueSpeakers(bindings,sourceFor,graph.actorBindings);
  if(!speakers.length)container.append(el('p','연결한 대사에서 화자를 확인하면 액터 프레임이 표시돼요.','meta'));
  for(const {speaker,emotions} of speakers){
   const box=el('section',undefined,'scene-actor-frame');box.dataset.dialogueSpeaker=speaker;
   box.append(el('h4',speaker));
   const binding=graph.actorBindings.find(x=>x.speaker===speaker);
   const character=storyCharacters.find(x=>x.storyId===binding?.characterId);
   const choices=storyCharacters.map(x=>[x.storyId,x.title]);
   if(binding&&!character)choices.push([binding.characterId,'연결된 캐릭터 문서 확인 필요']);
   const select=options(choices,'스토리 등장인물 선택');select.value=binding?.characterId??'';
   select.disabled=!allowed()||dialogueCatalogState!=='ready';
   select.addEventListener('change',()=>{
    if(!allowed())return;
    const c=storyCharacters.find(x=>x.storyId===select.value);
    if(select.value&&!c)return;
    if(binding&&binding.portraits.length&&binding.characterId!==c?.storyId){
     select.value=binding.characterId;setStatus('현재 감정 포트레이트 연결을 먼저 해제한 뒤 캐릭터를 바꿔 주세요.');return;
    }
    graph.actorBindings=graph.actorBindings.filter(x=>x.speaker!==speaker);
    if(c)graph.actorBindings.push({speaker,characterId:c.storyId,portraits:[]});
    setDirty();paint();
   },{signal});
   box.append(field('스토리 캐릭터',select));
   if(dialogueCatalogState==='ready'&&!storyCharacters.length)box.append(el('p','연결 스토리에 등록된 캐릭터가 없어요.','meta'));
   const portraits=el('section',undefined,'scene-actor-portraits');
   portraits.append(el('h5','감정 포트레이트'));
   if(!binding)portraits.append(el('p','캐릭터를 연결하면 참조된 이미지를 고를 수 있어요.','meta'));
   const catalog=character?npcPortraitChoices.get(character.storyId):null;
   if(character&&!character.imageNpcIds.length)portraits.append(el('p','이 캐릭터 문서에 참조된 이미지가 없어요.','meta'));
   if(character?.imageNpcIds.length&&!['ready','loading'].includes(catalog?.status)){
    const load=button(catalog?'이미지 다시 읽기':'참조 이미지 열기',()=>void readCharacterPortraits(character));
    portraits.append(load);
   }
   if(catalog?.status==='ready'&&!catalog.rows.length)portraits.append(el('p','포트레이트 탭에 선택할 이미지가 없어요.','meta'));
   if(catalog?.status==='loading')portraits.append(el('p','참조 이미지 읽는 중…','meta'));
   for(const emotion of emotions){
    const frame=el('div',undefined,'scene-emotion-portrait-frame');frame.dataset.portraitEmotion=emotion;
    const current=binding?.portraits.find(p=>p.emotion===emotion);
    frame.append(el('strong',emotion));
    if(current){
     const inTab=scenePortraitTabMedia(current.media)&&(!catalog?.rows||catalog.rows.some(p=>scenePortraitKey(p)===scenePortraitKey(current)));
     if(inTab){
      const img=el('img');img.alt=speaker+' · '+emotion;img.loading='lazy';
      img.src=scenePortraitUrl(projectId,current);frame.append(img);
     }else frame.append(el('p','포트레이트 탭에서 현재 연결을 확인할 수 없어요. 이미지를 다시 선택해 주세요.','meta'));
     const clear=button('포트레이트 해제',()=>{binding.portraits=binding.portraits.filter(x=>x.emotion!==emotion);setDirty();paint();});
     clear.disabled=!allowed();frame.append(clear);
    }
    if(binding&&catalog?.rows.length){
     const pick=options(catalog.rows.map(x=>[scenePortraitKey(x),x.title]),'참조 포트레이트 선택');
     if(current)pick.value=scenePortraitKey(current);
     pick.disabled=!allowed();
     pick.addEventListener('change',()=>{
      const choice=catalog.rows.find(x=>scenePortraitKey(x)===pick.value);
      if(!allowed()||!choice||!character.imageNpcIds.includes(choice.npcId))return;
      const {npcId,media,sha256}=choice;
      binding.portraits=[...binding.portraits.filter(p=>p.emotion!==emotion),{emotion,npcId,media,sha256}];setDirty();paint();
     },{signal});
     frame.append(field('포트레이트',pick));
    }
    portraits.append(frame);
   }
   box.append(portraits);container.append(box);
  }
 }
 const scopeHasReactions=id=>Array.isArray(puzzleSceneScope(id)?.reactions);
 function drawInspector(byId){
  const s=byId.get(selected);
  inspector.replaceChildren(el('h3',s?.parentId?'서브 상태':s?'메인 상태':'씬 상태'));
  const resources=sceneTransitionResources(graph);
  const broken=sceneTransitionDiagnostics(graph,resources);
  if(broken.length){
   const diagnostics=el('details');diagnostics.dataset.sceneTriggerDiagnostics='true';diagnostics.open=true;
   diagnostics.append(el('summary','끊긴 전이 신호 '+broken.length+'개','scene-editor-warning'));
   for(const e of broken){
    const from=byId.get(e.from)?.title??e.from,to=byId.get(e.to)?.title??e.to;
    const caption=[from,to].filter(Boolean).join(' → ');
    const jump=button(caption,()=>choose(e.from));
    diagnostics.append(jump,el('p',e.problem,'scene-editor-warning'));
   }
   inspector.append(diagnostics);
  }
  if(!s){inspector.append(el('p','상태를 추가하거나 캔버스에서 선택하세요.'));return;}
  const name=el('input');name.maxLength=80;name.value=s.title;name.disabled=!allowed();
  name.addEventListener('change',()=>{if(name.value.trim()){s.title=name.value.trim();setDirty();paint();}},{signal});
  const parent=byId.get(s.parentId);
  inspector.append(field('상태 이름',name));
  const notice=(graph.playback?.actions??[]).filter(a=>a.type==='memory'&&a.params?.graphControl)
   .flatMap(a=>a.params.noticeStates??[]).find(n=>n.id===s.id);
  if(notice){
   inspector.append(el('h4',scopeHasReactions(s.id)?'단계 알림 · 연결된 대사 다음':'상태 진입 알림'));
   const text=el('input');text.maxLength=2048;text.value=notice.notice;text.disabled=!allowed();
   text.addEventListener('change',()=>{if(text.value.trim()){notice.notice=text.value.trim();setDirty();}else text.value=notice.notice;},{signal});
   const seconds=el('input');seconds.type='number';seconds.step='any';seconds.value=notice.noticeSeconds;seconds.disabled=!allowed();
   seconds.addEventListener('change',()=>{if(Number.isFinite(seconds.valueAsNumber)&&seconds.valueAsNumber>0){notice.noticeSeconds=seconds.valueAsNumber;setDirty();}else seconds.value=notice.noticeSeconds;},{signal});
   inspector.append(field('알림 문구',text),field('표시 시간 (초)',seconds));
  }
  const scope=puzzleSceneScope(s.id);
  const activePuzzle=scope?graph.playback?.actions.find(a=>a.type==='memory'&&a.params.id===scope.actionId)?.params:null;
  const selectable=(options,ids)=>[...options].filter(([id])=>!ids||ids.has(id));
  const localProps=activePuzzle?new Set(activePuzzle.props.map(prop=>prop.id)):null;
  const localSlots=activePuzzle?new Set((activePuzzle.stateBridge?.previewRoles??[]).map(role=>role.reactionId)):null;
  const propOptions=selectable(resources.props,localProps),slotOptions=selectable(resources.slots,localSlots),
   puzzleOptions=selectable(resources.puzzles,activePuzzle?new Set([activePuzzle.id]):null);
  if(parent&&scope){
   const groupLabel=el('p','독립 퍼즐 씬 · '+scope.title,'meta');
   const addSub=button('퍼즐 서브 상태 추가',()=>addState(parent.id,scope));addSub.disabled=!allowed()||graph.states.length>=80;
   inspector.append(groupLabel,addSub);
   for(const [i,key,end,label,other] of [[0,'entryStateId','to','퍼즐 진입으로 지정','completionStateId'],
    [1,'completionStateId','from','퍼즐 완료로 지정','entryStateId']]){
    const define=button(label,()=>{
     const connector=scope.connectors[i];
     const drawn=graph.transitions.find(e=>e.from===connector.from&&e.to===connector.to);
     const action=graph.playback?.actions.find(a=>a.type==='memory'&&a.params.id===scope.actionId);
     if(!allowed()||!drawn||!action||s.id===scope[key]||s.id===scope[other])return;
     connector[end]=drawn[end]=action.params[key]=scope[key]=s.id;
     setDirty();paint();
    });
    define.disabled=!allowed()||s.id===scope[key]||s.id===scope[other];inspector.append(define);
   }
  }else if(parent){
   const setBoundary=(key,label)=>{
    const control=button(label,()=>{parent[key]=s.id;setDirty();paint();});
    control.disabled=!allowed()||parent[key]===s.id;
    inspector.append(control);
   };
   setBoundary('entryStateId','서브 시작으로 지정');
   setBoundary('exitStateId','서브 종료로 지정');
  }else{
   const start=button('메인 시작으로 지정',()=>{graph.initialStateId=s.id;setDirty();paint();});
   start.disabled=!allowed()||s.id===graph.initialStateId;
   const addSub=button('서브 상태 추가',()=>addState(s.id));addSub.disabled=!allowed()||graph.states.length>=80;
   inspector.append(start,addSub);
   if(childrenOf(s.id).length>1){
    const reached=new Set(),queue=[s.entryStateId];
    while(queue.length){
     const id=queue.pop();if(!id||reached.has(id))continue;
     reached.add(id);for(const e of graph.transitions)if(e.from===id)queue.push(e.to);
    }
    if(s.entryStateId===s.exitStateId||!reached.has(s.exitStateId))
     inspector.append(el('p','서브 시작에서 종료까지 이어지는 연결을 확인해 주세요.','scene-editor-warning'));
   }
  }
  inspector.append(el('h4',parent?'다음 서브 상태':'다음 메인 상태'));
  const siblings=childrenOf(s.parentId).filter(state=>puzzleSceneScope(state.id)===scope);
  const next=options(siblings.filter(q=>q.id!==s.id&&!graph.transitions.some(e=>e.from===s.id&&e.to===q.id)).map(q=>[q.id,q.title]),'도착 상태 선택');
  const link=button('화살표 연결',()=>{if(siblings.some(q=>q.id!==s.id&&q.id===next.value)&&graph.transitions.length<240){graph.transitions.push({from:s.id,to:next.value});setDirty();paint();}});
  next.disabled=link.disabled=!allowed();
  inspector.append(field('도착 상태',next),link);
  for(const e of graph.transitions.filter(e=>e.from===s.id)){
   const row=el('p',s.title+' → '+byId.get(e.to).title,'scene-editor-row');
   if(projectedConnector(e)){
    row.append(el('small','퍼즐 씬 연결','meta'));inspector.append(row);continue;
   }
   const remove=button('연결 해제',()=>{graph.transitions=graph.transitions.filter(t=>t!==e);graph.mapObjects.events=graph.mapObjects.events.filter(row=>row.from!==e.from||row.to!==e.to);setDirty();paint();});remove.disabled=!allowed();
   row.append(remove);inspector.append(row);
   if(parent){
    const panel=el('section');panel.dataset.sceneTriggerFrom=e.from;panel.dataset.sceneTriggerTo=e.to;
    let t=e.trigger;
    const setTrigger=next=>{
     if(!allowed())return;
     if(next)e.trigger=next;else delete e.trigger;
     setDirty();paint();
    };
    const dropdown=(label,rows,value,onChange)=>{
     if(value&&!rows.some(([k])=>k===value))rows=[[value,'⚠ '+value],...rows];
     const select=options(rows,'선택');
     select.value=value??'';select.disabled=!allowed();
     select.addEventListener('change',()=>onChange(select.value),{signal});
     return field(label,select);
    };
    panel.append(dropdown('발동 조건',[['none','기존 전이'],...Object.entries(sceneTriggerNames)],t?.type??'none',type=>{
     if(type==='none'||!type){setTrigger(null);return;}
     if(type==='dialogue-complete'){setTrigger({type});return;}
     if(type==='prop-button'){setTrigger({type,slotId:slotOptions[0]?.[0]??'unbound-slot'});return;}
     if(type==='prop-state'){
      const [propId,states]=selectable(resources.propStates,localProps).find(([id])=>resources.props.has(id))??[];
      setTrigger({type,propId:propId??'unbound-prop',state:states?.values().next().value??'unbound-state'});return;
     }
     const puzzleId=puzzleOptions[0]?.[0]??'unbound-puzzle';
     setTrigger({type,puzzleId,signal:'purchase-complete'});
    }));
    if(t?.type==='prop-button')panel.append(dropdown('프랍 버튼 슬롯',slotOptions.map(([id,v])=>[id,v.title]),t.slotId,id=>{if(id)setTrigger({...t,slotId:id});}));
    if(t?.type==='prop-state'){
     panel.append(dropdown('신호 프랍',propOptions,t.propId,id=>{
      if(id)setTrigger({...t,propId:id,state:resources.propStates.get(id)?.values().next().value??'unbound-state'});
     }),dropdown('발생할 프랍 상태',[...(resources.propStates.get(t.propId)??[])].map(id=>[id,id]),t.state,state=>{
      if(state)setTrigger({...t,state});
     }));
    }
    if(t?.type==='puzzle-signal')panel.append(dropdown('신호 퍼즐',puzzleOptions.map(([id,q])=>[id,q.title]),t.puzzleId,id=>{
     if(id)setTrigger({...t,puzzleId:id});
    }),dropdown('퍼즐 신호',Object.entries(resources.puzzles.get(t.puzzleId)?.signals??{}),t.signal,signalName=>{
     if(signalName)setTrigger({...t,signal:signalName});
    }));
    const {label,problem}=describeSceneTransition(e,resources);
    if(t)panel.append(el('p',label+(problem?' · '+problem:' · 연결 확인'),problem?'scene-editor-warning':'meta'));
    inspector.append(panel);
   }
  }
  inspector.append(el('h4','외부 참조'));
  const kind=options(Object.entries(labels),'참조 종류'),id=el('input');id.maxLength=240;id.placeholder='원본 ID';
  const addRef=button('참조 연결',()=>{
   const value=id.value.trim();
   if(!kind.value||!(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,239}$/u.test(value))){setStatus('참조 종류와 원본 ID를 입력하세요.');return;}
   if(graph.references.some(r=>r.stateId===s.id&&r.kind===kind.value&&r.id===value))return;
   if(graph.references.length>=240){setStatus('이 조립에 연결할 수 있는 참조 수에 도달했어요.');return;}
   graph.references.push({stateId:s.id,kind:kind.value,id:value});setDirty();paint();void checkRefs();
  });
  kind.disabled=id.disabled=addRef.disabled=!allowed();
  inspector.append(field('종류',kind),field('원본 ID',id),addRef);
  for(const r of graph.references.filter(r=>r.stateId===s.id)){
   const verdict=results.get(r.kind+'|'+r.id);
   const row=el('p',labels[r.kind]+' · '+r.id+' · '+(verdict==='missing'?'⚠ 참조 없음':verdict==='ok'?'연결 확인':'미확인'),'scene-editor-row');
   if(verdict==='missing')row.classList.add('scene-editor-warning');
   const del=button('참조 해제',()=>{graph.references=graph.references.filter(q=>q!==r);setDirty();paint();});del.disabled=!allowed();
   row.append(del);inspector.append(row);
  }
  drawStaging(s);drawCinematicControls(s);drawDialogueControls(s);drawMapControls(s);drawArrivalControls(s);drawObjectEventControls(s);
 }
 function editCinematic(s){
  if(!graph.storyId)return;
  const scope=graph,prior=scope.cinematicBindings.find(g=>g.stateId===s.id);
  openSceneCinematicEditor({host:shell,storyId:scope.storyId,projectId,state:s,prior,request,signal,
    editable:()=>graph===scope&&allowed()&&Boolean(prior||scope.cinematicBindings.length<32),
    onApply:group=>{
      if(graph!==scope||!allowed())return;
      scope.cinematicBindings=scope.cinematicBindings.filter(g=>g.stateId!==s.id);
      if(group)scope.cinematicBindings.push(group);setDirty();paint();
    }});
 }
 function drawCinematicControls(s){
  const group=graph.cinematicBindings.find(g=>g.stateId===s.id);
  inspector.append(el('h4','시네마틱'));
  const edit=button(group?'시네마틱 묶음 편집':'시네마틱 묶음 추가',()=>editCinematic(s));
  edit.disabled=!graph.storyId||!group&&(!allowed()||graph.cinematicBindings.length>=32);
  inspector.append(edit);
  if(group)inspector.append(el('p',group.cuts.length+'컷 · 자막 '+group.subtitles.length+'개 · 씬 진입 시 재생','meta'));
 }
 const cueTypes=[['fadeOut','페이드 아웃'],['align','씬 이동 워프 실행'],['fadeIn','페이드 인'],['walk','자동 걷기'],['dialogue','연결된 대사 재생']];
 const findPlayerActor=id=>playerActors.find(x=>x.actorId===id);
 const findPlayerFrame=id=>graph.playerActorFrames.find(f=>f.id===id);
 const frameInUse=id=>graph.defaultPlayerActorFrameId===id||graph.states.some(s=>s.playerActorFrameId===id);
 function inheritedFrameLabel(state){
  const parent=graph.states.find(x=>x.id===state.parentId);
  const inherited=findPlayerFrame(parent?.playerActorFrameId??graph.defaultPlayerActorFrameId);
  return '상속'+(inherited?' · '+inherited.title:'');
 }
 function playerFramePicker(id,emptyLabel,label,change){
  const select=options(graph.playerActorFrames.map(f=>[f.id,f.title]),emptyLabel);
  select.value=id??'';select.disabled=!allowed();
  select.setAttribute('aria-label',label);
  select.addEventListener('change',()=>{
   if(!allowed()||select.value&&!findPlayerFrame(select.value))return;
   change(select.value||null);
  },{signal});
  return select;
 }
 function drawDefaultFrame(){
  playerFrameBar.replaceChildren();
  if(!graph.storyId)return;
  const label='조립 기본 플레이 액터 프레임';
  const select=playerFramePicker(graph.defaultPlayerActorFrameId,'연결 안 함',label,id=>{
   graph.defaultPlayerActorFrameId=id;setDirty();paint();
   playerFrameBar.querySelector('select')?.focus({preventScroll:true});
  });
  playerFrameBar.append(field(label,select));
  if(graph.defaultPlayerActorFrameId)playerFrameBar.append(button('기본 액터 프레임 보기',()=>showPlayerFrame(graph.defaultPlayerActorFrameId)));
 }
 function newWorldActorFrame(){
  if(!allowed()||graph.maps===null||graph.worldActorFrames.length>=160)return;
  const id='world-actor-frame-'+browserRequestId().replaceAll('-','');
  graph.worldActorFrames.push({id,title:'비조작 액터 '+(graph.worldActorFrames.length+1),actorId:null,placement:null});
  setDirty();paint();showPlayerFrame(id,worldActorFrameKey);
 }
 function editWorldActorPlacement(row){
  if(!allowed()||!graph.maps?.length)return;
  const opened=graph,choices=logicalMapChoices(),draft=structuredClone(row.placement);
  const dialog=el('dialog',undefined,'scene-map-detail-dialog'),life=new AbortController(),local=AbortSignal.any([signal,life.signal]);
  dialog.setAttribute('aria-label','비조작 액터 맵 배치');
  const pick=options([...choices].map(([id,v])=>[id,v.backgroundTitle]),'맵 선택');
  pick.value=draft?.mapId??'';
  const scopes=graph.independentPuzzleScenes??[];
  const memory=options(scopes.map(p=>[p.actionId,p.title]),'이 맵에서 항상 표시');
  memory.value=draft?.memoryId??'';
  const directions=[['n','북'],['ne','북동'],['e','동'],['se','남동'],['s','남'],['sw','남서'],['w','서'],['nw','북서']];
  const facing=options(directions,'');facing.value=draft?.facing??'s';
  const preview=el('div',undefined,'scene-arrival-stage'),pin=el('span','●','scene-arrival-pin');
  const position=el('output','','meta');
  const makeNumeric=(label,value)=>{
   const n=el('input');n.type='number';n.min='0';n.max='1000';n.step='1';n.value=value??'';n.setAttribute('aria-label',label);
   return n;
  };
  const x=makeNumeric('비조작 액터 가로 좌표',draft?.x),y=makeNumeric('비조작 액터 세로 좌표',draft?.y);
  const valid=n=>n.value!==''&&Number.isInteger(n.valueAsNumber)&&n.valueAsNumber>=0&&n.valueAsNumber<=1000;
  const heading=el('header');heading.append(el('h2','비조작 액터 맵 배치 · '+row.title),button('닫기',()=>dialog.close()));
  const apply=button('배치 적용',()=>{
   if(graph!==opened||!allowed()||apply.disabled)return;
   row.placement={mapId:pick.value,x:x.valueAsNumber,y:y.valueAsNumber,facing:facing.value,memoryId:memory.value||null};
   setDirty();dialog.close();paint();
  });
  const clear=button('배치 해제',()=>{
   if(graph!==opened||!allowed())return;
   row.placement=null;setDirty();dialog.close();paint();
  });clear.disabled=!row.placement;
  function update(){
   const placed=choices.has(pick.value)&&valid(x)&&valid(y);
   const entry=scopes.find(p=>p.actionId===memory.value)?.entryStateId;
   const entryMap=entry&&graph.mapArrivals.find(p=>p.stateId===entry)?.backgroundId;
   const scopeMismatch=Boolean(memory.value&&entryMap!==pick.value);
   pin.hidden=!placed;apply.disabled=!allowed()||!placed||scopeMismatch;
   position.textContent=scopeMismatch?'선택한 퍼즐 씬이 이 맵에서 시작하지 않아요.':
    placed?x.value+', '+y.value+' / 1000':'배경 위에 발이 설 위치를 찍으세요.';
   if(placed)Object.assign(pin.style,{left:x.valueAsNumber/10+'%',top:y.valueAsNumber/10+'%'});
  }
  function art(){
   const host=el('div',undefined,'scene-map-preview');
   preview.replaceChildren(host,pin);
   const current=choices.get(pick.value);
   if(current)drawMapPreview(current,host);else host.append(el('p','맵을 먼저 선택하세요.','meta'));
   update();
  }
  pick.addEventListener('change',()=>{x.value=y.value='';art();},{signal:local});
  x.addEventListener('input',update,{signal:local});y.addEventListener('input',update,{signal:local});memory.addEventListener('change',update,{signal:local});
  preview.addEventListener('click',e=>{
   const bounds=preview.querySelector('canvas')?.getBoundingClientRect();
   if(!allowed()||!bounds?.width||!bounds?.height||e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)return;
   x.value=String(Math.round((e.clientX-bounds.left)/bounds.width*1000));
   y.value=String(Math.round((e.clientY-bounds.top)/bounds.height*1000));update();
  },{signal:local});
  const line=el('div',undefined,'map-row');line.append(field('X',x),field('Y',y),field('방향',facing));
  dialog.append(heading,field('배치 맵',pick),field('표시할 퍼즐 씬',memory),preview,position,line,apply,clear);
  dialog.addEventListener('close',()=>{life.abort();dialog.remove();},{once:true});signal.addEventListener('abort',()=>{life.abort();dialog.remove();},{once:true,signal:life.signal});
  shell.append(dialog);dialog.showModal();art();
 }
 function newPlayerActorFrame(){
  if(!allowed()||graph.playerActorFrames.length>=maxPlayerActorFrames)return;
  const id='actor-frame-'+browserRequestId().replaceAll('-','');
  const title='플레이 액터 '+(graph.playerActorFrames.length+1);
  graph.playerActorFrames.push({id,title,actorId:null});
  setDirty();paint();showPlayerFrame(id);
  world.querySelector('[data-resource-frame="'+playerFrameKey(id)+'"] input')?.focus({preventScroll:true});
 }
 function playerActorPicker({id,emptyLabel,label,change}){
  const entries=playerActors.map(x=>[x.actorId,x.settings.name+' · r'+x.revision+' · '+x.actorId.slice(-7)]);
  if(id&&!findPlayerActor(id))entries.unshift([id,'기존 연결 ('+id.slice(-7)+')']);
  const select=options(entries,emptyLabel);
  select.value=id??'';select.disabled=!allowed()||playerActorCatalogState!=='ready';
  select.setAttribute('aria-label',label);
  select.addEventListener('change',()=>{
   if(!allowed()||select.disabled||select.value&&!findPlayerActor(select.value))return;
   change(select.value);
  },{signal});
  return select;
 }
 function walkTargetRow(state){return graph.playback?.actions?.find(row=>row.type==='walkTarget'&&row.stateId===state.id);}
 function walkOwner(state){
  return graph.mapBindings.find(r=>r.stateId===state.id)?.backgroundId??
   graph.playback?.actions?.find(r=>r.type==='bindState'&&r.stateId===state.id)?.params?.mapId;
 }
 function editWalkTarget(state,walk){
  const scope=graph,prior=walkTargetRow(state)?.params,mapId=walkOwner(state);
  const art=logicalMapChoices().get(mapId);
  if(!art)return;
  const dialog=el('dialog',undefined,'scene-map-detail-dialog'),life=new AbortController();
  const local=AbortSignal.any([signal,life.signal]);
  dialog.setAttribute('aria-label','자동 걷기 목표점 편집');
  const stage=el('div',undefined,'scene-arrival-stage'),preview=el('div',undefined,'scene-map-preview');
  const pin=el('span','●','scene-arrival-pin');
  const propPin=el('span','◆','scene-map-event-pin');propPin.dataset.eventKind='prop';stage.append(preview,propPin,pin);
  drawMapPreview(art,preview);
  let point=prior?.mapId===mapId?{x:prior.x,y:prior.y}:null;
  const facing=options(arrivalDirections,'도착할 때 방향');facing.firstElementChild.remove();
  facing.value=prior?.facing??walk.direction??'ne';
  const scale=el('input');scale.type='number';scale.min='1';scale.max='100';scale.step='1';
  scale.value=String(Math.round(100*(prior?.speedScale??graph.playback?.actions?.find(r=>r.type==='walkTuning'&&r.stateId===state.id)?.params?.speedScale??1)));
  scale.disabled=facing.disabled=!allowed();
  const target=options(graph.mapObjects.props.filter(x=>x.backgroundId===mapId).map(x=>[x.id,x.title]),'필요 없음');
  target.value=prior?.interactionPropId??'';target.disabled=!allowed();
  const note=el('output');
  const apply=button('목표점 적용',()=>{
   if(!allowed()||graph!==scope||apply.disabled)return;
   graph.playback??={schemaVersion:'ngs.scene-playback.v1',actions:[],propRecipes:[],audioCues:[]};
   const params={mapId,...point,facing:facing.value,speedScale:scale.valueAsNumber/100,
    ...(target.value?{interactionPropId:target.value}:{})};
   const entry={type:'walkTarget',stateId:state.id,params};
   const index=graph.playback.actions.findIndex(r=>r.type==='walkTarget'&&r.stateId===state.id);
   if(index<0)graph.playback.actions.push(entry);else graph.playback.actions[index]=entry;
   setDirty();dialog.close();paint();
  });
  function refresh(){
   pin.hidden=!point;
   if(point)Object.assign(pin.style,{left:point.x/10+'%',top:point.y/10+'%'});
   const bound=graph.mapObjects.props.find(r=>r.id===target.value&&r.backgroundId===mapId);
   propPin.hidden=!bound;
   if(bound){Object.assign(propPin.style,{left:bound.x/10+'%',top:bound.y/10+'%'});propPin.title=bound.title;}
   note.textContent=point?'목표 좌표 '+point.x+', '+point.y+' / 1000':'맵 이미지에서 캐릭터 발이 멈출 위치를 찍으세요.';
   apply.disabled=!(allowed()&&point&&facing.value&&scale.validity.valid&&Number.isInteger(scale.valueAsNumber));
  }
  scale.addEventListener('input',refresh,{signal:local});
  target.addEventListener('change',refresh,{signal:local});
  stage.addEventListener('click',event=>{
   const c=preview.querySelector('canvas');if(!c||!allowed())return;
   const b=c.getBoundingClientRect();
   if(!b.width||!b.height||event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)return;
   point={x:Math.round((event.clientX-b.left)*1000/b.width),y:Math.round((event.clientY-b.top)*1000/b.height)};refresh();
  },{signal:local});
  dialog.append(el('h2','목표 지점까지 걷기 · '+state.title),button('닫기',()=>dialog.close()),el('p',art.backgroundTitle,'meta'),
   stage,note,field('도착할 때 방향',facing),field('이동 속도 (%)',scale),
   field('도착 시 상호작용을 확인할 프랍',target),apply);
  if(prior){const remove=button('목표점 해제',()=>{
   if(!allowed()||graph!==scope)return;
   graph.playback.actions=graph.playback.actions.filter(r=>!(r.type==='walkTarget'&&r.stateId===state.id));
   setDirty();dialog.close();paint();
  });remove.disabled=!allowed();dialog.append(remove);}
  dialog.addEventListener('close',()=>{life.abort();dialog.remove();},{once:true});
  signal.addEventListener('abort',()=>{life.abort();dialog.remove();},{once:true,signal:life.signal});
  refresh();shell.append(dialog);dialog.showModal();
 }
 function drawStaging(s){
  const label='씬 상태 플레이 액터 프레임';
  const select=playerFramePicker(s.playerActorFrameId,inheritedFrameLabel(s),label,id=>{
   if(id)s.playerActorFrameId=id;else delete s.playerActorFrameId;
   setDirty();paint();
   inspector.querySelector('[aria-label="'+label+'"]')?.focus({preventScroll:true});
  });
  inspector.append(field(label,select),el('p','지정하지 않으면 상위 씬 또는 조립 기본 프레임을 사용해요.','meta'));
  if(s.playerActorFrameId)inspector.append(button('플레이 액터 프레임 보기',()=>showPlayerFrame(s.playerActorFrameId)));
  inspector.append(el('h4','씬 진입 연출'));
  const lock=el('input');lock.type='checkbox';lock.checked=s.movementLocked===true;lock.disabled=!allowed();
  lock.addEventListener('change',()=>{if(!allowed())return;if(lock.checked)s.movementLocked=true;else delete s.movementLocked;setDirty();},{signal});
  inspector.append(field('유저 이동 잠금',lock),el('p','이 상태의 이동 입력만 잠가요. 자동 걷기와 대사 입력은 별개예요.','meta'));
  const rows=s.onEnterActions??[];
  const controls=options(cueTypes,'추가할 액션 선택');controls.disabled=!allowed()||rows.length>=12;
  const add=button('진입 액션 추가',()=>{
   if(!allowed()||rows.length>=12||!cueTypes.some(([k])=>k===controls.value))return;
   const type=controls.value;
   if(type==='walk'&&walkTargetRow(s))return;
   s.onEnterActions=[...rows,{type,...(type==='walk'?{durationMs:2000,direction:'ne'}:type.startsWith('fade')?{durationMs:500}:{})}];
   setDirty();paint();
  });add.disabled=controls.disabled;
  rows.forEach((a,i)=>{
   const row=el('div',undefined,'scene-editor-row');row.dataset.sceneCue=a.type;
   const goal=a.type==='walk'?walkTargetRow(s)?.params:null;
   row.append(el('strong',(i+1)+'. '+(goal?'목표 지점까지 걷기':cueTypes.find(([k])=>k===a.type)?.[1])));
   if(a.type==='align'&&!graph.mapArrivals.some(x=>x.stateId===s.id&&x.kind==='travel'))
    row.append(el('small','이 상태의 연출 이동 위치를 먼저 연결하세요.','scene-editor-warning'));
   if(a.type==='dialogue'&&!graph.dialogueBindings.some(x=>x.stateId===s.id))
    row.append(el('small','이 상태에 대사를 연결하세요.','scene-editor-warning'));
   if(Object.hasOwn(a,'durationMs')&&!goal){
    const dur=el('input');dur.type='number';dur.min='10';dur.max='30000';dur.step='1';dur.value=String(a.durationMs);dur.disabled=!allowed();
    dur.addEventListener('change',()=>{
     if(!allowed())return;
     if(Number.isInteger(dur.valueAsNumber)&&dur.valueAsNumber>=10&&dur.valueAsNumber<=30000){a.durationMs=dur.valueAsNumber;setDirty();}
     else dur.value=String(a.durationMs);
    },{signal});row.append(field('시간(ms)',dur));
   }
   if(a.type==='walk'){
    const edit=button('목표점 편집',()=>editWalkTarget(s,a));
    edit.disabled=!allowed()||rows.filter(r=>r.type==='walk').length!==1||!logicalMapChoices().has(walkOwner(s));
    row.append(edit);
    if(goal)row.append(el('p',goal.x+', '+goal.y+' · 속도 '+Math.round(goal.speedScale*100)+'%'+
     (goal.interactionPropId?' · 프랍 F 거리 확인':''),'meta'));
   }
   if(a.type==='walk'&&!goal){
    const dir=options(arrivalDirections,'방향');dir.firstElementChild.remove();dir.value=a.direction;dir.disabled=!allowed();
    dir.addEventListener('change',()=>{if(allowed()){a.direction=dir.value;setDirty();}},{signal});row.append(field('걷는 방향',dir));
   }
   const up=button('위로',()=>{if(!allowed()||i===0)return;[rows[i-1],rows[i]]=[rows[i],rows[i-1]];setDirty();paint();});up.disabled=!allowed()||i===0;
   const remove=button('액션 해제',()=>{if(!allowed())return;rows.splice(i,1);if(!rows.length)delete s.onEnterActions;
    if(a.type==='walk'&&goal)graph.playback.actions=graph.playback.actions.filter(r=>!(r.type==='walkTarget'&&r.stateId===s.id));
    setDirty();paint();});remove.disabled=!allowed();
   row.append(up,remove);inspector.append(row);
  });
  inspector.append(field('진입 액션',controls),add);
  for(const warp of (graph.mapObjects.stateWarps??[]).filter(w=>w.endsStateId===s.id))
   inspector.append(el('p','이 상태 종료: '+warp.title,'meta'));
  for(const prop of graph.mapObjects.props.filter(p=>p.endSceneOn?.stateId===s.id))
   inspector.append(el('p','이 상태 종료: '+prop.title+' · '+triggerLabels[prop.endSceneOn.when],'meta'));
 }
 function drawDialogueControls(s){
  const binding=graph.dialogueBindings.find(x=>x.stateId===s.id);
  inspector.append(el('h4','대사 연결'));
  if(!graph.storyId){
   inspector.append(el('p','위에서 연결 스토리를 먼저 선택하세요.','meta'));
  }else if(dialogueCatalogState!=='ready'){
   const load=button(dialogueCatalogState==='error'?'대사 목록 다시 읽기':'대사 목록 열기',()=>void readDialogue());
   load.disabled=dialogueCatalogState==='loading';
   if(load.disabled)load.textContent='대사 목록 읽는 중…';
   inspector.append(load);
  }else{
   const source=options(dialogueDocs.map(x=>[x.id,sceneDialogueDocumentLabel(x)]),'스토리 대사 문서 선택');
   source.value=dialogueSourceSelection.get(s.id)??binding?.lines[0]?.dialogueId??'';
   source.addEventListener('change',()=>{dialogueSourceSelection.set(s.id,source.value);paint();},{signal});
   source.disabled=!allowed()||!dialogueDocs.length;
   inspector.append(field('대사 원본',source));
   if(!dialogueDocs.length)inspector.append(el('p','연결한 스토리에 게시된 대사가 없습니다.','meta'));
   const row=dialogueDocs.find(x=>x.id===source.value);
   if(row){
    const choices=row.lines.map(x=>[x.id,x.ordinal+'. '+x.speaker+' · '+x.text]);
    const start=options(choices,'시작 줄 선택'),end=options(choices,'끝 줄 선택');
    const sameRevision=binding?.lines.length&&binding.lines.every(ref=>sceneDialogueDocKey(ref)===sceneDialogueDocKey(row));
    if(sameRevision){start.value=binding.lines[0].lineId;end.value=binding.lines.at(-1).lineId;}
    const range=()=>{
     const a=row.lines.findIndex(x=>x.id===start.value),b=row.lines.findIndex(x=>x.id===end.value);
     return a>=0&&b>=a?row.lines.slice(a,b+1):[];
    };
    const apply=button('대사 구간 연결',()=>{
     const picked=range();
     if(!allowed()||!picked.length||graph.dialogueBindings.reduce((count,b)=>count+(b===binding?0:b.lines.length),0)+picked.length>240)return;
     const lines=picked.map(x=>sceneDialogueLineRef(row,x));
     if(binding)binding.lines=lines;
     else graph.dialogueBindings.push({id:'dialogue-'+s.id,stateId:s.id,trigger:'onEnter',presentation:'portrait',lines});
     setDirty();paint();
    });
    const hint=el('p','','meta');
    function updateRange(){
     const lines=range();
     apply.disabled=!allowed()||!lines.length;
     hint.textContent=lines.length?lines[0].ordinal+'~'+lines.at(-1).ordinal+'번 · '+lines.length+'줄 (원문 순서)':
      start.value&&end.value?'끝 줄은 시작 줄과 같거나 뒤에 있어야 해요.':'시작 줄과 끝 줄을 고르세요.';
    }
    start.disabled=end.disabled=!allowed();
    start.addEventListener('change',updateRange,{signal});end.addEventListener('change',updateRange,{signal});updateRange();
    inspector.append(field('시작 줄',start),field('끝 줄',end),apply,hint);
   }
  }
  if(!binding)return;
  const mode=options([['portrait','포트레이트'],['billboard','빌보드 독백']],'표시 방식');
  mode.querySelector('option').remove();mode.value=binding.presentation;mode.disabled=!allowed();
  mode.addEventListener('change',()=>{binding.presentation=mode.value;setDirty();paint();},{signal});
  const remove=button('대사 구간 해제',()=>{
   if(!allowed())return;
   graph.dialogueBindings=graph.dialogueBindings.filter(b=>b!==binding);setDirty();paint();
  });
  remove.disabled=!allowed();
  inspector.append(field('대사 표시 방식',mode),el('p','연결된 대사 '+binding.lines.length+'줄 · 원문 순서','meta'),remove);
 }
 const arrivalDirections=[['n','↑ 북'],['ne','↗ 북동'],['e','→ 동'],['se','↘ 남동'],['s','↓ 남'],['sw','↙ 남서'],['w','← 서'],['nw','↖ 북서']];
 const arrivalNames={start:'씬 시작 위치',travel:'연출 이동 도착 위치'};
 function editMapArrival(state,kind,bindMap=false){
  const graphAtOpen=graph,prior=graph.mapArrivals.find(r=>r.stateId===state.id&&r.kind===kind);
  const maps=graph.maps!==null?logicalMapChoices():new Map();
  if(graph.maps===null)for(const layer of placementCatalog){
   const previous=maps.get(layer.backgroundId);
   if(!previous||previous.placementRevision<layer.placementRevision)maps.set(layer.backgroundId,layer);
  }
  // Prefer the artwork already shown in this assembly; the position never stores that pin.
  const shown=new Set();
  if(graph.maps===null)for(const row of graph.mapBindings){
   const known=placementFor(row);
   if(known&&(!shown.has(row.backgroundId)||row.stateId===state.id)){maps.set(row.backgroundId,known);shown.add(row.backgroundId);}
  }
  const dialog=el('dialog',undefined,'scene-map-detail-dialog'),life=new AbortController(),local=AbortSignal.any([signal,life.signal]);
  dialog.setAttribute('aria-label',arrivalNames[kind]);
  const pick=options([...maps.values()].map(row=>[row.backgroundId,row.backgroundTitle]),'도착 맵 선택');
  const facing=options(arrivalDirections,'바라볼 방향');facing.firstElementChild.remove();
  let point=prior?{x:prior.x,y:prior.y}:null;
  const parent=graph.states.find(s=>s.id===state.parentId);
  const selectedIds=[state.id,state.entryStateId,parent?.id,parent?.entryStateId];
  const linked=selectedIds.map(id=>graph.mapBindings.find(row=>row.stateId===id)).find(Boolean);
  // A saved but unavailable destination stays unresolved rather than reusing
  // its position on a different map. A fresh pick only previews a default.
  const initialBackground=prior?prior.backgroundId:linked?.backgroundId;
  pick.value=maps.has(initialBackground)?initialBackground:'';
  facing.value=prior?.facing??'s';
  const coordinates=el('output','','meta'),stage=el('div',undefined,'scene-arrival-stage');
  const pin=el('span','','scene-arrival-pin'),previous=el('span','시작','scene-arrival-pin scene-arrival-start-pin');
  const host=el('div',undefined,'scene-map-preview');
  const message=el('p','','meta');
  const fades=kind==='travel'?warpFadeControls(prior?.fade,local,()=>update()):null;
  const save=button('위치 적용',()=>{
   if(graph!==graphAtOpen||!allowed()||save.disabled||!point||!maps.has(pick.value))return;
   const {x,y}=point;
   graph.mapArrivals=[...graph.mapArrivals.filter(r=>!(r.stateId===state.id&&r.kind===kind)),{stateId:state.id,backgroundId:pick.value,kind,x,y,facing:facing.value,...(fades?{fade:fades.value()}:{})}];
   if(bindMap)graph.mapBindings=[...graph.mapBindings.filter(r=>r.stateId!==state.id),{stateId:state.id,backgroundId:pick.value}];
   setDirty();dialog.close();paint();
  });
  const update=()=>{
   const valid=point&&maps.has(pick.value);
   pin.hidden=!valid;
   if(valid){
    Object.assign(pin.style,{left:point.x/10+'%',top:point.y/10+'%'});
    pin.textContent=arrivalDirections.find(([dir])=>dir===facing.value)?.[1].split(' ')[0]??'↓';
   }
   const start=graph.mapArrivals.find(r=>r.kind==='start'&&r.backgroundId===pick.value);
   previous.hidden=kind!=='travel'||!start;
   if(!previous.hidden)Object.assign(previous.style,{left:start.x/10+'%',top:start.y/10+'%'});
   coordinates.textContent=valid?'좌표 '+point.x+', '+point.y+' / 1000':'이미지에서 위치를 찍으세요.';
   save.disabled=!valid||!allowed()||Boolean(fades&&!fades.valid());
  };
  const renderMap=()=>{
   // Replace the host when switching so an older async image cannot reappear.
   const next=host.cloneNode(false);stage.replaceChildren(next,previous,pin);
   const layer=maps.get(pick.value);
   next.append(el('span',layer?'배경 이미지를 읽는 중…':'도착 맵을 선택하세요.','meta'));
   if(layer)drawMapPreview(layer,next);
   message.textContent=prior&&!maps.has(prior.backgroundId)?'기존 배경 프레임을 확인할 수 없어요. 기존 좌표는 유지돼요.':'';
   update();
  };
  pick.addEventListener('change',()=>{point=null;renderMap();},{signal:local});
  facing.addEventListener('change',update,{signal:local});
  stage.addEventListener('click',e=>{
   const canvas=stage.querySelector('canvas');if(!canvas||!allowed())return;
   const b=canvas.getBoundingClientRect();
   if(!b.width||!b.height||e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)return;
   point={x:Math.round((e.clientX-b.left)*1000/b.width),y:Math.round((e.clientY-b.top)*1000/b.height)};update();
  },{signal:local});
  const heading=el('header');heading.append(el('h2',arrivalNames[kind]+' · '+state.title),button('닫기',()=>dialog.close()));
  dialog.append(heading,field('맵 프레임',pick),stage,field('바라볼 방향',facing),coordinates,message);
  if(fades)dialog.append(fades.group);
  dialog.append(save);
  dialog.addEventListener('close',()=>{life.abort();dialog.remove();},{once:true});
  signal.addEventListener('abort',()=>{life.abort();dialog.remove();},{once:true,signal:life.signal});
  shell.append(dialog);dialog.showModal();renderMap();
 }
 function drawArrivalControls(state){
  const root=graph.states.find(s=>s.id===graph.initialStateId);
  const startId=root?.entryStateId??root?.id;
  inspector.append(el('h4','씬 시작·이동 위치'));
  for(const kind of state.id===startId?['start','travel']:['travel']){
   const row=graph.mapArrivals.find(p=>p.stateId===state.id&&p.kind===kind);
   const open=button(arrivalNames[kind]+' 편집',()=>editMapArrival(state,kind));
   open.disabled=!allowed()||placementState!=='ready'||!placementCatalog.length;
   inspector.append(open);
   if(!row)continue;
   const label=logicalMapChoices().get(row.backgroundId)?.backgroundTitle??'연결된 맵 확인 필요';
   const del=button(arrivalNames[kind]+' 해제',()=>{if(!allowed())return;graph.mapArrivals=graph.mapArrivals.filter(p=>p!==row);setDirty();paint();});
   del.disabled=!allowed();
   const summary=el('p',label+' · '+row.x+', '+row.y+' · '+arrivalDirections.find(([id])=>id===row.facing)?.[1],'scene-editor-row');
   summary.append(del);inspector.append(summary);
  }
  inspector.append(el('p','2↔3처럼 플레이어가 쓰는 포털은 배경 이미지의 맵 상세에서 편집해요.','meta'));
 }
 function drawObjectEventControls(state){
  const from=state.id,targets=graph.transitions.filter(e=>e.from===from&&!projectedConnector(e)).map(e=>graph.states.find(s=>s.id===e.to)).filter(Boolean);
  if(!targets.length)return;
  inspector.append(el('h4','프랍·이벤트 구역 전이 조건'));
  const sources=[...graph.mapObjects.props,...graph.mapObjects.zones];
  const choose=options(sources.map(x=>[x.id,(x.id.startsWith('prop-')?'프랍 · ':'구역 · ')+x.title]),'발동 대상 선택');
  const when=options([],'발동 조건 선택'),dest=options(targets.map(s=>[s.id,s.title]),'다음 씬 상태');
  const join=button('이벤트 전이 연결',()=>{
   if(join.disabled||!allowed())return;
   const row={sourceId:choose.value,from,to:dest.value,when:when.value};
   graph.mapObjects.events=[...graph.mapObjects.events.filter(e=>!(e.sourceId===row.sourceId&&e.from===from&&e.when===row.when)),row];
   setDirty();paint();
  });
  function active(){join.disabled=!allowed()||!choose.value||!when.value||!dest.value||graph.mapObjects.events.length>=64;}
  choose.addEventListener('change',()=>{
   const row=sources.find(r=>r.id===choose.value);
   const selected=options(row?objectTriggers(row).filter(k=>row.endSceneOn?.stateId!==from||row.endSceneOn.when!==k)
    .map(k=>[k,triggerLabels[k]]):[],'발동 조건 선택');
   when.replaceChildren(...selected.childNodes);active();
  },{signal});
  for(const input of [when,dest])input.addEventListener('change',active,{signal});
  inspector.append(field('발동 대상',choose),field('발동 조건',when),field('다음 상태',dest),join);active();
  for(const e of graph.mapObjects.events.filter(x=>x.from===from)){
   const source=sources.find(x=>x.id===e.sourceId),target=targets.find(x=>x.id===e.to);
   const row=el('p',(source?.title??'대상 없음')+' · '+triggerLabels[e.when]+' → '+(target?.title??'상태 없음'),'scene-editor-row');
   const remove=button('이벤트 연결 해제',()=>{if(!allowed())return;graph.mapObjects.events=graph.mapObjects.events.filter(x=>x!==e);setDirty();paint();});
   remove.disabled=!allowed();row.append(remove);inspector.append(row);
  }
 }
 function drawMapControls(state){
  const binding=graph.mapBindings.find(b=>b.stateId===state.id);
  if(graph.maps!==null){
   inspector.append(el('h4','플레이 맵 연결'));
   const choices=graph.maps.map(r=>[r.id,r.title]);
   if(binding&&!choices.some(([id])=>id===binding.backgroundId))choices.push([binding.backgroundId,'연결된 맵 확인 필요']);
   const select=options(choices,'맵 선택');
   select.value=binding?.backgroundId??''; select.disabled=!allowed();
   select.addEventListener('change',()=>{
    const id=select.value;
    if(!allowed()||id&&!graph.maps.some(r=>r.id===id))return;
    graph.mapBindings=graph.mapBindings.filter(b=>b.stateId!==state.id);
    if(id)graph.mapBindings.push({stateId:state.id,backgroundId:id});
    setDirty();paint();
   },{signal});
   inspector.append(field('플레이 맵',select));return;
  }
  inspector.append(el('h4','맵 배치 연결'));
  if(!graph.storyId){inspector.append(el('p','위에서 스토리를 먼저 연결하세요.','meta'));return;}
  if(placementState!=='ready'){
   const load=button(placementState==='error'?'배치 맵 다시 읽기':'배치 맵 목록 열기',()=>void readPlacements());
   load.disabled=placementState==='loading';if(load.disabled)load.textContent='배치 맵 읽는 중…';inspector.append(load);
  }else{
   const choices=placementCatalog.map(row=>[placementKey(row),row.backgroundTitle+' / '+row.title+' · 배치 r'+row.placementRevision]);
   if(binding&&!placementFor(binding))choices.push([placementKey(binding),'기존 배치 r'+binding.placementRevision+' · 확인 필요']);
   const select=options(choices,'저장된 상세 레이어 배치 선택');if(binding)select.value=placementKey(binding);
   select.disabled=!allowed()||!placementCatalog.length;
   select.addEventListener('change',()=>{
    if(!allowed())return;
    const row=placementCatalog.find(r=>placementKey(r)===select.value);
    if(!row){select.value=binding?placementKey(binding):'';return;}
    const {backgroundId,bundleId,sourceSha256,placementRevision,placementOfficialRequestId}=row;
    graph.mapBindings=[...graph.mapBindings.filter(b=>b.stateId!==state.id),{stateId:state.id,backgroundId,bundleId,sourceSha256,placementRevision,placementOfficialRequestId}];
    setDirty();paint();
   },{signal});
   inspector.append(field('맵 배치 버전',select));
   if(!placementCatalog.length)inspector.append(el('p','스토리에 연결된 배경 중 저장된 상세 배치가 없어요.','meta'));
  }
  if(binding){
   const remove=button('맵 연결 해제',()=>{
    if(!allowed())return;
    graph.mapBindings=graph.mapBindings.filter(row=>row!==binding);setDirty();paint();
   });
   remove.disabled=!allowed();inspector.append(remove);
  }
 }
 async function checkRefs(){
  const scannedGraph=graph,refs=graph.references.slice(),kinds=new Set(refs.map(r=>r.kind)),sets={};
  let portals=[];
  const read=async(k,fn)=>{try{sets[k]=new Set(await fn());}catch{sets[k]=null;}};
  await Promise.all([
   kinds.has('prop')&&read('prop',async()=>(await get('/api/prop-workspace')).props.map(x=>x.propId)),
   kinds.has('map')&&read('map',async()=>(await get('/api/map-workspace')).maps.map(x=>x.mapId)),
   graph.mapWarps===null&&kinds.has('warp')&&read('warp',async()=>{
    const rows=(await get('/api/map-start',{portals:'1'})).mapPortals?.content?.portals;
    portals=Array.isArray(rows)?rows:[];
    return portals.map(x=>x.id);
   }),
   (kinds.has('scene')||kinds.has('cinematic'))&&read('scene',async()=>{
    const {scenes}=await get('/api/cinematic-workspace',{grouped:'1'});sets.cinematic=new Set(scenes.flatMap(x=>[...x.sequences,...x.clips]));
    return scenes.map(x=>x.sourceSha256);
   }),
  ]);
  if(signal.aborted||graph!==scannedGraph)return;
  const changedRoutes=JSON.stringify(portals)!==JSON.stringify(mapPortals);mapPortals=portals;
  results=new Map(refs.map(r=>[r.kind+'|'+r.id,sets[r.kind]?sets[r.kind].has(r.id)?'ok':'missing':'unknown']));
  if(changedRoutes&&graph.mapBindings.length){paint();return;}
  const byId=new Map(graph.states.map(s=>[s.id,s]));drawInspector(byId);
  for(const card of world.querySelectorAll('[data-state-id]')){
   card.querySelector('.scene-editor-reference-badge')?.remove();
   if(graph.references.some(r=>r.stateId===card.dataset.stateId&&results.get(r.kind+'|'+r.id)==='missing'))
    card.append(el('small','참조 확인 필요','scene-editor-reference-badge'));
  }
 }
 async function refresh(){
  const data=await getAssembly();if(signal.aborted)return;
  catalog=data.assemblies;ro.replaceChildren();
  for(const row of catalog){
   const li=el('li'),a=el('a',row.title);a.href=navigate({item:row.id});
   if(row.id===record?.id)a.setAttribute('aria-current','page');
   a.addEventListener('click',event=>{if(pending||changed&&!doc.defaultView.confirm('저장되지 않은 편집 내용을 버릴까요?'))event.preventDefault();},{signal});
   li.append(a);ro.append(li);
  }
  if(!catalog.length)ro.append(el('li','새 조립을 시작하세요.','meta'));
 }
 async function saveGraph(){
  if(!allowed()||!changed)return;
  const content=nestSceneAssemblyGraph(structuredClone(graph));content.title=title.value.trim();
  if(!validSceneAssemblyGraph(content)){setStatus('조립 이름과 씬 상태 연결을 확인해 주세요.');return;}
  busy=true;paint();setStatus('저장 요청을 보내는 중…');
  try{
   const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:assemblyUpdateRoot,kind:sceneAssemblyKind,path:record?.id??'new'},
    expected:{revision:record?.revision??0,officialRequestId:record?.officialRequestId??null},content};
   const signature=JSON.stringify(payload);
   if(lastSave?.signature!==signature)lastSave={signature,key:browserRequestId()};
   const answer=await submit({requestType:fileUpdateType,idempotencyKey:lastSave.key,payload});
   const value=await answer.json().catch(()=>null);
   if(!isQueuedRequest(answer,value))throw Error(value?.error??'ASSEMBLY_SAVE_NOT_ACCEPTED');
   // Local and Space issue the same deterministic official ID from their queue
   // envelope. This is only a readback pin, not evidence of registration.
   const sourceId=value.queueId.split('.')[1];
   const oid='request.official.'+await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1',sourceId,projectId,value.queueId])));
   pending={oid,id:record?.id??sceneAssemblyFromRequest(oid)};
   setStatus('저장 요청 접수됨 · 게시를 기다리는 중');void poll();
  }catch(e){setStatus('저장 요청 실패: '+e.message);}
  finally{busy=false;paint();}
 }
 let timer;
 signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 async function poll(){
  if(signal.aborted||!pending)return;
  try{
   const {id,oid}=pending;
   const {assembly}=await getAssembly({item:id});
   if(assembly.officialRequestId===oid){
    load(assembly);setStatus('저장 완료');doc.defaultView.history.replaceState(null,'',navigate({item:id}));
    await refresh();void checkRefs();return;
   }
  }catch{if(signal.aborted)return;}
  if(!signal.aborted)timer=setTimeout(poll,1800);
 }
 load(sceneAssemblyId(item)?(await getAssembly({item})).assembly:null);
 if(item&&!sceneAssemblyId(item))setStatus('기존 조립본은 새 씬 상태 편집기로 가져오지 않아요.');
 await refresh();void checkRefs();void readStories();
 if(!submit)setStatus('현재 권한에서는 조립 흐름을 읽을 수만 있어요.');
}
