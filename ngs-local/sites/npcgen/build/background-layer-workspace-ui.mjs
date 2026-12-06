import {appendBackgroundLayerComparison} from './background-layer-comparison-ui.mjs';
import {backgroundLayerCreateType as type,backgroundLayerCreateSchema as schema,backgroundLayerUpdateType as editType,backgroundLayerUpdateSchema as editSchema,id,text,validLayerRequest,fixedLayerRoles,groupedLayerRole,referencePin,validLayerPin,layerAspectRatios,isSplitSixSource,splitSixGroup,splitSevenGroup,sharedFarGroup,splitSpec,visionGroup,visionSourceGroup,ownLayerPin} from './background-layer-request-contract.mjs';
export {validLayerRequest} from './background-layer-request-contract.mjs';
import {backgroundLayerFolderDeletePayload} from './prop-folder-delete-contract.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const roleLabel={far:'원경',middle:'중경',near:'근경',occluder:'가림'};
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
function formFor(owner,{projectId,row,rows,submit,signal,notice,regenerate=false}){
 let title,scene,group,count,picker,aspectRatio,controls=[];
 const editing=Boolean(row);
 const refs=rows.filter(r=>!r.depthGroup).map(row=>({row,pin:referencePin(row)})).filter(v=>validLayerPin(v.pin));
 const label={far:'원경 그룹',near:'근경 그룹'};
 return requestForm(owner,{caption:editing?'배경 레이어 수정 요청':regenerate?'새 원본 · 깊이 그룹 재생성':'배경 레이어 생성 요청',signal,notice,
  send:queue(submit,editing?editType:type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:editing?editSchema:schema,projectId,title:title?.value.trim()??'',scene:scene?.value.trim()??'',
   layers:controls.map(({id,role,direction})=>({id,role,direction:direction.value.trim()})),
   ...(group?.value?{depthGroup:group.value,reference:refs[Number(picker?.value)]?.pin??null,aspectRatio:aspectRatio.value}:{}),
   ...(editing?{targetId:row.id,expectedRevision:row.revision}:{})}),
  body(form,changed,dialogSignal){
   const input=(tag,value,max)=>{const x=make(tag);x.maxLength=max;x.value=value??'';x.required=true;return x;};
   const option=(value,label)=>{const o=make('option',label);o.value=value;return o;};
   title=input('input',row?.title,105);scene=input('textarea',row?.scene,1400);scene.rows=4;
   group=make('select');group.append(option('','구도 원본 포함'),option('far','원경 그룹'),option('near','근경 그룹'));
   group.value=row?.depthGroup??'';group.disabled=editing||regenerate;
   picker=make('select');refs.forEach((x,i)=>picker.append(option(String(i),x.row.title)));
   if(row&&validLayerPin(row.reference)){const i=refs.findIndex(x=>JSON.stringify(x.pin)===JSON.stringify(row.reference));if(i>=0)picker.value=String(i);}
   count=make('select');for(let i=1;i<=6;i++)count.append(option(String(i),i+'장'));count.value=String(row?.layers.length??3);
   aspectRatio=make('select');for(const ratio of layerAspectRatios)aspectRatio.append(option(ratio,ratio));
   aspectRatio.value=row?.aspectRatio??(group.value==='near'?'3:1':'2:1');
   const sourceField=field('같은 구도 원본',picker),countField=field('레이어 장수',count),ratioField=field('가로세로비',aspectRatio);
   const body=make('div',null,'prop-surface'),old=new Map(row?.layers.map(l=>[l.id,l.direction])??[]);
   const rebuild=()=>{
    for(const x of controls)old.set(x.id,x.direction.value);
    sourceField.hidden=countField.hidden=ratioField.hidden=!group.value;
    const spec=group.value?Array.from({length:Number(count.value)},(_,i)=>({id:group.value+'-0'+(i+1),role:groupedLayerRole(group.value,i),label:label[group.value]+' '+(i+1)})):
     fixedLayerRoles.map(role=>({id:role,role,label:roleLabel[role]}));
    body.replaceChildren();
    controls=spec.map(x=>{const direction=input('textarea',old.get(x.id),650);direction.rows=2;body.append(field(x.label+' 요청 사항',direction));return {...x,direction};});
   };
   group.addEventListener('change',()=>{aspectRatio.value=group.value==='near'?'3:1':'2:1';rebuild();changed();},{signal:dialogSignal});
   count.addEventListener('change',()=>{rebuild();changed();},{signal:dialogSignal});
   rebuild();
   form.append(make('p',regenerate?'새 원본을 기준으로 원경·중경·근경을 큰 덩어리로 각각 새로 그립니다. 앞 레이어에 가려진 뒤쪽도 채워 그립니다. 원본 픽셀을 자르지 않습니다.':
    '원경과 근경을 따로 요청하고 같은 구도 원본을 참조할 수 있습니다. 새 배경 레이어는 요청한 장수만큼 순서대로 제작합니다.','meta'),
    field('이름',title));
   if(!regenerate)form.append(field('구성',group),sourceField,countField,ratioField);
   form.append(field('장면 요청 사항',scene),body);
  }});
}
const sharedFarBriefs={
 sky:'원경 원본에서 직접 분리한다. 하늘·구름 형태는 넓은 상단에 두고 산 뒤까지 숨 쉴 여백을 남긴다. 아래는 조용한 색 그라데이션으로 이어 불투명 스카이박스가 빈틈없이 받쳐 주게 한다.',
 'distant-scenery':'원경 원본에서 먼 산줄기·숲만 직접 분리한다. 기존 지평선 주변의 얕고 넓은 상단 띠에 집중시키고 아래는 투명하게 비운다. 가까운 배경 뒤에는 이음새를 가릴 낮은 겹침 여유만 남긴다.',
 'near-backdrop':'원경 원본의 낮은 지형과 숲 경계만 분리한다. 생성한 먼 풍경이나 중경 원본을 다시 참조하지 않는다. 먼 산줄기 및 중경의 대문·담·집은 넣지 않는다.',
};
const splitBriefs={
 sky:'하늘·구름을 원경 원본의 톤으로 새로 그린 불투명한 바탕. 산 뒤로 숨겨진 하늘도 자연스럽게 이어 채우고 지형은 넣지 않는다.',
 'distant-scenery':'산줄기·먼 숲과 지형을 원경 원본 기준으로 다시 그린다. 지형에 가린 하늘은 알파로 비우고 다른 층에 가려진 지형은 이어 그린다.',
 'near-backdrop':'대문이나 담 바로 뒤에 이어지는 낮은 숲 또는 뒷마당 외곽 풍경. 중경 원본의 거리와 구도를 따르고, 하늘·먼 산·플레이 바닥·전면 프랍은 그리지 않는다.',
 'middle-path':'산길·마당·지면을 중경 원본 기준으로 새로 그린다. 프랍이 가리던 길과 바닥도 연결하며 프랍은 넣지 않는다.',
 'middle-props':'대문·담·집 등 중경 구조물을 중경 원본의 위치와 접지에 맞춰 다시 그린다. 아래 길과 주변 하늘은 투명 처리한다.',
 'near-path':'카메라 가까운 길·지면을 근경 원본의 구도에 맞춰 다시 그린다. 수풀·바위에 가려진 바닥을 채우고 프랍은 제외한다.',
 'near-props':'가장자리를 감싸는 수풀·대숲·바위를 근경 원본의 큰 덩어리와 접지에 맞춰 다시 그린다. 길 중앙과 실제 외곽 바깥은 투명 처리한다.',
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
 const add=action('',()=>{if(ready&&submit)formFor(detail,{projectId,rows,submit,signal,notice});},signal);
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
  if(!row){if(ready&&submit)detail.append(action('새 원본 분리 재생성',()=>formFor(detail,{projectId,rows,submit,signal,notice,regenerate:true}),signal));detail.append(make('p','메인 원본과 깊이별 레이어를 한 세트로 관리합니다.','meta'));return;}
  if(!row.decomposition&&!splitSpec(row.depthGroup)&&editReady&&submit&&Number.isSafeInteger(row.revision)&&Array.isArray(row.layers))
   detail.append(action('수정 요청',()=>formFor(detail,{projectId,row,rows,submit,signal,notice}),signal));
  if(ready&&submit){
   detail.append(action('새 원본 분리 재생성',()=>formFor(detail,{projectId,rows,submit,signal,notice,regenerate:true}),signal));
  }
  if(ready&&submit&&isSplitSixSource(row))
   detail.append(action('이 세트에서 6장 후속 재생성',()=>splitSixForm(detail,{projectId,source:row,submit,signal,notice}),signal),
    action('원경 원본에서 직접 분리 · 총 7장',()=>splitSixForm(detail,{projectId,source:row,submit,signal,notice,group:sharedFarGroup}),signal));
  const target=visionSourceGroup(row);
  if(ready&&visionReady&&submit&&target)
   detail.append(action('이 세트에서 영안 생성',()=>splitSixForm(detail,{projectId,source:row,submit,signal,notice,group:target}),signal));
  appendBackgroundLayerComparison({owner:detail,set:row,signal,assetUrl:sha=>listUrl+'&'+new URLSearchParams({assetSha256:sha})});
  const media=[...(row.assets??[]),...(row.farSourceAsset?[{...row.farSourceAsset,referenceOnly:true}]:[])];
  for(const asset of media){
   if(!hash(asset?.sha256))continue;
   const figure=make('figure',null,'prop-surface background-layer-preview'),picture=make('img');
   picture.alt=asset.referenceOnly?'원경 원본 · 참조 전용 (합성 제외)':splitSpec(row.depthGroup)?(asset.role==='original'?'비교용 메인 원본':splitSpec(row.depthGroup).find(x=>x.id===asset.id)?.label??asset.id):row.depthGroup?(asset.role==='original'?'참고 원본':(row.depthGroup==='far'?'원경 ':'근경 ')+Number(asset.id.slice(-2))+(row.aspectRatio?' · '+row.aspectRatio:'')):
    (roleLabel[asset.role]??'메인 원본');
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
