import {conceptMarkdown} from './local-concept-category-ui.mjs';
import {appendCatalogDetailAction,createCatalogRegenerateButton,createCatalogLinkIcon,mountCatalogDetailTabs,mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {validStoryRequest,validStoryRecord,storyTypes,storySchemas,storyPath,storyNpcId} from './story-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const pages=[['overview','개요'],['plan','기획'],['image','이미지']];
const pin=row=>({id:row.storyId,revision:row.revision,officialRequestId:row.officialRequestId});
export function characterDesignCommand({mode,projectId,source=null,title,intent,sourceNpcId=null,imageNpcIds=[]}){
 const payload={schemaVersion:storySchemas[4],projectId,action:mode,title:title.trim(),intent:intent.trim(),
  source:source?pin(source):null,sourceNpcId,...(mode==='link-npc'?{imageNpcIds}:{}),...(mode==='regenerate-plan'?{parentId:source?.character?.base?.id}:{})};
 if(!validStoryRequest(payload,storyTypes[4]))return null;
 return payload;
}
export const characterDocumentMarkdown=row=>row.markdown??(row.script?.beats??[]).map(b=>b.direction).join('\n\n');

export async function mountCharacterDesign({items,detail,tools,projectId,request,submit,signal,item,navigate,characterTab,characterPlan,characterImage,deletePlan,contained=false}){
 const doc=detail.ownerDocument;
 const el=(tag,text,cls)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 const button=text=>Object.assign(el('button',text,'prop-control'),{type:'button'});
 const option=(id,text)=>Object.assign(el('option',text),{value:id});
 const label=(text,input)=>{const wrap=el('label',text,'prop-form-field');wrap.append(input);return wrap;};
 let rows=[],plans=[],current=item,tab=['plan','image'].includes(characterTab)?characterTab:'overview',plan=(characterTab==='image'?characterImage:characterPlan)??'',lifetime,modal,err=false;
 const surface=el('section'),status=el('p',undefined,'meta');
 status.setAttribute('role','status');detail.replaceChildren(surface,status);
 const action=(label,onClick)=>{const b=button(label);b.addEventListener('click',onClick);return b;};
 const roster=mountCatalogRosterLayout({items,tools,signal,searchLabel:'캐릭터 검색',searchKey:'ngs:characters:'+projectId,
  create:submit?()=>action('+',()=>open('generate')):undefined,createLabel:'캐릭터 설계 추가',onChange:draw,refresh:load});
 function url(id,view='overview',child=''){
  const u=new URL(navigate({item:id}),doc.baseURI);
  if(view!=='overview')u.searchParams.set('characterTab',view);
  if(child)u.searchParams.set(view==='image'?'characterImage':'characterPlan',child);
  return u.href;
 }
 function follow(link,select){link.addEventListener('click',e=>{
  if(e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();select();
 });}
 function select(id,page='overview',child=''){
  current=id;tab=page;plan=child;if(!contained)globalThis.history?.replaceState(null,'',url(id,page,child));show();
 }
 function draw(){
  const matches=searchCatalogRoster(rows.map(x=>({...x,id:x.storyId})),roster.query,['title','intent']);
  const page=roster.page(matches,current);
  roster.replace(page.length?page.map(x=>{
   const link=roster.row({id:x.id,title:x.title,subtitle:'개요 r'+x.revision,href:url(x.id),current:x.id===current});
   follow(link.link,()=>select(x.id));return link.entry;
  }):[el('li',err?'캐릭터 목록을 읽지 못했습니다.':'등록된 캐릭터 설계가 없습니다.','meta')]);
 }
 async function load(){
  try{
   const x=await request(storyPath+'?'+new URLSearchParams({projectId,view:'characters'}));
   if(!Array.isArray(x?.characters)||!Array.isArray(x?.plans)||x.characters.some(r=>!validStoryRecord(r)||r.character?.kind!=='overview')||x.plans.some(r=>!validStoryRecord(r)||r.character?.kind!=='plan'))throw Error('CHARACTER_READ_INVALID');
   rows=x.characters;plans=x.plans;err=false;
  }catch{err=true;}
  if(signal.aborted)return;
  if(!rows.some(x=>x.storyId===current))current=rows[0]?.storyId??null;
  show();
 }
 function document(row,owner){owner.append(conceptMarkdown(characterDocumentMarkdown(row)));}
 function show(){
  lifetime?.abort();lifetime=new AbortController();
  const life=AbortSignal.any([signal,lifetime.signal]);
  draw();const row=rows.find(x=>x.storyId===current);
  if(!row){surface.replaceChildren(el('h3','캐릭터 설계'),el('p','스토리에 사용할 인물의 개요와 세부 기획을 작성합니다. NPC 리소스는 생성하지 않습니다.','meta'));return;}
  const headingAction=submit&&tab==='overview'?createCatalogRegenerateButton(doc,'개요 재생성',()=>open('regenerate',row),life):null;
  const panel=mountCatalogDetailTabs(surface,{pages,active:tab,href:k=>url(row.storyId,k),idPrefix:'character-design',label:'캐릭터 설계 상세',signal:life});
  for(const a of surface.querySelectorAll('[role=tab]'))follow(a,()=>select(row.storyId,a.id.split('-').at(-1)));
  if(tab==='image'){showImage(row,panel,life);return;}
  if(tab==='overview'){
   appendCatalogDetailAction(panel,headingAction);
   document(row,panel);return;
  }
  const children=plans.filter(x=>x.character.base.id===row.storyId);
  const {viewer,tools,rows:entries}=mountCatalogMediaSplit(panel,{kind:'character-plans'});
  const nested=mountCatalogRosterLayout({items:entries,tools,signal:life,create:submit?()=>action('+',()=>open('plan',row)):undefined,
   createLabel:'기획 추가',refresh:load,
   deleteItem:deletePlan?({id,expected})=>deletePlan({parentId:row.storyId,planId:id,...expected}):undefined,
   canDelete:({expected})=>Boolean(expected),confirmDelete:true,
   deleteMessage:'선택한 기획만 정식 삭제 요청으로 처리합니다. 다른 문서에서 참조 중이면 삭제되지 않습니다.',
   searchLabel:'기획 검색',searchKey:'ngs:character-plans:'+row.storyId,onChange:drawPlans});
  function drawPlans(){
   const found=children.find(x=>x.storyId===plan);
   const matches=searchCatalogRoster(children.map(x=>({...x,id:x.storyId})),nested.query,['title','intent']);
   nested.replace(nested.page(matches,plan).map(x=>{
    const link=nested.row({id:x.id,title:x.title,subtitle:'개요 r'+x.character.base.revision,
     href:url(row.storyId,'plan',x.id),current:x.id===plan,expected:{revision:x.revision,officialRequestId:x.officialRequestId}});
    follow(link.link,()=>select(row.storyId,'plan',x.id));return link.entry;
   }));
   viewer.replaceChildren();
   if(!found){viewer.append(el('p',children.length?'기획을 선택해 주세요.':'게시된 기획이 없습니다.','meta'));return;}
   appendCatalogDetailAction(viewer,submit?createCatalogRegenerateButton(doc,'기획 재생성',()=>open('regenerate-plan',found),life):null);
   document(found,viewer);
  }
  drawPlans();
 }
 const npcCatalog=(life)=>request('/api/npc-workspace?'+new URLSearchParams({projectId}),{signal:life}).then(data=>{
  if(!Array.isArray(data?.npcs))throw Error('NPC_ROSTER_UNAVAILABLE');
  return data.npcs.filter(npc=>storyNpcId(npc?.id)&&!['deleted','archived'].includes(npc.status));
 });
 async function showImage(row,panel,life){
  const ids=row.character.imageNpcIds??[],active=ids.includes(plan)?plan:ids[0],editable=submit&&typeof row.markdown==='string';
  const {viewer,tools,rows:items}=mountCatalogMediaSplit(panel,{kind:'character-images'});
  let docs=new Map(),readFailed=false,lastPayload,lastKey;
  const updateLinks=async imageNpcIds=>{
   const payload=characterDesignCommand({mode:'link-npc',projectId,source:row,title:row.title,intent:row.intent,imageNpcIds});
   if(!payload)throw Error('NPC_IMAGE_LINK_INVALID');
   const fingerprint=JSON.stringify(payload);
   if(fingerprint!==lastPayload){lastPayload=fingerprint;lastKey=browserRequestId();}
   const response=await submit({requestType:storyTypes[4],idempotencyKey:lastKey,payload});
   if(response.status===409)throw Object.assign(Error('CHARACTER_REVISION_CONFLICT'),{code:'CATALOG_SELECTION_STALE'});
   if(!isQueuedRequest(response,await response.json().catch(()=>null)))throw Error('NPC_IMAGE_LINK_NOT_QUEUED');
  };
  const nested=mountCatalogRosterLayout({items,tools,signal:life,create:editable?()=>action('+',()=>openNpcLink(row)):undefined,
   createLabel:'NPC 설계 연결 추가',searchLabel:'NPC 설계 검색',searchKey:'ngs:character-images:'+row.storyId,refresh:load,onChange:drawImages,
   deleteSelection:editable&&ids.length?async selection=>{
    const removed=new Set(selection.map(entry=>entry.id));await updateLinks(ids.filter(id=>!removed.has(id)));
   }:undefined,confirmDelete:true,hideUnavailableEdit:true,
   deleteMessage:'캐릭터 설계에서 선택한 이미지 연결만 끊습니다. NPC 설계와 포트레이트는 삭제되지 않습니다.',
   selectionLabels:{action:'선택 연결 해제',selectAll:'이 페이지의 연결만 선택',heading:'선택한 NPC 설계 연결 해제',
    confirm:'연결 해제 요청',accepted:'NPC 연결 해제 요청을 접수했습니다. 게시된 뒤 목록을 갱신해 주세요.'}});
  function drawImages(){
   const entries=ids.map(id=>({id,title:docs.get(id)?.name??id}));
   const visible=nested.page(searchCatalogRoster(entries,nested.query,['title','id']),active);
   nested.replace(visible.length?visible.map(x=>{
    const link=nested.row({id:x.id,title:x.title,subtitle:x.id===ids[0]?'대표':undefined,
     href:url(row.storyId,'image',x.id),current:x.id===active});
    follow(link.link,()=>select(row.storyId,'image',x.id));return link.entry;
   }):[el('li',nested.query.trim()?'검색 결과가 없습니다.':'연결된 NPC가 없습니다.','meta')]);
  }
  drawImages();
  if(!active){viewer.append(el('p','NPC 설계를 연결하면 포트레이트를 볼 수 있어요.','meta'));return;}
  const dest=new URL(navigate({item:active,catalogArea:'npcs'}),doc.baseURI);
  dest.searchParams.set('projectId',projectId);dest.searchParams.set('catalogArea','npcs');dest.searchParams.set('item',active);
  for(const key of ['characterTab','characterPlan','characterImage'])dest.searchParams.delete(key);
  const controls=el('div',undefined,'category-roster-actions catalog-detail-panel-actions');
  if(editable&&active!==ids[0]){
   const primary=action('대표로 지정',async()=>{
    primary.disabled=true;
    try{
     await updateLinks([active,...ids.filter(id=>id!==active)]);
     status.textContent='대표 NPC 변경 요청을 접수했습니다. 게시된 뒤 목록을 갱신해 주세요.';
    }catch(e){
     if(e.code==='CATALOG_SELECTION_STALE'){await load();status.textContent='연결이 바뀌었습니다. 최신 목록에서 다시 선택해 주세요.';}
     else status.textContent='변경 요청을 확인하지 못했습니다. 같은 내용으로 다시 시도해 주세요.';
    }finally{primary.disabled=false;}
   });
   controls.append(primary);
  }
  controls.append(createCatalogLinkIcon(doc,'NPC 설계 열기',dest.href));
  const visible=el('div',undefined,'character-representative-image'),message=el('p','포트레이트를 불러오는 중입니다.','meta');
  visible.append(message);viewer.append(controls,visible);
  try{docs=new Map((await npcCatalog(life)).map(npc=>[npc.id,npc]));}catch{readFailed=true;}
  if(life.aborted)return;
  drawImages();
  const npc=docs.get(active),sha256=npc?.representativePortraitSha256;
  if(!npc){message.textContent=readFailed?'NPC 설계 목록을 읽지 못했습니다.':'연결된 NPC 설계를 찾을 수 없습니다.';return;}
  if(typeof sha256!=='string'||! /^[a-f0-9]{64}$/u.test(sha256)){message.textContent='등록된 대표 포트레이트가 없습니다.';return;}
  const image=el('img');image.alt=(npc.name??row.title)+' 대표 포트레이트';
  image.style.maxWidth='100%';image.style.maxHeight='65vh';image.style.objectFit='contain';
  image.addEventListener('error',()=>{message.textContent='대표 포트레이트를 읽지 못했습니다.';visible.replaceChildren(message);},{once:true,signal:life});
  image.src='/api/npc-workspace?'+new URLSearchParams({projectId,npcId:active,media:'portrait/representative/portrait',sha256});
  visible.replaceChildren(image);
 }
 function openNpcLink(row){
  if(modal||!submit||signal.aborted)return;
  const controller=new AbortController();
  const dlg=el('dialog',undefined,'npc-one-stop-dialog story-editor'),form=el('form'),note=el('p',undefined,'meta');
  const previous=row.character.imageNpcIds??[],picked=new Set(previous);
  let primary=previous[0],names=new Map();
  const caption='NPC 설계 연결 추가';dlg.setAttribute('aria-label',caption);
  const choices=el('fieldset',undefined,'story-character-picker-list');
  const representative=el('select');representative.setAttribute('aria-label','대표 NPC');
  const search=el('input');search.type='search';search.placeholder='NPC 이름으로 검색';search.setAttribute('aria-label','NPC 검색');
  const confirm=Object.assign(button('연결 요청'),{type:'submit',disabled:true});
  const close=action('닫기',()=>leave());
  form.append(search,choices,label('대표 NPC',representative),confirm,close);
  dlg.append(el('h3',caption),form,note);note.setAttribute('role','status');note.textContent='NPC 설계 목록을 불러오는 중입니다.';
  let pending=false,ready=false,key,prior,rows=[];
  const ordered=()=>primary?[primary,...[...picked].filter(id=>id!==primary)]:[];
  function update(){
   choices.disabled=representative.disabled=pending||!ready;
   representative.replaceChildren(...[...picked].map(id=>option(id,names.get(id)??id)));
   if(!picked.has(primary))primary=picked.values().next().value;
   representative.value=primary??'';
   confirm.textContent='연결 요청';
   confirm.disabled=pending||!ready||picked.size===previous.length;
  }
  function paintChoices(){
   const visible=searchCatalogRoster(rows.filter(npc=>!previous.includes(npc.id)),search.value,['name','role']);
   choices.replaceChildren(...(visible.length?visible.map(npc=>{
    const check=el('input');check.type='checkbox';check.checked=picked.has(npc.id);
    check.addEventListener('change',()=>{
     if(check.checked)picked.add(npc.id);else picked.delete(npc.id);
     update();
    });
    return label(npc.name??npc.id,check);
   }):[el('p',search.value?'검색 결과가 없습니다.':'추가할 NPC 설계가 없습니다.','meta')]));
  }
  function leave(force=false){
   if(!force&&pending)return;
   controller.abort();dlg.close();dlg.remove();modal=null;signal.removeEventListener('abort',abort);
  }
  const abort=()=>leave(true);signal.addEventListener('abort',abort,{once:true});
  dlg.addEventListener('cancel',e=>{e.preventDefault();leave();});
  representative.addEventListener('change',()=>{primary=representative.value;update();});
  search.addEventListener('input',paintChoices);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(confirm.disabled)return;
   const imageNpcIds=ordered(),fingerprint=JSON.stringify(imageNpcIds);
   const payload=characterDesignCommand({mode:'link-npc',projectId,source:row,title:row.title,intent:row.intent,imageNpcIds});
   if(!payload){note.textContent='연결할 NPC 목록을 확인해 주세요.';return;}
   if(prior!==fingerprint){key=browserRequestId();prior=fingerprint;}
   pending=close.disabled=true;update();
   try{
    const response=await submit({requestType:storyTypes[4],idempotencyKey:key,payload});
    const result=await response.json();
    if(isQueuedRequest(response,result)){
     leave(true);status.textContent='NPC 연결 변경 요청을 접수했습니다. 완료 후 목록을 갱신해 주세요.';
    }else if(response.status===409){
     leave(true);await load();status.textContent='캐릭터 설계가 변경됐습니다. 최신 목록에서 다시 선택해 주세요.';
    }else note.textContent='NPC 연결 요청을 접수하지 못했습니다.';
   }catch{note.textContent='같은 내용으로 다시 제출하면 접수 상태를 확인합니다.';}
   finally{pending=close.disabled=false;update();}
  });
  function showChoices(items,error=false){
   if(controller.signal.aborted)return;
   rows=[...items,...previous.filter(id=>!items.some(npc=>npc.id===id)).map(id=>({id,name:'기존 NPC · '+id}))];
   names=new Map(rows.map(npc=>[npc.id,npc.name??npc.id]));
   ready=true;note.textContent=error?'NPC 목록을 읽지 못했습니다.':'';
   paintChoices();update();search.focus();
  }
  modal=dlg;doc.body.append(dlg);dlg.showModal();
  void npcCatalog(controller.signal).then(items=>showChoices(items),()=>showChoices([],true));
 }

 function open(mode,row=null){
  if(!submit||modal||signal.aborted)return;
  const dlg=el('dialog',undefined,'npc-one-stop-dialog story-editor'),form=el('form'),note=el('p',undefined,'meta');
  const caption={generate:'캐릭터 설계 추가',regenerate:'개요 재생성',plan:'기획 추가','regenerate-plan':'기획 재생성'}[mode];
  dlg.setAttribute('aria-label',caption);dlg.append(el('h3',caption),form,note);note.setAttribute('role','status');
  const regenerating=mode==='regenerate'||mode==='regenerate-plan';
  const title=Object.assign(el('input'),{value:regenerating?row.title:'',maxLength:100,required:true,readOnly:regenerating});
  const intent=Object.assign(el('textarea'),{maxLength:4000,required:true,rows:6});
  intent.placeholder=mode==='plan'?'예: 궁지에 몰렸을 때의 행동과 어휘를 구체화.':'예: 마을 아이들을 받아 온 무당 할머니. 말은 짧고, 앞에서는 엄격하지만 뒤에서 챙긴다.';
  const seed=el('select');seed.append(option('','NPC 기획을 참조하지 않음'));
  form.append(label(mode==='plan'||mode==='regenerate-plan'?'기획 이름':'인물 이름',title));
  if(mode==='generate'){
   form.append(label('기존 NPC 개요 참조 (선택)',seed));
   void request('/api/npc-workspace?'+new URLSearchParams({projectId})).then(value=>{
    if(!dlg.isConnected||!Array.isArray(value?.npcs))return;
    for(const x of value.npcs)seed.append(option(x.id,x.name));
   }).catch(()=>{});
  }
  form.append(label(mode==='regenerate-plan'?'기획 변경 지시':mode==='regenerate'?'개요 변경 지시':'생성 요청 사항',intent));
  const send=Object.assign(button('정식 요청 보내기'),{type:'submit'}),close=action('닫기',()=>leave());
  form.append(send,close);
  let pending=false,key=null,fingerprint;
  function leave(force=false){if(pending&&!force)return;dlg.close();dlg.remove();modal=null;signal.removeEventListener('abort',abort);}
  const abort=()=>leave(true);signal.addEventListener('abort',abort,{once:true});
  dlg.addEventListener('cancel',e=>{e.preventDefault();leave();});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(pending)return;
   const p=characterDesignCommand({mode,projectId,source:row,title:title.value,intent:intent.value,sourceNpcId:seed.value||null});
   if(!p){note.textContent='필수 입력을 확인해 주세요.';return;}
   if(fingerprint!==JSON.stringify(p)){key=browserRequestId();fingerprint=JSON.stringify(p);}
   send.disabled=close.disabled=pending=true;
   try{
    const r=await submit({requestType:storyTypes[4],idempotencyKey:key,payload:p});
    const result=await r.json();
    if(isQueuedRequest(r,result)){
     leave(true);status.textContent='정식 요청을 접수했습니다. 완료 후 목록을 갱신해 주세요.';
    }else note.textContent='정식 요청을 접수하지 못했습니다.';
   }catch{note.textContent='같은 내용으로 다시 제출하면 접수 상태를 확인합니다.';}
   finally{send.disabled=close.disabled=pending=false;}
  });
  modal=dlg;doc.body.append(dlg);dlg.showModal();(regenerating?intent:title).focus();
 }
 await load();
}
