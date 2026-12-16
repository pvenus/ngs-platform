import {mountStartMap} from './map-start-ui.mjs';
import {mountSpatialPuzzleEditor} from './spatial-puzzle-ui.mjs';
import {mapCreateSchema,mapTypes,validMapRequest,mapCanonical,hashBrowserMap} from './map-contract.mjs';
import {readMapLayer} from './map-layer-source.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
const label=(name,control)=>{const node=el('label',name);node.append(control);return node;};
const modes=mode=>mode==='3d'?'3D 공간 배치':'2D 배치';
export function renderPublishedMapLayout(detail,map,options={}){
 const {projectId=map?.projectId,request,submit,signal,storage=globalThis.sessionStorage,
  initialTab}=options;
 const header=map?el('header'):null;
 if(header){
  header.className='concept-category-heading';
  const caption=el('p',modes(map.graph.mode)+' · 게시 버전 '+map.revision);
  caption.className='meta';
  header.append(el('h3',map.graph.title),caption);
 }

 // The roster stays mounted while each editor keeps its own draft and
 // official save target. No read-only summary or second editing route.
 const specs=[
  ['links','워프 설정',panel=>{
   const jump=el('a','조립 플레이에서 워프 편집');
   jump.href='/?'+new URLSearchParams({projectId,catalogArea:'assembly'});
   panel.replaceChildren(el('p','워프는 조립 플레이의 배경 프레임에서 편집해요.'),jump);
   return {canRefresh:()=>true};
  }],
  ['presentation','Unity 배치 방식',panel=>mountStartMap({detail:panel,projectId,request,submit,signal,settingsOnly:true})],
  ...(map?.graph.mode==='3d'?[['puzzles','3D 퍼즐 배치',panel=>mountSpatialPuzzleEditor({
   owner:panel,map,request,submit,signal,storage})]]:[]),
 ];
 const tabs=el('nav');tabs.className='npc-detail-tabs map-layout-tabs';
 tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','맵 상세 영역');
 const key='ngs:map-detail-tab:'+projectId+':'+(map?.mapId??'route');
 const entries=[];
 let active=initialTab;
 if(!active)try{active=storage?.getItem(key);}catch{}
 if(!specs.some(([id])=>id===active))active='links';
 async function open(entry){
  if(entry.editor||entry.loading||signal?.aborted)return;
  entry.loading=true;
  entry.panel.replaceChildren(el('p',entry.label+'을(를) 불러오는 중…'));
  try{
   entry.editor=await entry.mount(entry.panel);
  }catch{
   if(!signal?.aborted)entry.panel.replaceChildren(el('p',entry.label+'을(를) 불러오지 못했어요.'),
    button('다시 불러오기',()=>void open(entry)));
  }finally{entry.loading=false;}
 }
 function select(id,{focus=false}={}){
  const entry=entries.find(row=>row.id===id);if(!entry)return;
  active=id;try{storage?.setItem(key,id);}catch{}
  for(const row of entries){
   const on=row.id===id;row.panel.hidden=!on;row.tab.tabIndex=on?0:-1;
   row.tab.setAttribute('aria-selected',String(on));
  }
  if(focus)entry.tab.focus({preventScroll:true});
  if(entry.editor?.refreshStart)void entry.editor.refreshStart();
  else void open(entry);
 }
 for(const [index,[id,label,mount]] of specs.entries()){
  const panel=el('section');panel.id='published-map-panel-'+id;panel.className='map-tab-panel';
  panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','published-map-tab-'+id);
  const tab=button(label,()=>select(id));tab.id='published-map-tab-'+id;
  tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);
  tab.onkeydown=event=>{
   const length=specs.length;
   const next=event.key==='Home'?0:event.key==='End'?length-1:event.key==='ArrowLeft'?
    (index+length-1)%length:event.key==='ArrowRight'?(index+1)%length:null;
   if(next!==null){event.preventDefault();select(specs[next][0],{focus:true});}
  };
  tabs.append(tab);entries.push({id,label,mount,tab,panel,loading:false,editor:null});
 }
 detail.replaceChildren(...(header?[header]:[]),tabs,...entries.map(x=>x.panel));
 select(active);
 return {canRefresh:()=>entries.every(e=>!e.loading&&(e.editor?.canRefresh()??true))};
}
export function mountMapLayoutCreation({owner,maps,request,projectId,navigate,signal,storage,submit,onClose}){
 const storageKey='ngs:map-layout-draft:'+projectId;
 let saved;try{saved=JSON.parse(storage.getItem(storageKey)??'null');}catch{}
 let draft=saved?.draft??{title:'',mode:'2d',layers:[]};
 let pending=saved?.pending??null, token=saved?.token??null, busy=false;
 const persist=()=>{try{storage.setItem(storageKey,JSON.stringify({draft,pending,token}));}catch{}};
 const title=el('input');title.maxLength=100;title.value=draft.title;
 const mode=el('select');for(const value of ['2d','3d']){const o=el('option',modes(value));o.value=value;mode.append(o);}mode.value=draft.mode;
 const available=el('select'),chosen=el('ol'),status=el('p'),links=el('div');status.setAttribute('role','status');
 const add=button('선택한 배치 추가',addLayout), submitBtn=button('요청 보내기',send), close=button('닫기',onClose);
 title.oninput=()=>{draft.title=title.value.trim();persist();controls();};
 mode.onchange=()=>{draft.mode=mode.value;persist();controls();};available.onchange=controls;
 owner.append(label('맵 이름',title),label('배치 방식',mode),label('저장된 상세 레이어',available),add,chosen,status,links,close,submitBtn);
 const query=new URLSearchParams({projectId});
 const payload=()=>({schemaVersion:mapCreateSchema,projectId,graph:{title:draft.title,mode:draft.mode,layers:draft.layers.map(r=>r.pin)}});
 function controls(){
  const locked=busy||Boolean(pending);
  title.disabled=mode.disabled=available.disabled=locked;
  add.disabled=locked||!available.value||draft.layers.some(x=>x.pin.bundleId===available.value)||draft.layers.length>=24;
  submitBtn.disabled=locked||!validMapRequest(payload(),mapTypes[0]);close.disabled=busy;
  for(const b of chosen.querySelectorAll('button'))b.disabled=locked;
 }
 function render(){
  chosen.replaceChildren(...draft.layers.map(({pin,title},i)=>{
   const row=el('li',title+' · r'+pin.placementRevision+' ');
   const remove=button('제거',()=>{draft.layers.splice(i,1);persist();render();});remove.setAttribute('aria-label',title+' 제거');row.append(remove);return row;
  }));
  controls();
 }
 async function addLayout(){
  const id=available.value;if(add.disabled)return;
  busy=true;controls();status.textContent='게시된 상세 배치 확인 중…';
  try{
   const item=await readMapLayer({read:(path,params)=>request(path+'?'+params),projectId,bundleId:id});
   if(signal?.aborted)return;
   if(!item)throw Error('저장된 상세 배치가 없어요.');
   draft.layers.push({title:item.set.title,pin:item.binding});persist();status.textContent='';
  }catch(e){if(!signal?.aborted)status.textContent=e.message;}
  finally{busy=false;if(!signal?.aborted)render();}
 }
 function refreshMap(){
  if(!pending)return;
  const published=maps.find(r=>r.mapId===pending);
  if(!published)return;
  status.textContent='새 맵이 게시됐어요.';
  const link=el('a','생성된 맵 열기');link.href=navigate({item:pending});
  link.onclick=()=>{try{storage.removeItem(storageKey);}catch{}};
  links.replaceChildren(link);
 }
 async function send(){
  if(submitBtn.disabled)return;
  const body=payload(),canon=mapCanonical(body);
  if(token?.canon!==canon)token={canon,id:'map-layout:'+crypto.randomUUID()};
  busy=true;persist();render();status.textContent='맵 생성 요청 중…';
  try{
   const response=await submit({requestType:mapTypes[0],idempotencyKey:token.id,payload:body}),data=await response.json();
   if(!isQueuedRequest(response,data))throw Error(data?.error??'MAP_LAYOUT_REQUEST_FAILED');
   pending=await hashBrowserMap(projectId,data.queueId);persist();
   status.textContent='요청을 접수했어요. 게시되면 새 맵을 열 수 있어요.';refreshMap();
  }catch(e){status.textContent='요청을 접수하지 못했어요: '+e.message;}
  finally{busy=false;if(!signal?.aborted)render();}
 }
 const placeholder=el('option','상세 레이어 선택');placeholder.value='';available.append(placeholder);
 void request('/api/background-layers?'+query).then(({sets})=>{
  if(signal?.aborted)return;
  const catalog=sets.filter(x=>x.depthGroup==='detail-prop-sheet'&&Array.isArray(x.placementAssets));
  for(const item of catalog){const option=el('option',item.title);option.value=item.id;available.append(option);}
 },()=>{if(!signal?.aborted)status.textContent='상세 레이어 목록을 불러오지 못했어요.';}).finally(controls);
 render();if(pending){status.textContent='게시 상태 확인 중…';refreshMap();}
 return {canRefresh:()=>!busy,refreshMap};
}
