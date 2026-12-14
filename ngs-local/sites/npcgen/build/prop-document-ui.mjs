import {actorOfficialId} from './actor-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {appendCatalogDetailAction,createCatalogLinkIcon,createCatalogRegenerateButton,mountCatalogDetailTabs,
 mountCatalogReferencePicker,mountCatalogReferenceRoster,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {conceptMarkdown} from './local-concept-category-ui.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {propSlug,propWorkspacePath} from './prop-workspace-contract.mjs';
import {propDocumentView,storyPath,storySchemas,storyTypes,validStoryRecord,validStoryRequest} from './story-contract.mjs';

export const readPropDocumentCatalog=async(request,projectId,signal)=>{
 const {rows}=await request(storyPath+'?'+new URLSearchParams({projectId,view:propDocumentView}),{signal});
 if(!Array.isArray(rows)||rows.some(row=>!row?.propDocument||!validStoryRecord(row)))throw Error('PROP_DOCUMENT_CATALOG_UNAVAILABLE');
 return rows;
};
export const readPropDesignCatalog=async(request,projectId,signal)=>{
 const {props}=await request(propWorkspacePath+'?'+new URLSearchParams({projectId}),{signal});
 if(!Array.isArray(props))throw Error('PROP_DESIGN_CATALOG_UNAVAILABLE');
 return props.filter(row=>propSlug(row?.propId)&&typeof row.title==='string').map(row=>({...row,id:row.propId}));
};
export function originalPropId(id,byId){
 const seen=new Set();
 let current=id;
 while(propSlug((byId.get(current)?.familyProp??byId.get(current)?.sourceProp)?.propId)){
  if(seen.has(current))return id;
  seen.add(current);current=(byId.get(current).familyProp??byId.get(current).sourceProp).propId;
 }
 return current;
}
export async function readPropDesignOriginal(request,projectId,id,signal,{normalized=false}={}){
 const {prop}=await request(propWorkspacePath+'?'+new URLSearchParams({projectId,propId:id}),{signal});
 const media=(!normalized&&prop?.renderOriginal)||prop?.media?.detail;
 if(prop?.propId!==id||media?.mediaType!=='image/png'||typeof media?.url!=='string'||
  !media.url.startsWith(propWorkspacePath+'?'))throw Error('PROP_DESIGN_IMAGE_UNAVAILABLE');
 const detail=prop.media?.detail;
 const normalizedUrl=prop.renderOriginal&&detail?.width===1024&&detail.height===1024&&
  detail.mediaType==='image/png'&&typeof detail.url==='string'&&detail.url.startsWith(propWorkspacePath+'?')?detail.url:null;
 return {url:media.url,title:prop.title??id,normalizedUrl};
}
const pages=[['overview','개요'],['image','이미지']];
const pin=row=>({id:row.storyId,revision:row.revision,officialRequestId:row.officialRequestId});
export function propDocumentPayload({projectId,action,title,intent,source=null,imagePropIds}){
 const body={schemaVersion:storySchemas[5],projectId,action,title:title.trim(),intent:intent.trim(),source:source?pin(source):null,
  ...(action==='link-images'?{imagePropIds}:{})};
 return validStoryRequest(body,storyTypes[5])?body:null;
}
export async function mountPropDocuments({items,tools,detail,projectId,request,submit,signal,item,navigate,propDocumentTab,propDocumentImage,deleteItem}){
 const doc=detail.ownerDocument,history=doc.defaultView?.history;
 const n=(tag,text,css)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(css)node.className=css;return node;};
 const button=(text,fn)=>{const b=n('button',text,'prop-control');b.type='button';if(fn)b.addEventListener('click',fn);return b;};
 const label=(text,node)=>{const l=n('label',text,'prop-form-field');l.append(node);return l;};
 const status=n('p',undefined,'meta'),surface=n('section');status.setAttribute('role','status');
 detail.replaceChildren(surface,status);
 let rows=[],current=actorOfficialId(item)?item:null,tab=propDocumentTab==='image'?'image':'overview',
  activeImage=propSlug(propDocumentImage)?propDocumentImage:null,lifetime,modal,failed=false,loading=false;
 let lastPayload,lastKey;
 const scrollByRow=new Map();
 const url=(id,view='overview',image)=>new URL(navigate({item:id,catalogArea:'prop-documents',
  ...(view==='image'?{propDocumentTab:'image'}:{}),...(image?{propDocumentImage:image}:{})}),doc.baseURI).href;
 function follow(link,choose,life=signal){
  link.addEventListener('click',e=>{
   if(e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
   e.preventDefault();choose();
  },{signal:life});
 }
 function select(id,view,image){
  current=id;tab=view??'overview';activeImage=image??null;
  history?.replaceState(history.state,'',url(id,tab,activeImage));show();
 }
 const roster=mountCatalogRosterLayout({items,tools,signal,searchLabel:'프랍 검색',searchKey:'ngs:prop-documents:'+projectId,
  create:submit?()=>button('+',()=>open('generate')):undefined,createLabel:'프랍 문서 추가',onChange:draw,refresh:load,deleteItem,confirmDelete:true,
  deleteMessage:'선택한 프랍 문서만 삭제 요청합니다. 연결된 프랍 이미지는 삭제하지 않습니다.'});
 function draw(){
  const found=searchCatalogRoster(rows.map(row=>({...row,id:row.storyId})),roster.query,['title','intent']);
  const page=roster.page(found,current);
  roster.replace(page.length?page.map(row=>{
   const pair=roster.row({id:row.id,title:row.title,subtitle:'개요 r'+row.revision,href:url(row.id),current:row.id===current,
    expected:{revision:row.revision,officialRequestId:row.officialRequestId}});
   follow(pair.link,()=>select(row.id));return pair.entry;
  }):[n('li',failed?'프랍 문서 목록을 읽지 못했습니다.':roster.query.trim()?'검색 결과가 없습니다.':'게시된 프랍 문서가 없습니다.','meta')]);
 }
 async function load(){
  if(loading||signal.aborted)return;loading=true;
  try{rows=await readPropDocumentCatalog(request,projectId,signal);failed=false;}
  catch{failed=true;}
  finally{loading=false;}
  if(signal.aborted)return;
  if(!rows.some(x=>x.storyId===current))current=rows[0]?.storyId??null;
  show();
 }
 function show(){
  lifetime?.abort();lifetime=new AbortController();
  const life=AbortSignal.any([signal,lifetime.signal]),row=rows.find(x=>x.storyId===current);
  draw();
  if(!row){surface.replaceChildren(n('h3','프랍'),n('p','프랍의 역할을 문서로 남기고, 이미지의 프랍 설계를 참조로 연결합니다.','meta'));return;}
  const panel=mountCatalogDetailTabs(surface,{pages,active:tab,referenceKeys:['image'],scrollByRow,
   href:key=>url(row.storyId,key),idPrefix:'prop-document',label:'프랍 문서 상세',signal:life});
  for(const a of surface.querySelectorAll('[role=tab]'))follow(a,()=>{
   select(row.storyId,a.id.endsWith('-image')?'image':'overview');
   surface.querySelector('[role=tab][aria-selected=true]')?.focus({preventScroll:true});
  },life);
  if(tab==='overview'){
   appendCatalogDetailAction(panel,submit?createCatalogRegenerateButton(doc,'개요 재생성',()=>open('regenerate',row),life):null);
   panel.append(conceptMarkdown(row.markdown));return;
  }
  void showImages(row,panel,life);
 }
 async function send(payload){
  const value=JSON.stringify(payload);
  if(value!==lastPayload){lastPayload=value;lastKey=browserRequestId();}
  const response=await submit({requestType:storyTypes[5],idempotencyKey:lastKey,payload});
  if(response.status===409)throw Object.assign(Error('PROP_DOCUMENT_STALE'),{code:'CATALOG_SELECTION_STALE'});
  if(!isQueuedRequest(response,await response.json().catch(()=>null)))throw Error('PROP_DOCUMENT_NOT_QUEUED');
  status.textContent='정식 요청을 접수했습니다. 게시된 뒤 목록을 새로고침해 주세요.';
 }
 async function showImages(row,panel,life){
  const refs=row.propDocument.imagePropIds,byId=new Map();
  let unavailable=false;
  try{
   for(const value of await readPropDesignCatalog(request,projectId,life))byId.set(value.id,value);
  }catch{unavailable=true;}
  if(life.aborted)return;
  const resolve=id=>originalPropId(id,byId);
  const ids=[...new Set(refs.map(resolve))],wanted=resolve(activeImage);
  const selected=ids.includes(wanted)?wanted:ids[0];
  const {viewer,list}=mountCatalogReferenceRoster(panel,{kind:'prop-document-images',label:'프랍 설계',
   signal:life,searchKey:'ngs:prop-document-images:'+row.storyId,refresh:load,draw:drawImages,
   create:submit?()=>button('+',()=>open('link-images',row)):undefined,
   deleteMessage:'선택한 원본 그룹의 연결만 해제합니다. 함께 묶인 기존 변형 참조도 해제되고, 이미지 파일은 삭제되지 않습니다.',
   deleteSelection:submit&&!unavailable?async entries=>{
    const remove=new Set(entries.map(e=>e.id));
    const payload=propDocumentPayload({projectId,action:'link-images',title:row.title,intent:row.intent,source:row,
     imagePropIds:refs.filter(id=>!remove.has(resolve(id)))});
    if(!payload||refs.length===payload.imagePropIds.length)throw Error('PROP_DOCUMENT_IMAGES_INVALID');
    await send(payload);
   }:undefined});
  function drawImages(){
   const candidates=unavailable?[]:ids.map(id=>({id,title:byId.get(id)?.title??id}));
   const shown=list.page(searchCatalogRoster(candidates,list.query,['title','id']),selected);
   list.replace(shown.length?shown.map(x=>{
    const pair=list.row({id:x.id,title:x.title,href:url(row.storyId,'image',x.id),current:x.id===selected});
    follow(pair.link,()=>select(row.storyId,'image',x.id),life);return pair.entry;
   }):[n('li',unavailable?'원본 프랍 목록을 읽지 못했습니다.':list.query.trim()?'검색 결과가 없습니다.':'연결된 프랍 설계가 없습니다.','meta')]);
  }
  drawImages();
  if(unavailable)return;
  if(!selected){viewer.append(n('p','프랍 설계를 연결하면 원본 이미지를 볼 수 있어요.','meta'));return;}
  const bar=createCatalogLinkIcon(doc,'프랍 설계 열기',navigate({item:selected,catalogArea:'props'}));
  appendCatalogDetailAction(viewer,bar);
  const state=n('p','원본을 읽는 중입니다.','meta');viewer.append(state);
  try{
   const data=await readPropDesignOriginal(request,projectId,selected,life);
   if(life.aborted)return;
   const image=n('img');image.alt=data.title+' 원본';image.loading='lazy';image.src=data.url;
   image.style.cssText='max-width:100%;max-height:65vh;object-fit:contain';
   image.addEventListener('error',()=>image.replaceWith(n('p','원본 이미지를 읽지 못했습니다.','meta')),{once:true,signal:life});
   state.replaceWith(image);
  }catch{if(!life.aborted)state.textContent='게시된 프랍 원본을 찾을 수 없습니다.';}
 }
 function open(action,row=null){
  if(!submit||modal||signal.aborted)return;
  const controller=new AbortController(),life=AbortSignal.any([signal,controller.signal]);
  const dlg=n('dialog',undefined,'npc-one-stop-dialog story-editor'),form=n('form'),notice=n('p',undefined,'meta');
  const caption=({generate:'프랍 개요 생성 요청',regenerate:'프랍 개요 재생성 요청','link-images':'프랍 설계 참조 추가'})[action];
  modal=dlg;dlg.setAttribute('aria-label',caption);notice.setAttribute('role','status');
  const head=n('h3',caption);form.append(head);
  const save=button(action==='link-images'?'추가 요청 보내기':action==='regenerate'?'재생성 요청 보내기':'생성 요청 보내기');
  save.type='submit';
  let build,focus;
  if(action==='link-images'){
   const host=n('div'),prior=row.propDocument.imagePropIds;
   form.append(host);save.disabled=true;
   const picker=mountCatalogReferencePicker(host,{label:'프랍 설계',limit:128-prior.length,signal:life,
    onChange:values=>{save.disabled=!values.length;}});
   void readPropDesignCatalog(request,projectId,life)
    .then(list=>{
     if(life.aborted)return;
     const byId=new Map(list.map(x=>[x.id,x]));
     const known=new Set(prior.map(id=>originalPropId(id,byId)));
     picker.setEntries(list.filter(x=>!x.sourceProp&&!known.has(x.id)),'연결할 원본 프랍이 없습니다.');
    })
    .catch(()=>{if(!life.aborted)picker.setEntries([],'프랍 설계 목록을 읽지 못했습니다.');});
   build=()=>picker.selected().length?propDocumentPayload({projectId,action,title:row.title,intent:row.intent,source:row,
    imagePropIds:[...prior,...picker.selected()]}):null;
   focus=()=>picker.focus();
  }else{
   const title=n('input'),intent=n('textarea');title.maxLength=100;title.required=true;title.value=row?.title??'';
   title.placeholder='예: 태항아리';intent.required=true;intent.maxLength=4000;
   intent.placeholder=action==='regenerate'?'기존 개요에서 바꿀 내용을 적어 주세요.':'프랍의 역할과 꼭 유지할 조건을 적어 주세요.';
   form.append(label('프랍 이름',title),label(action==='regenerate'?'개요 수정 지시':'개요 생성 의도',intent));
   build=()=>propDocumentPayload({projectId,action,title:title.value,intent:intent.value,source:row});
   focus=()=>(row?intent:title).focus();
  }
  const footer=n('div',undefined,'prop-actions'),cancel=button('닫기',finish);
  footer.append(cancel,save);form.append(notice,footer);dlg.append(form);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(save.disabled)return;
   const payload=build();
   if(!payload){notice.textContent='입력 내용과 선택을 확인해 주세요.';return;}
   save.disabled=cancel.disabled=true;notice.textContent='요청을 접수하는 중입니다.';
   try{await send(payload);if(!life.aborted)finish();}
   catch(e){if(!life.aborted)notice.textContent=e.code==='CATALOG_SELECTION_STALE'?'게시본이 바뀌었습니다. 목록을 새로고침해 주세요.':'접수를 확인하지 못했습니다. 입력은 그대로예요.';}
   finally{if(!life.aborted)save.disabled=cancel.disabled=false;}
  },{signal:life});
  const opener=doc.activeElement;
  function finish(){
   if(modal!==dlg)return;
   modal=null;signal.removeEventListener('abort',finish);
   if(dlg.open)dlg.close();controller.abort();dlg.remove();
   if(opener?.isConnected&&!signal.aborted)opener.focus({preventScroll:true});
  }
  signal.addEventListener('abort',finish,{once:true});
  dlg.addEventListener('close',finish,{once:true});
  doc.body.append(dlg);dlg.showModal();focus();
 }
 await load();
}
