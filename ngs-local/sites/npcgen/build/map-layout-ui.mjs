import {mountSpatialPuzzleEditor} from './spatial-puzzle-ui.mjs';
import {mapCreateSchema,mapTypes,validMapRequest,mapCanonical,hashBrowserMap} from './map-contract.mjs';
import {readMapLayer} from './map-layer-source.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
const button=(text,fn)=>{const b=el('button',text);b.type='button';b.onclick=fn;return b;};
const label=(name,control)=>{const node=el('label',name);node.append(control);return node;};
const modes=mode=>mode==='3d'?'3D 공간 배치':'2D 배치';
export function renderPublishedMapLayout(detail,map,options={}){
 const {graph}=map;
 const header=el('header');header.className='concept-category-heading';
 header.append(el('h3',graph.title));
 const caption=el('p',modes(graph.mode)+' · 게시 버전 '+map.revision);caption.className='meta';
 const content=el('div');content.className='detail-file-body';
 content.append(el('p','배치가 저장됐어요. 시작점과 포털을 추가하기 전에는 플레이 경로로 사용하지 않아요.'));
 detail.replaceChildren(header,caption,content);
 const list=el('ol');list.className='map-published-layout-list';
 for(const pin of graph.layers){
  const row=el('li', '배치 리비전 '+pin.placementRevision+' · ');
  const a=el('a','상세 레이어 열기');a.href='/?'+new URLSearchParams({projectId:map.projectId,catalogArea:'background-layers',layerTab:'detail',item:pin.bundleId});
  row.append(a);list.append(row);
 }
 content.append(list);
 if(graph.mode!=='3d')return {canRefresh:()=>true};
 const tabs=el('nav'),placement=el('section');tabs.className='map-tabs';
 tabs.setAttribute('aria-label','3D 맵 제작');
 let editor;
 function select(tab){
  content.hidden=tab!=='info';placement.hidden=tab!=='3d';
  info.setAttribute('aria-pressed',String(tab==='info'));space.setAttribute('aria-pressed',String(tab==='3d'));
  if(tab==='3d'&&!editor)editor=mountSpatialPuzzleEditor({owner:placement,map,...options});
 }
 const info=button('맵 정보',()=>select('info')),space=button('3D 퍼즐 배치',()=>select('3d'));
 info.className=space.className='prop-control';
 tabs.append(info,space);content.before(tabs);detail.append(placement);select('info');
 return {canRefresh:()=>editor?.canRefresh()??true};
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
