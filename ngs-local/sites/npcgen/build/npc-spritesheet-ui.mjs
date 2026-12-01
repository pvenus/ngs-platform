import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent} from './catalog-roster-edit.mjs';
import {createNpcOneStopIntake} from './local-npc-one-stop-ui.mjs';
import {npcSpriteType,npcSpriteSchema,npcSpriteId,npcSpritePortrait,npcSpriteVariants,npcSpriteFps,spriteMotionPromptByteLimit,validNpcSpriteRequest} from './npc-spritesheet-contract.mjs';

const labels={n:'북',ne:'북동',e:'동',se:'남동',s:'남',sw:'남서',w:'서',nw:'북서'};
const grid=['nw','n','ne','w',null,'e','sw','s','se'];
const variantLabels={quarter:'축소',pixel:'픽셀'};
const six=['n','ne','se','s','sw','nw'];
const sheetUrl=(value,npcId,key,direction,variant)=>{
 if(typeof value!=='string'||!value.startsWith('/api/npc-workspace?'))return null;
 try{
  const u=new URL(value,location.origin);
  return u.origin===location.origin&&u.pathname==='/api/npc-workspace'&&u.searchParams.get('projectId')==='binari'&&
    u.searchParams.get('npcId')===npcId&&u.searchParams.get('media')===['spritesheet',key,direction,variant].join('/')&&
    /^[a-f0-9]{64}$/u.test(u.searchParams.get('sha256')??'')?value:null;
 }catch{return null;}
};

export function spritePortraitChoices(data){
 const available=new Map();
 for(const row of data.i2vPortraits??[]){
  if(row.stage!=='original'||typeof row.sourceId!=='string'||!six.includes(row.direction))continue;
  if(!available.has(row.sourceId))available.set(row.sourceId,new Set());
  available.get(row.sourceId).add(row.direction);
 }
 return (data.eightWayReferences??[]).filter(row=>typeof row.id==='string'&&npcSpritePortrait.test(row.id)&&available.get(row.id)?.size===6);
}

export function mountNpcSpritesheet(data,panel,signal,{submit,refresh,readLatest,selection}={}){
 const doc=panel.ownerDocument,local=new AbortController(),life=AbortSignal.any([signal,local.signal]);
 const node=(tag,cls,value)=>{const el=doc.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;};
 const button=(cls,title)=>{const b=node('button',cls,title);b.type='button';return b;};
 const {rows,tools,viewer}=mountCatalogMediaSplit(panel,{kind:'npc-spritesheet'});
 const owner=node('section','npc-animation-catalog-detail');owner.id='npc-spritesheet-catalog-detail';viewer.append(owner);
 let dialog=null,preview=null,reading=false,selectedVariant;
 let availableData=data;
 const choices=d=>(d.spriteAnimations??[]).filter(row=>typeof row.id==='string'&&npcSpriteId.test(row.id)&&typeof row.name==='string'&&row.name.trim()&&Array.isArray(row.variants)&&row.variants.length).map(row=>({...row,title:row.name}));
 let roster=choices(data),current=roster.find(row=>row.id===selection?.selectedSprite)??roster[0];
 const links=new Map(),create=typeof submit==='function'&&data.projectId==='binari'?button('','+'):null;
 const status=node('p','meta');status.setAttribute('role','status');panel.append(status);
 const layout=mountCatalogRosterLayout({items:rows,tools,signal:life,modalOwner:panel,onChange:draw,
  searchLabel:'SpriteSheet 검색',searchId:'npc-spritesheet-search',searchKey:'ngs:npc-spritesheet-search:'+data.npc.id,
  create:create?()=>create:undefined,createLabel:'SpriteSheet 신규 생성',refresh,
 });
 function draw(){
  links.clear();
  const visible=layout.page(searchCatalogRoster(roster,layout.query,['title','portraitLabel']),current?.id);
  layout.replace(visible.length?visible.map(row=>{
   const {entry,link}=layout.row({id:row.id,title:row.title,subtitle:[row.portraitLabel,row.directions.length+'/8 방향'].filter(Boolean).join(' · '),current:row===current,href:'#'+owner.id});
   link.classList.add('cinematic-animation-select');entry.classList.add('cinematic-version');link.setAttribute('aria-controls',owner.id);links.set(row.id,link);
   link.addEventListener('click',event=>{
    if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();if(row!==current)show(row);
   },{signal:life});
   return entry;
  }):[node('li','meta',layout.query.trim()?'검색 결과가 없습니다.':'게시된 SpriteSheet가 없습니다.')]);
 }
 function show(row,{keepPreview=false}={}){
  if(!keepPreview&&preview?.open)preview.close();
  current=row;for(const [id,link] of links)setCatalogRosterCurrent(link,id===row?.id);
  if(selection)selection.selectedSprite=row?.id;
  if(!row){owner.replaceChildren(node('p','meta','왼쪽 목록에서 SpriteSheet를 선택하세요.'));return;}
  selectedVariant=row.variants.includes(selectedVariant)?selectedVariant:row.variants[0];
  const heading=node('div','prop-panel-heading cinematic-preview-heading'),select=node('select','npc-portrait-reference');
  select.setAttribute('aria-label','SpriteSheet 결과 형식');
  for(const variant of row.variants){const o=node('option','',variantLabels[variant]);o.value=variant;select.append(o);}
  select.value=selectedVariant;heading.append(node('h4','npc-media-heading',row.name),select);
  const compass=node('div','npc-portrait-compass npc-spritesheet-compass');
  compass.setAttribute('role','group');compass.setAttribute('aria-label','8방향 SpriteSheet');
  const notes=node('details','npc-i2v-metadata');notes.append(node('summary','','동작 요청 사항'),node('p','npc-i2v-prompt',row.motionPrompt));
  owner.replaceChildren(heading,node('p','meta',row.portraitLabel+' · '+row.directions.length+'/8 방향 게시'),compass,notes);
  function paint(){
   compass.replaceChildren(...grid.map(direction=>{
    if(!direction)return node('div','npc-spritesheet-compass-center');
    const d=row.directions.find(value=>value.direction===direction),sheet=d?.artifacts?.[select.value],url=sheet&&sheetUrl(sheet.url,data.npc.id,row.id,direction,select.value);
    const label=labels[direction],tile=node('figure','npc-portrait-card npc-portrait-direction npc-spritesheet-tile');
    tile.dataset.direction=direction;const art=node('div','npc-portrait-art'),caption=node('figcaption','',label);
    if(url){
     const image=node('img');image.src=url;image.alt=[row.title,label,variantLabels[select.value]].join(' · ');image.loading='lazy';image.decoding='async';
     const open=button('npc-spritesheet-open');open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-label',image.alt+' 자세히 보기');const first=node('span','npc-spritesheet-first');
     first.style.aspectRatio=String(sheet.width/sheet.columns)+' / '+String(sheet.height/sheet.rows);
     image.style.width=(sheet.columns*100)+'%';first.append(image);open.append(first);
     open.addEventListener('click',()=>openPreview(open,sheet,url,image.alt),{signal:life});art.append(open);
    }else art.append(node('span','meta','미게시'));
    tile.append(art,caption);return tile;
   }));
  }
  select.addEventListener('change',()=>{selectedVariant=select.value;paint();},{signal:life});
  paint();
 }
 function openPreview(trigger,sheet,url,title){
  if(preview)return;
  const modal=preview=node('dialog','npc-i2v-preview-dialog npc-spritesheet-editor');
  const closed=new AbortController(),sig=AbortSignal.any([life,closed.signal]);
  const on=(el,event,fn)=>el.addEventListener(event,fn,{signal:sig});
  const close=button('','닫기'),play=button('','재생'),prev=button('','이전 프레임'),next=button('','다음 프레임');
  const reset=button('','현재 프레임 되돌리기'),save=button('','수정본 PNG 저장');
  const w=sheet.width/sheet.columns,h=sheet.height/sheet.rows;
  const canvas=node('canvas','npc-spritesheet-preview npc-spritesheet-edit-canvas');
  canvas.width=w;canvas.height=h;canvas.tabIndex=0;
  canvas.setAttribute('aria-label','프레임 편집 캔버스. 드래그 또는 방향키로 이동');
  const ctx=canvas.getContext('2d'),png=new Image();
  const state=node('p','meta','시트를 불러오는 중입니다.'),index=node('span','meta'),strip=node('div','npc-spritesheet-frames');
  state.setAttribute('role','status');strip.setAttribute('role','group');strip.setAttribute('aria-label','프레임 선택');
  const shifts=Array.from({length:sheet.frameCount},()=>({x:0,y:0}));
  let frame=0,interval=null,drag=null,ready=false,saving=false,armed=false,revision=0,savedRevision=0;
  const thumbs=shifts.map((_,i)=>{
   const b=button('npc-spritesheet-frame-choice','');b.setAttribute('aria-label',(i+1)+'번 프레임');
   const thumb=node('canvas');thumb.width=72;thumb.height=Math.round(72*h/w);
   b.append(thumb,node('span','',String(i+1)));strip.append(b);
   on(b,'click',()=>{pause();frame=i;draw();});return {b,thumb};
  });
  function render(context,i,x=0,y=0,cw=w,ch=h){
   const shift=shifts[i];
   context.save();context.beginPath();context.rect(x,y,cw,ch);context.clip();context.imageSmoothingEnabled=false;
   context.drawImage(png,(i%sheet.columns)*w,Math.floor(i/sheet.columns)*h,w,h,
    x+shift.x*cw/w,y+shift.y*ch/h,cw,ch);context.restore();
  }
  function thumbAt(i){
   const {thumb}=thumbs[i],c=thumb.getContext('2d');
   if(c){c.clearRect(0,0,thumb.width,thumb.height);render(c,i,0,0,thumb.width,thumb.height);}
  }
  function draw(){
   if(!ready)return;
   ctx.clearRect(0,0,w,h);render(ctx,frame);
   const {x,y}=shifts[frame];
   index.textContent=(frame+1)+' / '+sheet.frameCount+' · X '+x+' · Y '+y+'px';
   thumbs.forEach(({b},i)=>b.setAttribute('aria-pressed',String(frame===i)));
   reset.disabled=x===0&&y===0;
  }
  function pause(){if(interval!==null)clearInterval(interval);interval=null;play.textContent='재생';}
  function start(){
   if(!ready||interval!==null)return;
   play.textContent='일시정지';
   interval=setInterval(()=>{if(!doc.hidden){frame=(frame+1)%shifts.length;draw();}},1000/npcSpriteFps);
  }
  function move(x,y){
   const clamp=(v,max)=>Math.max(-max,Math.min(max,Math.round(v)));
   x=clamp(x,w);y=clamp(y,h);
   if(shifts[frame].x===x&&shifts[frame].y===y)return;
   shifts[frame]={x,y};revision++;armed=false;close.textContent='닫기';
   draw();thumbAt(frame);state.textContent='아직 저장하지 않은 위치 변경이 있습니다.';
  }
  const step=n=>{pause();frame=(frame+n+shifts.length)%shifts.length;draw();};
  on(play,'click',()=>interval===null?start():pause());on(prev,'click',()=>step(-1));on(next,'click',()=>step(1));
  on(reset,'click',()=>{pause();move(0,0);});
  on(canvas,'pointerdown',e=>{
   if(!ready||e.button!==0||drag)return;
   pause();canvas.focus();canvas.setPointerCapture(e.pointerId);
   const rect=canvas.getBoundingClientRect();
   drag={id:e.pointerId,px:e.clientX,py:e.clientY,x:shifts[frame].x,y:shifts[frame].y,sx:w/rect.width,sy:h/rect.height};
  });
  on(canvas,'pointermove',e=>{
   if(!drag||e.pointerId!==drag.id)return;
   move(drag.x+(e.clientX-drag.px)*drag.sx,drag.y+(e.clientY-drag.py)*drag.sy);
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])on(canvas,event,e=>{if(e.pointerId===drag?.id)drag=null;});
  on(canvas,'keydown',e=>{
   if(!ready)return;
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
   if(!Array.isArray(delta))return;e.preventDefault();pause();
   const factor=e.shiftKey?10:1,{x,y}=shifts[frame];move(x+factor*delta[0],y+factor*delta[1]);
  });
  function requestClose(){
   pause();
   if(saving)return;
   if(revision!==savedRevision&&!armed){armed=true;close.textContent='저장하지 않고 닫기';state.textContent='편집을 버리려면 닫기를 한 번 더 누르세요.';return;}
   modal.close();
  }
  on(close,'click',requestClose);on(modal,'cancel',e=>{e.preventDefault();requestClose();});
  on(save,'click',()=>{
   if(!ready||saving)return;pause();saving=true;save.disabled=true;
   const edited=revision,atlas=node('canvas');atlas.width=sheet.width;atlas.height=sheet.height;
   const c=atlas.getContext('2d');
   if(!c){saving=false;save.disabled=false;state.textContent='PNG를 만들지 못했습니다.';return;}
   for(let i=0;i<shifts.length;i++)render(c,i,i%sheet.columns*w,Math.floor(i/sheet.columns)*h);
   atlas.toBlob(blob=>{
    if(sig.aborted)return;
    saving=false;save.disabled=false;
    if(!blob){state.textContent='PNG를 만들지 못했습니다.';return;}
    const link=node('a'),objectUrl=URL.createObjectURL(blob);
    link.href=objectUrl;link.download=title.replaceAll(/[^\p{L}\p{N} _·.-]/gu,'_').slice(0,100)+'-edited.png';
    link.hidden=true;modal.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(objectUrl),30000);
    savedRevision=edited;armed=false;close.textContent='닫기';
    state.textContent=revision===edited?'수정한 전체 시트를 PNG로 내보냈습니다. 원본은 그대로입니다.':'내보낸 이후의 변경은 아직 저장하지 않았습니다.';
   },'image/png');
  });
  for(const control of [play,prev,next,save,reset,...thumbs.map(t=>t.b)])control.disabled=true;
  on(png,'load',()=>{
   if(!ctx||png.naturalWidth!==sheet.width||png.naturalHeight!==sheet.height){state.textContent='시트 크기를 확인할 수 없습니다.';return;}
   ready=true;for(const control of [play,prev,next,save,...thumbs.map(t=>t.b)])control.disabled=false;
   thumbs.forEach((_,i)=>thumbAt(i));draw();start();
   state.textContent='프레임을 선택하고 드래그하거나 방향키로 옮길 수 있어요. 저장하면 전체 시트를 한 번에 내보냅니다.';
  });
  on(png,'error',()=>{state.textContent='시트 이미지를 불러오지 못했습니다.';});
  const download=node('a','','원본 시트 다운로드');download.href=url;download.download='spritesheet.png';
  const actions=node('div','npc-one-stop-actions');actions.append(prev,play,next,reset,save,download,close);
  modal.setAttribute('aria-label',title+' 상세 편집');
  modal.append(node('h3','',title),node('p','meta',sheet.frameCount+'프레임 · '+sheet.columns+'×'+sheet.rows+' · '+npcSpriteFps+'fps'),canvas,index,strip,state,actions);
  panel.append(modal);png.src=url;
  modal.addEventListener('close',()=>{pause();closed.abort();preview=null;modal.remove();if(trigger.isConnected)trigger.focus();},{once:true});
  modal.showModal();close.focus();
 }
 function openRequest(){
  if(dialog)return;
  const sources=spritePortraitChoices(availableData);
  const modal=dialog=node('dialog','npc-one-stop-dialog');modal.setAttribute('aria-label','SpriteSheet 신규 생성');
  const form=node('form'),name=node('input'),portrait=node('select'),prompt=node('textarea');
  const quarter=node('input'),pixel=node('input');for(const input of [quarter,pixel]){input.type='checkbox';input.checked=true;}
  name.required=true;name.maxLength=90;portrait.required=true;prompt.required=true;prompt.maxLength=1000;prompt.rows=6;
  if(!sources.length){const empty=node('option','','완료된 방향 포트레이트가 없습니다.');empty.value='';portrait.append(empty);}
  for(const row of sources){const o=node('option','',row.name);o.value=row.id;portrait.append(o);}
  const field=(label,control)=>{const el=node('label','npc-one-stop-field');el.append(node('span','',label),control);return el;};
  const results=node('fieldset');results.append(node('legend','','결과 형식'),field('축소',quarter),field('픽셀',pixel));
  const note=node('p','meta');note.setAttribute('role','status');
  const promptLimit=node('p','meta','동작 요청은 최대 2,000바이트까지 입력할 수 있어요.');
  const cancel=button('','닫기'),send=node('button','','생성 요청');send.type='submit';send.disabled=!sources.length;
  const intake=createNpcOneStopIntake(submit,{requestType:npcSpriteType});let sending=false;
  cancel.addEventListener('click',()=>modal.close());
  modal.addEventListener('cancel',event=>{if(sending)event.preventDefault();});
  function sync(){send.disabled=sending||!sources.length||(!quarter.checked&&!pixel.checked);}
  quarter.addEventListener('change',sync);pixel.addEventListener('change',sync);
  prompt.addEventListener('input',()=>{
   const n=new TextEncoder().encode(prompt.value.trim()).length;
   promptLimit.textContent=n.toLocaleString('ko-KR')+' / 2,000바이트';
   prompt.setCustomValidity(n>spriteMotionPromptByteLimit?'동작 요청을 2,000바이트 이하로 줄여 주세요.':'');
  });
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(sending||send.disabled)return;
   const values={schemaVersion:npcSpriteSchema,projectId:data.projectId,npcId:data.npc.id,name:name.value.trim(),portraitName:portrait.value,
    variants:npcSpriteVariants.filter((_,i)=>[quarter,pixel][i].checked),motionPrompt:prompt.value.trim()};
   if(!validNpcSpriteRequest(values)){note.textContent='이름, 포트레이트, 결과 형식 및 동작 요청 사항을 확인하세요.';return;}
   sending=true;send.disabled=true;cancel.disabled=true;
   try{
    const result=await intake.send(()=>values);
    if(result){status.textContent='SpriteSheet 생성 요청을 접수했습니다. 8방향이 차례로 게시됩니다.';modal.close();return;}
   }catch(error){note.textContent=error.definitive?'요청 입력을 다시 확인하세요.':'접수 여부를 확인하지 못했습니다. 같은 요청으로 다시 시도할 수 있습니다.';}
   finally{
    sending=false;cancel.disabled=false;
    for(const control of [name,portrait,prompt,quarter,pixel])control.disabled=intake.waitingConfirmation;
    sync();
   }
  });
  const actions=node('div','npc-one-stop-actions');actions.append(cancel,send);
  form.append(field('이름',name),field('방향 포트레이트',portrait),results,field('동작 요청 사항',prompt),
   promptLimit,node('p','meta','방향당 9프레임 · 3×3 · 칸당 448×352px'),node('p','meta','원본 방향 포트레이트 6종이 확인된 전투·대기·사용자 포트레이트만 선택할 수 있어요. 한 번의 요청으로 8방향을 차례로 생성합니다.'),note,actions);
  modal.append(node('h3','','SpriteSheet 신규 생성'),form);panel.append(modal);
  modal.addEventListener('close',()=>{dialog=null;modal.remove();if(create?.isConnected)create.focus();},{once:true});
  modal.showModal();name.focus();
 }
 create?.addEventListener('click',openRequest,{signal:life});
 const stamp=list=>JSON.stringify(list.map(row=>[row.id,row.directions.map(d=>[d.direction,d.artifacts])]));
 async function tick(){
  if(doc.hidden||life.aborted||reading)return;reading=true;
  try{
   const latest=await readLatest(life);if(life.aborted)return;
   availableData=latest;const next=choices(latest);if(stamp(roster)===stamp(next))return;
   // A temporary replica read should not replace a previously verified sheet.
   for(const row of roster){const i=next.findIndex(x=>x.id===row.id);if(i>=0&&next[i].directions.length<row.directions.length)next[i]=row;}
   if(stamp(roster)===stamp(next))return;
   roster=next;const previous=current;current=next.find(row=>row.id===current?.id)??next[0];draw();
   if(stamp(previous?[previous]:[])!==stamp(current?[current]:[]))show(current,{keepPreview:true});
  }catch{/* A transient read is not a request or publication failure. */}
  finally{reading=false;}
 }
 const timer=typeof readLatest==='function'?setInterval(()=>void tick(),20_000):null;
 if(timer!==null)window.addEventListener('focus',()=>void tick(),{signal:life});
 draw();show(current);
 return ()=>{if(timer!==null)clearInterval(timer);if(dialog?.open)dialog.close();if(preview?.open)preview.close();local.abort();};
}
