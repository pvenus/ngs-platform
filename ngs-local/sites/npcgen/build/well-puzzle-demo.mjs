import {bowlStates,permitsAssemblyPortal,spiritPuzzleType} from './assembly-contract.mjs';
import {createAssemblyOfferingBowl} from './assembly-offering-bowl.mjs';
import {mountMapBackgroundLoop} from './background-playback.mjs';
import {mountAssemblySpiritLens} from './assembly-spirit-lens.mjs';
import {createAssemblySpiritTrail} from './assembly-spirit-trail.mjs';
import {createDecorationPortraitDialog,decorationPortraitCandidates,assemblySpriteBox,applyAssemblySpriteBox,decorationBox,paintDecoration,renderMapDecorations,paintPropDepth,puzzleZOrder} from './assembly-sprite-layout.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {mountAssemblyActor,mountAssemblyPerspective} from './assembly-actor.mjs';
import {createPuzzleRuntime,advancePressMeter,prepareCsharpWater} from './puzzle-state-runtime.mjs';

export const wellDemoId='binari.ritual-well-water-demo';
export const wellDemoTitle='굿상에 물 올리기';
export const spiritDemoId=spiritPuzzleType,spiritDemoTitle='영물 현현';
export const wellAssemblySlots=Object.freeze({table:'제상',bowl:'물그릇',well:'우물 몸체',lid:'우물 뚜껑'});
const has=(ref,field,value)=>({ref,field,value});
const state=(ref,value)=>has(ref,'state',value);

// Resolve one actionable target. A stable ID breaks exact ties, independent of draw or input order.
export function nearestPuzzleInteraction(candidates,distance){
 let chosen=null,best=Infinity;
 for(const row of candidates){
  const n=distance(row.point);
  if(!Number.isFinite(n)||n<0)continue;
  if(n<best||n===best&&row.id<chosen?.id){chosen=row;best=n;}
 }
 return chosen;
}
export function createConditionedPuzzleAction({allowed,completed}){
 let done=false;
 return {ready:()=>!done&&allowed(),isDone:()=>done,reset(){done=false;},activate(){
  if(done||!allowed())return false;
  done=true;completed?.();return true;
 }};
}
const actorTargetDistance=(actor,p)=>actor?.isNear(p.regionId,p.x,p.y)?
 actor.interactionDistance(p.regionId,p.x,p.y):Infinity;

// Design knows how to resolve ports, not which background or prop art will be used.
export const wellRules=[
 {event:'pickup',target:'bowl',require:[state('bowl','altar-empty')],
  effects:[state('bowl','carried-empty')],message:'빈 물그릇을 챙겼어요.'},
 {event:'meter-success',target:'lid',require:[state('lid','closed')],effects:[state('lid','open')],message:'뚜껑이 열렸어요. 인벤토리의 빈 그릇을 우물에 놓으세요.'},
 {event:'drop',target:'well',item:'bowl',require:[state('$item','carried-empty'),{...state('lid','open'),message:'우물 뚜껑을 먼저 열어야 해요.'}],
  effects:[state('$item','carried-filled')],blocked:'인벤토리의 빈 그릇만 사용할 수 있어요.',message:'그릇에 물을 담았어요. 제상의 빈 자리에 놓으세요.'},
 {event:'drop',target:'socket',item:'bowl',require:[state('$item','carried-filled'),state('goal','pending')],
  effects:[state('$item','altar-filled'),state('goal','done')],blocked:'물을 담은 그릇만 올릴 수 있어요.',message:'굿상에 물을 올렸어요. 준비 과업 완료!'},
];
const assembly={
 bindings:{bowl:'water-bowl',well:'back-well',lid:'well-lid',socket:'altar-socket',goal:'offering-goal'},
 entities:[
  {id:'water-bowl',states:bowlStates,initial:'altar-empty'},
  {id:'back-well',states:['ready'],initial:'ready'},
  {id:'well-lid',states:['closed','open'],initial:'closed'},
  {id:'altar-socket',states:['ready'],initial:'ready'},
  {id:'offering-goal',states:['pending','done'],initial:'pending'},
 ],
 positions:{altar:{x:23,y:39},well:{x:78,y:39}},
};
export const makeWellPuzzle=()=>createPuzzleRuntime({...assembly,rules:wellRules});
export const prepareWellPuzzle=definition=>definition?prepareCsharpWater(definition,assembly.bindings):Promise.resolve(makeWellPuzzle);
const meter={target:100,gain:18,decay:16};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
function paintBackground(image,url){
 if(!url){image.removeAttribute('src');image.hidden=true;return;}
 if(image.getAttribute('src')===url)return;
 image.hidden=false;image.src=url;
}
const button=(label,cls)=>{const b=el('button',label,cls);b.type='button';return b;};

export function mountWellPuzzleDemo(host,{signal,rehearsal}={}){
 if(signal.aborted)return;
 const ids=assembly.bindings,points=rehearsal?.positions??assembly.positions,worldSized=Boolean(rehearsal?.artSizes),useActor=Boolean(rehearsal?.graph);
 let actor=null,spirit=false,storyPaused=false;
 const root=el('section',null,'well-demo'),instructions=el('p',useActor?(rehearsal.player?'WASD/방향키 걷기 · Shift 달리기 · Space 공격 · Ctrl 영안 · F 상호작용':'WASD로 8방향 이동 · 포털에 걸어 들어가기 · 프랍 가까이에서 F 또는 그릇 드롭'):'제상이나 우물을 클릭해 대상 선택 · F로 상호작용 시작 · 인벤토리 그릇을 우물이나 제상에 드래그','meta');
 const decorLayer=el('div',null,'map-decoration-layer');
 const scene=el('div',null,'well-demo-scene');
 const portrait=createDecorationPortraitDialog(host,{signal,focusTarget:scene,onChange:open=>actor?.setEnabled(!open&&!storyPaused&&!pressing)});
 scene.tabIndex=0;scene.setAttribute('aria-label','앞마당과 뒤뜰이 있는 테스트 배경');
 const altar=el('div',null,'well-demo-station well-demo-altar'),well=el('div',null,'well-demo-station well-demo-well');
 const socket=button('', 'well-demo-target well-demo-socket'),water=button('', 'well-demo-target well-demo-water');
 const artImages=[];
 const spirits=spiritManifestationLayer(scene,rehearsal?.manifestations??[],rehearsal?.regions??[]);
 const sprinkle=rehearsal?.sprinkle,trailCfg=rehearsal?.trail,epilogue=trailCfg?.epilogue;
 const trail=trailCfg&&createAssemblySpiritTrail({points:trailCfg.points.map(point=>({...point,...point.layout})),onComplete:point=>{if(!restoring){currentSave();rehearsal.onTrailCompleted?.(point);}}});
 const sprinkleVisible=()=>Boolean(sprinkle&&(!sprinkle.requiresSpiritSight||spirit));
 const postOffer=sprinkle?.afterOfferingTriggerId&&createAssemblyOfferingBowl(sprinkle.afterOfferingTriggerId);
 const bowlState=()=>postOffer?.bowlState(runtime.get(ids.bowl).state)??runtime.get(ids.bowl).state;
 const offered=()=>runtime.get(ids.goal).state==='done';
 const reportBowl=(before,after)=>rehearsal?.onPropChanged?.({id:ids.bowl,role:'bowl',regionId:currentRegion,before:{state:before,location:before.startsWith('altar-')?'scene':'inventory'},after:{state:after,location:'inventory'}});
 const sprinkleAction=sprinkle&&createConditionedPuzzleAction({
  allowed:()=>(restoring||sprinkleVisible())&&(postOffer?postOffer.canSprinkle():bowlState()==='carried-filled'),
  completed:()=>{if(!restoring){
   if(postOffer){postOffer.used();reportBowl('carried-filled','carried-empty');}
   currentSave();rehearsal.onPuzzleStepCompleted?.(sprinkle.id);
  }}
 });
 const makeGroundArt=()=>{
  const image=el('img',null,'well-world-sprite assembly-ground-clue');image.alt='';image.draggable=false;image.hidden=true;
  paintPropDepth(image,-10,'puzzle');scene.append(image);return image;
 };
 let epilogueEnabled=false;
 const epilogueAction=epilogue&&createConditionedPuzzleAction({
  allowed:()=>epilogueEnabled,completed:()=>{if(!restoring){currentSave();rehearsal.onPuzzleStepCompleted?.(epilogue.id);}}
 });
 const artForGround=row=>row?.visual?makeGroundGlyph(row.visual):makeGroundArt();
 const sprinkleArt=sprinkle?artForGround(sprinkle):null,trailArt=trailCfg?.points.map(artForGround)??[],epilogueArt=epilogue?artForGround(epilogue):null;
 const syncGround=()=>{
  paintGround(sprinkleArt,sprinkleVisible()?sprinkle:null);
  const cursor=trail?.snapshot();
  for(let i=0;i<trailArt.length;i++){
   const row=trailCfg.points[i],visible=spirit&&!cursor.locked&&i<=cursor.index&&!(cursor.complete&&row.visual==='door-omen');
   trailArt[i].dataset.trailActive=String(visible&&i===cursor.index&&!cursor.complete);
   trailArt[i].dataset.checked=String(i<cursor.index);
   paintGround(trailArt[i],visible?row:null);
  }
  paintGround(epilogueArt,epilogueEnabled&&!epilogueAction?.isDone()?epilogue:null);
 };
 const groundPoint=(row,region)=>{
  const box=assemblySpriteBox({role:'table',layout:{altar:row.layout},asset:row.media?.size,region});
  return {...row.layout,...box};
 };
 function makeGroundGlyph(style){
  const trace=el('span',null,'well-world-sprite assembly-ground-clue assembly-ground-glyph');
  trace.dataset.groundVisual=style;
  const names={'spirit-trace':'바닥에 남은 영혼 자국',footprint:'영안으로 드러난 발자국','door-omen':'문 앞의 불길한 영혼 흔적','gate-puddle':'마을 입구의 고인 물'};
  trace.setAttribute('role','img');trace.setAttribute('aria-label',names[style]);trace.hidden=true;
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
  const foot='M72 68c-10-3-16-11-13-18 2-5 11-6 15-14 3-6 4-18 12-21 9-4 17 2 18 10 1 7-5 14-9 19-9 11-7 16-15 22-3 2-5 3-8 2Z';
  const toes='M83 12c-2-8 5-12 9-6m7 3c4-6 10-2 9 3m5 0c5-4 10 1 5 6m3 1c6-2 8 3 4 6';
  const designs={
   'spirit-trace':['0 0 150 90',[[foot,'body'],[toes+'M37 61c-15-2-24-7-26-12m23 17c-8 8 5 13 27 15m34-2c24-3 39-10 43-19m-7-19c-6-5-12-7-23-9','echo']]],
   footprint:['42 0 86 75',[[foot,'body'],[toes,'echo']]],
   'door-omen':['0 0 150 130',[
    ['M38 109c20-19-9-24 9-44s13-38 32-60c-9 28 28 43 21 66-3 13 13 24 15 43-24 14-56 16-77-5Z','body'],
    ['M43 113c16-5 0-17 11-26 4-5 19-14 20-30 8 5 11 22 9 31m24 17c-14-6-6-22-4-31M27 112c-13-17 15-30 7-42m80 50c17-15 4-40 10-54','echo']]],
   'gate-puddle':['0 0 160 70',[
    ['M9 40C13 25 32 22 52 21c18-1 23-12 45-8 16 3 28 13 49 14 19 3 11 17-5 21-15 4-22 12-44 9-23-4-26 4-47 0-21-3-45-6-41-17Z','body'],
    ['M21 39c23 7 52-3 73-1s26 5 41 1m-87-9c19 2 35-8 48-5','echo']]]
  };
  const [viewBox,shapes]=designs[style];svg.setAttribute('viewBox',viewBox);svg.setAttribute('aria-hidden','true');
  for(const [shape,part] of shapes){
   const line=document.createElementNS(ns,'path');line.setAttribute('d',shape);line.setAttribute('class',part);svg.append(line);
  }
  trace.append(svg);paintPropDepth(trace,-10,'puzzle');scene.append(trace);return trace;
 }
 function paintGround(image,row){
  if(!image)return;
  image.hidden=!row||row.layout.regionId!==currentRegion;
  if(image.hidden)return;
  const region=rehearsal.regions.find(r=>r.id===currentRegion),src=(spirit&&row.media.spirit)||row.media.pixel;
  if(src&&image.getAttribute('src')!==src)image.src=src;
  applyAssemblySpriteBox(image,groundPoint(row,region));
 }
 const addArt=(role,host)=>{const asset=rehearsal?.art?.[role];if(!asset)return null;
  const img=el('img',null,'well-demo-sprite well-demo-sprite-'+role);img.src=asset;img.alt='';img.draggable=false;host.append(img);artImages.push([role,img]);return img;
 };
 const socketText=el('span'),wellText=el('span'),carriedText=el('span');
 const altarArt=el('div',null,'well-demo-sprite-stack'),rimArt=el('div',null,'well-demo-sprite-stack');
 const tableArt=addArt('table',worldSized?scene:altarArt),bowlArt=addArt('bowl',worldSized?scene:altarArt);
 const wellArt=addArt('well',worldSized?scene:rimArt),lidArt=addArt('lid',worldSized?scene:rimArt);
 const worldArt={table:tableArt,bowl:bowlArt,well:wellArt,lid:lidArt};
 if(worldSized){
  scene.classList.add('well-world-sized');for(const [role,img] of Object.entries(worldArt))if(img){img.className='well-world-sprite';img.dataset.role=role;paintPropDepth(img,puzzleZOrder(rehearsal.zOrder,role),'puzzle');}
 }
 if(altarArt.children.length){socket.classList.add('well-demo-has-art');socket.append(altarArt);}
 if(rimArt.children.length){water.classList.add('well-demo-has-art');water.append(rimArt);}
 socket.append(socketText);water.append(wellText);
 altar.append(el('strong','제상'),socket);well.append(el('strong','우물'),water);scene.append(altar,well);
 const controls=el('div',null,'well-demo-controls'),startButton=button('상호작용 (F)','prop-control'),resetButton=button('처음부터','prop-control');
 const inventory=el('section',null,'well-demo-inventory'),inventoryLabel=el('strong','인벤토리'),carried=button('빈 물그릇','prop-control well-demo-item');
 addArt('bowl',carried);carried.append(carriedText);carried.draggable=true;carried.setAttribute('aria-pressed','false');
 inventory.append(inventoryLabel,carried);controls.append(startButton,inventory,resetButton);
 const spiritToggle=button('서진 능력 · OFF','prop-control well-spirit-toggle');
 spiritToggle.setAttribute('aria-label','서진 능력');spiritToggle.setAttribute('aria-pressed','false');
 controls.append(spiritToggle);
 const status=el('p',null,'well-demo-status');status.setAttribute('role','status');
 const meterView=el('section',null,'well-demo-meter');meterView.hidden=true;
 const title=el('strong','뚜껑 열기'),meterHelp=el('span','스페이스 연타');
 const gauge=el('progress');gauge.max=meter.target;gauge.setAttribute('aria-label','뚜껑 열기 게이지');
 const push=button('힘주기','prop-control'),cancel=button('취소','prop-control');
 meterView.append(title,meterHelp,gauge,push,cancel);(rehearsal?scene:well).append(meterView);status.textContent='제상 위의 빈 물그릇을 챙기세요.';
 let currentRegion=rehearsal?.initialRegion;
 const bg=el('img',null,'well-demo-map-bg'),route=el('nav',null,'well-demo-route'),jump=el('select'),portals=el('div',null,'well-play-portals');
 if(rehearsal){
  scene.classList.add('well-demo-map','prop-depth-scene');bg.alt='';bg.draggable=false;bg.addEventListener('error',()=>{bg.hidden=true;});scene.prepend(bg,decorLayer);if(useActor)scene.append(portals);
  const label=el('label','테스트 구역 바로가기');jump.setAttribute('aria-label','테스트 구역 바로가기');
  for(const region of rehearsal.regions){const option=el('option',region.name);option.value=region.id;jump.append(option);}
  label.append(jump);if(!useActor)root.append(label);root.append(route);
 }
 root.append(instructions,scene,controls,status);host.append(root);
 const backgroundEpoch=scene.ownerDocument.defaultView?.performance.now();
 const spiritLens=rehearsal?.bindStoryStage?mountAssemblySpiritLens(scene,{signal,epoch:backgroundEpoch,decorations:Boolean(rehearsal.decorArt)}):null;
 const makeRuntime=rehearsal?.makeRuntime??makeWellPuzzle;
 let runtime=makeRuntime(),selected=null,held=false,dragged=false,progress=0,lastTick,raf=null,pressing=false;
 const history=[];let restoring=true;
 const loaded=rehearsal?.resume;
 for(const action of loaded?.actions??[]){
  if(!['pickup','drop','meter-success'].includes(action?.type)||!Object.values(ids).includes(action.target))continue;
  if(runtime.dispatch(action).ok)history.push(action);
 }
 postOffer?.restore(loaded?.offeringBowl,offered(),rehearsal?.offeringCueSettled===true);
 const currentSave=()=>{if(!restoring)rehearsal?.saveState?.({actions:history,...(postOffer?{offeringBowl:postOffer.snapshot()}:{}),sprinkled:sprinkleAction?.isDone()??false,trail:trail?.snapshot()??null,epilogueEnabled,epilogueDone:epilogueAction?.isDone()??false,sight:spirit});};
 if(loaded?.sprinkled&&postOffer?.snapshot()==='spent'){
  // Replay just the sidecar transition; the C# solution stays completed.
  postOffer.reset();postOffer.restore('held',offered());
  if(sprinkleAction.activate())postOffer.used();
 }else if(loaded?.sprinkled&&!postOffer)sprinkleAction?.activate();
 if(loaded?.trail?.locked===false&&trail){
  trail.unlock();
  for(const p of trailCfg.points.slice(0,loaded.trail.index??0))trail.inspect(p.id,{regionId:p.layout.regionId,spiritSight:true});
 }
 epilogueEnabled=Boolean(loaded?.epilogueEnabled);if(loaded?.epilogueDone)epilogueAction?.activate();
 spirit=loaded?.sight===true;
 restoring=false;
 const tell=msg=>{status.textContent=msg;};
 function placeNode(node,p){node.style.left=p.x+'%';node.style.top=p.y+'%';}
 // World-sized art and targets share scene-relative coordinates. Their
 // station wrappers cover the whole scene, not a second offset origin.
 if(!worldSized){placeNode(altar,points.altar);placeNode(well,points.well);}
 if(rehearsal)meterView.style.setProperty('--well-meter-x',points.well.x+'%');
 function box(role,region){
  return assemblySpriteBox({role,layout:points,attachments:rehearsal.attachments,asset:rehearsal.artSizes?.[role],scale:rehearsal.scale,region});
 }
 const showBackground=mountMapBackgroundLoop(bg,{signal,epoch:backgroundEpoch,paint:paintBackground});
 function paintSight(){
  scene.dataset.spirit=spirit?'on':'off';
  const repaint=(image,normal,alternate)=>{
   const hasAlternate=Boolean(spirit&&alternate&&alternate!==normal);
   const src=hasAlternate?alternate:normal;
   if(image===bg)paintBackground(image,src);
   else if(src&&image.getAttribute('src')!==src)image.src=src;
   image.dataset.sightArt=hasAlternate?'spirit':'normal';
  };
  const region=rehearsal?.regions.find(r=>r.id===currentRegion);
  if(region){
   const pixel=region.pixelSrc??region.src;
   const alt=spirit&&!spiritLens&&region.spiritSrc&&region.spiritSrc!==pixel;
   showBackground(alt?region.spiritSrc:pixel,alt?region.loops?.spiritual:region.loops?.pixel);
   bg.dataset.sightArt=alt?'spirit':'normal';
   spiritLens?.update({enabled:spirit,alternate:region.spiritSrc!==pixel?region.spiritSrc:null,track:region.loops?.spiritual});
  }
  if(rehearsal?.decorArt){
   const placements=rehearsal.graph?.decorations??[];
   renderMapDecorations(decorLayer,placements,rehearsal.decorArt,region,spirit&&!spiritLens,mapDecorPinKey);
   if(spiritLens?.decorations)renderMapDecorations(spiritLens.decorations,placements.filter(row=>row.visibility==='cinematic'),rehearsal.decorArt,region,spirit,mapDecorPinKey);
  }
  spirits.paint(currentRegion,spirit);
  syncGround();
  for(const [role,img] of artImages)repaint(img,rehearsal.art[role],spiritLens&&scene.contains(img)?null:rehearsal.spiritArt?.[role]);
 }
 function setSight(active,{animate=true}={}){
  spirit=active;spiritToggle.textContent=spirit?'서진 능력 · ON':'서진 능력 · OFF';
  spiritToggle.setAttribute('aria-pressed',String(spirit));paintSight();
  actor?.playSight(spirit,{animate});render();
 }
 const toggleSight=()=>{if(!storyPaused&&!pressing)setSight(!spirit);};
 spiritToggle.addEventListener('click',()=>{toggleSight();if(useActor&&!storyPaused)scene.focus({preventScroll:true});},{signal});
 function showRegion(id){
  if(!rehearsal)return;
  const region=rehearsal.regions.find(r=>r.id===id);if(!region)return;
  currentRegion=id;jump.value=id;scene.dataset.region=id;scene.setAttribute('aria-label',region.name);
  paintSight();
  scene.style.aspectRatio=String(region.width/region.height);
  pressing=false;selected=null;
  altar.hidden=points.altar.regionId!==id;well.hidden=points.well.regionId!==id;
  if(worldSized){
   for(const [role,img] of Object.entries(worldArt))if(img)applyAssemblySpriteBox(img,box(role,region));
   applyAssemblySpriteBox(socket,box('table',region));applyAssemblySpriteBox(water,box('well',region));
  }
  if(useActor)portals.replaceChildren(...rehearsal.connections.filter(c=>c.from===id).map(c=>{
   const marker=el('div',null,'well-play-portal'),to=rehearsal.regions.find(r=>r.id===c.to);
   Object.assign(marker.style,{left:c.hit.x/10+'%',top:c.hit.y/10+'%',width:c.hit.width/10+'%',height:c.hit.height/10+'%'});
   marker.dataset.portalId=c.id;marker.dataset.label=to.name;return marker;
  }));
  route.replaceChildren(...rehearsal.connections.filter(c=>!useActor&&c.from===id).map(c=>{
   const to=rehearsal.regions.find(r=>r.id===c.to),link=button('이동: '+to.name,'prop-control');
   link.addEventListener('click',()=>{showRegion(c.to);scene.focus();},{once:true});return link;
  }));
  render();
 }
 jump.addEventListener('change',()=>showRegion(jump.value),{signal});
 function stationCenter(role){
  const p=role==='bowl'||role==='table'?points.altar:points.well;
  const delta=rehearsal?.attachments?.[role],region=rehearsal?.regions.find(r=>r.id===p.regionId);
  const sprite=worldSized&&box(role,region);
  return {regionId:p.regionId,x:sprite?sprite.x:p.x+(delta?.x??0),y:sprite?sprite.y:p.y+(delta?.y??0)};
 }
 function stationNear(role){
  return !useActor||Number.isFinite(actorTargetDistance(actor,stationCenter(role)));
 }
 function selectedAction(){
  const bowl={state:bowlState()},lid=runtime.get(ids.lid);
  const canPickup=bowl.state==='altar-empty',canOpen=lid.state==='closed';
  if(useActor){
   const row=(id,role,label)=>({id,point:stationCenter(role),label});
   const region=rehearsal.regions.find(r=>r.id===currentRegion),active=trail?.active(currentRegion,spirit);
   const canSprinkle=sprinkleVisible()&&sprinkle.layout.regionId===currentRegion&&sprinkleAction.ready();
   return nearestPuzzleInteraction([
    ...(canPickup?[row('pickup','bowl','그릇 줍기')]:[]),
    ...(postOffer?.canPickup()?[row('repick','bowl','물그릇 다시 들기')]:[]),
    ...(canOpen?[row('open',lidArt?'lid':'well','뚜껑 열기')]:[]),
    ...(bowl.state==='carried-empty'&&lid.state==='open'&&!offered()?[row('fill','well','물 담기')]:[]),
    ...(bowl.state==='carried-filled'&&!offered()&&(postOffer||!sprinkleAction||sprinkleAction.isDone())?[row('place','table','물그릇 올리기')]:[]),
    ...(canSprinkle?[{id:sprinkle.id,point:groundPoint(sprinkle,region),label:'물 뿌리기',activate:()=>{
     const done=sprinkleAction.activate();if(done){actor?.playInteraction?.();tell(sprinkle.requiresSpiritSight?'영혼 자국에 물을 부었어요.':'바닥의 프랍 둘레에 물을 뿌렸어요.');}return false;
    }}]:[]),
    ...(active?[{id:active.id,point:groundPoint(active,region),label:active.visual==='door-omen'?'문 앞 영혼 흔적 조사':'발자국 조사',activate:()=>{
     const result=trail.inspect(active.id,{regionId:currentRegion,spiritSight:spirit});
     if(result.ok){tell(result.complete?'마지막 영적 흔적을 확인했어요.':'다음 발자국이 드러났어요.');syncGround();currentSave();}
     return false;
    }}]:[]),
    ...(epilogue?.layout.regionId===currentRegion&&epilogueAction.ready()?[{
      id:epilogue.id,point:groundPoint(epilogue,region),label:'고인물 조사',activate:()=>{
       if(epilogueAction.activate()){tell('고인물을 조사했어요.');syncGround();}
       return false;
      }
    }]:[]),
    ...spirits.candidates(currentRegion,spirit),
    ...decorationPortraitCandidates(rehearsal.graph.decorations,rehearsal.decorArt,currentRegion,spirit,(title,art)=>portrait.show(title,art)),
   ],point=>actorTargetDistance(actor,point));
  }
  if(selected===ids.socket&&canPickup)return {id:'pickup',label:'그릇 줍기'};
  if(selected===ids.well&&canOpen)return {id:'open',label:'뚜껑 열기'};
  return null;
 }
 const waypointOpen=id=>(rehearsal?.canTraverse?.(id)??true)&&permitsAssemblyPortal(rehearsal?.portalConditions,id,role=>runtime.get(ids[role])?.state);
 function render(){
  for(const marker of portals.children){
   const open=waypointOpen(marker.dataset.portalId);marker.dataset.open=String(open);marker.setAttribute('aria-disabled',String(!open));
   marker.title=(open?'포털: ':'잠긴 포털: ')+marker.dataset.label;marker.setAttribute('aria-label',marker.title);
  }
  const bowl={state:bowlState()},lid=runtime.get(ids.lid),done=offered(),action=selectedAction();
  const atAltar=bowl.state.startsWith('altar-'),filled=bowl.state.endsWith('-filled');
  root.dataset.well=lid.state;root.dataset.bowl=filled?'filled':'empty';root.dataset.complete=String(done);
  socket.dataset.state=atAltar?(filled?'filled':'empty'):'vacant';
  socketText.textContent=!atAltar?'빈 그릇 자리':filled?'물 담긴 그릇':'빈 물그릇';
  water.dataset.state=lid.state;wellText.textContent=lid.state==='open'?'열린 우물':'닫힌 뚜껑';
  carried.hidden=atAltar;carriedText.textContent=filled?'물 담긴 그릇':'빈 물그릇';
  if(bowlArt)bowlArt.hidden=!atAltar||(worldSized&&points.altar.regionId!==currentRegion);
  if(lidArt)lidArt.hidden=lid.state==='open'||(worldSized&&points.well.regionId!==currentRegion);
  carried.dataset.state=filled?'filled':'empty';carried.setAttribute('aria-pressed',String(held));
  meterView.hidden=!pressing;
  socket.setAttribute('aria-pressed',String(selected===ids.socket));water.setAttribute('aria-pressed',String(selected===ids.well));
  startButton.disabled=!action||pressing;startButton.textContent=action?'F · '+action.label:'F · 상호작용 시작';
 }
 function command(event){
  const result=runtime.dispatch(event);
  if(result.message)tell(result.message);
  if(result.ok){
   history.push(event);currentSave();
   for(const change of result.changes??[]){
    const role=Object.keys(ids).find(role=>ids[role]===change.id);
    if(role==='bowl'||role==='lid'){
     rehearsal?.onPropChanged?.({...change,role,regionId:currentRegion,
      ...(role==='bowl'&&change.after.state.startsWith('altar-')?{socket:'altar-socket'}:{})});
    }
    if(role==='goal'&&change.after.state==='done')rehearsal?.onCompleted?.();
   }
  }
  return result;
 }
 function interact(){
  if(pressing||storyPaused||portrait.open)return;
  const action=selectedAction();
  if(action?.id==='repick'&&postOffer.pickup()){
   actor?.playInteraction?.();reportBowl('altar-filled','carried-filled');currentSave();
   tell(sprinkle?.requiresSpiritSight?'물그릇을 다시 들었어요. Ctrl로 영안을 켜고 바닥의 자국 가까이에서 F를 누르세요.':'물그릇을 다시 들었어요. 바닥의 프랍 가까이에서 F를 눌러 물을 뿌리세요.');
  }else if(action?.id==='pickup'){if(command({type:'pickup',target:ids.bowl}).ok)actor?.playInteraction?.();}
  else if(action?.id==='open'){progress=0;gauge.value=0;pressing=true;actor?.setEnabled(false);tell('스페이스를 연타하세요. 멈추면 게이지가 줄어요.');wake();}
  else if(action?.id==='fill'||action?.id==='place'){
   if(command({type:'drop',target:action.id==='fill'?ids.well:ids.socket,item:ids.bowl}).ok){held=false;actor?.playInteraction?.();}
  }else if(action?.activate){if(action.activate())tell('영물이 모습을 드러냈어요.');}
  else tell(useActor?'상호작용할 수 있는 프랍 가까이에서 F를 누르세요.':'제상 위의 그릇이나 닫힌 우물을 선택한 뒤 F를 누르세요.');
  render();if(!storyPaused&&!portrait.open&&(pressing||useActor))scene.focus();
 }
 function force(){
  if(!pressing)return;
  progress=advancePressMeter(progress,{presses:1},meter);gauge.value=progress;
  if(progress<meter.target)return;
  const result=command({type:'meter-success',target:ids.lid});pressing=false;actor?.setEnabled(true);
  if(result.ok)actor?.playInteraction?.();render();scene.focus();
 }
 function drop(target){
  if(storyPaused)return;
  if(offered())return;
  if(target===ids.socket&&!postOffer&&sprinkleAction&&!sprinkleAction.isDone()){tell('먼저 물그릇을 들고 바닥의 프랍에 물을 뿌리세요.');return;}
  if(rehearsal&&(target===ids.socket?altar.hidden:well.hidden))return;
  if(useActor&&!stationNear(target===ids.socket?'table':'well')){tell('액터를 대상 가까이 이동한 뒤 그릇을 놓아 주세요.');scene.focus();return;}
  if(pressing){tell('뚜껑 열기를 먼저 끝내거나 취소하세요.');return;}
  if(command({type:'drop',target,item:ids.bowl}).ok){held=false;actor?.playInteraction?.();}
  render();if(useActor)scene.focus();
 }
 for(const [node,id] of [[socket,ids.socket],[water,ids.well]]){
  node.addEventListener('dragover',e=>{if(dragged){e.preventDefault();e.dataTransfer.dropEffect='move';}},{signal});
  node.addEventListener('drop',e=>{e.preventDefault();if(dragged&&e.dataTransfer.getData('text/plain')===ids.bowl)drop(id);dragged=false;},{signal});
  node.addEventListener('click',()=>{if(pressing)return;if(held){drop(id);return;}selected=id;render();if(useActor)scene.focus();},{signal});
 }
 carried.addEventListener('dragstart',e=>{dragged=true;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',ids.bowl);},{signal});
 carried.addEventListener('dragend',()=>{dragged=false;},{signal});
 carried.addEventListener('click',()=>{held=!held;tell(held?'그릇을 선택했어요. 우물이나 그릇 자리를 누르세요.':'그릇 선택을 해제했어요.');render();if(useActor)scene.focus();},{signal});
 startButton.addEventListener('click',interact,{signal});
 push.addEventListener('click',force,{signal});
 function cancelMeter(){pressing=false;actor?.setEnabled(true);tell('뚜껑을 열지 않았어요. F로 다시 시도할 수 있어요.');render();scene.focus();}
 cancel.addEventListener('click',cancelMeter,{signal});
 resetButton.addEventListener('click',()=>{
  pressing=false;setSight(false,{animate:false});
  rehearsal?.resetProgress?.();history.splice(0);epilogueEnabled=false;epilogueAction?.reset();runtime.close?.();runtime=makeRuntime();sprinkleAction?.reset();postOffer?.reset();trail?.reset();selected=null;held=dragged=false;
  tell('제상 위의 빈 물그릇을 챙기세요.');if(actor){actor.setEnabled(true);actor.reset();}else if(rehearsal)showRegion(rehearsal.initialRegion);else render();scene.focus();
 },{signal});
 root.addEventListener('keydown',e=>{
  if(storyPaused||portrait.open)return;
  if(pressing){
   if(e.code==='Space'){e.preventDefault();if(!e.repeat)force();}
   else if(e.code==='Escape'){e.preventDefault();cancelMeter();}
   return;
  }
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.code==='KeyF'||e.key?.toLowerCase()==='f'){e.preventDefault();if(!e.repeat)interact();}
 },{signal});
 function frame(at){
  if(signal.aborted)return;
  raf=null;
  const seconds=Math.min(.1,(at-(lastTick??at))/1000);lastTick=at;
  if(pressing){progress=advancePressMeter(progress,{seconds},meter);gauge.value=progress;raf=requestAnimationFrame(frame);}
 }
 function wake(){if(raf===null){lastTick=undefined;raf=requestAnimationFrame(frame);}}
 signal.addEventListener('abort',()=>{runtime.close?.();cancelAnimationFrame(raf);root.remove();},{once:true});
 if(useActor){
  const camera=mountAssemblyPerspective(scene,controls,rehearsal.graph,signal,meterView,{player:!!rehearsal.player,forceViewport:!!rehearsal.bindStoryStage});
  actor=mountAssemblyActor(scene,{graph:rehearsal.graph,root,signal,onRegion:showRegion,onMove:state=>{camera?.paint(state);spiritLens?.paint();render();rehearsal.onPlayerMove?.(state);},
   player:rehearsal.player,arrows:!!rehearsal.player,onToggleSight:rehearsal.player?toggleSight:undefined,
   canTraverse:edge=>waypointOpen(edge.id)});
  rehearsal.bindStoryStage?.({surface:scene.parentElement,scene,warpTo:destination=>actor.warpTo(destination),
   frameDialogue:lower=>{
    if(lower)scene.dataset.cueFraming='lower';else delete scene.dataset.cueFraming;
    camera?.paint(actor.snapshot());spiritLens?.paint();
   },onCueUnavailable:cue=>{
    if(postOffer?.finishCue(cue.id,offered())){currentSave();render();}
   },onCueComplete:cue=>{
    if(postOffer?.finishCue(cue.id,offered()))tell('제상 가까이에서 F를 눌러 물그릇을 다시 드세요.');
    if(cue.id===trailCfg?.afterTriggerId)trail.unlock();
    if(cue.id===epilogue?.afterTriggerId)epilogueEnabled=true;
    syncGround();currentSave();render();
   },setPaused:value=>{
   storyPaused=value;scene.inert=controls.inert=meterView.inert=value;actor.setEnabled(!value&&!pressing&&!portrait.open);
  }});
  if(!rehearsal.resumePlayer||!actor.warpTo(rehearsal.resumePlayer)){
   showRegion(actor.snapshot().regionId);camera?.paint(actor.snapshot());spiritLens?.paint();rehearsal.onPlayerMove?.(actor.snapshot());
  }
  if(spirit){spiritToggle.textContent='서진 능력 · ON';spiritToggle.setAttribute('aria-pressed','true');actor.playSight(true,{animate:false});}
  if(offered()&&postOffer)rehearsal.onRestoreOffering?.();
 }else if(rehearsal)showRegion(currentRegion);else render();
}

// Shared one-way switch, independent of view mode, map movement and presentation.
export function createSpiritManifestation(){
 const id='spirit';
 const runtime=createPuzzleRuntime({bindings:{spirit:id},entities:[{id,states:['veiled','manifested'],initial:'veiled',location:'scene'}],
  rules:[{event:'manifest',target:'spirit',require:[has('spirit','state','veiled')],effects:[has('spirit','state','manifested')]}]});
 return {
  state:()=>runtime.get(id).state,
  visible:sight=>Boolean(sight||runtime.get(id).state==='manifested'),
  activate:({sight,near})=>{
   if(!sight||!near)return null;
   const before=runtime.get(id);if(before.state!=='veiled')return null;
   const result=runtime.dispatch({type:'manifest',target:id});
   return result.ok?{before,after:runtime.get(id)}:null;
  },
 };
}
function spiritManifestationLayer(scene,configs,regions){
 if(!configs.length)return {paint(){},candidates(){return [];}};
 const layer=el('div',null,'map-decoration-layer spirit-manifestation-layer');
 scene.append(layer);
 const targets=configs.map(cfg=>{
  const badge=el(cfg.media?'img':'span',cfg.media?null:'✦','map-decor-sprite spirit-manifestation-prop');
  badge.dataset.manifestationId=cfg.id??'preview';badge.hidden=true;
  if(cfg.media){badge.alt='';badge.draggable=false;}
  paintPropDepth(badge,puzzleZOrder(cfg.zOrder,'spirit'),'spirit');
  layer.append(badge);return {cfg,badge,model:createSpiritManifestation()};
 });
 function paint(regionId,sight){
  const region=regions.find(r=>r.id===regionId);
  for(const {cfg,badge,model} of targets){
   const visible=cfg.point.regionId===regionId&&model.visible(sight);
   badge.dataset.state=model.state();badge.dataset.view=sight?'cinematic':'pixel';
   if(cfg.media){
    const row={visibility:'both',anchor:{x:cfg.point.x*10,y:cfg.point.y*10},scale:cfg.scale,zOrder:puzzleZOrder(cfg.zOrder,'spirit')};
    paintDecoration(badge,visible?decorationBox(row,cfg.media,region,sight):null,'spirit');
   }else{
    badge.hidden=!visible;badge.style.left=cfg.point.x+'%';badge.style.top=cfg.point.y+'%';
   }
  }
 }
 function candidates(regionId,sight){
  if(!sight)return [];
  const region=regions.find(r=>r.id===regionId);
  return targets.flatMap(({cfg,badge,model},index)=>{
   if(cfg.point.regionId!==regionId||badge.hidden||model.state()!=='veiled')return [];
   // A manifestation PNG uses a bottom-center anchor, while a plain badge uses its placement point.
   const sprite=cfg.media?decorationBox({visibility:'both',anchor:{x:cfg.point.x*10,y:cfg.point.y*10},scale:cfg.scale},cfg.media,region,sight):null;
   const point={...cfg.point,y:cfg.point.y-(sprite?.height??0)/2};
   return [{id:'spirit:'+(cfg.id??index),point,label:'영물 현현',activate(){
    const result=model.activate({sight,near:true});
    if(!result)return false;
    cfg.onReveal?.(result);paint(regionId,sight);return true;
   }}];
  });
 }
 return {paint,candidates};
}
export function mountSpiritManifestation(host,{signal,rehearsal}){
 if(signal?.aborted)return;
 const root=el('section',null,'well-demo spirit-manifestation-demo');
 const scene=el('div',null,'well-demo-scene'),regionArt=el('img',null,'well-demo-map-bg'),decor=el('div',null,'map-decoration-layer');
 const controls=el('div',null,'well-demo-controls'),switchSight=button('서진 능력 · OFF','prop-control well-spirit-toggle');
 const engage=button('상호작용 (F)','prop-control'),story=el('p',null,'well-demo-status');
 scene.tabIndex=0;scene.setAttribute('aria-label','영물 현현 플레이');
 story.setAttribute('role','status');if(!rehearsal)story.textContent='서진 능력을 켜고 F로 상호작용한 뒤, 능력을 꺼서 결과를 확인하세요.';
 if(rehearsal){scene.classList.add('well-demo-map','prop-depth-scene');regionArt.alt='';regionArt.draggable=false;regionArt.addEventListener('error',()=>{regionArt.hidden=true;});scene.append(regionArt,decor);}
 const backgroundEpoch=scene.ownerDocument.defaultView?.performance.now();
 const spiritLens=rehearsal?.bindStoryStage?mountAssemblySpiritLens(scene,{signal,epoch:backgroundEpoch,decorations:Boolean(rehearsal.decorArt)}):null;
 const showBackground=mountMapBackgroundLoop(regionArt,{signal,epoch:backgroundEpoch,paint:paintBackground});
 const point=rehearsal?.point??{regionId:'test',x:50,y:56};
 const layers=spiritManifestationLayer(scene,rehearsal?.manifestations??[{...rehearsal,point}],rehearsal?.regions??[]);
 let sight=false,actor,storyPaused=false,regionId=rehearsal?.graph.startRegionId??'test';
 const portrait=createDecorationPortraitDialog(host,{signal,focusTarget:scene,onChange:open=>actor?.setEnabled(!open&&!storyPaused)});
 const display=()=>{
  switchSight.textContent='서진 능력 · '+(sight?'ON':'OFF');switchSight.setAttribute('aria-pressed',String(sight));
  scene.dataset.region=regionId;
  const region=rehearsal?.regions.find(r=>r.id===regionId);
  if(region){
   const pixel=region.pixelSrc??region.src;
   const url=sight&&!spiritLens?region.spiritSrc??region.src:pixel;
   showBackground(url,sight&&!spiritLens&&region.spiritSrc?region.loops?.spiritual:region.loops?.pixel);
   regionArt.dataset.sightArt=sight&&!spiritLens?'spirit':'normal';scene.style.aspectRatio=String(region.width/region.height);
   spiritLens?.update({enabled:sight,alternate:region.spiritSrc!==pixel?region.spiritSrc:null,track:region.loops?.spiritual});
   if(rehearsal.decorArt){
    const placements=rehearsal.graph.decorations??[];
    renderMapDecorations(decor,placements,rehearsal.decorArt,region,sight&&!spiritLens,mapDecorPinKey);
    if(spiritLens?.decorations)renderMapDecorations(spiritLens.decorations,placements.filter(row=>row.visibility==='cinematic'),rehearsal.decorArt,region,sight,mapDecorPinKey);
   }
  }
  scene.dataset.spirit=sight?'on':'off';layers.paint(regionId,sight);
 };
 const activate=()=>{
  if(storyPaused||portrait.open)return;
  const candidates=[...layers.candidates(regionId,sight),
   ...decorationPortraitCandidates(rehearsal?.graph.decorations,rehearsal?.decorArt,regionId,sight,(title,art)=>portrait.show(title,art))];
  const target=nearestPuzzleInteraction(candidates,p=>actor?actorTargetDistance(actor,p):0);
  if(target?.activate())story.textContent='영물이 모습을 드러냈어요.';
 };
 const toggleSight=()=>{if(!storyPaused){sight=!sight;display();actor?.playSight(sight);}};
 switchSight.setAttribute('aria-label','서진 능력');switchSight.addEventListener('click',()=>{toggleSight();if(!storyPaused)scene.focus({preventScroll:true});},{signal});
 engage.addEventListener('click',()=>{activate();if(!portrait.open)scene.focus({preventScroll:true});},{signal});
 root.addEventListener('keydown',ev=>{
  if(!storyPaused&&!ev.repeat&&!ev.ctrlKey&&!ev.metaKey&&!ev.altKey&&(ev.code==='KeyF'||ev.key?.toLowerCase()==='f')){ev.preventDefault();activate();}
 },{signal});
 controls.append(switchSight,engage);root.append(scene,controls,story);host.append(root);
 if(rehearsal){
  const camera=mountAssemblyPerspective(scene,controls,rehearsal.graph,signal,undefined,{player:!!rehearsal.player,forceViewport:!!rehearsal.bindStoryStage});
  actor=mountAssemblyActor(scene,{graph:rehearsal.graph,root,signal,player:rehearsal.player,arrows:!!rehearsal.player,onToggleSight:rehearsal.player?toggleSight:undefined,onRegion:id=>{regionId=id;display();},onMove:state=>{camera?.paint(state);spiritLens?.paint();rehearsal.onPlayerMove?.(state);}});
  rehearsal.bindStoryStage?.({surface:scene.parentElement,scene,warpTo:destination=>actor.warpTo(destination),setPaused:value=>{
   storyPaused=value;scene.inert=controls.inert=value;actor.setEnabled(!value&&!portrait.open);
  }});
  camera?.paint(actor.snapshot());spiritLens?.paint();rehearsal.onPlayerMove?.(actor.snapshot());
 }
 display();signal?.addEventListener('abort',()=>root.remove(),{once:true});if(!storyPaused)scene.focus({preventScroll:true});
}
