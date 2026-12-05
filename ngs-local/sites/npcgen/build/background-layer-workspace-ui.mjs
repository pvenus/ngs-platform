import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const roles=['far','middle','near','occluder'];
const roleLabel={far:'원경',middle:'중경',near:'근경',occluder:'가림'};
const type='background.layer.workflow',schema='ngs.background-layer-workflow.v1';
const editType='background.layer.update',editSchema='ngs.background-layer-update.v1';
const make=(tag,text,css)=>{const x=document.createElement(tag);if(text)x.textContent=text;if(css)x.className=css;return x;};
const field=(name,input)=>{const label=make('label',name,'prop-form-field');label.append(input);return label;};
const action=(text,fn,signal)=>{const b=make('button',text,'prop-control');b.type='button';b.addEventListener('click',fn,{signal});return b;};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const id=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
const layerId=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v)&&v!=='original';
const text=(v,n)=>typeof v==='string'&&v===v.trim()&&v.isWellFormed()&&[...v].length>=1&&[...v].length<=n&&!/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(v);
export function validLayerRequest(v){
 const creating=v?.schemaVersion===schema;
 const keys=creating?['schemaVersion','projectId','title','scene','layers']:
  ['schemaVersion','projectId','title','scene','layers','targetId','expectedRevision'];
 if(!v||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.projectId!=='binari'||
   (!creating&&(v.schemaVersion!==editSchema||!id(v.targetId)||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1))||
   !text(v.title,105)||!text(v.scene,1400)||!Array.isArray(v.layers)||v.layers.length<2||v.layers.length>6)return false;
 let prior=-1;
 const seen=new Set();
 for(const layer of v.layers){
  if(!layer||!layerId(layer.id)||!text(layer.direction,650)||seen.has(layer.id))return false;
  const index=roles.indexOf(layer.role);
  if(index<0||index<prior)return false;
  prior=index;seen.add(layer.id);
 }
 return true;
}
const indexUrl='/api/background-layers';
const rowsOf=value=>Array.isArray(value?.sets)?value.sets.filter(row=>id(row?.id)&&text(row.title,105)).sort((a,b)=>
 Number(b.publishedAt||0)-Number(a.publishedAt||0)||a.id.localeCompare(b.id)):null;
const queue=(submit,requestType)=>{let last,key;return async payload=>{
 const body=JSON.stringify(payload);
 if(last!==body){last=body;key=browserRequestId();}
 const response=await submit({requestType,idempotencyKey:key,payload}),result=await response.json();
 if(!isQueuedRequest(response,result))throw Error('BACKGROUND_LAYER_QUEUE_UNCONFIRMED');
};};
function formFor(owner,{projectId,row,submit,signal,notice}){
 let title,scene,body,controls=[];
 const editing=Boolean(row);
 const seed=row?.layers??[{id:'far',role:'far'},{id:'middle',role:'middle'},{id:'near',role:'near'}];
 return requestForm(owner,{caption:editing?'배경 레이어 수정 요청':'배경 레이어 생성 요청',signal,notice,
  send:queue(submit,editing?editType:type),isValid:validLayerRequest,
  makePayload:()=>({schemaVersion:editing?editSchema:schema,projectId,title:title?.value.trim()??'',scene:scene?.value.trim()??'',
   layers:controls.map(({key,role,direction})=>({id:key.value.trim(),role:role.value,direction:direction.value.trim()})),
   ...(editing?{targetId:row.id,expectedRevision:row.revision}:{})}),
  body(form,changed,dialogSignal){
   const input=(tag,value,max)=>{const x=make(tag);x.maxLength=max;x.value=value??'';x.required=true;return x;};
   title=input('input',row?.title,105);scene=input('textarea',row?.scene,1400);scene.rows=4;
   body=make('div',null,'prop-surface');
   function add(source={}){
    if(controls.length>=6)return;
    const key=input('input',source.id,36),role=make('select'),direction=input('textarea',source.direction,650);
    key.placeholder='예: pine-bank';direction.rows=2;
    for(const name of roles){const option=make('option',roleLabel[name]);option.value=name;role.append(option);}
    role.value=source.role??'near';
    const section=make('section',null,'prop-surface'),entry={key,role,direction};
    controls.push(entry);
    section.append(field('레이어 ID',key),field('깊이 역할',role),field('레이어 요청 사항',direction),
     action('이 레이어 제거',()=>{controls=controls.filter(x=>x!==entry);section.remove();changed();},dialogSignal));
    body.append(section);
   }
   seed.forEach(add);
   form.append(make('p','QHD 메인 원본 한 장부터 만든 뒤, 같은 원본에서 레이어별로 한 장씩 제작합니다. 2–6개를 원경부터 배치하세요.','meta'),
    field('이름',title),field('메인 이미지 요청 사항',scene),body,action('레이어 추가',()=>{add();changed();},dialogSignal));
  }});
}
export async function mountBackgroundLayerWorkspace({items,detail,tools,request,submit,projectId,item,navigate,signal}){
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 let rows=[],selected=item,ready=false,editReady=false,refreshing;
 const listUrl=indexUrl+'?'+new URLSearchParams({projectId});
 const add=action('',()=>{if(ready&&submit)formFor(detail,{projectId,submit,signal,notice});},signal);
 add.disabled=true;
 const layout=mountCatalogRosterLayout({items,detail,tools,signal,searchId:'background-layer-search',
  searchKey:'ngs.background-layers.search:'+projectId,searchLabel:'배경 레이어 검색',
  create:submit?()=>add:undefined,createLabel:'배경 레이어 생성 요청',hideUnavailableEdit:true,onChange:renderRows,refresh});
 function renderRows(){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),rows);
  layout.replace(layout.page(matches,selected).map(row=>layout.row({id:row.id,title:row.title,current:row.id===selected,href:navigate({item:row.id})}).entry)
   .concat(matches.length?[]:[make('li',words.length?'검색 결과가 없습니다.':'게시된 배경 레이어 세트가 없습니다.','meta')]));
 }
 function renderDetail(){
  const row=rows.find(x=>x.id===item)??rows[0];
  detail.replaceChildren(make('h3',row?.title??'배경 레이어'),notice);
  if(!row){detail.append(make('p','메인 원본과 깊이별 레이어를 한 세트로 관리합니다.','meta'));return;}
  if(editReady&&submit&&Number.isSafeInteger(row.revision)&&Array.isArray(row.layers))
   detail.append(action('수정 요청',()=>formFor(detail,{projectId,row,submit,signal,notice}),signal));
  const media=Array.isArray(row.assets)?row.assets:[];
  for(const asset of media){
   if(!hash(asset?.sha256))continue;
   const figure=make('figure',null,'prop-surface'),picture=make('img');
   picture.alt=roleLabel[asset.role]??'메인 원본';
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
    rows=next;if(!rows.some(row=>row.id===selected))selected=rows[0]?.id;ready=value.createEnabled===true;editReady=value.updateEnabled===true;
    notice.textContent='';
   }catch{
    if(signal.aborted)return;
    ready=editReady=false;
    notice.textContent='배경 레이어 목록을 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!ready;renderRows();renderDetail();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 renderRows();renderDetail();await refresh();
}
