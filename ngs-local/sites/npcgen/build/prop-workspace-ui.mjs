import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent,styleCategoryEdit} from './catalog-roster-edit.mjs';
import {propPayload,propTypes,propWorkspacePath,propSlug,propScalePercents,propBackgroundLayerPin,validPropGenerateReference,validPropPayload} from './prop-workspace-contract.mjs';
import {mountCinematicPlayer} from './cinematic-player.mjs';
import {decodePropFrames} from './prop-apng-frames.mjs';
import {propPackageMediaLimit} from './prop-package-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
const node=(tag,text,className)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;};
const api=fields=>propWorkspacePath+'?'+new URLSearchParams({projectId:'binari',...fields});
const actionsLabel={generate:'프랍 원본 생성 요청',animation:'애니메이션 생성 요청',scale:'배율 추가 생성 요청'};
const errors={
 PROP_WORKSPACE_BACKGROUND_STALE:'선택한 배경이 게시 목록에 없어요. 다른 배경을 선택해 주세요.',
 PROP_WORKSPACE_REFERENCE_STALE:'레퍼런스 프랍이 변경되었거나 삭제됐어요. 페이지를 새로 열어 다시 선택해 주세요.',
 PROP_WORKSPACE_REFERENCE_UNAVAILABLE:'이 프랍의 디테일 이미지는 레퍼런스로 사용할 수 없어요. 다른 프랍을 선택해 주세요.',
 PROP_WORKSPACE_SOURCE_STALE:'게시 버전이 바뀌었습니다. 목록에서 프랍을 다시 열어 주세요.',
 PROP_WORKSPACE_TARGET_EXISTS:'해당 폴더 이름은 이미 사용 중입니다.',
 PROP_WORKSPACE_MOTION_EXISTS:'같은 이름의 애니메이션이 이미 있습니다.',
 PROP_DESIGN_PIN_STALE:'설계 기준이 바뀌었습니다. 내용을 확인해 다시 요청해 주세요.',
 PROP_WORKSPACE_ACTION_UNAVAILABLE:'이 요청은 현재 접수할 수 없습니다.',
};
function field(label,input){
 const wrap=node('label',label,'prop-form-field');wrap.append(input);return wrap;
}
function input(text,max){
 const n=node('input');n.required=true;n.maxLength=max;if(text)n.placeholder=text;return n;
}
function textarea(label,max){
 const n=node('textarea');n.required=true;n.maxLength=max;n.rows=5;n.placeholder=label;return n;
}
function verifiedURL(m){
 if(typeof m?.url!=='string'||!m.url.startsWith(propWorkspacePath+'?')||!['image/png','image/apng'].includes(m.mediaType))return null;
 return m.url;
}
function staticImage(media,label){
 const src=verifiedURL(media);
 if(!src||media.mediaType!=='image/png')return node('p','이미지 미게시','meta');
 const img=node('img');img.src=src;img.alt=label;img.loading='lazy';img.decoding='async';return img;
}
/** A browser-only copy: change APNG num_plays to zero and update that chunk's checksum. */
export function loopingPropPreview(bytes,frameCount){
 if(bytes.length>propPackageMediaLimit||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))
  throw Error('PROP_PREVIEW_INVALID');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let at=8;at+12<=bytes.length;){
  const len=view.getUint32(at),end=at+12+len;
  if(end>bytes.length)break;
  const kind=view.getUint32(at+4);
  if(kind===0x6163544c){ // acTL
   if(len!==8||!Number.isInteger(frameCount)||frameCount<2||view.getUint32(at+8)!==frameCount)break;
   const control=Uint8Array.from(bytes.subarray(at,end));
   const chunk=new DataView(control.buffer,control.byteOffset,control.byteLength);
   chunk.setUint32(12,0);
   let crc=0xffffffff;
   for(let i=4;i<16;i++){
    crc^=control[i];
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
   }
   chunk.setUint32(16,(crc^0xffffffff)>>>0);
   return new Blob([bytes.subarray(0,at),control,bytes.subarray(end)],{type:'image/apng'});
  }
  if(kind===0x49444154||kind===0x49454e44)break; // acTL must precede IDAT.
  at=end;
 }
 throw Error('PROP_PREVIEW_INVALID');
}
export function propAnimationVariant(clip,vision){
 return vision?(clip?.media?.spirit??clip?.media?.detail):clip?.media?.pixel;
}

export async function mountPropWorkspace({items,detail,tools,item,propTab,propAnimation,propVariant,navigate,request,submit,removeAnimations,actions=[],signal,deleteItem}){
 const routeSignal=signal,storageKey='ngs:prop-roster:v1:binari',searchKey=storageKey+':query';
 const can=action=>typeof submit==='function'&&actions.includes(action);
 const tabKey=value=>['animation','placement','variants'].includes(value)?value:'basic';
 let tab=tabKey(propTab);
 const sectionUrl=(id,key=tab,clip,variant)=>navigate({item:id,propTab:key==='basic'?'':key,
  propAnimation:key==='animation'&&clip?clip:'',propVariant:key==='variants'&&variant?variant:''});
 const rowTop=row=>row.getBoundingClientRect().top-items.getBoundingClientRect().top+items.scrollTop;
 const variantOwner=row=>(row?.familyProp??row?.sourceProp)?.propId;
 const rowLinks=new Map(),variantSelections=new Map();
 let pendingPropIds=new Set(),syncTimer;
 let saved,detailAbort,openRequest,pending,selectedItem=item,selectedAnimation=propAnimation,selectedVariant=propVariant;
 try{
  saved=JSON.parse(globalThis.sessionStorage.getItem(storageKey))??{};
  if(typeof saved.query==='string'&&globalThis.sessionStorage.getItem(searchKey)==null)globalThis.sessionStorage.setItem(searchKey,saved.query);
 }catch{}
 items.parentElement.classList.add('npc-roster-list','prop-roster');
 detail.classList.add('npc-detail','prop-detail');
 const pageStatus=node('p',null,'meta prop-request-status');pageStatus.setAttribute('role','status');
 const syncStatus=node('p',null,'meta prop-sync-status');syncStatus.setAttribute('role','status');
 async function readRows(){
  const data=await request(api({}));
  if(!Array.isArray(data?.props))throw Error('PROP_WORKSPACE_INVALID');
  pendingPropIds=new Set(Array.isArray(data.pendingPropIds)?data.pendingPropIds.filter(propSlug):[]);
  syncStatus.textContent=pendingPropIds.size?'프랍 '+pendingPropIds.size+'건의 로컬 사본을 확인 중입니다. 확인된 항목은 먼저 볼 수 있어요.':'';
  return data.props;
 }
 function watchSync(){
  clearTimeout(syncTimer);
  if(!pendingPropIds.size||routeSignal.aborted)return;
  syncTimer=setTimeout(async()=>{
   if(routeSignal.aborted)return;
   if(document.querySelector?.('dialog[open]')){watchSync();return;}
   await refresh();
  },3000);
 }
 let rows=await readRows();
 if(routeSignal.aborted)return;
 function normalizeVariantRoute(){
  const variant=rows.find(row=>row.propId===selectedItem&&row.sourceProp);
  if(variant){
   selectedItem=variantOwner(variant);selectedVariant=variant.propId;selectedAnimation=null;tab='variants';
   globalThis.history?.replaceState(globalThis.history.state,'',sectionUrl(selectedItem,'variants',undefined,selectedVariant));
  }
  if(tab==='variants'&&rows.some(row=>row.propId===selectedVariant&&variantOwner(row)===selectedItem))
   variantSelections.set(selectedItem,selectedVariant);
 }
 normalizeVariantRoute();
 const layout=mountCatalogRosterLayout({items,tools,signal:routeSignal,modalOwner:detail,searchId:'prop-search',
  searchKey,searchLabel:'프랍 검색',createLabel:'프랍 생성',deleteItem,confirmDelete:true,
  onChange:()=>{renderRows();remember();},refresh,
  create:can('generate')?()=>{
   const add=node('button',null,'npc-one-stop-trigger');add.type='button';
   add.addEventListener('click',()=>openRequest?.('generate'),{signal:routeSignal});return add;
  }:undefined});
 function state(){
  const top=Number(items.scrollTop)||0;
  let anchor='',offset=0;
  if(typeof items.getBoundingClientRect==='function')for(const [id,{entry}] of rowLinks){
   const y=rowTop(entry);
   if(y+entry.getBoundingClientRect().height>top){anchor=id;offset=top-y;break;}
  }
  return {query:layout.query,top,anchor,offset};
 }
 function remember(){try{globalThis.sessionStorage.setItem(storageKey,JSON.stringify(state()));}catch{}}
 function syncSelection(){for(const [id,{link}] of rowLinks)setCatalogRosterCurrent(link,id===selectedItem);}
 function renderRows(restore){
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title','propId']),rows.filter(row=>!row.sourceProp));
  const page=layout.page(matches.map(row=>({...row,id:row.propId})),selectedItem);
  rowLinks.clear();
  const entries=page.map(row=>{
   const pair=layout.row({id:row.propId,title:row.title,subtitle:row.propId,current:row.propId===selectedItem,
    href:sectionUrl(row.propId),expected:{revision:row.revision,sha256:row.sha256}});
   pair.link.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==undefined&&event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    const changed=selectedItem!==row.propId||!!selectedAnimation;
    if(changed){selectedVariant=null;selectedAnimation=null;}
    selectedItem=row.propId;syncSelection();
    if(changed)globalThis.history?.pushState(null,'',sectionUrl(selectedItem));
    void renderDetail().catch(showError);remember();
   },{signal:routeSignal});
   rowLinks.set(row.propId,pair);return pair.entry;
  });
  layout.replace(entries.length?entries:[node('li',words.length?'검색 결과가 없습니다.':pendingPropIds.size?'게시된 프랍의 로컬 사본을 확인 중입니다.':'게시된 프랍이 없습니다.','meta')]);
  const anchor=rowLinks.get(restore?.anchor)?.entry;
  items.scrollTop=Math.max(0,anchor&&typeof items.getBoundingClientRect==='function'?
   rowTop(anchor)+(Number(restore.offset)||0):Number(restore?.top)||0);
 }
 async function refresh(){
  if(pending)return pending;
  pending=(async()=>{
   try{
    const next=await readRows();
    if(routeSignal.aborted)return;
    const scroll=state();rows=next;normalizeVariantRoute();renderRows(scroll);await renderDetail();remember();
   }catch{if(!routeSignal.aborted)pageStatus.textContent='현재 프랍 목록을 갱신하지 못했어요.';}
   finally{pending=null;watchSync();}
  })();
  return pending;
 }
 function showError(){if(!routeSignal.aborted)detail.replaceChildren(node('p','선택한 프랍을 읽지 못했습니다.','meta error'));}
 items.addEventListener('scroll',remember,{passive:true,signal:routeSignal});
 globalThis.addEventListener?.('pagehide',remember,{signal:routeSignal});
 globalThis.addEventListener?.('popstate',()=>{
  const query=new URLSearchParams(globalThis.location.search);
  if(query.get('projectId')!=='binari'||query.get('catalogArea')!=='props')return;
  tab=tabKey(query.get('propTab'));selectedItem=query.get('item');selectedAnimation=query.get('propAnimation');selectedVariant=query.get('propVariant');
  normalizeVariantRoute();syncSelection();void renderDetail().catch(showError);
 },{signal:routeSignal});
 routeSignal.addEventListener('abort',()=>{clearTimeout(syncTimer);detailAbort?.abort();remember();},{once:true});
 renderRows(saved);
 await renderDetail();watchSync();
 async function renderDetail(){
  detailAbort?.abort();
  const signal=(detailAbort=new AbortController()).signal;
  const item=selectedItem,propAnimation=selectedAnimation;
  let selected=null;
  openRequest=open;
  pageStatus.textContent='';
  if(!item||!propSlug(item)||!rows.some(row=>row.propId===item)){
   const header=node('header',null,'npc-detail-heading');
   header.append(node('h3','프랍 설계'));
   const body=node('section',null,'npc-tab-panel');
   body.append(node('p',pendingPropIds.has(item)?'선택한 프랍의 로컬 사본을 확인 중입니다.':item?'선택한 프랍 폴더가 없습니다.':'왼쪽 목록에서 프랍을 선택하세요.','meta'),syncStatus,pageStatus);
   detail.replaceChildren(header,body);return;
  }
  let prop;
  try{({prop}=await request(api({propId:item}),{signal}));}
  catch(error){if(signal.aborted)return;throw error;}
  if(signal.aborted)return;
  if(prop?.propId!==item||prop.sourceProp)throw Error('PROP_WORKSPACE_INVALID');
  selected=prop;
 const tabs=node('nav',null,'npc-detail-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','프랍 상세 영역');
 const links=[['basic','원본'],['variants','변형 이미지'],['placement','축소 이미지'],...(prop.media?.pixel||tab==='animation'?[['animation','애니메이션']]:[])].map(([key,label],i,choices)=>{
  const link=node('a',label);link.id='prop-tab-'+key;link.href=sectionUrl(item,key);
  link.setAttribute('role','tab');link.setAttribute('aria-selected',String(key===tab));
  link.setAttribute('aria-controls','prop-tab-panel');link.tabIndex=key===tab?0:-1;
  link.addEventListener('keydown',event=>{
   const next=event.key==='ArrowRight'?(i+1)%choices.length:event.key==='ArrowLeft'?(i+choices.length-1)%choices.length
    :event.key==='Home'?0:event.key==='End'?choices.length-1:null;
   if(next!==null){event.preventDefault();links[next].click();}
  });
  return link;
 });
 tabs.append(...links);
 const panel=node('section',null,'npc-tab-panel prop-tab-panel');
 panel.id='prop-tab-panel';panel.tabIndex=0;
 panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','prop-tab-'+tab);
 detail.replaceChildren(tabs,panel);
 panel.append(syncStatus,pageStatus);
 if(tab==='basic')showBasic(panel,prop.renderOriginal?{...prop,media:{...prop.media,detail:prop.renderOriginal}}:prop,false);
 else if(tab==='variants')await showVariants(panel,prop);
 else if(tab==='placement')showScaleVariants(panel,prop);
 else showAnimations(panel,prop);

 async function showVariants(panel,prop){
  const sourceId=prop.propId;
  const principal=rows.find(r=>r.propId===sourceId&&!r.sourceProp);
  const fixedId='@normalized',fixed=prop.renderOriginal?{propId:fixedId,title:'1024 × 1024 후처리본',fixed:true}:null;
  const variants=[...(fixed?[fixed]:[]),...rows.filter(r=>variantOwner(r)===sourceId)];
  const pin=principal&&{propId:principal.propId,revision:principal.revision,sha256:principal.sha256};
  if(!validPropGenerateReference(pin)){
   panel.append(node('p','기준 원본을 찾지 못했습니다.','meta'));return;
  }
  const {rows:mediaRows,tools:mediaTools,viewer}=mountCatalogMediaSplit(panel,{kind:'prop-variants'});
  mediaRows.setAttribute('aria-label','프랍 변형 이미지 목록');
  let active=variantSelections.get(sourceId);
  if(!variants.some(row=>row.propId===active))active=variants[0]?.propId;
  let preview;
  async function paint(){
   preview?.abort();preview=new AbortController();
   const childSignal=AbortSignal.any([signal,preview.signal]);
   const row=variants.find(r=>r.propId===active);
   viewer.replaceChildren();
   if(!row){viewer.append(node('p','게시된 변형 이미지가 없습니다.','meta'));return;}
   if(row.fixed){
    viewer.append(node('p','기본 후처리본 · 삭제할 수 없음','meta'));
    showBasic(viewer,{...prop,title:row.title},false,childSignal);
    return;
   }
   const status=node('p','이미지를 불러오는 중입니다.','meta');viewer.append(status);
   try{
    const {prop:result}=await request(api({propId:row.propId}),{signal:childSignal});
    if(childSignal.aborted)return;
    if(result?.propId!==row.propId||variantOwner(result)!==sourceId)throw Error('PROP_WORKSPACE_INVALID');
    status.remove();
    showBasic(viewer,result,false,childSignal);
   }catch{if(!childSignal.aborted)status.textContent='변형 이미지를 열지 못했습니다.';}
  }
  const list=mountCatalogRosterLayout({items:mediaRows,tools:mediaTools,modalOwner:detail,signal,refresh,
   searchLabel:'변형 이미지 검색',searchId:'prop-variant-search',createLabel:'변형 이미지 생성',
   deleteItem,canDelete:row=>row.id!==fixedId,confirmDelete:true,deleteMessage:'선택한 변형 이미지에만 삭제 요청을 접수합니다. 기준 원본과 기본 후처리본은 그대로 둡니다.',
   create:can('generate')?()=>{
    const add=node('button');add.type='button';
    add.addEventListener('click',()=>open('generate',principal,active),{signal});return add;
   }:undefined,onChange:draw});
  function draw(){
   const words=(list.query??'').trim().split(/\s+/u).filter(Boolean);
   const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title','propId']),variants);
   const links=new Map();
   const page=list.page(matches.map(row=>({...row,id:row.propId})),active).map(row=>{
    const href=sectionUrl(sourceId,'variants',undefined,row.fixed?undefined:row.propId);
    const pair=list.row({id:row.propId,title:row.title,current:row.propId===active,href,
     expected:row.fixed?undefined:{revision:row.revision,sha256:row.sha256}});
    pair.link.addEventListener('click',event=>{
     if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
     event.preventDefault();active=row.propId;selectedVariant=row.fixed?null:active;variantSelections.set(sourceId,active);
     globalThis.history?.replaceState(globalThis.history.state,'',href);
     for(const [id,link] of links)setCatalogRosterCurrent(link,id===active);
     void paint();
    },{signal});
    links.set(row.propId,pair.link);return pair.entry;
   });
   list.replace(page.length?page:[node('li',words.length?'검색 결과가 없습니다.':'게시된 변형 이미지가 없습니다.','meta')]);
  }
  draw();await paint();
 }

 function showScaleVariants(panel,prop){
  const scales=[...(prop.scaleVariants??[])].sort((a,b)=>b.scalePercent-a.scalePercent);
  const rows=scales.map(row=>({...row,id:String(row.scalePercent),title:row.scalePercent+'%'}));
  if(!rows.length&&verifiedURL(prop.media?.pixel))rows.push({id:'base',title:'기존 배치 이미지'});
  const {rows:mediaRows,tools:mediaTools,viewer}=mountCatalogMediaSplit(panel,{kind:'prop-scales'});
  mediaRows.setAttribute('aria-label','프랍 축소 이미지 목록');
  let active=String(prop.defaultScalePercent??scales.find(row=>row.scalePercent===20)?.scalePercent??rows[0]?.id??'');
  if(!rows.some(row=>row.id===active))active=rows[0]?.id;
  const list=mountCatalogRosterLayout({items:mediaRows,tools:mediaTools,modalOwner:detail,signal,refresh,
   searchId:'prop-scale-search',searchLabel:'축소 이미지 검색',createLabel:'배율 추가 생성 요청',
   create:can('scale')?()=>{
    const add=node('button','배율 추가 생성 요청');add.type='button';
    add.addEventListener('click',()=>open('scale'),{signal});return add;
   }:undefined,onChange:draw});
  function paint(){
   viewer.replaceChildren();
   const row=rows.find(v=>v.id===active);
   if(!row){viewer.append(node('p','게시된 축소 이미지가 없습니다.','meta'));return;}
   if(row.id==='base'){showBasic(viewer,prop,true);return;}
   const images=node('div',null,'prop-preview-pair');
   const lanes=prop.media?.pixel?['pixel','spirit']:['spirit'];
   viewer.append(node('h4',row.title+' 축소 이미지','npc-media-heading'));
   images.append(...lanes.map(lane=>{
    const asset=row[lane],label=lanes.length===1?'축소 이미지':lane==='pixel'?'픽셀':'시네마틱 배치';
    const figure=node('figure',null,'npc-portrait-card'),caption=node('figcaption',label+' · '+asset.width+' × '+asset.height+' px');
    figure.append(caption,staticImage(asset,prop.title+' '+row.title+' '+label));return figure;
   }));
   viewer.append(images);
  }
  function draw(){
   const matches=searchCatalogRoster(rows,(list.query??'').trim(),['title']);
   const links=new Map();
   const page=list.page(matches,active).map(row=>{
    const pair=list.row({id:row.id,title:row.title,current:row.id===active,href:sectionUrl(prop.propId,'placement')});
    pair.link.addEventListener('click',event=>{
     if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
     event.preventDefault();active=row.id;
     for(const [id,link] of links)setCatalogRosterCurrent(link,id===active);
     paint();
    },{signal});
    links.set(row.id,pair.link);return pair.entry;
   });
   list.replace(page.length?page:[node('li',(list.query??'').trim()?'검색 결과가 없습니다.':'게시된 축소 이미지가 없습니다.','meta')]);
  }
  draw();paint();
 }
 function actionButton(action){
  const button=node('button',actionsLabel[action],'prop-control');button.type='button';
  button.addEventListener('click',()=>open(action),{signal});return button;
 }
 function showBasic(panel,prop,compare,viewSignal=signal){
  const card=node('section',null,'prop-surface');
  if(compare)card.append(node('h4','원본·배치 비교','npc-media-heading'));
  const preview=node('div',null,'prop-preview-pair');
  const dims=lane=>{
   const media=prop.media?.[lane];
   return validSize(media?.width)&&validSize(media?.height)?media:null;
  };
  const validSize=n=>Number.isSafeInteger(n)&&n>0&&n<=2048;
  const detailSize=dims('detail'),pixelSize=dims('pixel');
  if(compare&&detailSize&&pixelSize){
   preview.style.setProperty('--prop-detail-columns',String(detailSize.width)+'fr');
   preview.style.setProperty('--prop-pixel-columns',String(pixelSize.width)+'fr');
  }
  const spiritSize=dims('spirit');
  const figure=(lane,label,size)=>{
   const block=node('figure',null,'npc-portrait-card'),art=node('div',null,'npc-portrait-art');
   block.dataset.lane=lane;
   const caption=node('figcaption',label);
   if(size)caption.append(node('span',size.width+' × '+size.height+' px','prop-preview-dimensions'));
   const image=staticImage(prop.media?.[lane],label?prop.title+' '+label:prop.title);
   if(size&&image.tagName==='IMG'){image.width=size.width;image.height=size.height;}
   if(label||size)block.append(caption);
   block.append(art);return {block,art,image,caption};
  };
  if(!compare)preview.style.gridTemplateColumns='minmax(0,1fr)';
  const original=figure('detail',compare?'큰 원본':'',detailSize);
  const placement=figure('pixel',spiritSize?'배치 미리보기 · 1/5':'픽셀',pixelSize);
  if(original.image.tagName==='IMG'){
   const enlarge=node('button',null,'npc-media-enlarge-trigger');
   enlarge.type='button';enlarge.setAttribute('aria-label',compare?'큰 원본 확대':'원본 이미지 확대');enlarge.setAttribute('aria-haspopup','dialog');
   enlarge.append(original.image);original.art.append(enlarge);
   enlarge.onclick=()=>openOriginal(prop,enlarge,compare,viewSignal);
  }else original.art.append(original.image);
  placement.art.append(placement.image);
  if(compare&&spiritSize&&verifiedURL(prop.media.spirit)&&placement.image.tagName==='IMG'){
   preview.classList.add('prop-spirit-previews');
   const switcher=node('button','서진 능력 사용','prop-control prop-spirit-toggle');
   switcher.type='button';switcher.setAttribute('aria-pressed','false');
   const caption=node('span','능력 OFF · 픽셀','meta prop-spirit-mode');
   const control=node('div',null,'prop-panel-heading prop-spirit-control');
   caption.setAttribute('role','status');control.append(switcher,caption);
   card.append(control);
   let active=false;
   switcher.onclick=()=>{
    active=!active;
    switcher.setAttribute('aria-pressed',String(active));
    switcher.textContent=active?'서진 능력 끄기':'서진 능력 사용';
    caption.textContent=active?'능력 ON · 시네마틱':'능력 OFF · 픽셀';
    placement.block.dataset.lane=active?'spirit':'pixel';
    placement.image.src=verifiedURL(active?prop.media.spirit:prop.media.pixel);
    placement.image.alt=prop.title+(active?' 시네마틱 배치 미리보기':' 픽셀 배치 미리보기');
   };
  }
  preview.append(original.block);if(compare)preview.append(placement.block);
  card.append(preview);panel.append(card);
  if(compare&&(prop.interaction?.pixelOpen||prop.interaction?.detailTrigger)){
   const interaction=node('section',null,'prop-surface prop-interaction');
   interaction.append(node('h4','상호작용','npc-media-heading'));
   if(prop.interaction.pixelOpen)interaction.append(node('p','픽셀 보기: 열기','meta'));
   if(prop.interaction.detailTrigger)interaction.append(node('p','디테일 보기: 작동','meta'));
   panel.append(interaction);
  }
 }
 function openOriginal(prop,returnTo,compare,viewSignal){
  if(viewSignal?.aborted||!verifiedURL(prop.media?.detail))return;
  const dialog=node('dialog',null,'prop-workspace-dialog background-media-dialog');
  const header=node('div',null,'prop-panel-heading'),title=node('h3',compare?prop.title+' · 큰 원본':prop.title);
  const close=node('button','닫기','prop-control');close.type='button';
  title.id='prop-original-title';dialog.setAttribute('aria-labelledby',title.id);header.append(title,close);
  const stage=node('div',null,'npc-media-enlarge-stage'),img=staticImage(prop.media.detail,compare?prop.title+' 큰 원본':prop.title);
  const {width,height}=prop.media.detail;img.width=width;img.height=height;img.loading='eager';
  stage.append(img);dialog.append(header,stage,node('p',width+' × '+height+' px','meta'));
  const abort=()=>dialog.close();viewSignal?.addEventListener('abort',abort,{once:true});
  dialog.addEventListener('close',()=>{viewSignal?.removeEventListener('abort',abort);dialog.remove();if(!viewSignal?.aborted)returnTo.focus({preventScroll:true});},{once:true});
  close.onclick=abort;document.body.append(dialog);dialog.showModal();close.focus();
 }
 function showAnimations(panel,prop){
  const heading=node('div',null,'prop-panel-heading');
  heading.append(node('h4','애니메이션','npc-media-heading'));
  if(can('animation'))heading.append(actionButton('animation'));
  panel.append(heading);
  const seen=new Set();
  const clips=(Array.isArray(prop.animations)?prop.animations:[]).filter(clip=>{
   if(!propSlug(clip?.id)||seen.has(clip.id)||typeof clip.title!=='string'||!clip.title.trim()||
      !['detail','pixel'].every(lane=>clip.media?.[lane]?.mediaType==='image/apng'&&verifiedURL(clip.media[lane])))return false;
   seen.add(clip.id);return true;
  });
  if(!clips.length){
   const empty=node('div',null,'prop-surface');
   empty.append(node('p','게시된 애니메이션이 없습니다.','meta'));
   panel.append(empty);return;
  }
  const active=clips.find(row=>row.id===propAnimation)??clips[0];
  const {rows:list,tools:listTools,viewer}=mountCatalogMediaSplit(panel,{kind:'prop-animations'}),
   controls=node('div',null,'prop-animation-selection'),player=node('div',null,'background-animation-player'),
   playerHeader=node('div',null,'prop-panel-heading'),playerTools=node('div',null,'prop-actions');
  playerHeader.append(node('h4',active.title,'npc-media-heading'),playerTools);viewer.append(playerHeader,player);
  const sight=node('button','영안 켜기','prop-control'),zoom=node('button','확대','prop-control');
  sight.type=zoom.type='button';sight.setAttribute('aria-pressed','false');zoom.setAttribute('aria-haspopup','dialog');
  playerTools.append(sight,zoom);
  let vision=false,running;
  async function mountPlayback(host,media,scope,inspect=false){
   const durations=media.frameDurationsMs;
   if(!Array.isArray(durations)||durations.length<2||!durations.every(n=>Number.isSafeInteger(n)&&n>=10&&n<=1000))throw Error('PROP_PREVIEW_INVALID');
   const width=media.width,height=media.height,frameCount=durations.length;
   const manifest={width,height,frameCount,masterFps:1000*frameCount/durations.reduce((a,b)=>a+b,0),
    playback:{durationFrames:frameCount,speedCurve:[{frame:0,rate:1}],cameraCurve:[{frame:0,zoom:1,x:.5,y:.5}]}};
   const url=verifiedURL(media);if(!url)throw Error('PROP_PREVIEW_INVALID');
   await mountCinematicPlayer(host,{manifest,signal:scope,edit:false,autoplay:true,loop:true,inspectFrames:inspect,transparent:true,
    artLabel:'프랍 애니메이션 화면',frameDurationsMs:durations,readFrames:async()=>{
     const res=await fetch(url,{signal:scope,credentials:'same-origin',redirect:'error'});
     if(!res.ok||Number(res.headers.get('content-length'))>propPackageMediaLimit)throw Error('PROP_PREVIEW_READ');
     const bytes=new Uint8Array(await res.arrayBuffer());
     if(bytes.length>propPackageMediaLimit)throw Error('PROP_PREVIEW_READ');
     return decodePropFrames(bytes,{width,height,frameCount},{signal:scope,document:host.ownerDocument});
    }});
  }
  function play(){
   running?.abort();running=new AbortController();
   const scope=AbortSignal.any([signal,running.signal]),media=propAnimationVariant(active,vision);
   sight.textContent=vision?'영안 끄기':'영안 켜기';sight.setAttribute('aria-pressed',String(vision));
   player.replaceChildren();
   return mountPlayback(player,media,scope).catch(()=>{if(!scope.aborted)player.replaceChildren(node('p','애니메이션을 재생할 수 없어요.','meta error'));});
  }
  sight.addEventListener('click',()=>{vision=!vision;return play();},{signal});
  zoom.addEventListener('click',()=>{
   const parent=AbortSignal.any([signal,running.signal]),stop=new AbortController();
   const scope=AbortSignal.any([parent,stop.signal]);
   const popup=node('dialog',null,'prop-workspace-dialog background-media-dialog'),header=node('div',null,'prop-panel-heading');
   const close=node('button','닫기','prop-control'),stage=node('div',null,'npc-media-enlarge-stage');
   close.type='button';const title=node('h3',active.title+(vision?' · 영안':' · 일반'));
   title.id='prop-animation-enlarge-title';popup.setAttribute('aria-labelledby',title.id);
   header.append(title,close);popup.append(header,stage);
   close.addEventListener('click',()=>popup.close(),{signal:scope});
   parent.addEventListener('abort',()=>popup.close(),{once:true,signal:stop.signal});
   popup.addEventListener('close',()=>{stop.abort();popup.remove();if(!parent.aborted)zoom.focus();},{once:true});
   detail.append(popup);popup.showModal();close.focus();
   void mountPlayback(stage,propAnimationVariant(active,vision),scope,true).catch(()=>{
    if(!scope.aborted)stage.replaceChildren(node('p','애니메이션을 재생할 수 없어요.','meta error'));
   });
  },{signal});
  signal.addEventListener('abort',()=>running?.abort(),{once:true});
  list.setAttribute('aria-label','프랍 애니메이션 목록');
  const all=node('button','전체 선택','prop-control'),remove=node('button','선택 삭제 요청','prop-control prop-animation-delete');
  const count=node('span',null,'meta');count.setAttribute('role','status');
  const editable=styleCategoryEdit(node('button',null,'prop-control'));
  all.type=remove.type=editable.type='button';
  all.classList.add('category-roster-button');remove.classList.add('category-roster-button');
  controls.append(editable,remove,all,count);
  const checked=new Set(),queued=new Set(),rows=new Map();
  const removable=typeof removeAnimations==='function';
  let deleting=false,editing=false;
  editable.hidden=!removable;
  function update(){
   const selectable=clips.filter(x=>!queued.has(x.id));
   editable.disabled=deleting;
   editable.setAttribute('aria-pressed',String(editing));
   all.hidden=remove.hidden=count.hidden=!editing;
   all.disabled=deleting||selectable.length===0;
   all.textContent=selectable.length&&selectable.every(x=>checked.has(x.id))?'전체 선택 해제':'전체 선택';
   remove.disabled=!editing||!removable||deleting||checked.size===0||checked.size>30;
   count.textContent=checked.size+'개 선택'+(checked.size>30?' · 한 번에 30개까지 제거할 수 있습니다.':'');
   for(const [id,{check,badge}] of rows){
    check.hidden=!editing;check.checked=checked.has(id);check.disabled=deleting||queued.has(id);
    badge.hidden=!queued.has(id);
   }
  }
  editable.addEventListener('click',()=>{
   if(!removable||deleting||signal?.aborted)return;
   editing=!editing;if(!editing)checked.clear();
   update();
  });
  const layout=mountCatalogRosterLayout({items:list,tools:listTools,modalOwner:detail,signal,hideUnavailableEdit:true,
   searchId:'prop-animation-search',searchKey:'ngs:prop-animation-search:'+prop.propId,
   searchLabel:'애니메이션 검색',onChange:draw});
  listTools.append(controls);
  function draw(){
   rows.clear();
   const matches=layout.page(searchCatalogRoster(clips,layout.query,['title','id']),active.id);
   const entries=matches.map(clip=>{
    const {entry:row,link}=layout.row({id:clip.id,title:clip.title,current:clip.id===active.id,href:sectionUrl(item,'animation',clip.id)});
    row.classList.add('cinematic-version');link.classList.add('cinematic-animation-select');
    const check=node('input',null,'catalog-roster-checkbox');check.type='checkbox';check.setAttribute('aria-label',clip.title+' 선택');
    check.addEventListener('change',()=>{
     if(!editing||deleting||queued.has(clip.id)||signal?.aborted)return;
     if(check.checked)checked.add(clip.id);else checked.delete(clip.id);
     update();
    },{signal});
    const badge=node('span','삭제 요청됨','meta');badge.hidden=true;link.append(badge);
    row.prepend(check);rows.set(clip.id,{check,badge});return row;
   });
   layout.replace(entries.length?entries:[node('li','검색 결과가 없습니다.','meta')]);update();
  }
  draw();void play();
  all.addEventListener('click',()=>{
   if(!editing||signal?.aborted||all.disabled)return;
   const active=clips.filter(x=>!queued.has(x.id)),clear=active.every(x=>checked.has(x.id));
   for(const {id} of active){if(clear)checked.delete(id);else checked.add(id);}
   update();
  });
  update();
  if(!removable)return;

  const modal=node('dialog',null,'prop-workspace-dialog'),title=node('h3','선택한 애니메이션 삭제'),
   message=node('p'),names=node('ul'),footer=node('div',null,'prop-actions'),
   cancel=node('button','취소','prop-control'),confirm=node('button','삭제 요청','prop-control prop-animation-delete');
  title.id='prop-animation-removal-title';modal.setAttribute('aria-labelledby',title.id);
  cancel.type=confirm.type='button';footer.append(cancel,confirm);modal.append(title,message,names,footer);
  panel.append(modal);
  let confirmed=[];
  remove.addEventListener('click',()=>{
   if(remove.disabled||modal.open||signal?.aborted)return;
   confirmed=clips.filter(x=>checked.has(x.id)&&!queued.has(x.id));
   if(!confirmed.length)return;
   message.textContent='선택한 '+confirmed.length+'개 애니메이션의 삭제를 요청할까요?';
   names.replaceChildren(...confirmed.map(x=>node('li',x.title)));
   modal.showModal();cancel.focus();
  });
  cancel.addEventListener('click',()=>modal.close());
  modal.addEventListener('close',()=>{if(!signal?.aborted&&!remove.disabled)remove.focus();});
  signal?.addEventListener('abort',()=>{if(modal.open)modal.close();},{once:true});
  confirm.addEventListener('click',async()=>{
   if(!modal.open||deleting||signal?.aborted||!confirmed.length)return;
   const animationIds=confirmed.map(x=>x.id);
   deleting=true;update();modal.close();pageStatus.textContent='삭제 요청을 확인 중입니다.';
   try{
    const result=await removeAnimations({propId:prop.propId,source:{revision:prop.source.revision,sha256:prop.source.sha256},animationIds},{signal});
    if(signal?.aborted)return;
    if(result?.accepted!==true)throw Error('PROP_ANIMATION_DELETE_NOT_CONFIRMED');
    for(const id of animationIds){queued.add(id);checked.delete(id);}
    if(!checked.size)editing=false;
    pageStatus.textContent=animationIds.length+'개 삭제 요청을 접수했습니다. 파일 동기화 후 목록에 반영됩니다.';
   }catch{
    if(!signal?.aborted)pageStatus.textContent='삭제 요청 접수를 확인하지 못했습니다. 애니메이션 목록은 그대로입니다.';
   }finally{
    deleting=false;
    if(!signal?.aborted){update();if(!editing)editable.focus();else if(!remove.disabled)remove.focus();else if(!all.disabled)all.focus();}
   }
  });
 }

 function open(action,variantBase,activeVariant){
  if(!can(action)||action!=='generate'&&!selected)return;
  const original=selected;
  const modal=node('dialog',null,'prop-workspace-dialog'),form=node('form');
  const heading=node('h3',variantBase?'프랍 변형 생성 요청':actionsLabel[action]);const ariaId='prop-action-title';
  heading.id=ariaId;modal.setAttribute('aria-labelledby',ariaId);form.append(heading);
  if(original&&action!=='generate')form.append(node('p',original.title+' · 버전 '+original.source.revision,'meta'));
  const id=action==='generate'?input('예: paper-collar-candle',80):null;
  const motionId=action==='animation'?input('예: candle-flicker',80):null;
  const intent=action==='scale'?null:textarea(action==='animation'?'어떻게 움직이는지 적어 주세요.':'용도, 형태, 상태를 적어 주세요.',action==='animation'?2000:4000);
  let referenceSelect,additionalSelect,environmentSelect,environmentOptions;
  const additionalReferences=new Map();
  const ownReferences=new Map();
  if(id)form.append(field('\ud504\ub78d \ud3f4\ub354 \uc774\ub984',id));
  if(variantBase){
   referenceSelect=node('select');
   for(const row of [variantBase,...rows.filter(r=>variantOwner(r)===variantBase.propId)]){
    const pin={propId:row.propId,revision:row.revision,sha256:row.sha256};
    if(!validPropGenerateReference(pin))continue;
    ownReferences.set(pin.propId,pin);
    const option=node('option',row===variantBase?'\uc6d0\ubcf8:'+' '+row.title:row.title);
    option.value=pin.propId;referenceSelect.append(option);
   }
   referenceSelect.value=ownReferences.has(activeVariant)?activeVariant:variantBase.propId;
   additionalSelect=node('select');
   function listAdditionalReferences(){
    const previous=additionalSelect.value;
    additionalReferences.clear();
    const none=node('option','없음');none.value='';
    additionalSelect.replaceChildren(none);
    for(const row of rows){
     const pin={propId:row.propId,revision:row.revision,sha256:row.sha256};
     if(pin.propId===referenceSelect.value||!validPropGenerateReference(pin))continue;
     additionalReferences.set(pin.propId,pin);
     const association=rows.find(base=>base.propId===variantOwner(row))?.title;
     const option=node('option',association?association+' / '+row.title:row.title);
     option.value=pin.propId;additionalSelect.append(option);
    }
    additionalSelect.value=additionalReferences.has(previous)?previous:'';
   }
   referenceSelect.addEventListener('change',listAdditionalReferences);
   listAdditionalReferences();
   form.append(field('기준 프랍 이미지',referenceSelect),field('추가 참조 이미지 (선택)',additionalSelect),
    node('p','기준 이미지는 변형의 소속을 정해요. 다른 프랍의 원본이나 변형은 요청 내용에 맞춰 참고만 해요.','meta'));
  }else if(id){
   environmentOptions=new Map();environmentSelect=node('select');
   const noEnvironment=node('option','배경 없음');noEnvironment.value='';environmentSelect.append(noEnvironment);
   const note=node('p','\ubc30\uacbd \ub808\uc774\uc5b4 \uc138\ud2b8\uc758 \uc6d0\ubcf8 \uc774\ubbf8\uc9c0\ub85c \uc2dc\uc810\uacfc \ube5b\uc744 \ub9de\ucd9c \uc218 \uc788\uc5b4\uc694. \ud504\ub78d\uc5d0\uc11c \ud30c\uc0dd\ud558\ub824\uba74 \uc6d0\ubcf8\uc758 \ubcc0\ud615 \uc774\ubbf8\uc9c0 \ubaa9\ub85d\uc744 \uc0ac\uc6a9\ud558\uc138\uc694.','meta');
   form.append(field('레퍼런스 배경 레이어 (선택)',environmentSelect),note);
   const bgLoad=new AbortController();
   modal.addEventListener('close',()=>bgLoad.abort(),{once:true});
   const projectQuery=new URLSearchParams({projectId:'binari'});
   void Promise.resolve().then(()=>request('/api/background-layers?'+projectQuery,{signal:bgLoad.signal})).then(({sets})=>{
    if(bgLoad.signal.aborted||!Array.isArray(sets))return;
    let unavailable=0;
    for(const row of sets){
     const backgroundLayer=propBackgroundLayerPin(row),title=row?.title;
     if(!backgroundLayer||typeof title!=='string'){unavailable++;continue;}
     const key=backgroundLayer.bundleId;
     if(environmentOptions.has(key))continue;
     environmentOptions.set(key,{backgroundLayer});
     const option=node('option',title+' · r'+backgroundLayer.revision);option.value=key;environmentSelect.append(option);
    }
    if(unavailable)note.textContent+=' 원본이 없거나 참조 용량을 초과한 세트는 제외됩니다.';
   }).catch(()=>{if(!bgLoad.signal.aborted)note.textContent+=' 배경 목록을 불러오지 못했어요.';});
  }
  const useScales=action==='scale';
  const scaleBoxes=[],imageBoxes=[];
  if(useScales){
   const family=variantOwner(original)??original.propId;
   const choices=rows.filter(r=>r.propId===family||variantOwner(r)===family);
   if(choices.length>1){
    const images=node('fieldset',null,'prop-scale-options');
    images.append(node('legend','축소할 메인·변형 이미지'));
    for(const row of choices){
     const control=node('input'),label=node('label');
     control.type='checkbox';control.checked=row.propId===original.propId;
     label.append(control,node('span',row.title));images.append(label);imageBoxes.push({row,control});
    }
    form.append(images);
   }
  }
  if(useScales){
   const existing=new Set(action==='scale'?(original?.scaleVariants??[]).map(v=>v.scalePercent):[]);
   function group(title){
    const flags=node('fieldset',null,'prop-scale-options'),grid=node('div',null,'prop-scale-grid');
    flags.append(node('legend',title),grid);form.append(flags);return grid;
   }
   const add=group(action==='scale'?'새로 추가할 배율':'생성할 배율 (여러 개 선택)');
   const replace=action==='scale'?group('기존 이미지 교체'):null;
   for(const p of propScalePercents){
    const control=node('input');control.type='checkbox';control.value=String(p);
    control.checked=action==='generate'&&p===20;
    const label=node('label');
    label.append(control,node('span',p+'%'));(existing.has(p)?replace:add).append(label);scaleBoxes.push(control);
   }
   if(replace){
    if(!add.children.length)add.append(node('span','없음','meta'));
    if(!replace.children.length)replace.append(node('span','없음','meta'));
   }else form.append(node('p','큰 원본은 그대로 저장하고, 선택한 배율별로 픽셀·시네마틱 배치 이미지를 만듭니다.','meta'));
  }
  if(action==='generate'&&!useScales)form.append(node('p','원본 이미지만 생성합니다. 축소는 필요한 이미지에서 별도로 요청하세요.','meta'));
  const shortLoop=motionId?node('input'):null;
  if(motionId){
   shortLoop.type='checkbox';
   form.append(field('애니메이션 이름',motionId),field('짧은 루프 (16fps · 17프레임)',shortLoop));
  }
  if(intent)form.append(field(action==='animation'?'움직임 프롬프트':'요청 내용',intent));
  const info=node('p',null,'meta');info.setAttribute('role','status');
  const footer=node('div',null,'prop-actions'),cancel=node('button','닫기','prop-control'),send=node('button','요청 보내기','prop-control prop-primary-control');
  cancel.type='button';send.type='submit';footer.append(cancel,send);form.append(info,footer);modal.append(form);
  const abort=()=>modal.close();
  signal?.addEventListener('abort',abort,{once:true});
  modal.addEventListener('close',()=>{signal?.removeEventListener('abort',abort);modal.remove();},{once:true});
  cancel.addEventListener('click',()=>modal.close());
  document.body.append(modal);modal.showModal();(id??motionId??intent??scaleBoxes[0])?.focus();
  let pending;
  const scaleSubmissions=new Map();
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(send.disabled)return;
   send.disabled=true;info.textContent='요청을 확인 중입니다.';
   try{
    const propId=id?id.value.trim():original.propId;
    const type=propTypes[action],body={propId};
    if(action!=='generate')body.source=original.source;
    else {
     const chosen=referenceSelect&&ownReferences.get(referenceSelect.value),environment=environmentOptions?.get(environmentSelect?.value);
     if(referenceSelect&&!validPropGenerateReference(chosen)||environmentSelect?.value&&!environment)throw Error('PROP_WORKSPACE_REFERENCE_STALE');
     if(chosen?.propId===propId){info.textContent='기준 원본과 다른 새 프랍 폴더 이름을 입력해 주세요.';return;}
     const additional=additionalReferences.get(additionalSelect?.value);
     if(additionalSelect?.value&&!additional)throw Error('PROP_WORKSPACE_REFERENCE_STALE');
     if(additional?.propId===propId){info.textContent='추가 참조와 다른 새 프랍 폴더 이름을 입력해 주세요.';return;}
     if(chosen||environment)body.reference=additional?{prop:chosen,additionalProp:additional}:chosen&&environment?{...environment,prop:chosen}:chosen??environment;
    }
    if(useScales){
     body.scalePercents=scaleBoxes.filter(x=>x.checked).map(x=>Number(x.value));
     if(!body.scalePercents.length){info.textContent='생성할 배율을 하나 이상 선택해 주세요.';return;}
     if(imageBoxes.length){
      const chosen=imageBoxes.filter(x=>x.control.checked).map(x=>x.row);
      if(!chosen.length){info.textContent='축소할 이미지를 하나 이상 선택해 주세요.';return;}
      let accepted=0;const failed=[];
      for(const row of chosen){
       if(signal?.aborted||!modal.open)return;
       const payload=propPayload('scale',{propId:row.propId,source:{revision:row.revision,sha256:row.sha256},scalePercents:body.scalePercents});
       const fingerprint=JSON.stringify(payload);
       if(!scaleSubmissions.has(fingerprint))scaleSubmissions.set(fingerprint,{idempotencyKey:browserRequestId()});
       const receipt=scaleSubmissions.get(fingerprint);
       if(!receipt.accepted)try{
        if(!validPropPayload(type,payload))throw Error('PROP_WORKSPACE_SOURCE_STALE');
        const response=await submit({requestType:type,idempotencyKey:receipt.idempotencyKey,payload});
        receipt.accepted=isQueuedRequest(response,await response.json().catch(()=>null));
       }catch{receipt.accepted=false;}
       if(receipt.accepted)accepted++;
       else failed.push(row.title);
      }
      if(signal?.aborted)return;
      if(failed.length){info.textContent=accepted+'개 접수, 미확인 '+failed.length+'개: '+failed.join(', ')+'. 접수된 요청은 중복 전송하지 않아요.';return;}
      pageStatus.textContent=accepted+'개 축소 요청을 접수했어요. 게시 완료는 아닙니다.';
      modal.close();return;
     }
    }
    if(action==='animation')Object.assign(body,{motionId:motionId.value.trim(),prompt:intent.value.trim(),...(shortLoop.checked?{renderProfile:'prop-loop-17-v1'}:{})});
    else if(action!=='scale'){
     body.intent=intent.value.trim();
     body.motion='still';
     body.presentationProfile='original';
     body.designContextSha256=(await request(api({view:'design'}))).designContextSha256;
    }
    if(signal?.aborted||!modal.open)return;
    const payload=propPayload(action,body);
    if(!validPropPayload(type,payload)){info.textContent='이름과 요청 내용을 확인해 주세요. 이름은 영문 소문자·숫자와 구분자를 사용하세요.';return;}
    const fingerprint=JSON.stringify(payload);
    if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,key:browserRequestId()};
    const response=await submit({requestType:type,idempotencyKey:pending.key,payload});
    const result=await response.json().catch(()=>null);
    if(signal?.aborted)return;
    if(!isQueuedRequest(response,result)){info.textContent=errors[result?.error]??'접수를 확인하지 못했습니다.';return;}
    pageStatus.textContent='대기열에 추가했습니다. 게시 완료는 아닙니다.';
    modal.close();
   }catch{if(!signal?.aborted)info.textContent='원본을 확인하거나 요청을 접수하지 못했습니다.';}
   finally{send.disabled=false;}
  });
 }
 }
}
