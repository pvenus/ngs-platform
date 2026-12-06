import {appendBackgroundLayerComparison} from './background-layer-comparison-ui.mjs';
import {backgroundLayerCreateType as type,backgroundLayerCreateSchema as schema,backgroundLayerUpdateType as editType,backgroundLayerUpdateSchema as editSchema,id,text,validLayerRequest,fixedLayerRoles,freshLayerSlots,groupedLayerRole,referencePin,layerAspectRatios,splitSixGroup,splitSevenGroup,sharedFarGroup,splitSpec,freshFinalLayers,finalLayerLabel,visionGroup,visionSourceGroup,ownLayerPin} from './background-layer-request-contract.mjs';
export {validLayerRequest} from './background-layer-request-contract.mjs';
import {backgroundLayerFolderDeletePayload} from './prop-folder-delete-contract.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const roleLabel={far:'원경',middle:'중경',near:'근경',occluder:'가림'};
const freshFarInputs=Object.freeze([
 {id:'sky',label:'하늘',hint:'구름·광원·하늘색만 적어 주세요. 산·숲은 아래 입력란에 적어 주세요.',max:200},
 {id:'distant-scenery',label:'먼 풍경',hint:'지평선의 산 능선·먼 숲·먼 지형을 적어 주세요.',max:200},
 {id:'near-backdrop',label:'가까운 배경',hint:'중경 프랍 뒤에 오는 낮은 언덕·수목대를 적어 주세요.',max:200},
].map(Object.freeze));
const playableInputs=Object.freeze([
 {id:'middle-background',label:'중경 배경',hint:'대문 너머의 작은 건물, 뒤쪽 수목과 낮은 지형. 원경·전면 프랍·플레이 지면과 분리합니다.',max:500},
 {id:'middle-props',label:'중경 프랍',hint:'대문·담장처럼 플레이하는 구조물. 접지부의 길 일부는 허용합니다.',max:500},
 {id:'middle-path',label:'중경 땅',hint:'프랍 제작 뒤 중경 원본에서 바닥과 길을 자연스럽게 잇습니다.',max:500},
 {id:'near-path',label:'근경 길',hint:'가까운 지면만. 나무·수풀·바위는 넣지 않습니다.',max:500},
 {id:'near-props',label:'근경 프랍',hint:'가까운 물체 실루엣만. 통행로와 물체 사이를 투명하게 둡니다.',max:500},
].map(Object.freeze));
const farSlots=new Set(['sky','distant-scenery','near-backdrop']);
export function backgroundLayerFigureLabel(row,asset){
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
export function backgroundLayerRequestForm(owner,{projectId,row,submit,signal,notice,regenerate=false}){
 let title,scene,count,aspectRatio,controls=[];
 const editing=Boolean(row);
 function freshDirections(){
  const notes=Object.fromEntries(controls.map(({id,direction})=>[id,direction.value.trim()]));
  const far=freshFarInputs.every(({id,max})=>text(notes[id],max))?
   freshFarInputs.map(({id,label})=>label+': '+notes[id]).join(' / '):'';
  return freshLayerSlots.map(({id,role,source})=>({id,role,direction:id==='far'?far:playableInputs.some(x=>x.id===id)?(notes[id]||splitBriefs[id]):(notes[id]??notes[source]??'')}));
 }
 // The create popup always submits a fresh original. Retain the wire
 // contract only when revising an already published legacy group.
 const legacyGroup=editing&&['far','near'].includes(row.depthGroup)?row.depthGroup:null;
 return requestForm(owner,{caption:editing?'배경 레이어 수정 요청':regenerate?'새 원본 · 깊이 그룹 재생성':'배경 레이어 생성 요청',signal,notice,
  send:queue(submit,editing?editType:type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:editing?editSchema:schema,projectId,title:title?.value.trim()??'',scene:scene?.value.trim()??'',
   layers:editing?controls.map(({id,role,direction})=>({id,role,direction:direction.value.trim()})):freshDirections(),
   ...(legacyGroup?{depthGroup:legacyGroup,reference:row.reference,aspectRatio:aspectRatio.value}:{}),
   ...(editing?{targetId:row.id,expectedRevision:row.revision}:{})}),
  body(form,changed,dialogSignal){
   const input=(tag,value,max)=>{const x=make(tag);x.maxLength=max;x.value=value??'';x.required=true;return x;};
   const option=(value,label)=>{const o=make('option',label);o.value=value;return o;};
   title=input('input',row?.title,105);scene=input('textarea',row?.scene,1400);scene.rows=4;
   form.append(make('p',legacyGroup?'기존 세트의 거리 그룹과 원본 연결은 유지됩니다.':
    '첫 원본을 새로 만들고 3단 레이어를 거쳐 최종 8장으로 분리합니다. 기존 배경은 참조하지 않습니다. 첫 원본은 합성에 넣지 않습니다.','meta'),
    field('이름',title),field('장면 요청 사항',scene));
   if(legacyGroup){
    count=make('select');for(let i=1;i<=6;i++)count.append(option(String(i),i+'장'));count.value=String(row.layers.length);
    aspectRatio=make('select');for(const ratio of layerAspectRatios)aspectRatio.append(option(ratio,ratio));
    aspectRatio.value=row.aspectRatio??(legacyGroup==='near'?'3:1':'2:1');
    form.append(field('레이어 장수',count),field('가로세로비',aspectRatio));
   }
   const body=make('div',null,'prop-surface'),old=new Map(row?.layers.map(l=>[l.id,l.direction])??[]);
   const rebuild=()=>{
    for(const x of controls)old.set(x.id,x.direction.value);
    const spec=legacyGroup?Array.from({length:Number(count.value)},(_,i)=>({id:legacyGroup+'-0'+(i+1),role:groupedLayerRole(legacyGroup,i),label:roleLabel[legacyGroup]+' '+(i+1)})):
     (editing?[]:freshFarInputs).concat(fixedLayerRoles.filter(role=>editing||role!=='far').map(role=>({id:role,role,label:roleLabel[role]})),editing?[]:playableInputs);
    body.replaceChildren();
    if(!editing)body.append(make('p','중간본은 깊이별 지시를 참고하고, 최종 분리본은 해당 장의 지시만 사용합니다. 중경은 배경 → 프랍 → 땅 순서로 제작하며, 빈 지시는 기본 분리 규칙을 적용합니다.','meta'));
    controls=spec.map(x=>{
     const direction=input('textarea',old.get(x.id),x.max??650);direction.rows=2;
     if(x.hint)direction.placeholder=x.hint;
     if(!editing&&playableInputs.some(p=>p.id===x.id))direction.required=false;
     body.append(field(x.label+' 요청 사항',direction));return {...x,direction};
    });
   };
   count?.addEventListener('change',()=>{rebuild();changed();},{signal:dialogSignal});
   rebuild();form.append(body);
  }});
}
const splitBriefs={
 sky:'하늘·구름을 원경 원본의 톤으로 새로 그린 불투명한 바탕. 산 뒤로 숨겨진 하늘도 자연스럽게 이어 채우고 지형은 넣지 않는다.',
 'distant-scenery':'산줄기·먼 숲과 지형을 원경 원본 기준으로 다시 그린다. 지형에 가린 하늘은 알파로 비우고 다른 층에 가려진 지형은 이어 그린다.',
 'near-backdrop':'원경 원본의 낮은 수목대와 언덕. 중경의 문 너머 건물이나 플레이 지면을 휘감지 않게 한다.',
 'middle-background':'중경 원본에서 대문 뒤로 보이는 작은 건물·뒷숲·낮은 지형을 별도 배경으로 다시 그린다. 숲 아래와 문에 가린 부분을 자연스럽게 잇고, 하늘·먼 산·전면 구조물·플레이 길은 넣지 않는다.',
 'middle-path':'산길·마당·지면을 중경 원본 기준으로 새로 그린다. 프랍이 가리던 길과 바닥도 연결하며 프랍은 넣지 않는다.',
 'middle-props':'대문·담 등 중경 프랍을 기존 위치에 유지한다. 접지에 필요한 일부 바닥은 허용하고, 중경 배경과 플레이 구역 전체는 복제하지 않는다. 투명은 필수가 아니다.',
 'near-path':'카메라 가까운 길·지면을 근경 원본의 구도에 맞춰 다시 그린다. 수풀·바위에 가려진 바닥을 채우고 프랍은 제외한다.',
 'near-props':'가장자리를 감싸는 수풀·대숲·바위를 근경 원본의 큰 덩어리와 접지에 맞춰 다시 그린다. 중앙뿐 아니라 모든 통행 지면과 프랍 사이, 외곽은 투명 처리한다.',
};
function splitSixForm(owner,{projectId,source,submit,signal,notice,group=splitSixGroup}){
 const roles=splitSpec(group),count=roles.length,vision=visionGroup(group),sharedFar=group===sharedFarGroup;
 let title,scene,inputs=[];
 return requestForm(owner,{caption:vision?'영안 레이어 '+count+'장 생성':'기존 원본 · '+count+'장 후속 재생성',signal,notice,send:queue(submit,type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:schema,projectId,title:title?.value.trim()??'',scene:scene?.value.trim()??'',
   depthGroup:group,reference:vision?ownLayerPin(source):referencePin(source),
   layers:roles.map(({id,role},i)=>({id,role,direction:inputs[i]?.value.trim()??''}))}),
  body(form){
   const input=(tag,value,max)=>{const x=make(tag);x.value=value;x.maxLength=max;x.required=true;return x;};
   title=input('input',[...source.title].slice(0,91).join('')+(vision?' · 영안':' · '+count+'장 재생성'),105);
   scene=input('textarea',sharedFar?'원경 원본 한 장에서 하늘·먼 풍경·가까운 배경을 각각 직접 분리한다. 하늘과 먼 풍경의 주된 형태는 원경 상단에 두고, 하늘은 스카이박스로서 뒤를 채울 여유를 둔다. 먼 풍경과 가까운 배경은 서로 다른 거리의 띠로 분리한다. 가까운 배경은 중경 프랍 뒤에만 놓으며 대문·담·집과 플레이 바닥을 넣지 않는다. 참조 원본은 합성하지 않는다.':vision?'해당 비영안 레이어의 구도와 투명 영역은 유지하고 영안 마스터 컨셉에 따라 먹빛·붓결·광원만 바꾼다.':group===splitSevenGroup?'원경은 하늘, 먼 풍경, 중경 뒤의 가까운 배경 세 장으로 나눈다. 가까운 배경은 중경과 이어지되 플레이 바닥이나 프랍을 포함하지 않는다. 중경과 근경은 각각 길과 프랍으로 다시 그린다. 구도와 화풍을 보존하며 가려진 부분은 새로 채운다.':'기존 원경·중경·근경을 각각 기준 원본으로 보존한다. 기준 이미지와 같은 구도와 화풍으로 깊이별 두 장씩 다시 그려 가렸던 부분까지 채운다. 조립에는 새 여섯 장만 쓰며, 원본 픽셀을 자르지 않는다.',1400);
   scene.rows=4;
   form.append(make('p','기준 세트: '+source.title,'meta'),
    make('p',sharedFar?'원경 원본은 참조 전용으로 보관하며 합성에는 넣지 않습니다.':vision?'각 장은 동일 레이어의 비영안 PNG를 필수 참조합니다.':group===splitSevenGroup?'원경 → 하늘·먼 풍경·가까운 배경 / 중경·근경 → 길·프랍':'원경 → 하늘·먼 배경 / 중경 → 길·프랍 / 근경 → 길·프랍. 한 요청의 후속 단계에서 각각 제작합니다.','meta'),
    field('이름',title),field('장면 요청 사항',scene));
   inputs=roles.map(({id,label})=>{const x=input('textarea',vision?'비영안의 '+label+' 레이어와 동일한 구도와 실루엣으로 영안 화풍만 적용한다.':(sharedFar?sharedFarBriefs[id]??splitBriefs[id]:splitBriefs[id]),650);x.rows=2;form.append(field(label+' 요청 사항',x));return x;});
  }});
}
export async function mountBackgroundLayerWorkspace({items,detail,tools,request,submit,projectId,item,navigate,signal,deleteItem}){
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 let rows=[],selected=item,ready=false,editReady=false,visionReady=false,deleteReady=false,refreshing;
 const listUrl=indexUrl+'?'+new URLSearchParams({projectId});
 const add=action('',()=>{if(ready&&submit)backgroundLayerRequestForm(detail,{projectId,submit,signal,notice});},signal);
 add.disabled=true;
 const layout=mountCatalogRosterLayout({items,detail,tools,signal,searchId:'background-layer-search',
  searchKey:'ngs.background-layers.search:'+projectId,searchLabel:'배경 레이어 검색',
  create:submit?()=>add:undefined,createLabel:'배경 레이어 생성 요청',hideUnavailableEdit:true,confirmDelete:true,deleteItem,canDelete:row=>{if(!deleteReady)return false;try{backgroundLayerFolderDeletePayload(row);return true;}catch{return false;}},onChange:renderRows,refresh});
 function renderRows(){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),rows);
  layout.replace(layout.page(matches,selected).map(row=>layout.row({id:row.id,title:row.title,current:row.id===selected,expected:{revision:row.revision,officialRequestId:row.officialRequestId},href:navigate({item:row.id})}).entry)
   .concat(matches.length?[]:[make('li',words.length?'검색 결과가 없습니다.':'게시된 배경 레이어 세트가 없습니다.','meta')]));
 }
 function renderDetail(){
  const row=rows.find(x=>x.id===item)??rows[0];
  detail.replaceChildren(make('h3',row?.title??'배경 레이어'),notice);
  if(!row){if(ready&&submit)detail.append(action('새 원본 분리 재생성',()=>backgroundLayerRequestForm(detail,{projectId,submit,signal,notice,regenerate:true}),signal));detail.append(make('p','메인 원본과 깊이별 레이어를 한 세트로 관리합니다.','meta'));return;}
  if(!row.decomposition&&!splitSpec(row.depthGroup)&&editReady&&submit&&Number.isSafeInteger(row.revision)&&Array.isArray(row.layers))
   detail.append(action('수정 요청',()=>backgroundLayerRequestForm(detail,{projectId,row,submit,signal,notice}),signal));
  if(ready&&submit){
   detail.append(action('새 원본 분리 재생성',()=>backgroundLayerRequestForm(detail,{projectId,submit,signal,notice,regenerate:true}),signal));
  }
  const target=visionSourceGroup(row);
  if(ready&&visionReady&&submit&&target)
   detail.append(action('이 세트에서 영안 생성',()=>splitSixForm(detail,{projectId,source:row,submit,signal,notice,group:target}),signal));
  appendBackgroundLayerComparison({owner:detail,set:row,signal,assetUrl:sha=>listUrl+'&'+new URLSearchParams({assetSha256:sha})});
  const media=[...(row.assets??[]),...(row.farSourceAsset?[{...row.farSourceAsset,referenceOnly:true}]:[])];
  for(const asset of media){
   if(!hash(asset?.sha256))continue;
   const figure=make('figure',null,'prop-surface background-layer-preview'),picture=make('img');
   picture.alt=backgroundLayerFigureLabel(row,asset)+(asset.placement?' · 원본 '+asset.width+'×'+asset.height:'');
   picture.loading='lazy';picture.src=listUrl+'&'+new URLSearchParams({assetSha256:asset.sha256});
   figure.append(make('figcaption',picture.alt),picture);detail.append(figure);
  }
 }
 async function refresh(){
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{
    const value=await request(listUrl),next=rowsOf(value);
    if(signal.aborted)return;
    if(next===null)throw Error('BACKGROUND_LAYER_LIST_INVALID');
    rows=next;if(!rows.some(row=>row.id===selected))selected=rows[0]?.id;ready=value.createEnabled===true;editReady=value.updateEnabled===true;visionReady=value.visionEnabled===true;deleteReady=value.deleteEnabled===true;
    notice.textContent=ready?'':'배경 레이어 목록은 볼 수 있어요. 생성·수정 요청은 제작 서비스 연결 후 열립니다.';
   }catch{
    if(signal.aborted)return;
    ready=editReady=deleteReady=false;
    notice.textContent='배경 레이어 목록을 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!ready;renderRows();renderDetail();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 renderRows();renderDetail();await refresh();
}
