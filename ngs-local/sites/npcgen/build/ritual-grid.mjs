import {validPuzzleProduction,recipeGraphicsMatch} from './puzzle-production-contract.mjs';
import {backgroundActorPerspectiveScale} from './background-layer-placement-contract.mjs';
import {mapPortalsMatchStart,validMapStartPin} from './map-start-contract.mjs';

import {ritualAssemblyType,ritualPuzzleType,ritualExternalType} from './ritual-assembly-contract.mjs';
export {ritualPuzzleType};
export const ritualKinds=Object.freeze(['bell','candle','relay','blocker','goal']);
export const ritualUnitPixels=160;
const TAU=2*Math.PI, PPU=ritualUnitPixels, ROWS=144;
const validId=v=>typeof v==='string'&&/^[a-z0-9-]{1,64}$/u.test(v);
const finite=(x,low,high)=>Number.isFinite(x)&&x>=low&&x<=high;
const keys=(v,k)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
export const ritualDefaults=Object.freeze({grid:.5,loss:.012,wavelength:12,minHeight:0,maxHeight:6});
const pin=s=>({revision:s.revision,officialRequestId:s.officialRequestId});
const samePin=(a,b)=>keys(a,['revision','officialRequestId'])&&a.revision===b.revision&&a.officialRequestId===b.officialRequestId;
const coord=v=>finite(v,0,1000);
const n2=(x,y)=>Math.hypot(x,y);
const between=(a,b,t)=>a+(b-a)*t;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const rad=(a)=>a/360*TAU;
const angle=(x,y)=>(Math.atan2(y,x)/TAU*360+360)%360;
export const aimAt=(a,b)=>angle(b.x-a.x,b.z-a.z);
export const reach=(spread,far)=>far*(1+(360-spread)/360);
function unitMix(){return {x:0,y:0,power:0,raw:0,net:0,delta:0};}
function carry(m,power,distance,wavelength){
 m.x+=power*Math.cos(TAU*distance/wavelength);m.y+=power*Math.sin(TAU*distance/wavelength);
 m.power+=power*power;m.raw+=power;
}
function finish(m){
 m.net=m.power?m.raw*n2(m.x,m.y)/Math.sqrt(m.power):0;
 if(Math.abs(m.net-m.raw)<1e-8)m.net=m.raw;
 m.delta=m.net-m.raw;return m;
}

// Coordinates stored on the original placement, grid and distance evaluated in
// a flattened ground frame. No screen or DOM dependency.
export function ritualGrid(plan,collision){
 const {width:w,height:h}=plan.canvas, scales=[],depth=[0];
 const scaleAt=y=>Math.max(.05,backgroundActorPerspectiveScale(plan.actorPerspective,h*(1-y/1000)));
 const near=scaleAt(1000);
 for(let i=0;i<=ROWS;i++){
  scales.push(clamp(scaleAt(i/ROWS*1000)/near,.1,2));
  if(i>0)depth.push(depth[i-1]+2*h/(ROWS*PPU*(scales[i-1]+scales[i])));
 }
 const sample=(values,r)=>{const k=Math.min(Math.floor(r),ROWS-1);return between(values[k],values[k+1],r-k);};
 function toGround(p){
  const r=clamp(p.y,0,1000)/1000*ROWS;
  return {x:(p.x/1000-.5)*w/PPU/sample(scales,r),z:sample(depth,r),h:p.h??0};
 }
 function toImage(p){
  let lo=0,hi=ROWS;while(hi-lo>1){const m=(lo+hi)>>1;if(depth[m]<=p.z)lo=m;else hi=m;}
  const r=lo+(p.z-depth[lo])/(depth[hi]-depth[lo]);
  if(r<0||r>ROWS)return null;
  return {x:(.5+p.x*PPU/w*sample(scales,r))*1000,y:r/ROWS*1000,h:p.h??0};
 }
 function wall(p){
  if(!collision)return false;
  const image=toImage(p);
  if(!image||!coord(image.x)||!coord(image.y))return false;
  const foot={x:image.x*w/1000,y:image.y*h/1000,radius:1};
  return collision(foot,p.h);
 }
 function snap(point,size){
  const g=toGround(point);
  const p={x:Math.round(g.x/size)*size,z:Math.round(g.z/size)*size,h:g.h};
  const at=toImage(p);
  return at&&coord(at.x)&&coord(at.y)?{x:+at.x.toFixed(4),y:+at.y.toFixed(4),h:p.h}:null;
 }
 function cells(step){
  const rows=[];
  for(let z=0;z<=depth[ROWS];z+=step){
   const l=toGround({x:0,y:toImage({x:0,z}).y}).x;
   for(let x=Math.ceil(l/step)*step;x<=-l+1e-8;x+=step){
    const p={x,z,h:0},at=toImage(p);
    if(at&&coord(at.x)&&coord(at.y))rows.push({p,at,blocked:wall(p)});
   }
  }
  return rows;
 }
 return {plan,toGround,toImage,snap,wall,cells};
}
export function ritualCollision(projected,masks){
 // The same collision rectangles/masks as gameplay, with explicit test
 // heights until the art contract publishes vertical profiles.
 const {plan}=projected;
 const extra=plan.collisionOverrides;
 const props=masks?.props??[];
 return (foot,height)=>{
  if(height<2.4&&masks.extra?.(extra,foot))return true;
  return height<1.2&&props.some(hits=>hits(foot));
 };
}
export function makeRitualPlacement(start,portals,maps){
 if(!mapPortalsMatchStart(portals?.content,start)||!maps.length||maps.some(m=>!validMapStartPin(m)||
  !start.content.layers.some(p=>p.bundleId===m.bundleId)))throw Error('시작 맵과 포털 리비전이 일치하지 않아요.');
 return {type:ritualPuzzleType,start:pin(start),portals:pin(portals),maps:structuredClone(maps),
  rules:{...ritualDefaults},pieces:[],links:[],modifiers:[],graphics:[]};
}
// Shared interaction input for the design playtest and the assembly editor.
export function setRitualPieceInput(placement,id,key,value){
 const node=placement.pieces.find(n=>n.id===id);
 const limits={
  bell:{heading:[0,360],strength:[0,1000],range:[.25,100]},
  relay:{minInput:[0,10000],gain:[0,8],phase:[-180,180]},
  blocker:{transmission:[0,1]},
  goal:{required:[0,10000]},
 };
 const interval=limits[node?.kind]?.[key];
 const field=key==='active'?typeof value==='boolean':key==='h'?finite(value,placement.rules.minHeight,placement.rules.maxHeight):
  key==='x'||key==='y'?coord(value):key==='spread'&&node?.kind==='bell'?[60,120,180,240,300,360].includes(value):
  Array.isArray(interval)&&finite(value,...interval);
 if(!node||!field)throw Error('이 프랍에 적용할 수 없는 퍼즐 입력이에요.');
 node[key]=value;
 if(key==='h'&&node.kind==='blocker')node.bottom=Math.min(value,node.bottom);
 return node;
}
export function assembleRitualDraft(assembly,placement){
 // Replace only the well instance of the new assembly. Other puzzle instances,
 // art, and the source published assembly are not mutated.
 if(assembly?.puzzles&&!Array.isArray(assembly.puzzles))throw Error('조립 퍼즐 목록을 읽을 수 없어요.');
 const rest=structuredClone(assembly?.puzzles??[]).filter(p=>!['binari.ritual-well-water-demo',ritualPuzzleType].includes(p.type));
 return {type:ritualAssemblyType, mapStart:structuredClone(placement.start),
  portals:structuredClone(placement.portals),puzzles:[...rest,{id:'ritual-resonance',type:ritualPuzzleType,placement:structuredClone(placement),required:true}],effects:[]};
}

export function inspectRitualPlacement(draft,{start,portals,grids,requireGoal=false}){
 if(!keys(draft,['type','start','portals','maps','rules','pieces','links','modifiers','graphics'])||draft.type!==ritualPuzzleType||
   !mapPortalsMatchStart(portals?.content,start)||
   !samePin(draft.start,pin(start))||!samePin(draft.portals,pin(portals))||
   !Array.isArray(draft.maps)||!draft.maps.length||new Set(draft.maps.map(p=>p.bundleId)).size!==draft.maps.length||
   !draft.maps.every(p=>validMapStartPin(p)&&start.content.layers.some(s=>s.bundleId===p.bundleId)&&
    grids.has(p.bundleId)&&p.placementRevision===grids.get(p.bundleId).plan.revision&&p.placementOfficialRequestId===grids.get(p.bundleId).plan.officialRequestId)||
   !keys(draft.rules,Object.keys(ritualDefaults))||!finite(draft.rules.grid,.25,5)||!finite(draft.rules.loss,0,1)||
   !finite(draft.rules.wavelength,.1,100)||!finite(draft.rules.minHeight,0,6)||!finite(draft.rules.maxHeight,draft.rules.minHeight,20)||
   !Array.isArray(draft.pieces)||!Array.isArray(draft.links)||!Array.isArray(draft.modifiers)||!Array.isArray(draft.graphics))throw Error('퍼즐 입력이나 맵·포털 리비전이 맞지 않아요.');
 const support=new Set(draft.maps.map(p=>p.bundleId)), nodes=new Map();
 for(const row of draft.pieces){
  if(!row||!validId(row.id)||nodes.has(row.id)||!ritualKinds.includes(row.kind)||
     !support.has(row.map)||!coord(row.x)||!coord(row.y)||!finite(row.h,draft.rules.minHeight,draft.rules.maxHeight)||
     typeof row.active!=='boolean')throw Error('퍼즐 프랍 좌표나 종류가 올바르지 않아요.');
  const required={bell:['heading','spread','strength','range'],candle:[],relay:['minInput','gain','phase'],goal:['required'],blocker:['radius','bottom','propId','transmission']}[row.kind];
  if(!keys(row,['id','kind','map','x','y','h','active',...required])||
    row.kind==='bell'&&(!finite(row.heading,0,360)||![60,120,180,240,300,360].includes(row.spread)||!finite(row.strength,0,1000)||!finite(row.range,.25,100))||
    row.kind==='goal'&&!finite(row.required,0,10000)||
    row.kind==='relay'&&(!finite(row.minInput,0,10000)||!finite(row.gain,0,8)||!finite(row.phase,-180,180))||
    row.kind==='blocker'&&(!finite(row.transmission,0,1)||!finite(row.radius,.05,20)||!finite(row.bottom,0,row.h)||
      typeof row.propId!=='string'||(row.propId!==''&&!grids.get(row.map).plan.layers.some(l=>l.id===row.propId))))
    throw Error('프랍의 높이·방향·효과 설정을 확인하세요.');
  nodes.set(row.id,{...row,at:grids.get(row.map).toGround(row)});
 }
 if(requireGoal&&![...nodes.values()].some(n=>n.kind==='goal'&&n.active))throw Error('집결 목표를 한 개 이상 설치하세요.');
 const exits=new Map();
 for(const p of portals.content.portals)if(support.has(p.from)&&support.has(p.to)){
  const out={id:'out:'+p.id,kind:'out',map:p.from,at:grids.get(p.from).toGround({...p.point,h:1.6}),active:true};
  const into={id:'in:'+p.id,kind:'in',map:p.to,at:grids.get(p.to).toGround({...p.arrival,h:1.6}),active:true};
  nodes.set(out.id,out);nodes.set(into.id,into);exits.set(out.id,into.id);
 }
 const links=new Map(exits);
 for(const link of draft.links){
  const a=nodes.get(link?.from),b=nodes.get(link?.to);
  if(!keys(link,['from','to'])||!a||!b||a===b||a.map!==b.map||links.has(a.id)||
   !['bell','candle','relay','in'].includes(a.kind)||!['candle','relay','goal','out'].includes(b.kind))
   throw Error('같은 맵의 초·목표·포털 출구를 다음 지점으로 선택하세요.');
  links.set(a.id,b.id);
 }
 for(const a of links.keys()){
  const seen=new Set();
  for(let k=a;k!=null;k=links.get(k)){
   if(seen.has(k))throw Error('순환하는 울림 길은 저장할 수 없어요.');
   seen.add(k);
  }
 }
 const modifiers=new Map();
 const linkedBlockers=new Set();
 for(const wire of draft.modifiers){
  const a=nodes.get(wire?.from),b=nodes.get(wire?.to);
  if(!keys(wire,['from','to'])||a?.kind!=='blocker'||b?.kind!=='bell'||a.map!==b.map||linkedBlockers.has(a.id))
   throw Error('방해 프랍의 출력은 같은 지도에 있는 방울 하나에 연결할 수 있어요.');
  linkedBlockers.add(a.id);
  if(!modifiers.has(b.id))modifiers.set(b.id,[]);
  modifiers.get(b.id).push(a);
 }
 const graphics=new Map();
 for(const row of draft.graphics){
  if(!keys(row,['node','on','off'])||!ritualKinds.includes(nodes.get(row.node)?.kind)||graphics.has(row.node))
   throw Error('그래픽 연결이 중복됐거나 대상 프랍이 없어요.');
  graphics.set(row.node,row);
 }
 return {nodes,links,modifiers,linkedBlockers,graphics,grids,rules:draft.rules};
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z,a.h-b.h);
const reason=(name,t=0)=>({reason:name,at:t,range:0,pass:0,wave:unitMix()});
const loss=(r,d)=>Math.exp(-r.loss*d*d);
function directionOK(a,b,d){
 if(d>reach(a.spread,a.range)+1e-6)return false;
 if(a.spread===360||d<1e-8)return true;
 // A single full opening angle around the horizontal aim axis. The
 // perpendicular displacement includes both sideways and vertical offsets.
 const heading=rad(a.heading);
 const forward=(b.x-a.at.x)*Math.cos(heading)+(b.z-a.at.z)*Math.sin(heading);
 return forward/d>=Math.cos(rad(a.spread/2))-1e-9;
}
export const candleDistanceProfile=Object.freeze({hold:2,peakAt:4,cutoff:7,peak:1.2});
export function candleTransferAt(distance){
 const {hold,peakAt,cutoff,peak}=candleDistanceProfile;
 if(!Number.isFinite(distance)||distance>=cutoff)return {phase:'lost',ratio:0};
 if(distance<=hold)return {phase:'hold',ratio:1};
 if(distance<=peakAt)return {phase:'boost',ratio:between(1,peak,(distance-hold)/(peakAt-hold))};
 return {phase:'fade',ratio:between(peak,0,(distance-peakAt)/(cutoff-peakAt))};
}
export const candleInputDefaults=Object.freeze({minimum:20,amplification:20});
export function ritualEffects(input,previewSeed=null,previewCandleTuning=null){
 const {nodes,links,grids,rules,modifiers,linkedBlockers}=input;
 const blockers=[...nodes.values()].filter(n=>n.kind==='blocker'&&n.active&&!linkedBlockers.has(n.id));
 const hits=(n,map,p)=>n.map===map&&p.h>=n.bottom&&p.h<=n.h&&n2(p.x-n.at.x,p.z-n.at.z)<=n.radius;
 const bellFactor=id=>(modifiers.get(id)??[]).reduce((v,n)=>v*(n.active?n.transmission:1),1);
 function intersect(map,a,b){
  const samples=Math.max(1,Math.ceil(dist(a,b)*15));
  const touched=new Set();let factor=1;
  for(let i=0;i<=samples;i++){
   const t=i/samples,p={x:between(a.x,b.x,t),z:between(a.z,b.z,t),h:between(a.h,b.h,t)};
   if(grids.get(map).wall(p))return {at:t,factor:0};
   for(const n of blockers)if(!touched.has(n.id)&&hits(n,map,p)){
    touched.add(n.id);factor*=n.transmission;if(!factor)return {at:t,factor:0};
   }
  }
  return {at:-1,factor};
 }
 const segments=new Map(),goals=new Map();
 for(const [id,to] of links){
  const a=nodes.get(id),b=nodes.get(to);
  let edge;
  if(!a.active||!b.active)edge=reason('미설치');
  else if(a.map!==b.map)edge={range:0,pass:1,wave:unitMix()};
  else {
   const d=dist(a.at,b.at);
   if(a.kind==='bell'&&!directionOK(a,b.at,d))edge=reason(d>reach(a.spread,a.range)?'사거리 밖':'방향 밖');
   else {
    const hit=intersect(a.map,a.at,b.at);
    const transfer=a.kind==='candle'?candleTransferAt(d):null;
    edge=hit.at>=0?reason('프랍·장애물에 차단',hit.at):transfer?.ratio===0?reason('울림 소실'):
     {range:d,pass:(transfer?transfer.ratio:loss(rules,d))*hit.factor,wave:unitMix()};
    if(transfer)edge.transfer=transfer;
   }
   edge.range=d;
  }
  segments.set(id,{...edge,from:id,to});
 }
 for(const n of nodes.values())if(n.kind==='goal'&&n.active)goals.set(n.id,{required:n.required,wave:unitMix()});
 const bells=[...nodes.values()].filter(n=>n.kind==='bell'&&n.active);
 const io=new Map(), incoming=new Map(), degrees=new Map();
 for(const id of nodes.keys()){incoming.set(id,[]);degrees.set(id,0);}
 if(previewSeed)for(const [id,amount] of previewSeed){
  if(nodes.get(id)?.kind!=='candle'||!finite(amount,0,1000)||!incoming.has(id))throw Error('시험용 시작 초 입력이 올바르지 않아요.');
  if(amount>0)incoming.get(id).push({source:id,power:amount,phase:0});
 }
 for(const to of links.values())degrees.set(to,degrees.get(to)+1);
 const order=[...nodes.keys()].filter(id=>degrees.get(id)===0);
 const measure=packets=>{
  const m=unitMix();for(const v of packets)carry(m,v.power,v.phase,rules.wavelength);
  return finish(m);
 };
 for(let i=0;i<order.length;i++){
  const id=order[i], n=nodes.get(id), to=links.get(id), packets=incoming.get(id);
  const input=measure(packets);
  let output=[],candle=null;
  if(n.kind==='candle'){
   const {minimum,amplification}=previewCandleTuning?.get(id)??candleInputDefaults;
   if(!finite(minimum,0,1000)||!finite(amplification,0,100))throw Error('초 감지 또는 증폭 설정이 올바르지 않아요.');
   candle={minimum,amplification,detected:n.active&&input.net>1e-8&&input.net+1e-8>=minimum};
  }
  // A prop knows only its own role. It never searches for a goal or a neighbour.
  if(n.active){
   if(n.kind==='bell')output=[{source:id,power:n.strength*bellFactor(id),phase:0}];
   else if(n.kind==='relay'&&input.net>=n.minInput&&input.net>1e-8)
    output=packets.map(v=>({...v,power:v.power*n.gain,phase:v.phase+n.phase*rules.wavelength/360}));
   else if(candle?.detected)output=packets.map(v=>({...v,power:v.power*(1+candle.amplification/100)}));
   else if(n.kind==='in'||n.kind==='out')output=packets;
  }
  const out=measure(output);
  io.set(id,{input,output:out,active:n.active,modifier:n.kind==='bell'?bellFactor(id):1,...(candle?{candle}:{})});
  const goal=goals.get(id);
  if(goal){
   goal.wave=input;
   goal.ready=input.net+1e-8>=goal.required;
  }
  if(to!=null){
   const edge=segments.get(id);
   if(!edge.reason){
    const passed=output.map(v=>({...v,power:v.power*edge.pass,phase:v.phase+edge.range}));
    edge.wave=measure(passed);incoming.get(to).push(...passed);
   }
   const remaining=degrees.get(to)-1;degrees.set(to,remaining);if(remaining===0)order.push(to);
  }
 }
 function field(map,p){
  const m=unitMix();
  for(const b of bells)if(b.map===map){
   const d=dist(b.at,p);
   if(directionOK(b,p,d)){
    const hit=intersect(map,b.at,p);
    if(hit.at<0)carry(m,b.strength*bellFactor(b.id)*hit.factor*loss(rules,d)*(1-d/reach(b.spread,b.range)),d,rules.wavelength);
   }
  }
  return finish(m);
 }
 return {segments,goals,io,ready:goals.size>0&&[...goals.values()].every(g=>g.ready),field};
}

// Evaluate composed puzzle instances in dependency order. Effects are derived
// from current results, so rolling back a prerequisite also restores its target.
export function composeRitualAssembly(assembly,context,externalResults=new Map(),{previewSeeds,previewCandleTuning}={}){
 if(!keys(assembly,['type','mapStart','portals','puzzles','effects',...(assembly?.production?['production']:[])])||assembly.type!==ritualAssemblyType||assembly.production&&(!validPuzzleProduction(assembly.production)||!recipeGraphicsMatch(assembly))||
  !samePin(assembly.mapStart,pin(context.start))||!samePin(assembly.portals,pin(context.portals))||
  !Array.isArray(assembly.puzzles)||!assembly.puzzles.length||!Array.isArray(assembly.effects))
  throw Error('조립 퍼즐 구성 또는 맵 리비전을 확인하세요.');
 const instances=new Map(), edges=new Map(), counts=new Map(), triggers=new Map(), targetSet=new Set();
 for(const p of assembly.puzzles){
  if(!validId(p?.id)||instances.has(p.id)||typeof p.required!=='boolean')
   throw Error('퍼즐 인스턴스가 중복됐거나 유효하지 않아요.');
  if(p.type===ritualPuzzleType&&keys(p,['id','type','placement','required']))instances.set(p.id,inspectRitualPlacement(p.placement,context));
  else if(p.type===ritualExternalType&&keys(p,['id','type','runtimeId','required'])&&validId(p.runtimeId))
   instances.set(p.id,{nodes:new Map(),runtimeId:p.runtimeId});
  else throw Error('퍼즐 역할이나 미니게임 실행 ID가 올바르지 않아요.');
  edges.set(p.id,new Set());counts.set(p.id,0);triggers.set(p.id,[]);
 }
 for(const e of assembly.effects){
  const target=instances.get(e?.targetPuzzle)?.nodes.get(e?.target);
  const targetKey=e?.targetPuzzle+':'+e?.target;
  if(!keys(e,['sources','mode','targetPuzzle','target','active'])||!target||!ritualKinds.includes(target.kind)||targetSet.has(targetKey)||
   !['all','any'].includes(e.mode)||typeof e.active!=='boolean'||!Array.isArray(e.sources)||!e.sources.length)
   throw Error('서로 다른 퍼즐의 프랍을 영향 대상으로 지정하세요. 같은 프랍에 조건은 한 묶음만 적용할 수 있어요.');
  targetSet.add(targetKey);
  const unique=new Set();
  for(const src of e.sources){
   const source=instances.get(src?.puzzle),goal=source?.nodes.get(src?.goal);
   const id=src?.puzzle+':'+src?.goal;
   if(!keys(src,['puzzle','goal'])||!source||src.puzzle===e.targetPuzzle||unique.has(id)||src.goal!==null&&goal?.kind!=='goal')
    throw Error('영향을 보내는 퍼즐 또는 목표가 올바르지 않아요.');
   unique.add(id);
   if(!edges.get(src.puzzle).has(e.targetPuzzle)){
    edges.get(src.puzzle).add(e.targetPuzzle);counts.set(e.targetPuzzle,counts.get(e.targetPuzzle)+1);
   }
  }
  triggers.get(e.targetPuzzle).push(e);
 }
 const queue=[...instances.keys()].filter(k=>counts.get(k)===0);
 const results=new Map(),applied=[];
 for(let i=0;i<queue.length;i++){
  const id=queue[i],p=instances.get(id);
  for(const e of triggers.get(id)){
   const passed=e.sources.map(s=>s.goal===null?results.get(s.puzzle).ready:results.get(s.puzzle).goals.get(s.goal)?.ready===true);
   const on=e.mode==='all'?passed.every(Boolean):passed.some(Boolean);
   if(on)p.nodes.get(e.target).active=e.active;
   applied.push({rule:e,applied:on,passed});
  }
  results.set(id,p.runtimeId?{ready:externalResults.get(p.runtimeId)===true,goals:new Map()}:ritualEffects(p,previewSeeds?.get(id),previewCandleTuning?.get(id)));
  for(const to of edges.get(id)){
   const remaining=counts.get(to)-1;counts.set(to,remaining);if(remaining===0)queue.push(to);
  }
 }
 if(results.size!==instances.size)throw Error('서로를 기다리는 순환 조건은 만들 수 없어요.');
 const required=assembly.puzzles.filter(p=>p.required);
 return {instances,results,applied,ready:required.length>0&&required.every(p=>results.get(p.id).ready)};
}
