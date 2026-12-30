// Card-specific data and operations in the same NGS navigation, roster and detail shell as Binari.
import {mountCatalogRosterLayout,mountCatalogDetailTabs,searchCatalogRoster,mountCatalogReferencePicker} from './catalog-roster-edit.mjs';
import {conceptMarkdown,createConceptCategoryActions} from './local-concept-category-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {submitQueuedRequest} from './local-request-queue-browser.mjs';
const projectId='card-company';
const operations={frame:'card.frame.generate',character:'card.character.generate',card:'card.original.generate',variant:'card.variant.generate',deck:'deck.overview.generate',detail:'deck.card-detail.generate'};
const pin=r=>({id:r.id,revision:r.revision,sha256:r.sha256});
const labels={concept:'마스터 컨셉',frame:'UI',character:'캐릭터',card:'카드',deck:'덱'};
const groups=[
 ['documents','문서',[['concept',labels.concept,true],['deck',labels.deck,true]]],
 ['images','이미지',[['frame',labels.frame,true],['character',labels.character,true],['card',labels.card,true]]],
];
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const control=(text,primary=false)=>{const b=el('button',text,'prop-control'+(primary?' prop-primary-control':''));b.type='button';return b;};
const href=(kind,extra={})=>'/?'+new URLSearchParams({projectId,catalogArea:kind,...extra});
const imageUrl=id=>'/api/card-company/image/'+id;
const has=(obj,key)=>Object.hasOwn(obj,key);
export async function mountCardProject({search,signal,mountProjectCategoryNavigation}){
 const $=id=>document.getElementById(id);
 const kind=has(labels,search.get('catalogArea'))?search.get('catalogArea'):'concept';
 let selected=search.get('item'),sub=search.get('sub'),view=['asset','jobs','preview','variants','overview','details'].includes(search.get('view'))?search.get('view'):kind==='deck'?'overview':'asset';
 let artId=['character','card'].includes(kind)&&selected?selected:'',frameId=kind==='frame'&&selected?selected:'';
 let state={records:[],jobs:[]},session,loaded=false,dialog=null,refreshing=null,lastDetailKey='',lastRosterKey='';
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
 const jsonPost=body=>({method:'POST',headers:{'Content-Type':'application/json','X-NPCGen-Csrf':session.csrfToken,'X-NPCGen-Frontend-Context':session.contextId},body:JSON.stringify(body)});
 const submit=command=>submitQueuedRequest(command,{jsonPost,signal});
 const generate=async(input,key)=>{
  const response=await submit({requestType:operations[input.kind],idempotencyKey:key,payload:{projectId,...input}}),value=await response.json();
  if(response.status!==201||value?.status!=='registered')throw Error(value?.error??'CARD_REQUEST_FAILED');
  return value;
 };
 const conceptActions=createConceptCategoryActions({modalOwner:workspace,projectId,signal,submit});
 const options=(select,rows,value,empty)=>{select.replaceChildren(new Option(empty,''),...rows.map(r=>new Option(r.title,r.id)));if(rows.some(r=>r.id===value))select.value=value;};
 const rows=()=>state.records.filter(r=>r.kind===kind);
 const concepts=()=>state.records.filter(r=>r.kind==='concept');
 const find=id=>state.records.find(r=>r.id===id&&r.kind===kind);
 const route=(id,page=kind==='deck'?'overview':'asset',child=null)=>href(kind,{...(id?{item:id}:{}),...(page!=='asset'?{view:page}:{}),...(child?{sub:child}:{})});
 function selectItem(id,page=kind==='deck'?'overview':'asset',{push=true,child=null}={}){
  if(push){history.replaceState({...history.state,ngsWorkspaceShell:true},'',location.href);history.pushState({ngsWorkspaceShell:true},'',route(id,page,child));}
  selected=id;view=page;sub=child;if(kind==='frame')frameId=id||frameId;if(['card','character'].includes(kind))artId=id||artId;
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
 function createAsset(source=null){
  const requestKind=source?'variant':kind,key=browserRequestId();
  openDialog(source?'원본 카드 변형 생성 요청':labels[kind]+' 생성 요청',form=>{
   const title=field(form,'title','이름'),brief=field(form,'brief','이미지 제작 가이드','textarea'),concept=field(form,'conceptId','마스터 컨셉','select');
   const count=requestKind==='card'?null:field(form,'count','후보 개수 (1~100)','number');
   title.maxLength=120;brief.rows=5;brief.maxLength=2400;if(count){count.min=1;count.max=100;count.value=10;}
   if(source){title.value=source.title;const image=el('img');image.src=imageUrl(source.id);image.alt=source.title;image.className='card-company-source-thumbnail';form.prepend(image);}
   options(concept,concepts(),['frame','character'].includes(kind)?concepts()[0]?.id:'','컨셉 선택');
   return {label:'생성 요청',run:async()=>{await generate({kind:requestKind,title:title.value,brief:brief.value,conceptId:concept.value,count:count?Number(count.value):1,...(source?{source:pin(source)}:{})},key);return {view:'jobs'};}};
  });
 }
 function documentForm(record=null,parent=null){
  const requestKind=parent?'detail':'deck',key=browserRequestId();
  openDialog(record?(parent?'세부 카드 정보 재생성':'덱 기획 재생성'):(parent?'세부 카드 정보 생성':'덱 기획 생성'),form=>{
   const title=field(form,'title','이름'),brief=field(form,'brief',record?'수정 요청':'기획 요청 / 가이드','textarea'),concept=field(form,'conceptId','마스터 컨셉','select');
   title.value=record?.title??'';title.maxLength=120;brief.maxLength=4000;brief.rows=5;brief.required=false;
   options(concept,concepts(),record?.source?.concept?.id??'','컨셉 선택');
   const refs=state.records.filter(r=>['card','variant'].includes(r.kind));
   const picker=mountCatalogReferencePicker(form,{label:'카드 이미지',limit:parent?1:12,signal,initialSelected:(record?.references??[]).map(r=>r.id)});
   picker.setEntries(refs.map(r=>({id:r.id,title:r.title+(r.kind==='variant'?' · 변형':' · 원본')})));
   const thumbs=el('div',undefined,'card-company-reference-thumbnails');form.append(thumbs);
   const preview=()=>{thumbs.replaceChildren(...picker.selected().map(id=>{const im=el('img');im.src=imageUrl(id);im.alt=refs.find(r=>r.id===id)?.title??'';return im;}));};
   form.addEventListener('change',preview);preview();
   return {label:'생성 요청',run:async()=>{
    const chosen=picker.selected().map(id=>refs.find(r=>r.id===id)).filter(Boolean).map(pin);
    if(parent&&chosen.length!==1)throw Error('카드 이미지 1개를 선택하세요.');
    await generate({kind:requestKind,title:title.value,brief:brief.value,conceptId:concept.value,references:chosen,...(parent?{parent:pin(parent)}:{}),...(record?{target:pin(record)}:{})},key);
    return {view:'jobs'};
   }};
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
  onChange:()=>drawRoster(true),create:()=>{const b=kind==='concept'?conceptActions.trigger('add',{groups:[{id:'group.planning'}]}):control('추가');if(kind!=='concept')b.onclick=kind==='deck'?()=>documentForm():()=>createAsset();b.disabled=true;return b;},
  createLabel:kind==='concept'?'마스터 컨셉 추가':labels[kind]+' 생성 요청',
  refresh:async()=>{try{await refresh(true);}catch(e){note(e.message,true);}},hideUnavailableEdit:true,
 });
 if(!['concept','deck'].includes(kind)){
  const b=control('PNG 등록');b.setAttribute('aria-label','외부 PNG 등록');b.onclick=importAsset;
  tools.querySelector('.category-roster-actions').append(b);
 }
 if(kind==='concept'){const jobs=control('작업 내역');jobs.onclick=()=>selectItem(selected,'jobs');tools.querySelector('.category-roster-actions').append(jobs);}
 function jobsFor(){return state.jobs.filter(j=>j.kind===kind||kind==='card'&&j.kind==='variant'||kind==='deck'&&j.kind==='detail');}
 function renderJobs(panel){
  const jobs=jobsFor();
  panel.append(el('h4','생성 작업','npc-media-heading'),el('p',['deck','concept'].includes(kind)?state.documentWorkerReady?'문서 워커 연결됨':'문서 워커 미연결 · 요청 대기':state.workerReady?'이미지 워커 연결됨':'이미지 워커 미연결 · 요청 대기','meta'),el('p',jobs.length?'전체 '+jobs.length+'건':'접수된 생성 작업이 없습니다.','meta'));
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
  options(art,state.records.filter(r=>['character','card','variant'].includes(r.kind)),artId,'캐릭터 선택');options(frame,state.records.filter(r=>r.kind==='frame'),frameId,'프레임 선택');
  art.required=frame.required=false;
  function draw(){stage.replaceChildren();for(const id of [artId,frameId])if(id){const im=el('img');im.src=imageUrl(id);im.alt=state.records.find(r=>r.id===id)?.title??'';stage.append(im);}}
  art.onchange=()=>{artId=art.value;draw()};frame.onchange=()=>{frameId=frame.value;draw()};draw();panel.append(stage,form);
 }
 function renderReferences(panel,record){
  const refs=el('div',undefined,'card-company-reference-thumbnails');for(const p of record.references??[]){const current=state.records.find(r=>r.id===p.id&&r.revision===p.revision&&r.sha256===p.sha256),row=el('figure');
   if(current){const im=el('img');im.src=imageUrl(current.id);im.alt=current.title;row.append(im,el('figcaption',current.title));}
   else row.append(el('figcaption',p.id+' · 기존 참조','meta'));refs.append(row);}
  if(refs.childElementCount)panel.append(el('h4','카드 참조','npc-media-heading'),refs);
 }
 function drawDetail(force=false){
  const record=find(selected),jobs=jobsFor();
  const key=JSON.stringify([kind,selected,sub,view,record?.id,record?.revision,view==='jobs'?jobs.map(j=>[j.id,j.status,j.error]):null,['preview','details','variants'].includes(view)?state.records.map(r=>[r.id,r.revision]):null]);
  if(!force&&key===lastDetailKey)return;lastDetailKey=key;
  if(kind==='concept'){
   if(view==='jobs'){detail.replaceChildren();renderJobs(detail);return;}
   if(!record){detail.replaceChildren(el('p',selected?'선택한 항목이 없습니다.':'왼쪽 목록에서 항목을 선택하세요.','meta'));return;}
   const header=el('header',undefined,'concept-category-heading concept-category-actions-only'),actions=el('div',undefined,'concept-category-detail-tools'),edit=conceptActions.trigger('update',{target:record});actions.append(edit);header.append(actions);
   const body=el('div',undefined,'detail-file-body');body.append(conceptMarkdown(record.markdown));
   detail.replaceChildren(header,body);return;
  }
  const pages=kind==='deck'?[['overview','덱 기획'],['details','세부 카드 정보'],['jobs','생성 작업']]:kind==='card'?[['asset','원본'],['variants','변형 이미지'],['jobs','생성 작업'],['preview','카드 조합 미리보기']]:[['asset','원본'],['jobs','생성 작업'],['preview','카드 조합 미리보기']];
  const panel=mountCatalogDetailTabs(detail,{title:record?.title??null,pages,active:view,href:page=>route(selected,page),idPrefix:'card-detail',label:'카드 상세',signal});
  for(const a of detail.querySelectorAll('[role=tab]'))a.addEventListener('click',event=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();selectItem(selected,a.id.slice('card-detail-tab-'.length));
  },{signal});
  if(view==='jobs'){renderJobs(panel);return;}
  if(view==='preview'){renderPreview(panel);return;}
  if(kind==='deck'){
   if(!record){panel.append(el('p','왼쪽 목록에서 덱을 선택하세요.','meta'));return;}
   if(view==='overview'){
    const btn=control('재생성 요청');btn.onclick=()=>documentForm(record);panel.append(btn,conceptMarkdown(record.markdown));renderReferences(panel,record);return;
   }
   const bar=el('div',undefined,'category-roster-actions'),add=control('세부 카드 정보 생성');add.onclick=()=>documentForm(null,record);bar.append(add);panel.append(bar);
   const details=state.records.filter(r=>r.kind==='detail'&&r.parentId===record.id),list=el('ul',undefined,'card-company-child-list');
   for(const item of details){const link=el('a',item.title+' · Rev '+item.revision,'request-item');link.href=route(record.id,'details',item.id);link.onclick=e=>{e.preventDefault();selectItem(record.id,'details',{child:item.id});};const row=el('li');row.append(link);list.append(row);}
   panel.append(list);const current=details.find(x=>x.id===sub);
   if(current){const edit=control('재생성 요청');edit.onclick=()=>documentForm(current,record);panel.append(edit,conceptMarkdown(current.markdown));renderReferences(panel,current);}
   else panel.append(el('p',details.length?'세부 카드 정보를 선택하세요.':'게시된 세부 카드 정보가 없습니다.','meta'));
   return;
  }
  if(view==='variants'){
   if(!record){panel.append(el('p','원본 카드를 선택하세요.','meta'));return;}
   const b=control('변형 이미지 생성');b.onclick=()=>createAsset(record);panel.append(b);
   const variants=state.records.filter(r=>r.kind==='variant'&&r.parentId===record.id),list=el('div',undefined,'card-company-reference-thumbnails');
   for(const v of variants){const figure=el('figure'),im=el('img');im.src=imageUrl(v.id);im.alt=v.title;figure.append(im,el('figcaption',v.title+' · Rev '+v.revision));list.append(figure);}
   panel.append(list);if(!variants.length)panel.append(el('p','게시된 변형 이미지가 없습니다.','meta'));return;
  }
  if(!record){panel.append(el('p',selected?'선택한 항목이 없습니다.':'왼쪽 목록에서 항목을 선택하세요.','meta'));return;}
  const image=el('img');image.src=imageUrl(record.id);image.alt=record.title;image.addEventListener('error',()=>image.replaceWith(el('p','이미지를 읽지 못했습니다.','meta error')),{once:true});
  const body=el('div',undefined,'detail-file-body');body.append(image);panel.append(body,el('p','Rev '+record.revision+(record.geometry?.width?' · '+record.geometry.width+' × '+record.geometry.height:''),'meta'));
 }
 async function refresh(force=false){
  if(refreshing){if(!force)return refreshing;await refreshing;if(signal.aborted)return;return refresh(true);}
  refreshing=(async()=>{
   const next=await api('state');if(signal.aborted)return;state=next;if(!loaded){loaded=true;const create=tools.querySelector('.category-roster-create');if(create)create.disabled=false;}const docs=['concept','deck'].includes(kind);note((docs?state.documentWorkerReady:state.workerReady)?'':(docs?'문서':'이미지')+' 워커 미연결 · 요청 대기');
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
