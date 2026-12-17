import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {mapStartPath,mapStartRoot,mapPortalTarget,mapPortalLimit,mapPortalsMatchStart} from './map-start-contract.mjs';
import {projectMapLayerSnapshot} from './map-layer-source.mjs';
import {fileUpdateType,fileUpdateSchema} from './file-update-envelope.mjs';
import {hashBrowserMap,mapCanonical} from './map-contract.mjs';
import {preview} from './map-start-ui.mjs';

const xy=n=>Math.max(0,Math.min(1000,Math.round(n)));
const pin=v=>({revision:v?.revision??0,officialRequestId:v?.officialRequestId??null});
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const btn=(text,fn,disabled=false)=>{const b=el('button',text);b.type='button';b.onclick=fn;b.disabled=disabled;return b;};
const mapPixels=p=>({x:p.x*2.56,y:p.y*1.44});
export function mapPortalEntry(from,to,portals,regionId){
 const a=mapPixels(from),b=mapPixels(to),dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
 if(!len2)return null;
 let hit=null,first=Infinity;
 for(const p of portals){
  if(p.from!==regionId)continue;
  const c=mapPixels(p.point),ux=a.x-c.x,uy=a.y-c.y,r2=p.range*p.range;
  // A spawn inside a reverse trigger must first leave it. Step crossings
  // count even when a single movement step clears the entire small range.
  if(ux*ux+uy*uy<=r2)continue;
  const dot=ux*dx+uy*dy,disc=dot*dot-len2*(ux*ux+uy*uy-r2);
  if(disc<0)continue;
  const t=(-dot-Math.sqrt(disc))/len2;
  if(t>=0&&t<=1&&t<first){hit=p;first=t;}
 }
 return hit;
}

export function portalMatchesMapFocus(row,focus){
 return !focus||row.from===focus.bundleId||row.to===focus.bundleId;
}
export function portalMapFocusAvailable(startMap,focus){
 return !focus||Boolean(startMap?.content.layers.some(m=>m.bundleId===focus.bundleId&&(focus.placementRevision===undefined||m.placementRevision===focus.placementRevision&&m.placementOfficialRequestId===focus.placementOfficialRequestId)));
}
export async function mountMapPortals({detail,projectId,request,submit,signal,focus=null,focusPortalId=null,onPublished}){
 const query=(params={})=>mapStartPath+'?'+new URLSearchParams({projectId,...params});
 const readStart=async()=> (await request(query(),{signal})).startMap;
 const readPortals=async()=> (await request(query({portals:'1'}),{signal})).mapPortals;
 let [startMap,head]=await Promise.all([readStart(),readPortals()]);
 if(signal?.aborted)return;
 const chooseInitial=rows=>rows.find(p=>p.id===focusPortalId&&portalMatchesMapFocus(p,focus))?.id??rows.find(p=>portalMatchesMapFocus(p,focus))?.id??null;
 let rows=structuredClone(head?.content.portals??[]),selected=chooseInitial(rows),testing=null;
 let status='',busy=false,pending=null,timer=null,conflict=false,token=null;
 signal?.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 const dirty=()=>mapCanonical(rows)!==mapCanonical(head?.content.portals??[]);
 const editable=()=>!!submit&&!busy&&!pending&&!conflict&&portalMapFocusAvailable(startMap,focus);
 const image=h=>query({image:h});
 const maps=()=>startMap?.content.layers??[];
 const title=id=>startMap?.snapshots[id]?.title??'시작 맵에서 빠진 구역';
 const content=()=>({startMap:pin(startMap),portals:rows});
 const source=id=>{const binding=maps().find(m=>m.bundleId===id);return binding?projectMapLayerSnapshot(startMap.snapshots[id],binding):null;};
 const canSave=()=>editable()&&dirty()&&mapPortalsMatchStart(content(),startMap);
 async function refreshStart(){
  if(busy||pending||signal?.aborted)return;
  try{
   const next=await readStart();
   if(!signal?.aborted&&mapCanonical(pin(next))!==mapCanonical(pin(startMap))){
    startMap=next;testing=null;status='시작 맵 목록이 바뀌었어요. 연결 대상을 확인해 주세요.';render();
   }
  }catch{/* Retain the draft while the replica is unavailable. */}
 }
 async function refreshReceipt(){
  clearTimeout(timer);
  if(!pending||signal?.aborted)return;
  try{
   const latest=await readPortals();
   if(signal?.aborted)return;
   if(latest?.officialRequestId===pending){
    head=latest;rows=structuredClone(head.content.portals);pending=null;token=null;status='포털 연결을 저장했어요.';render();onPublished?.(head);return;
   }
   if((latest?.revision??0)>(head?.revision??0)){
    pending=null;conflict=true;status='다른 저장이 먼저 반영됐어요. 이 초안은 덮어쓰지 않았습니다.';render();return;
   }
  }catch{/* Retain draft on read failures. */}
  if(pending&&!signal?.aborted)timer=setTimeout(refreshReceipt,3000);
 }
 async function save(){
  if(!canSave())return;
  busy=true;render();
  try{
   const latest=await readStart();
   if(!mapPortalsMatchStart(content(),latest)){
    startMap=latest;status='시작 맵이 바뀌었어요. 연결 대상을 확인한 뒤 다시 저장해 주세요.';return;
   }
   const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:mapStartRoot,path:mapPortalTarget,kind:'metadata'},
    expected:pin(head),content:structuredClone(content())};
   const body=mapCanonical(payload);
   if(token?.body!==body)token={body,key:'map-portals:'+crypto.randomUUID()};
   const result=await submit({requestType:fileUpdateType,idempotencyKey:token.key,payload});
   const data=await result.json();
   if(!isQueuedRequest(result,data))throw Error(data?.error??'MAP_PORTALS_SAVE_FAILED');
   pending=await hashBrowserMap(projectId,data.queueId);
   status='포털 연결 저장 요청을 접수했어요.';timer=setTimeout(refreshReceipt,500);
  }catch(e){status=e.message==='FILE_UPDATE_REVISION_CONFLICT'?'다른 저장이 먼저 반영됐어요. 초안은 그대로예요.':'저장 요청을 확인하지 못했어요. 초안은 그대로예요.';}
  finally{busy=false;if(!signal?.aborted)render();}
 }
 function newPortal(){
  if(!editable()||maps().length<2||rows.length>=mapPortalLimit)return;
  const from=maps().find(m=>m.bundleId===focus?.bundleId)??maps()[0];
  const to=maps().find(m=>m.bundleId!==from.bundleId);
  const row={id:'portal-'+crypto.randomUUID().replaceAll('-',''),from:from.bundleId,to:to.bundleId,point:{x:550,y:650},range:80,arrival:{x:450,y:650}};
  rows.push(row);selected=row.id;render();
 }
 function paint(area,point,range,onSet){
  const s=source(area);
  if(!s)return el('p','시작 맵에 등록된 배치 미리보기가 없어요.');
  const pane=preview(s.plan,image,null,onSet);
  if(point){
   if(range){
    const circle=el('span');circle.className='map-portal-range';
    Object.assign(circle.style,{left:point.x/10+'%',top:point.y/10+'%',width:range*200/2560+'%'});
    pane.append(circle);
   }
   const dot=el('span');dot.className='map-portal-point';Object.assign(dot.style,{left:point.x/10+'%',top:point.y/10+'%'});pane.append(dot);
  }
  return pane;
 }
 function pointField(parent,id,caption,point,range,onSet){
  const block=el('section');block.append(el('h4',caption));
  block.append(paint(id,point,range,editable()?(x,y)=>{onSet({x,y});render();}:null));
  for(const key of ['x','y'])number(block,caption+' '+key.toUpperCase(),point[key],0,1000,n=>{onSet({...point,[key]:n});render();});
  parent.append(block);
 }
 function number(parent,caption,n,min,max,change){
  const label=el('label',caption),field=el('input');field.type='number';field.value=String(n);field.min=String(min);field.max=String(max);field.step='1';
  field.required=true;field.disabled=!editable();
  field.onchange=()=>{if(field.checkValidity())change(field.valueAsNumber);else field.value=String(n);};
  label.append(field);parent.append(label);
 }
 function render(){
  if(signal?.aborted)return;
  const header=el('div');header.className='map-row';
  header.append(btn('포털 추가',newPortal,!editable()||maps().length<2||rows.length>=mapPortalLimit),
   btn('연결 저장',save,!canSave()),btn('시작 맵 목록 새로고침',refreshStart,busy||!!pending));
  if(pending)header.append(btn('저장 반영 확인',refreshReceipt));
  const note=el('p',status);note.setAttribute('role','status');
  const list=el('ul');list.className='map-portal-list';
  for(const row of rows.filter(p=>portalMatchesMapFocus(p,focus))){
   const li=el('li');
   const b=btn(title(row.from)+' → '+title(row.to),()=>{selected=row.id;testing=null;render();});b.setAttribute('aria-pressed',String(selected===row.id));
   const remove=btn('삭제',()=>{if(!editable())return;rows=rows.filter(p=>p.id!==row.id);if(selected===row.id)selected=chooseInitial(rows);render();},!editable());
   remove.setAttribute('aria-label','연결 삭제: '+b.textContent);li.append(b,remove);list.append(li);
  }
  if(focus&&!portalMapFocusAvailable(startMap,focus))list.append(el('li','조립에서 선택한 배치 버전과 시작 맵의 배치 버전이 일치하지 않아요. 연결을 확인해 주세요.'));
  else if(maps().length<2)list.append(el('li','시작 맵 탭에서 맵을 두 개 이상 등록하고 저장하세요.'));
  else if(!rows.some(p=>portalMatchesMapFocus(p,focus)))list.append(el('li','아직 연결한 포털이 없어요.'));
  const body=el('section');
  if(!testing){
   const row=rows.find(p=>p.id===selected&&portalMatchesMapFocus(p,focus)&&portalMapFocusAvailable(startMap,focus));
   if(row){
    const options=el('div');options.className='map-row';
    for(const [key,labelText] of [['from','출발 맵'],['to','도착 맵']]){
     const label=el('label',labelText),select=el('select');select.disabled=!editable();
     if(!maps().some(m=>m.bundleId===row[key])){const missing=el('option','시작 맵에서 빠진 구역');missing.value=row[key];select.append(missing);}
     for(const map of maps()){const o=el('option',title(map.bundleId));o.value=map.bundleId;o.disabled=o.value===row[key==='from'?'to':'from']||Boolean(focus&&row[key]===focus.bundleId&&map.bundleId!==focus.bundleId);select.append(o);}
     select.value=row[key];select.onchange=()=>{row[key]=select.value;render();};label.append(select);options.append(label);
    }
    number(options,'진입 반경 (QHD px)',row.range,8,360,n=>{row.range=n;render();});
    const boards=el('div');boards.className='map-portal-boards';
    pointField(boards,row.from,'포털 출발점',row.point,row.range,p=>{row.point=p;});
    pointField(boards,row.to,'도착점',row.arrival,null,p=>{row.arrival=p;});
    body.append(options,boards);
   }
   if(!focus&&startMap?.content.start&&rows.length)body.append(btn('포털 이동 테스트',()=>{
    const {bundleId,x,y}=startMap.content.start;testing={regionId:bundleId,x,y};render();
   },!mapPortalsMatchStart(content(),startMap)));
  }else{
   body.append(el('h4',title(testing.regionId)),btn('테스트 종료',()=>{testing=null;render();}));
   const move=(x,y)=>{
    const next={x:xy(x),y:xy(y)},hit=mapPortalEntry(testing,next,rows,testing.regionId);
    testing=hit?{regionId:hit.to,...hit.arrival}:{...testing,...next};render();
   };
   const board=paint(testing.regionId,testing,null,move);board.tabIndex=0;
   board.onkeydown=e=>{
    const delta={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[e.key];
    if(delta){e.preventDefault();move(testing.x+delta[0],testing.y+delta[1]);}
   };
   body.append(board);
   queueMicrotask(()=>{if(board.isConnected)board.focus({preventScroll:true});});
  }
  detail.replaceChildren(header,note,list,body);
 }
 render();
 return {canRefresh:()=>!busy&&!pending&&!dirty()&&!testing,isBusy:()=>busy||!!pending,hasDraft:dirty,refreshStart};
}
