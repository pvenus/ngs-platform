import {fileUpdateType,fileUpdateSchema,spriteUpdateRoot,validFileUpdate,spriteRedrawSchema,spriteRedrawType,validSpriteRedraw} from './file-update-envelope.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent} from './catalog-roster-edit.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {npcSpriteType,npcSpriteSchema,npcSpriteId,npcSpritePortrait,npcSpriteV2vPortrait,npcSpriteV2vItem,npcSpriteDirections,npcSpriteScaleTiers,npcSpriteVariants,npcSpriteFps,spriteMotionPromptByteLimit,validNpcSpriteRequest,npcSpriteUpscaleType,npcSpriteUpscaleSchema,validNpcSpriteUpscaleRequest,validNpcSpriteFrameGeometry,validNpcSpriteSourceSize,npcSpriteV2vAtlas} from './npc-spritesheet-contract.mjs';

const labels={n:'북',ne:'북동',e:'동',se:'남동',s:'남',sw:'남서',w:'서',nw:'북서'};
const grid=['nw','n','ne','w',null,'e','sw','s','se'];
const variantLabels={quarter:'축소',pixel:'픽셀'};
const six=['n','ne','se','s','sw','nw'];
const sheetUrl=(value,npcId,key,direction,variant,index=null)=>{
 if(typeof value!=='string'||!value.startsWith('/api/npc-workspace?'))return null;
 try{
  const u=new URL(value,location.origin);
  return u.origin===location.origin&&u.pathname==='/api/npc-workspace'&&u.searchParams.get('projectId')==='binari'&&
    u.searchParams.get('npcId')===npcId&&u.searchParams.get('media')===(index===null?['spritesheet',key,direction,variant]:['sprite-frame',key,direction,variant,index]).join('/')&&
    /^[a-f0-9]{64}$/u.test(u.searchParams.get('sha256')??'')?value:null;
 }catch{return null;}
};

export function spriteScaleLevels(sheet,{npcId,rowId,direction,variant,origin}){
 const allowed=npcSpriteScaleTiers,scaleList=sheet?.scaleLevels;
 if(!Array.isArray(scaleList)||scaleList.length!==allowed.length)return [];
 const url=(value,parts)=>{
  try{
   if(typeof value!=='string'||!value.startsWith('/api/npc-workspace?'))return false;
   const u=new URL(value,origin);
   return u.origin===origin&&u.pathname==='/api/npc-workspace'&&u.searchParams.get('projectId')==='binari'&&
     u.searchParams.get('npcId')===npcId&&u.searchParams.get('media')===parts.join('/')&&
     /^[a-f0-9]{64}$/u.test(u.searchParams.get('sha256')??'');
  }catch{return false;}
 };
 const valid=allowed.map(scale=>{
  const matches=scaleList.filter(x=>x?.scale===scale);
  if(matches.length!==1)return null;
  const level=matches[0],path=[rowId,direction,variant,scale];
  return level.width===256*scale&&level.height===256*scale&&
    url(level.previewUrl,['sprite-scale-preview',...path])&&
    Array.isArray(level.frames)&&level.frames.length===16&&
    level.frames.every((frame,index)=>url(frame?.url,['sprite-scale-frame',...path,index]))?level:null;
 }).filter(Boolean);
 return valid.length===allowed.length?valid:[];
}

export function spritePortraitChoices(data){
 const available=new Map();
 for(const row of data.i2vPortraits??[]){
  if(row.stage!=='original'||typeof row.sourceId!=='string'||!six.includes(row.direction))continue;
  if(!available.has(row.sourceId))available.set(row.sourceId,new Set());
  available.get(row.sourceId).add(row.direction);
 }
 return (data.eightWayReferences??[]).filter(row=>typeof row.id==='string'&&npcSpritePortrait.test(row.id)&&available.get(row.id)?.size===6);
}

export function spriteV2vChoices(data){
 return (data?.animationCatalog??[]).filter(row=>typeof row?.id==='string'&&npcSpriteV2vItem.test(row.id)&&
  typeof row.name==='string'&&row.name.trim().endsWith('· 축소')&&row.directionCount===npcSpriteDirections.length&&
  row.frameSets?.some(set=>new Set(set.directions?.filter(d=>d.frames?.length>=16&&d.frames.every(f=>f.rawUrl)).map(d=>d.direction)).size===npcSpriteDirections.length&&
   npcSpriteDirections.every(dir=>set.directions.some(d=>d.direction===dir&&d.frames?.length>=16&&d.frames.every(f=>f.rawUrl)))));
}
export function spriteV2vPortraitChoices(data){
 return (data?.eightWayReferences??[]).filter(v=>typeof v?.id==='string'&&npcSpriteV2vPortrait.test(v.id))
  .sort((a,b)=>Number(b.id==='standard-representative')-Number(a.id==='standard-representative'));
}

function rosterAtlas(directions){
 const sizes=new Set(directions.map(({sheet})=>{
  const w=sheet?.sourceWidth??sheet?.width,h=sheet?.sourceHeight??sheet?.height;
  return Number.isInteger(w)&&Number.isInteger(h)?w===h?String(w):w+'×'+h:'';
 }));
 return sizes.size===1&&[...sizes][0]?' '+[...sizes][0]:'';
}
export function npcSpriteRosterRows(data){
 return (data?.spriteAnimations??[]).filter(row=>typeof row.id==='string'&&npcSpriteId.test(row.id)&&
  typeof row.name==='string'&&row.name.trim()&&Array.isArray(row.variants)&&Array.isArray(row.directions)).flatMap(row=>
   [...npcSpriteVariants.filter(variant=>row.variants.includes(variant)),...(row.directions.some(d=>d?.artifacts?.source||d?.sourceSheet)?['source']:[])].map(variant=>{
    if(variant==='source'){
     const directions=row.directions.filter(d=>d?.artifacts?.source||d?.sourceSheet).map(d=>({direction:d.direction,sheet:d.artifacts?.source??d.sourceSheet}));
     return {...row,key:row.id+'/source',variant,title:row.name+' · 원본'+rosterAtlas(directions),directions};
    }
    const directions=row.directions.filter(d=>d?.artifacts?.[variant]).map(d=>({direction:d.direction,sheet:d.artifacts[variant]}));
    return {...row,key:row.id+'/'+variant,variant,title:row.name+' · '+(row.upscaleSource?'V2V · 2배 업스케일':row.v2vItemId?(directions.every(d=>d.sheet?.autoUpscaled)?'2배 업스케일'+rosterAtlas(directions):directions.some(d=>d.sheet?.scaleLevels?.length)?'V2V · 배율 선택':directions.some(d=>d.sheet.upscaleFactor===4)?'V2V · 4배':'V2V · 원본'):variantLabels[variant]),directions};
   }).filter(entry=>entry.directions.length));
}

export function mountNpcSpritesheet(data,panel,signal,{submit,refresh,readLatest,selection}={}){
 const doc=panel.ownerDocument,local=new AbortController(),life=AbortSignal.any([signal,local.signal]);
 const node=(tag,cls,value)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
 const button=(cls,title)=>{const b=node('button',cls,title);b.type='button';return b;};
 const {rows,tools,viewer}=mountCatalogMediaSplit(panel,{kind:'npc-spritesheet'});
 const owner=node('section','npc-animation-catalog-detail');owner.id='npc-spritesheet-catalog-detail';viewer.append(owner);
 let dialog=null,preview=null,reading=false;
 let availableData=data;
 let roster=npcSpriteRosterRows(data),current=roster.find(row=>row.key===selection?.selectedSprite)
  ??roster.find(row=>row.id===selection?.selectedSprite)??roster[0];
 const links=new Map(),create=typeof submit==='function'&&data.projectId==='binari'?button('','+'):null;
 const status=node('p','meta');status.setAttribute('role','status');panel.append(status);
 const layout=mountCatalogRosterLayout({items:rows,tools,signal:life,modalOwner:panel,onChange:draw,
  searchLabel:'SpriteSheet 검색',searchId:'npc-spritesheet-search',searchKey:'ngs:npc-spritesheet-search:'+data.npc.id,
  create:create?()=>create:undefined,createLabel:'SpriteSheet 신규 생성',refresh,
 });
 function draw(){
  links.clear();
  const visible=layout.page(searchCatalogRoster(roster,layout.query,['title','portraitLabel']),current?.key);
  layout.replace(visible.length?visible.map(row=>{
   const {entry,link}=layout.row({id:row.key,title:row.title,subtitle:[row.portraitLabel,row.upscaleSource?labels[row.upscaleSource.direction]+' 방향':row.directions.length+'/8 방향'].filter(Boolean).join(' · '),current:row===current,href:'#'+owner.id});
   link.classList.add('cinematic-animation-select');entry.classList.add('cinematic-version');link.setAttribute('aria-controls',owner.id);links.set(row.key,link);
   link.addEventListener('click',event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();if(row!==current)show(row);
   },{signal:life});
   return entry;
  }):[node('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 SpriteSheet가 없습니다.')]);
 }
 function show(row,{keepPreview=false}={}){
  if(!keepPreview&&preview?.open)preview.close();
  current=row;for(const [id,link] of links)setCatalogRosterCurrent(link,id===row?.key);
  if(selection)selection.selectedSprite=row?.key;
  if(!row){owner.replaceChildren(node('p','meta','왼쪽 목록에서 SpriteSheet를 선택하세요.'));return;}
  const heading=node('div','prop-panel-heading cinematic-preview-heading');
  heading.append(node('h4','npc-media-heading',row.title));
  const compass=node('div','npc-portrait-compass npc-spritesheet-compass');
  compass.setAttribute('role','group');compass.setAttribute('aria-label','8방향 SpriteSheet');
  const notes=node('details','npc-i2v-metadata');notes.append(node('summary','','동작 요청 사항'),node('p','npc-i2v-prompt',row.motionPrompt??(row.v2vItemId?'V2V 프레임과 기준 포트레이트로 생성':'요청 사항 없음')));
  owner.replaceChildren(heading,node('p','meta',row.portraitLabel+' · '+(row.upscaleSource?labels[row.upscaleSource.direction]+' 방향 게시':row.directions.length+'/8 방향 게시')),compass,notes);
  compass.replaceChildren(...grid.map(direction=>{
    if(!direction)return node('div','npc-spritesheet-compass-center');
    const d=row.directions.find(value=>value.direction===direction),sheet=d?.sheet;
    const levels=spriteScaleLevels(sheet,{npcId:data.npc.id,rowId:row.id,direction,variant:row.variant,origin:location.origin});
    const url=levels[0]?.frames[0]?.url??(sheet&&sheetUrl(sheet.frames?.[0]?.url??sheet.url,data.npc.id,row.id,direction,row.variant,sheet.frames?0:null));
    const label=labels[direction],tile=node('figure','npc-portrait-card npc-portrait-direction npc-spritesheet-tile');
    tile.dataset.direction=direction;const art=node('div','npc-portrait-art'),caption=node('figcaption','',label);
    if(url){
     const image=node('img');image.src=url;image.alt=[row.title,label].join(' · ');image.loading='lazy';image.decoding='async';
     const open=button('npc-spritesheet-open');open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-label',image.alt+' 자세히 보기');const first=node('span','npc-spritesheet-first');
     first.style.aspectRatio=levels.length?'1 / 1':String(sheet.frames?sheet.width:sheet.width/sheet.columns)+' / '+String(sheet.frames?sheet.height:sheet.height/sheet.rows);
     image.style.width=((levels.length||sheet.frames?1:sheet.columns)*100)+'%';first.append(image);open.append(first);
     open.addEventListener('click',()=>row.variant==='source'&&!sheet.frames?openSourcePreview(open,sheet,url,image.alt):levels.length?openScalePreview(open,levels,image.alt):openPreview(open,sheet,url,image.alt,{rowId:row.id,direction,variant:row.variant,name:row.name,v2v:Boolean(row.v2vItemId),derived:Boolean(row.upscaleSource)}),{signal:life});art.append(open);
    }else art.append(node('span','meta','미게시'));
    if(create&&!row.upscaleSource&&row.variant!=='source'&&sheet?.frames?.length&&row.portraitName){
     const rerun=button('','방향 재생성');rerun.textContent='재생성';
     rerun.setAttribute('aria-label',label+' 방향 재생성');rerun.setAttribute('aria-haspopup','dialog');
     rerun.addEventListener('click',()=>openRequest({direction,row,trigger:rerun,sheet}),{signal:life});caption.append(rerun);
    }
    tile.append(art,caption);return tile;
   }));
 }
 function openSourcePreview(trigger,sheet,url,title){
  if(preview)return;
  const modal=preview=node('dialog','npc-i2v-preview-dialog npc-spritesheet-editor');
  modal.setAttribute('aria-label',title+' 상세');
  const image=node('img','npc-spritesheet-scale-image');image.src=url;image.alt=title;
  const close=button('','닫기');close.addEventListener('click',()=>modal.close(),{signal:life});
  modal.addEventListener('close',()=>{preview=null;modal.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  modal.append(node('h3','',title),node('p','meta',sheet.width+'×'+sheet.height+' · '+sheet.columns+'×'+sheet.rows+' · '+sheet.frameCount+'프레임'),image,close);
  panel.append(modal);modal.showModal();close.focus();
 }
 function openScalePreview(trigger,levels,title){
  if(preview)return;
  const modal=preview=node('dialog','npc-i2v-preview-dialog npc-spritesheet-editor');
  const tabs=node('div','npc-one-stop-actions'),controls=node('div','npc-one-stop-actions');
  const artwork=node('img','npc-spritesheet-scale-image'),size=node('p','meta'),status=node('p','meta');
  const prev=button('','이전 프레임'),next=button('','다음 프레임'),overview=button('','시트 전체'),close=button('','닫기');
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','시트 배율');
  modal.setAttribute('aria-label',title+' · 배율별 SpriteSheet');
  artwork.style.cssText='display:block;width:min(55vh,100%);height:auto;aspect-ratio:1;object-fit:contain;margin:auto';
  artwork.decoding='async';status.setAttribute('aria-live','polite');
  let level=levels.find(x=>x.scale===4)??levels[0],frame=0,sheetView=true;
  const buttons=levels.map(value=>{
   const entry=button('',value.scale+'×');
   entry.addEventListener('click',()=>{level=value;draw();});
   tabs.append(entry);return [value,entry];
  });
  function draw(){
   for(const [value,entry] of buttons)entry.setAttribute('aria-pressed',String(value===level));
   const current=sheetView?level.previewUrl:level.frames[frame].url;
   artwork.src=current;artwork.alt=sheetView?level.scale+'배 시트 전체':level.scale+'배 '+(frame+1)+'번 프레임';
   size.textContent=level.scale+'× · '+(sheetView?'4×4 시트 · '+level.width*4+'×'+level.height*4+'px':'프레임 '+(frame+1)+'/16 · '+level.width+'×'+level.height+'px');
   status.textContent='';overview.textContent=sheetView?'개별 프레임':'시트 전체';
   prev.disabled=next.disabled=sheetView;
  }
  artwork.addEventListener('error',()=>{status.textContent='이 배율의 이미지를 불러오지 못했습니다.';});
  prev.addEventListener('click',()=>{frame=(frame+15)%16;draw();});
  next.addEventListener('click',()=>{frame=(frame+1)%16;draw();});
  overview.addEventListener('click',()=>{sheetView=!sheetView;draw();});
  close.addEventListener('click',()=>modal.close());
  modal.addEventListener('close',()=>{preview=null;modal.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  controls.append(overview,prev,next,close);
  modal.append(node('h3','',title),tabs,size,artwork,status,controls);
  panel.append(modal);draw();modal.showModal();
 }
 function openPreview(trigger,sheet,url,title,target){
  if(preview)return;
  const modal=preview=node('dialog','npc-i2v-preview-dialog npc-spritesheet-editor npc-spritesheet-frame-editor');
  const closed=new AbortController(),sig=AbortSignal.any([life,closed.signal]);
  const on=(el,event,fn)=>el.addEventListener(event,fn,{signal:sig});
  const iconPaths={close:'M6 6l12 12M18 6L6 18',play:'M9 5l11 7-11 7z',pause:'M9 5v14m6-14v14',prev:'M15 5l-10 7 10 7zM4 5v14',next:'M9 5l10 7-10 7zM20 5v14',reset:'M4 11a8 8 0 1 1 2 6M4 4v7h7',save:'M5 4h12l3 3v13H4V4zM8 4v6h8V4M8 20v-6h8v6',back:'M14 5l-7 7 7 7M8 12h12',forward:'M10 5l7 7-7 7M4 12h12',remove:'M6 7h12l-1 13H7L6 7zm-2 0h16M9 7V4h6v3',redraw:'M4 20l4-1 12-12-4-4L4 15v5z',download:'M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4'};
  function setIcon(el,key,label,hint=label){
   const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg'),path=doc.createElementNS(svg.namespaceURI,'path');
   svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d',iconPaths[key]);svg.append(path);
   el.replaceChildren(svg);el.setAttribute('aria-label',label);el.title=hint;
  }
  const close=button('npc-spritesheet-icon'),play=button('npc-spritesheet-icon'),prev=button('npc-spritesheet-icon'),next=button('npc-spritesheet-icon');
  const reset=button('npc-spritesheet-icon'),save=button('npc-spritesheet-icon'),back=button('npc-spritesheet-icon'),forward=button('npc-spritesheet-icon'),remove=button('npc-spritesheet-icon'),redraw=button('npc-spritesheet-icon');
  setIcon(close,'close','닫기');setIcon(play,'play','재생');setIcon(prev,'prev','이전 프레임','이전 프레임 (A)');setIcon(next,'next','다음 프레임','다음 프레임 (D)');
  setIcon(reset,'reset','현재 프레임 되돌리기');setIcon(save,'save','한 번에 적용');
  setIcon(back,'back','선택 프레임 앞으로 이동');setIcon(forward,'forward','선택 프레임 뒤로 이동');
  setIcon(remove,'remove','선택 프레임 삭제');setIcon(redraw,'redraw','선택 프레임 새로 뽑기');
  const separate=Array.isArray(sheet.frames);
  const w=separate?sheet.width:sheet.width/sheet.columns,h=separate?sheet.height:sheet.height/sheet.rows;
  const canvas=node('canvas','npc-spritesheet-preview npc-spritesheet-edit-canvas');
  canvas.width=w;canvas.height=h;canvas.tabIndex=0;
  canvas.setAttribute('aria-label','프레임 편집 캔버스. 드래그 또는 방향키로 이동');
  const ctx=canvas.getContext('2d'),png=new Image(),images=separate?sheet.frames.map(()=>new Image()):[png];
  const stage=node('div','npc-spritesheet-stage'),viewport=node('div','npc-spritesheet-viewport'),guide=node('canvas','npc-spritesheet-guide');
  modal.style.setProperty('--npc-frame-dialog-width',Math.ceil(w*2+44)+'px');
  stage.style.width=w*2+'px';stage.style.height=h*2+'px';
  guide.width=w*2;guide.height=h*2;guide.setAttribute('aria-hidden','true');
  stage.append(canvas,guide);viewport.append(stage);
  const g=guide.getContext('2d');
  if(g){
   const cx=Math.floor(guide.width/2),cy=Math.floor(guide.height/2);
   for(const [gap,color] of [[20,'rgba(33,75,62,.25)'],[200,'rgba(16,65,53,.62)'],[0,'rgba(10,74,59,.90)']]){
    g.beginPath();g.strokeStyle=color;
    const lineX=x=>{g.moveTo(x+.5,0);g.lineTo(x+.5,guide.height);};
    const lineY=y=>{g.moveTo(0,y+.5);g.lineTo(guide.width,y+.5);};
    if(gap){for(let x=cx%gap;x<guide.width;x+=gap)lineX(x);for(let y=cy%gap;y<guide.height;y+=gap)lineY(y);}
    else{lineX(cx);lineY(cy);}
    g.stroke();
   }
  }
  const state=node('p','meta','시트를 불러오는 중입니다.'),index=node('span','meta'),strip=node('div','npc-spritesheet-frames');
  state.setAttribute('role','status');strip.setAttribute('role','group');strip.setAttribute('aria-label','프레임 선택');
  const zero=()=>({x:0,y:0,scaleX:100,scaleY:100});
  const changed=f=>f.x||f.y||f.scaleX!==100||f.scaleY!==100;
  const shifts=Array.from({length:sheet.frameCount},zero);
  const editable=typeof submit==='function'&&separate&&!target.derived&&validNpcSpriteFrameGeometry(sheet);
  const upscale=editable&&target.v2v&&target.variant==='quarter'&&!sheet.autoUpscaled&&!sheet.upscaleFactor&&
   w===512&&h===512&&sheet.frameCount===16?button('','2배 업스케일 요청'):null;
  const originalOrder=shifts.map((_,i)=>i),order=[...originalOrder];
  const scaleFields=node('div','npc-one-stop-actions');
  for(const [axis,label] of [['scaleX','가로 배율 (%)'],['scaleY','세로 배율 (%)']]){
   const field=node('label','npc-one-stop-field'),input=node('input');
   input.type='number';input.min='25';input.max='400';input.step='1';input.value='100';input.disabled=true;
   field.append(node('span','',label),input);scaleFields.append(field);
   on(input,'focus',()=>pause());
   const apply=clamp=>{
    if(locked()||!ready||!editable)return;
    const n=input.valueAsNumber;
    if(!clamp&&(!Number.isInteger(n)||n<25||n>400))return;
    pause();
    resize(axis,Number.isFinite(n)?Math.max(25,Math.min(400,Math.round(n))):shifts[selected()][axis]);
   };
   on(input,'input',()=>apply(false));on(input,'change',()=>{apply(true);input.value=String(shifts[selected()][axis]);});
   input.dataset.axis=axis;
  }
  scaleFields.hidden=!editable;
  let frame=0,interval=null,drag=null,ready=false,saving=false,armed=false,pending=null,awaiting=false,stale=false,promptDialog=null,upscaleSubmitted=false;
  const selected=()=>order[frame];
  const dirty=()=>order.length!==originalOrder.length||order.some((i,j)=>i!==j||changed(shifts[i]));
  const locked=()=>saving||pending!==null||awaiting||stale;
  function syncSave(){
   save.disabled=!ready||!editable||saving||awaiting||stale||(!pending&&!dirty())||(pending!==null&&pending.operation!=='apply');
   for(const input of scaleFields.querySelectorAll('input'))input.disabled=!ready||!editable||locked();
   back.disabled=!ready||!editable||locked()||frame===0;
   forward.disabled=!ready||!editable||locked()||frame===order.length-1;
   remove.disabled=!ready||!editable||locked()||order.length===1;
   redraw.disabled=!ready||!editable||saving||awaiting||stale||dirty()||pending?.operation==='apply'||pending?.operation==='upscale';
   if(upscale){upscale.disabled=!ready||saving||awaiting||stale||dirty()||upscaleSubmitted||(pending!==null&&pending.operation!=='upscale');
    upscale.title=dirty()?'편집을 저장하고 게시된 최신 시트를 다시 열어 주세요.':'저장된 프레임만 사용해 별도 시트 생성';}
  }
  preview.notice=latest=>{
   const nextSheet=latest.find(row=>row.key===target.rowId+'/'+target.variant)?.directions.find(d=>d.direction===target.direction)?.sheet;
   if(!separate||!nextSheet?.frames||JSON.stringify(nextSheet.frames)===JSON.stringify(sheet.frames))return;
   stale=true;draw();
   state.textContent='게시본이 갱신됐습니다. 닫고 다시 열면 최신 시트를 볼 수 있어요.';
  };
  const thumbs=shifts.map((_,i)=>{
   const b=button('npc-spritesheet-frame-choice','');b.setAttribute('aria-label',(i+1)+'번 프레임');
   const thumb=node('canvas'),scale=72/Math.max(w,h);
   thumb.width=Math.max(1,Math.round(w*scale));thumb.height=Math.max(1,Math.round(h*scale));
   b.append(thumb,node('span','',String(i+1)));strip.append(b);
   on(b,'click',()=>{pause();frame=order.indexOf(i);draw();canvas.focus();});return {b,thumb};
  });
  function render(context,i,x=0,y=0,cw=w,ch=h){
   const shift=shifts[i];
   const dw=Math.max(1,Math.round(w*shift.scaleX/100)),dh=Math.max(1,Math.round(h*shift.scaleY/100));
   const ox=Math.floor((w-dw)/2)+shift.x,oy=Math.floor((h-dh)/2)+shift.y;
   context.save();context.beginPath();context.rect(x,y,cw,ch);context.clip();
   context.imageSmoothingEnabled=target.variant!=='pixel'&&(dw!==w||dh!==h);
   context.drawImage(separate?images[i]:png,separate?0:(i%sheet.columns)*w,separate?0:Math.floor(i/sheet.columns)*h,w,h,
    x+ox*cw/w,y+oy*ch/h,dw*cw/w,dh*ch/h);context.restore();
  }
  function thumbAt(i){
   const {thumb}=thumbs[i],c=thumb.getContext('2d');
   if(c){c.clearRect(0,0,thumb.width,thumb.height);render(c,i,0,0,thumb.width,thumb.height);}
  }
  function draw(){
   if(!ready)return;
   ctx.clearRect(0,0,w,h);render(ctx,selected());
   const {x,y,scaleX,scaleY}=shifts[selected()];
   for(const input of scaleFields.querySelectorAll('input'))if(doc.activeElement!==input)input.value=String(shifts[selected()][input.dataset.axis]);
   index.textContent=(frame+1)+' / '+order.length+' · X '+x+' · Y '+y+'px'+(editable?' · '+scaleX+'% × '+scaleY+'%':'');
   thumbs.forEach(({b},i)=>b.setAttribute('aria-pressed',String(selected()===i)));
   reset.disabled=!editable||locked()||!changed(shifts[selected()]);syncSave();
  }
  function renderOrder(){
   strip.replaceChildren(...order.map((i,j)=>{
    const {b}=thumbs[i];b.setAttribute('aria-label',(j+1)+'번 프레임');b.lastElementChild.textContent=String(j+1);
    return b;
   }));
  }
  function draftChanged(){
   armed=false;setIcon(close,'close','닫기');
   state.textContent=dirty()?'변경사항을 모아 한 번에 적용할 수 있어요.':'변경사항이 없습니다.';
  }
  function reorder(delta){
   if(locked())return;
   const to=frame+delta;if(to<0||to>=order.length)return;
   pause();[order[frame],order[to]]=[order[to],order[frame]];frame=to;renderOrder();draftChanged();draw();canvas.focus();
  }
  on(back,'click',()=>reorder(-1));on(forward,'click',()=>reorder(1));
  on(remove,'click',()=>{
   if(locked()||order.length<=1)return;
   pause();order.splice(frame,1);frame=Math.min(frame,order.length-1);renderOrder();draftChanged();draw();canvas.focus();
  });
  function pause(){if(interval!==null)clearInterval(interval);interval=null;setIcon(play,'play','재생');}
  function start(){
   if(!ready||interval!==null)return;
   setIcon(play,'pause','일시정지');
   interval=setInterval(()=>{if(!doc.hidden){frame=(frame+1)%order.length;draw();}},1000/npcSpriteFps);
  }
  function move(x,y){
   if(!editable||locked())return;
   const clamp=(v,max)=>Math.max(-max,Math.min(max,Math.round(v)));
   x=clamp(x,w);y=clamp(y,h);
   const i=selected();if(shifts[i].x===x&&shifts[i].y===y)return;
   shifts[i]={...shifts[i],x,y};draftChanged();draw();thumbAt(i);
  }
  function resize(axis,value){
   const i=selected();if(shifts[i][axis]===value)return;
   shifts[i]={...shifts[i],[axis]:value};draftChanged();draw();thumbAt(i);
  }
  const step=n=>{pause();frame=(frame+n+order.length)%order.length;draw();};
  on(play,'click',()=>interval===null?start():pause());on(prev,'click',()=>step(-1));on(next,'click',()=>step(1));
  on(reset,'click',()=>{if(reset.disabled)return;pause();const i=selected();shifts[i]=zero();draftChanged();draw();thumbAt(i);});
  on(canvas,'pointerdown',e=>{
   if(!ready||!editable||locked()||e.button!==0||drag)return;
   pause();canvas.focus();canvas.setPointerCapture(e.pointerId);
   const rect=canvas.getBoundingClientRect();
   drag={id:e.pointerId,px:e.clientX,py:e.clientY,x:shifts[selected()].x,y:shifts[selected()].y,sx:w/rect.width,sy:h/rect.height};
  });
  on(canvas,'pointermove',e=>{
   if(!drag||e.pointerId!==drag.id)return;
   move(drag.x+(e.clientX-drag.px)*drag.sx,drag.y+(e.clientY-drag.py)*drag.sy);
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])on(canvas,event,e=>{if(e.pointerId===drag?.id)drag=null;});
  on(modal,'keydown',e=>{
   if(!ready||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||promptDialog?.open||e.target?.closest?.('input,textarea,select,[contenteditable]'))return;
   const key=e.key.toLowerCase(),direction=e.code==='KeyA'?-1:e.code==='KeyD'?1:key==='a'?-1:key==='d'?1:0;
   if(direction){e.preventDefault();step(direction);canvas.focus();return;}
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(!Array.isArray(delta))return;e.preventDefault();pause();
   const factor=e.shiftKey?10:1,{x,y}=shifts[selected()];move(x+factor*delta[0],y+factor*delta[1]);
  });
  function requestClose(){
   pause();
   if(saving)return;
   if((dirty()&&!awaiting||pending)&&!armed){armed=true;setIcon(close,'close','저장하지 않고 닫기');state.textContent='편집을 버리려면 닫기를 한 번 더 누르세요.';return;}
   modal.close();
  }
  on(close,'click',requestClose);on(modal,'cancel',e=>{e.preventDefault();requestClose();});
  const targetPath=[data.npc.id,'spritesheets',target.rowId,target.direction,target.variant,'frames'].join('/');
  const editionTarget=path=>({root:spriteUpdateRoot,kind:'spritesheet',path});
  function makeApply(){
   return {schemaVersion:fileUpdateSchema,projectId:data.projectId,target:editionTarget(targetPath),
    expected:sheet.sequenceEdit??{revision:1,officialRequestId:target.rowId},
    content:{basis:sheet.frames.map(f=>f.sha256),frames:order.map(index=>{
     const {x,y,scaleX,scaleY}=shifts[index];
     return {index,x,y,...(scaleX!==100||scaleY!==100?{scaleX,scaleY}:{})};
    })}};
  }
  function makeRedraw(i,motionPrompt){
   const src=sheet.frames[i];
   return {schemaVersion:spriteRedrawSchema,projectId:data.projectId,
    target:editionTarget(targetPath+'/'+(target.variant==='pixel'?'pixel':'raw')+'-'+i+'.png'),
    expected:src.editBasis,content:{sha256:src.sha256,previousSha256:sheet.frames[i-1]?.sha256??null,motionPrompt}};
  }
  async function sendChange(operation,requestType,payload){
   if(pending&&pending.operation!==operation)return;
   pending??={operation,request:{requestType,idempotencyKey:browserRequestId(),payload}};
   saving=true;draw();
   try{
    const res=await submit(pending.request),result=await res.json();
    if(res.ok&&(result?.status==='queued'||result?.status==='registered')&&(result.queueId||result.officialRequestId)){
     awaiting=operation!=='upscale';if(operation==='upscale')upscaleSubmitted=true;armed=false;setIcon(close,'close','닫기');pending=null;
     state.textContent=operation==='upscale'?'2배 업스케일 요청을 접수했습니다. 별도 시트로 게시됩니다.':operation==='apply'?'일괄 적용 요청을 접수했습니다. 게시가 끝나면 반영됩니다.':'선택 프레임 생성 요청을 접수했습니다. 게시가 끝나면 반영됩니다.';
     return true;
    }
    if([400,401,403,404,409].includes(res.status)){
     pending=null;state.textContent=res.status===409?'게시본이 바뀌었거나 요청이 충돌했습니다. 최신 시트를 다시 열어 주세요.':'요청이 거절되었습니다.';
     return false;
    }
    throw Error('RECEIPT_UNCERTAIN');
   }catch{state.textContent='접수 여부를 확인하지 못했습니다. 같은 버튼으로 재확인할 수 있어요.';return false;}
   finally{saving=false;draw();}
  }
  on(save,'click',()=>{
   if(save.disabled)return;
   pause();const payload=makeApply();
   if(!validFileUpdate(payload)){state.textContent='프레임 목록과 이동값을 확인해 주세요.';return;}
   void sendChange('apply',fileUpdateType,payload);
  });
  on(redraw,'click',()=>{
   if(redraw.disabled||promptDialog)return;
   pause();
   if(pending?.operation==='redraw'){void sendChange('redraw',spriteRedrawType,pending.request.payload);return;}
   const i=selected(),dlg=promptDialog=node('dialog','npc-one-stop-dialog'),form=node('form'),field=node('label','npc-one-stop-field');
   dlg.setAttribute('aria-label','선택 프레임 새로 뽑기');
   const input=node('textarea'),note=node('p','meta'),cancel=button('','닫기'),send=node('button','','생성 요청');
   input.required=true;input.maxLength=1000;input.rows=5;send.type='submit';note.setAttribute('role','status');
   field.append(node('span','','새 프레임 요청 사항'),input);
   const controls=node('div','npc-one-stop-actions');controls.append(cancel,send);
   form.append(field,node('p','meta',i===0?'첫 프레임이라 앞 프레임은 사용하지 않아요.':'바로 앞에 있는 게시 프레임을 참고해요.'),note,controls);
   dlg.append(node('h3','',(i+1)+'번 프레임 새로 뽑기'),form);modal.append(dlg);
   on(cancel,'click',()=>dlg.close());on(dlg,'cancel',e=>{if(saving)e.preventDefault();});
   on(dlg,'close',()=>{promptDialog=null;dlg.remove();if(redraw.isConnected&&!redraw.disabled)redraw.focus();else canvas.focus();});
   on(form,'submit',async e=>{
    e.preventDefault();if(saving||stale)return;
    const payload=makeRedraw(i,input.value.trim());
    if(!validSpriteRedraw(payload)){note.textContent='요청 사항을 2,000바이트 이내로 입력해 주세요.';return;}
    for(const el of [send,cancel,input])el.disabled=true;
    const accepted=await sendChange('redraw',spriteRedrawType,payload);
    if(accepted||pending?.operation==='redraw'){dlg.close();return;}
    for(const el of [send,cancel,input])el.disabled=false;
    note.textContent=state.textContent;
   });
   dlg.showModal();input.focus();
  });
  if(upscale)on(upscale,'click',()=>{
   if(upscale.disabled||promptDialog)return;
   pause();
   if(pending?.operation==='upscale'){void sendChange('upscale',npcSpriteUpscaleType,pending.request.payload);return;}
   const dlg=promptDialog=node('dialog','npc-one-stop-dialog');
   dlg.setAttribute('aria-label','2배 업스케일 요청');
   const form=node('form'),name=node('input'),field=node('label','npc-one-stop-field'),note=node('p','meta');
   const cancel=button('','닫기'),send=node('button','','별도 시트 생성 요청');
   name.required=true;name.maxLength=90;name.value=target.name.slice(0,85).trim()+' · 2배';send.type='submit';
   note.setAttribute('role','status');field.append(node('span','','결과 이름'),name);
   const controls=node('div','npc-one-stop-actions');controls.append(cancel,send);
   form.append(node('p','meta',labels[target.direction]+' 방향 · 저장된 16프레임 · 512 → 1024px · 원본 유지'),field,note,controls);
   dlg.append(node('h3','','2배 업스케일 요청'),form);modal.append(dlg);
   on(cancel,'click',()=>dlg.close());on(dlg,'cancel',e=>{if(saving)e.preventDefault();});
   on(dlg,'close',()=>{promptDialog=null;dlg.remove();if(upscale.isConnected&&!upscale.disabled)upscale.focus();});
   on(form,'submit',async e=>{
    e.preventDefault();if(saving||stale||dirty())return;
    const payload={schemaVersion:npcSpriteUpscaleSchema,projectId:data.projectId,npcId:data.npc.id,name:name.value.trim(),
     sourceItemId:target.rowId,direction:target.direction,sourceVariant:target.variant,sourceFrameSha256:sheet.frames.map(f=>f.sha256)};
    if(!validNpcSpriteUpscaleRequest(payload)){note.textContent='결과 이름과 저장된 프레임을 확인해 주세요.';return;}
    for(const el of [name,cancel,send])el.disabled=true;
    const accepted=await sendChange('upscale',npcSpriteUpscaleType,payload);
    if(accepted||pending?.operation==='upscale'){dlg.close();return;}
    for(const el of [name,cancel,send])el.disabled=false;
    note.textContent=state.textContent;
   });
   dlg.showModal();name.focus();
  });
  for(const control of [play,prev,next,save,reset,back,forward,remove,redraw,...(upscale?[upscale]:[]),...thumbs.map(t=>t.b)])control.disabled=true;
  let loaded=0;
  for(const [i,picture] of images.entries()){
   on(picture,'load',()=>{
    if(!ctx||picture.naturalWidth!==(separate?w:sheet.width)||picture.naturalHeight!==(separate?h:sheet.height)){state.textContent='프레임 크기를 확인할 수 없습니다.';return;}
    if(++loaded!==images.length)return;
    ready=true;for(const control of [play,prev,next,...thumbs.map(t=>t.b)])control.disabled=false;
    thumbs.forEach((_,i)=>thumbAt(i));renderOrder();draw();start();
    if(atlasDownload)atlasDownload.disabled=false;
    state.textContent=editable?'방향키로 위치 이동 · A/D로 프레임 전환 · 변경은 한 번에 적용':
      target.derived?'별도 게시된 2배 결과입니다. 원본 시트는 그대로 유지됩니다.':'이전 시트는 재생과 다운로드만 지원합니다.';
   });
   on(picture,'error',()=>{state.textContent='프레임 이미지를 불러오지 못했습니다.';});
  }
  const download=node('a','npc-spritesheet-icon');setIcon(download,'download',separate?'현재 프레임 다운로드':'원본 시트 다운로드');download.href=url;download.download=separate?'frame-1.png':'spritesheet.png';
  if(separate)on(download,'click',()=>{download.href=images[selected()].src;download.download='frame-'+(frame+1)+'.png';});
  const atlasDownload=target.derived&&separate&&sheet.frameCount===16?button('','4×4 시트 PNG'):null;
  if(atlasDownload)atlasDownload.disabled=true;
  if(atlasDownload)on(atlasDownload,'click',()=>{
   if(!ready||stale)return;
   const atlas=node('canvas');atlas.width=w*4;atlas.height=h*4;
   const paint=atlas.getContext('2d');if(!paint)return;
   images.forEach((frame,i)=>paint.drawImage(frame,i%4*w,Math.floor(i/4)*h));
   atlas.toBlob(blob=>{
    if(!blob||sig.aborted)return;
    const link=node('a'),objectUrl=URL.createObjectURL(blob);
    link.href=objectUrl;link.download='spritesheet-'+target.direction+'-2x.png';link.click();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
   },'image/png');
  });
  const actions=node('div','npc-one-stop-actions');
  actions.append(prev,play,next,back,forward,remove,reset,redraw,save,...(upscale?[upscale]:[]),download,...(atlasDownload?[atlasDownload]:[]),close);
  modal.setAttribute('aria-label',title+' 상세 편집');
  const actualSize='프레임 '+w+'×'+h+'px',sourceSize=validNpcSpriteSourceSize(sheet.sourceWidth,sheet.sourceHeight)?'원본 '+sheet.sourceWidth+'×'+sheet.sourceHeight+'px · ':'';
  const previewLabel=sourceSize+actualSize+' · '+sheet.frameCount+'프레임 · '+sheet.columns+'×'+sheet.rows+' · '+npcSpriteFps+'fps';
  const summary=node('p','meta',previewLabel+' · 200%');
  modal.append(node('h3','',title),summary,viewport,index,scaleFields,strip,state,actions);
  panel.append(modal);for(const [i,picture] of images.entries())picture.src=separate?sheetUrl(sheet.frames[i].url,data.npc.id,target.rowId,target.direction,target.variant,i):url;
  const browser=doc.defaultView;
  const chrome=[...modal.children].filter(element=>element!==viewport);
  const cssNumber=value=>Number.parseFloat(value)||0;
  function fitPreview(){
   if(!modal.open)return;
   const style=browser.getComputedStyle(modal),limit=browser.visualViewport?.height??browser.innerHeight;
   const chromeHeight=chrome.reduce((height,element)=>{
    const style=browser.getComputedStyle(element);
    return height+(style.display==='none'?0:element.getBoundingClientRect().height+cssNumber(style.marginTop)+cssNumber(style.marginBottom));
   },0);
   const vertical=limit-32-chromeHeight-cssNumber(style.paddingTop)-cssNumber(style.paddingBottom)-
    cssNumber(style.borderTopWidth)-cssNumber(style.borderBottomWidth)-2;
   const scale=Math.min(2,viewport.clientWidth/w,Math.max(1,vertical)/h);
   if(scale<=0)return;
   stage.style.width=Math.floor(w*scale)+'px';stage.style.height=Math.max(1,Math.floor(h*scale))+'px';
   const label=previewLabel+' · '+Math.round(scale*100)+'%';
   if(summary.textContent!==label)summary.textContent=label;
  }
  const observer=typeof browser?.ResizeObserver==='function'?new browser.ResizeObserver(fitPreview):null;
  for(const element of chrome)observer?.observe(element);
  on(browser,'resize',fitPreview);if(browser.visualViewport)on(browser.visualViewport,'resize',fitPreview);
  modal.addEventListener('close',()=>{observer?.disconnect();pause();if(promptDialog?.open)promptDialog.close();closed.abort();preview=null;modal.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  modal.showModal();fitPreview();canvas.focus();
 }
 function openRequest({direction,row,trigger,sheet}={}){
  if(dialog?.open)return;
  if(dialog){dialog.remove();dialog=null;}
  const portraits=spritePortraitChoices(availableData),v2vPortraits=spriteV2vPortraitChoices(availableData),
   animations=spriteV2vChoices(availableData);
  const title=direction?labels[direction]+' 방향 재생성':'SpriteSheet 신규 생성';
  const modal=dialog=node('dialog','npc-one-stop-dialog npc-spritesheet-request');
  const header=node('header','npc-i2v-preview-header'),heading=node('h2','',title);
  heading.id='npc-spritesheet-request-title';modal.setAttribute('aria-labelledby',heading.id);header.append(heading);
  const form=node('form'),name=node('input'),portrait=node('select'),prompt=node('textarea');
  const mode=node('select'),v2v=node('select'),frameCount=node('select');
  for(const [count,label] of [[16,'16프레임 · 4×4'],[12,'12프레임 · 4×3'],[9,'9프레임 · 3×3']]){
   const o=node('option','',label);o.value=String(count);frameCount.append(o);
  }
  frameCount.value=String(direction&&sheet?.autoUpscaled?sheet.columns*sheet.rows:16);
  for(const [value,label] of [['portrait','포트레이트 + 동작 요청'],['v2v','기존 V2V 선택']]){
   const o=node('option','',label);o.value=value;mode.append(o);
  }
  if(!animations.length){const o=node('option','','완료된 8방향 축소 V2V가 없습니다.');o.value='';v2v.append(o);}
  for(const item of animations){const o=node('option','',item.name);o.value=item.id;v2v.append(o);}
  const quarter=node('input'),pixel=node('input');for(const input of [quarter,pixel]){input.type='checkbox';input.checked=true;}
  name.required=true;name.maxLength=90;portrait.required=true;prompt.required=true;prompt.maxLength=1000;prompt.rows=6;
  const field=(label,control)=>{const el=node('label','prop-form-field');el.append(node('span','',label),control);return el;};
  const results=node('fieldset','npc-spritesheet-results');
  const formats=node('div','npc-spritesheet-results-options');
  for(const [input,label] of [[quarter,'축소'],[pixel,'픽셀']]){
   const option=node('label');option.append(input,node('span','',label));formats.append(option);
  }
  results.append(node('legend','','결과 형식'),formats);
  const note=node('p','meta');note.setAttribute('role','status');
  const promptLimit=node('p','meta','동작 요청은 최대 2,000바이트까지 입력할 수 있어요.');
  const portraitField=field('방향 포트레이트',portrait),promptField=field('동작 요청 사항',prompt),v2vField=field('V2V 애니메이션',v2v);
  const info=node('p','meta'),grid=field('V2V 프레임 수',frameCount);
  if(row){
   name.value=row.name;prompt.value=row.motionPrompt??'';mode.value=row.v2vItemId?'v2v':'portrait';
   if(row.v2vItemId)v2v.value=row.v2vItemId;
   quarter.checked=row.variant==='quarter';pixel.checked=row.variant==='pixel';
  }
  const cancel=button('','닫기'),send=node('button','npc-one-stop-submit','생성 요청');send.type='submit';
  const intake=createNpcOneStopIntake(submit,{requestType:npcSpriteType});let sending=false;
  cancel.addEventListener('click',()=>modal.close());
  modal.addEventListener('cancel',event=>{if(sending)event.preventDefault();});
  function sync(){
   const fromV2v=mode.value==='v2v';
   send.disabled=sending||!portrait.value||(direction&&portrait.value!==row.portraitName)||(fromV2v?!v2v.value:(!quarter.checked&&!pixel.checked));
  }
  function changeMode(){
   const fromV2v=mode.value==='v2v',sources=fromV2v?v2vPortraits:portraits;
   const options=sources.map(row=>{const o=node('option','',row.name);o.value=row.id;return o;});
   if(!options.length){const o=node('option','',fromV2v?'게시된 기준 포트레이트가 없습니다.':'완료된 방향 포트레이트가 없습니다.');o.value='';options.push(o);}
   portrait.replaceChildren(...options);
   portraitField.firstElementChild.textContent=fromV2v?'기준 포트레이트 원본':'방향 포트레이트';
   grid.hidden=!fromV2v;frameCount.disabled=!fromV2v||Boolean(direction);
   v2vField.hidden=!fromV2v;v2v.disabled=!fromV2v;v2v.required=fromV2v;
   promptField.hidden=fromV2v;prompt.disabled=fromV2v;prompt.required=!fromV2v;
   results.hidden=fromV2v;promptLimit.hidden=fromV2v;
   describe();
   if(fromV2v&&!name.value.trim())name.value=animations.find(x=>x.id===v2v.value)?.name.replace(/\s*·\s*축소$/u,'')??'';
   sync();
  }
  function describe(){
   const count=Number(frameCount.value);
   info.textContent=direction?labels[direction]+' 방향만 생성합니다. 완료되면 이 방향의 선택한 형식만 교체합니다.':mode.value==='v2v'?'방향마다 '+npcSpriteV2vAtlas(count).join('×')+' 시트 한 장을 생성하고, 2배 업스케일 한 번으로 '+npcSpriteV2vAtlas(count,2).join('×')+' 결과를 별도로 저장합니다.':'방향당 16프레임 · 4열×4행 · 한 요청으로 8방향 생성';
  }
  mode.addEventListener('change',changeMode);
  frameCount.addEventListener('change',describe);
  v2v.addEventListener('change',()=>{name.value=animations.find(x=>x.id===v2v.value)?.name.replace(/\s*·\s*축소$/u,'')??'';sync();});
  portrait.addEventListener('change',sync);
  quarter.addEventListener('change',sync);pixel.addEventListener('change',sync);
  prompt.addEventListener('input',()=>{
   const n=new TextEncoder().encode(prompt.value.trim()).length;
   promptLimit.textContent=n.toLocaleString('ko-KR')+' / 2,000바이트';
   prompt.setCustomValidity(n>spriteMotionPromptByteLimit?'동작 요청을 2,000바이트 이하로 줄여 주세요.':'');
  });
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(sending||send.disabled)return;
   const fromV2v=mode.value==='v2v';
   const values={schemaVersion:npcSpriteSchema,projectId:data.projectId,npcId:data.npc.id,name:name.value.trim(),portraitName:portrait.value,
    ...(direction?{selectedDirection:direction,replaceItemId:row.id,expectedFrameSha256:sheet.frames.map(f=>f.sha256)}:{}),...(fromV2v?{v2vItemId:v2v.value,v2vFrameCount:Number(frameCount.value)}:{variants:npcSpriteVariants.filter((_,i)=>[quarter,pixel][i].checked),motionPrompt:prompt.value.trim()})};
   if(!validNpcSpriteRequest(values)){note.textContent='이름, 포트레이트, 결과 형식 및 동작 요청 사항을 확인하세요.';return;}
   sending=true;send.disabled=true;cancel.disabled=true;
   try{
    const result=await intake.send(()=>values);
    if(result){status.textContent=direction?labels[direction]+' 방향 재생성 요청을 접수했습니다.':'SpriteSheet 생성 요청을 접수했습니다. 8방향 결과가 준비되는 대로 게시됩니다.';modal.close();return;}
   }catch(error){note.textContent=error.definitive?'요청 입력을 다시 확인하세요.':'접수 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도할 수 있습니다.';}
   finally{
    sending=false;cancel.disabled=false;
    for(const control of [name,portrait,mode,v2v,frameCount,prompt,quarter,pixel])control.disabled=Boolean(direction)||intake.waitingConfirmation||(fromV2v&&control===prompt)||(!fromV2v&&(control===v2v||control===frameCount));
    sync();
   }
  });
  const basics=node('div','one-stop-location npc-spritesheet-request-fields');
  basics.append(field('이름',name),field('생성 방식',mode),v2vField,grid,portraitField);
  const actions=node('footer','npc-spritesheet-request-actions');actions.append(cancel,send);
  form.append(basics,results,promptField,promptLimit,info,note,actions);
  changeMode();
  if(row&&[...portrait.options].some(o=>o.value===row.portraitName)){portrait.value=row.portraitName;sync();}
  if(direction)for(const control of [name,portrait,mode,v2v,frameCount,prompt,quarter,pixel])control.disabled=true;
  modal.append(header,form);panel.append(modal);
  modal.addEventListener('close',()=>{if(dialog!==modal)return;dialog=null;modal.remove();const returnTo=trigger??create;if(returnTo?.isConnected)returnTo.focus();},{once:true});
  modal.showModal();name.focus();
 }
 create?.addEventListener('click',openRequest,{signal:life});
 const stamp=list=>JSON.stringify(list.map(row=>[row.key,row.name,row.motionPrompt,row.directions.map(d=>[d.direction,d.sheet])]));
 async function tick(){
  if(doc.hidden||life.aborted||reading)return;reading=true;
  try{
   const latest=await readLatest(life);if(life.aborted)return;
   availableData=latest;const next=npcSpriteRosterRows(latest);if(stamp(roster)===stamp(next))return;
   // A variant missing just one direction must not hide a different variant's progress.
   for(const row of roster){
    const i=next.findIndex(x=>x.key===row.key);if(i<0)continue;
    const known=new Map(row.directions.map(d=>[d.direction,d]));
    for(const direction of next[i].directions)known.set(direction.direction,direction);
    next[i]={...next[i],directions:[...known.values()]};
   }
   if(stamp(roster)===stamp(next))return;
   roster=next;preview?.notice?.(next);const previous=current;current=next.find(row=>row.key===current?.key)??next[0];draw();
   if(stamp(previous?[previous]:[])!==stamp(current?[current]:[]))show(current,{keepPreview:true});
  }catch{/* A transient read is not a request or publication failure. */}
  finally{reading=false;}
 }
 const timer=typeof readLatest==='function'?setInterval(()=>void tick(),20_000):null;
 if(timer!==null)window.addEventListener('focus',()=>void tick(),{signal:life});
 draw();show(current);
 return ()=>{if(timer!==null)clearInterval(timer);if(dialog?.open)dialog.close();if(preview?.open)preview.close();local.abort();};
}
