// Card-specific data and operations in the same NGS navigation, roster and detail shell as Binari.
import {mountCatalogRosterLayout,mountCatalogDetailTabs,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {conceptMarkdown} from './local-concept-category-ui.mjs';
const projectId='card-company';
const labels={concept:'마스터 컨셉',frame:'UI',character:'캐릭터'};
const groups=[
 ['documents','문서',[['concept',labels.concept,true]]],
 ['images','이미지',[['frame',labels.frame,true],['character',labels.character,true]]],
];
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const control=(text,primary=false)=>{const b=el('button',text,'prop-control'+(primary?' prop-primary-control':''));b.type='button';return b;};
const href=(kind,extra={})=>'/?'+new URLSearchParams({projectId,catalogArea:kind,...extra});
const imageUrl=id=>'/api/card-company/image/'+id;
const has=(obj,key)=>Object.hasOwn(obj,key);
export async function mountCardProject({search,signal,mountProjectCategoryNavigation}){
 const $=id=>document.getElementById(id);
 const kind=has(labels,search.get('catalogArea'))?search.get('catalogArea'):'concept';
 let selected=search.get('item'),view=['asset','jobs','preview'].includes(search.get('view'))?search.get('view'):'asset';
 let artId=kind==='character'&&selected?selected:'',frameId=kind==='frame'&&selected?selected:'';
 let state={records:[],jobs:[]},session,dialog=null,refreshing=null,lastDetailKey='',lastRosterKey='';
 const workspace=$('project-workspace'),items=$('workspace-items'),detail=$('workspace-detail'),tools=$('concept-category-tools'),status=$('workspace-status');
 $('app').classList.remove('project-home');$('project-home').hidden=true;
 for(const id of ['project-workspace','workspace-identity','workspace-tools'])$(id).hidden=false;
 $('workspace-title').textContent='DECK//HACK (가칭)';$('workspace-icon').textContent='DE';
 $('area-title').textContent=labels[kind];$('workspace-sync-progress').hidden=true;
 workspace.classList.remove('map-workspace-surface','content-flow-workspace','npc-folder-workspace');workspace.classList.add('card-company-workspace','catalog-roster-workspace');
 const aside=items.closest('aside');aside.hidden=false;aside.classList.remove('npc-roster-list','prop-roster','cinematic-source-roster');aside.removeAttribute('aria-label');aside.setAttribute('aria-labelledby','items-title');
 $('items-title').textContent=labels[kind];$('items-title').hidden=true;
 items.className='';items.replaceChildren();tools.replaceChildren();detail.className='surface catalog-detail';detail.removeAttribute('aria-busy');
 mountProjectCategoryNavigation({projectId,tab:kind,signal,groups});
 const note=(text,error=false)=>{if(signal.aborted)return;status.textContent=text;status.hidden=!text;status.classList.toggle('error',error);};
 note('프로젝트 연결을 확인하는 중…');detail.replaceChildren(el('p','항목을 읽고 있습니다.','meta'));
 const api=async(path,body)=>{
  const r=await fetch('/api/card-company/'+path,{signal,cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-NPCGen-Csrf':session.csrfToken,'X-NPCGen-Frontend-Context':session.contextId},body:JSON.stringify(body)}:{})});
  const v=await r.json();if(!r.ok)throw Error(v.error||'CARD_REQUEST_FAILED');return v;
 };
 const options=(select,rows,value,empty)=>{select.replaceChildren(new Option(empty,''),...rows.map(r=>new Option(r.title,r.id)));if(rows.some(r=>r.id===value))select.value=value;};
 const rows=()=>state.records.filter(r=>r.kind===kind);
 const concepts=()=>state.records.filter(r=>r.kind==='concept');
 const find=id=>state.records.find(r=>r.id===id&&r.kind===kind);
 const route=(id,page='asset')=>href(kind,{...(id?{item:id}:{}),...(page!=='asset'?{view:page}:{})});
 function selectItem(id,page='asset',{push=true}={}){
  if(push){history.replaceState({...history.state,ngsWorkspaceShell:true},'',location.href);history.pushState({ngsWorkspaceShell:true},'',route(id,page));}
  selected=id;view=page;if(kind==='frame')frameId=id||frameId;if(kind==='character')artId=id||artId;
  drawRoster(true);drawDetail(true);
 }
 function drawRoster(force=false){
  const found=searchCatalogRoster(rows(),layout.query,['title','id']);
  const key=JSON.stringify([selected,layout.query,found.map(r=>[r.id,r.title,r.revision])]);
  if(!force&&key===lastRosterKey)return;lastRosterKey=key;
  const visible=layout.page(found,selected);
  layout.replace(visible.length?visible.map(r=>{
   const {entry,link}=layout.row({id:r.id,title:r.title,subtitle:'Rev '+r.revision,href:route(r.id),current:r.id===selected});
   link.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();selectItem(r.id);
   },{signal});return entry;
  }):[el('li',layout.query.trim()?'검색 결과가 없습니다.':'게시된 항목이 없습니다.','meta')]);
 }
 function field(form,name,label,type='text'){
  const wrapper=el('label',label,'prop-form-field'),input=el(type==='textarea'?'textarea':type==='select'?'select':'input');
  input.name=name;if(type!=='textarea'&&type!=='select')input.type=type;input.required=true;wrapper.append(input);form.append(wrapper);return input;
 }
 function openDialog(title,build){
  if(dialog||signal.aborted)return;
  const owner=el('dialog',undefined,'prop-workspace-dialog'),heading=el('h3',title),form=el('form');
  dialog=owner;heading.id='card-dialog-title';owner.setAttribute('aria-labelledby',heading.id);owner.append(heading,form);
  const submitAction=build(form),error=el('p','','meta error'),actions=el('div',undefined,'prop-actions'),cancel=control('취소'),save=control(submitAction.label,true);
  save.type='submit';actions.append(cancel,save);form.append(error,actions);let busy=false;
  function close(){if(dialog!==owner)return;dialog=null;if(owner.open)owner.close();owner.remove();}
  cancel.onclick=()=>{if(!busy)close()};owner.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close()});owner.addEventListener('close',close,{once:true});
  form.onsubmit=async e=>{
   e.preventDefault();if(busy)return;busy=true;save.disabled=cancel.disabled=true;error.textContent='';
   try{
    const result=await submitAction.run();
    if(signal.aborted)return;
    close();await refresh(true);if(result?.id)selectItem(result.id);else if(result?.view)selectItem(selected,result.view);
   }catch(e){if(!signal.aborted)error.textContent=e.message;}
   finally{busy=false;save.disabled=cancel.disabled=false;}
  };
  workspace.append(owner);owner.showModal();form.querySelector('input,textarea,select')?.focus();
 }
 function editConcept(record=null){
  openDialog(record?'마스터 컨셉 수정':'마스터 컨셉 추가',form=>{
   const title=field(form,'title','이름'),markdown=field(form,'markdown','마스터 컨셉 / 제작 가이드','textarea');title.maxLength=120;markdown.rows=15;markdown.maxLength=12000;
   title.value=record?.title??'';markdown.value=record?.markdown??'';
   return {label:'컨셉 저장',run:()=>api('concept',{title:title.value,markdown:markdown.value,...(record?{id:record.id,expectedRevision:record.revision}:{})})};
  });
 }
 function createAsset(){
  openDialog(labels[kind]+' 생성 요청',form=>{
   const title=field(form,'title','이름'),brief=field(form,'brief','이미지 제작 가이드','textarea'),concept=field(form,'conceptId','마스터 컨셉','select'),count=field(form,'count','후보 개수 (1~100)','number');
   title.maxLength=120;brief.rows=5;brief.maxLength=2400;count.min=1;count.max=100;count.value=10;
   options(concept,concepts(),concepts()[0]?.id,'컨셉 선택');
   return {label:'대량 생성 요청',run:async()=>{await api('batch',{kind,title:title.value,brief:brief.value,conceptId:concept.value,count:count.value});return {view:'jobs'};}};
  });
 }
 function importAsset(){
  openDialog('외부 PNG 등록 (2:3)',form=>{
   const name=field(form,'title','이름'),upload=field(form,'source','PNG 이미지','file');name.maxLength=120;upload.accept='image/png';
   return {label:'외부 PNG 등록',run:async()=>{
    const file=upload.files[0];if(!file)throw Error('PNG 이미지를 선택하세요.');if(file.size>16*1024*1024)throw Error('PNG 최대 16MB');
    const bytes=new Uint8Array(await file.arrayBuffer());let src='';for(let i=0;i<bytes.length;i+=8192)src+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return api('import',{kind,title:name.value,base64:btoa(src)});
   }};
  });
 }
 const layout=mountCatalogRosterLayout({
  items,tools,signal,searchLabel:labels[kind]+' 검색',searchKey:'ngs:catalog-search:'+projectId+':'+kind,
  onChange:()=>drawRoster(true),create:()=>{const b=control('추가');b.onclick=kind==='concept'?()=>editConcept():createAsset;return b;},
  createLabel:kind==='concept'?'마스터 컨셉 추가':labels[kind]+' 생성 요청',
  refresh:async()=>{try{await refresh(true);}catch(e){note(e.message,true);}},hideUnavailableEdit:true,
 });
 if(kind!=='concept'){
  const b=control('PNG 등록');b.setAttribute('aria-label','외부 PNG 등록');b.onclick=importAsset;
  tools.querySelector('.category-roster-actions').append(b);
 }
 function renderJobs(panel){
  const jobs=state.jobs.filter(j=>j.kind===kind);
  panel.append(el('h4','생성 작업','npc-media-heading'),el('p',state.workerReady?'이미지 워커 연결됨':'이미지 워커 미연결 · 요청 대기','meta'),el('p',jobs.length?'전체 '+jobs.length+'건':'접수된 생성 작업이 없습니다.','meta'));
  const list=el('ul','', 'card-company-jobs');
  for(const j of jobs){
   const row=el('li',undefined,'card-company-job'),summary=el('span',`${j.input.title} #${j.input.variant}/${j.input.total} · ${j.status}${j.error?' · '+j.error:''}`);
   row.append(summary);
   if(['queued','failed','interrupted','cancelled'].includes(j.status)){
    const action=j.status==='queued'?'cancel':'retry',b=control(action==='cancel'?'취소':'재시도');
    b.onclick=async()=>{b.disabled=true;try{await api('job',{id:j.id,action});await refresh(true);}catch(e){note(e.message,true);}finally{b.disabled=false;}};
    row.append(b);
   }
   list.append(row);
  }panel.append(list);
 }
 function renderPreview(panel){
  const stage=el('div',undefined,'card-company-preview'),form=el('div'),art=field(form,'art','캐릭터','select'),frame=field(form,'frame','프레임','select');
  options(art,state.records.filter(r=>r.kind==='character'),artId,'캐릭터 선택');options(frame,state.records.filter(r=>r.kind==='frame'),frameId,'프레임 선택');
  art.required=frame.required=false;
  function draw(){stage.replaceChildren();for(const id of [artId,frameId])if(id){const im=el('img');im.src=imageUrl(id);im.alt=state.records.find(r=>r.id===id)?.title??'';stage.append(im);}}
  art.onchange=()=>{artId=art.value;draw()};frame.onchange=()=>{frameId=frame.value;draw()};draw();panel.append(stage,form);
 }
 function drawDetail(force=false){
  const record=find(selected),jobs=state.jobs.filter(j=>j.kind===kind);
  const key=JSON.stringify([kind,selected,view,record?.id,record?.revision,view==='jobs'?jobs.map(j=>[j.id,j.status,j.error]):null,view==='preview'?state.records.map(r=>[r.id,r.revision]):null]);
  if(!force&&key===lastDetailKey)return;lastDetailKey=key;
  if(kind==='concept'){
   if(!record){detail.replaceChildren(el('p',selected?'선택한 항목이 없습니다.':'왼쪽 목록에서 항목을 선택하세요.','meta'));return;}
   const header=el('header',undefined,'concept-category-heading concept-category-actions-only'),actions=el('div',undefined,'concept-category-detail-tools'),edit=control('수정');
   edit.setAttribute('aria-label','마스터 컨셉 수정');edit.onclick=()=>editConcept(record);actions.append(edit);header.append(actions);
   const body=el('div',undefined,'detail-file-body');body.append(conceptMarkdown(record.markdown));
   detail.replaceChildren(header,body);return;
  }
  const panel=mountCatalogDetailTabs(detail,{title:record?.title??null,pages:[['asset','원본'],['jobs','생성 작업'],['preview','카드 조합 미리보기']],active:view,href:page=>route(selected,page),idPrefix:'card-detail',label:'카드 상세',signal});
  for(const a of detail.querySelectorAll('[role=tab]'))a.addEventListener('click',event=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();selectItem(selected,a.id.slice('card-detail-tab-'.length));
  },{signal});
  if(view==='jobs'){renderJobs(panel);return;}
  if(view==='preview'){renderPreview(panel);return;}
  if(!record){panel.append(el('p',selected?'선택한 항목이 없습니다.':'왼쪽 목록에서 항목을 선택하세요.','meta'));return;}
  const image=el('img');image.src=imageUrl(record.id);image.alt=record.title;image.addEventListener('error',()=>image.replaceWith(el('p','이미지를 읽지 못했습니다.','meta error')),{once:true});
  const body=el('div',undefined,'detail-file-body');body.append(image);panel.append(body,el('p','Rev '+record.revision+(record.geometry?.width?' · '+record.geometry.width+' × '+record.geometry.height:''),'meta'));
 }
 async function refresh(force=false){
  if(refreshing){if(!force)return refreshing;await refreshing;if(signal.aborted)return;return refresh(true);}
  refreshing=(async()=>{
   const next=await api('state');if(signal.aborted)return;state=next;note(state.workerReady?'':'이미지 워커 미연결 · 요청 대기');
   drawRoster(force);drawDetail(force);
  })();
  try{await refreshing;}finally{refreshing=null;}
 }
 try{
  session=await(await fetch('/__npcgen_session',{signal,cache:'no-store'})).json();
  // Read the registered project display metadata rather than coupling the name to its storage ID.
  const response=await fetch('/api/project-folders',{signal,cache:'no-store'});
  if(response.ok){const project=(await response.json()).projects?.find(r=>r.projectId===projectId);if(project?.name&&!signal.aborted){$('workspace-title').textContent=project.name;$('workspace-icon').textContent=project.name.slice(0,2);}}
  await refresh(true);if(signal.aborted)return;
  const timer=setInterval(()=>refresh().catch(()=>{}),4000);
  signal.addEventListener('abort',()=>{clearInterval(timer);dialog?.remove();dialog=null;},{once:true});
 }catch(e){note(e.message,true);}
}
