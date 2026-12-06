import {adaptiveLayerType,adaptiveLayerSchema,validAdaptiveLayerRequest} from './background-layer-request-contract.mjs';
import {appendBackgroundLayerComparison} from './background-layer-comparison-ui.mjs';
import {backgroundLayerCreateType as type,backgroundLayerCreateSchema as schema,backgroundLayerUpdateType as editType,backgroundLayerUpdateSchema as editSchema,id,text,validLayerRequest,fixedLayerRoles,groupedLayerRole,referencePin,validLayerPin,layerAspectRatios} from './background-layer-request-contract.mjs';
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
function formFor(owner,{projectId,row,rows,submit,signal,notice}){
 let title,scene,group,count,picker,aspectRatio,controls=[];
 const editing=Boolean(row);
 const refs=rows.filter(r=>!r.depthGroup).map(row=>({row,pin:referencePin(row)})).filter(v=>validLayerPin(v.pin));
 const label={far:'원경 그룹',near:'근경 그룹'};
 return requestForm(owner,{caption:editing?'배경 레이어 수정 요청':'배경 레이어 생성 요청',signal,notice,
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
   group.value=row?.depthGroup??'';group.disabled=editing;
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
   form.append(make('p','원경과 근경을 따로 요청하고 같은 구도 원본을 참조할 수 있습니다. 새 배경 레이어는 요청한 장수만큼 순서대로 제작합니다.','meta'),
    field('이름',title),field('구성',group),sourceField,countField,ratioField,field('장면 요청 사항',scene),body);
  }});
}
function adaptiveForm(owner,{projectId,submit,signal,notice,source=null}){
 let title,scene;
 return requestForm(owner,{caption:'원본 분리형 배경 레이어 제작',signal,notice,send:queue(submit,adaptiveLayerType),isValid:validAdaptiveLayerRequest,
  makePayload:()=>({schemaVersion:adaptiveLayerSchema,projectId,title:title?.value.trim()??'',scene:scene?.value.trim()??'',source}),
  body(form){title=make('input');title.required=true;title.maxLength=105;
   scene=make('textarea');scene.required=true;scene.maxLength=1400;scene.rows=5;
   form.append(make('p',source?'게시 원본의 픽셀을 기준으로 분리합니다.':'새 원본을 먼저 생성하고, 근경·중경·원경 각 3장을 기준으로 장면에 맞게 나눕니다.','meta'),field('이름',title),field('장면 요청 사항',scene));
  }});
}

export async function mountBackgroundLayerWorkspace({items,detail,tools,request,submit,projectId,item,navigate,signal,deleteItem}){
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 let rows=[],selected=item,ready=false,editReady=false,deleteReady=false,adaptiveReady=false,refreshing;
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
  if(!row){if(adaptiveReady&&submit)detail.append(action('새 원본 분리 요청',()=>adaptiveForm(detail,{projectId,submit,signal,notice}),signal));detail.append(make('p','메인 원본과 깊이별 레이어를 한 세트로 관리합니다.','meta'));return;}
  if(!row.decomposition&&editReady&&submit&&Number.isSafeInteger(row.revision)&&Array.isArray(row.layers))
   detail.append(action('수정 요청',()=>formFor(detail,{projectId,row,rows,submit,signal,notice}),signal));
  if(adaptiveReady&&submit){
   detail.append(action('새 원본 분리 요청',()=>adaptiveForm(detail,{projectId,submit,signal,notice}),signal));
   const source=referencePin(row);
   if(row&&!row.decomposition&&validLayerPin(source))detail.append(action('이 원본에서 레이어 분리',()=>adaptiveForm(detail,{projectId,submit,signal,notice,source}),signal));
  }
  if(row.decomposition)appendBackgroundLayerComparison({owner:detail,set:row,signal,assetUrl:sha=>listUrl+'&'+new URLSearchParams({assetSha256:sha})});
  const media=Array.isArray(row.assets)?row.assets:[];
  for(const asset of media){
   if(!hash(asset?.sha256))continue;
   const figure=make('figure',null,'prop-surface background-layer-preview'),picture=make('img');
   picture.alt=row.depthGroup?(asset.role==='original'?'참고 원본':(row.depthGroup==='far'?'원경 ':'근경 ')+Number(asset.id.slice(-2))+(row.aspectRatio?' · '+row.aspectRatio:'')):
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
    rows=next;if(!rows.some(row=>row.id===selected))selected=rows[0]?.id;ready=value.createEnabled===true;editReady=value.updateEnabled===true;deleteReady=value.deleteEnabled===true;adaptiveReady=value.adaptiveEnabled===true;
    notice.textContent=ready?'':'배경 레이어 목록은 볼 수 있어요. 생성·수정 요청은 제작 서비스 연결 후 열립니다.';
   }catch{
    if(signal.aborted)return;
    ready=editReady=deleteReady=adaptiveReady=false;
    notice.textContent='배경 레이어 목록을 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!ready;renderRows();renderDetail();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 renderRows();renderDetail();await refresh();
}
