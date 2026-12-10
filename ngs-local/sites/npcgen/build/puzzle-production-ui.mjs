import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {decorationsLoader,propImageVariantArt} from './assembly-sprite-layout.mjs';
import {mapDecorPinKey} from './map-contract.mjs';
import {fileUpdateSchema,fileUpdateType,validFileUpdate} from './file-update-envelope.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {mapStartRoot} from './map-start-contract.mjs';
import {puzzleAssetRoles,puzzleDesigns,puzzleRecipeTarget,validPuzzleRecipe,stablePuzzleData} from './puzzle-production-contract.mjs';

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

export async function mountPuzzleProduction({items,tools,detail,projectId,request,submit,signal,item,navigate}){
 const content=el('section'),status=el('p'),header=el('header'),heading=el('h3','퍼즐 제작');
 detail.classList.add('npc-detail','puzzle-detail');
 items.parentElement?.classList.add('npc-roster-list');
 header.className='npc-detail-heading';header.append(heading);
 content.className='npc-tab-panel';status.className='meta';status.setAttribute('role','status');
 detail.replaceChildren(header,status,content);
 const say=message=>{status.textContent=message;};
 let head=null,props=[],draft,selected=item,editing=false,dirty=false,conflict=false,pending,sending=false,loading=false,loaded=false,verifying=false,refreshTimer,retry;
 const media=decorationsLoader(request,projectId);
 const current=()=>head?.content.recipes.find(row=>row.id===selected);
 const busy=()=>sending||!!pending||loading;
 const leave=()=>!dirty||window.confirm('저장하지 않은 리소스 연결을 닫을까요?');
 const designLabel=row=>puzzleDesigns.find(d=>d.id===row.design.id)?.title??row.design.id;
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
  if(busy()||!leave())return;
  const design=puzzleDesigns[0],key='puzzle-'+crypto.randomUUID();
  draft={id:key,title:'',design:{id:design.id,revision:design.revision},
   resources:Object.fromEntries(Object.keys(puzzleAssetRoles).map(k=>[k,{on:null,off:null}]))};
  editing=true;dirty=false;conflict=false;
  say('설계도를 고르고 실제 그래픽을 연결하세요. 맵 배치와 효과 수치는 조립 플레이에서 설정해요.');render();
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
 signal?.addEventListener('abort',()=>clearTimeout(refreshTimer),{once:true});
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
    const selected=draft?.id;
    head=latest;pending=null;
    if(completed){open(head.content.recipes.find(r=>r.id===selected),true);say('퍼즐 제작이 게시됐어요. 조립 플레이에서 가져올 수 있어요.');}
    else {conflict=true;say('다른 변경이 먼저 게시됐어요. 이 편집 내용은 남겼습니다.');}
    render();return;
   }
  }catch{}
  finally{verifying=false;}
  if(!signal?.aborted&&pending)refreshTimer=setTimeout(verify,3500);
 }
 async function publish(remove=false){
  if(!submit||busy()||conflict||!draft||(!remove&&!editing))return;
  if(!remove&&!validPuzzleRecipe(draft)){say('이름과 필수 그래픽 연결을 확인하세요.');return;}
  if(remove&&!window.confirm('제작 목록에서 이 퍼즐만 제거할까요? 이미 조립한 맵은 저장된 퍼즐을 유지해요.'))return;
  const recipes=(head?.content.recipes??[]).filter(r=>r.id!==draft.id);
  if(!remove)recipes.push(structuredClone(draft));
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:puzzleRecipeTarget,kind:'metadata'},
   expected:{revision:head?.revision??0,officialRequestId:head?.officialRequestId??null},content:{recipes}};
  if(!validFileUpdate(payload)){say('제작 카탈로그의 저장 규격을 확인하세요.');return;}
  const key=stablePuzzleData(payload);
  if(retry?.key!==key)retry={key,id:'puzzle-production:'+crypto.randomUUID()};
  sending=true;render();
  try{
   const r=await submit({requestType:fileUpdateType,idempotencyKey:retry.id,payload}),data=await r.json();
   if(!isQueuedRequest(r,data))throw Error('공식 저장 요청이 접수되지 않았어요.');
   pending={previous:payload.expected.revision,canonical:stablePuzzleData(payload.content)};
   say('공식 저장 요청 접수. 게시를 확인하는 중이에요.');void verify();
  }catch(e){say(e.message);}
  finally{sending=false;if(!signal?.aborted)render();}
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
  heading.textContent=!draft?'퍼즐 제작':editing?current()?.id===draft.id?'퍼즐 수정':'퍼즐 추가':draft.title;
  if(!draft){content.replaceChildren(el('p','왼쪽에서 제작 퍼즐을 선택하거나 추가하세요.'));return;}
  if(!editing){
   const details=el('section');details.className='prop-surface';
   details.append(el('p','설계도 · '+designLabel(draft)),el('h4','그래픽 리소스 연결'));
   for(const [role,name] of Object.entries(puzzleAssetRoles)){
    const slots=draft.resources[role];
    details.append(box(el('strong',name),...['on','off'].flatMap(slot=>{
     const pin=slots[slot],source=props.find(p=>p.propId===pin?.propId);
     return [el('span',slot.toUpperCase()+' · '+(source?.title??pin?.propId??'연결 안 함')),asset(pin)];
    })));
   }
   const change=b('퍼즐 수정',()=>{editing=true;dirty=conflict=false;say('리소스 연결을 수정하고 저장하세요.');render();});
   const remove=b('제작 목록에서 제거',()=>void publish(true));remove.classList.add('prop-animation-delete');
   change.disabled=remove.disabled=!submit||busy();
   if(submit)details.append(box(change,remove));
   content.replaceChildren(details);return;
  }
  const title=el('input');title.value=draft.title;title.maxLength=80;
  title.disabled=busy();
  title.oninput=()=>{draft.title=title.value.trim();dirty=true;save.disabled=!submit||busy()||conflict||!validPuzzleRecipe(draft);};
  const design=box(label('퍼즐 이름',title),label('설계도',dropdown(puzzleDesigns.map(r=>[r.id,r.title]),draft.design.id,id=>{
   const d=puzzleDesigns.find(x=>x.id===id);draft.design={id:d.id,revision:d.revision};dirty=true;render();
  })));
  design.querySelector('select').disabled=busy();
  const slots=el('section');slots.className='prop-surface';slots.append(el('h4','그래픽 리소스 연결'));
  const required=puzzleDesigns.find(d=>d.id===draft.design.id)?.required??[];
  for(const [role,name] of Object.entries(puzzleAssetRoles)){
   const row=box(el('strong',name+(required.includes(role)?' · ON 필수':'')));
   for(const [slot,labelText] of [['on','ON 그래픽'],['off','OFF 그래픽']]){
    const selected=draft.resources[role][slot];
    const choices=[['','연결 안 함'],...props.map(r=>[r.propId,r.title??r.propId])];
    if(selected&&!choices.some(c=>c[0]===selected.propId))choices.push([selected.propId,selected.propId+' · 고정됨']);
    const control=dropdown(choices,selected?.propId,v=>{
     const p=props.find(x=>x.propId===v);
     draft.resources[role][slot]=p?{propId:p.propId,revision:p.revision,sha256:p.sha256}:null;
     dirty=true;render();
    });
    control.disabled=busy();row.append(label(labelText,control),asset(selected));
   }
   slots.append(row);
  }
  const save=b(pending?'게시 확인 중…':'제작 퍼즐 공식 저장',()=>void publish());
  save.disabled=!submit||busy()||conflict||!validPuzzleRecipe(draft);
  const cancel=b(conflict?'최신본 열기':'취소',()=>{if(leave())open(current(),true,false);});
  cancel.disabled=busy();
  content.replaceChildren(design,slots,box(save,cancel));
 }
 await refresh();
}
