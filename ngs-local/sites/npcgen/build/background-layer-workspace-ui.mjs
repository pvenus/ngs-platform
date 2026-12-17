import {openBackgroundSpatialEditor} from './background-spatial-editor-ui.mjs';
import {drawSavedBackgroundPlacement,openBackgroundPlacementDialog} from './background-layer-placement-ui.mjs';
import {backgroundPlacementRoot,backgroundPlacementPin} from './background-layer-placement-contract.mjs';
import {fileUpdateType,fileUpdateSchema,validFileUpdate} from './file-update-envelope.mjs';
import {mapCanonical} from './map-contract.mjs';
import {appendBackgroundImageReview,appendBackgroundLayerComparison,baseDepthAssets} from './background-layer-comparison-ui.mjs';
import {backgroundLayerCreateType as type,backgroundLayerCreateSchema as schema,backgroundLayerUpdateType,backgroundLayerUpdateSchema,id,text,validLayerRequest,fixedLayerRoles,groundPropSlots,groundPropPublishedSpec,isSplitSixSource,splitSpec,freshFinalLayers,finalLayerLabel,ownLayerPin,validLayerPin,isSceneReferenceSource,regenerationGroup,detailDepthGroup,detailPropSheetGroup,isPropSheetSource,detailPropSheetSlots,backgroundPublishedSplitSpec,backgroundLayerMainRows} from './background-layer-request-contract.mjs';
export {validLayerRequest,backgroundLayerMainRows} from './background-layer-request-contract.mjs';
import {backgroundLayerFolderDeletePayload} from './prop-folder-delete-contract.mjs';
import {mountCatalogDetailTabs,mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const roleLabel={far:'원경',middle:'중경',near:'근경',occluder:'가림'};
const wholeDefaults=Object.freeze({
 far:'원본의 하늘과 먼 풍경을 원래 분위기대로 분리합니다. 실내나 동굴에서는 하늘을 새로 만들지 않고 먼 벽과 천장을 사용합니다.',
 'whole-ground':'화면 전체의 땅을 한 장으로 분리합니다. 좌우 가장자리와 사물에 가려진 지면까지 자연스럽게 이어서 복원합니다.',
 'whole-props':'원본에 있는 건축물과 자연 프랍 등 배치된 사물을 원래 위치대로 한 장에 분리합니다. 바닥과 원경은 제외합니다.',
});
const farSlots=new Set(['sky','distant-scenery','near-backdrop']);
export function backgroundLayerFigureLabel(row,asset){
 const whole=groundPropPublishedSpec(row)?.find(x=>x.id===asset.id);if(whole)return whole.label;
 if(['far','middle','near'].includes(asset.id)&&asset.role===asset.id)return roleLabel[asset.role];
 if(asset.referenceOnly)return '원경 원본 · 참조 전용 (합성 제외)';
 const spec=row.previewAssets?freshFinalLayers:backgroundPublishedSplitSpec(row);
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
const variationLabel='3단 레이어 변형';
const titleWithSuffix=(title,suffix)=>[...title].slice(0,105-[...suffix].length).join('')+suffix;
export function backgroundLayerRequestForm(owner,{projectId,submit,signal,notice,sources=[]}){
 let title,scene,source,viewpoint;
 const pins=new Map(sources.filter(isSceneReferenceSource).map(row=>[row.id,ownLayerPin(row)]));
 const inputs={};
 return requestForm(owner,{caption:'새 장면 배경 생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:schema,projectId,title:title?.value?.trim()??'',scene:normalizedNote(scene?.value),
   layers:groundPropSlots.map(({id,role})=>({id,role,direction:normalizedNote(inputs[id]?.value)||wholeDefaults[id]})),
   ...(source?.value?{sceneReference:{...pins.get(source.value),viewpoint:normalizedNote(viewpoint?.value)}}:{})}),
  body(form,changed,modalSignal){
   title=make('input');title.maxLength=105;title.required=true;
   scene=make('textarea');scene.maxLength=1400;scene.rows=4;scene.required=true;
   source=make('select');
   const empty=make('option','참조 없음');empty.value='';source.append(empty);
   for(const row of sources){
    if(!pins.has(row.id))continue;
    const option=make('option',row.title);option.value=row.id;source.append(option);
   }
   viewpoint=make('textarea');viewpoint.rows=2;viewpoint.maxLength=650;
   viewpoint.placeholder='예: 대문 안으로 들어서서, 대문 위치에서 폐가를 바라본다.';
   const viewpointField=field('참조 지점과 바라보는 방향',viewpoint);
   const toggle=()=>{viewpoint.required=Boolean(source.value);viewpoint.disabled=!source.value;viewpointField.hidden=!source.value;};
   source.addEventListener('change',()=>{toggle();changed();},{signal:modalSignal});toggle();
   scene.placeholder='이번 화면의 길 방향, 배치, 카메라 구도와 의도를 적어 주세요.';
   form.append(make('p','새 구도의 원본을 만든 뒤 원경·통바닥·전체 프랍을 분리합니다. 기존 레이어를 그대로 변형하려면 ‘3단 레이어 변형’을 사용하세요.','meta'),field('이름',title),
    field('새 구도에 참고할 기존 장면 (선택)',source),viewpointField,field('장면 요청 사항',scene));
   for(const {id,label} of groundPropSlots){
    const input=make('textarea');input.rows=2;input.maxLength=650;input.placeholder=wholeDefaults[id];
    inputs[id]=input;form.append(field(label+' 요청 사항',input));
   }
  }});
}
const detailedDirections={
 sky:'원경의 하늘. 산과 지형 뒤에 가려진 하늘도 자연스럽게 잇습니다.',
 'distant-scenery':'원경 지형과 산 능선을 중심으로.',
 'middle-path':'중경에서 이동하는 길과 이어지는 지면 위주.',
 'middle-background':'원본에서 자연 요소만 분리해 주세요.',
 'middle-props':'원본에서 건축물만 분리해 주세요.',
 'near-path':'근경에서 이동하는 길과 이어지는 지면 위주.',
 'near-props':'원본에서 건축물만 분리해 주세요.',
};
const detailSource=row=>isSplitSixSource(row)||isPropSheetSource(row);
const protectedBaseline=row=>Boolean(row&&!row.depthGroup&&!row.reference&&!row.decomposition&&!row.aspectRatio&&
 validLayerPin(ownLayerPin(row))&&baseDepthAssets(row));
export function splitDetailPayload(projectId,source,notes,name){
 if(isPropSheetSource(source))return {schemaVersion:schema,projectId,
  title:name?.trim()||titleWithSuffix(source.title,' · 프랍 시트'),
  scene:'원경은 하늘과 하늘 외 풍경 2장, 통프랍은 위치별 스프라이트 시트 1장으로 분리합니다. 땅은 기존 결과를 사용합니다.',
  depthGroup:detailPropSheetGroup,reference:ownLayerPin(source),
  layers:detailPropSheetSlots.map(({id,role})=>({id,role,direction:({
    sky:'원경을 편집해 산·능선과 모든 지형을 완전히 지우고, 빈 자리 전체를 주변 하늘색과 구름으로 채웁니다. 하늘·달·구름만 원래 색과 위치를 유지합니다.',
    'distant-scenery':'하늘을 뺀 원경 전체를 분리합니다. 산과 능선 등 원본의 원경 구도와 채도, 명암을 그대로 유지하고 하늘은 투명하게 둡니다.',
    'prop-sheet':'원본에서 같은 위치에 속하는 통 덩어리로 분리합니다. 예: 집·담장과 좌측 언덕 / 좌우 돌과 주변 식생. 원본 채도·색상·명암 유지.',
   })[id]+(id==='prop-sheet'&&normalizedNote(notes[id])?' / '+normalizedNote(notes[id]).slice(0,500):'')}))};
 return {schemaVersion:schema,projectId,title:name?.trim()||titleWithSuffix(source.title,' · 상세 레이어'),
  scene:'기준 세트의 원경·중경·근경을 분리합니다. 중경과 근경은 자연 배경, 건축물, 길을 각각 생성합니다.',
  depthGroup:detailDepthGroup,reference:ownLayerPin(source),
  layers:splitSpec(detailDepthGroup).map(({id,role,source:depth})=>{
   const base=detailedDirections[id],note=normalizedNote(notes[depth==='middle'||id==='near-props'?id:depth]).slice(0,650-base.length-3);
   return {id,role,direction:note?base+' / '+note:base};
  })};
}
const splitDetailForm=(owner,opts)=>depthRequestForm(owner,opts,false);
export function regenerateDepthPayload(projectId,source,notes,name){
 return {schemaVersion:schema,projectId,title:name?.trim()||titleWithSuffix(source.title,' · 3단 변형'),
  scene:'기존 세트의 레이어를 역할별로 각각 변형합니다. 기준 원본과 레이어 배치는 유지합니다.',
  depthGroup:regenerationGroup,reference:ownLayerPin(source),
  layers:(isPropSheetSource(source)?groundPropSlots:fixedLayerRoles.map(role=>({id:role,role}))).map(({id,role})=>({id,role,direction:normalizedNote(notes[id]??notes[role])||'요청 사항이 없으므로 기준 레이어의 구도·화풍·배치를 유지합니다.'}))};
}
const regenerateDepthForm=(owner,opts)=>depthRequestForm(owner,opts,true);
function depthRequestForm(owner,{projectId,source,choices,representative,submit,signal,notice},base){
 const inputs={},sources=new Map(choices.filter(detailSource).map(row=>[row.id,row]));
 const suffix=base?' · 3단 변형':' · 상세 레이어';
 let name,reference,lastDefault;
 return requestForm(owner,{caption:base?variationLabel:'상세 레이어 분리 생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>{
   const chosen=sources.get(reference?.value);
   if(!chosen||!name?.value.trim())return null;
   const compose=base?regenerateDepthPayload:splitDetailPayload;
   return compose(projectId,chosen,Object.fromEntries(Object.entries(inputs).map(([role,input])=>[role,input.value])),name.value);
  },
  body(form,changed,dialogSignal){
   reference=make('select');reference.required=true;
   const placeholder=make('option',base?'3단 세트 선택':'기준 세트 선택');placeholder.value='';reference.append(placeholder);
   for(const row of sources.values()){
    const option=make('option',(row.id===representative?.id?'대표 · ':'')+row.title);
    option.value=row.id;reference.append(option);
   }
   reference.value=sources.has(source.id)?source.id:'';
   name=make('input');name.maxLength=105;name.required=true;
   const suggested=()=>sources.has(reference.value)?titleWithSuffix(sources.get(reference.value).title,suffix):'';
   name.value=lastDefault=suggested();
   reference.addEventListener('change',()=>{
    const next=suggested();
    if(!name.value||name.value===lastDefault)name.value=next;
    lastDefault=next;changed();
   },{signal:dialogSignal});
   form.append(make('p',base?'원경·통바닥·전체 프랍을 각각 참조해 새 레이어를 만듭니다. 다시 분리하지 않고, 기존 세트는 그대로 둡니다.':'선택한 세트를 참조합니다. 새 결과는 기존 세트를 덮어쓰지 않고 목록에 추가됩니다.','meta'),
    field(base?'참조할 3단 세트':'참조할 기준 세트',reference),field('이름',name));
   const noteRoles=base?fixedLayerRoles.map(role=>[role,roleLabel[role]]):[
    ['far','원경'],['middle-path','중경 길'],['middle-background','중경 자연 배경'],['middle-props','중경 건축물'],['near','근경 길과 자연 배경'],['near-props','근경 건축물']];
   for(const [role,label] of noteRoles){
    const input=make('textarea');input.maxLength=base?650:550;input.rows=3;inputs[role]=input;
    if(!base)input.placeholder=detailedDirections[role]??(role==='far'?'하늘과 나머지 원경에 대한 요청':'근경 길과 자연 배경에 대한 요청');
    const labelNode=field(label+' 요청 사항',input);form.append(labelNode);
   }
   if(base){
    const syncLabels=()=>{
     const whole=isPropSheetSource(sources.get(reference.value));
     for(const [role,label] of noteRoles){
      const slot=whole?groundPropSlots.find(x=>x.role===role)?.label:null;
      inputs[role].parentNode.firstChild.textContent=(slot??label)+' 요청 사항';
     }
    };
    reference.addEventListener('change',syncLabels,{signal:dialogSignal});syncLabels();
   }
   if(!base){
    const input=make('textarea');input.maxLength=500;input.rows=3;inputs['prop-sheet']=input;
    const propField=field('프랍 시트 요청 사항',input);
    const desc=make('p','원경은 하늘·나머지 원경 2장으로 분리합니다. 땅은 원래 파일을 쓰며, 시트는 개별 PNG로 내려받을 수 있습니다.','meta');
    form.append(desc,propField);
    const changeMode=()=>{
     const sheet=isPropSheetSource(sources.get(reference.value));
     propField.hidden=desc.hidden=!sheet;
     for(const [key,el] of Object.entries(inputs))if(key!=='prop-sheet')el.closest('label').hidden=sheet;
    };
    reference.addEventListener('change',changeMode,{signal:dialogSignal});
    changeMode();
   }
  }});
}
const layerPanels=Object.freeze([['image','배경 이미지'],['base','3단 레이어'],['detail','상세 레이어 분리']]);
export function backgroundLayerPanelRows(rows,panel){
 if(panel==='base')return rows.filter(row=>baseDepthAssets(row));
 if(panel==='detail')return rows.filter(row=>!baseDepthAssets(row)&&(row.decomposition||splitSpec(row.depthGroup)));
 return rows;
}
// The left roster is always the set of main backgrounds, not the rows of
// whichever sub-list the user is currently inspecting.
const boundLayer=(target,source)=>{
 const a=target?.reference,b=ownLayerPin(source);
 return a&&b&&a.bundleId===b.bundleId&&a.officialRequestId===b.officialRequestId&&a.sha256===b.sha256;
};
function backgroundLayerRoot(byId,id){
 const seen=new Set();
 let row=byId.get(id);
 while(row&&row.reference&&!seen.has(row.id)){
  seen.add(row.id);
  const next=byId.get(row.reference.bundleId);
  row=boundLayer(row,next)?next:null;
 }
 return row&&!row.depthGroup&&!row.reference?row:null;
}
export function backgroundLayerMainRow(rows,id){
 return backgroundLayerRoot(new Map(rows.map(row=>[row.id,row])),id);
}
export function backgroundLayerFamily(rows,row,panel){
 const bound=boundLayer;
 const byId=new Map(rows.map(candidate=>[candidate.id,candidate]));
 const parent=target=>{const candidate=byId.get(target.reference?.bundleId);return detailSource(candidate)&&bound(target,candidate)?candidate:null;};
 if(panel==='base'){
  let root=row;
  const seen=new Set([root.id]);
  while(root.depthGroup===regenerationGroup){
   const source=parent(root);
   if(!source||seen.has(source.id))break;
   seen.add(source.id);root=source;
  }
  // Follow each exact pin, so historical variations made from a variation
  // still appear in the original's family without joining unrelated scenes.
  const children=new Map();
  for(const candidate of rows){
   if(candidate.depthGroup!==regenerationGroup)continue;
   const source=parent(candidate);
   if(!source)continue;
   if(!children.has(source.id))children.set(source.id,[]);
   children.get(source.id).push(candidate.id);
  }
  const family=new Set([root.id]);
  for(const member of family)for(const child of children.get(member)??[])family.add(child);
  return {source:root,rows:[root,...rows.filter(candidate=>candidate.id!==root.id&&family.has(candidate.id))]};
 }
 const source=detailSource(row)?row:parent(row);
 const root=backgroundLayerRoot(byId,row.id);
 const results=root?backgroundLayerPanelRows(rows,'detail').filter(candidate=>backgroundLayerRoot(byId,candidate.id)?.id===root.id):[];
 return {source:source??null,rows:results};
}
const sectionMap=Object.freeze([
 {id:'far',title:'원경',items:['sky','distant-scenery']},
 {id:'props',title:'프랍',items:['scene-props','left-foreground-props','right-foreground-props']},
 {id:'ground',title:'땅',items:['whole-ground']},
]);
const previewLabels={sky:'하늘','distant-scenery':'산·원경 지형','whole-ground':'땅','scene-props':'주요 프랍','left-foreground-props':'왼쪽 프랍','right-foreground-props':'오른쪽 프랍'};
export function backgroundDetailPreviewGroups(set){
 const files=new Map([...(set.assets??[]),...(set.placementAssets??[])].map(a=>[a.id,a]));
 return sectionMap.map(({id,title,items})=>({id,title,assets:items.map(k=>files.get(k)).filter(Boolean)}));
}
export function replaceBackgroundDetailPayload(projectId,set,scope,notes=''){
 if(!set||set.depthGroup!==detailPropSheetGroup||!set.placementAssets||!['far','props'].includes(scope))return null;
 const requested=new Set(scope==='far'?['sky','distant-scenery']:['prop-sheet']);
 const layers=detailPropSheetSlots.map(({id,role})=>{
  let direction=set.layers?.find(l=>l.id===id)?.direction;
  if(id==='sky'&&scope==='far')direction='산과 능선을 전부 지우고 가려졌던 자리까지 하늘과 구름으로 메웁니다. 하늘·달·구름만 원래 색과 위치를 유지합니다.';
  direction=direction??'해당 레이어의 원래 구도와 채도를 유지합니다.';
  if(requested.has(id)&&normalizedNote(notes))direction+=[...(' / '+normalizedNote(notes))].slice(0,650-[...direction].length).join('');
  return {id,role,direction};
 });
 const payload={schemaVersion:backgroundLayerUpdateSchema,projectId,title:set.title,scene:set.scene,
  targetId:set.id,expectedRevision:set.revision,depthGroup:detailPropSheetGroup,reference:set.reference,replaceSection:scope,layers};
 return validLayerRequest(payload)?payload:null;
}
function openDetailReplace(owner,{projectId,set,group,submit,signal,notice}){
 let input;
 return requestForm(owner,{caption:group.title+' 교체',signal,notice,send:queue(submit,backgroundLayerUpdateType),
  makePayload:()=>replaceBackgroundDetailPayload(projectId,set,group.id,input?.value),
  isValid:validLayerRequest,
  successText:group.title+' 교체 요청을 접수했어요. 새 결과 게시 전에는 기존 배치가 유지됩니다.',
  body(form){input=make('textarea');input.rows=3;input.maxLength=400;
   form.append(make('p',group.title+'만 새로 생성합니다. 교체가 확정되면 이전 '+group.title+' 파일을 정리하고 나머지 레이어는 그대로 유지합니다.','meta'),
    field('추가 요청 사항 (선택)',input));}
 });
}
export async function mountBackgroundLayerWorkspace({items,detail,tools,request,submit,projectId,item,panel,navigate,signal,deleteItem,hostedGeneration=false}){
 panel=layerPanels.some(([id])=>id===panel)?panel:'image';
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 const storageKey='ngs:background-layer-roster:v1:'+projectId, visible=new Map(), mediaSelections=new Map();
 let rows=[],selected=item,preferred=item,ready=false,splitReady=false,replaceReady=false,regenerateReady=false,deleteReady=false,refreshing,draw;
 const listUrl=indexUrl+'?'+new URLSearchParams({projectId});
 const assetUrl=sha=>listUrl+'&'+new URLSearchParams({assetSha256:sha});
 const go=(id,mode=panel)=>navigate({item:id,layerTab:mode});
 const detailDeleteMessage='선택한 세트의 폴더만 삭제합니다. 최초 3단 분리본과 선택하지 않은 결과는 그대로 남습니다.';
 const deletePin=row=>({revision:row.revision,officialRequestId:row.officialRequestId});
 function deleteCandidate(candidate,whole){
  if(!deleteReady||!deleteItem)return null;
  const target=rows.find(row=>row.id===candidate.id);
  if(!target||target.revision!==candidate.expected?.revision||target.officialRequestId!==candidate.expected?.officialRequestId||
    (whole?!backgroundLayerMainRows([target]).length:protectedBaseline(target)))return null;
  const expected=whole?{...candidate.expected,family:candidate.expected.family}:candidate.expected;
  const request={...candidate,expected};
  try{backgroundLayerFolderDeletePayload(request);return request;}catch{return null;}
 }
 const canDelete=whole=>candidate=>Boolean(deleteCandidate(candidate,whole));
 const submitDelete=whole=>async candidate=>{
  const request=deleteCandidate(candidate,whole);
  if(!request)throw Error('BACKGROUND_LAYER_DELETE_TARGET_CHANGED');
  return deleteItem(request);
 };
 const familyPin=owner=>{
  // Derived sets are owned through their recorded parent IDs. A new scene's
  // sceneReference is creative input, not ownership.
  const children=new Map();
  for(const row of rows)if(row.reference?.bundleId){
   const parent=row.reference.bundleId;
   if(!children.has(parent))children.set(parent,[]);
   children.get(parent).push(row);
  }
  const seen=new Set([owner.id]), pending=[owner];
  for(const parent of pending)for(const row of children.get(parent.id)??[]){
   if(seen.has(row.id))continue;
   seen.add(row.id);pending.push(row);
  }
  return pending.slice(1).sort((a,b)=>a.id<b.id?-1:1).map(row=>({id:row.id,...deletePin(row)}));
 };
 const add=action('',()=>{if(ready&&submit)backgroundLayerRequestForm(detail,{projectId,submit,signal,notice,sources:backgroundLayerMainRows(rows)});},signal);
 add.disabled=true;
 const layout=mountCatalogRosterLayout({items,modalOwner:detail,tools,signal,searchId:'background-layer-search',
  searchKey:'ngs.background-layers.search:'+projectId,searchLabel:'배경 레이어 검색',
  create:submit?()=>add:undefined,createLabel:'새 장면 배경 생성',confirmDelete:true,deleteMessage:'선택한 배경의 원본과 소속된 변형·상세 레이어가 함께 삭제됩니다. 별도 배경은 유지됩니다.',
  deleteItem:deleteItem?submitDelete(true):undefined,canDelete:canDelete(true),onChange:()=>{renderRows();remember();},refresh});
 const rowTop=entry=>entry.getBoundingClientRect().top-items.getBoundingClientRect().top+(Number(items.scrollTop)||0);
 function rosterState(){
  const top=Number(items.scrollTop)||0;
  for(const [id,{entry}] of visible){
   const y=rowTop(entry);
   if(y+entry.getBoundingClientRect().height>top)return {anchor:id,offset:top-y,top};
  }
  return {top};
 }
 function remember(){try{globalThis.sessionStorage.setItem(storageKey,JSON.stringify(rosterState()));}catch{}}
 function syncSelection(){for(const [id,{link}] of visible)setCatalogRosterCurrent(link,id===selected);}
 function renderRows(restore){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const available=backgroundLayerMainRows(rows);
  if(rows.length&&!available.some(row=>row.id===selected))
   selected=(backgroundLayerMainRow(rows,selected)??available[0])?.id;
  if(preferred&&!rows.some(row=>row.id===preferred))preferred=selected;
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),available);
  const page=layout.page(matches,selected);
  visible.clear();
  const entries=page.map(row=>{
   const pair=layout.row({id:row.id,title:row.title,current:row.id===selected,
    expected:{...deletePin(row),family:familyPin(row)},href:go(row.id)});
   pair.link.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(selected!==row.id)globalThis.history?.pushState(null,'',go(row.id));
    selected=row.id;preferred=row.id;syncSelection();renderDetail();remember();
   },{signal});
   visible.set(row.id,pair);return pair.entry;
  });
  layout.replace(entries.length?entries:[make('li',words.length?'검색 결과가 없습니다.':'표시할 배경 레이어 세트가 없습니다.','meta')]);
  const anchor=visible.get(restore?.anchor)?.entry;
  items.scrollTop=Math.max(0,anchor?rowTop(anchor)+(Number(restore.offset)||0):Number(restore?.top)||0);
 }
 function figure(owner,row,asset){
  if(!hash(asset?.sha256))return;
  const node=make('figure',null,'prop-surface background-layer-preview'),picture=make('img');
  picture.alt=backgroundLayerFigureLabel(row,asset)+(asset.placement?' · 원본 '+asset.width+'×'+asset.height:'');
  picture.loading='lazy';picture.src=assetUrl(asset.sha256);
  node.append(make('figcaption',picture.alt),picture);owner.append(node);
 }
 function renderDetail(){
  draw?.abort();draw=new AbortController();
  const renderSignal=AbortSignal.any([signal,draw.signal]);
  const row=rows.find(x=>x.id===selected);
  const section=mountCatalogDetailTabs(detail,{pages:layerPanels,active:panel,
   href:mode=>go(row?.id,mode),idPrefix:'background-layer',label:'배경 레이어 상세 영역',signal:renderSignal});
  section.append(notice);
  if(!row){section.append(make('p','왼쪽 목록에서 배경 레이어를 선택하세요.','meta'));return;}
  if(panel==='image'){
   appendBackgroundImageReview({owner:section,set:row,signal:renderSignal,assetUrl});
   return;
  }
  const base=panel==='base',label=base?'3단 레이어':'상세 레이어';
  const detailSeed=rows.find(candidate=>candidate.id===preferred&&backgroundLayerMainRow(rows,candidate.id)?.id===row.id&&detailSource(candidate));
  const family=backgroundLayerFamily(rows,panel==='detail'&&detailSeed?detailSeed:row,panel);
  const {rows:mediaRows,tools:mediaTools,viewer}=mountCatalogMediaSplit(section,{kind:'background-'+panel+'-layers'});
  const entries=family.rows.map(set=>({id:set.id,set,title:set.id===family.source?.id?'기준 '+label+' · '+set.title:set.title}));
  const selectionKey=panel+':'+row.id;
  const last=()=>{try{return globalThis.sessionStorage.getItem(storageKey+':media:'+selectionKey);}catch{return null;}};
  let current=entries.some(entry=>entry.id===preferred)&&preferred!==row.id?preferred:mediaSelections.get(selectionKey)??last()??row.id;
  if(!entries.some(x=>x.id===current))current=entries[0]?.id;
  let preview;
  function renderPreview(){
   preview?.abort();preview=new AbortController();
   const childSignal=AbortSignal.any([renderSignal,preview.signal]),entry=entries.find(x=>x.id===current);
   viewer.replaceChildren();
   if(!entry){viewer.append(make('p','표시할 레이어가 없습니다.','meta'));return;}
   if(base&&protectedBaseline(entry.set))viewer.append(make('p','최초 3단 분리본 · 삭제할 수 없습니다.','meta'));
   else if(base&&entry.id===family.source?.id)viewer.append(make('p','생성 기준','meta'));
   if(base){
    const next=detail.querySelector('#background-layer-tab-detail');
    if(next)next.href=go(entry.id,'detail');
   }
   const plates=baseDepthAssets(entry.set);
   if(entry.set.depthGroup===detailPropSheetGroup){
    const sheet=entry.set.assets.find(x=>x.id==='prop-sheet');
    const groups=make('div',null,'background-detail-layer-groups');
    for(const group of backgroundDetailPreviewGroups(entry.set)){
     const block=make('section',null,'background-detail-layer-group');
     const header=make('header',null,'background-detail-layer-heading');
     header.append(make('h5',group.title));
     if(submit&&group.id!=='ground'&&entry.set.placementAssets&&replaceBackgroundDetailPayload(projectId,entry.set,group.id))
      {
      const replace=action(group.title+' 교체',()=>openDetailReplace(detail,{projectId,set:entry.set,group,submit,signal:childSignal,notice}),childSignal);
      replace.disabled=!replaceReady;if(!replaceReady)replace.title='교체 서비스가 준비되면 사용할 수 있습니다.';header.append(replace);
     }
     block.append(header);
     const grid=make('div',null,'background-detail-layer-grid');
     for(const asset of group.assets){
      const preview=make('figure',null,'background-detail-layer-card');
      const image=make('img');image.src=assetUrl(asset.sha256);image.alt=previewLabels[asset.id];image.loading='lazy';
      preview.append(make('figcaption',image.alt),image);grid.append(preview);
     }
     if(!group.assets.length)grid.append(make('p','표시할 개별 레이어가 없습니다.','meta'));
     block.append(grid);groups.append(block);
    }
    viewer.append(groups);
    if(sheet&&entry.set.placementAssets){
     const placementUrl=listUrl+'&'+new URLSearchParams({placementBundleId:entry.set.id});
     const status=make('p','저장된 배치 메타 확인 중…','meta');status.setAttribute('role','status');
     const stage=make('div',null,'background-placement-stage'),canvas=make('canvas');
     canvas.setAttribute('aria-label','저장된 최종 배경 배치');stage.append(canvas);stage.hidden=true;
     const paint=async result=>{
      if(childSignal.aborted)return;
      if(!result?.placement){stage.hidden=true;status.textContent='저장된 배치가 없습니다. 조립·배치 편집에서 첫 배치를 만들 수 있습니다.';return;}
      try{
       const ready=await drawSavedBackgroundPlacement({canvas,set:{...result.set,placement:result.placement},assetUrl,signal:childSignal});
       if(childSignal.aborted)return;
       stage.hidden=!ready;
       status.textContent=ready?'저장된 배치 · 리비전 '+result.placement.revision:'저장된 배치는 있지만 원본 이미지를 열 수 없습니다.';
      }catch{if(!childSignal.aborted)status.textContent='저장된 배치의 원본 이미지를 열 수 없습니다.';}
     };
     const openSpatial=async editSignal=>{
      const saved=await request(placementUrl,{signal:editSignal});
      editSignal.throwIfAborted();
      if(saved?.set?.id!==entry.set.id||!saved.placement)throw Error('BACKGROUND_PLACEMENT_NOT_CURRENT');
      return openBackgroundSpatialEditor({projectId,request,submit,signal:editSignal,set:{...saved.set,placement:saved.placement},assetUrl,defaults:saved.spatialPlacement?.perspective});
     };
     const open=action('조립 · 배치 편집',async()=>{
      open.disabled=true;
      try{
       const saved=await request(placementUrl,{signal:childSignal});
       childSignal.throwIfAborted();
       if(saved?.set?.id!==entry.set.id)throw Error('BACKGROUND_PLACEMENT_NOT_CURRENT');
       let current=backgroundPlacementPin({...saved.set,placement:saved.placement});
       const enqueue=submit?queue(submit,fileUpdateType):null;
       openBackgroundPlacementDialog({set:{...saved.set,placement:saved.placement},assetUrl,signal:childSignal,open3D:openSpatial,
        save:enqueue?async(content,modalSignal)=>{
         const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:backgroundPlacementRoot,path:saved.set.id,kind:'metadata'},expected:current,content};
         if(!validFileUpdate(payload))throw Error('BACKGROUND_PLACEMENT_INVALID');
         await enqueue(payload);
         return {confirmed:false,waitForPublication:async()=>{
          for(let i=0;i<16&&!modalSignal.aborted;i++){
           const back=await request(placementUrl,{signal:modalSignal});
           if(back.placement?.revision>current.revision){
            if(mapCanonical(back.placement.content)!==mapCanonical(content))throw Error('BACKGROUND_PLACEMENT_REVISION_CONFLICT');
            current=backgroundPlacementPin({...back.set,placement:back.placement});
            void paint(back);return true;
           }
           await new Promise(resolve=>setTimeout(resolve,1000));
          }
          return false;
         }};
        }:undefined});
      }catch{if(!childSignal.aborted)status.textContent='배치 메타를 불러오지 못했습니다.';}
      finally{if(!childSignal.aborted)open.disabled=false;}
     },childSignal);
     const spatial=action('3D 배치 메타',async()=>{
      spatial.disabled=true;
      try{
       await openSpatial(childSignal);
      }catch(e){if(!childSignal.aborted)status.textContent=e.message==='BACKGROUND_PLACEMENT_NOT_CURRENT'?
       '3D 메타를 열려면 먼저 조립 · 배치 편집에서 배치를 저장해 주세요.':'3D 메타를 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.';}
      finally{if(!childSignal.aborted)spatial.disabled=false;}
     },childSignal);
     viewer.append(open,spatial,status,stage);
     void request(placementUrl,{signal:childSignal}).then(paint,()=>{if(!childSignal.aborted)status.textContent='저장된 배치 메타를 확인하지 못했습니다.';});
    }
   }else if(plates&&base){
    appendBackgroundImageReview({owner:viewer,set:entry.set,signal:childSignal,assetUrl,includeOriginal:false});
   }else{
    appendBackgroundLayerComparison({owner:viewer,set:entry.set,signal:childSignal,assetUrl,finalOnly:true});
    for(const asset of (entry.set.assets??[]).slice(1))figure(viewer,entry.set,asset);
   }
  }
  const depthFamily=backgroundLayerFamily(rows,row,'base');
  const allowCreate=submit&&depthFamily.rows.some(detailSource)&&(base?regenerateReady:splitReady);
  const createLabel=base?variationLabel:'상세 레이어 분리 생성';
  const media=mountCatalogRosterLayout({items:mediaRows,tools:mediaTools,modalOwner:detail,signal:renderSignal,
   searchId:'background-layer-'+panel+'-media-search',searchLabel:label+' 검색',refresh,
   confirmDelete:true,deleteMessage:detailDeleteMessage,deleteItem:deleteItem?submitDelete(false):undefined,
   selectionLabels:{heading:'선택한 레이어만 삭제'},canDelete:canDelete(false),
   createLabel,create:allowCreate?()=>action('',()=>{
    const open=base?regenerateDepthForm:splitDetailForm;
    const inspected=depthFamily.rows.find(x=>x.id===current&&detailSource(x));
    const source=base?(inspected??detailSeed??depthFamily.source):detailSeed??depthFamily.source;
    open(detail,{projectId,source,choices:depthFamily.rows,representative:depthFamily.source,submit,signal:renderSignal,notice});
   },renderSignal):undefined,onChange:renderMediaRows});
  function renderMediaRows(){
   const words=media.query.trim().split(/\s+/u).filter(Boolean);
   const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),entries);
   const links=new Map();
   const page=media.page(matches,current).map(entry=>{
    const pair=media.row({id:entry.id,title:entry.title,current:entry.id===current,href:go(row.id),expected:deletePin(entry.set),deleteTitle:entry.set.title});
    pair.link.addEventListener('click',event=>{
     if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
     event.preventDefault();current=entry.id;mediaSelections.set(selectionKey,current);
     try{globalThis.sessionStorage.setItem(storageKey+':media:'+selectionKey,current);}catch{}
     for(const [id,link] of links)setCatalogRosterCurrent(link,id===current);
     renderPreview();
    },{signal:renderSignal});
    links.set(entry.id,pair.link);return pair.entry;
   });
   media.replace(page.length?page:[make('li',words.length?'검색 결과가 없습니다.':'표시할 레이어가 없습니다.','meta')]);
  }
  renderMediaRows();renderPreview();
 }
 async function refresh(){
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   const restore=visible.size?rosterState():saved;
   try{
    const value=await request(listUrl),next=rowsOf(value);
    if(signal.aborted)return;
    if(next===null)throw Error('BACKGROUND_LAYER_LIST_INVALID');
    rows=next;ready=hostedGeneration||value.createEnabled===true;splitReady=hostedGeneration||value.detailSplitEnabled===true;replaceReady=hostedGeneration||value.replaceEnabled===true;regenerateReady=hostedGeneration||value.regenerateEnabled===true;deleteReady=Boolean(deleteItem)&&(hostedGeneration||value.deleteEnabled===true);
    notice.textContent=Number.isSafeInteger(value.unavailableSets)&&value.unavailableSets>0?
     '아직 불러올 수 없는 배경 '+value.unavailableSets+'개를 제외하고 표시합니다.':ready?'':'배경 레이어 목록은 볼 수 있어요. 생성은 제작 서비스 연결 후 열립니다.';
   }catch{
    if(signal.aborted)return;
    ready=hostedGeneration;splitReady=replaceReady=regenerateReady=deleteReady=false;
    notice.textContent='배경 레이어 목록을 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!ready;renderRows(restore);renderDetail();remember();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 let saved;
 try{saved=JSON.parse(globalThis.sessionStorage.getItem(storageKey));}catch{}
 items.addEventListener('scroll',remember,{passive:true,signal});
 globalThis.addEventListener?.('pagehide',remember,{signal});
 globalThis.addEventListener?.('popstate',()=>{
  const q=new URLSearchParams(globalThis.location.search);
  if(q.get('projectId')!==projectId||q.get('catalogArea')!=='background-layers'||(q.get('layerTab')??'image')!==panel)return;
  const next=q.get('item');
  preferred=next;
  selected=(backgroundLayerMainRow(rows,next)??backgroundLayerMainRows(rows)[0])?.id;
  syncSelection();renderDetail();
 },{signal});
 signal.addEventListener('abort',()=>{if(visible.size)remember();draw?.abort();},{once:true});
 renderRows();renderDetail();await refresh();
}
