import {appendBackgroundImageReview,appendBackgroundLayerComparison,baseDepthAssets} from './background-layer-comparison-ui.mjs';
import {backgroundLayerCreateType as type,backgroundLayerCreateSchema as schema,id,text,validLayerRequest,fixedLayerRoles,stagedDepthRoles,isSplitSixSource,splitSpec,freshFinalLayers,finalLayerLabel,ownLayerPin,regenerationGroup,detailDepthGroup} from './background-layer-request-contract.mjs';
export {validLayerRequest} from './background-layer-request-contract.mjs';
import {backgroundLayerFolderDeletePayload} from './prop-folder-delete-contract.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const roleLabel={far:'원경',middle:'중경',near:'근경',occluder:'가림'};
const depthDefaults=Object.freeze({
 far:'산과 하늘만 배치합니다. 보이지 않거나 없다면 원본의 시점과 화풍에 맞춰 채웁니다.',
 near:'화면 하단 20%의 길과 그 주변에 발이 닿는 사물만 고릅니다. 사물 윗부분은 자르지 않습니다. 길이 없으면 원본 분위기에 맞춰 만듭니다.',
 middle:'원경과 근경을 제외한 장면입니다. 앞에 가려진 길까지 더 넓게 연결합니다.',
});
const farSlots=new Set(['sky','distant-scenery','near-backdrop']);
export function backgroundLayerFigureLabel(row,asset){
 if(['far','middle','near'].includes(asset.id)&&asset.role===asset.id)return roleLabel[asset.role];
 if(asset.referenceOnly)return '원경 원본 · 참조 전용 (합성 제외)';
 const spec=row.previewAssets?freshFinalLayers:splitSpec(row.depthGroup);
 if(spec){
  if(asset.role==='original')return '비교용 메인 원본';
  const slot=spec.find(x=>x.id===asset.id);
  if(!slot)return asset.id;
  return row.previewAssets?(finalLayerLabel(asset.id)??slot.label):(farSlots.has(asset.id)?'원경 · ':'')+slot.label;
 }
 if(row.depthGroup)return asset.role==='original'?'참고 원본':
  (row.depthGroup==='far'?'원경 ':'근경 ')+Number(asset.id.slice(-2))+(row.aspectRatio?' · '+row.aspectRatio:'');
 return roleLabel[asset.role]??'메인 원본';
}
const make=(tag,text,css)=>{const x=document.createElement(tag);if(text)x.textContent=text;if(css)x.className=css;return x;};
const field=(name,input)=>{const label=make('label',name,'prop-form-field');label.append(input);return label;};
const action=(text,fn,signal)=>{const b=make('button',text,'prop-control');b.type='button';b.addEventListener('click',fn,{signal});return b;};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const indexUrl='/api/background-layers';
const rowsOf=value=>Array.isArray(value?.sets)?value.sets.filter(row=>id(row?.id)&&text(row.title,105)).sort((a,b)=>
 Number(b.publishedAt||0)-Number(a.publishedAt||0)||a.id.localeCompare(b.id)):null;
const queue=(submit,requestType)=>{let last,key;return async payload=>{
 const body=JSON.stringify(payload);
 if(last!==body){last=body;key=browserRequestId();}
 const response=await submit({requestType,idempotencyKey:key,payload}),result=await response.json();
 if(!isQueuedRequest(response,result))throw Error('BACKGROUND_LAYER_QUEUE_UNCONFIRMED');
};};
const normalizedNote=value=>value?.trim().replace(/\s+/gu,' ')??'';
const titleWithSuffix=(title,suffix)=>[...title].slice(0,105-[...suffix].length).join('')+suffix;
export function backgroundLayerRequestForm(owner,{projectId,submit,signal,notice}){
 let title,scene;
 const inputs={};
 return requestForm(owner,{caption:'배경 레이어 생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:schema,projectId,title:title?.value?.trim()??'',scene:normalizedNote(scene?.value),
   layers:stagedDepthRoles.map(role=>({id:role,role,direction:normalizedNote(inputs[role]?.value)||depthDefaults[role]}))}),
  body(form){
   title=make('input');title.maxLength=105;title.required=true;
   scene=make('textarea');scene.maxLength=1400;scene.rows=4;scene.required=true;
   form.append(make('p','첫 원본 → 원경 → 근경 → 중경을 생성합니다.','meta'),field('이름',title),field('장면 요청 사항',scene));
   for(const role of stagedDepthRoles){
    const input=make('textarea');input.rows=2;input.maxLength=650;input.placeholder=depthDefaults[role];
    inputs[role]=input;form.append(field(roleLabel[role]+' 요청 사항',input));
   }
  }});
}
const detailedDirections={
 sky:'원경의 하늘. 산과 지형 뒤에 가려진 하늘도 자연스럽게 잇습니다.',
 'distant-scenery':'원경에서 하늘을 제외한 지형만 유지합니다.',
 'middle-path':'중경의 길과 지면. 사물에 가린 지면도 넓게 잇습니다.',
 'middle-props':'중경에서 길을 제외한 사물. 접지에 필요한 일부 지면은 허용합니다.',
 'near-path':'근경의 길과 지면만 이어 그립니다.',
 'near-props':'근경에서 길을 제외한 사물은 원본 크기와 위치를 보존합니다.',
};
export function splitDetailPayload(projectId,source,notes){
 return {schemaVersion:schema,projectId,title:titleWithSuffix(source.title,' · 상세 레이어'),
  scene:'기준 세트의 원경·중경·근경을 각각 한 번의 워크플로 작업으로 분리합니다.',
  depthGroup:detailDepthGroup,reference:ownLayerPin(source),
  layers:splitSpec(detailDepthGroup).map(({id,role,source:depth})=>{
   const base=detailedDirections[id],note=normalizedNote(notes[depth]).slice(0,650-base.length-3);
   return {id,role,direction:note?base+' / '+note:base};
  })};
}
function splitDetailForm(owner,{projectId,source,submit,signal,notice}){
 const inputs={};
 return requestForm(owner,{caption:'상세 레이어 분리 생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>splitDetailPayload(projectId,source,Object.fromEntries(Object.entries(inputs).map(([role,input])=>[role,input.value]))),
  body(form){
   form.append(make('p','기준 세트: '+source.title+' · 원경, 중경, 근경 각각에서 여러 장을 분리합니다.','meta'));
   for(const role of fixedLayerRoles){
    const input=make('textarea');input.maxLength=550;input.rows=3;inputs[role]=input;
    input.placeholder=role==='far'?'하늘과 나머지 원경에 대한 요청':'길과 나머지 사물에 대한 요청';
    form.append(field(roleLabel[role]+' 요청 사항',input));
   }
  }});
}
export function regenerateDepthPayload(projectId,source,notes){
 const suffix=' · 3단 재생성';
 return {schemaVersion:schema,projectId,title:[...source.title].slice(0,105-[...suffix].length).join('')+suffix,
  scene:'기준 3단 레이어의 카메라와 구도를 강하게 유지하고 깊이별 요청 사항만 반영합니다.',
  depthGroup:regenerationGroup,reference:ownLayerPin(source),
  layers:fixedLayerRoles.map(role=>({id:role,role,direction:notes[role]?.trim().replace(/\s+/gu,' ')||'요청 사항이 없으므로 기준 레이어의 구도·화풍·배치를 유지합니다.'}))};
}
function regenerateDepthForm(owner,{projectId,source,submit,signal,notice}){
 const inputs={};
 return requestForm(owner,{caption:'3단 레이어 재생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>regenerateDepthPayload(projectId,source,Object.fromEntries(Object.entries(inputs).map(([role,input])=>[role,input.value]))),
  body(form){
   form.append(make('p','기준 세트: '+source.title+' · 구도를 유지하고, 결과는 기존 기준 세트를 덮어쓰지 않습니다.','meta'));
   for(const role of fixedLayerRoles){
    const input=make('textarea');input.maxLength=650;input.rows=3;inputs[role]=input;
    form.append(field(roleLabel[role]+' 요청 사항',input));
   }
  }});
}
const layerPanels=Object.freeze([['image','배경 이미지'],['base','3단 레이어'],['detail','상세 레이어 분리']]);
export function backgroundLayerPanelRows(rows,panel){
 if(panel==='base')return rows.filter(row=>baseDepthAssets(row));
 if(panel==='detail')return rows.filter(row=>isSplitSixSource(row)||row.decomposition||!baseDepthAssets(row)&&splitSpec(row.depthGroup));
 return rows;
}
export async function mountBackgroundLayerWorkspace({items,detail,tools,request,submit,projectId,item,panel,navigate,signal,deleteItem}){
 panel=layerPanels.some(([id])=>id===panel)?panel:'image';
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 let rows=[],selected=item,ready=false,splitReady=false,regenerateReady=false,deleteReady=false,refreshing,draw;
 const listUrl=indexUrl+'?'+new URLSearchParams({projectId});
 const assetUrl=sha=>listUrl+'&'+new URLSearchParams({assetSha256:sha});
 const go=(id,mode=panel)=>navigate({item:id,layerTab:mode});
 const add=action('',()=>{if(ready&&submit)backgroundLayerRequestForm(detail,{projectId,submit,signal,notice});},signal);
 add.disabled=true;
 const layout=mountCatalogRosterLayout({items,detail,tools,signal,searchId:'background-layer-search',
  searchKey:'ngs.background-layers.search:'+projectId,searchLabel:'배경 레이어 검색',
  create:submit&&panel==='image'?()=>add:undefined,createLabel:'배경 레이어 생성',hideUnavailableEdit:true,confirmDelete:true,deleteItem:panel==='image'?deleteItem:undefined,canDelete:row=>{if(!deleteReady||baseDepthAssets(row))return false;try{backgroundLayerFolderDeletePayload(row);return true;}catch{return false;}},onChange:renderRows,refresh});
 function renderRows(){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const visible=backgroundLayerPanelRows(rows,panel);
  if(!visible.some(row=>row.id===selected))selected=visible[0]?.id;
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),visible);
  layout.replace(layout.page(matches,selected).map(row=>layout.row({id:row.id,title:row.title,current:row.id===selected,expected:{revision:row.revision,officialRequestId:row.officialRequestId},href:go(row.id)}).entry)
   .concat(matches.length?[]:[make('li',words.length?'검색 결과가 없습니다.':'표시할 배경 레이어 세트가 없습니다.','meta')]));
 }
 function figure(row,asset){
  if(!hash(asset?.sha256))return;
  const node=make('figure',null,'prop-surface background-layer-preview'),picture=make('img');
  picture.alt=backgroundLayerFigureLabel(row,asset)+(asset.placement?' · 원본 '+asset.width+'×'+asset.height:'');
  picture.loading='lazy';picture.src=assetUrl(asset.sha256);
  node.append(make('figcaption',picture.alt),picture);detail.append(node);
 }
 function renderDetail(){
  draw?.abort();draw=new AbortController();
  const renderSignal=AbortSignal.any([signal,draw.signal]);
  const row=rows.find(x=>x.id===selected);
  const tabs=make('nav',null,'background-layer-comparison-controls');
  tabs.setAttribute('aria-label','배경 레이어 보기');
  for(const [mode,label] of layerPanels){
   const link=make('a',label,'prop-control');link.href=go(row?.id,mode);
   if(mode===panel)link.setAttribute('aria-current','page');
   tabs.append(link);
  }
  detail.replaceChildren(tabs,make('h3',row?.title??'배경 레이어'),notice);
  if(!row)return;
  if(panel==='image'){
   appendBackgroundImageReview({owner:detail,set:row,signal:renderSignal,assetUrl});
   return;
  }
  const plates=baseDepthAssets(row);
  if(panel==='base'){
   detail.append(make('p','원경·중경·근경 기준 레이어는 이 탭에서 삭제할 수 없습니다.','meta'));
   if(regenerateReady&&submit&&isSplitSixSource(row))detail.append(action('3단 레이어 재생성',()=>regenerateDepthForm(detail,{projectId,source:row,submit,signal:renderSignal,notice}),renderSignal));
   for(const asset of plates??[])figure({...row,previewAssets:null},asset);
   return;
  }
  if(plates){
   if(splitReady&&submit&&isSplitSixSource(row))detail.append(action('상세 레이어 분리 생성',()=>splitDetailForm(detail,{projectId,source:row,submit,signal:renderSignal,notice}),renderSignal));
   if(!row.previewAssets){for(const asset of plates)figure({...row,previewAssets:null},asset);return;}
  }
  appendBackgroundLayerComparison({owner:detail,set:row,signal:renderSignal,assetUrl,finalOnly:true});
  for(const asset of (row.assets??[]).slice(1))figure(row,asset);
 }
 async function refresh(){
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{
    const value=await request(listUrl),next=rowsOf(value);
    if(signal.aborted)return;
    if(next===null)throw Error('BACKGROUND_LAYER_LIST_INVALID');
    rows=next;selected=item;ready=value.createEnabled===true;splitReady=value.detailSplitEnabled===true;regenerateReady=value.regenerateEnabled===true;deleteReady=value.deleteEnabled===true;
    notice.textContent=ready?'':'배경 레이어 목록은 볼 수 있어요. 생성은 제작 서비스 연결 후 열립니다.';
   }catch{
    if(signal.aborted)return;
    ready=splitReady=regenerateReady=deleteReady=false;
    notice.textContent='배경 레이어 목록을 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!ready;renderRows();renderDetail();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 renderRows();renderDetail();await refresh();
}
