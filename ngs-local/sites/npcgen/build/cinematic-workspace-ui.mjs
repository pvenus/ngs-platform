import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogMediaSplit,mountCatalogRosterLayout,searchCatalogRoster,setCatalogRosterCurrent} from './catalog-roster-edit.mjs';
import {cinematicPath,cinematicHash,cinematicId} from './cinematic-contract.mjs';
import {backgroundAnimationUpscaleType,backgroundAnimationUpscaleSchema,validBackgroundAnimationUpscale,cinematicUpscaleType,cinematicUpscaleSchema,validCinematicUpscale,cinematicSequenceType,cinematicSequenceNamedSchema,
 cinematicCropType,cinematicCropSchema,cinematicCropPresets,validCinematicCrop,cinematicSourceGenerateType,cinematicSourceGenerateSchema,cinematicSequencesRemoveType,cinematicSequencesRemoveSchema,
 backgroundPath,backgroundFields,backgroundPixelType,backgroundPixelSchema,validBackgroundPixelRequest,backgroundAnimationType,backgroundAnimationSchema,backgroundLoopPrompt,validBackgroundAnimation,
 maxSelection,validCinematicSequencePayload,validCinematicSequenceResult,
 validCinematicSourceGenerate,validCinematicSequencesRemove} from './cinematic-sequence-contract.mjs';
import {validCinematicPlayback,backgroundLoopPlayback,validBackgroundLoopPlayback} from './cinematic-timeline.mjs';
import {mountCinematicPlayer,mountNativeCinematicPreview} from './cinematic-player.mjs';
import {backgroundSightVariants,mountPlayableBackground,spiritSightFlag} from './background-playback.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
const make=(tag,text,css)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(css)el.className=css;return el;};
const url=(projectId,values={})=>cinematicPath+'?'+new URLSearchParams({projectId,...values});
const short=id=>id.slice(-10);
const toolbarIcon=(control,label,shape)=>{
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'17',height:'17',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
 path.setAttribute('d',shape);svg.append(path);control.append(svg);
 control.setAttribute('aria-label',label);control.title=label;
 return control;
};

const statusLine=()=>{const p=make('p',null,'meta');p.setAttribute('role','status');return p;};
const labeled=(name,input)=>{const l=make('label',name,'prop-form-field');l.append(input);return l;};
const action=(name,onclick,signal,css='prop-control')=>{const b=make('button',name,css);b.type='button';b.addEventListener('click',onclick,{signal});return b;};

function queueAction(submit,requestType){
 let last, key;
 return async payload=>{
  const encoded=JSON.stringify(payload);
  if(last!==encoded){last=encoded;key=browserRequestId();}
  const response=await submit({requestType,idempotencyKey:key,payload}),value=await response.json();
  if(!isQueuedRequest(response,value))throw Error(value?.error==='CINEMATIC_PLAYBACK_REVISION_CONFLICT'
   ?value.error:'CINEMATIC_QUEUE_UNCONFIRMED');
 };
}

function dialog(parent,heading,signal,afterClose){
 const modal=make('dialog',null,'prop-workspace-dialog'),title=make('h3',heading);
 title.id='cinematic-dialog-title';modal.setAttribute('aria-labelledby',title.id);
 modal.append(title);parent.append(modal);
 const close=()=>modal.close();
 signal.addEventListener('abort',close,{once:true});
 modal.addEventListener('close',()=>{
  signal.removeEventListener('abort',close);afterClose?.();modal.remove();
 },{once:true});
 return modal;
}

function requestForm(parent,{caption,send,makePayload,isValid,signal,body,notice,modalClass}){
 const child=new AbortController();
 const modal=dialog(parent,caption,signal,()=>child.abort()),form=make('form'),info=statusLine();
 if(modalClass)modal.classList.add(modalClass);
 const submit=make('button','요청 보내기','prop-control prop-primary-control');
 submit.type='submit';
 const footer=make('div',null,'prop-actions');
 footer.append(action('닫기',()=>modal.close(),child.signal),submit);
 let posting=false;
 function changed(){if(!posting){info.textContent='';submit.disabled=!isValid(makePayload());}}
 body(form,changed,child.signal);
 form.append(info,footer);modal.append(form);
 form.addEventListener('input',changed,{signal:child.signal});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(posting||!modal.open||child.signal.aborted)return;
  const payload=makePayload();
  if(!isValid(payload)){info.textContent='요청 입력과 메타데이터를 확인해 주세요.';return;}
  posting=true;submit.disabled=true;
  try{
   await send(payload);
   if(!signal.aborted){notice.textContent='정식 요청을 접수했어요. 게시 후 목록을 새로고침해 주세요.';if(modal.open)modal.close();}
  }catch{if(!child.signal.aborted)info.textContent='접수를 확인하지 못했어요. 다시 시도해 주세요.';}
  finally{posting=false;if(!child.signal.aborted)submit.disabled=!isValid(makePayload());}
 },{signal:child.signal});
 submit.disabled=!isValid(makePayload());modal.showModal();
}

const sceneLabel=s=>s.displayTitle??s.title??'시놉시스 원본 '+short(s.sourceSha256);
export async function mountCinematicWorkspace({items,detail,tools,request,submit,projectId,item,source,panel,navigate,signal,
 enabled,upscaleEnabled=false,sourceEnabled=false,cropEnabled=false,deleteItem,deleteAnimation,legacyDeleteEnabled=false}){
 const routeSignal=signal,storageKey='ngs:cinematic-roster:v1:'+projectId,searchKey=storageKey+':query';
 const stored=()=>{try{return JSON.parse(globalThis.sessionStorage.getItem(storageKey))??{};}catch{return {};}};
 const saved=stored();
 try{if(typeof saved.query==='string'&&globalThis.sessionStorage.getItem(searchKey)===null)globalThis.sessionStorage.setItem(searchKey,saved.query);}catch{}
 async function readScenes(){
  const {scenes}=await request(url(projectId,{grouped:'2'}));
  if(!Array.isArray(scenes)||!scenes.every(s=>s&&cinematicHash(s.sourceSha256)&&(s.title===null||typeof s.title==='string')&&
   [s.sequences,s.clips].every(v=>Array.isArray(v)&&v.every(cinematicId))))throw Error('CINEMATIC_INDEX_INVALID');
  return scenes;
 }
 let scenes=await readScenes();
 if(routeSignal.aborted)return;
 const onScene=(id,item)=>scenes.some(scene=>scene.sourceSha256===id&&(scene.sequences.includes(item)||scene.clips.includes(item)));
 let chosen=source??scenes.find(s=>s.sequences.includes(item)||s.clips.includes(item))?.sourceSha256;
 let activeId=item,chosenTab=panel==='animations'||onScene(chosen,item)?'animations':'source',detailAbort;
 let refreshPending;
 const go=(options={})=>navigate({cineSource:chosen,cineTab:chosenTab,...options});
 const updateAddress=(options={})=>globalThis.history?.pushState(null,'',go(options));
 const plainClick=event=>!(event.button!==undefined&&event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey);
 items.parentElement.classList.add('npc-roster-list','prop-roster','cinematic-source-roster');
 detail.classList.add('npc-detail','prop-detail','cinematic-detail');
 const notice=statusLine();notice.classList.add('prop-request-status');
 const sceneRows=new Map();
 const y=node=>node.getBoundingClientRect().top-items.getBoundingClientRect().top+items.scrollTop;
 function sceneState(){
  const top=Number(items.scrollTop)||0;
  let anchor='',offset=0;
  if(typeof items.getBoundingClientRect==='function')for(const [id,{entry}] of sceneRows){
   const sy=y(entry);
   if(sy+entry.getBoundingClientRect().height>top){anchor=id;offset=top-sy;break;}
  }
  return {query:sceneLayout.query,top,anchor,offset};
 }
 function remember(){try{globalThis.sessionStorage.setItem(storageKey,JSON.stringify(sceneState()));}catch{}}
 const sceneLayout=mountCatalogRosterLayout({items,tools,signal:routeSignal,modalOwner:detail,
  searchId:'cinematic-search',searchKey,searchLabel:'장면 검색',createLabel:'시네마틱 원본 생성',
  deleteItem,canDelete:row=>row.expected?.sceneFolder===true||legacyDeleteEnabled,confirmDelete:true,
  onChange:()=>{renderScenes();remember();},refresh:refreshScenes,
  create:sourceEnabled&&typeof submit==='function'?()=>action(null,()=>{
   const title=make('input'),prompt=make('textarea');title.maxLength=120;prompt.maxLength=1000;prompt.rows=5;
   requestForm(detail,{caption:'새 시네마틱 원본 생성',signal:detailAbort?.signal??routeSignal,
    send:queueAction(submit,cinematicSourceGenerateType),notice,isValid:validCinematicSourceGenerate,
    makePayload:()=>({schemaVersion:cinematicSourceGenerateSchema,projectId,title:title.value.trim(),prompt:prompt.value.trim()}),
    body:form=>form.append(make('p','새 장면을 2:1로 요청해요. 다른 비율로 나오면 원본을 보존하고, 자르기 후처리를 별도로 요청할 수 있어요.','meta'),
     labeled('장면 이름',title),labeled('이미지 연출 지시',prompt))});
   title.focus();
  },routeSignal,'npc-one-stop-trigger'):undefined});
 function syncSceneSelection(){
  for(const [id,{link}] of sceneRows){
   link.href=go({cineSource:id,item:''});setCatalogRosterCurrent(link,id===chosen);
  }
 }
 function renderScenes(restore){
  const options=scenes.map(scene=>({id:scene.sourceSha256,title:sceneLabel(scene),scene}));
  const rows=sceneLayout.page(searchCatalogRoster(options,sceneLayout.query,['title']),chosen);
  sceneRows.clear();
  const nodes=rows.map(({id,title,scene})=>{
   const row=sceneLayout.row({id,title,subtitle:'애니메이션 '+(scene.sequences.length+scene.clips.length)+'개',
    expected:{sceneFolder:scene.sceneFolder===true},href:go({cineSource:id,item:''}),current:id===chosen});
   row.link.addEventListener('click',event=>{
    if(!plainClick(event)||event.defaultPrevented)return;
    event.preventDefault();
    chosen=id;activeId=null;syncSceneSelection();updateAddress({item:''});renderDetail();remember();
   },{signal:routeSignal});
   sceneRows.set(id,row);return row.entry;
  });
  sceneLayout.replace(nodes.length?nodes:[make('li',sceneLayout.query.trim()?'검색 결과가 없습니다.':'게시된 시네마틱이 없습니다.','meta')]);
  const anchor=sceneRows.get(restore?.anchor)?.entry;
  const top=anchor&&typeof items.getBoundingClientRect==='function'?y(anchor)+(Number(restore.offset)||0):Number(restore?.top)||0;
  items.scrollTop=Math.max(0,top);
 }
 async function refreshScenes(){
  if(refreshPending)return refreshPending;
  refreshPending=(async()=>{
   try{
    const next=await readScenes();
    if(routeSignal.aborted)return;
    const scroll=sceneState();scenes=next;renderScenes(scroll);renderDetail();remember();
   }catch{if(!routeSignal.aborted)notice.textContent='현재 시네마틱 목록을 갱신하지 못했어요. 잠시 후 다시 시도해 주세요.';}
   finally{refreshPending=null;}
  })();
  return refreshPending;
 }
 items.addEventListener('scroll',remember,{passive:true,signal:routeSignal});
 globalThis.addEventListener?.('pagehide',remember,{signal:routeSignal});
 globalThis.addEventListener?.('popstate',()=>{
  const route=new URLSearchParams(globalThis.location.search);
  if(route.get('projectId')!==projectId||route.get('catalogArea')!=='cinematic')return;
  chosen=route.get('cineSource');activeId=route.get('item');chosenTab=route.get('cineTab')==='animations'||onScene(chosen,activeId)?'animations':'source';
  syncSceneSelection();renderDetail();
 },{signal:routeSignal});
 routeSignal.addEventListener('abort',()=>{detailAbort?.abort();remember();},{once:true});
 renderScenes(saved);
 renderDetail();

 function renderDetail(){
 detailAbort?.abort();
 const signal=(detailAbort=new AbortController()).signal;
 const selected=scenes.find(s=>s.sourceSha256===chosen);
 const enhanced=new Set(selected?.upscaledSequences??[]);
 const sequences=selected?.sequences??[],clips=selected?.clips??[],currentSource=selected?.sourceSha256;
 const tab=chosenTab;
 const item=activeId;
 notice.textContent='';
  const heading=make('header',null,'npc-detail-heading prop-detail-heading');
  const title=make('div',null,'prop-identity');
  heading.append(title);
  const body=make('section',null,'npc-tab-panel prop-tab-panel');
  body.append(notice);
  if(!selected){
   title.append(make('h3','시네마틱 설계'));
   body.append(make('p',chosen||item?'선택한 장면이 현재 목록에 없습니다.':'왼쪽 목록에서 장면을 선택하거나 +로 원본을 생성하세요.','meta'));
   detail.replaceChildren(heading,body);return;
  }
  const badges=make('div',null,'npc-character-badges');badges.append(make('span','원본 1장'),make('span','애니메이션 '+(sequences.length+clips.length)+'개'));
  title.append(make('h3',sceneLabel(selected)),badges);
  const tabs=make('nav',null,'npc-detail-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','시네마틱 상세 영역');
  const options=[['source','원본 이미지'],['animations','애니메이션']];
  const links=options.map(([key,name],i)=>{
   const a=make('a',name);a.id='cinematic-tab-'+key;a.href=go({cineTab:key});
   a.setAttribute('role','tab');a.setAttribute('aria-controls','cinematic-tab-panel');a.setAttribute('aria-selected',String(key===tab));a.tabIndex=key===tab?0:-1;
   a.addEventListener('click',event=>{
    if(!plainClick(event)||event.defaultPrevented)return;
    event.preventDefault();chosenTab=key;activeId=null;syncSceneSelection();updateAddress({item:''});renderDetail();
   },{signal});
   a.addEventListener('keydown',event=>{
    const next=event.key==='ArrowRight'||event.key==='ArrowLeft'?1-i:event.key==='Home'?0:event.key==='End'?1:null;
    if(next!==null){event.preventDefault();links[next].click();}
   },{signal});
   return a;
  });
  tabs.append(...links);
  body.id='cinematic-tab-panel';body.tabIndex=0;body.setAttribute('role','tabpanel');body.setAttribute('aria-labelledby','cinematic-tab-'+tab);
  detail.replaceChildren(heading,tabs,body);
  if(tab==='source'){
   const card=make('section',null,'prop-surface');
   const img=make('img',null,'cinematic-source-image');img.src=url(projectId,{source:currentSource});img.alt=sceneLabel(selected);
   card.append(img);
   if(cropEnabled&&typeof submit==='function')void request(url(projectId,{source:currentSource,sourceInfo:'2'})).then(info=>{
    if(signal.aborted||info?.sourceSha256!==currentSource)return;
    const presets=cinematicCropPresets(info.width,info.height);
    if(!presets.length)return;
    const cropButton=action('2:1 자르기',()=>{
     let payload;
     const rawTitle=sceneLabel(selected).trim();
     const title=[...rawTitle].slice(0,108).join('')+' · 2:1';
     requestForm(detail,{caption:'시네마틱 원본 2:1 자르기',modalClass:'cinematic-crop-dialog',send:queueAction(submit,cinematicCropType),notice,signal,
      makePayload:()=>payload,isValid:validCinematicCrop,body:(form,changed,formSignal)=>{
       const viewport=make('div',null,'cinematic-crop-viewport');
       viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','원본 크기 자르기 미리보기');
       const frame=make('div',null,'cinematic-crop-frame');frame.style.width=info.width+'px';
       const preview=make('img');preview.src=img.src;preview.alt='자르기 전 원본';preview.width=info.width;preview.height=info.height;
       const overlay=make('div');overlay.style.cssText='position:absolute;inset:0;pointer-events:none';overlay.setAttribute('aria-hidden','true');
       frame.append(preview,overlay);viewport.append(frame);
       const line=make('p','프리셋을 선택하면 잘리는 경계가 빨간색으로 표시돼요.','meta');
       const choices=make('div',null,'prop-actions'),buttons=[];
       for(const {label,...box} of presets){
        const button=action(label,()=>{
         for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
         payload={schemaVersion:cinematicCropSchema,projectId,title,sourceSha256:currentSource,...box};
         overlay.replaceChildren();
         for(const [edge,at,extent] of [['x',box.left,box.width],['x',box.right,box.width],['y',box.top,box.height],['y',box.bottom,box.height]]){
          if(at<=0||at>=extent)continue;
          const red=make('span');red.style.cssText=edge==='x'?'position:absolute;top:0;bottom:0;border-left:2px solid #ff3434;left:'+100*at/extent+'%':
           'position:absolute;left:0;right:0;border-top:2px solid #ff3434;top:'+100*at/extent+'%';
          overlay.append(red);
         }
         line.textContent='남는 이미지: '+(box.right-box.left)+' × '+(box.bottom-box.top)+(box.width%2&&box.width<2*box.height?' · 정확한 2:1을 위해 오른쪽 1px도 잘라요.':'');
         changed();
        },formSignal);
        button.setAttribute('aria-pressed','false');buttons.push(button);choices.append(button);
       }
       form.append(choices,line,viewport);
      }});
    },signal,'prop-control cinematic-crop-action');
    cropButton.style.cssText='background:#087f86;color:#fff;border:1px solid #3ccfd1;font-weight:700;align-self:flex-start;margin:.25rem 0 .5rem';
    const placement=make('div',null,'prop-actions');
    placement.append(cropButton);img.before(placement);
   }).catch(()=>{});
   body.append(card);return;
  }
  const {viewer,tools:listTools,rows}=mountCatalogMediaSplit(body,{title:'애니메이션'});
  const playerTools=make('div',null,'prop-actions'),
   playerHeading=make('h4','재생 미리보기','npc-media-heading'),player=make('div',null,'cinematic-inline-player'),
   playerBar=make('div',null,'prop-panel-heading cinematic-preview-heading'),playerLeading=make('div',null,'cinematic-preview-leading');
  playerLeading.append(playerHeading);playerBar.append(playerLeading,playerTools);viewer.append(playerBar,player);
  const titles=selected?.animationTitles??{},folders=new Map(Object.entries(selected?.animationFolders??{}).filter(([id,kind])=>sequences.includes(id)&&typeof kind==='boolean'));
  let activeAbort;
  const rowLinks=new Map();
  const labelFor=(id,legacy=false)=>typeof titles[id]==='string'&&titles[id].trim()?titles[id]:
   (legacy?'기존 MP4 ':'PNG ')+short(id);
  const animations=[...sequences.map(id=>({id,legacy:false,title:labelFor(id)})),
   ...clips.map(id=>({id,legacy:true,title:labelFor(id,true)}))];
  const animationLayout=mountCatalogRosterLayout({items:rows,tools:listTools,modalOwner:detail,signal,
   searchId:'cinematic-animation-search',searchKey:'ngs:cinematic-animation-search:v1:'+projectId+':'+currentSource,
   searchLabel:'애니메이션 검색',createLabel:'애니메이션 추가',onChange:renderAnimationRows,refresh:refreshScenes,
   deleteItem:typeof deleteAnimation==='function'&&folders.size?row=>deleteAnimation({...row,sourceSha256:currentSource}):undefined,
   canDelete:row=>typeof row.expected?.sceneFolder==='boolean',confirmDelete:true,
   deleteMessage:'선택한 애니메이션 폴더만 삭제해요. 장면 원본과 선택하지 않은 버전은 그대로예요.',
   create:enabled&&typeof submit==='function'?()=>action(null,()=>{
    const name=make('input'),motion=make('textarea');name.maxLength=120;name.required=true;motion.rows=5;motion.maxLength=1000;
    requestForm(detail,{caption:'애니메이션 추가',signal,send:queueAction(submit,cinematicSequenceType),notice,isValid:validCinematicSequencePayload,
     makePayload:()=>({schemaVersion:cinematicSequenceNamedSchema,projectId,sourceSha256:currentSource,title:name.value.trim(),motionPrompt:motion.value.trim()}),
     body:form=>form.append(make('p',sceneLabel(selected)+' · 생성된 PNG 프레임을 원래 순서대로 재생해요.','meta'),
      labeled('애니메이션 제목',name),labeled('움직임·연출 지시',motion))});
    name.focus();
   },signal,'npc-one-stop-trigger'):undefined});
  function renderAnimationRows(){
   rowLinks.clear();
   const visible=animationLayout.page(searchCatalogRoster(animations,animationLayout.query,['title']),activeId);
   const nodes=visible.map(({id,legacy,title})=>{
    const {entry,link}=animationLayout.row({id,title,current:id===activeId,href:go({cineTab:'animations',item:id}),
     subtitle:legacy?'기존 MP4':enhanced.has(id)?'2× 업스케일':'PNG 프레임',
     expected:!legacy&&folders.has(id)?{sourceSha256:currentSource,sceneFolder:folders.get(id)}:undefined});
    entry.classList.add('cinematic-version');link.classList.add('cinematic-animation-select');rowLinks.set(id,link);
    link.addEventListener('click',event=>{
     if(!plainClick(event)||event.defaultPrevented)return;
     event.preventDefault();updateAddress({item:id});select(id,legacy);
    },{signal});
    return entry;
   });
   animationLayout.replace(nodes.length?nodes:[make('li',animationLayout.query.trim()?'검색 결과가 없습니다.':
    '아직 생성된 애니메이션이 없습니다.','meta')]);
  }
  function select(id,legacy=false){
   activeId=id;
   activeAbort?.abort();
   const ac=new AbortController();activeAbort=ac;if(signal.aborted)ac.abort();
   for(const [itemId,link] of rowLinks)setCatalogRosterCurrent(link,id===itemId);
   playerHeading.textContent=labelFor(id,legacy);playerLeading.replaceChildren(playerHeading);playerTools.replaceChildren();
   player.replaceChildren(make('p','재생할 프레임을 확인하고 있어요.','meta'));
   if(legacy){
    const video=make('video');video.controls=true;video.playsInline=true;video.preload='metadata';video.src=url(projectId,{clip:id,video:'1'});
    video.setAttribute('aria-label',labelFor(id,true));player.replaceChildren(video);return;
   }
   void openFrames(id,ac);
  }
  signal.addEventListener('abort',()=>activeAbort?.abort(),{once:true});
  async function openFrames(id,ac){
   try{
    const {sequence,revision,playback}=await request(url(projectId,{sequence:id}));
    if(ac.signal.aborted)return;
    if(!validCinematicSequenceResult(sequence)||sequence.officialRequestId!==id||sequence.sourceSha256!==currentSource||sequence.group)
     throw Error('CINEMATIC_SEQUENCE_INVALID');
    if(upscaleEnabled&&!sequence.upscale&&typeof submit==='function'&&Number.isSafeInteger(revision)&&validCinematicPlayback(playback)){
     const payload={schemaVersion:cinematicUpscaleSchema,projectId,sequenceId:id,sourceSha256:currentSource,expectedRevision:revision,playback};
     if(validCinematicUpscale(payload))playerTools.append(toolbarIcon(action(null,()=>{
      if(ac.signal.aborted)return;
      requestForm(detail,{caption:'시네마틱 2× 업스케일링',signal:ac.signal,send:queueAction(submit,cinematicUpscaleType),notice,
       isValid:validCinematicUpscale,makePayload:()=>payload,
       body:form=>form.append(make('p','선택한 프레임으로 2× 버전을 만들어요. 원본은 바꾸지 않아요.','meta'))});
     },ac.signal,'prop-control category-roster-icon'),'업스케일링 요청','M12 17V4m-5 5 5-5 5 5M5 16v4h14v-4'));
    }
    player.replaceChildren();
    const preview=await mountNativeCinematicPreview(player,{manifest:sequence,frameUrl:i=>url(projectId,{sequence:id,frame:i}),signal:ac.signal});
    if(ac.signal.aborted||sequence.frameCount<2)return;
    let pingPong=false;
    const toggle=toolbarIcon(action(null,()=>{
     pingPong=!pingPong;preview.setPingPong(pingPong);toggle.setAttribute('aria-pressed',String(pingPong));
    },ac.signal,'prop-control category-roster-icon cinematic-ping-pong'),'왕복 재생','M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4');
    toggle.setAttribute('aria-pressed','false');playerLeading.replaceChildren(toggle,playerHeading);
   }catch{if(!ac.signal.aborted)player.replaceChildren(make('p','이 버전을 재생할 수 없어요. 사본 상태를 확인해 주세요.','meta error'));}
  }
  renderAnimationRows();
  if(sequences.includes(item)||clips.includes(item))select(item,clips.includes(item));
  else player.append(make('p','왼쪽 목록에서 애니메이션을 선택하세요.','meta'));
 }
}

export async function mountBackgroundWorkspace({items,detail,tools,request,submit,projectId,item,panel,navigate,signal,enabled,pixelEnabled,animationEnabled,animationUpscaleEnabled,deleteItem}){
 const url=values=>backgroundPath+'?'+new URLSearchParams({projectId,...values});
 const routeSignal=signal,storageKey='ngs:background-roster:v1:'+projectId,searchKey=storageKey+':query';
 const plainClick=event=>!(event.button!==undefined&&event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey);
 const notice=statusLine(),visible=new Map(),animationSelections=new Map();
 let saved,detailAbort,pending,selectedItem=item;
 try{
  saved=JSON.parse(globalThis.sessionStorage.getItem(storageKey))??{};
  const query=saved.query??globalThis.sessionStorage.getItem('ngs.background.search:'+projectId);
  if(typeof query==='string'&&globalThis.sessionStorage.getItem(searchKey)==null)globalThis.sessionStorage.setItem(searchKey,query);
 }catch{}
 items.parentElement?.classList.add('npc-roster-list','prop-roster');
 async function readRows(){
  const payload=await request(url({}));
  if(!Array.isArray(payload.backgrounds))throw Error('BACKGROUND_WORKSPACE_INVALID');
  return payload.backgrounds;
 }
 let rows=await readRows();
 if(routeSignal.aborted)return;
 const find=id=>rows.find(x=>x.sha256===id||x.original?.sha256===id||x.cinematic?.sha256===id||x.spiritual?.sha256===id||x.variants?.spiritual?.sha256===id||x.draftAlias===id);
 const rowTop=row=>row.getBoundingClientRect().top-items.getBoundingClientRect().top+items.scrollTop;
 const rosterUrl=id=>navigate({item:id,cineTab:panel==='animations'?'animations':'source'});
 const caption='배경 생성 요청';
 const layout=mountCatalogRosterLayout({items,tools,signal:routeSignal,modalOwner:detail,searchId:'background-search',searchKey,searchLabel:'배경 검색',
  createLabel:caption,onChange:()=>{renderRows();remember();},refresh,confirmDelete:true,
  canDelete:row=>Boolean(row.expected?.sourceRequestId),
  deleteItem,
  create:pixelEnabled&&submit?()=>action(null,()=>{
   const inputs={},reference=make('select'),examples={title:'예: 의식 전의 한옥 안채',timeOfDay:'예: 해가 진 직후',season:'예: 늦가을',
    mood:'예: 고요하지만 불길한 기운',color:'예: 먹색, 바랜 목재색, 옅은 등불색',
    location:'예: 한옥 안채에서 마당을 바라보는 구도',requirements:'예: 마루와 문턱이 분명하고 가운데에 이동 공간 확보',
    additionalNotes:'예: 바닥에 비친 부드러운 그림자'};
   requestForm(detail,{caption,signal:detailAbort?.signal??routeSignal,notice,send:queueAction(submit,backgroundPixelType),
    makePayload:()=>({schemaVersion:backgroundPixelSchema,projectId,...Object.fromEntries(
     backgroundFields.map(([field])=>[field,inputs[field]?.value.trim()??''])),
     ...(reference.value?{sourceSceneSha256:reference.value}:{})}),isValid:validBackgroundPixelRequest,
    body(form){
     form.append(make('p','새 배경은 2560 × 1440 (16:9)로 만들고, 일반 픽셀과 영적 시야 이미지만 화면에 표시해요. 기존 이미지는 바뀌지 않아요.','meta'));
     {
      const blank=make('option','참조 없이 생성');blank.value='';reference.append(blank);
      const sources=new Set();
      for(const row of rows){
       const hash=row.sha256;
       if(!cinematicHash(hash)||sources.has(hash))continue;
       sources.add(hash);const option=make('option',sceneLabel(row));option.value=hash;reference.append(option);
      }
      form.append(labeled('기존 장면 참조 (선택)',reference),make('p','기존 장면의 장소와 구성을 바탕으로 요청한 변화를 반영해요. 이미지 스타일은 마스터 컨셉을 따릅니다.','meta'));
     }
     for(const [field,label,maximum] of backgroundFields){
      const input=make(maximum>500?'textarea':'input');
      input.name=field;input.maxLength=field==='title'?105:maximum;input.required=field!=='additionalNotes';input.placeholder=examples[field];
      if(maximum>500)input.rows=3;
      inputs[field]=input;form.append(labeled(label,input));
     }
    }});
  },routeSignal,'npc-one-stop-trigger'):undefined});
 function state(){
  const top=Number(items.scrollTop)||0;
  let anchor='',offset=0;
  if(typeof items.getBoundingClientRect==='function')for(const [id,{entry}] of visible){
   const y=rowTop(entry);
   if(y+entry.getBoundingClientRect().height>top){anchor=id;offset=top-y;break;}
  }
  return {query:layout.query,top,anchor,offset};
 }
 function remember(){try{globalThis.sessionStorage.setItem(storageKey,JSON.stringify(state()));}catch{}}
 function syncSelection(){
  const selected=find(selectedItem)?.sha256;
  for(const [id,{link}] of visible)setCatalogRosterCurrent(link,id===selected);
 }
 function renderRows(restore){
  const selected=find(selectedItem)?.sha256;
  const words=layout.query.trim().split(/\s+/u).filter(Boolean);
  const matches=words.reduce((all,word)=>searchCatalogRoster(all,word,['title']),
   rows.map(row=>({id:row.sha256,title:sceneLabel(row),sourceRequestId:row.officialRequestId})));
  const page=layout.page(matches,selected);
  visible.clear();
  const entries=page.map(row=>{
   const pair=layout.row({id:row.id,title:row.title,current:row.id===selected,href:rosterUrl(row.id),
    expected:{sourceRequestId:row.sourceRequestId}});
   pair.link.addEventListener('click',event=>{
    if(event.defaultPrevented||event.button!==undefined&&event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(selectedItem!==row.id)globalThis.history?.pushState(null,'',rosterUrl(row.id));
    selectedItem=row.id;syncSelection();void renderDetail().catch(showError);remember();
   },{signal:routeSignal});
   visible.set(row.id,pair);return pair.entry;
  });
  layout.replace(entries.length?entries:[make('li',words.length?'검색 결과가 없습니다.':'게시된 배경이 없습니다.','meta')]);
  const anchor=visible.get(restore?.anchor)?.entry;
  items.scrollTop=Math.max(0,anchor&&typeof items.getBoundingClientRect==='function'?
   rowTop(anchor)+(Number(restore.offset)||0):Number(restore?.top)||0);
 }
 async function refresh(){
  if(pending)return pending;
  pending=(async()=>{
   try{
    const next=await readRows();
    if(routeSignal.aborted)return;
    const scroll=state();rows=next;renderRows(scroll);await renderDetail();remember();
   }catch{if(!routeSignal.aborted)notice.textContent='현재 배경 목록을 갱신하지 못했어요.';}
   finally{pending=null;}
  })();
  return pending;
 }
 items.addEventListener('scroll',remember,{passive:true,signal:routeSignal});
 globalThis.addEventListener?.('pagehide',remember,{signal:routeSignal});
 globalThis.addEventListener?.('popstate',()=>{
  const query=new URLSearchParams(globalThis.location.search);
  if(query.get('projectId')!==projectId||query.get('catalogArea')!=='resources')return;
  selectedItem=query.get('item');syncSelection();void renderDetail().catch(showError);
 },{signal:routeSignal});
 routeSignal.addEventListener('abort',()=>{detailAbort?.abort();remember();},{once:true});
 renderRows(saved);
 await renderDetail();
 function showError(){if(!routeSignal.aborted)notice.textContent='선택한 배경을 읽지 못했습니다.';}
 async function renderDetail(){
 const selected=find(selectedItem);
 detailAbort?.abort();
 const signal=(detailAbort=new AbortController()).signal;
 notice.textContent='';
 if(!selected){
  detail.replaceChildren(make('h3','배경 설계'),notice,make('p',(enabled||pixelEnabled)?'배경을 고르거나 +로 새 배경을 요청하세요.':'배경을 고르세요. 생성 기능이 아직 연결되지 않았습니다.','meta'));
  return;
 }
 const pages=[['source','배경 이미지'],['animations','애니메이션']];
 const active=pages.some(([key])=>panel===key)?panel:'source',go=key=>navigate({item:selected.sha256,cineTab:key});
 const header=make('header',null,'npc-detail-heading prop-detail-heading');
 header.append(make('h3',selected.displayTitle??selected.title));
 const tabs=make('nav',null,'npc-detail-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','배경 상세 영역');
 const tabLinks=pages.map(([key,title],index)=>{
  const link=make('a',title);link.href=go(key);link.id='background-tab-'+key;link.setAttribute('role','tab');
  link.setAttribute('aria-controls','background-tab-panel');
  link.setAttribute('aria-selected',String(key===active));link.tabIndex=key===active?0:-1;
  link.addEventListener('keydown',event=>{
   const last=pages.length-1;
   const target=event.key==='Home'?0:event.key==='End'?last:event.key==='ArrowLeft'?(index+last)%pages.length:
     event.key==='ArrowRight'?(index+1)%pages.length:null;
   if(target!==null){event.preventDefault();tabLinks[target].click();}
  },{signal});return link;
 });
 tabs.append(...tabLinks);
 const section=make('section',null,'npc-tab-panel prop-tab-panel');section.id='background-tab-panel';section.tabIndex=0;
 section.setAttribute('role','tabpanel');section.setAttribute('aria-labelledby','background-tab-'+active);section.append(notice);
 detail.replaceChildren(header,tabs,section);
 const labels={pixel:'일반 픽셀 이미지',spiritual:'영적 시야 이미지'};
 const sight=backgroundSightVariants(selected),variants={pixel:sight.normal,spiritual:sight.spirit};
 const available=Object.entries(variants).filter(([,v])=>v);
 if(active==='source'){
  if(variants.pixel&&variants.spiritual){
   const title=selected.displayTitle??selected.title;
   const still=source=>({url:url({image:source.sha256}),width:source.width,height:source.height});
   mountPlayableBackground(section,{signal,stills:{normal:still(variants.pixel),spirit:still(variants.spiritual),title},
    onEnlarge:enabled=>openStill(enabled?'spiritual':'pixel',enabled?variants.spiritual:variants.pixel)});
   return;
  }
  const grid=backgroundComparison();section.append(grid);
  for(const [variant,source] of Object.entries(variants)){
   const card=make('section',null,'prop-surface');card.append(make('h4',labels[variant],'npc-media-heading'));
   if(source){
    const img=make('img',null,'cinematic-source-image');img.src=url({image:source.sha256});img.alt=labels[variant]+': '+(selected.displayTitle??selected.title);
    const enlarge=action('',()=>openStill(variant,source),signal,'npc-media-enlarge-trigger background-still-enlarge');
    enlarge.setAttribute('aria-label',labels[variant]+' 확대');enlarge.setAttribute('aria-haspopup','dialog');
    enlarge.append(img);card.append(enlarge,make('p',source.width+' × '+source.height+' · PNG','meta'));
   }else card.append(make('p','게시된 이미지가 없습니다.','meta'));
   grid.append(card);
  }
  return;
 }
 function openStill(variant,source){
  const title=labels[variant]+': '+(selected.displayTitle??selected.title);
  const {body}=backgroundMediaDialog(detail,title,variant,signal);
  const stage=make('div',null,'npc-media-enlarge-stage'),full=make('img');
  full.alt=title;full.src=url({image:source.sha256});
  stage.append(full);body.append(stage,make('p',source.width+' × '+source.height+' · PNG','meta'));
 }
 const urlForCine=values=>cinematicPath+'?'+new URLSearchParams({projectId,...values});
 async function loadTrack(group,[variant,result]){
  const {sequence,playback,revision}=await request(urlForCine({sequence:result.id}));
  const proof=sequence?.group;
  if(!validCinematicSequenceResult(sequence)||!validBackgroundLoopPlayback(playback)||sequence.officialRequestId!==result.id||
     sequence.sourceSha256!==result.sourceSha256||proof?.requestId!==group.requestId||proof?.variant!==variant||
     proof?.backgroundSha256!==selected.sha256)throw Error('BACKGROUND_ANIMATION_INVALID');
  return {variant,label:labels[variant],manifest:{...sequence,playback},revision,frameUrl:i=>urlForCine({sequence:result.id,frame:i})};
 }
 const publishedResults=group=>Object.entries(group.variants??{}).filter(([variant,value])=>
  variants[variant]?.sha256===value?.sourceSha256&&cinematicId(value?.id));
 const {rows:animationRows,tools:animationTools,viewer}=mountCatalogMediaSplit(section,{kind:'background-animations'});
 const player=make('div',null,'background-pair-player'),playerTools=make('div',null,'prop-actions');
 const playerTitle=make('h4',null,'npc-media-heading');
 const playerHeader=make('div',null,'prop-panel-heading');playerHeader.append(playerTitle,playerTools);viewer.append(playerHeader,player);
 let groups=[],running,current;
 const links=new Map(),animationLayout=mountCatalogRosterLayout({
  items:animationRows,tools:animationTools,modalOwner:detail,signal,refresh,
  searchId:'background-animation-search',searchKey:'ngs:background-animation-search:'+projectId+':'+selected.sha256,
  searchLabel:'애니메이션 검색',createLabel:'배경 애니메이션 추가',onChange:draw,
  create:animationEnabled&&submit&&selected.variants&&available.length?()=>action(null,()=>{
   const motion=make('textarea');motion.maxLength=650;motion.rows=5;motion.required=true;
   const choices=new Map(),playback=backgroundLoopPlayback();
   requestForm(detail,{caption:'배경 애니메이션 생성',signal,notice,send:queueAction(submit,backgroundAnimationType),
    makePayload:()=>({schemaVersion:backgroundAnimationSchema,projectId,backgroundSha256:selected.sha256,
     references:Object.fromEntries(available.filter(([variant])=>choices.get(variant)?.checked).map(([variant,source])=>[variant,source.sha256])),
     motionPrompt:motion.value.trim()?backgroundLoopPrompt(motion.value):'',playback}),isValid:validBackgroundAnimation,
    body(form){
     const fields=make('fieldset');fields.append(make('legend','애니메이션에 사용할 이미지'));
     for(const [variant] of available){
      const check=make('input');check.type='checkbox';check.checked=true;choices.set(variant,check);
      fields.append(labeled(labels[variant],check));
     }
     form.append(fields,make('p','일반 픽셀과 영적 시야를 함께 선택하면 같은 움직임으로 16:9 반복 애니메이션을 만들어요.','meta'),
      labeled('반복해서 움직일 요소와 방식',motion));
    }});
   motion.focus();
  },signal,'npc-one-stop-trigger'):undefined,
 });
 signal.addEventListener('abort',()=>running?.abort(),{once:true});
 try{
  const response=await request(url({groups:selected.sha256}));
  groups=(Array.isArray(response.groups)?response.groups:[]).filter(group=>cinematicId(group.requestId)&&publishedResults(group).length)
   .map(group=>({...group,id:group.requestId,title:group.name??group.title??(group.upscaled?'업스케일링 2× ':'애니메이션 ')+short(group.requestId)}));
 }catch{
  if(!signal.aborted)player.append(make('p','애니메이션 목록을 읽지 못했어요.','meta error'));return;
 }
 if(signal.aborted)return;
 current=groups.find(row=>row.id===animationSelections.get(selected.sha256))??groups[0];
 draw();if(current)void select(current);
 else player.append(make('p','게시된 애니메이션을 선택하면 여기에 재생돼요.','meta'));
 function draw(){
  links.clear();
  const matches=animationLayout.page(searchCatalogRoster(groups,animationLayout.query,['title']),current?.id);
  const rows=matches.map(group=>{
   const {entry,link}=animationLayout.row({id:group.id,title:group.title,
    subtitle:publishedResults(group).map(([kind])=>labels[kind]).join(' / '),
    current:group.id===current?.id,href:'#'+section.id});
   entry.classList.add('cinematic-version');link.classList.add('cinematic-animation-select');links.set(group.id,link);
   link.addEventListener('click',event=>{
    if(!plainClick(event)||event.defaultPrevented)return;
    event.preventDefault();if(current?.id!==group.id)void select(group);
   },{signal});
   return entry;
  });
  animationLayout.replace(rows.length?rows:[make('li',animationLayout.query.trim()?'검색 결과가 없습니다.':'게시된 애니메이션이 없습니다.','meta')]);
 }
 async function select(group){
  current=group;animationSelections.set(selected.sha256,group.id);
  running?.abort();running=new AbortController();
  const playbackSignal=AbortSignal.any([signal,running.signal]),results=publishedResults(group);
  for(const [id,link] of links)setCatalogRosterCurrent(link,id===group.id);
  playerTitle.textContent=group.title;playerTools.replaceChildren();
  for(const entry of results){
   const [variant]=entry,button=action(labels[variant]+' 확대',async()=>{
    const popup=backgroundMediaDialog(detail,labels[variant]+' 애니메이션',variant,playbackSignal);
    popup.body.append(make('p','PNG 프레임을 읽고 있어요.','meta'));
    try{
     const {manifest,frameUrl}=await loadTrack(group,entry);popup.signal.throwIfAborted();
     popup.body.replaceChildren(make('p',manifest.width+' × '+manifest.height+' · PNG 프레임'+(manifest.upscale?' · 2× 업스케일':''),'meta'));
     await mountCinematicPlayer(popup.body,{manifest,frameUrl,signal:popup.signal,edit:false,autoplay:true,inspectFrames:true,loop:true});
    }catch{if(!popup.signal.aborted)popup.body.replaceChildren(make('p','이 애니메이션을 재생할 수 없어요.','meta error'));}
   },playbackSignal);
   button.setAttribute('aria-haspopup','dialog');playerTools.append(button);
  }
  player.replaceChildren(make('p','PNG 프레임을 읽고 있어요.','meta'));
  try{
   const tracks=await Promise.all(results.map(entry=>loadTrack(group,entry)));
   playbackSignal.throwIfAborted();player.replaceChildren();
   if(animationUpscaleEnabled&&typeof submit==='function')for(const {label,manifest,revision} of tracks){
    if(manifest.upscale?.sourceSequenceId||manifest.width*9!==manifest.height*16)continue;
    const payload={schemaVersion:backgroundAnimationUpscaleSchema,projectId,sequenceId:manifest.officialRequestId,
     sourceSha256:manifest.sourceSha256,expectedRevision:revision,playback:manifest.playback};
    if(validBackgroundAnimationUpscale(payload))playerTools.append(toolbarIcon(action(null,()=>{
     requestForm(detail,{caption:label+' 배경 애니메이션 2× 업스케일링',signal:playbackSignal,
      send:queueAction(submit,backgroundAnimationUpscaleType),notice,isValid:validBackgroundAnimationUpscale,makePayload:()=>payload,
      body:form=>form.append(make('p','16:9 비율, 프레임 순서와 왕복 재생을 유지한 2× 버전을 만들어요. 원본은 그대로 유지해요.','meta'))});
    },playbackSignal,'prop-control category-roster-icon'),label+' 업스케일링 요청','M12 17V4m-5 5 5-5 5 5M5 16v4h14v-4'));
   }
   await mountBackgroundAnimationPair(player,tracks,{signal:playbackSignal,autoplay:true});
  }catch{if(!playbackSignal.aborted)player.replaceChildren(make('p','이 요청의 애니메이션을 재생할 수 없어요.','meta error'));}
 }
 }
}
function backgroundMediaDialog(owner,title,variant,signal){
 const controller=new AbortController();
 const modal=dialog(owner,title,signal,()=>controller.abort());
 modal.className='npc-media-enlarge background-media-dialog';
 if(variant==='pixel')modal.dataset.pixel='true';
 const titleNode=modal.firstElementChild,header=make('header');
 const close=action('닫기',()=>modal.close(),controller.signal,'npc-media-enlarge-close');
 close.setAttribute('autofocus','');header.append(titleNode,close);
 const body=make('div',null,'background-media-body');
 modal.append(header,body);
 modal.addEventListener('click',event=>{
  if(event.target!==modal)return;
  const {left,right,top,bottom}=modal.getBoundingClientRect();
  if(event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom)modal.close();
 },{signal:controller.signal});
 modal.showModal();
 return {body,signal:controller.signal};
}

function backgroundComparison(){
 const grid=make('div',null,'background-comparison');
 grid.style.display='grid';grid.style.gridTemplateColumns='repeat(auto-fit,minmax(min(100%, 14rem),1fr))';grid.style.gap='1rem';
 return grid;
}
async function mountBackgroundAnimationPair(parent,tracks,{signal,autoplay}){
 const viewport=make('div',null,'background-animation-viewport'),sight=make('button','영적 시야 켜기','prop-control');
 const sightStatus=statusLine(),toggle=make('button','재생','prop-control'),scrub=make('input'),clock=make('span',null,'meta');
 const preferred=tracks.some(track=>track.variant==='pixel')?'pixel':'spiritual';
 sight.type='button';sight.disabled=true;sight.dataset.flag=spiritSightFlag;
 sight.setAttribute('aria-pressed','false');sight.setAttribute('aria-controls','background-animation-viewport');
 viewport.id='background-animation-viewport';
 toggle.type='button';toggle.disabled=true;scrub.type='range';scrub.min='0';scrub.step='1';scrub.disabled=true;scrub.setAttribute('aria-label','배경 애니메이션 재생 위치');
 parent.append(sight,sightStatus,viewport,toggle,scrub,clock);
 const ready=await Promise.all(tracks.map(async ({variant,label,manifest,frameUrl})=>{
  const pane=make('section');pane.dataset.sightVariant=variant;pane.hidden=variant!==preferred;viewport.append(pane);
  try{
   const paint=await mountCinematicPlayer(pane,{manifest,frameUrl,signal,edit:false,externalClock:true,loop:true});
   pane.querySelector('canvas')?.setAttribute('aria-label',label+' 애니메이션');
   return {variant,pane,paint,manifest};
  }catch{
   pane.remove();
   return null;
  }
 }));
 signal.throwIfAborted();
 const players=new Map(ready.filter(Boolean).map(player=>[player.variant,player]));
 if(!players.size)throw Error('BACKGROUND_ANIMATION_UNAVAILABLE');
 const paired=players.has('pixel')&&players.has('spiritual');
 let active=players.has(preferred)?preferred:players.keys().next().value;
 const end=Math.max(...[...players.values()].map(t=>t.manifest.playback.durationFrames))-1;
 function showSight(){
  for(const [variant,{pane}] of players)pane.hidden=variant!==active;
  const enabled=active==='spiritual';
  sight.setAttribute('aria-pressed',String(enabled));
  sight.textContent=enabled?'영적 시야 끄기':'영적 시야 켜기';
  sightStatus.textContent=(enabled?'영적 시야':'기본 시야')+' · 반복 애니메이션'+
   (paired?'':enabled?' (일반 픽셀 애니메이션이 없거나 불러오지 못했어요)':' (영적 시야 애니메이션이 없거나 불러오지 못했어요)');
 }
 sight.disabled=!paired;showSight();
 let position=0,timer=null,origin=null,base=0;
 const paint=frame=>{position=frame;players.get(active).paint(frame);scrub.value=String(frame);clock.textContent=(frame/24).toFixed(2)+'초';};
 const pause=()=>{if(timer!==null)cancelAnimationFrame(timer);timer=null;origin=null;toggle.textContent='재생';};
 function step(now){
  if(signal.aborted)return pause();
  origin??=now;paint((base+Math.floor((now-origin)*24/1000))%(end+1));
  timer=requestAnimationFrame(step);
 }
 function play(){base=position;toggle.textContent='일시 정지';timer=requestAnimationFrame(step);}
 scrub.max=String(end);scrub.disabled=false;toggle.disabled=false;paint(0);
 sight.addEventListener('click',()=>{
  if(!paired)return;
  active=active==='pixel'?'spiritual':'pixel';showSight();paint(position);
 },{signal});
 toggle.addEventListener('click',()=>timer===null?play():pause(),{signal});
 scrub.addEventListener('input',()=>{pause();paint(Number(scrub.value));},{signal});
 signal.addEventListener('abort',pause,{once:true});
 if(autoplay)play();
}
