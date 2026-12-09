import {propAssemblyPath,propAssemblyId,propAssemblyAssets,propAssemblyKinds,propAssemblyCreateType,propAssemblyCreateSchema,
 propAssemblyReviseType,propAssemblyReviseSchema,validPropAssemblyRequest,propAssemblyReferenceChoices} from './prop-assembly-contract.mjs';
import {propAssemblyFolderDeletePayload} from './prop-folder-delete-contract.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {requestForm} from './cinematic-workspace-ui.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';

const statusLabels={saving:'원본 저장됨 · 시트 게시 전',running:'원본 저장됨 · 시트 제작 중',failed:'실패',blocked:'확인 필요',cancelled:'취소됨',published:'게시 완료'};
const status=row=>row?.status??'published';
// A stored original remains "saving" even after failure/cancellation. The
// authoritative workflow rejects deletion if any bound work is still active.
const deletable=new Set(['saving','published','failed','blocked','cancelled']);
const make=(tag,caption,css)=>{const x=document.createElement(tag);if(caption)x.textContent=caption;if(css)x.className=css;return x;};
const field=(label,input)=>{const x=make('label',label,'prop-form-field');x.append(input);return x;};
const option=(value,label)=>{const x=make('option',label);x.value=value;return x;};
const button=(label,click,signal)=>{const x=make('button',label,'prop-control');x.type='button';x.addEventListener('click',click,{signal});return x;};
const url=(path,query)=>path+'?'+new URLSearchParams(query);
const sameReference=(a,b)=>a&&b&&a.itemId===b.itemId&&a.revision===b.revision&&a.artifactKind===b.artifactKind&&a.sha256===b.sha256;
function formFor(owner,{projectId,row,choices,submit,signal,notice,onQueued}){
 let name,kind,requirements,reference,last,key;
 const revise=Boolean(row),requestType=revise?propAssemblyReviseType:propAssemblyCreateType;
 return requestForm(owner,{caption:revise?'조립 프랍 수정 요청':'조립 프랍 생성 요청',signal,notice,
  successText:'정식 요청을 접수했어요. 원본이 저장되면 시트가 완성되기 전에도 목록에서 볼 수 있어요.',
  isValid:payload=>validPropAssemblyRequest(requestType,payload),
  makePayload:()=>({schemaVersion:revise?propAssemblyReviseSchema:propAssemblyCreateSchema,projectId,name:name.value.trim(),
   propKind:kind.value,requirements:requirements.value.trim(),reference:choices[Number(reference.value)]?.pin??null,
   ...(revise?{targetId:row.id,expectedRevision:row.revision}:{})}),
  async send(payload){
   const body=JSON.stringify(payload);if(last!==body){last=body;key=browserRequestId();}
   const res=await submit({requestType,idempotencyKey:key,payload}),result=await res.json();
   if(!isQueuedRequest(res,result))throw Error('PROP_ASSEMBLY_QUEUE_UNCONFIRMED');
   onQueued();
  },
  body(form){
   name=make('input');name.value=row?.name??'';name.required=true;name.maxLength=105;
   kind=make('select');kind.required=true;
   kind.append(option('','선택'),...Object.entries(propAssemblyKinds).map(([value,label])=>option(value,label)));
   kind.value=row?.propKind??'';kind.disabled=revise;
   requirements=make('textarea');requirements.rows=4;requirements.required=true;requirements.maxLength=1400;requirements.value=row?.requirements??'';
   reference=make('select');reference.required=true;
   reference.append(option('-1','게시된 배경 레이어 선택'),...choices.map((item,i)=>option(String(i),item.title+' · '+item.label)));
   reference.value=String(revise?choices.findIndex(choice=>sameReference(row.reference,choice.pin)):-1);
   form.append(make('p','선택한 배경 레이어의 화풍을 참고해 입체 원본을 만들고, 그 원본을 참조해 고정 측면과 사선 입체 면을 한 시트에 제작합니다.','meta'),
    field('이름',name),field('프랍 종류',kind),field('배경 레이어 레퍼런스',reference),field('요청 사항',requirements));
  }});
}
export async function mountPropAssemblyWorkspace({items,detail,tools,projectId,item,navigate,request,submit,deleteItem,signal,hostedDeleteEnabled=false}){
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 const notice=make('p',null,'meta');notice.setAttribute('role','status');
 const listUrl=url(propAssemblyPath,{projectId}),referenceUrl=url('/api/background-layers',{projectId});
 let rows=[],choices=[],refreshing,selected=item,creating=false,updating=false,removing=false,pollUntil=0;
 const add=button('',()=>formFor(detail,{projectId,choices,submit,signal,notice,onQueued}),signal);add.disabled=true;
 const authorizedDelete=row=>{
  const latest=rows.find(x=>x.id===row.id);
  if(!removing||!latest||latest.stale||!deletable.has(status(latest))||latest.revision!==row.expected?.revision||latest.officialRequestId!==row.expected?.officialRequestId)return false;
  try{propAssemblyFolderDeletePayload(row);return true;}catch{return false;}
 };
 const layout=mountCatalogRosterLayout({items,tools,signal,searchId:'prop-assembly-search',searchKey:'ngs.assembly-props.search:'+projectId,
  searchLabel:'조립 프랍 검색',create:submit?()=>add:undefined,createLabel:'조립 프랍 생성 요청',
  deleteItem,canDelete:authorizedDelete,confirmDelete:true,
  deleteMessage:'선택한 조립 프랍마다 원본과 시트를 함께 삭제하는 정식 요청을 보냅니다. 제작이 진행 중인 항목은 작업을 먼저 취소해야 삭제할 수 있습니다.',onChange:renderRows,refresh});
 function renderRows(){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['name','kindLabel','statusLabel']),rows);
  layout.replace(layout.page(matches,selected).map(row=>layout.row({id:row.id,title:row.name,subtitle:row.kindLabel+' · '+row.statusLabel,
   current:row.id===selected,expected:{revision:row.revision,officialRequestId:row.officialRequestId},href:navigate({item:row.id})}).entry)
   .concat(matches.length?[]:[make('li',words.length?'검색 결과가 없습니다.':'저장된 조립 프랍이 없습니다.','meta')]));
 }
 function renderDetail(){
  if(detail.querySelector('dialog[open]'))return; // Never discard the request draft during a sync.
  const row=rows.find(x=>x.id===selected)??rows[0];
  detail.replaceChildren(make('h3',row?.name??'조립 프랍'),notice);
  if(!row){detail.append(make('p','지붕, 기둥, 담벼락, 집의 입체 원본과 조립용 시트를 각각 제작합니다.','meta'));return;}
  detail.append(make('p',row.kindLabel+' · '+row.statusLabel,'meta'));
  if(updating&&submit&&choices.length&&!row.stale&&status(row)==='published')
   detail.append(button('수정 요청',()=>formFor(detail,{projectId,row,choices,submit,signal,notice,onQueued}),signal));
  for(const asset of row.assets){
   const figure=make('figure',null,'prop-surface background-layer-preview'),img=make('img');
   img.alt=propAssemblyAssets[asset.id];img.width=asset.width;img.height=asset.height;img.loading='lazy';
   img.src=url(propAssemblyPath,{projectId,itemId:row.id,assetSha256:asset.sha256});
   figure.append(make('figcaption',img.alt),img);detail.append(figure);
  }
 }
 function onQueued(){pollUntil=Date.now()+5*60_000;}
 async function refresh(){
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   try{
    const [next,refs]=await Promise.all([request(listUrl),request(referenceUrl).catch(()=>null)]);
    if(signal.aborted)return;
    if(!Array.isArray(next?.items))throw Error('PROP_ASSEMBLY_LIST_INVALID');
    const pending=new Set(Array.isArray(next.syncingItemIds)?next.syncingItemIds.filter(propAssemblyId):[]);
    const previously=rows.filter(row=>pending.has(row.id)).map(row=>({...row,stale:true,statusLabel:'동기화 중'}));
    const confirmed=next.items.filter(row=>propAssemblyId(row?.id)&&typeof row.name==='string'&&Array.isArray(row.assets)).map(row=>({
      ...row,kindLabel:propAssemblyKinds[row.propKind],statusLabel:statusLabels[status(row)]}));
    rows=[...confirmed,...previously].sort((a,b)=>b.publishedAt-a.publishedAt||b.revision-a.revision||a.id.localeCompare(b.id));
    if(!rows.some(row=>row.id===selected))selected=rows[0]?.id;
    choices=propAssemblyReferenceChoices(refs?.sets);
    creating=next.createEnabled===true;updating=next.updateEnabled===true;removing=next.deleteEnabled===true||hostedDeleteEnabled;
    notice.textContent=next.syncing?'저장된 파일을 동기화하는 중이에요. 확인된 항목은 계속 볼 수 있습니다.':
     !creating?'제작 서비스 연결이 확인되면 생성 요청을 보낼 수 있어요.':
     !choices.length?'게시된 배경 레이어가 있어야 조립 프랍 생성 요청을 보낼 수 있어요.':'';
   }catch{
    if(signal.aborted)return;
    creating=updating=removing=false;
    notice.textContent='조립 프랍을 갱신하지 못했어요. 현재 보이는 항목은 유지합니다. 새로고침해 주세요.';
   }finally{
    if(!signal.aborted){add.disabled=!creating||!choices.length;renderRows();renderDetail();}
   }
  })();
  try{return await refreshing;}finally{refreshing=null;}
 }
 const timer=setInterval(()=>{
  // Active edit-mode selections must not change underneath the confirmation.
  if(signal.aborted||detail.querySelector('dialog[open]')||tools.querySelector('button[aria-pressed="true"]'))return;
  if(Date.now()<pollUntil||rows.some(r=>status(r)==='saving'||status(r)==='running'))void refresh();
 },15_000);
 signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
 renderRows();renderDetail();await refresh();
}
