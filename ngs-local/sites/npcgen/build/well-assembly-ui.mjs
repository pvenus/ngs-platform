import {createAssemblyPlayPreload,retryAssemblyRead,createAssemblyReplayMedia} from './assembly-play-preload.mjs';
import {loadMapBackgroundTracks} from './background-playback.mjs';
import {offeringCueSettled} from './assembly-offering-bowl.mjs';
import {createAssemblySceneState} from './assembly-scene-state.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {fileUpdateType,fileUpdateSchema,assemblyUpdateRoot,validFileUpdate} from './file-update-envelope.mjs';
import {assemblySpriteBox,applyAssemblySpriteBox,exactScale,scaleOf,imageSize,decorationArt,decorationsLoader,renderMapDecorations,paintPropDepth,puzzleZOrder,propImageVariantArt,propPlacementScaleOptions,defaultPropPlacementScale} from './assembly-sprite-layout.mjs';
import {assemblyReachable,bowlStates,validAssemblyState,validPortalConditions} from './assembly-contract.mjs';
import {backgroundQhdWidth,backgroundQhdHeight} from './cinematic-sequence-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
import {validMapState,validPropZOrder,propZMin,propZMax,mapDecorPinKey,validImageScalePercent,mapBackgroundArt} from './map-contract.mjs';
import {wellDemoId,wellDemoTitle,wellAssemblySlots,mountWellPuzzleDemo,spiritDemoId,spiritDemoTitle,mountSpiritManifestation,prepareWellPuzzle} from './well-puzzle-demo.mjs';

const slots=Object.entries(wellAssemblySlots),spiritSlots=[['spirit','영물']],allSlots=[...slots,...spiritSlots];
const usesSpirit=p=>p?.type===spiritDemoId;
const slotsFor=p=>usesSpirit(p)?spiritSlots:slots;
const roleTitle=role=>role==='spirit'?'영물':wellAssemblySlots[role];
const applicable=(p,key)=>usesSpirit(p)=== (key==='spirit');
const stateLabels=['제상의 빈 그릇','들고 있는 빈 그릇','들고 있는 물그릇','제상에 올린 물그릇'];
const suggestions={table:/^ritual-seal-altar-/,bowl:/(?:water-bowl|ritual-seal-ash-catcher-)/,well:/^ritual-seal-well-v/,lid:/^ritual-seal-well-cover-/,spirit:/(?:talisman|bell|lantern|charm|thread|hanji)/};
const el=(tag,value,cls)=>{const n=document.createElement(tag);if(value)n.textContent=value;if(cls)n.className=cls;return n;};
const field=(title,input)=>{const row=el('label',title,'prop-form-field');row.append(input);return row;};
const option=(id,title)=>{const n=el('option',title);n.value=id;return n;};
const control=title=>{const n=el('button',title,'prop-control');n.type='button';return n;};
const safeMedia=url=>typeof url==='string'&&url.startsWith('/api/prop-workspace?');
const viewPoint=p=>['x','y'].every(axis=>Number.isInteger(p?.[axis])&&p[axis]>=10&&p[axis]<=90);
const stateKey='ngs:map-rehearsal:v2:';

const attachmentParent={bowl:'altar',lid:'well'};
const roleParent={table:'altar',well:'well',spirit:'spirit'};
const clamp=(n,min,max)=>Math.min(max,Math.max(min,Math.round(n)));
const offsetOk=p=>['x','y'].every(k=>Number.isInteger(p?.[k])&&Math.abs(p[k])<=12);

const applyErrors={
 FILE_UPDATE_REVISION_CONFLICT:'다른 편집이 먼저 적용됐어요. 조립본을 다시 열고 확인해 주세요.',
 ASSEMBLY_REVISION_CONFLICT:'다른 편집이 먼저 적용됐어요. 조립본을 다시 열고 확인해 주세요.',
 ASSEMBLY_LAYOUT_UNREACHABLE:'최신 맵에서 제상과 우물을 왕복할 수 없어요. 이동 연결을 확인해 주세요.',
 ASSEMBLY_WORKFLOW_UNAVAILABLE:'조립 요청 서비스에 연결되지 않았어요. 배포가 끝난 뒤 다시 시도해 주세요.',
 NGS_REQUEST_QUEUE_UNAVAILABLE:'정식 요청 큐가 잠시 연결되지 않았어요. 초안은 남아 있어요.',
 SPACE_MAP_ASSEMBLY_ACTION_DENIED:'현재 계정에는 조립 수정 권한이 없어요.',
 SPACE_QUEUE_WRITE_NOT_GRANTED:'현재 계정에는 정식 요청을 보낼 권한이 없어요.',
 ASSEMBLY_NOT_FOUND:'조립본을 더 이상 찾을 수 없어요. 목록을 다시 열어 주세요.',
 MAP_NOT_FOUND:'연결한 맵을 찾을 수 없어요. 맵 목록에서 확인해 주세요.',
 NGS_ASSEMBLY_PAYLOAD_INVALID:'프랍 연결이나 배치 값을 다시 확인해 주세요.',
 FRONTEND_SESSION_CONTEXT_CHANGED:'배포 또는 로그인으로 세션이 바뀌었어요. 새로고침한 뒤 변경 적용을 다시 눌러 주세요.',
 LOCAL_SESSION_EXPIRED_OR_REVOKED:'세션이 만료됐어요. 새로고침한 뒤 다시 적용해 주세요.',
 CSRF_INVALID:'세션이 바뀌었어요. 새로고침한 뒤 다시 적용해 주세요.',
};
export function assemblyApplyFailure(code,status){
 if(typeof code==='string'&&Object.hasOwn(applyErrors,code))return applyErrors[code]+' ('+code+')';
 if(status===401||status===419)return '세션을 다시 열어야 해요. 새로고침한 뒤 변경 적용을 다시 눌러 주세요. (HTTP '+status+')';
 if(Number.isInteger(status)&&status>=400&&status<600)return '수정 요청이 접수되지 않았어요. 초안은 남아 있어요. (HTTP '+status+')';
 return '수정 요청의 접수 여부를 확인하지 못했어요. 초안은 남아 있어요.';
}

function mapRehearsalRegions(map,backgrounds){
 const byBackground=new Map(backgrounds.map(x=>[x.backgroundId,x]));
 return map.graph.regions.map(region=>{
  const art=mapBackgroundArt(byBackground.get(region.backgroundId),region.imageSha256);
  if(!art)return {id:region.id,name:region.name,width:backgroundQhdWidth,height:backgroundQhdHeight};
  const {pinned,normal,spiritual}=art;
  const url=entry=>entry?'/api/background-workspace?'+new URLSearchParams({projectId:map.projectId,image:entry.sha256}):undefined;
  const src=url(normal);
  return {id:region.id,name:region.name,width:pinned.width,height:pinned.height,src,pixelSrc:src,spiritSrc:url(spiritual)};
 });
}

// A deleted map is not replaced by archived geometry or another map. Published
// placement region IDs are enough to keep the blank inspector/play space open.
export function blankAssemblyMap(assembly){
 const mapId=assembly?.map?.mapId;
 const regions=[...new Set((assembly?.puzzles??[]).flatMap(p=>Object.values(p.layout??{}).map(point=>point.regionId)))];
 if(!regions.length)regions.push('blank');
 const imageSha256='0'.repeat(64);
 const row={schemaVersion:'ngs.map-metadata.v1',projectId:'binari',mapId,revision:1,updatedAt:0,officialRequestId:mapId,
  graph:{title:'맵 원본 없음',startRegionId:regions[0],regions:regions.map(id=>({
   id,name:id,description:'맵 원본 없음',backgroundId:'background.'+imageSha256,imageSha256,
  })),connections:[]}};
 if(!validMapState(row))throw Error('MAP_INVALID');
 return row;
}
export function dragWellPlacement({role,regionId,clientX,clientY,rect,layout,attachments}){
 if(![clientX,clientY,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0||!regionId||
    clientX<rect.left||clientX>rect.left+rect.width||clientY<rect.top||clientY>rect.top+rect.height)return null;
 const x=(clientX-rect.left)*100/rect.width,y=(clientY-rect.top)*100/rect.height;
 const parent=attachmentParent[role];
 if(parent){
  if(layout[parent].regionId!==regionId||!viewPoint(layout[parent]))return null;
  const point={x:clamp(x-layout[parent].x,-12,12),y:clamp(y-layout[parent].y,-12,12)};
  return {layout,attachments:{...attachments,[role]:point}};
 }
 const base=roleParent[role];
 return base?{layout:{...layout,[base]:{regionId,x:clamp(x,10,90),y:clamp(y,10,90)}},attachments}:null;
}

export function buildWellRehearsal({map,backgrounds,props,layout,attachments,bindings,media,pins,scale,zOrder,portalConditions,imageScales}){
 if(!validMapState(map))throw Error('MAP_INVALID');
 if(!['altar','well'].every(key=>viewPoint(layout[key])&&map.graph.regions.some(x=>x.id===layout[key].regionId)))throw Error('PLACEMENT_INVALID');
 if(attachments&&!['bowl','lid'].every(key=>offsetOk(attachments[key])))throw Error('ATTACHMENT_INVALID');
 const regions=mapRehearsalRegions(map,backgrounds);
 const art={},spiritArt={},artSizes={};
 for(const [role] of slots){
  const row=pins?.[role]??props.find(p=>p.propId===bindings[role]), result=media[role];
  const imageScalePercent=imageScales?imageScales[role]:pins?.[role]?.imageScalePercent;
  if(!row||!result||result.propId!==row.propId||result.source?.revision!==row.revision||result.source?.sha256!==row.sha256)
   throw Error('PROP_ART_MISSING_OR_STALE');
  const variant=propImageVariantArt(decorationArt(result,row),imageScalePercent);
  const {pixel,spirit}=imageScalePercent===undefined?result.media??{}:{pixel:variant?.pixel,spirit:variant?.cinematic};
  if(pixel?.mediaType!=='image/png'||!imageSize(pixel)||!safeMedia(pixel.url))throw Error('PROP_ART_MISSING_OR_STALE');
  art[role]=pixel.url;artSizes[role]={width:pixel.width,height:pixel.height};
  if(spirit?.mediaType==='image/png'&&spirit.width===pixel.width&&spirit.height===pixel.height&&safeMedia(spirit.url))
   spiritArt[role]=spirit.url;
 }
 return {initialRegion:map.graph.startRegionId,regions,connections:map.graph.connections,positions:layout,attachments,scale,zOrder,art,spiritArt,artSizes,graph:map.graph,portalConditions};
}

export function buildSpiritRehearsal(map,backgrounds,point,scale,prop,pin,decorArt,zOrder,imageScalePercent){
 const media=pin?propImageVariantArt(decorationArt(prop,pin),imageScalePercent):null;
 if(!media?.pixel||!media.cinematic||!viewPoint(point)||!map.graph.regions.some(r=>r.id===point.regionId)||!exactScale(scale))
  throw Error('SPIRIT_PLACEMENT_OR_ART_INVALID');
 return {graph:map.graph,regions:mapRehearsalRegions(map,backgrounds),point,scale,media,decorArt,zOrder};
}

export async function mountWellAssembly({items,detail,request,projectId,signal,published,submit,updateEnabled=true,onPlayLoading}){
 const loadDecor=decorationsLoader(request,projectId);
 const api=(resource,query={})=>'/api/'+resource+'-workspace?'+new URLSearchParams({projectId,...query});
 const [{maps},{props},{backgrounds}]=await Promise.all(['map','prop','background'].map(name=>request(api(name))));
 if(signal.aborted)return;
 if(![maps,props,backgrounds].every(Array.isArray))throw Error('ASSEMBLY_CATALOG_UNAVAILABLE');
 if(!published){const roster=el('li');roster.append(el('strong','테스트 조립'),el('p','맵 · 퍼즐 · 프랍 연결','meta'));items.replaceChildren(roster);}
 const card=el('section',null,'prop-surface well-assembly'),head=el('h3',published?.title??'조립·플레이');
 const note=el('p',published?'게시 리비전 '+published.revision+' · 편집 중에는 임시 저장되며 적용을 눌러야 정식 요청이 들어가요.':'게임에 게시하지 않고 현재 브라우저에서 연결과 동작을 시험해요.','meta');
 const draftKey=published?'ngs:assembly-draft:'+published.assemblyId+':'+published.revision:stateKey+projectId;
 const feedback=el('p',null,'meta');feedback.setAttribute('role','status');
 const mapSelect=el('select'),puzzle=el('select');
 puzzle.append(option(wellDemoId,wellDemoTitle),option(spiritDemoId,spiritDemoTitle));
 const inputs=el('div',null,'well-assembly-grid');inputs.append(field('맵',mapSelect));
 const positionInputs={},propInputs={},imageScaleInputs={},offsetInputs={},scaleInputs={},zInputs={},sizeLabels={},retryArt={},latestButtons={},bindingGroups={},positionGroups={},offsetGroups={};
 const placement=el('div',null,'well-assembly-grid');
 const bindingFields=el('div',null,'well-assembly-grid');
 for(const [role,label] of allSlots){
  const pattern=suggestions[role];
  const select=el('select');select.append(option('','프랍 선택'));
  const candidates=props.filter(row=>pattern.test(row.propId));
  const other=props.filter(row=>!pattern.test(row.propId));
  for(const row of [...candidates,...other]){
   const alias=role==='bowl'&&row.propId.startsWith('ritual-seal-ash-catcher-')?' (물그릇 임시 대역)':'';
   select.append(option(row.propId,row.title+alias));
  }
  select.value='';
  propInputs[role]=select;
  const group=el('div',null,'well-assembly-role'),size=el('input'),dimensions=el('small','100% = 원래 픽셀 크기','meta');
  size.type='number';size.min='10';size.max='300';size.step='1';size.value='100';size.required=true;
  size.setAttribute('aria-label',label+' 크기 (%)');scaleInputs[role]=size;sizeLabels[role]=dimensions;
  const reset=control('100%로');reset.addEventListener('click',()=>{size.value='100';size.dispatchEvent(new Event('input',{bubbles:true}));},{signal});
  const scaleLine=el('div',null,'well-assembly-scale');scaleLine.append(field('크기 (%)',size),reset);
  dimensions.setAttribute('aria-live','polite');
  const retry=control('이미지 다시 불러오기');retry.hidden=true;retryArt[role]=retry;
  retry.addEventListener('click',()=>{if(selected)void paintArt(selected,role);},{signal});
  const z=el('input');z.type='number';z.min=String(propZMin);z.max=String(propZMax);z.step='1';z.value=String(puzzleZOrder(null,role));
  z.setAttribute('aria-label',label+' Z Order');zInputs[role]=z;
  const imageScale=el('select');imageScale.disabled=true;imageScale.setAttribute('aria-label',label+' 이미지 배율');
  imageScale.append(option('','배율 확인 중'));imageScaleInputs[role]=imageScale;
  const latest=control('최신 프랍으로 연결');latest.hidden=true;latestButtons[role]=latest;
  latest.addEventListener('click',()=>{
   if(!selected||busy)return;
   delete selected.pinned?.[role];delete selected.imageScales?.[role];
   if(run)stopPlay();remember();refresh();void paintArt(selected,role);
  },{signal});
  group.append(field(label,select),latest,field('이미지 배율',imageScale),scaleLine,field('Z Order',z),dimensions,retry);bindingGroups[role]=group;bindingFields.append(group);
 }
 for(const [key,title] of [['altar','제상 위치 · 그릇 자리 포함'],['well','우물 위치 · 뚜껑 포함'],['spirit','영물 위치']]){
  const group=el('fieldset'),legend=el('legend',title),region=el('select'),coords=el('div',null,'well-assembly-grid');
  const number=()=>{const n=el('input');n.type='number';n.required=true;n.min='10';n.max='90';n.step='1';return n;};
  const x=number(),y=number();group.append(legend,field('구역',region),coords);coords.append(field('가로 위치 (%)',x),field('세로 위치 (%)',y));
  positionInputs[key]={region,x,y};positionGroups[key]=group;placement.append(group);
 }
 for(const [key,title] of [['bowl','물그릇 위치 · 제상 기준'],['lid','뚜껑 위치 · 우물 기준']]){
  const group=el('fieldset'),coords=el('div',null,'well-assembly-grid');
  const number=()=>{const n=el('input');n.type='number';n.required=true;n.min='-12';n.max='12';n.step='1';return n;};
  const x=number(),y=number();group.append(el('legend',title),coords);
  coords.append(field('가로 오프셋 (%)',x),field('세로 오프셋 (%)',y));offsetInputs[key]={x,y};offsetGroups[key]=group;placement.append(group);
 }
 const gates=el('fieldset'),gateList=el('ul',null,'well-assembly-list'),gateEdge=el('select'),gateState=el('select');
 gateState.append(...bowlStates.map((id,i)=>option(id,stateLabels[i])));
 gateState.value='carried-empty';
 const gateSet=control('조건 등록');
 gates.append(el('legend','포털 사용 조건'),el('p','방향별로 지정해요. 조건이 없으면 포털은 항상 사용할 수 있어요.','meta'),
  field('이동 연결',gateEdge),field('물그릇 상태',gateState),gateSet,gateList);
 const ground=el('fieldset'),overview=el('div',null,'well-assembly-board'),boardNotice=el('p','제상·우물은 다른 구역으로도 옮길 수 있어요. 그릇과 뚜껑은 연결된 프랍 근처에서 위치만 조정해요.','meta');
 overview.setAttribute('aria-label','맵 전체 배치');
 const stage=el('section',null,'well-assembly-stage'),play=control('테스트 플레이'),stop=control('테스트 종료'),apply=control('변경 적용'),playMain=control('조립 플레이');stop.hidden=true;
 const actions=el('div',null,'prop-actions');actions.append(play,stop);
 const exitPublished=control('플레이 종료'),restartPublished=control('처음부터');restartPublished.hidden=true;
 const playHeading=()=>{const row=el('header',null,'well-assembly-play-heading');row.append(el('strong',published.title),restartPublished,exitPublished);stage.append(row);};
 if(published){apply.disabled=!submit;playMain.disabled=!published.puzzles.length;}
 const shell=el('div',null,'well-assembly-shell'), boardSide=el('section'), sidebar=el('aside',null,'well-assembly-sidebar');
 const list=el('ul',null,'well-assembly-list'),add=control('퍼즐 추가'),inspector=el('section',null,'well-assembly-inspector');
 const search=el('input',null,'npc-search');search.type='search';search.placeholder='퍼즐 이름 검색';search.maxLength=100;
 const zoom=el('select');zoom.append(option('','전체 구역'));
 const markMode=()=>zoom.value?'상세 배치':'전체 구역';
 const inspectorTitle=el('h4'),fine=el('details'),remove=control('퍼즐 삭제');
 remove.classList.add('prop-animation-delete','well-assembly-remove');
 const removeDialog=el('dialog',null,'prop-workspace-dialog well-assembly-remove-dialog');
 const removeTitle=el('h3','조립에서 퍼즐 삭제'),removeBody=el('p'),cancelRemove=control('취소'),confirmRemove=control('삭제');
 removeTitle.id='well-assembly-remove-'+browserRequestId();removeDialog.setAttribute('aria-labelledby',removeTitle.id);
 confirmRemove.classList.add('prop-animation-delete');
 const removeActions=el('div',null,'prop-actions');removeActions.append(cancelRemove,confirmRemove);
 removeDialog.append(removeTitle,removeBody,removeActions);fine.append(el('summary','좌표 미세 조정'),placement);
 boardSide.append(el('h4','맵 배치'),field('보기 크기',zoom),boardNotice,overview);
  const presetTools=el('div',null,'prop-panel-heading');presetTools.append(el('h4','퍼즐 목록'),add);
 add.textContent='+';add.className='npc-one-stop-trigger';add.setAttribute('aria-label','퍼즐 추가');add.title='퍼즐 추가';
 sidebar.append(presetTools,field('추가할 퍼즐',puzzle),field('검색',search),list,inspector);
 inspector.append(inspectorTitle,bindingFields,fine,gates,ground,actions,remove);inspector.hidden=true;
 shell.append(boardSide,sidebar);
 card.append(head,note,inputs);if(published){const buttons=el('div',null,'prop-actions');buttons.append(apply,playMain);card.append(buttons);}
 card.append(shell,feedback,stage,removeDialog);detail.replaceChildren(card);
 let drafts,previous;try{drafts=JSON.parse(sessionStorage.getItem(draftKey)??'null');previous=JSON.parse(sessionStorage.getItem('ngs:well-rehearsal:v1:'+projectId)??'null');}catch{}
 if(!drafts||typeof drafts!=='object'||Array.isArray(drafts))drafts={};
 let boundStory=null,map,mapMissing=false,run,generation=0,busy=false,instances=[],selected=null,removing=null;
 const replayMedia=createAssemblyReplayMedia();
 const overlays=new Map(),pins=new Map(),spriteViews=new Map(),artCache=new Map();let dragging=null;
 const lastMap=(()=>{try{return sessionStorage.getItem(stateKey+projectId+':active');}catch{return null;}})();
 mapSelect.append(option('','맵 선택'),...maps.filter(x=>!x.layoutMode).map(x=>option(x.mapId,x.title)));
 if(published&&!maps.some(x=>x.mapId===published.map.mapId))mapSelect.append(option(published.map.mapId,'기존 게시 맵'));
 mapSelect.value=published?.map.mapId??(maps.some(x=>x.mapId===lastMap)?lastMap:maps[0]?.mapId??'');mapSelect.disabled=Boolean(published);
 const layout=()=>Object.fromEntries(Object.entries(positionInputs).filter(([k])=>applicable(selected,k)).map(([key,v])=>[key,{regionId:v.region.value,x:Number(v.x.value),y:Number(v.y.value)}]));
 const attachments=()=>Object.fromEntries(Object.entries(offsetInputs).filter(()=>!usesSpirit(selected)).map(([key,v])=>[key,{x:Number(v.x.value),y:Number(v.y.value)}]));
 const scale=()=>Object.fromEntries(Object.entries(scaleInputs).filter(([k])=>applicable(selected,k)).map(([key,v])=>[key,Number(v.value)]));
 const bindings=()=>Object.fromEntries(Object.entries(propInputs).filter(([k])=>applicable(selected,k)).map(([key,v])=>[key,v.value]));
 const setStatus=s=>{feedback.textContent=s;};
 async function latestMap(id){
  let next;
  try{({map:next}=await request(api('map',{item:id})));mapMissing=false;}
  catch(error){
   if(published?.map.mapId===id&&error?.status===404){mapMissing=true;return blankAssemblyMap(published);}
   throw error;
  }
  if(!validMapState(next)||next.mapId!==id)throw Error('MAP_INVALID');
  return next;
 }
 async function playInputs(id,loadMedia){
  const read=async(stage,load)=>{
   try{return await retryAssemblyRead(load,{signal});}
   catch(error){throw Object.assign(Error('ASSEMBLY_INPUT_UNAVAILABLE',{cause:error}),{stage,status:error?.status});}
  };
  const [latest,{backgrounds:art},entries]=await Promise.all([
   read('맵',()=>latestMap(id)),read('배경 목록',()=>request(api('background'))),loadMedia,
  ]);
  if(!Array.isArray(art))throw Error('MAP_ART_MISSING');
  return {latest,art,media:Object.fromEntries(entries),decorArt:await loadDecor.load(latest.graph.decorations??[])};
 }

 function remember(){
  if(!map)return;
  drafts[map.mapId]=instances;
  try{
   sessionStorage.setItem(draftKey,JSON.stringify(drafts));
   sessionStorage.setItem(stateKey+projectId+':active',map.mapId);
  }catch{}
 }
 function snapshotSelected(){
  if(!selected)return;
  const next=layout(),offsets=attachments();
  if(Object.values(next).every(viewPoint))selected.layout=next;
  if(Object.values(offsets).every(offsetOk))selected.attachments=offsets;
  const values=bindings();
  for(const [role,id] of Object.entries(values))if(selected.bindings[role]!==id){
   if(selected.pinned?.[role]?.propId!==id)delete selected.pinned?.[role];
   delete selected.imageScales?.[role];
  }
  selected.bindings=values;
  const sizes=scale();if(Object.values(sizes).every(exactScale))selected.scale=sizes;
 }
 function newPreset(){
  const regions=map.graph.regions,shift=(instances.length%5)*5;
  if(puzzle.value===spiritDemoId)return {id:browserRequestId(),type:spiritDemoId,layout:{spirit:{regionId:map.graph.startRegionId,x:55+shift,y:65}},attachments:{},bindings:{spirit:''}};
  return {id:browserRequestId(),type:wellDemoId,
   layout:{altar:{regionId:regions.find(x=>x.id==='zone-2')?.id??regions[0].id,x:43+shift,y:70},
           well:{regionId:regions.find(x=>x.id==='zone-4')?.id??regions.at(-1).id,x:53+shift,y:70}},
   attachments:{bowl:{x:5,y:-10},lid:{x:5,y:-10}},bindings:Object.fromEntries(slots.map(([key])=>[key,'']))};
 }
 function presetName(preset){return (usesSpirit(preset)?spiritDemoTitle:wellDemoTitle)+' '+(instances.indexOf(preset)+1);}
 function showList(){
  const term=search.value.trim().normalize('NFC').toLocaleLowerCase();
  list.replaceChildren(...instances.filter(p=>presetName(p).normalize('NFC').toLocaleLowerCase().includes(term)).map(preset=>{
   const li=el('li'),label=control(presetName(preset)),count=Object.values(preset.bindings).filter(Boolean).length;
   label.dataset.preset=preset.id;label.setAttribute('aria-pressed',String(selected===preset&&!inspector.hidden));
   label.classList.add('request-item','npc-roster-entry');li.append(label,el('small',count+'/'+slotsFor(preset).length+' 연결','meta'));return li;
  }));
  if(term&&!list.children.length)list.append(el('li','검색 결과가 없습니다.','meta'));
 }
 search.addEventListener('input',showList,{signal});
 const gateLabel=edge=>edge?
  (map.graph.regions.find(r=>r.id===edge.from)?.name??edge.from)+' → '+(map.graph.regions.find(r=>r.id===edge.to)?.name??edge.to):'삭제된 이동 연결';
 function renderGates(){
  const edges=map?.graph.connections??[],prior=gateEdge.value;
  gateEdge.replaceChildren(option('','이동 연결 선택'),...edges.map(edge=>option(edge.id,gateLabel(edge)+' · '+edge.label)));
  if(edges.some(edge=>edge.id===prior))gateEdge.value=prior;
  const choices=selected?.portalConditions??[];
  const change=()=>{const current=choices.find(row=>row.portalId===gateEdge.value);
   if(current)gateState.value=current.requiredState;
   gateSet.textContent=current?'조건 수정':'조건 등록';
   gateSet.disabled=busy||!selected||!gateEdge.value||!current&&choices.length>=16;
  };
  gateEdge.onchange=change;change();
  gateList.replaceChildren(...choices.map(row=>{
   const li=el('li'),remove=control('조건 삭제'),edit=control(gateLabel(edges.find(e=>e.id===row.portalId)));
   li.append(edit,el('small',stateLabels[bowlStates.indexOf(row.requiredState)],'meta'),remove);
   edit.disabled=!edges.some(e=>e.id===row.portalId);remove.disabled=busy;
   edit.addEventListener('click',()=>{gateEdge.value=row.portalId;change();gateState.focus();},{signal});
   remove.addEventListener('click',()=>{
    if(!selected||busy)return;
    selected.portalConditions=(selected.portalConditions??[]).filter(c=>c.portalId!==row.portalId);
    stopPlay();remember();renderGates();
   },{signal});return li;
  }));
 }
 gateSet.addEventListener('click',()=>{
  if(!selected||busy||!map.graph.connections.some(e=>e.id===gateEdge.value))return;
  const entry={portalId:gateEdge.value,propRole:'bowl',requiredState:gateState.value};
  const next=[...(selected.portalConditions??[]).filter(row=>row.portalId!==entry.portalId),entry];
  if(!validPortalConditions(next))return;
  selected.portalConditions=next;stopPlay();remember();renderGates();
 },{signal});
 const newGroundId=prefix=>prefix+'-'+browserRequestId().replace(/[^a-z0-9-]/g,'').slice(-24);
 function renderGround(){
  ground.replaceChildren(el('legend','물 뿌리기 · 발자국 조사 · 고인물'));
  const owner=selected;ground.hidden=!owner||usesSpirit(owner);if(ground.hidden)return;
  const save=()=>{if(run)stopPlay();remember();refresh();};
  const safePoint=()=>({regionId:owner.layout.altar.regionId,x:50,y:68});
  const entry=(title,row)=>{
   const box=el('div',null,'well-assembly-grid'),prop=el('select'),zone=el('select');
   prop.append(option('','게시 프랍 선택'),...props.map(x=>option(x.propId,x.title)));
   prop.value=row.binding?.propId??'';
   zone.append(...map.graph.regions.map(r=>option(r.id,r.name)));zone.value=row.layout.regionId;
   prop.addEventListener('change',()=>{const current=props.find(p=>p.propId===prop.value);row.binding=current?{propId:current.propId,revision:current.revision,sha256:current.sha256}:null;save();},{signal});
   zone.addEventListener('change',()=>{row.layout.regionId=zone.value;save();},{signal});
   box.append(el('strong',title),field('프랍',prop),field('구역',zone));
   for(const [key,label] of [['x','가로 (%)'],['y','세로 (%)']]){
    const n=el('input');n.type='number';n.min='10';n.max='90';n.step='1';n.value=String(row.layout[key]);
    n.addEventListener('change',()=>{if(Number.isInteger(n.valueAsNumber)&&n.valueAsNumber>=10&&n.valueAsNumber<=90)row.layout[key]=n.valueAsNumber;else n.value=String(row.layout[key]);save();},{signal});
    box.append(field(label,n));
   }
   return box;
  };
  const chooseCue=(title,id)=>{
   const cue=el('select'),bind=boundStory?.bindings.cinematics??[];
   const existing=published?.storyFlow?.triggers.find(t=>t.id===id);
   cue.append(option('','시네마틱 장면 선택'),...boundStory?.script.beats.filter(b=>bind.some(x=>x.beatId===b.id)).map(b=>option(b.id,b.direction.slice(0,55)))??[]);
   cue.value=owner.groundCues?.[id]??existing?.fromBeatId??'';
   cue.addEventListener('change',()=>{owner.groundCues??={};owner.groundCues[id]=cue.value;save();},{signal});
   return field(title,cue);
  };
  if(!owner.sprinkle){
   const add=control('물 뿌리기 프랍 추가');add.addEventListener('click',()=>{owner.sprinkle={id:newGroundId('sprinkle'),layout:safePoint(),binding:null};save();renderGround();},{signal});
   ground.append(add);return;
  }
  const sourceCues=published?.storyFlow?.triggers??[];
  const afterSprinkle=owner.trail?.afterTriggerId??sourceCues.find(t=>t.kind==='puzzle.completed'&&t.targetId===owner.sprinkle.id)?.id??'after-'+owner.sprinkle.id;
  const before=el('select');
  const offeringCues=sourceCues.filter(t=>t.kind==='puzzle.completed'&&t.targetId===owner.id);
  before.append(option('','제상에 올리기 전'),...offeringCues.map(t=>option(t.id,'제상에 올린 뒤 · '+t.id)));
  before.value=owner.sprinkle.afterOfferingTriggerId??'';
  before.addEventListener('change',()=>{
   if(before.value)owner.sprinkle.afterOfferingTriggerId=before.value;else delete owner.sprinkle.afterOfferingTriggerId;
   save();
  },{signal});
  const remove=control('물 뿌리기 제거');remove.disabled=Boolean(owner.trail);
  remove.addEventListener('click',()=>{delete owner.sprinkle;save();renderGround();},{signal});
  ground.append(entry('물을 뿌릴 바닥 프랍',owner.sprinkle),field('물그릇 다시 들기 조건',before),chooseCue('물 뿌리기 뒤 시네마틱',afterSprinkle),remove);
  if(!owner.trail){
   const add=control('발자국 흐름 추가');add.addEventListener('click',()=>{owner.trail={afterTriggerId:afterSprinkle,points:[0,1].map(()=>({id:newGroundId('trace'),layout:safePoint(),binding:null}))};save();renderGround();},{signal});ground.append(add);return;
  }
  for(const [i,row] of owner.trail.points.entries()){
   const box=entry(i===owner.trail.points.length-1?'마지막 영적 흔적 (전투 종료 연결)':'발자국 '+(i+1),row);
   const up=control('앞으로'),down=control('뒤로'),remove=control('흔적 제거');up.disabled=i===0;down.disabled=i===owner.trail.points.length-1;remove.disabled=owner.trail.points.length<=2;
   const move=d=>{const a=owner.trail.points;[a[i],a[i+d]]=[a[i+d],a[i]];save();renderGround();};
   up.addEventListener('click',()=>move(-1),{signal});down.addEventListener('click',()=>move(1),{signal});
   remove.addEventListener('click',()=>{owner.trail.points.splice(i,1);save();renderGround();},{signal});
   box.append(up,down,remove);ground.append(box);
  }
  const addTrace=control('흔적 한 개 추가'),removeTrail=control('발자국 흐름 제거'),addEnding=control('대문 고인물 프랍 추가');
  addTrace.disabled=owner.trail.points.length>=8;
  addTrace.addEventListener('click',()=>{owner.trail.points.push({id:newGroundId('trace'),layout:safePoint(),binding:null});save();renderGround();},{signal});
  removeTrail.addEventListener('click',()=>{delete owner.trail;save();renderGround();},{signal});
  ground.append(addTrace,removeTrail);
  const strike=owner.trail.epilogue?.afterTriggerId??'after-'+owner.trail.points.at(-1).id;
  ground.append(chooseCue('마지막 흔적 조사 후 실패 시네마틱',strike));
  if(!owner.trail.epilogue){addEnding.addEventListener('click',()=>{owner.trail.epilogue={id:newGroundId('puddle'),afterTriggerId:strike,layout:{regionId:map.graph.startRegionId,x:48,y:73},binding:null};save();renderGround();},{signal});ground.append(addEnding);}
  else{
   const remove=control('고인물 제거');remove.addEventListener('click',()=>{delete owner.trail.epilogue;save();renderGround();},{signal});
   ground.append(entry('대문 앞 고인물',owner.trail.epilogue),chooseCue('고인물 조사 후 최종 시네마틱','after-'+owner.trail.epilogue.id),remove);
  }
 }
 function mergeGroundFlow(){
  if(!published?.storyFlow||!boundStory||boundStory.revision!==published.storyFlow.storyRevision)return null;
  const flow=structuredClone(published.storyFlow),lookup=new Map(boundStory.script.beats.map((b,i)=>[b.id,i]));
  let changed=false;
  for(const p of instances){
   if(!p.sprinkle)continue;
   const end=p.trail?.epilogue,last=p.trail?.points.at(-1);
   const rows=[[p.trail?.afterTriggerId??flow.triggers.find(t=>t.kind==='puzzle.completed'&&t.targetId===p.sprinkle.id)?.id??'after-'+p.sprinkle.id,p.sprinkle.id],
    ...(last?[[end?.afterTriggerId??'after-'+last.id,last.id]]:[]),...(end?[['after-'+end.id,end.id]]:[])];
   for(const [id,targetId] of rows){
    const beat=p.groundCues?.[id];if(!beat)continue;
    const next={id,kind:'puzzle.completed',targetId,fromBeatId:beat,toBeatId:beat,lockControls:true};
    const ix=flow.triggers.findIndex(t=>t.id===id);
    if(ix<0)flow.triggers.push(next);else flow.triggers[ix]={...flow.triggers[ix],...next};
    changed=true;
   }
  }
  if(!changed)return null;
  flow.triggers.sort((a,b)=>lookup.get(a.fromBeatId)-lookup.get(b.fromBeatId));return flow;
 }
 function selectPreset(preset,focusRole){
  if(!preset)return;
  if(selected!==preset){stopPlay();selected=preset;}
  inspector.hidden=false;inspectorTitle.textContent=presetName(preset)+' 수정';
  for(const [key,entry] of Object.entries(positionInputs)){
   positionGroups[key].hidden=!applicable(preset,key);if(positionGroups[key].hidden)continue;
   const point=preset.layout[key];entry.region.value=point.regionId;entry.x.value=point.x;entry.y.value=point.y;
  }
  for(const [key,entry] of Object.entries(offsetInputs)){
   offsetGroups[key].hidden=usesSpirit(preset);if(usesSpirit(preset))continue;
   entry.x.value=preset.attachments[key].x;entry.y.value=preset.attachments[key].y;
  }
  for(const [key,entry] of Object.entries(propInputs)){
   bindingGroups[key].hidden=!applicable(preset,key);if(bindingGroups[key].hidden)continue;
   const id=preset.bindings[key]??'';
   if(id&&!Array.from(entry.options).some(o=>o.value===id))entry.append(option(id,id+' (게시본 참조)'));
   entry.value=id;scaleInputs[key].value=scaleOf(preset.scale,key);zInputs[key].value=puzzleZOrder(preset.zOrder,key);
  }
  gates.hidden=usesSpirit(preset);renderGround();
  for(const [role] of slotsFor(preset)){showDimensions(preset,role);setImageScaleOptions(preset,role,spriteViews.get(preset.id+':'+role)?.sourceArt);}
  for(const pin of pins.values())pin.classList.toggle('active',pin.dataset.instance===preset.id);
  showList();if(!usesSpirit(preset))renderGates();refresh();if(focusRole)propInputs[focusRole].focus({preventScroll:true});
 }
 list.addEventListener('click',e=>{
  const id=e.target.closest('[data-preset]')?.dataset.preset;
  if(id)selectPreset(instances.find(x=>x.id===id));
 },{signal});
 add.addEventListener('click',()=>{
  if(!map||busy)return;
  if(instances.length>=16){setStatus('한 맵에는 테스트 퍼즐을 최대 16개까지 추가할 수 있어요.');return;}
  const preset=newPreset();instances.push(preset);renderPins();showList();remember();
  setStatus('빈 퍼즐을 추가했어요. 목록이나 맵의 프랍 자리를 눌러 수정하세요.');
 },{signal});
 remove.addEventListener('click',()=>{
  if(busy||!map||!selected||removeDialog.open)return;
  removing={mapId:map.mapId,preset:selected};
  removeBody.textContent='‘'+presetName(selected)+'’의 배치와 프랍 연결만 지워요. 원본 맵과 프랍은 그대로예요.';
  removeDialog.showModal();cancelRemove.focus();
 },{signal});
 cancelRemove.addEventListener('click',()=>removeDialog.close(),{signal});
 removeDialog.addEventListener('close',()=>{
  if(removing&&selected===removing.preset&&!inspector.hidden)remove.focus();
  removing=null;
 },{signal});
 confirmRemove.addEventListener('click',()=>{
  const target=removing;
  if(!target||busy||target.mapId!==map?.mapId||target.preset!==selected||!instances.includes(target.preset))return;
  const name=presetName(target.preset);
  stopPlay();cancelDrag();
  instances=instances.filter(preset=>preset!==target.preset);
  selected=null;removing=null;inspector.hidden=true;removeDialog.close();
  renderPins();showList();remember();refresh();add.focus();
  setStatus('‘'+name+'’의 조립 배치를 삭제했어요.');
 },{signal});
 function ready(){return map&&selected&&Object.values(bindings()).every(Boolean)&&Object.values(layout()).every(viewPoint)&&Object.values(attachments()).every(offsetOk)&&Object.values(scale()).every(exactScale);}
 function refresh(){play.disabled=Boolean(busy||!ready());add.disabled=busy||!map;remove.disabled=busy||!selected;
  apply.disabled=busy||!submit||!updateEnabled||!map||mapMissing;
  playMain.disabled=busy||!map||!published?.puzzles.length;
 }
 function stopPlay(){run?.abort();run=null;stop.hidden=true;restartPublished.hidden=true;card.classList.remove('well-assembly-playing');delete stage.dataset.combatPhase;delete stage.dataset.stageComplete;stage.replaceChildren();}
 function movePin(preset,role){
  const pin=pins.get(preset.id+':'+role);
  if(!pin)return;
  const parent=attachmentParent[role],point=preset.layout[parent??roleParent[role]],delta=parent?preset.attachments[role]:{x:0,y:0};
  if(!viewPoint(point)||!offsetOk(delta))return;
  const layer=overlays.get(point.regionId);
  const view=spriteViews.get(preset.id+':'+role);
  if(!layer){pin.remove();view?.img.remove();return;}
  if(view&&view.img.parentNode!==layer)layer.append(view.img);
  if(pin.parentNode!==layer)layer.append(pin);
  pin.style.left=(point.x+delta.x)+'%';pin.style.top=(point.y+delta.y)+'%';
  if(view){
   paintPropDepth(view.img,puzzleZOrder(preset.zOrder,role),role==='spirit'?'spirit':'puzzle');
   applyAssemblySpriteBox(view.img,assemblySpriteBox({role,layout:preset.layout,attachments:preset.attachments,
    scale:preset.scale,asset:view.asset,region:layer.assemblyRegion}));
  }
 }
 function showDimensions(preset,role){
  if(selected!==preset)return;
  const view=spriteViews.get(preset.id+':'+role),asset=view?.asset,pct=scaleOf(preset.scale,role);
  retryArt[role].hidden=view?.state!=='error';
  sizeLabels[role].textContent=view?.state==='loading'?'이미지 불러오는 중…':view?.state==='error'?view.message:asset?
   '원래 '+asset.width+' × '+asset.height+' px · 배치 '+Math.round(asset.width*pct/100)+' × '+Math.round(asset.height*pct/100)+' px':
   '100% = 원래 픽셀 크기';
 }
 async function pinnedRead(pin){
  const matches=out=>out.prop?.propId===pin.propId&&out.prop?.source?.revision===pin.revision&&out.prop?.source?.sha256===pin.sha256;
  let out=await request(api('prop',{propId:pin.propId}));
  if(!matches(out))out=await request(api('prop',{propId:pin.propId,revision:pin.revision,sha256:pin.sha256}));
  if(!matches(out))throw Error('ASSEMBLY_PROP_PIN_INACTIVE');
  return out;
 }
 async function groundArt(row){
  const sizes={'spirit-trace':[150,90],footprint:[112,68],'door-omen':[184,158],'gate-puddle':[218,96]};
  if(Object.hasOwn(sizes,row.visual)){
   const [width,height]=sizes[row.visual];return {...row,media:{size:{width,height}}};
  }
  const {prop}=await pinnedRead(row.binding),media=prop.media;
  const pixel=media?.pixel,spirit=media?.spirit;
  if(pixel?.mediaType!=='image/png'||!imageSize(pixel)||!safeMedia(pixel.url))throw Error('ASSEMBLY_PROP_PIN_INACTIVE');
  return {...row,media:{pixel:pixel.url,spirit:spirit?.mediaType==='image/png'&&safeMedia(spirit.url)?spirit.url:pixel.url,
   size:{width:pixel.width,height:pixel.height}}};
 }
 async function attachGroundRehearsal(config,puzzle){
  if(puzzle?.sprinkle)config.sprinkle=await groundArt(puzzle.sprinkle);
  if(puzzle?.trail)config.trail={...puzzle.trail,points:await Promise.all(puzzle.trail.points.map(groundArt)),
   ...(puzzle.trail.epilogue?{epilogue:await groundArt(puzzle.trail.epilogue)}:{})};
 }
 function loadProp(preset,role,id){const pin=preset?.pinned?.[role];return published&&pin?.propId===id?pinnedRead(pin):request(api('prop',{propId:id}));}
 function setImageScaleOptions(preset,role,art){
  if(selected!==preset)return;
  const input=imageScaleInputs[role],chosen=preset.imageScales?.[role],pin=preset.pinned?.[role];
  const latest=props.find(p=>p.propId===pin?.propId);
  latestButtons[role].hidden=!latest||(pin.revision===latest.revision&&pin.sha256===latest.sha256);
  const options=propPlacementScaleOptions(art,role==='spirit'?'both':'pixel');
  let value=chosen;
  if(chosen===undefined&&options.length){
   value=defaultPropPlacementScale(art,options);
   preset.imageScales={...preset.imageScales,[role]:value};
  }
  input.replaceChildren(...options.map(percent=>option(String(percent),percent+'%')));
  if(validImageScalePercent(value)&&!options.includes(value))input.append(option(String(value),value+'% (읽을 수 없음)'));
  if(!options.length&&value===undefined)input.append(option('',art?'배율 미등록 · 기존 프랍':'배율 확인 중'));
  input.value=validImageScalePercent(value)?String(value):'';
  input.disabled=!preset.bindings[role]||options.length<2;
 }
 async function paintArt(preset,role){
  const key=preset.id+':'+role,pin=pins.get(key),id=preset.bindings[role];
  if(!pin)return;
  pin.classList.toggle('unbound',!id);
  const view=spriteViews.get(key),img=view.img,token=Symbol();
  const current=()=>!signal.aborted&&spriteViews.get(key)===view&&view.token===token&&preset.bindings[role]===id;
  view.token=token;view.asset=null;view.sourceArt=null;view.state=id?'loading':'empty';setImageScaleOptions(preset,role,null);
  img.hidden=true;img.removeAttribute('src');showDimensions(preset,role);
  if(!id)return;
  const row=preset.pinned?.[role]??props.find(p=>p.propId===id);
  const requestKey=row?id+':'+row.revision+':'+row.sha256:null;
  let job;
  try{
   if(!row)throw Error('ASSEMBLY_PROP_PIN_INACTIVE');
   job=artCache.get(requestKey);
   if(!job){
    job=loadProp(preset,role,id).then(({prop})=>{
     if(prop?.propId!==id||prop.source?.revision!==row.revision||prop.source?.sha256!==row.sha256)
      throw Error('ASSEMBLY_PROP_PIN_INACTIVE');
     return decorationArt(prop,row);
    });
    artCache.set(requestKey,job);
   }
   const sourceArt=await job;
   if(!current())return;
   view.sourceArt=sourceArt;setImageScaleOptions(preset,role,sourceArt);
   const media=propImageVariantArt(sourceArt,preset.imageScales?.[role]);
   const src=role==='spirit'?(media?.pixel?media?.cinematic:null):media?.pixel;
   if(!src||!safeMedia(src.url))throw Error('PROP_ART_MISSING_OR_STALE');
   img.src=src.url;
   // A valid manifest does not prove that the actual PNG loaded.
   await img.decode();
   if(!current())return;
   view.asset=src;view.state='ready';movePin(preset,role);showDimensions(preset,role);
  }catch(err){
   if(!current())return;
   if(job&&artCache.get(requestKey)===job)artCache.delete(requestKey);
   img.removeAttribute('src');view.state='error';
   view.message=err.message==='ASSEMBLY_PROP_PIN_INACTIVE'
    ?'연결한 프랍 버전을 읽을 수 없어요. 새로고침 후 현재 프랍을 다시 선택해 주세요.'
    :'프랍 이미지를 읽지 못했어요. 다시 불러오거나 다른 프랍을 선택해 주세요.';
   showDimensions(preset,role);
  }
 }
 function renderBoard(){
  cancelDrag();
  overlays.clear();pins.clear();overview.replaceChildren();
  if(!map)return;
  overview.classList.toggle('zoomed',Boolean(zoom.value));
  for(const region of mapRehearsalRegions(map,backgrounds).filter(r=>!zoom.value||r.id===zoom.value)){
   const tile=el('section',null,'well-assembly-region');
   const image=el('img',null,'well-assembly-map-art'),layer=el('div',null,'well-assembly-layer prop-depth-scene');
   if(region.src)image.src=region.src;else image.hidden=true;
   image.addEventListener('error',()=>{image.hidden=true;},{once:true});
   image.alt='';image.draggable=false;image.loading='lazy';
   layer.style.aspectRatio=String(region.width/region.height);layer.dataset.regionId=region.id;layer.assemblyRegion=region;
   const caption=el('header',null,'well-assembly-region-heading'),zoomButton=control(zoom.value?'전체 보기':'크게 보기');
   zoomButton.setAttribute('aria-label',zoom.value?'전체 구역 보기':region.name+' 크게 보기');
   zoomButton.addEventListener('click',()=>{zoom.value=zoom.value?'':region.id;renderBoard();zoom.focus({preventScroll:true});},{once:true});
   caption.append(el('h5',region.name),zoomButton);
   const decorations=el('div',null,'map-decoration-layer'),placed=map.graph.decorations??[];
   layer.append(image,decorations);tile.append(caption,layer);overview.append(tile);overlays.set(region.id,layer);
   if(placed.length)void loadDecor.load(placed).then(cache=>{
    if(!signal.aborted&&overlays.get(region.id)===layer)renderMapDecorations(decorations,placed,cache,region,false,mapDecorPinKey);
   });
  }
  renderPins();
 }
 function renderPins(){
  for(const pin of pins.values())pin.remove();pins.clear();for(const view of spriteViews.values())view.img.remove();spriteViews.clear();
  for(const preset of instances)for(const [role,title] of slotsFor(preset)){
   const pin=control('');pin.className='well-assembly-pin';pin.dataset.role=role;pin.dataset.instance=preset.id;
   pin.classList.toggle('active',selected===preset);pin.classList.toggle('unbound',!preset.bindings[role]);
   pin.setAttribute('aria-label',presetName(preset)+' · '+title+' 위치 조정');pin.title=pin.getAttribute('aria-label');
   const img=el('img',null,'well-assembly-sprite');img.dataset.role=role;img.dataset.instance=preset.id;img.hidden=true;img.alt='';img.draggable=false;
   const tag=el('span',(instances.indexOf(preset)+1)+' '+title);
   pin.append(tag);pins.set(preset.id+':'+role,pin);spriteViews.set(preset.id+':'+role,{img,asset:null});movePin(preset,role);void paintArt(preset,role);
  }
 }
 function hit(e){
  const layer=document.elementFromPoint(e.clientX,e.clientY)?.closest('.well-assembly-layer');
  return layer&&overview.contains(layer)?layer:null;
 }
 function setGhost(e){
  dragging.ghost.style.left=e.clientX+'px';dragging.ghost.style.top=e.clientY+'px';
  const layer=hit(e);overview.querySelector('.drop-target')?.classList.remove('drop-target');
  const parent=attachmentParent[dragging.role];
  if(layer&&(!parent||dragging.preset.layout[parent].regionId===layer.dataset.regionId))layer.classList.add('drop-target');
 }
 function cancelDrag(){
  if(!dragging)return;
  const d=dragging;dragging=null;
  d.ghost.remove();overview.querySelector('.drop-target')?.classList.remove('drop-target');
  if(overview.hasPointerCapture(d.id))overview.releasePointerCapture(d.id);
 }
 overview.addEventListener('pointerdown',e=>{
  const pin=e.target.closest('.well-assembly-pin');
  if(!pin||!e.isPrimary||e.button!==0||dragging)return;
  const preset=instances.find(x=>x.id===pin.dataset.instance);if(!preset)return;
  e.preventDefault();pin.focus();
  const ghost=el('span',roleTitle(pin.dataset.role),'well-assembly-ghost');
  overview.append(ghost);dragging={id:e.pointerId,role:pin.dataset.role,preset,ghost,x:e.clientX,y:e.clientY};
  overview.setPointerCapture(e.pointerId);setGhost(e);
 },{signal});
 overview.addEventListener('pointermove',e=>{if(dragging?.id===e.pointerId)setGhost(e);},{signal});
 overview.addEventListener('pointerup',e=>{
  if(dragging?.id!==e.pointerId)return;
  const {role,preset,x,y}=dragging,target=hit(e),click=Math.hypot(e.clientX-x,e.clientY-y)<5;
  const result=!click&&target&&dragWellPlacement({role,regionId:target.dataset.regionId,clientX:e.clientX,clientY:e.clientY,rect:target.getBoundingClientRect(),layout:preset.layout,attachments:preset.attachments});
  cancelDrag();
  if(click){selectPreset(preset,role);return;}
  if(!result){
   if(target&&attachmentParent[role])setStatus('그릇과 뚜껑은 연결된 프랍과 같은 구역에서 조정할 수 있어요.');
   return;
  }
  preset.layout=result.layout;preset.attachments=result.attachments;
  stopPlay();for(const [key] of slotsFor(preset))movePin(preset,key);selectPreset(preset);remember();setStatus(roleTitle(role)+' 위치를 바꿨어요.');
 },{signal});
 for(const type of ['pointercancel','lostpointercapture'])overview.addEventListener(type,e=>{if(dragging?.id===e.pointerId)cancelDrag();},{signal});
  overview.addEventListener('keydown',e=>{
  if(e.key==='Escape')cancelDrag();
  const pin=e.target.closest('.well-assembly-pin');
  if(pin&&(e.key==='Enter'||e.key===' ')){e.preventDefault();selectPreset(instances.find(x=>x.id===pin.dataset.instance),pin.dataset.role);}
 },{signal});

 async function readMap(){
  stopPlay();const ticket=++generation;busy=true;map=null;instances=[];selected=null;inspector.hidden=true;renderBoard();showList();refresh();
  try{
   if(!mapSelect.value){setStatus('게시된 맵을 선택하세요.');return;}
   setStatus('맵 구역을 읽고 있어요.');
   const next=await latestMap(mapSelect.value);
   if(signal.aborted||ticket!==generation)return;
   map=next;
   const targets=map.graph.regions;
   zoom.replaceChildren(option('','전체 구역'),...targets.map(x=>option(x.id,x.name)));
   for(const entry of Object.values(positionInputs))entry.region.replaceChildren(...targets.map(x=>option(x.id,x.name)));
   let saved=drafts[map.mapId];
   if(!saved&&published)saved=published.puzzles.map(p=>({...structuredClone(p),pinned:structuredClone(p.bindings),imageScales:Object.fromEntries(Object.entries(p.bindings).filter(([,pin])=>validImageScalePercent(pin.imageScalePercent)).map(([role,pin])=>[role,pin.imageScalePercent])),bindings:Object.fromEntries(Object.entries(p.bindings).map(([role,pin])=>[role,pin.propId]))}));
   if(!saved&&previous?.mapId===map.mapId&&previous.layout&&previous.bindings)
    saved=[{id:browserRequestId(),type:wellDemoId,layout:previous.layout,bindings:previous.bindings,
      attachments:previous.attachments??{bowl:{x:5,y:-10},lid:{x:5,y:-10}}}];
   if(Array.isArray(saved)){
    instances=saved.slice(0,16).filter(p=>typeof p?.id==='string'&&[wellDemoId,spiritDemoId].includes(p.type)&&
     (usesSpirit(p)?['spirit']:['altar','well']).every(k=>viewPoint(p.layout?.[k])&&targets.some(r=>r.id===p.layout[k].regionId))&&
     (usesSpirit(p)||['bowl','lid'].every(k=>offsetOk(p.attachments?.[k])))&&p.bindings&&typeof p.bindings==='object');
    for(const preset of instances)for(const [role] of slotsFor(preset))if(!preset.pinned?.[role]&&!props.some(row=>row.propId===preset.bindings[role]))preset.bindings[role]='';
   }
   renderBoard();showList();remember();setStatus(mapMissing?'맵 원본이 없어 배경을 비웠어요. 퍼즐 배치는 확인할 수 있지만 맵 저장과 구역 이동은 할 수 없어요.':instances.length?'목록이나 맵의 프랍 자리를 눌러 수정하세요.':'퍼즐을 추가하면 필요한 빈 프랍 자리가 맵에 표시돼요.');
  }catch{if(!signal.aborted&&ticket===generation)setStatus('선택한 맵을 읽지 못했어요.');}
  finally{if(!signal.aborted&&ticket===generation){busy=false;refresh();}}
 }
 zoom.addEventListener('change',()=>{renderBoard();boardNotice.textContent=markMode()==='상세 배치'?'확대 보기 · 놓을 위치로 프랍을 드래그하세요.':'전체 구역 · 제상과 우물을 다른 구역으로도 옮길 수 있어요.';},{signal});
 mapSelect.addEventListener('change',()=>void readMap(),{signal});
 if(published?.storyFlow)void request(api('story',{item:published.storyFlow.storyId})).then(({story})=>{
  if(!signal.aborted&&story?.revision===published.storyFlow.storyRevision){boundStory=story;if(selected)renderGround();}
 }).catch(()=>{});
 for(const input of [...Object.values(propInputs),...[...Object.values(positionInputs),...Object.values(offsetInputs)].flatMap(x=>Object.values(x))])
  input.addEventListener('change',()=>{if(run){stopPlay();setStatus('연결이 바뀌었어요. 다시 테스트 플레이를 누르세요.');}snapshotSelected();if(selected)for(const [role] of slotsFor(selected))movePin(selected,role);showList();remember();refresh();},{signal});
 for(const [role,input] of Object.entries(scaleInputs))input.addEventListener('input',()=>{
  if(!selected||!applicable(selected,role)||!exactScale(Number(input.value))){refresh();return;}
  selected.scale={...Object.fromEntries(slotsFor(selected).map(([k])=>[k,scaleOf(selected.scale,k)])),[role]:Number(input.value)};
  movePin(selected,role);showDimensions(selected,role);if(run)stopPlay();remember();refresh();
 },{signal});
 for(const [role,input] of Object.entries(imageScaleInputs))input.addEventListener('change',()=>{
  if(!selected||!applicable(selected,role))return;
  const next=input.value===''?undefined:Number(input.value);
  if(next!==undefined&&!validImageScalePercent(next))return;
  selected.imageScales={...selected.imageScales};
  if(next===undefined)delete selected.imageScales[role];
  else selected.imageScales[role]=next;
  if(run)stopPlay();remember();refresh();void paintArt(selected,role);
 },{signal});
 for(const [role,input] of Object.entries(zInputs))input.addEventListener('change',()=>{
  if(!selected||!applicable(selected,role))return;
  const next=input.valueAsNumber,previous=puzzleZOrder(selected.zOrder,role);
  if(!validPropZOrder(next)){input.value=previous;return;}
  if(next===previous)return;
  selected.zOrder={...selected.zOrder,[role]:next};movePin(selected,role);if(run)stopPlay();remember();refresh();
 },{signal});
 for(const [role,input] of Object.entries(propInputs))input.addEventListener('change',()=>{if(selected)void paintArt(selected,role);},{signal});
 exitPublished.addEventListener('click',()=>{stopPlay();setStatus('플레이를 종료했어요.');playMain.focus({preventScroll:true});},{signal});
 stop.addEventListener('click',()=>{stopPlay();setStatus('테스트를 종료했어요. 연결 값은 그대로예요.');play.focus();},{signal});
 play.addEventListener('click',async()=>{
  if(!ready()||busy)return;
  const which=map, instance=selected, coords=layout(), offsets=attachments(), sizes=scale(), chosen=bindings(), imageScales={...instance.imageScales}, ticket=++generation;
  stopPlay();busy=true;refresh();setStatus('연결한 프랍과 맵 이미지를 확인하고 있어요.');
  try{
   const {latest,art,media,decorArt}=await playInputs(which.mapId,Promise.all(
    Object.entries(chosen).map(async([role,id])=>[role,(await loadProp(instance,role,id)).prop])));
   if(signal.aborted||ticket!==generation)return;
   if(selected!==instance||JSON.stringify(chosen)!==JSON.stringify(bindings())||JSON.stringify(coords)!==JSON.stringify(layout())||JSON.stringify(offsets)!==JSON.stringify(attachments())||JSON.stringify(sizes)!==JSON.stringify(scale())||JSON.stringify(imageScales)!==JSON.stringify(instance.imageScales??{})){setStatus('연결이 바뀌었어요. 다시 테스트 플레이를 누르세요.');return;}
   if(usesSpirit(instance)){
    const pin=instance.pinned?.spirit??props.find(p=>p.propId===chosen.spirit);
    const config=buildSpiritRehearsal(latest,art,coords.spirit,sizes.spirit,media.spirit,pin,decorArt,instance.zOrder,imageScales.spirit);
    run=new AbortController();mountSpiritManifestation(stage,{signal:run.signal,rehearsal:config});stop.hidden=false;
    setStatus('영물 현현 테스트 중이에요.');return;
   }
   const rehearsal=buildWellRehearsal({map:latest,backgrounds:art,props,layout:coords,attachments:offsets,scale:sizes,bindings:chosen,media,pins:instance.pinned,imageScales,zOrder:instance.zOrder,portalConditions:instance.portalConditions});
   await attachGroundRehearsal(rehearsal,instance);
   rehearsal.decorArt=decorArt;rehearsal.makeRuntime=await prepareWellPuzzle(instance.definition);if(signal.aborted||ticket!==generation)return;
   run=new AbortController();mountWellPuzzleDemo(stage,{signal:run.signal,rehearsal});stop.hidden=false;
   setStatus('테스트 중이에요. WASD로 움직이고, 표시된 포털 영역에 걸어 들어가면 이동해요.');
   const scene=stage.querySelector('.well-demo-scene');if(!scene?.inert)scene?.focus();
  }catch{if(!signal.aborted&&ticket===generation)setStatus('맵 이미지나 선택한 프랍 버전을 읽지 못했어요. 새로고침 후 다시 연결해 주세요.');}
  finally{if(!signal.aborted&&ticket===generation){busy=false;refresh();}}
 },{signal});
 let lastApply;
 apply.addEventListener('click',async()=>{
  if(!published||!submit||!updateEnabled||busy||!map||mapMissing)return;
  if(selected&&(!Object.values(layout()).every(viewPoint)||!Object.values(attachments()).every(offsetOk)||!Object.values(scale()).every(exactScale))){setStatus('선택한 퍼즐의 좌표 범위를 확인하세요.');return;}
  snapshotSelected();
  const puzzles=instances.map(p=>({id:p.id,type:p.type,layout:p.layout,attachments:p.attachments,...(p.scale?{scale:p.scale}:{}),
   ...(p.definition?{definition:p.definition}:{}),...(p.zOrder?{zOrder:p.zOrder}:{}),
   ...(p.portalConditions?.length?{portalConditions:p.portalConditions}:{}),...(p.sprinkle?{sprinkle:p.sprinkle}:{}),...(p.trail?{trail:p.trail}:{}),
   bindings:Object.fromEntries(slotsFor(p).map(([role])=>{
    const row=p.pinned?.[role]??props.find(x=>x.propId===p.bindings[role]);
    return [role,row?{propId:row.propId,revision:row.revision,sha256:row.sha256,...(validImageScalePercent(p.imageScales?.[role])?{imageScalePercent:p.imageScales[role]}:{})}:null];
   }))}));
  const groundFlow=mergeGroundFlow();
  const payload={schemaVersion:fileUpdateSchema,projectId,target:{root:assemblyUpdateRoot,path:published.assemblyId,kind:'metadata'},
   expected:{revision:published.revision,officialRequestId:published.officialRequestId},
   content:{title:published.title,mapId:published.map.mapId,puzzles,...(groundFlow?{storyFlow:groundFlow}:{})}};
  if(!validFileUpdate(payload)){setStatus('모든 퍼즐의 필수 프랍 연결과 좌표를 확인하세요.');return;}
  const fingerprint=JSON.stringify(payload);
  if(!lastApply||lastApply.body!==fingerprint)lastApply={body:fingerprint,key:browserRequestId()};
  busy=true;refresh();
  try{
   const current=await latestMap(map.mapId);
   if(signal.aborted)return;
   if(!assemblyReachable(current.graph,puzzles)){
    setStatus('최신 맵에서 퍼즐 위치에 도달할 수 없어요. 영물까지의 연결과 제상·우물 왕복 경로를 확인해 주세요.');return;
   }
   const res=await submit({requestType:fileUpdateType,idempotencyKey:lastApply.key,payload}),value=await res.json().catch(()=>null);
   if(!isQueuedRequest(res,value)){setStatus(assemblyApplyFailure(value?.error,res.status));return;}
   setStatus('정식 수정 요청을 접수했어요. 게시가 끝나면 이 조립본을 다시 열어 새 리비전을 확인하세요.');
  }catch(e){if(!signal.aborted)setStatus(assemblyApplyFailure(e?.message,e?.status));}
  finally{if(!signal.aborted){busy=false;refresh();}}
 },{signal});
 async function playWith(active){
  if(!active||busy||!map)return;
  stopPlay();busy=true;refresh();onPlayLoading?.({phase:'index'});
  try{
   const selectedId=selected?.id,ordinary=active.puzzles.filter(p=>!usesSpirit(p)),reveals=active.puzzles.filter(usesSpirit);
   const original=ordinary.find(p=>p.id===selectedId)??ordinary[0];
   if(!original&&!reveals.length)return;
   const {latest,art,media,decorArt}=await playInputs(active.map.mapId,Promise.all(
    Object.entries(original?.bindings??{}).map(async([role,pin])=>[role,(await pinnedRead(pin)).prop])));
   if(signal.aborted)return;
   run=new AbortController();
   const life=AbortSignal.any([signal,run.signal]);
   const cacheScope=JSON.stringify([active.officialRequestId,latest.officialRequestId,latest.revision,original?.id??null]);
   const preload=onPlayLoading?createAssemblyPlayPreload({request,signal:life,onProgress:onPlayLoading,
    retainedMedia:replayMedia.select(cacheScope)}):null;
   const playRequest=preload?.request??request,assetUrl=preload?.assetUrl;
   const [{prepareAssemblyStoryRun,mountAssemblyBgm,assemblyStoryFinished},{readAssemblyPlayer}]=await Promise.all([import('./assembly-story-play.mjs'),import('./assembly-actor-frames.mjs')]);
   const outro=active.outro;
   const outroRuntime=outro?await import('./assembly-outro.mjs'):null;
   let storage;try{storage=localStorage;}catch{}
   const persisted=createAssemblySceneState({config:active.storyFlow?.sceneState,storage:active.storyFlow?.sceneState?storage:undefined,
    key:'ngs:assembly-progress:'+projectId+':'+active.assemblyId+':'+active.revision+':'+latest.revision});
   let checkpoint=persisted.snapshot().checkpoint??{},persistTimer,discardCheckpoint=false;
   function savePart(part,urgent=false){
    if(discardCheckpoint)return;
    checkpoint={...checkpoint,...part};
    if(urgent){clearTimeout(persistTimer);persistTimer=null;persisted.saveCheckpoint(checkpoint);}
    else if(!persistTimer)persistTimer=setTimeout(()=>{persistTimer=null;persisted.saveCheckpoint(checkpoint);},350);
   }
   life.addEventListener('abort',()=>{clearTimeout(persistTimer);if(!discardCheckpoint)persisted.saveCheckpoint(checkpoint);},{once:true});
   const narrative=await prepareAssemblyStoryRun({flow:active.storyFlow,request:playRequest,assetUrl,projectId,signal:life,
    resume:checkpoint.story,onProgress:story=>savePart({story},true)});
   const player=await readAssemblyPlayer({story:narrative?.story,request:playRequest,projectId,signal:life});
   const playStatus=('게시 리비전 '+active.revision+'로 플레이 중이에요.')+(player?.missing.length?' 서진 Actor에서 연결되지 않은 방향: '+player.missing.join(', '):'');
   const move=state=>{
    const x=Math.max(0,Math.min(100,Math.round(state.position.x/10))),y=Math.max(0,Math.min(100,Math.round(state.position.y/10)));
    // Do not checkpoint a transient cutscene landing before the sequence runner records its cue.
    savePart({player:{regionId:state.regionId,x,y,facing:state.facing??checkpoint.player?.facing??'s'}});
    narrative?.move(state);
   };
   function completeStep(id){
    persisted.emit('puzzle.completed',id);narrative?.completed(id);
    detail.dispatchEvent(new CustomEvent('ngs:puzzle-completed',{bubbles:true,detail:{type:'puzzle.completed',assemblyId:active.assemblyId,presetId:id}}));
   }
   const withMusic=()=>{
    if(!active.bgm)return null;
    const music=el('div',null,'prop-actions');stage.prepend(music);
    life.addEventListener('abort',()=>music.remove(),{once:true});
    return mountAssemblyBgm({pin:active.bgm,assetUrl,projectId,signal:life,host:music});
   };
   let bgmRuntime,finishContext;
   const finishId=active.storyFlow?.finishAfterTriggerId;
   function restartStage(){
    if(life.aborted||stage.dataset.stageComplete!=='true')return;
    discardCheckpoint=true;
    persisted.reset();
    stopPlay();
    void playWith(active);
   }
   restartPublished.addEventListener('click',restartStage,{signal:life});
   function finishStage(){
    if(stage.dataset.stageComplete==='true')return;
    stage.dataset.stageComplete='true';finishContext?.setPaused(true);restartPublished.hidden=false;
    setStatus('스테이지 종료');
    const mark=el('strong','스테이지 종료','assembly-stage-complete');mark.setAttribute('role','status');stage.append(mark);
    exitPublished.focus({preventScroll:true});
    if(outroRuntime){
     // A fresh media edit can play after a previously cleared stage; a completed
     // identical outro is not replayed every time a save is opened.
     const version=JSON.stringify(outro);
     const enabled=bgmRuntime?.stopForOutro()??true;
     if(checkpoint.outroCompleted!==version)void outroRuntime.mountAssemblyOutro({parent:stage,outro,projectId,request:playRequest,assetUrl,
      signal:life,musicEnabled:enabled,onExit:()=>exitPublished.click(),onRestart:restartStage,
      onComplete:()=>savePart({outroCompleted:version},true)}).catch(()=>{
      if(!life.aborted)setStatus('스테이지 종료 · 프롤로그 시네마틱을 재생하지 못했어요.');
     });
    }
   }
   const encounter=original?.trail?.encounter==='cinematic-skip'?original.trail:null;
   function endCombat(){
    if(!encounter||stage.dataset.combatPhase==='ended')return;
    stage.dataset.combatPhase='ended';
    const encounterId=encounter.points.at(-1).id;
    detail.dispatchEvent(new CustomEvent('ngs:combat-completed',{bubbles:true,detail:{type:'combat.completed',assemblyId:active.assemblyId,encounterId,skipped:true}}));
   }
   function bindStoryStage(context){
    finishContext=context;
    narrative?.bindStage({...context,onCueError:(message,cue)=>{setStatus(message);if(cue)context.onCueUnavailable?.(cue);},onCueComplete:cue=>{
     persisted.emit('story.completed',cue.id);context.onCueComplete?.(cue);
     if(encounter&&cue.targetId===encounter.points.at(-1).id)endCombat();
     if(cue.id===finishId)finishStage();
    },onBeatComplete:beat=>{if(encounter&&beat.id===encounter.encounterEndBeat)endCombat();},
    onCinematic:(value,pin)=>bgmRuntime?.setCinematic(value,pin)});
   }
   async function playMusic(){bgmRuntime=withMusic();await bgmRuntime?.ready;life.throwIfAborted();}
   const backgroundTracks=new Map(),artById=new Map(art.map(a=>[a.backgroundId,a]));
   // Resolve each bound manifest once before preload registers selected PNGs.
   for(const region of latest.graph.regions){
    if(!region.backgroundPlayback)continue;
    try{backgroundTracks.set(region.id,await loadMapBackgroundTracks({region,asset:artById.get(region.backgroundId),projectId,request:playRequest,signal:life}));}
    catch(cause){life.throwIfAborted();throw Object.assign(Error('MAP_BACKGROUND_ANIMATION_UNAVAILABLE',{cause}),{regionName:region.name});}
   }
   function applyBackgroundTracks(config){
    for(const region of config.regions){
     const tracks=backgroundTracks.get(region.id);
     if(tracks)region.loops=structuredClone(tracks);
    }
    return config;
   }
   const revealConfigs=await Promise.all(reveals.map(async puzzle=>{
    const pin=puzzle.bindings.spirit,{prop}=await pinnedRead(pin);
    const config=buildSpiritRehearsal(latest,art,puzzle.layout.spirit,puzzle.scale?.spirit??100,prop,pin,decorArt,puzzle.zOrder,pin.imageScalePercent);
    return {...applyBackgroundTracks(config),id:puzzle.id,onReveal:change=>{
     detail.dispatchEvent(new CustomEvent('ngs:prop-changed',{bubbles:true,detail:{type:'prop.changed',assemblyId:active.assemblyId,
      presetId:puzzle.id,asset:pin,role:'spirit',regionId:puzzle.layout.spirit.regionId,...change}}));
     persisted.emit('puzzle.completed',puzzle.id);narrative?.completed(puzzle.id);
     detail.dispatchEvent(new CustomEvent('ngs:puzzle-completed',{bubbles:true,detail:{type:'puzzle.completed',
      assemblyId:active.assemblyId,presetId:puzzle.id,puzzleType:puzzle.type}}));
    }};
   }));
   if(signal.aborted)return;
   if(!original){
    await preload?.readPlaybackMedia({active,story:narrative?.story,player,projectId,reveals:revealConfigs});
    const config={...revealConfigs[0],manifestations:revealConfigs,onPlayerMove:move,player,bindStoryStage};
    card.classList.add('well-assembly-playing');playHeading();
    await playMusic();mountSpiritManifestation(stage,{signal:run.signal,rehearsal:config});
    setStatus(playStatus);return;
   }
   const config=buildWellRehearsal({map:latest,backgrounds:art,props,layout:original.layout,attachments:original.attachments,scale:original.scale,bindings:Object.fromEntries(Object.entries(original.bindings).map(([k,v])=>[k,v.propId])),pins:original.bindings,media,zOrder:original.zOrder,portalConditions:original.portalConditions});
   applyBackgroundTracks(config);config.manifestations=revealConfigs;config.makeRuntime=await prepareWellPuzzle(original.definition);
   await attachGroundRehearsal(config,original);if(signal.aborted)return;
   config.onPuzzleStepCompleted=completeStep;
   config.onTrailCompleted=point=>{
    if(original.trail?.encounter==='cinematic-skip'){
     stage.dataset.combatPhase='intro';
     detail.dispatchEvent(new CustomEvent('ngs:combat-started',{bubbles:true,detail:{type:'combat.started',assemblyId:active.assemblyId,encounterId:point.id,skipped:true}}));
    }else detail.dispatchEvent(new CustomEvent('ngs:combat-completed',{bubbles:true,detail:{type:'combat.completed',assemblyId:active.assemblyId,encounterId:point.id,skipped:true}}));
    completeStep(point.id);
   };
   config.canTraverse=portalId=>persisted.permits(portalId);
   config.resume=checkpoint.puzzle;config.resumePlayer=checkpoint.player;
   config.offeringCueSettled=offeringCueSettled(active.storyFlow,checkpoint.story,original.sprinkle?.afterOfferingTriggerId);
   config.onRestoreOffering=()=>narrative?.completed(original.id);
   config.saveState=puzzle=>savePart({puzzle},true);
   config.resetProgress=()=>{checkpoint={};delete stage.dataset.combatPhase;persisted.reset();narrative?.reset();};
   config.decorArt=decorArt;config.formal=true;config.onPropChanged=change=>{
    persisted.emit('prop.state',original.id+':'+change.role,change.after.state);
    const event={type:'prop.changed',assemblyId:active.assemblyId,presetId:original.id,asset:original.bindings[change.role],...change};
    detail.dispatchEvent(new CustomEvent('ngs:prop-changed',{detail:event,bubbles:true}));
   };
   config.onPlayerMove=move;config.player=player;config.bindStoryStage=bindStoryStage;
   config.onCompleted=()=>{
    persisted.emit('puzzle.completed',original.id);narrative?.completed(original.id);
    const event={type:'puzzle.completed',assemblyId:active.assemblyId,presetId:original.id,puzzleType:original.type};
    detail.dispatchEvent(new CustomEvent('ngs:puzzle-completed',{detail:event,bubbles:true}));
   };
   await preload?.readPlaybackMedia({active,story:narrative?.story,player,projectId,config,reveals:revealConfigs});
   card.classList.add('well-assembly-playing');playHeading();
   await playMusic();mountWellPuzzleDemo(stage,{signal:run.signal,rehearsal:config});
   setStatus(playStatus);
   if(encounter){
    const index=active.storyFlow?.triggers.findIndex(t=>t.kind==='puzzle.completed'&&t.targetId===encounter.points.at(-1).id);
    if(index>=0&&checkpoint.story?.index>index)stage.dataset.combatPhase='ended';
    else if(checkpoint.puzzle?.trail?.complete)stage.dataset.combatPhase='intro';
   }
   if(assemblyStoryFinished(active.storyFlow,checkpoint.story))finishStage();
   const scene=stage.querySelector('.well-demo-scene');if(!scene?.inert)scene?.focus();
  }catch(e){stopPlay();if(!signal.aborted)setStatus(e.message==='ASSEMBLY_STORY_PIN_STALE'?'연결한 스토리 리비전이 바뀌었어요. 스토리·연출 연결을 다시 적용하세요.':e.message==='ASSEMBLY_PLAYER_ACTOR_MISSING'?'스토리에 연결한 서진 Actor 또는 NPC를 찾을 수 없어요. Actor 연결을 확인하세요.':e.message==='ASSEMBLY_DIALOGUE_PORTRAIT_MISSING'?((e.actorName||'등장인물')+'의 필수 대표 포트레이트를 찾을 수 없어요. 스토리에 연결한 Actor와 NPC 게시 상태를 확인해 주세요.'):e.message==='ASSEMBLY_PROP_PIN_INACTIVE'?'연결된 프랍의 게시 버전이 바뀌었어요. 현재 버전을 다시 연결하고 적용해 주세요.':e.message==='MAP_BACKGROUND_ANIMATION_UNAVAILABLE'?((e.regionName??'맵')+'에 연결된 게시 배경 애니메이션을 읽지 못했어요. 맵 제작에서 현재 게시 연결을 확인해 주세요.'):e.message==='ASSEMBLY_INPUT_UNAVAILABLE'?e.stage+'을(를) 다시 조회했지만 읽지 못했어요'+(e.status?' (HTTP '+e.status+')':'')+'.':e.message==='ASSEMBLY_PRELOAD_MEDIA_TOO_LARGE'?'재생 리소스가 커서 한 번에 메모리에 올리지 못했어요. 조립본의 연결 리소스를 확인해 주세요.':e.message.startsWith('ASSEMBLY_PRELOAD_')?'플레이 파일을 모두 받지 못했어요. 게시본의 연결 또는 네트워크를 확인하고 다시 시작해 주세요.':e.message.includes('PUZZLE_CSHARP')?'공용 C# 코어를 불러올 수 없는 환경이라 이 검증 퍼즐을 실행하지 않았어요.':'게시본의 맵과 프랍을 읽지 못했어요.');}
  finally{if(!signal.aborted){onPlayLoading?.(null);busy=false;refresh();}}
 }
 playMain.addEventListener('click',async()=>{
  if(!published||busy||!map)return;
  busy=true;refresh();setStatus('최신 게시 리비전을 확인하고 있어요.');
  let active;
  try{
   const {assembly}=await request(api('assembly',{item:published.assemblyId}),{signal});
   if(!validAssemblyState(assembly)||assembly.assemblyId!==published.assemblyId||assembly.revision<published.revision)throw Error('ASSEMBLY_HEAD_UNAVAILABLE');
   active=assembly;

  }catch{
   if(!signal.aborted)setStatus('최신 게시 리비전을 읽지 못했어요. 다시 조립 플레이를 눌러 주세요.');
  }finally{
   if(!signal.aborted){busy=false;refresh();}
  }
  if(active&&!signal.aborted)void playWith(active);
 },{signal});
 signal.addEventListener('abort',()=>{if(removeDialog.open)removeDialog.close();cancelDrag();stopPlay();replayMedia.dispose();},{once:true});
 await readMap();
}
