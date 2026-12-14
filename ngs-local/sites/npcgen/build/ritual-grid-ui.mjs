import {readPuzzleProduction} from './puzzle-production-ui.mjs';
import {appliedRecipeGraphics,puzzleDesigns,puzzleProductionFrom,recipeDesign} from './puzzle-production-contract.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {decorationsLoader,propImageVariantArt} from './assembly-sprite-layout.mjs';
import {fileUpdateType,fileUpdateSchema,validFileUpdate} from './file-update-envelope.mjs';
import {runtimeMapStartRoot} from './map-start-contract.mjs';
import {ritualAssemblyTarget,ritualExternalType,validRitualAssembly} from './ritual-assembly-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {readMapLayer,projectMapLayerSnapshot} from './map-layer-source.mjs';
import {preview} from './map-start-ui.mjs';
import {newResonancePrologue} from './binari-resonance-prologue.mjs';
import {decodeBackgroundPropMask} from './prop-package-contract.mjs';
import {backgroundMapExtraHitsFoot,backgroundPropPerspectiveRow,createBackgroundPropInteraction,isBackgroundPlacementProp} from './background-layer-placement-contract.mjs';
import {aimAt,assembleRitualDraft,composeRitualAssembly,inspectRitualPlacement,makeRitualPlacement,ritualCollision,ritualEffects,ritualGrid,ritualKinds,setRitualPieceInput} from './ritual-grid.mjs';

const names={bell:'방울',candle:'초',relay:'울림 변환 프랍',blocker:'방해 프랍',goal:'집결점',out:'출구',in:'유입'};
const ink={bell:'#ffd566',candle:'#c7d9ff',relay:'#d99eff',blocker:'#ff7785',goal:'#6de6c5',out:'#7199f3',in:'#9ba8ff'};
const nf=n=>n.toFixed(1);
const qs=(projectId,q={})=>new URLSearchParams({projectId,...q});
function el(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
function button(text,action){const b=el('button',text);b.type='button';b.onclick=action;return b;}
function field(label,input){const wrap=el('label',label+' ');wrap.append(input);return wrap;}
function choose(rows,value,change){
 const t=el('select');for(const [id,name] of rows){const opt=el('option',name);opt.value=id;t.append(opt);}
 if(value!=null)t.value=value;t.onchange=()=>change(t.value);return t;
}
function numeric(value,step,lo,hi,change){
 const n=el('input');n.type='number';n.step=step;n.min=lo;n.max=hi;n.value=value;n.style.width='5.7em';
 n.onchange=()=>{if(n.value.trim()!==''&&Number.isFinite(n.valueAsNumber)&&n.valueAsNumber>=lo&&n.valueAsNumber<=hi)change(n.valueAsNumber);else n.value=value;};
 return n;
}
const styles={
 bar:'display:flex;align-items:center;gap:.55rem;flex-wrap:wrap;margin:.7rem 0;',
 table:'padding:.8rem;background:var(--surface, #172132);border:1px solid #617695;border-radius:9px;margin-block:.75rem;',
 map:'position:relative;overflow:hidden;border-radius:8px;border:1px solid #4b5b77;min-width:0;',
 maps:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(18rem,100%),1fr));gap:.8rem;margin-block:1rem;',
};
function block(style,text){const n=el('div',text);n.style.cssText=style;return n;}
const phaseColor=m=>m.delta>.05?'#68e2bd':m.delta<-.05?'#b88cff':'#ffd365';
const markerOf=node=>node.kind==='in'?'IN':node.kind==='out'?'OUT':(names[node.kind]??'')+' '+node.id;
const labelNodes=(rows)=>rows.map(p=>[p.id,markerOf(p)]);

export async function loadRitualGeometry({request,projectId,signal,start}){
 const maps=new Map(), maskCache=new Map();
 const read=(path,query)=>request(path+'?'+query,{signal});
 for(const pin of start.content.layers){
  const latest=await readMapLayer({read,projectId,bundleId:pin.bundleId});
  if(!latest||latest.binding.placementRevision<pin.placementRevision||
     latest.binding.placementRevision===pin.placementRevision&&latest.binding.placementOfficialRequestId!==pin.placementOfficialRequestId)
   throw Error('현재 상세 레이어를 불러올 수 없어요.');
  const snapshot=start.snapshots?.[pin.bundleId];
  const current=latest.binding.placementOfficialRequestId===pin.placementOfficialRequestId&&projectMapLayerSnapshot(snapshot,pin);
  const image=hash=>current?'/api/map-start?'+qs(projectId,{image:hash}):'/api/background-layers?'+qs(projectId,{assetSha256:hash});
  const props=[];
  for(const layer of latest.plan.layers){
   const row=latest.placement.content.assets.find(x=>x.id===layer.id);
   if(!row?.visible||!isBackgroundPlacementProp(row.id)||(!layer.depth&&!layer.fullCollision))continue;
   let pending=maskCache.get(layer.sha256);
   if(!pending){
    pending=(async()=>{
     const response=await fetch(image(layer.sha256),{signal});
     if(!response.ok)throw Error('프랍 충돌 원본을 읽을 수 없어요: '+layer.id);
     return decodeBackgroundPropMask(new Uint8Array(await response.arrayBuffer()),layer.imageWidth,layer.imageHeight);
    })();
    maskCache.set(layer.sha256,pending);
   }
   props.push(async()=>{
    const interaction=createBackgroundPropInteraction(row,await pending);
    if(!interaction)throw Error('프랍 충돌 설정을 읽을 수 없어요: '+layer.id);
    return foot=>interaction.collidesWithActor(foot,backgroundPropPerspectiveRow(layer.perspective,row,foot.y),latest.plan.collisionOverrides?.clearances);
   });
  }
  const masks={extra:backgroundMapExtraHitsFoot,props:await Promise.all(props.map(load=>load()))};
  maps.set(pin.bundleId,{pin:latest.binding,title:latest.set.title??snapshot?.title??pin.bundleId,image,
   grid:ritualGrid(latest.plan,ritualCollision(latest,masks))});
 }
 return maps;
}

export async function mountRitualGrid({detail,request,projectId,signal,submit=null}){
 const root=el('section');root.setAttribute('aria-label','울림 퍼즐 배치');
 const status=el('p','시작 맵과 상세 레이어를 확인하는 중이에요.');status.setAttribute('role','status');
 const body=el('div');
 root.append(el('h3','울림 퍼즐 배치'),status,body);detail.replaceChildren(root);
 const say=t=>{status.textContent=t;};
 let start,portals,head,headChecked=false,meta,state,grids,compiled,result,packageState,composed,currentPuzzle,selected=null,mode=null,focus=null,showField=true,showBlueprint=false,slice=1;
 try{
  const path='/api/map-start?';
  [{startMap:start},{mapPortals:portals}]=await Promise.all([
   request(path+qs(projectId),{signal}),request(path+qs(projectId,{portals:'1'}),{signal}),
  ]);
  if(signal?.aborted)return;
  if(!start?.content?.layers?.length||!portals)throw Error('게시된 시작 맵과 이동 연결이 필요해요.');
  // Load and validate every selected map from the same start-map list. Nothing
  // in the editor knows an old map ID or a fixed number of maps or slots.
  meta=await loadRitualGeometry({request,projectId,signal,start});
  if(signal?.aborted)return;
  grids=new Map([...meta].map(([id,m])=>[id,m.grid]));
  state=makeRitualPlacement(start,portals,[...meta.values()].map(m=>m.pin));
  say('격자에 놓고, 출구나 다른 초를 연결해 울림을 확인하세요.');
 }catch(e){if(!signal?.aborted)say(e.message);return;}
 const context={start,portals,grids};
 let catalogue=null;
 try{catalogue=await readPuzzleProduction(request,projectId,signal);}catch{}
 const byName=(title)=>[...meta].find(([,m])=>m.title.includes(title))?.[0]??'';
 const roles={gate:byName('폐가 입구'),front:byName('폐가 앞마당'),back:byName('폐가 뒷마당')};
 const variants=role=>(catalogue?.content.recipes??[]).filter(row=>recipeDesign(row)?.role===role);
 const choices=Object.fromEntries(puzzleDesigns.map(spec=>[spec.role,'']));
 const requiredRoles=['bell','candle','blocker','goal'];
 let selectedMap=false;
 let art=[];
 try{const list=await request('/api/prop-workspace?'+qs(projectId),{signal});if(Array.isArray(list.props))art=list.props;}catch{}
 if(signal?.aborted)return;
 const graphicLoader=decorationsLoader(request,projectId),assets=new Map(),loading=new Set();
 function loadArt(pin){
  const k=pin?.propId+':'+pin?.revision+':'+pin?.sha256;
  if(!pin||assets.has(k)||loading.has(k))return;
  loading.add(k);
  void graphicLoader.load([{prop:pin}]).then(cache=>{
   const a=cache.get(mapDecorPinKey(pin));
   assets.set(k,propImageVariantArt(a)?.pixel??a?.pixel??null);
   if(!signal?.aborted)render();
  }).catch(()=>assets.set(k,null)).finally(()=>loading.delete(k));
 }
 function graphicAsset(pin){
  if(!pin)return null;
  const k=pin.propId+':'+pin.revision+':'+pin.sha256;
  loadArt(pin);return assets.get(k)??null;
 }

 const externalResults=new Map();
 packageState=assembleRitualDraft(null,state);currentPuzzle=packageState.puzzles[0].id;
 const readHead=async()=> (await request('/api/map-start?'+qs(projectId,{ritual:'1'}),{signal})).ritualAssembly??null;
 try{
  head=await readHead();headChecked=true;
  if(head&&validRitualAssembly(head.content,start,portals)){
   composeRitualAssembly(head.content,{start,portals,grids});
   packageState=structuredClone(head.content);currentPuzzle=packageState.puzzles[0].id;selectedMap=true;
   say('게시된 울림 퍼즐 r'+head.revision+'을 열었어요.');
  }else if(head)say('게시된 울림 퍼즐과 현재 맵 리비전이 달라 자동 적용하지 않았어요.');
 }catch{say('게시 조회가 준비되지 않았어요. 초안은 편집하고 내보낼 수 있어요.');}
 if(signal?.aborted)return;

 const storageKey='ngs:ritual-assembly-draft:'+projectId+':'+start.officialRequestId+':'+portals.officialRequestId;
 const draftVersion=()=>{
  try{return JSON.parse(localStorage.getItem(storageKey)??'null');}catch{return null;}
 };
 const saved=draftVersion();
 let stale=false;
 if(saved){
  try {composeRitualAssembly(saved,context);packageState=saved;currentPuzzle=saved.puzzles[0].id;selectedMap=!!saved.production;say('이 브라우저에 저장한 조립 퍼즐 초안을 불러왔어요.');}
  catch {stale=true;say('상세 레이어가 갱신됐어요. 이전 초안은 덮어쓰지 않았습니다.');}
 }
 function resolve(){
  const entry=packageState.puzzles.find(p=>p.id===currentPuzzle)??packageState.puzzles[0];
  currentPuzzle=entry.id;state=entry.placement;
  composed=composeRitualAssembly(packageState,context,externalResults);
  compiled=composed.instances.get(currentPuzzle);result=composed.results.get(currentPuzzle);
 }
 function update(change,success){
  const backup=structuredClone(packageState);
  try{change();resolve();if(success)say(success);}
  catch(e){packageState=backup;resolve();say(e.message);}
  render();
 }
 function setPiece(id,key,value){
  update(()=>setRitualPieceInput(state,id,key,value));
 }
 function hitMap(map,cursor){
  const grid=grids.get(map),n=compiled.nodes.get(selected);
  if(mode==='move'&&n){
   if(n.map!==map){say('이 프랍의 맵은 설계도 역할에 연결돼 있어요. 같은 맵에서 옮겨주세요.');return;}
   const p=grid.snap({...cursor,h:n.at.h},state.rules.grid);
   if(!p){say('그리드 안의 칸을 선택하세요.');return;}
   const at=grid.toGround(p);
   if(n.kind!=='blocker'&&grid.wall(at)){say('이 높이에서는 맵 프랍과 겹쳐요. 다른 칸을 선택하세요.');return;}
   if(state.pieces.some(x=>x.id!==n.id&&x.active&&x.map===map&&
      Math.hypot(grid.toGround(x).x-at.x,grid.toGround(x).z-at.z)<state.rules.grid*.3&&Math.abs(x.h-p.h)<.25)){
    say('같은 높이에 프랍이 있어요.');return;
   }
   mode=null;
   update(()=>Object.assign(state.pieces.find(x=>x.id===n.id),p),'그리드 위치를 바꿨어요.');
   return;
  }
  selected=nearest(map,cursor)?.id??null;render();
 }
 const project=(map,p)=>{
  const at=grids.get(map).toImage(p);if(!at)return null;
  const next=grids.get(map).toGround({x:at.x+100,y:at.y});
  return {x:at.x,y:at.y-p.h*100/Math.max(.01,Math.abs(next.x-p.x))*meta.get(map).grid.plan.canvas.width/meta.get(map).grid.plan.canvas.height};
 };
 function nearest(map,cursor){
  return [...compiled.nodes.values()].filter(n=>n.map===map)
   .map(n=>({n,p:project(map,n.at)})).filter(({p})=>p&&Math.hypot(p.x-cursor.x,p.y-cursor.y)<41)
   .sort((a,b)=>Math.hypot(a.p.x-cursor.x,a.p.y-cursor.y)-Math.hypot(b.p.x-cursor.x,b.p.y-cursor.y))[0]?.n;
 }
 const cellCache=new Map();
 function cells(map,step){
  const key=map+':'+step;
  if(!cellCache.has(key)){if(cellCache.size>40)cellCache.clear();cellCache.set(key,grids.get(map).cells(step));}
  return cellCache.get(key);
 }
 function canvas(map){
  const layer=el('canvas');layer.width=960;layer.height=540;
  layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:300;cursor:crosshair;';
  layer.setAttribute('aria-label',meta.get(map).title+' 울림 그리드');
  const ctx=layer.getContext('2d');
  ctx.scale(.96,.54);
  ctx.fillStyle='#040d1b77';ctx.fillRect(0,0,1000,1000);
  const dot=(p,r)=>ctx.fillRect(p.x-r,p.y-r,r*2,r*2);
  const line=(points,c,w,dash=[])=>{
   const good=points.filter(Boolean);if(good.length<2)return;
   ctx.strokeStyle=c;ctx.lineWidth=w;ctx.setLineDash(dash);ctx.beginPath();
   ctx.moveTo(good[0].x,good[0].y);for(const p of good.slice(1))ctx.lineTo(p.x,p.y);ctx.stroke();ctx.setLineDash([]);
  };
  if(showField){
   const step=Math.max(state.rules.grid,1.0);
   for(const {p} of cells(map,step)){
    const wave=result.field(map,{...p,h:slice});if(wave.raw<.1)continue;
    const a=project(map,{x:p.x-step*.49,z:p.z-step*.49,h:slice});
    const b=project(map,{x:p.x+step*.49,z:p.z+step*.49,h:slice});
    if(!a||!b)continue;
    ctx.fillStyle=phaseColor(wave);ctx.globalAlpha=Math.min(.56,wave.raw/120);
    ctx.fillRect(a.x,Math.min(a.y,b.y),b.x-a.x,Math.abs(b.y-a.y));ctx.globalAlpha=1;
   }
  }
  for(const {at,blocked} of cells(map,state.rules.grid)){ctx.fillStyle=blocked?'#ff7a8599':'#c6daed88';dot(at,blocked?3.2:2.4);}
  for(const segment of result.segments.values()){
   const a=compiled.nodes.get(segment.from),b=compiled.nodes.get(segment.to);
   if(a.map!==map||b.map!==map)continue;
   const end=segment.reason?segment.at:1;
   const path=t=>project(map,{x:a.at.x+(b.at.x-a.at.x)*t,z:a.at.z+(b.at.z-a.at.z)*t,h:a.at.h+(b.at.h-a.at.h)*t});
   const points=(lo,hi)=>Array.from({length:15},(_,i)=>path(lo+(hi-lo)*i/14));
   const color=segment.reason?'#ff7387':segment.wave.raw>.05?phaseColor(segment.wave):'#9ab6cc88';
   line(points(0,end),color,3+Math.min(7,segment.wave.net/10));
   if(segment.reason){
    line(points(end,1),'#ff899577',3,[8,5]);
    if(segment.at>0){ctx.fillStyle=color;const p=path(end);if(p)dot(p,6);}
   }else{
    const p=path(.68),q=path(.63);
    if(p&&q){
     const d=Math.atan2(p.y-q.y,p.x-q.x);line([q,p,{x:p.x-Math.cos(d-.47)*18,y:p.y-Math.sin(d-.47)*18}],color,4);
    }
   }
  }
  for(const n of compiled.nodes.values())if(n.map===map){
   const p=project(map,n.at);if(!p)continue;
   const floor=project(map,{...n.at,h:0});
   line([floor,p],'#d0e4fa88',2);
   if(n.kind==='bell'&&n.active){
    const theta=n.heading/360*2*Math.PI;
    line([p,project(map,{...n.at,x:n.at.x+Math.cos(theta)*1.1,z:n.at.z+Math.sin(theta)*1.1})],ink.bell,5);
   }
   const activeGoal=result.goals.get(n.id),candle=result.io.get(n.id)?.candle;
   const visible=candle?candle.detected:n.active;
   ctx.fillStyle=n.id===selected?'white':candle&&visible?'#ffd475':ink[n.kind];ctx.globalAlpha=visible?1:.4;
   ctx.fillRect(p.x-21,p.y-23,42,46);ctx.globalAlpha=1;
   ctx.fillStyle='#101b2a';ctx.font='bold 22px sans-serif';ctx.textAlign='center';
   ctx.fillText(n.kind==='out'?'OUT':n.kind==='in'?'IN':n.id,p.x,p.y+8);
   if(candle?.detected){
    ctx.fillStyle='#ffd475';ctx.beginPath();ctx.moveTo(p.x,p.y-44);ctx.quadraticCurveTo(p.x+17,p.y-27,p.x,p.y-24);ctx.quadraticCurveTo(p.x-17,p.y-27,p.x,p.y-44);ctx.fill();
   }
   if(activeGoal){ctx.fillStyle='#fff';ctx.fillText(nf(activeGoal.wave.net)+' / '+activeGoal.required,p.x,p.y-31);}
  }
  layer.onclick=e=>{
   const b=layer.getBoundingClientRect();
   hitMap(map,{x:1000*(e.clientX-b.left)/b.width,y:1000*(e.clientY-b.top)/b.height});
  };
  return layer;
 }
 function dependencies(){
  const panel=block(styles.table);
  panel.append(el('h4','가져온 퍼즐 사이 연결'));
  for(const row of composed.applied){
   const rule=row.rule;
   panel.append(el('p',rule.sources.map(x=>x.puzzle+(x.goal?' / '+x.goal:' 완료')).join(rule.mode==='all'?' + ':' 또는 ')+
    ' → '+rule.targetPuzzle+' / '+rule.target+(rule.active?' 활성':' 해제')+' · '+(row.applied?'적용 중':'조건 대기')));
  }
  if(!composed.applied.length)panel.append(el('p','이 설계도에 연결된 외부 결과가 없어요.'));
  return panel;
 }
 function blueprint(){
  const root=block(styles.table);
  root.append(el('h4','블루프린트 · 프랍 입출력'),el('p',packageState.production?
   '가져온 퍼즐의 내부 연결입니다. 이 화면에서는 배치만 바꿀 수 있어요.':'출력 단자를 누른 뒤 입력 단자를 선택하세요. 포털 통과선은 맵의 이동 연결을 그대로 사용합니다.'));
  const ids=new Set(state.pieces.map(n=>n.id));
  for(const [from,to] of compiled.links){if(!from.startsWith('out:')||state.links.some(l=>l.to===from)){ids.add(from);ids.add(to);}}
  // Show unconnected portal terminals as selectable nodes, too.
  for(const n of compiled.nodes.values())if(n.kind==='in'||n.kind==='out')ids.add(n.id);
  const nodes=[...compiled.nodes.values()].filter(n=>ids.has(n.id));
  const lanes=[...new Set(nodes.map(n=>n.map))], ordered=new Map(), coords=new Map();
  const width=260,height=104,pitch=125,gap=80;
  const frame=block('position:relative;overflow:auto;max-height:36rem;background:#0d1523;border:1px solid #30445d;border-radius:8px;');
  const board=block('position:relative;min-width:100%;');
  const plannedHeight=Math.max(145,...lanes.map(m=>nodes.filter(n=>n.map===m).length*pitch+38));
  board.style.width=Math.max(320,lanes.length*(width+gap))+'px';board.style.height=plannedHeight+'px';
  root.append(frame);frame.append(board);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('width','100%');svg.setAttribute('height','100%');
  svg.style.cssText='position:absolute;inset:0;pointer-events:none;';
  board.append(svg);
  for(const [i,map] of lanes.entries()){
   const left=12+i*(width+gap);
   const title=block('position:absolute;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;top:8px;font-size:12px;font-weight:bold;',meta.get(map).title);
   title.style.left=left+'px';title.style.width=width+'px';board.append(title);
   ordered.set(map,nodes.filter(n=>n.map===map));
   ordered.get(map).forEach((n,j)=>{
    const top=36+j*pitch;
    coords.set(n.id,{left,top});
    const card=block('position:absolute;box-sizing:border-box;padding:7px;border:1px solid #5e7493;background:#192a40;border-radius:7px;');
    card.style.cssText+='left:'+left+'px;top:'+top+'px;width:'+width+'px;height:'+height+'px;';
    if(n.id===selected)card.style.borderColor='white';
    const title=button(markerOf(n),()=>{selected=n.id;render();});
    title.style.cssText='font-weight:700;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    card.append(title);
    const io=result.io.get(n.id),goal=result.goals.get(n.id);
    const row=block('display:flex;gap:.4rem;justify-content:space-between;margin-top:7px;','');
    const input=['bell','candle','relay','goal','out'].includes(n.kind);
    const output=['bell','candle','relay','in','blocker'].includes(n.kind);
    if(input){
     row.append(el('span','● 입력 '+nf(io?.input.net??0)));
    }
    if(output)row.append(el('span',n.kind==='blocker'?'통과 '+nf(n.transmission*100)+'% ●':'출력 '+nf(io?.output.net??0)+' ●'));
    if(goal)row.append(el('span',goal.ready?'성공 신호':'대기'));
    const edge=result.segments.get(n.id),candle=result.io.get(n.id)?.candle;
    const note=el('div',candle?(candle.detected?'감지됨':'미감지')+(edge?.reason?' · '+edge.reason:''):edge?.reason??(n.active?'':'비활성'));
    note.style.cssText='margin-top:5px;font-size:12px;color:#ff95ac;';
    card.append(row,note);board.append(card);
   });
  }
  const path=(a,b,tint,portal,dashed)=>{
   const p=document.createElementNS('http://www.w3.org/2000/svg','path');
   const ax=a.left+width,ay=a.top+57,bx=b.left,by=b.top+57;
   const slack=Math.max(30,Math.abs(bx-ax)/2);
   const curve=ax<bx?'C '+(ax+slack)+' '+ay+' '+(bx-slack)+' '+by+' '+bx+' '+by:
    'C '+(ax+30)+' '+(ay+55)+' '+(bx-28)+' '+(by-50)+' '+bx+' '+by;
   p.setAttribute('d','M '+ax+' '+ay+' '+curve);p.setAttribute('fill','none');p.setAttribute('stroke',tint);
   p.setAttribute('stroke-width',portal?'2':'4');
   if(portal||dashed)p.setAttribute('stroke-dasharray','6 4');
   svg.append(p);
  };
  for(const edge of result.segments.values()){
   const a=coords.get(edge.from),b=coords.get(edge.to);
   if(a&&b)path(a,b,edge.reason?'#ff7896':edge.wave.raw>0?phaseColor(edge.wave):'#6783a4',
    compiled.nodes.get(edge.from).map!==compiled.nodes.get(edge.to).map,Boolean(edge.reason));
  }
  for(const link of state.modifiers){const a=coords.get(link.from),b=coords.get(link.to);if(a&&b)path(a,b,'#f09ad1',false,true);}
  if(!nodes.length)root.append(el('p','그리드에 프랍을 놓으면 단자가 생겨요.'));
  return root;
 }
 let pendingSave=null, sending=false, poll=null, repeatKey=null;
 signal?.addEventListener('abort',()=>clearTimeout(poll),{once:true});
 async function checkPublished(){
  if(!pendingSave||signal?.aborted)return;
  try{
   const actual=await readHead();
   if(signal?.aborted)return;
   if(actual?.revision===pendingSave.baseRevision+1&&JSON.stringify(actual.content)===pendingSave.wire||
     actual?.revision===pendingSave.baseRevision+1&&deepStable(actual.content)===pendingSave.canonical){
    head=actual;pendingSave=null;say('공식 조립 배치 r'+head.revision+'이 게시됐어요.');render();return;
   }
   if(actual?.revision>pendingSave.baseRevision){
    head=actual;pendingSave=null;say('다른 조립 배치가 먼저 게시됐어요. 이 초안은 덮어쓰지 않고 남겼습니다.');render();return;
   }
  }catch{/* queue publication and replica synchronization are independent */}
  if(!signal?.aborted)poll=setTimeout(checkPublished,4000);
 }
 const deepStable=v=>JSON.stringify(v,function(_k,x){
  return x&&!Array.isArray(x)&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x;
 });
 async function publish(){
  if(!submit||!headChecked||sending||pendingSave||!packageState.production)return;
  try{
   const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:runtimeMapStartRoot,path:ritualAssemblyTarget,kind:'metadata'},
    expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content:structuredClone(packageState)};
   if(!validRitualAssembly(payload.content,start,portals)||!validFileUpdate(payload))
    throw Error('각 퍼즐의 활성 목표와 연결·기준을 확인하세요. 검증을 통과한 배치만 게시할 수 있어요.');
   const wire=JSON.stringify(payload.content),canonical=deepStable(payload.content);
   if(deepStable(head?.content)===canonical){say('이미 같은 배치가 게시돼 있어요.');return;}
   const fingerprint=deepStable(payload);
   if(repeatKey?.fingerprint!==fingerprint)repeatKey={fingerprint,id:'ritual-assembly:'+crypto.randomUUID()};
   sending=true;render();
   const response=await submit({requestType:fileUpdateType,idempotencyKey:repeatKey.id,payload});
   const receipt=await response.json();
   if(!isQueuedRequest(response,receipt))throw Error('공식 저장 요청이 접수되지 않았어요.');
   pendingSave={baseRevision:payload.expected.revision,wire,canonical};
   say('공식 저장 요청 접수. Filex 게시와 동기화를 확인하는 중이에요.');
   void checkPublished();
  }catch(e){say(e.message);}
  finally{sending=false;if(!signal?.aborted)render();}
 }
 function importProduction(){
  const result=block(styles.table);
  result.append(el('h4','맵과 제작 퍼즐 선택'));
  const row=block(styles.bar);
  row.append(field('맵 제작 게시본',choose([['','게시 맵 선택'],['published','비나리 시작 맵 r'+start.revision+' · 이동 연결 r'+portals.revision]],
   selectedMap?'published':'',v=>{selectedMap=v==='published';render();})));
  for(const role of [...requiredRoles,'relay'])row.append(field(names[role]+' 제작본',choose([['',role==='relay'?'사용 안 함':'선택'],...variants(role).map(r=>[r.id,r.title])],
   choices[role],id=>{choices[role]=id;render();})));
  const go=bImport();
  go.disabled=!selectedMap||!requiredRoles.every(role=>choices[role])||!Object.values(roles).every(Boolean);
  row.append(go);result.append(row);
  if(requiredRoles.some(role=>!variants(role).length)){
   const a=el('a','빠진 요소를 퍼즐 제작에서 추가');a.href='/?'+qs(projectId,{catalogArea:'puzzle-production'});result.append(a);
  }
  if(selectedMap){
   const assignment=block(styles.bar), names={gate:'입구 역할',front:'중심 마당 역할',back:'뒷마당 역할'};
   for(const id of Object.keys(roles))assignment.append(field(names[id],choose([['','맵 선택'],...[...meta].map(([key,m])=>[key,m.title])],roles[id],v=>{roles[id]=v;render();})));
   result.append(assignment);
  }
  if(packageState.production)result.append(el('p','현재 조립의 제작 목록 · r'+packageState.production.catalog.revision));
  return result;
 }
 function installProduction(assembly,bindings){
  const production=puzzleProductionFrom(catalogue,bindings.map(b=>b.recipeId),bindings);
  if(!production)throw Error('각 제작본이 최신 게시 목록에 있는지 확인하세요.');
  assembly.production=production;
  for(const part of assembly.puzzles)if(part.placement)
   part.placement.graphics=appliedRecipeGraphics(part.placement.pieces,production);
 }
 function bImport(){return button('울림 예시 배치에 제작본 연결',()=>{
  if(packageState.production&&!window.confirm('현재 그리드 초안을 바꿀까요? 게시본은 바뀌지 않아요.'))return;
  update(()=>{
   const next=newResonancePrologue({...context,meta,regions:{...roles},includeRelay:!!choices.relay});
   const bindings=next.puzzles.flatMap(row=>row.placement.pieces.map(piece=>({node:piece.id,recipeId:choices[piece.kind]})));
   installProduction(next,bindings);packageState=next;
   currentPuzzle='courtyard-ritual';focus=null;mode=null;selected=null;showBlueprint=false;
  },'개별 제작본을 연결했어요. 같은 동작의 다른 외형을 프랍마다 선택할 수 있어요.');
 });}
 function render(){
  const top=block(styles.bar);
  if(!packageState.production){body.replaceChildren(importProduction());return;}
  const selection=packageState.puzzles.find(n=>n.id===currentPuzzle);
  const pickPuzzle=field('편집 퍼즐',choose(packageState.puzzles.map((p,i)=>[p.id,(p.type===ritualExternalType?'결과 노드 ':'울림 ')+(i+1)+(composed.results.get(p.id).ready?' · 완료':'')]),
   currentPuzzle,id=>{currentPuzzle=id;mode=null;selected=null;focus=null;resolve();render();}));
  if(!state){
   const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=externalResults.get(selection.runtimeId)===true;
   checkbox.onchange=()=>{externalResults.set(selection.runtimeId,checkbox.checked);resolve();render();};
   const panel=block(styles.table);
   panel.append(el('h4','독립 미니게임 결과 노드'),el('p','런타임 ID: '+selection.runtimeId),field('성공 출력 미리보기 (저장하지 않음)',checkbox),
    el('p','미니게임의 입력과 전투는 별도 실행기가 맡습니다. 퍼즐 연결에는 성공 여부만 전달됩니다.'));
   top.append(pickPuzzle);body.replaceChildren(top,panel,dependencies());return;
  }
  top.prepend(pickPuzzle);
  top.append(button('선택 해제',()=>{mode=null;selected=null;render();}),
   button(showBlueprint?'그리드 보기':'내부 연결 보기',()=>{showBlueprint=!showBlueprint;mode=null;render();}),
   field('지도',choose([['','전체 지도'],...[...meta].filter(([id])=>state.maps.some(p=>p.bundleId===id)).map(([id,m])=>[id,m.title])],focus??'',v=>{focus=v||null;render();})),
   el('strong',composed.ready?'조립 완료':'조립 진행 중'));
  const mapGrid=block(styles.maps);
  if(!showBlueprint)for(const [id,m] of meta)if(state.maps.some(p=>p.bundleId===id)&&(!focus||focus===id)){
   const section=el('section'),title=el('h4',m.title+' · r'+m.pin.placementRevision);
   const side=block(styles.map);
   const view=preview(m.grid.plan,m.image);
   for(const row of state.graphics){
    const n=compiled.nodes.get(row.node);
    if(n?.map!==id)continue;
    const candle=result.io.get(n.id)?.candle;
    const a=graphicAsset((candle?candle.detected:n.active)?row.on:row.off);
    const at=project(id,n.at);if(!a||!at)continue;
    const img=el('img');img.src=a.url;img.alt='';img.draggable=false;
    img.style.cssText='position:absolute;z-index:290;pointer-events:none;transform:translate(-50%,-95%);height:auto;max-width:none;';
    img.style.left=at.x/10+'%';img.style.top=at.y/10+'%';img.style.width=Math.min(32,100*a.width/m.grid.plan.canvas.width)+'%';
    view.append(img);
   }
   view.append(canvas(id));side.append(view);section.append(title,side);mapGrid.append(section);
  }
  const controls=block(styles.table);
  const options=block(styles.bar), box=el('input');box.type='checkbox';box.checked=showField;box.onchange=()=>{showField=box.checked;render();};
  options.append(field('울림 색 표시',box),field('단면 높이(u)',numeric(slice,.25,0,20,v=>{slice=v;render();})),
   el('span','제작 퍼즐 그리드 '+state.rules.grid+'u · 효과 수치는 설계도 기준'));
  controls.append(options,el('p','황금: 울림 · 청록: 증폭 · 보라: 상쇄 · 분홍 점선: 차단. 목표마다 집결 조건을 지정합니다.'));
  const all=[...compiled.nodes.values()];
  controls.append(field('프랍·포털',choose([['','선택'],...labelNodes(all)],selected??'',v=>{selected=v||null;mode=null;render();})));
  const n=compiled.nodes.get(selected);
  if(n){
   const edit=block(styles.bar);
   edit.append(el('strong',markerOf(n)+' · '+meta.get(n.map).title));
   const allow=ritualKinds.includes(n.kind);
   if(allow){
    const authored=state.pieces.find(x=>x.id===n.id);
    edit.append(field('배치 높이(u)',numeric(n.h,.25,state.rules.minHeight,state.rules.maxHeight,v=>{
      const moved={...authored,h:v}, grid=grids.get(authored.map);
      if(authored.kind!=='blocker'&&grid.wall(grid.toGround(moved))){say('이 높이에서는 맵 프랍과 겹쳐요.');render();return;}
      setPiece(n.id,'h',v);
    })));
    if(n.kind!=='candle'||!authored.active)edit.append(button(n.kind==='candle'?'초 배치':authored.active?'배치 해제':'배치 활성화',()=>setPiece(n.id,'active',!authored.active)));
    edit.append(button('그리드에서 이동',()=>{showBlueprint=false;mode='move';say('같은 지도에서 새 칸을 선택하세요.');render();}));
    if(packageState.production.bindings){
     const bound=packageState.production.bindings.find(b=>b.node===n.id);
     const opts=variants(n.kind).map(r=>[r.id,r.title]);
     if(bound&&!opts.some(([id])=>id===bound.recipeId))opts.unshift([bound.recipeId,'현재 고정된 제작본']);
     edit.append(field('외형 제작본',choose(opts,bound?.recipeId,v=>{
      if(v===bound?.recipeId)return;
      update(()=>installProduction(packageState,packageState.production.bindings.map(b=>b.node===n.id?{...b,recipeId:v}:b)),
        '이 프랍의 외형 제작본만 바꿨어요.');
     })));
    }
    const g=state.graphics.find(x=>x.node===n.id);
    if(g)edit.append(el('span','제작 그래픽: '+(g.on?.propId??(n.kind==='candle'?'감지 외형 없음':'ON 없음'))+' / '+(g.off?.propId??(n.kind==='candle'?'미감지 외형 없음':'OFF 없음'))));
   }
   if(n.kind==='bell'){
    edit.append(field('배치 방향°',numeric(n.heading,5,0,360,v=>setPiece(n.id,'heading',v))),
     el('span','설계 범위 '+n.spread+'° · 기본 사거리 '+n.range+'u'));
    const target=compiled.nodes.get(compiled.links.get(n.id));
    if(target)edit.append(button('연결 방향으로 맞춤',()=>setPiece(n.id,'heading',+aimAt(n.at,target.at).toFixed(3))));
   }
   if(n.kind==='goal')edit.append(el('span','설계 집결 기준 '+n.required+' 이상'));
   controls.append(edit);
   const io=result.io.get(n.id);
   if(io&&n.kind!=='goal')controls.append(el('p','프랍 입력 '+nf(io.input.net)+' → 프랍 출력 '+nf(io.output.net)+(n.kind==='bell'?' · 방해 보정 '+nf(io.modifier*100)+'%':'')));
   if(io?.candle)controls.append(el('p','최소 감지 '+nf(io.candle.minimum)+' · 울림 보정 '+(io.candle.amplification>0?'+':'')+nf(io.candle.amplification)+'% · '+(io.candle.detected?'감지됨':'미감지')));
   const edge=result.segments.get(n.id);
   if(edge){
    const transfer=edge.transfer,phases={fade:'감쇠',lost:'소실'};
    controls.append(el('p','거리 '+nf(edge.range)+'u · '+(edge.reason??(transfer?
     phases[transfer.phase]+' · 초 전달 '+nf(100*edge.pass)+'%':'감쇠 '+nf(100*(1-edge.pass))+'%'))+
     ' · 순수합 '+nf(edge.wave.raw)+' · 중첩 '+nf(edge.wave.delta)+' · 도달 '+nf(edge.wave.net)));
   }
  }
  for(const [id,g] of result.goals)controls.append(el('p',id+': '+nf(g.wave.net)+' / '+g.required+' 이상 · 감쇠 후 '+nf(g.wave.raw)+' · 중첩 '+nf(g.wave.delta)+(g.ready?' · 완료':'')));
  const files=block(styles.bar);
  const publishButton=button(pendingSave?'게시 확인 중…':'조립 배치 공식 저장',publish);
  publishButton.disabled=!submit||!headChecked||Boolean(pendingSave)||sending;files.append(publishButton);
  files.append(button('브라우저에 초안 저장',()=>{
   try{
    if(stale)throw Error('이전 초안과 맵 리비전이 달라 덮어쓸 수 없어요. 새 초안을 파일로 내려받으세요.');
    localStorage.setItem(storageKey,JSON.stringify(packageState));say('이 브라우저에 저장했어요. 아직 게시되지 않았어요.');
   }catch(e){say(e.message);}
  }),button('조립 퍼즐 초안 내보내기',()=>{
   try{
    for(const puzzle of packageState.puzzles)if(puzzle.placement)inspectRitualPlacement(puzzle.placement,{...context,requireGoal:true});
    const pkg=packageState;
    const url=URL.createObjectURL(new Blob([JSON.stringify(pkg,null,2)],{type:'application/json'}));
    const a=el('a');a.href=url;a.download='binari-resonance-assembly-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    say('맵·포털·프랍 리비전을 고정한 조립 초안을 내보냈어요. 게시본은 아니에요.');
   }catch(e){say(e.message);}
  }));
  const file=el('input');file.type='file';file.accept='application/json,.json';file.hidden=true;
  file.onchange=async()=>{
   try{
    const data=JSON.parse(await file.files[0].text());
    if(!data.production)throw Error('제작 퍼즐을 연결한 조립 초안만 가져올 수 있어요.');
    composeRitualAssembly(data,context);
    packageState=data;currentPuzzle=data.puzzles[0].id;selected=null;mode=null;resolve();render();say('초안을 열었어요.');
   }catch(e){say(e.message);}
  };
  files.append(file,button('초안 열기',()=>file.click()));
  body.replaceChildren(importProduction(),top,showBlueprint?blueprint():mapGrid,controls,dependencies(),files);
 }
 resolve();render();
}
