import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {decorationsLoader,propImageVariantArt} from './assembly-sprite-layout.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {fileUpdateSchema,fileUpdateType,validFileUpdate} from './file-update-envelope.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {runtimeMapStartRoot} from './map-start-contract.mjs';
import {puzzleAssetRoles,puzzleDesigns,puzzleRecipeTarget,recipeDesign,validPuzzleRecipe,stablePuzzleData} from './puzzle-production-contract.mjs';

const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const b=(text,f)=>{const n=el('button',text);n.type='button';n.className='prop-control';n.onclick=f;return n;};
const label=(title,input)=>{const n=el('label',title+' ');n.append(input);return n;};
const qs=(projectId,p={})=>new URLSearchParams({projectId,...p});
function dropdown(options,value,f){
 const n=el('select');
 for(const [id,title] of options){const o=el('option',title);o.value=id;n.append(o);}
 n.value=value??'';n.onchange=()=>f(n.value);return n;
}
function box(...children){const n=el('div');n.style.cssText='display:flex;gap:.65rem;align-items:center;flex-wrap:wrap;margin:.6rem 0';n.append(...children);return n;}
const cataloguePath=projectId=>'/api/map-start?'+qs(projectId,{puzzles:'1'});
export const readPuzzleProduction=(request,projectId,signal)=>request(cataloguePath(projectId),{signal}).then(r=>r.puzzleRecipes??null);

export async function mountPuzzleProduction({items,tools,detail,projectId,request,submit,signal,item,navigate,designId}){
 const content=el('section'),status=el('p'),header=el('header'),heading=el('h3','퍼즐 제작');
 detail.classList.add('npc-detail','puzzle-detail');
 items.parentElement?.classList.add('npc-roster-list');
 header.className='npc-detail-heading';header.append(heading);
 content.className='npc-tab-panel';status.className='meta';status.setAttribute('role','status');
 detail.replaceChildren(header,status,content);
 const say=message=>{status.textContent=message;};
 let head=null,props=[],draft,selected=item,editing=false,dirty=false,conflict=false,pending,sending=false,loading=false,loaded=false,verifying=false,refreshTimer,retry,createDialog;
 const media=decorationsLoader(request,projectId);
 const current=()=>head?.content.recipes.find(row=>row.id===selected);
 const busy=()=>sending||!!pending||loading;
 const leave=()=>!dirty||window.confirm('저장하지 않은 리소스 연결을 닫을까요?');
 const designLabel=row=>recipeDesign(row)?.title??'기존 조립용 리소스 묶음';
 function routeTo(id,replace=false){
  if(!navigate)return;
  const url=navigate(id?{item:id}:{});
  if(new URL(url,location.href).href===location.href)return;
  history.replaceState({...history.state,ngsWorkspaceShell:true},'',location.href);
  history[replace?'replaceState':'pushState']({ngsWorkspaceShell:true},'',url);
 }
 function open(row,replace=false,updateUrl=true){
  selected=row?.id;draft=row?structuredClone(row):undefined;
  editing=dirty=conflict=false;
  if(updateUrl)routeTo(selected,replace);
  say(row?'게시된 제작 퍼즐 r'+head.revision:'');render();
 }
 const fresh=()=>{
  if(busy()||createDialog||!submit||signal?.aborted)return;
  const design=puzzleDesigns.find(d=>d.id===designId)??puzzleDesigns[0],data={id:'puzzle-'+crypto.randomUUID(),title:'',design:{id:design.id,revision:design.revision},
   resources:Object.fromEntries(Object.keys(puzzleAssetRoles).map(k=>[k,{on:null,off:null}]))};
  const dialog=el('dialog'),title=el('h3','퍼즐 추가'),hint=el('p','퍼즐 요소 하나를 고르고 그 요소의 그래픽을 연결하세요. 맵 배치와 효과 수치는 조립 플레이에서 설정해요.');
  dialog.className='prop-workspace-dialog map-create-dialog';title.id='puzzle-production-add-title';
  dialog.setAttribute('aria-labelledby',title.id);hint.className='meta';
  const section=el('div'),notice=el('p');notice.className='meta';notice.setAttribute('role','status');
  createDialog=dialog;dialog.append(title,hint,section,notice);
  const discard=()=>!data.title&&!Object.values(data.resources).some(({on,off})=>on||off)||window.confirm('입력한 퍼즐을 저장하지 않고 닫을까요?');
  const cleanup=()=>{
   if(createDialog!==dialog)return;
   createDialog=undefined;dialog.remove();
   if(!signal?.aborted)make.focus({preventScroll:true});
  };
  const close=()=>{dialog.close();cleanup();};
  const renderCreate=()=>renderEditor({host:section,data,onChange:()=>{},redraw:renderCreate,disabled:()=>busy(),
   saveText:'제작 퍼즐 공식 저장',saveAction:()=>publish(false,data,{
    onAccepted:close,onError:text=>{notice.textContent=text;},onBusy:locked=>{
     for(const input of section.querySelectorAll('input,select,button'))input.disabled=locked;
     if(!locked)renderCreate();
    }}),
   cancelText:'취소',cancelAction:()=>{if(!sending&&discard())close();}});
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!sending&&discard())close();});
  dialog.addEventListener('close',cleanup,{once:true});
  document.body.append(dialog);renderCreate();dialog.showModal();
  section.querySelector('input')?.focus({preventScroll:true});
 };
 async function refresh(){
  if(pending)return verify();
  if(loading||sending)return;
  loading=true;say('퍼즐과 프랍 목록을 불러오고 있어요.');render();
  try{
   const [latest,art]=await Promise.all([readPuzzleProduction(request,projectId,signal),request('/api/prop-workspace?'+qs(projectId),{signal})]);
   if(signal?.aborted)return;
   const old=current();
   head=latest;props=art.props??[];loaded=true;
   const row=current();
   if(editing){
    if(old?.id===draft.id&&stablePuzzleData(old)!==stablePuzzleData(row))conflict=true;
    say(conflict?'편집 중인 퍼즐이 다른 곳에서 변경됐어요. 입력은 보존했어요. 최신본을 열고 다시 확인하세요.':'목록을 새로고침했어요. 편집 내용은 그대로예요.');
   }else{
    if(selected&&!row){draft=undefined;say('선택한 퍼즐이 게시 목록에 없어요.');}
    else {draft=row?structuredClone(row):undefined;say('목록을 새로고침했어요.');}
   }
  }catch{
   if(!signal?.aborted)say('목록을 새로고침하지 못했어요. 이전 목록과 편집 내용은 그대로예요.');
  }finally{loading=false;if(!signal?.aborted)render();}
 }
 const make=b('',fresh);
 const layout=mountCatalogRosterLayout({items,tools,signal,searchLabel:'제작 퍼즐 검색',
  searchKey:'ngs:catalog-search:'+projectId+':puzzle-production',onChange:draw,create:submit?()=>make:undefined,
  createLabel:'퍼즐 추가',refresh,hideUnavailableEdit:true});
 signal?.addEventListener('abort',()=>{clearTimeout(refreshTimer);createDialog?.remove();},{once:true});
 function draw(){
  const list=[...(head?.content.recipes??[])].reverse();
  const found=searchCatalogRoster(list.map(row=>({...row,designTitle:designLabel(row)})),layout.query,['title','designTitle']);
  const rows=(loaded?layout.page(found,selected):[]).map(row=>{
   const {entry,link}=layout.row({id:row.id,title:row.title,subtitle:row.designTitle,href:navigate?.({item:row.id})??'#',current:selected===row.id});
   link.onclick=event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();if(!busy()&&leave())open(list.find(r=>r.id===row.id));
   };
   return entry;
  });
  if(!rows.length){const empty=el('li',loading&&!loaded?'퍼즐 목록을 불러오는 중…':!loaded?'목록에서 새로고침해 주세요.':layout.query.trim()?'검색 결과가 없습니다.':'아직 게시된 제작 퍼즐이 없어요.');empty.className='meta';rows.push(empty);}
  layout.replace(rows);
 }
 async function verify(){
  if(!pending||verifying||signal?.aborted)return;
  clearTimeout(refreshTimer);verifying=true;
  try{
   const latest=await readPuzzleProduction(request,projectId,signal);
   if(signal?.aborted)return;
   if(latest?.revision>pending.previous){
    const completed=stablePuzzleData(latest.content)===pending.canonical;
    const {id,created}=pending;
    const prior=current();head=latest;pending=null;
    if(completed){
     if(!created)open(head.content.recipes.find(r=>r.id===id),true);
     else if(!editing)draft=current()?structuredClone(current()):undefined;
     else if(stablePuzzleData(prior)!==stablePuzzleData(current()))conflict=true;
     say('퍼즐 제작이 게시됐어요. 조립 플레이에서 가져올 수 있어요.');
    }else {if(editing&&(!created||stablePuzzleData(prior)!==stablePuzzleData(current())))conflict=true;say('다른 변경이 먼저 게시됐어요. 목록을 확인하세요.');}
    render();return;
   }
  }catch{}
  finally{verifying=false;}
  if(!signal?.aborted&&pending)refreshTimer=setTimeout(verify,3500);
 }
 async function publish(remove=false,data=draft,popup){
  const statusText=popup?.onError??say;
  if(!submit||busy()||!data||(!popup&&(conflict||!remove&&!editing)))return;
  if(!remove&&!validPuzzleRecipe(data)){statusText('이름과 필수 그래픽 연결을 확인하세요.');return;}
  if(remove&&!window.confirm('제작 목록에서 이 퍼즐만 제거할까요? 이미 조립한 맵은 저장된 퍼즐을 유지해요.'))return;
  const recipes=(head?.content.recipes??[]).filter(r=>r.id!==data.id);
  if(!remove)recipes.push(structuredClone(data));
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:runtimeMapStartRoot,path:puzzleRecipeTarget,kind:'metadata'},
   expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content:{recipes}};
  if(!validFileUpdate(payload)){statusText('제작 카탈로그의 저장 규격을 확인하세요.');return;}
  const key=stablePuzzleData(payload);
  if(retry?.key!==key)retry={key,id:'puzzle-production:'+crypto.randomUUID()};
  sending=true;popup?.onBusy(true);render();
  let accepted=false;
  try{
   const r=await submit({requestType:fileUpdateType,idempotencyKey:retry.id,payload}),receipt=await r.json();
   if(!isQueuedRequest(r,receipt))throw Error('공식 저장 요청이 접수되지 않았어요.');
   if(signal?.aborted)return;
   accepted=true;pending={previous:payload.expected.revision,canonical:stablePuzzleData(payload.content),id:data.id,created:!!popup};
   popup?.onAccepted();
   say('공식 저장 요청 접수. 게시를 확인하는 중이에요.');void verify();
  }catch(e){if(!signal?.aborted)statusText(e.message);}
  finally{sending=false;if(!signal?.aborted){if(!accepted)popup?.onBusy(false);render();}}
 }
 function asset(p){
  const n=el('span');if(!p)return n;
  void media.load([{prop:p}]).then(cache=>{
   if(signal?.aborted)return;
   const source=cache.get(mapDecorPinKey(p));
   const frame=propImageVariantArt(source)?.pixel??source?.pixel;
   if(!frame){n.textContent='그래픽 미리보기 없음';return;}
   const img=el('img');img.alt='선택한 프랍 미리보기';img.src=frame.url;img.style.cssText='width:58px;height:58px;object-fit:contain';n.replaceChildren(img);
  }).catch(()=>{if(!signal?.aborted)n.textContent='그래픽 미리보기 없음';});
  return n;
 }
 function render(){
  make.disabled=!loaded||busy();
  draw();
  heading.textContent=!draft?'퍼즐 제작':editing?'퍼즐 수정':draft.title;
  if(!draft){content.replaceChildren(el('p','왼쪽에서 제작 퍼즐을 선택하거나 추가하세요.'));return;}
  if(!editing){
   const details=el('section');details.className='prop-surface';
   details.append(el('p','동작 설계 · '+designLabel(draft)),el('h4','그래픽 리소스 연결'));
   for(const [role,name] of Object.entries(puzzleAssetRoles).filter(([r])=>!recipeDesign(draft)?.role||recipeDesign(draft).role===r)){
    const slots=draft.resources[role];
    details.append(box(el('strong',name),...['on','off'].flatMap(slot=>{
     const pin=slots[slot],source=props.find(p=>p.propId===pin?.propId);
     return [el('span',slot.toUpperCase()+' · '+(source?.title??pin?.propId??'연결 안 함')),asset(pin)];
    })));
   }
   const change=b('퍼즐 수정',()=>{editing=true;dirty=conflict=false;say('리소스 연결을 수정하고 저장하세요.');render();});
   const remove=b('제작 목록에서 제거',()=>void publish(true));remove.classList.add('prop-animation-delete');
   change.disabled=remove.disabled=!submit||busy();
   if(submit)details.append(box(...(recipeDesign(draft)?.role?[change]:[]),remove));
   content.replaceChildren(details);return;
  }
  renderEditor({host:content,data:draft,onChange:()=>{dirty=true;},redraw:render,disabled:busy,preventSave:()=>conflict,
   saveText:pending?'게시 확인 중…':'제작 퍼즐 공식 저장',saveAction:()=>publish(),
   cancelText:conflict?'최신본 열기':'취소',cancelAction:()=>{if(leave())open(current(),true,false);}});
 }
 function renderEditor({host,data,onChange,redraw,disabled,preventSave=()=>false,saveText,saveAction,cancelText,cancelAction}){
  const title=el('input');title.value=data.title;title.maxLength=80;title.required=true;
  title.disabled=disabled();
  const valid=()=>!submit||disabled()||preventSave()||!validPuzzleRecipe(data);
  title.oninput=()=>{data.title=title.value.trim();onChange();save.disabled=valid();};
  const design=box(label('퍼즐 문서',dropdown(puzzleDesigns.map(r=>[r.id,r.title]),data.design.id,id=>{
   const d=puzzleDesigns.find(x=>x.id===id);data.design={id:d.id,revision:d.revision};
   for(const r of Object.keys(data.resources))if(r!==d.role)data.resources[r]={on:null,off:null};
   onChange();redraw();
  })));
  design.prepend(label('퍼즐 이름',title));design.querySelector('select').disabled=disabled();
  const slots=el('section');slots.className='prop-surface';slots.append(el('h4','그래픽 리소스 연결'));
  const spec=recipeDesign(data),required=spec?.required??[];
  if(spec?.inputs)slots.append(el('p',spec.outputs));
  for(const [role,name] of Object.entries(puzzleAssetRoles).filter(([r])=>r===spec?.role)){
   const row=box(el('strong',name+(required.includes(role)?' · ON 필수':'')));
   for(const [slot,labelText] of [['on','ON 그래픽'],['off','OFF 그래픽']]){
    const selected=data.resources[role][slot];
    const choices=[['','연결 안 함'],...props.map(r=>[r.propId,r.title??r.propId])];
    if(selected&&!choices.some(c=>c[0]===selected.propId))choices.push([selected.propId,selected.propId+' · 고정됨']);
    let preview=asset(selected);
    const control=dropdown(choices,selected?.propId,v=>{
     const p=props.find(x=>x.propId===v);
     data.resources[role][slot]=p?{propId:p.propId,revision:p.revision,sha256:p.sha256}:null;
     const next=asset(data.resources[role][slot]);preview.replaceWith(next);preview=next;
     onChange();save.disabled=valid();
    });
    control.disabled=disabled();row.append(label(labelText,control),preview);
   }
   slots.append(row);
  }
  const form=el('form'),footer=el('div'),save=b(saveText),cancel=b(cancelText,cancelAction);
  footer.className='prop-actions';save.type='submit';save.disabled=valid();cancel.disabled=disabled();
  form.addEventListener('submit',event=>{event.preventDefault();if(!valid())void saveAction();});
  footer.append(save,cancel);form.append(design,slots,footer);host.replaceChildren(form);
 }
 await refresh();
 if(designId&&loaded&&puzzleDesigns.some(d=>d.id===designId))fresh();
}
