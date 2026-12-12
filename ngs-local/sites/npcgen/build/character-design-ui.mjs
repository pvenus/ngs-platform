import {conceptMarkdown} from './local-concept-category-ui.mjs';
import {appendCatalogDetailAction,createCatalogRegenerateButton,mountCatalogDetailTabs,mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {validStoryRequest,validStoryRecord,storyTypes,storySchemas,storyPath} from './story-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const pages=[['overview','개요'],['plan','기획']];
const pin=row=>({id:row.storyId,revision:row.revision,officialRequestId:row.officialRequestId});
export function characterDesignCommand({mode,projectId,source=null,title,intent,sourceNpcId=null}){
 const payload={schemaVersion:storySchemas[4],projectId,action:mode,title:title.trim(),intent:intent.trim(),
  source:source?pin(source):null,sourceNpcId,...(mode==='regenerate-plan'?{parentId:source?.character?.base?.id}:{})};
 if(!validStoryRequest(payload,storyTypes[4]))return null;
 return payload;
}
export const characterDocumentMarkdown=row=>row.markdown??(row.script?.beats??[]).map(b=>b.direction).join('\n\n');

export async function mountCharacterDesign({items,detail,tools,projectId,request,submit,signal,item,navigate,characterTab,characterPlan,contained=false}){
 const doc=detail.ownerDocument;
 const el=(tag,text,cls)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 const button=text=>Object.assign(el('button',text,'prop-control'),{type:'button'});
 const option=(id,text)=>Object.assign(el('option',text),{value:id});
 const label=(text,input)=>{const wrap=el('label',text,'prop-form-field');wrap.append(input);return wrap;};
 let rows=[],plans=[],current=item,tab=characterTab==='plan'?'plan':'overview',plan=characterPlan??'',lifetime,modal,err=false;
 const surface=el('section'),status=el('p',undefined,'meta');
 status.setAttribute('role','status');detail.replaceChildren(surface,status);
 const action=(label,onClick)=>{const b=button(label);b.addEventListener('click',onClick);return b;};
 const roster=mountCatalogRosterLayout({items,tools,signal,searchLabel:'캐릭터 검색',searchKey:'ngs:characters:'+projectId,
  create:submit?()=>action('+',()=>open('generate')):undefined,createLabel:'캐릭터 설계 추가',onChange:draw,refresh:load});
 function url(id,view='overview',child=''){
  const u=new URL(navigate({item:id}),doc.baseURI);
  if(view==='plan')u.searchParams.set('characterTab','plan');
  if(child)u.searchParams.set('characterPlan',child);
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
  for(const a of surface.querySelectorAll('[role=tab]'))follow(a,()=>select(row.storyId,a.id.endsWith('-plan')?'plan':'overview'));
  if(tab==='overview'){
   appendCatalogDetailAction(panel,headingAction);
   document(row,panel);return;
  }
  const children=plans.filter(x=>x.character.base.id===row.storyId);
  const {viewer,tools,rows:entries}=mountCatalogMediaSplit(panel,{kind:'character-plans'});
  const nested=mountCatalogRosterLayout({items:entries,tools,signal:life,create:submit?()=>action('+',()=>open('plan',row)):undefined,
   createLabel:'기획 추가',refresh:load,searchLabel:'기획 검색',searchKey:'ngs:character-plans:'+row.storyId,onChange:drawPlans});
  function drawPlans(){
   const found=children.find(x=>x.storyId===plan);
   const matches=searchCatalogRoster(children.map(x=>({...x,id:x.storyId})),nested.query,['title','intent']);
   nested.replace(nested.page(matches,plan).map(x=>{
    const link=nested.row({id:x.id,title:x.title,subtitle:'개요 r'+x.character.base.revision,
     href:url(row.storyId,'plan',x.id),current:x.id===plan});
    follow(link.link,()=>select(row.storyId,'plan',x.id));return link.entry;
   }));
   viewer.replaceChildren();
   if(!found){viewer.append(el('p',children.length?'기획을 선택해 주세요.':'게시된 기획이 없습니다.','meta'));return;}
   appendCatalogDetailAction(viewer,submit?createCatalogRegenerateButton(doc,'기획 재생성',()=>open('regenerate-plan',found),life):null);
   document(found,viewer);
  }
  drawPlans();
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
