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
 function show(row){
  if(preview?.open)preview.close();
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
     const open=button('npc-spritesheet-open');open.setAttribute('aria-haspopup','dialog');open.setAttribute('aria-label',image.alt+' 자세히 보기');open.append(image);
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
  const modal=preview=node('dialog','npc-i2v-preview-dialog'),close=button('','닫기');
  modal.setAttribute('aria-label',title);
  close.addEventListener('click',()=>modal.close());
  const info=node('p','meta',sheet.frameCount+'프레임 · '+sheet.columns+'×'+sheet.rows+' · '+sheet.width+'×'+sheet.height+'px');
  const png=node('img','npc-spritesheet-preview');png.src=url;png.alt=title;
  const download=node('a','','PNG 저장');download.href=url;download.download='spritesheet.png';
  const canvas=node('canvas','npc-spritesheet-preview'),playback=button('','프레임 재생');
  canvas.hidden=true;canvas.width=sheet.width/sheet.columns;canvas.height=sheet.height/sheet.rows;
  canvas.setAttribute('aria-label',title+' '+npcSpriteFps+'fps 반복 미리보기');
  const ctx=canvas.getContext('2d');let interval=null,frame=0;
  function stop(){if(interval!==null)clearInterval(interval);interval=null;canvas.hidden=true;png.hidden=false;playback.textContent='프레임 재생';}
  function drawFrame(){
   if(doc.hidden)return;
   const w=canvas.width,h=canvas.height;
   ctx.clearRect(0,0,w,h);
   ctx.drawImage(png,(frame%sheet.columns)*w,Math.floor(frame/sheet.columns)*h,w,h,0,0,w,h);
   frame=(frame+1)%sheet.frameCount;
  }
  const updatePlayable=()=>{playback.disabled=!png.complete||png.naturalWidth!==sheet.width||png.naturalHeight!==sheet.height||!ctx;};
  updatePlayable();png.addEventListener('load',updatePlayable,{once:true,signal:life});
  png.addEventListener('error',updatePlayable,{once:true,signal:life});
  playback.addEventListener('click',()=>{
   if(interval!==null){stop();return;}
   frame=0;png.hidden=true;canvas.hidden=false;playback.textContent='시트 보기';drawFrame();interval=setInterval(drawFrame,1000/npcSpriteFps);
  },{signal:life});
  const actions=node('div','npc-one-stop-actions');actions.append(playback,download,close);
  modal.append(node('h3','',title),info,png,canvas,actions);panel.append(modal);
  modal.addEventListener('close',()=>{stop();preview=null;modal.remove();if(trigger.isConnected)trigger.focus();},{once:true});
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
   if(stamp(previous?[previous]:[])!==stamp(current?[current]:[]))show(current);
  }catch{/* A transient read is not a request or publication failure. */}
  finally{reading=false;}
 }
 const timer=typeof readLatest==='function'?setInterval(()=>void tick(),20_000):null;
 if(timer!==null)window.addEventListener('focus',()=>void tick(),{signal:life});
 draw();show(current);
 return ()=>{if(timer!==null)clearInterval(timer);if(dialog?.open)dialog.close();if(preview?.open)preview.close();local.abort();};
}
