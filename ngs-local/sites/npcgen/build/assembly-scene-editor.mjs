import {assemblyPath} from './assembly-contract.mjs';
import {assemblyUpdateRoot,fileUpdateSchema,fileUpdateType,sceneAssemblyFromRequest,sceneAssemblyId,sceneAssemblyKind,validSceneAssemblyGraph} from './file-update-envelope.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

export function edgePath(from,to){
 // Arrow ends meet the boundary of each card, including backward and vertical links.
 const w=176,h=64,dx=(to.x-from.x)||.0001,dy=(to.y-from.y);
 const a=Math.min(w*.5/Math.abs(dx),h*.5/(Math.abs(dy)||.0001));
 const x1=from.x+w*.5+dx*a,y1=from.y+h*.5+dy*a;
 const x2=to.x+w*.5-dx*a,y2=to.y+h*.5-dy*a;
 const bend=Math.min(56,Math.hypot(dx,dy)*.16),len=Math.hypot(dx,dy);
 const cx=(x1+x2)/2-dy/len*bend,cy=(y1+y2)/2+dx/len*bend;
 return 'M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2;
}
const empty=()=>({title:'새 조립',initialStateId:null,states:[],transitions:[],references:[]});
const labels={scene:'씬',prop:'프랍',cinematic:'시네마틱',map:'맵',warp:'워프'};
export async function mountAssemblySceneEditor({items,detail,tools,request,projectId,item,navigate,signal,submit}){
 const doc=detail.ownerDocument,el=(tag,text,cls)=>{
  const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
 };
 const button=(label,fn)=>{const b=el('button',label,'flow-control');b.type='button';b.addEventListener('click',fn,{signal});return b;};
 const get=(p,extra={})=>request(p+'?'+new URLSearchParams({projectId,...extra}));
 const getAssembly=(extra={})=>get(assemblyPath,{view:'scene-graph',...extra});
 const canvas=el('div',undefined,'scene-editor-canvas'),world=el('div',undefined,'scene-editor-world'),inspector=el('aside',undefined,'scene-editor-inspector');
 canvas.tabIndex=0;canvas.setAttribute('aria-label','씬 상태 연결 캔버스');canvas.append(world);
 const status=el('p','','flow-status');status.setAttribute('role','status');
 const title=el('input');title.maxLength=100;title.setAttribute('aria-label','조립 이름');
 const sheet=el('link');sheet.rel='stylesheet';sheet.href=new URL('./assembly-scene-editor.css',import.meta.url).href;
 const bar=el('header',undefined,'flow-toolbar'),layout=el('div',undefined,'scene-editor-layout');
 const shell=el('section',undefined,'scene-editor');layout.append(canvas,inspector);shell.append(sheet,bar,status,layout);
 detail.replaceChildren(shell);
 const ro=el('ul',undefined,'scene-editor-roster');items.replaceChildren(ro);
 const add=button('상태 추가',addState),save=button('저장',saveGraph),newButton=button('새 조립',newGraph);
 tools?.append(newButton);
 if(!tools)bar.append(newButton);
 const zoomIn=button('+',()=>zoomBy(.15)),zoomOut=button('−',()=>zoomBy(-.15));
 zoomIn.setAttribute('aria-label','확대');zoomOut.setAttribute('aria-label','축소');
 const check=button('참조 확인',checkRefs);
 bar.append(title,add,save,zoomOut,zoomIn,check);
 let graph=empty(),record=null,selected=null,changed=false,busy=false,pending=null,zoom=1,results=new Map(),catalog=[],lastSave=null;
 const setStatus=text=>{status.textContent=text;};
 const allowed=()=>Boolean(submit&&!busy&&!pending);
 const choose=id=>{selected=id;paint();};
 function setDirty(){changed=true;results=new Map();save.disabled=!allowed();}
 function load(row){record=row;graph=row?structuredClone(row.content):empty();title.value=graph.title;selected=graph.initialStateId;pending=null;changed=false;paint();}
 function newGraph(){
  if(pending)return;
  if(changed&&!doc.defaultView.confirm('저장하지 않은 편집 내용을 버리고 새 조립을 열까요?'))return;
  if(navigate&&record){doc.defaultView.location.href=navigate({item:null});return;}
  load(null);
 }
 title.addEventListener('input',()=>{graph.title=title.value;setDirty();},{signal});
 function zoomBy(delta){zoom=Math.max(.55,Math.min(1.6,zoom+delta));world.style.zoom=String(zoom);}
 function addState(){
  if(!allowed()||graph.states.length>=80)return;
  const active=graph.states.find(s=>s.id===selected);
  const index=graph.states.length;
  const s={id:'state-'+browserRequestId(),title:'씬 상태 '+(index+1),x:Math.min(11700,active?active.x+244:28+(index%4)*244),y:active?active.y:36+Math.floor(index/4)*116};
  if(graph.states.some(q=>q.x===s.x&&q.y===s.y))s.y=Math.min(11800,Math.max(...graph.states.map(q=>q.y))+112);
  graph.states.push(s);
  if(!graph.initialStateId)graph.initialStateId=s.id;
  setDirty();choose(s.id);inspector.querySelector('input')?.focus();
 }
 function field(label,control){const wrap=el('label',label,'scene-editor-field');wrap.append(control);return wrap;}
 function options(rows,placeholder){
  const select=el('select');for(const [v,t] of [['',placeholder],...rows]){const option=el('option',t);option.value=v;select.append(option);}
  return select;
 }
 function paint(){
  title.disabled=!allowed();add.disabled=!allowed()||graph.states.length>=80;save.disabled=!allowed()||!changed;
  check.disabled=!graph.references.length;
  const byId=new Map(graph.states.map(s=>[s.id,s]));
  world.style.width=Math.max(790,...graph.states.map(s=>s.x+220))+'px';
  world.style.height=Math.max(440,...graph.states.map(s=>s.y+110))+'px';
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),defs=doc.createElementNS(ns,'defs'),marker=doc.createElementNS(ns,'marker');
  svg.classList.add('scene-editor-arrows');svg.setAttribute('aria-label','씬 상태 전이 방향');
  for(const [k,v] of Object.entries({id:'scene-assembly-arrow',markerWidth:'8',markerHeight:'8',refX:'7',refY:'4',orient:'auto',viewBox:'0 0 8 8'}))marker.setAttribute(k,v);
  const arrow=doc.createElementNS(ns,'path');arrow.setAttribute('d','M0 0 L8 4 L0 8 Z');arrow.setAttribute('fill','currentColor');
  marker.append(arrow);defs.append(marker);svg.append(defs);
  for(const e of graph.transitions){
   const path=doc.createElementNS(ns,'path');path.setAttribute('d',edgePath(byId.get(e.from),byId.get(e.to)));
   path.setAttribute('marker-end','url(#scene-assembly-arrow)');path.dataset.from=e.from;path.dataset.to=e.to;svg.append(path);
  }
  world.replaceChildren(svg);
  if(!graph.states.length)world.append(el('p','상태 추가로 첫 씬 상태를 만들어 주세요.','flow-status scene-editor-empty'));
  for(const s of graph.states){
   const card=button(s.title,()=>choose(s.id));card.classList.add('scene-editor-card');
   card.dataset.stateId=s.id;card.setAttribute('aria-pressed',String(selected===s.id));
   card.style.left=s.x+'px';card.style.top=s.y+'px';
   if(s.id===graph.initialStateId)card.prepend(el('small','시작'));
   if(graph.references.some(r=>r.stateId===s.id&&results.get(r.kind+'|'+r.id)==='missing'))card.append(el('small','참조 확인 필요','scene-editor-reference-badge'));
   card.addEventListener('pointerdown',event=>{
    if(!allowed()||event.button!==0)return;
    const origin=[event.clientX,event.clientY,s.x,s.y];let moved=false;
    card.setPointerCapture?.(event.pointerId);
    const move=e=>{
     const dx=(e.clientX-origin[0])/zoom,dy=(e.clientY-origin[1])/zoom;
     if(Math.hypot(dx,dy)<4&&!moved)return;
     moved=true;s.x=Math.min(12000,Math.max(0,Math.round(origin[2]+dx)));s.y=Math.min(12000,Math.max(0,Math.round(origin[3]+dy)));
     card.style.left=s.x+'px';card.style.top=s.y+'px';
     for(const path of svg.querySelectorAll('[data-from]'))path.setAttribute('d',edgePath(byId.get(path.dataset.from),byId.get(path.dataset.to)));
    };
    const stop=()=>{card.removeEventListener('pointermove',move);if(moved){setDirty();choose(s.id);}};
    card.addEventListener('pointermove',move,{signal});card.addEventListener('pointerup',stop,{once:true,signal});
    card.addEventListener('pointercancel',stop,{once:true,signal});
   },{signal});
   world.append(card);
  }
  drawInspector(byId);
 }
 function drawInspector(byId){
  const s=byId.get(selected);
  inspector.replaceChildren(el('h3','씬 상태'));
  if(!s){inspector.append(el('p','상태를 추가하거나 캔버스에서 선택하세요.'));return;}
  const name=el('input');name.maxLength=80;name.value=s.title;name.disabled=!allowed();
  name.addEventListener('change',()=>{if(name.value.trim()){s.title=name.value.trim();setDirty();paint();}},{signal});
  const start=button('시작 상태로 지정',()=>{graph.initialStateId=s.id;setDirty();paint();});start.disabled=!allowed()||s.id===graph.initialStateId;
  inspector.append(field('상태 이름',name),start,el('h4','다음 상태'));
  const next=options(graph.states.filter(q=>q.id!==s.id&&!graph.transitions.some(e=>e.from===s.id&&e.to===q.id)).map(q=>[q.id,q.title]),'도착 상태 선택');
  const link=button('화살표 연결',()=>{if(next.value&&graph.transitions.length<240){graph.transitions.push({from:s.id,to:next.value});setDirty();paint();}});
  next.disabled=link.disabled=!allowed();
  inspector.append(field('도착 상태',next),link);
  for(const e of graph.transitions.filter(e=>e.from===s.id)){
   const row=el('p',s.title+' → '+byId.get(e.to).title,'scene-editor-row');
   const remove=button('연결 해제',()=>{graph.transitions=graph.transitions.filter(t=>t!==e);setDirty();paint();});remove.disabled=!allowed();
   row.append(remove);inspector.append(row);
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
 }
 async function checkRefs(){
  const refs=graph.references.slice(),kinds=new Set(refs.map(r=>r.kind)),sets={};
  const read=async(k,fn)=>{try{sets[k]=new Set(await fn());}catch{sets[k]=null;}};
  await Promise.all([
   kinds.has('prop')&&read('prop',async()=>(await get('/api/prop-workspace')).props.map(x=>x.propId)),
   kinds.has('map')&&read('map',async()=>(await get('/api/map-workspace')).maps.map(x=>x.mapId)),
   kinds.has('warp')&&read('warp',async()=>(await get('/api/map-start',{portals:'1'})).mapPortals.content.portals.map(x=>x.id)),
   (kinds.has('scene')||kinds.has('cinematic'))&&read('scene',async()=>{
    const {scenes}=await get('/api/cinematic-workspace',{grouped:'1'});sets.cinematic=new Set(scenes.flatMap(x=>[...x.sequences,...x.clips]));
    return scenes.map(x=>x.sourceSha256);
   }),
  ]);
  if(signal.aborted)return;
  results=new Map(refs.map(r=>[r.kind+'|'+r.id,sets[r.kind]?sets[r.kind].has(r.id)?'ok':'missing':'unknown']));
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
  const content=structuredClone(graph);content.title=title.value.trim();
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
 await refresh();void checkRefs();
 if(!submit)setStatus('현재 권한에서는 조립 흐름을 읽을 수만 있어요.');
}
