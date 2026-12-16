import {storyPath} from './story-contract.mjs';
import {sceneDialogueDocuments,sceneDialogueDocumentLabel,sceneDialogueLineRef,sceneDialogueDocKey,displaySceneDialogueLine} from './scene-dialogue-lines.mjs';
import {bindFlowCamera,bindFlowDivider} from './flow-canvas-controls.mjs';
import {assemblyPath} from './assembly-contract.mjs';
import {assemblyUpdateRoot,fileUpdateSchema,fileUpdateType,sceneAssemblyFromRequest,sceneAssemblyId,sceneAssemblyKind,validSceneAssemblyGraph,flattenSceneAssemblyGraph} from './file-update-envelope.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

export function edgePath(from,to){
 // Arrow ends meet the boundary of each card, including backward and vertical links.
 const aw=(from.width??176)/2,bw=(to.width??176)/2,h=32;
 const ax=from.x+aw,bx=to.x+bw,ay=from.y+h,by=to.y+h;
 const dx=(bx-ax)||.0001,dy=by-ay;
 const a=Math.min(aw/Math.abs(dx),h/(Math.abs(dy)||.0001));
 const b=Math.min(bw/Math.abs(dx),h/(Math.abs(dy)||.0001));
 const x1=ax+dx*a,y1=ay+dy*a,x2=bx-dx*b,y2=by-dy*b;
 const bend=Math.min(56,Math.hypot(dx,dy)*.16),len=Math.hypot(dx,dy);
 const cx=(x1+x2)/2-dy/len*bend,cy=(y1+y2)/2+dx/len*bend;
 return 'M '+x1+' '+y1+' Q '+cx+' '+cy+' '+x2+' '+y2;
}
const empty=()=>({title:'새 조립',initialStateId:null,states:[],transitions:[],references:[],dialogueBindings:[],storyId:null});
// Editing uses one flat canvas model; only the nested shape is sent on save.
export function nestSceneAssemblyGraph({title,initialStateId,states,transitions,references,dialogueBindings=[],storyId=null}){
 const byId=new Map(states.map(s=>[s.id,s]));
 const mainStates=states.filter(s=>!s.parentId).map(main=>({
  ...main,entryStateId:main.entryStateId??null,exitStateId:main.exitStateId??null,
  subStates:states.filter(s=>s.parentId===main.id).map(({parentId,...s})=>s),
  subTransitions:transitions.filter(e=>byId.get(e.from)?.parentId===main.id),
 }));
 return {title,initialMainStateId:initialStateId,mainStates,
   mainTransitions:transitions.filter(e=>!byId.get(e.from)?.parentId),references,dialogueBindings,...(storyId?{storyId}:{})};
}
const labels={scene:'씬',prop:'프랍',cinematic:'시네마틱',map:'맵',warp:'워프'};
export async function mountAssemblySceneEditor({items,detail,tools,request,projectId,item,navigate,signal,submit}){
 const doc=detail.ownerDocument,el=(tag,text,cls)=>{
  const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
 };
 const button=(label,fn)=>{const b=el('button',label,'flow-control');b.type='button';if(fn)b.addEventListener('click',fn,{signal});return b;};
 const get=(p,extra={})=>request(p+'?'+new URLSearchParams({projectId,...extra}));
 const getAssembly=(extra={})=>get(assemblyPath,{view:'scene-graph',...extra});
 const hint=el('p','메인 프레임 제목이나 빈 곳을 끌면 프레임 전체 이동 · 서브 카드는 개별 이동 · 휠 버튼 드래그로 판 이동 · 휠·핀치로 확대','scene-editor-hint');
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
 bar.append(title,add,save,zoomOut,reset,zoomIn,check);
 reset.setAttribute('aria-label','캔버스 위치와 확대 초기화');
 const camera=bindFlowCamera({board:canvas,world,zoomIn,zoomOut,reset,signal});
 let graph=empty(),record=null,selected=null,changed=false,busy=false,pending=null,results=new Map(),catalog=[],lastSave=null;
 let dialogueDocs=[],dialogueCatalogState='idle',dialogueSourceSelection=new Map();
 let storyCatalog=[],storyCatalogState='idle',dialogueStoryScope=null;
 const setStatus=text=>{status.textContent=text;};
 const writable=()=>Boolean(submit&&!busy&&!pending);
 const allowed=()=>writable()&&Boolean(graph.storyId);
 const choose=id=>{selected=id;paint();};
 function setDirty(){changed=true;results=new Map();save.disabled=!allowed();}
 function load(row){
  record=row;graph=row?structuredClone(flattenSceneAssemblyGraph(row.content)??row.content):empty();
  title.value=graph.title;selected=graph.initialStateId;pending=null;changed=false;
  graph.storyId=row?.content.storyId??null;graph.dialogueBindings=structuredClone(row?.content.dialogueBindings??[]);
  dialogueSourceSelection.clear();paint();if(graph.storyId)void readDialogue();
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
 const bounds=s=>{
  const children=childrenOf(s.id);
  return {width:Math.max(192,...children.map(q=>spacing.left*2+q.x+spacing.cardWidth)),
   height:Math.max(72,...children.map(q=>spacing.top+q.y+spacing.cardHeight+12))};
 };
 function addState(parentId){
  if(!allowed()||graph.states.length>=80)return;
  const siblings=childrenOf(parentId),index=siblings.length;
  const s={id:'state-'+browserRequestId(),title:(parentId?'서브 상태 ':'메인 상태 ')+(index+1),x:0,y:0};
  if(parentId){
   s.parentId=parentId;
   const parent=graph.states.find(q=>q.id===parentId);
   s.x=Math.min(12000,(index%3)*216);
   s.y=index===0?0:Math.min(12000,Math.max(...siblings.map(q=>q.y))+96);
   if(!parent.entryStateId)parent.entryStateId=s.id;
   if(!parent.exitStateId)parent.exitStateId=s.id;
  }else{
   s.x=28;
   s.y=Math.min(12000,Math.max(0,...siblings.map(q=>q.y+bounds(q).height))+36);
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
  const locked=Boolean(record?.content.storyId&&graph.dialogueBindings.length);
  storySelect.disabled=!writable()||storyCatalogState!=='ready'||!visible.length||locked;
  retryStories.hidden=storyCatalogState!=='error';
  storyHelp.textContent=locked?'연결한 대사를 모두 해제하면 스토리를 변경할 수 있어요.':
   storyCatalogState==='error'?'스토리 목록을 불러오지 못했어요.':
   !graph.storyId?'스토리 연결이 씬 생성·저장의 첫 단계예요.':'이 스토리에 게시된 대사만 선택할 수 있어요.';
 }
 storySelect.addEventListener('change',()=>{
  const id=storySelect.value;
  if(!writable()||!storyCatalog.some(x=>x.storyId===id)||graph.storyId===id||(record?.content.storyId&&graph.dialogueBindings.length))return;
  graph.storyId=id;dialogueDocs=[];dialogueSourceSelection.clear();setDirty();void readDialogue();
 },{signal});
 async function readDialogue(){
  const scope=graph.storyId;
  if(!scope)return;
  if(dialogueStoryScope===scope&&['loading','ready'].includes(dialogueCatalogState))return;
  dialogueDocs=[];dialogueStoryScope=scope;dialogueCatalogState='loading';paint();
  try{
   const rows=await get(storyPath,{view:'scene-dialogue-sources',item:scope});
   if(signal.aborted||graph.storyId!==scope)return;
   dialogueDocs=sceneDialogueDocuments({...rows,variants:(rows.variants??[]).filter(r=>r.design?.story?.id===scope)});dialogueCatalogState='ready';
  }catch{if(signal.aborted||graph.storyId!==scope)return;dialogueCatalogState='error';}
  paint();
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
  drawStoryChoice();
  title.disabled=!allowed();add.disabled=!allowed()||graph.states.length>=80;save.disabled=!allowed()||!changed;
  check.disabled=!graph.references.length;
  const byId=new Map(graph.states.map(s=>[s.id,s]));
  const mainStates=childrenOf(undefined),frames=new Map(),dialogueLinks=[];
  let dialogueArea=null;
  function geometry(s){
   const p=byId.get(s.parentId);
   return p?{x:p.x+spacing.left+s.x,y:p.y+spacing.top+s.y}:{...s,width:bounds(s).width};
  }
  function layoutWorld(){
   for(const main of mainStates){
    const frame=frames.get(main.id);
    if(!frame)continue;
    const size=bounds(main);
    Object.assign(frame.style,{left:main.x+'px',top:main.y+'px',width:size.width+'px',height:size.height+'px'});
   }
   let w=Math.max(790,...mainStates.map(s=>s.x+bounds(s).width+30));
   let h=Math.max(440,...mainStates.map(s=>s.y+bounds(s).height+30));
   if(dialogueArea){
    const x=w+44;
    dialogueArea.style.left=x+'px';
    w=x+dialogueArea.offsetWidth+30;h=Math.max(h,dialogueArea.offsetHeight+66);
    for(const {binding,group,path} of dialogueLinks){
     const from=geometry(byId.get(binding.stateId));
     const canvasRect=dialogueArea.getBoundingClientRect(),headerRect=group.querySelector('.scene-dialogue-group-head').getBoundingClientRect();
     const x1=from.x+(from.width??176),y1=from.y+32;
     const x2=x+(headerRect.left-canvasRect.left)/camera.zoom,y2=36+(headerRect.top+headerRect.height/2-canvasRect.top)/camera.zoom;
     const bend=Math.min(132,(x2-x1)/2);
     path.setAttribute('d','M '+x1+' '+y1+' C '+(x1+bend)+' '+y1+' '+(x2-bend)+' '+y2+' '+x2+' '+y2);
    }
   }
   world.style.width=w+'px';world.style.height=h+'px';
  }
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),defs=doc.createElementNS(ns,'defs'),marker=doc.createElementNS(ns,'marker');
  svg.classList.add('scene-editor-arrows');svg.setAttribute('aria-label','씬 상태 전이 방향');
  for(const [k,v] of Object.entries({id:'scene-assembly-arrow',markerWidth:'8',markerHeight:'8',refX:'7',refY:'4',orient:'auto',viewBox:'0 0 8 8'}))marker.setAttribute(k,v);
  const arrow=doc.createElementNS(ns,'path');arrow.setAttribute('d','M0 0 L8 4 L0 8 Z');arrow.setAttribute('fill','currentColor');
  marker.append(arrow);defs.append(marker);svg.append(defs);
  for(const e of graph.transitions){
   const path=doc.createElementNS(ns,'path');path.setAttribute('d',edgePath(geometry(byId.get(e.from)),geometry(byId.get(e.to))));
   path.setAttribute('marker-end','url(#scene-assembly-arrow)');path.dataset.from=e.from;path.dataset.to=e.to;svg.append(path);
  }
  world.replaceChildren(svg);
  if(!graph.states.length)world.append(el('p','메인 상태 추가로 첫 씬 상태를 만들어 주세요.','flow-status scene-editor-empty'));
  for(const main of mainStates){
   const frame=el('section',undefined,'scene-editor-main-frame');
   frame.dataset.mainStateId=main.id;
   if(allowed())frame.classList.add('scene-editor-frame-movable');
   frame.classList.toggle('scene-editor-frame-selected',selected===main.id||byId.get(selected)?.parentId===main.id);
   frame.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.scene-editor-sub-card'))startDrag(event,main,frame);
   },{signal});
   frame.setAttribute('aria-label',main.title+' 메인 상태');
   frames.set(main.id,frame);world.append(frame);
  }
  layoutWorld();
  for(const s of graph.states){
   const card=button(s.title,()=>choose(s.id));card.classList.add('scene-editor-card');
   card.dataset.stateId=s.id;card.setAttribute('aria-pressed',String(selected===s.id));
   const parent=byId.get(s.parentId);
   if(parent){
    card.classList.add('scene-editor-sub-card');
    card.style.left=s.x+spacing.left+'px';card.style.top=s.y+spacing.top+'px';
    const phase=[parent.entryStateId===s.id?'시작':'',parent.exitStateId===s.id?'종료':''].filter(Boolean).join(' · ');
    if(phase)card.prepend(el('small',phase));
   }else{
    card.classList.add('scene-editor-main-card');
    card.title=s.title;
    card.replaceChildren(el('small',s.id===graph.initialStateId?'메인 상태 · 시작':'메인 상태'),
                         el('strong',s.title,'scene-editor-frame-title'),
                         el('span','⠿','scene-editor-frame-grip'));
    card.lastElementChild.setAttribute('aria-hidden','true');
   }
   if(graph.references.some(r=>r.stateId===s.id&&results.get(r.kind+'|'+r.id)==='missing'))card.append(el('small','참조 확인 필요','scene-editor-reference-badge'));
   if(parent)card.addEventListener('pointerdown',event=>startDrag(event,s,card),{signal});
   frames.get(parent?.id??s.id).append(card);
  }
  if(graph.dialogueBindings.length||dialogueSourceSelection.get(selected)){
   dialogueArea=el('section',undefined,'scene-dialogue-area');
   dialogueArea.setAttribute('aria-label','대사 프레임');
   dialogueArea.append(el('h3','대사 프레임'));
   const columns=el('div',undefined,'scene-dialogue-columns'),groups=el('div'),sources=el('div');
   groups.append(el('h4','씬 상태별 대사 묶음'));sources.append(el('h4','대사 원본 순서'));
   const linkedSources=new Map();
   for(const binding of graph.dialogueBindings){
    const state=byId.get(binding.stateId);if(!state)continue;
    const group=el('section',undefined,'scene-dialogue-group');
    group.dataset.dialogueGroupId=binding.id;
    const header=button(state.title,()=>choose(binding.stateId));header.classList.add('scene-dialogue-group-head');
    header.prepend(el('small',binding.presentation==='portrait'?'포트레이트':'빌보드 독백'));
    group.append(header,dialogueSequence(binding.lines.map((ref,i)=>{
     const source=sourceFor(ref);if(source)linkedSources.set(sceneDialogueDocKey(source),source);
     const line=displaySceneDialogueLine(source,ref);
     return {ordinal:i+1,line:line?{...line,speaker:'원본 '+line.ordinal+'번 · '+line.speaker}:null};
    })));
    groups.append(group);
    const path=doc.createElementNS(ns,'path');path.classList.add('scene-dialogue-edge');
    path.dataset.dialogueFrom=binding.stateId;path.dataset.dialogueTo=binding.id;
    path.setAttribute('aria-label',state.title+' 대사 묶음 연결');path.setAttribute('marker-end','url(#scene-assembly-arrow)');
    svg.append(path);dialogueLinks.push({binding,group,path});
   }
   const preview=dialogueDocs.find(r=>r.id===dialogueSourceSelection.get(selected));
   if(preview)linkedSources.set(sceneDialogueDocKey(preview),preview);
   for(const source of linkedSources.values()){
    const block=el('section',undefined,'scene-dialogue-source');
    block.append(el('h5',sceneDialogueDocumentLabel(source)),dialogueSequence(source.lines.map(line=>({line,ordinal:line.ordinal}))));
    sources.append(block);
   }
   if(!linkedSources.size)sources.append(el('p',dialogueCatalogState==='loading'?'대사 원본을 읽는 중…':'연결된 원본을 확인할 수 없어요.','meta'));
   columns.append(groups,sources);dialogueArea.append(columns);world.append(dialogueArea);layoutWorld();
   doc.defaultView.requestAnimationFrame(()=>{if(world.contains(dialogueArea))layoutWorld();});
  }
  function startDrag(event,s,handle){
   if(!allowed()||event.button!==0)return;
   event.stopPropagation();
   const win=doc.defaultView,pid=event.pointerId,parent=s.parentId;
   const origin=[event.clientX,event.clientY,s.x,s.y],zoom=camera.zoom;
   const endEvents=['pointerup','pointercancel','lostpointercapture'];
   let moved=false;
   // Capture on the element clicked so a click on the header still selects it.
   const captureTarget=event.target;
   try{captureTarget.setPointerCapture(pid);}catch{}
   function move(e){
    if(e.pointerId!==pid)return;
    const dx=(e.clientX-origin[0])/zoom,dy=(e.clientY-origin[1])/zoom;
    if(Math.hypot(dx,dy)<4&&!moved)return;
    moved=true;handle.classList.add('scene-editor-frame-dragging');
    s.x=Math.min(12000,Math.max(0,Math.round(origin[2]+dx)));
    s.y=Math.min(12000,Math.max(0,Math.round(origin[3]+dy)));
    if(parent){handle.style.left=s.x+spacing.left+'px';handle.style.top=s.y+spacing.top+'px';}
    layoutWorld();
    for(const path of svg.querySelectorAll('[data-from]'))path.setAttribute('d',edgePath(geometry(byId.get(path.dataset.from)),geometry(byId.get(path.dataset.to))));
   }
   function stop(e){
    if(e.type!=='blur'&&e.pointerId!==pid)return;
    win.removeEventListener('pointermove',move,true);
    for(const type of endEvents)win.removeEventListener(type,stop,true);
    win.removeEventListener('blur',stop);
    handle.classList.remove('scene-editor-frame-dragging');
    if(moved){setDirty();choose(s.id);}
   }
   win.addEventListener('pointermove',move,{capture:true,signal});
   for(const type of endEvents)win.addEventListener(type,stop,{capture:true,signal});
   win.addEventListener('blur',stop,{signal});
  }
  drawInspector(byId);
 }
 function drawInspector(byId){
  const s=byId.get(selected);
  inspector.replaceChildren(el('h3',s?.parentId?'서브 상태':s?'메인 상태':'씬 상태'));
  if(!s){inspector.append(el('p','상태를 추가하거나 캔버스에서 선택하세요.'));return;}
  const name=el('input');name.maxLength=80;name.value=s.title;name.disabled=!allowed();
  name.addEventListener('change',()=>{if(name.value.trim()){s.title=name.value.trim();setDirty();paint();}},{signal});
  const parent=byId.get(s.parentId);
  inspector.append(field('상태 이름',name));
  if(parent){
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
  const siblings=childrenOf(s.parentId);
  const next=options(siblings.filter(q=>q.id!==s.id&&!graph.transitions.some(e=>e.from===s.id&&e.to===q.id)).map(q=>[q.id,q.title]),'도착 상태 선택');
  const link=button('화살표 연결',()=>{if(siblings.some(q=>q.id!==s.id&&q.id===next.value)&&graph.transitions.length<240){graph.transitions.push({from:s.id,to:next.value});setDirty();paint();}});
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
  drawDialogueControls(s);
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
   source.value=dialogueSourceSelection.get(s.id)??'';
   source.addEventListener('change',()=>{dialogueSourceSelection.set(s.id,source.value);paint();},{signal});
   source.disabled=!allowed()||!dialogueDocs.length;
   inspector.append(field('대사 원본',source));
   if(!dialogueDocs.length)inspector.append(el('p','연결한 스토리에 게시된 대사가 없습니다.','meta'));
   const row=dialogueDocs.find(x=>x.id===source.value);
   if(row){
    const line=options(row.lines.map(x=>[x.id,x.ordinal+'. '+x.speaker+' · '+x.text]),'연결할 대사 한 줄 선택');
    const addLine=button('대사 줄 연결',()=>{
     const picked=row.lines.find(x=>x.id===line.value);
     if(!allowed()||!picked||graph.dialogueBindings.reduce((count,b)=>count+b.lines.length,0)>=240)return;
     if(binding)binding.lines.push(sceneDialogueLineRef(row,picked));
     else graph.dialogueBindings.push({id:'dialogue-'+s.id,stateId:s.id,trigger:'onEnter',presentation:'portrait',lines:[sceneDialogueLineRef(row,picked)]});
     setDirty();paint();
    });
    line.disabled=addLine.disabled=!allowed();inspector.append(field('대사 한 줄',line),addLine);
   }
  }
  if(!binding)return;
  const mode=options([['portrait','포트레이트'],['billboard','빌보드 독백']],'표시 방식');
  mode.querySelector('option').remove();mode.value=binding.presentation;mode.disabled=!allowed();
  mode.addEventListener('change',()=>{binding.presentation=mode.value;setDirty();paint();},{signal});
  inspector.append(field('대사 표시 방식',mode));
  binding.lines.forEach((ref,i)=>{
   const line=displaySceneDialogueLine(sourceFor(ref),ref);
   const row=el('div',undefined,'scene-dialogue-inspector-row');
   row.append(el('span',(i+1)+'. '+(line?.text??ref.lineId+' · 원본 버전 확인 필요')));
   const move=delta=>{[binding.lines[i],binding.lines[i+delta]]=[binding.lines[i+delta],binding.lines[i]];setDirty();paint();};
   const up=button('↑',()=>move(-1)),down=button('↓',()=>move(1)),remove=button('해제',()=>{
    binding.lines.splice(i,1);if(!binding.lines.length)graph.dialogueBindings=graph.dialogueBindings.filter(b=>b!==binding);
    setDirty();paint();
   });
   up.setAttribute('aria-label',(i+1)+'번째 대사 위로');down.setAttribute('aria-label',(i+1)+'번째 대사 아래로');
   remove.setAttribute('aria-label',(i+1)+'번째 대사 해제');
   up.disabled=!allowed()||i===0;down.disabled=!allowed()||i===binding.lines.length-1;remove.disabled=!allowed();
   row.append(up,down,remove);inspector.append(row);
  });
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
