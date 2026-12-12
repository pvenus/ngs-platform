import {composeContentFlow,flowCatalogs,flowReadUrl,groupedFlowLinks,scopeStoryFlow,flowKey} from './content-flow-model.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {mountStoryWorkspace} from './story-workspace-ui.mjs';
import {mountCharacterDesign} from './character-design-ui.mjs';

const groupsOrder=['참조·원본','생성 당시 참조','하위 콘텐츠','독립 생성 결과','이 항목을 쓰는 곳'];
const labels={story:'스토리',chapter:'챕터',dialogue:'대사',direction:'연출 이미지',character:'캐릭터 개요',plan:'캐릭터 기획'};
const formalTypes={
 'story.generate':'스토리','story.derive':'챕터·대사','cinematic.source.generate':'연출 이미지','character.design':'캐릭터 설계',
};
export async function mountContentFlow({detail,projectId,request,submit,signal,item,session,hosted=false,navigate,pollMs=14000}){
 const doc=detail.ownerDocument,win=doc.defaultView;
 const el=(tag,cls,text)=>{const x=doc.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
 const btn=(s,title=s)=>{const b=el('button','flow-control',s);b.type='button';b.title=title;b.setAttribute('aria-label',title);return b;};
 const q=(area,params={})=>{const p=new URLSearchParams({projectId,catalogArea:area});for(const [k,v] of Object.entries(params))if(v)p.set(k,v);return '/?'+p;};
 const link=(area,props,text)=>{const a=el('a','flow-link',text);a.href=q(area,props);return a;};
 const shell=el('div','flow-page'),head=el('header','flow-toolbar'),status=el('p','flow-status');
 status.setAttribute('role','status');
 const chooser=el('select','flow-select');chooser.setAttribute('aria-label','보기 기준 스토리');
 const refresh=btn('새로고침'),back=btn('스토리로 돌아가기'),zoomOut=btn('−','축소'),zoomIn=btn('+','확대'),reset=btn('100%','확대 비율 초기화');
 const tools=el('div','flow-tools');tools.append(refresh,back,zoomOut,reset,zoomIn);
 const actions=el('div','flow-actions'),summary=el('div','flow-summary');
 const board=el('div','flow-board');board.tabIndex=0;board.setAttribute('aria-label','콘텐츠 연결 캔버스');
 const graphArea=el('div','flow-world');board.append(graphArea);
 const pendingArea=el('div','flow-pending');pendingArea.setAttribute('aria-live','polite');
 const label=el('label','flow-selector');label.append(el('span','','스토리 선택'),chooser);
 head.append(label,tools);shell.append(head,summary,actions,pendingArea,status,board);detail.replaceChildren(shell);
 const state={},failures=new Set();
 const storageKey='ngs-flow-pending:'+projectId;
 let graph=composeContentFlow(state),selected=item??null,focus=null,zoom=1,loading=false,timer,readAgain=false,drawer=null,stopWire=null,relationsOnly=false;
 let pending=[];
 try{pending=JSON.parse(win.sessionStorage.getItem(storageKey)??'[]').filter(x=>typeof x?.id==='string'&&Number.isFinite(x?.since));}catch{}
 const putPending=()=>{try{win.sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}};
 function statusText(text){status.textContent=text;}
 function updateZoom(value){zoom=Math.max(.65,Math.min(1.45,value));graphArea.style.zoom=String(zoom);reset.textContent=Math.round(zoom*100)+'%';}
 const scrollHome=()=>{board.scrollLeft=Math.max(0,(board.scrollWidth-board.clientWidth)/2);board.scrollTop=0;};
 const pickNode=node=>{focus=node.key;relationsOnly=false;render();scrollHome();};
 function selectStory(id,changeUrl=false){
  selected=id;relationsOnly=false;
  focus=id?flowKey('story',id):null;
  if(changeUrl){
   const url=navigate(id?{item:id}:{});
   win.history.replaceState(win.history.state,'',url);
  }
  render();scrollHome();
 }
 
 function openLink(node){
  // Lost dialogue/illustration provenance is not a reason to orphan a published result.
  if((node.kind==='dialogue'||node.kind==='direction')&&!graph.nodes.has(flowKey('story',node.route.item)))
   return link(node.area,{item:node.id},'상세 열기 ↗');
  return link(node.area,node.route,'상세 열기 ↗');
 }
 function card(node,{relation='',pins='',center=false}={}){
  const box=el('article','flow-card'+(center?' flow-center':''));
  if(!node){box.append(el('span','flow-tag','게시본 없음'),el('strong','',relation),el('span','flow-card-meta','원본 자료를 확인할 수 없음'));return box;}
  box.append(el('span','flow-tag',node.type+(node.revision?' · r'+node.revision:'')));
  if(center)box.append(el('h3','',node.title));
  else{
   const title=el('button','flow-card-title',node.title);title.type='button';title.title='이 항목 중심으로 보기';
   title.addEventListener('click',()=>pickNode(node),{signal});box.append(title);
  }
  if(relation)box.append(el('span','flow-card-meta',relation));
  if(pins)box.append(el('span','flow-card-pin',pins));
  box.append(openLink(node));
  return box;
 }
 function addButton(kind,context){
  const b=btn('+ '+labels[kind]+' 추가',labels[kind]+' 추가');
  if(['dialogue','direction'].includes(kind)&&context?.chapters?.length===0){b.disabled=true;b.title='먼저 챕터를 게시해야 합니다.';}
  b.addEventListener('click',()=>void openIntake(kind,context),{signal});return b;
 }
 function renderPending(){
  const now=Date.now();pendingArea.replaceChildren();
  for(const row of pending.slice(0,8)){
   const time=now-row.since>10*60*1000?'아직 게시본을 확인하지 못함':'접수됨 · 게시 반영 대기';
   pendingArea.append(el('p','flow-pending-chip',row.label+' · '+time));
  }
 }
 function render(){
  stopWire?.();stopWire=null;
  const scope=scopeStoryFlow(graph,selected?[flowKey('story',selected)]:[]);
  const root=selected?graph.nodes.get(flowKey('story',selected)):null;
  const current=focus&&scope.has(focus)?graph.nodes.get(focus):root;
  focus=current?.key??null;
  chooser.replaceChildren();
  const empty=el('option','','스토리 선택');empty.value='';chooser.append(empty);
  for(const node of graph.stories){const option=el('option','',node.title);option.value=node.id;chooser.append(option);}
  chooser.value=selected??'';
  back.disabled=!root||current?.key===root.key;
  summary.replaceChildren();actions.replaceChildren();graphArea.replaceChildren();
  const ownChapters=[...scope].filter(k=>{const r=graph.nodes.get(k);return r?.kind==='chapter'&&r.raw.design?.story?.id===selected;});
  if(submit&&session?.storyEnabled===true){
   actions.append(addButton('story',null));
   if(root){
    actions.append(addButton('chapter',{root,current}),addButton('dialogue',{root,current,chapters:ownChapters}),addButton('direction',{root,current,chapters:ownChapters}));
    if(current?.kind==='character')actions.append(addButton('plan',{root,current}));
    else actions.append(addButton('character',{root,current}));
   }
  }
  if(!current){
   graphArea.append(el('p','flow-empty',loading?'게시된 콘텐츠를 읽고 있습니다.':'선택할 스토리가 없습니다.'));
   renderPending();return;
  }
  summary.append(el('span','',root.title),el('span','','챕터 '+ownChapters.length+'개'),el('span','','연결 콘텐츠 '+Math.max(0,scope.size-1)+'개'));
  if(current.kind==='story'&&!relationsOnly){renderStoryFrame(current,scope);renderPending();return;}
  const stage=el('div','flow-map'),center=el('div','flow-anchor');center.append(card(current,{center:true}));
  stage.append(center);
  if(current.kind==='story'||current.kind==='chapter'||current.kind==='dialogue'){
   const roles=current.raw.script?.roles;
   if(roles?.length){
    const roster=el('div','flow-cast');roster.append(el('span','','등장인물'));
    for(const row of roles)roster.append(el('span','flow-role',row.label));
    center.append(roster);
   }
  }
  const groups=groupedFlowLinks(graph,current.key,scope),lane=el('div','flow-groups');
  let groupRendered=0;
  for(const name of groupsOrder){
   const list=groups.get(name);if(!list?.size)continue;
   groupRendered++;
   const group=el('section','flow-group');group.dataset.relationship=name;
   const bar=el('header','flow-group-heading');bar.append(el('h4','',name),el('span','',String(list.size)));group.append(bar);
   const cards=el('div','flow-group-cards');
   for(const value of list.values())cards.append(card(value.node,{relation:[...value.labels].join(' · '),pins:[...value.pins].join(' · ')}));
   group.append(cards);lane.append(group);
  }
  if(current.kind==='story'&&ownChapters.length===0){
   groupRendered++;
   const group=el('section','flow-group flow-empty-group');group.dataset.relationship='하위 콘텐츠';
   group.append(el('h4','','챕터'),el('p','','게시된 챕터가 없습니다.'));
   if(submit&&session?.storyEnabled===true)group.append(addButton('chapter',{root,current}));
   lane.append(group);
  }
  if(groupRendered){lane.style.setProperty('--flow-columns',String(groupRendered));stage.append(lane);}
  else stage.append(el('p','flow-empty','확인된 연결이 없습니다.'));
  graphArea.append(stage);renderPending();
 }
 function renderStoryFrame(story,scope){
  const full=el('div','flow-story-frame-board'),frame=el('section','flow-story-frame');
  const head=el('header','flow-story-frame-heading flow-center');
  const fields=el('div');fields.append(el('span','flow-tag','스토리 · r'+story.revision),el('h3','',story.title));
  const headActions=el('div','flow-story-heading-actions'),more=btn('관계 목록');
  more.addEventListener('click',()=>{relationsOnly=true;render();scrollHome();},{signal});
  headActions.append(openLink(story),more);head.append(fields,headActions);frame.append(head);
  const inner=el('div','flow-story-subframes');
  function sub(label,kind){
   const g=el('section','flow-story-subframe flow-story-'+kind+'-group'),header=el('header','flow-group-heading');
   header.append(el('h4','',label));g.append(header);inner.append(g);return {g,header};
  }
  const scoped=[...scope].map(k=>graph.nodes.get(k)).filter(Boolean);
  const byStory=(node,kind)=>node.kind===kind&&(kind==='direction'?node.raw.storyOwnerId===story.id:node.raw.design?.story?.id===story.id);
  for(const [label,kind] of [['챕터','chapter'],['대사','dialogue'],['연출','direction']]){
   const rows=scoped.filter(node=>byStory(node,kind)),{g,header}=sub(label,kind);
   if(kind==='chapter')g.dataset.relationship='하위 콘텐츠';
   header.append(el('span','',String(rows.length)));
   if(rows.length){
    const stack=el('div','flow-story-card-list');
    for(const n of rows)stack.append(card(n));
    g.append(stack);
   }else g.append(el('p','flow-card-meta','게시된 '+(kind==='direction'?'연출 이미지가':label+'가')+' 없습니다.'));
  }
  const {g:cast,header:castHeader}=sub('등장인물','cast');
  const roles=story.raw.script?.roles??[];
  const external=el('section','flow-character-frame');
  const ref=el('header','flow-group-heading');
  external.append(el('span','flow-external-tag','외부 참조'));
  ref.append(el('h4','','캐릭터 설계'));
  const pins=[...groupedFlowLinks(graph,story.key,scope).get('참조·원본')?.values()??[]]
   .filter(r=>['character','plan'].includes(r.node?.kind)||[...r.labels].some(label=>label.startsWith('캐릭터')));
  const names=el('div','flow-story-role-list'),pairs=[];
  const loose=el('div','flow-story-role-list flow-story-unlinked');
  const matchingTitles=new Map();
  if(pins.length)external.dataset.relationship='참조·원본';
  ref.append(el('span','',String(pins.length)));external.append(ref);
  if(pins.length){
   const stack=el('div','flow-story-card-list');
   for(const row of pins){
    const target=card(row.node,{relation:[...row.labels].join(' · '),pins:[...row.pins].join(' · ')});
    stack.append(target);
    if(row.node?.kind!=='character')continue;
    // Both ends are projected from the same published reference, never matched by display name.
    const key=row.node.key;
    const source=el('button','flow-role flow-linked-role',row.node.title);
    source.type='button';source.dataset.characterSource=key;source.addEventListener('click',()=>pickNode(row.node),{signal});
    target.dataset.characterTarget=key;
    names.append(source);pairs.push({key,source,target});
    matchingTitles.set(row.node.title,(matchingTitles.get(row.node.title)??0)+1);
   }
   external.append(stack);
  }else external.append(el('p','flow-card-meta','연결된 캐릭터 설계가 없습니다.'));
  const roleCounts=new Map();
  for(const role of roles)roleCounts.set(role.label,(roleCounts.get(role.label)??0)+1);
  // Only suppress a redundant display label; this does not create a role-to-character binding.
  for(const role of roles)if(matchingTitles.get(role.label)!==1||roleCounts.get(role.label)!==1)
   loose.append(el('span','flow-role',role.label));
  castHeader.append(el('span','',String(roles.length)));
  if(pairs.length)cast.append(names);
  if(loose.childElementCount)cast.append(el('p','flow-card-meta','스토리 원문에만 표시된 이름'),loose);
  if(!pairs.length&&!roles.length)cast.append(el('p','flow-card-meta','등장인물이 없습니다.'));
  frame.append(inner);
  full.append(frame,external);graphArea.append(full);
  if(!pairs.length)return;
  const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg');
  svg.classList.add('flow-story-reference-wire');svg.setAttribute('aria-hidden','true');
  for(const pair of pairs){
   pair.path=doc.createElementNS(ns,'path');pair.path.dataset.characterReference=pair.key;
   svg.append(pair.path);
   for(const anchor of [pair.source,pair.target]){
    anchor.addEventListener('pointerenter',()=>pair.path.classList.add('is-highlighted'),{signal});
    anchor.addEventListener('pointerleave',()=>pair.path.classList.remove('is-highlighted'),{signal});
    anchor.addEventListener('focusin',()=>pair.path.classList.add('is-highlighted'),{signal});
    anchor.addEventListener('focusout',()=>pair.path.classList.remove('is-highlighted'),{signal});
   }
  }
  full.append(svg);
  function redraw(){
   if(!full.isConnected)return;
   const base=full.getBoundingClientRect(),storyBox=frame.getBoundingClientRect(),characterBox=external.getBoundingClientRect();
   if(!base.width||!base.height)return;
   svg.setAttribute('viewBox','0 0 '+base.width+' '+base.height);
   const stacked=characterBox.top>=storyBox.bottom;
   pairs.forEach(({path,source,target},i)=>{
    const left=source.getBoundingClientRect(),right=target.getBoundingClientRect();
    const x=left.right-base.left,y=left.top+left.height/2-base.top,ey=right.top+right.height/2-base.top;
    if(stacked){
     const ex=right.right-base.left,edge=Math.max(storyBox.right,characterBox.right)-base.left;
     const lane=edge+(base.width-edge)*(i+1)/(pairs.length+1);
     path.setAttribute('d',`M${x} ${y} H${lane} V${ey} H${ex}`);
    }else{
     const ex=right.left-base.left,start=storyBox.right-base.left,end=characterBox.left-base.left,mid=(start+end)/2;
     path.setAttribute('d',`M${x} ${y} H${start} C${mid} ${y} ${mid} ${ey} ${end} ${ey} H${ex}`);
    }
   });
  }
  const observer=typeof win.ResizeObserver==='function'?new win.ResizeObserver(redraw):null;
  observer?.observe(full);observer?.observe(cast);observer?.observe(external);
  for(const {source,target} of pairs){observer?.observe(source);observer?.observe(target);}
  win.addEventListener('resize',redraw);
  const raf=win.requestAnimationFrame(redraw);
  stopWire=()=>{observer?.disconnect();win.removeEventListener('resize',redraw);win.cancelAnimationFrame(raf);};
 }
 async function readCatalog(spec){
  let data=await request(flowReadUrl(spec,projectId));
  if(spec.path==='/api/audio-workspace'){
   const first=data,rows=[...(Array.isArray(first.results)?first.results:[])],seen=new Set();
   let cursor=first.nextCursor;
   while(typeof cursor==='string'&&/^a[12]\./u.test(cursor)&&!seen.has(cursor)&&seen.size<512&&!signal.aborted){
    seen.add(cursor);const response=await request(flowReadUrl(spec,projectId,{cursor}));rows.push(...(response.results??[]));cursor=response.nextCursor;
   }
   data={results:rows};
  }
  if(spec.key==='assembly'&&Array.isArray(data.assemblies)){
   const out=[];
   for(let i=0;i<data.assemblies.length;i+=4){
    const batch=await Promise.all(data.assemblies.slice(i,i+4).map(async row=>{
     try{return (await request(flowReadUrl(spec,projectId,{item:row.assemblyId}))).assembly??row;}catch{return row;}
    }));
    out.push(...batch);
   }
   data={assemblies:out};
  }
  return data;
 }
 function paintGraph(){
  graph=composeContentFlow(state);
  const priorSelection=selected;
  if(!graph.stories.some(n=>n.id===selected)){
   selected=graph.stories[0]?.id??null;focus=selected?flowKey('story',selected):null;
  }
  const found=new Set([...graph.nodes.values()].flatMap(n=>[n.requestId,n.id]).filter(Boolean));
  const unresolved=pending.filter(r=>!found.has(r.id));if(unresolved.length!==pending.length){pending=unresolved;putPending();}
  render();if(priorSelection!==selected)scrollHome();
 }
 function planRefresh(){
  clearTimeout(timer);
  if(pending.length&&doc.visibilityState!=='hidden'&&!signal.aborted)
   timer=setTimeout(()=>void refreshData(true),pollMs);
 }
 async function refreshData(onlyPending=false){
  if(signal.aborted)return;
  if(loading){readAgain=true;return;}
  loading=true;refresh.disabled=true;
  statusText(onlyPending?'게시된 결과를 확인하는 중…':'스토리와 콘텐츠 연결을 읽는 중…');
  try{
   const specs=onlyPending?flowCatalogs.filter(c=>['stories','characters','directions'].includes(c.key)):flowCatalogs;
   for(let pass=0;pass<specs.length&&!signal.aborted;pass+=4){
    await Promise.all(specs.slice(pass,pass+4).map(async spec=>{
     try{const data=await readCatalog(spec);if(!data||typeof data!=='object')throw Error('FLOW_CATALOG_FORMAT');state[spec.key]=data;failures.delete(spec.key);}
     catch{if(!signal.aborted)failures.add(spec.key);}
    }));
    if(!signal.aborted)paintGraph();
   }
   if(signal.aborted)return;
   statusText(failures.has('stories')?'스토리 목록을 읽지 못했습니다. 다시 조회해 주세요.':
    failures.size?'읽지 못한 카탈로그 '+failures.size+'개가 있습니다. 현재 확인된 연결만 보여줍니다.':'');
  }finally{
   loading=false;refresh.disabled=false;
   if(!signal.aborted){render();if(readAgain){readAgain=false;void refreshData();}else planRefresh();}
  }
 }
 async function remember(command,response){
  const receipt=await response.clone().json().catch(()=>null);
  if(!isQueuedRequest(response,receipt))return false;
  const source=hosted?'space':'local';
  const id='request.official.'+await sha256Hex(new TextEncoder().encode(JSON.stringify(['request.official.v1',source,projectId,receipt.queueId])));
  if(!pending.some(p=>p.id===id)){pending.unshift({id,label:command.payload?.title??formalTypes[command.requestType]??'콘텐츠 요청',since:Date.now()});putPending();}
  renderPending();void refreshData(true);return true;
 }
 function closeDrawer(){if(drawer?.open)drawer.close();}
 async function openIntake(kind,context){
  if(signal.aborted||!submit)return;
  if(drawer?.open){drawer.focus();return;}
  const panel=el('dialog','flow-intake');drawer=panel;
  const header=el('header','flow-intake-heading'),h=el('h3','',labels[kind]+' 정식 요청'),close=btn('닫기');
  h.id='flow-intake-title';panel.setAttribute('aria-labelledby',h.id);header.append(h,close);
  const module=el('div','flow-intake-module'),left=el('aside','flow-intake-list'),roster=el('ul'),tools=el('div'),content=el('div','flow-intake-content');
  left.append(tools,roster);module.append(left,content);panel.append(header,module);doc.body.append(panel);
  const ctrl=new AbortController(),life=AbortSignal.any([signal,ctrl.signal]);
  panel.addEventListener('close',()=>{ctrl.abort();panel.remove();if(drawer===panel)drawer=null;},{once:true});
  close.addEventListener('click',()=>panel.close(),{signal:life});
  const abort=()=>panel.close();signal.addEventListener('abort',abort,{once:true});
  ctrl.signal.addEventListener('abort',()=>signal.removeEventListener('abort',abort),{once:true});
  panel.showModal();
  const wrapped=async command=>{
   const response=await submit(command);
   if(response.status===202)void remember(command,response).then(ok=>{
    if(ok)win.setTimeout(()=>{if(panel.open)panel.close();},100);
   }).catch(()=>{statusText('요청은 접수됐지만 목록에서 결과를 자동 확인하지 못했습니다.');});
   return response;
  };
  const common={items:roster,detail:content,tools,projectId,request,submit:wrapped,signal:life};
  const parent=context?.root?.id,active=context?.current;
  const chapter=active?.kind==='chapter'?active.id:active?.kind==='dialogue'?active.raw.design?.chapter?.id:
   active?.kind==='direction'?active.raw.storyDirection?.storyId:context?.chapters?.length===1?graph.nodes.get(context.chapters[0])?.id:undefined;
  try{
   if(kind==='character'||kind==='plan'){
    await mountCharacterDesign({...common,item:kind==='plan'?active?.id:null,characterTab:kind==='plan'?'plan':'overview',contained:true,
     navigate:extra=>q('character-design',extra)});
   }else{
    await mountStoryWorkspace({...common,item:kind==='story'?null:parent,storyTab:kind==='story'?'story':kind,storyChapter:chapter,
     navigate:extra=>q('story',extra),contained:true});
   }
   if(life.aborted)return;
   const targets={story:'스토리 생성 요청',chapter:'챕터 버전 생성',dialogue:'대사 버전 생성',direction:'연출 이미지 버전 생성',character:'캐릭터 설계 추가',plan:'기획 추가'};
   panel.querySelectorAll('button').forEach(b=>{if(b.getAttribute('aria-label')===targets[kind]&&!b.disabled)b.dataset.flowIntakeAdd='true';});
   panel.querySelector('button[data-flow-intake-add]')?.click();
  }catch{if(!life.aborted)content.replaceChildren(el('p','flow-empty','정식 요청 화면을 읽지 못했습니다.'));}
 }
 chooser.addEventListener('change',()=>selectStory(chooser.value||null,true),{signal});
 refresh.addEventListener('click',()=>void refreshData(),{signal});
 back.addEventListener('click',()=>selectStory(selected),{signal});
 zoomIn.addEventListener('click',()=>updateZoom(zoom+.15),{signal});zoomOut.addEventListener('click',()=>updateZoom(zoom-.15),{signal});
 reset.addEventListener('click',()=>updateZoom(1),{signal});
 let drag;
 board.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0||e.target.closest('a,button,input,select,label'))return;
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:board.scrollLeft,top:board.scrollTop};
  board.setPointerCapture(e.pointerId);board.classList.add('flow-drag');
 },{signal});
 board.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId){board.scrollLeft=drag.left+drag.x-e.clientX;board.scrollTop=drag.top+drag.y-e.clientY;}},{signal});
 board.addEventListener('lostpointercapture',()=>{drag=null;board.classList.remove('flow-drag');},{signal});
 doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='visible'&&pending.length)void refreshData(true);else clearTimeout(timer);},{signal});
 signal.addEventListener('abort',()=>{clearTimeout(timer);stopWire?.();closeDrawer();},{once:true});
 updateZoom(1);render();await refreshData();
}
