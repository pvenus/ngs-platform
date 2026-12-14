import {createImageFramePresenter} from './animation-frame-player.mjs';
import {validNpcSpriteFrameGeometry} from './npc-spritesheet-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';

import {actorDirections,actorVariants,actorDefaultDurationMs,actorDefaultMovement,actorFrameFolderInfo,validActorSettings,validActorRequest,actorTypes,actorSchemas,actorPath,validActorRecord,validActorInputId as validId} from './actor-contract.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
export {actorDirections,actorFrameFolderInfo};
const directions=new Set(actorDirections.map(([id])=>id));
const hash=/^[a-f0-9]{64}$/u;
const motionKey=/^[a-z][a-z0-9_-]{0,63}$/iu;
const schemaVersion='ngs.actor-assembly.v2';
const frameFolderKey=pin=>pin.folderPath;
const voiceKey=({id,sha256})=>JSON.stringify([id,sha256]);
const sourceLabels={v2v:'V2V',i2v:'I2V',spritesheet:'SpriteSheet'};
const variantLabels={pixel:'픽셀',quarter:'축소'};
const layerLabels={raw:'원본',alpha:'투명',pixel:'픽셀'};

const editionSize=({sourceWidth:w,sourceHeight:h})=>Number.isInteger(w)&&Number.isInteger(h)?' '+(w===h?w:w+'×'+h):'';

export function actorAnimationChoices(data){
 const rows=new Map(),npcId=data?.npc?.id;
 const add=(track,label,source='v2v',variant=label.endsWith(' · 픽셀')?'pixel':label.endsWith(' · 축소')?'quarter':null)=>{
  for(const pin of track.frameFolders??[]){
   const info=actorFrameFolderInfo(pin.folderPath,npcId);
   if(!info||info.direction!==track.direction||info.layer!==pin.layer)continue;
   const directionLabel=actorDirections.find(([d])=>d===info.direction)[1];
   const urls=(track.frames??[]).map(f=>source==='spritesheet'?f.url:f[info.layer+'Url']);
   const preview=urls.length&&urls.every(url=>typeof url==='string'&&url)?{kind:'frames',urls,fps:track.fps}:null;
   rows.set(pin.folderPath,{pin:{folderPath:pin.folderPath},key:pin.folderPath,source,variant,direction:info.direction,
    label:label+' · '+directionLabel+' · '+layerLabels[info.layer],preview});
  }
 };
 for(const row of data?.animationCatalog??[])
  for(const set of row.frameSets??[])for(const d of set.directions??[])add(d,row.name);
 for(const set of data?.frameSets??[])
  for(const d of set.directions??[])add(d,set.presetId+' · '+set.posePreset);
 for(const row of data?.spriteAnimations??[])
  for(const d of row.directions??[])for(const [variant,a] of Object.entries(d.artifacts??{}))
   if(Array.isArray(a.frames)&&a.frames.length===a.frameCount&&validNpcSpriteFrameGeometry(a))add({...a,direction:d.direction,fps:d.fps??row.fps,frameFolders:a.frameFolders},row.name+' · '+(row.upscaleSource?'V2V · 2배 업스케일':row.v2vItemId?(variant==='source'?'원본'+editionSize(a):a.autoUpscaled?'2배 업스케일'+editionSize(a):a.upscaleFactor===4?'V2V · 4배':'V2V · 원본'):variant==='quarter'?'축소':'픽셀'),'spritesheet');
 for(const row of data?.i2vAnimations??[]){
  if(typeof row.name!=='string'||typeof row.url!=='string'||!row.url||!validId(row.id))continue;
  const key='i2v:'+row.id;
  rows.set(key,{key,source:'i2v',pin:null,direction:row.portrait?.direction,
   variant:null,label:row.name+(row.directionLabel?' · '+row.directionLabel:''),preview:{kind:'video',url:row.url}});
 }
 return [...rows.values()];
}

function checkedPin(pin,npcId){
 if(!actorFrameFolderInfo(pin?.folderPath,npcId))throw Error('ACTOR_ANIMATION_INVALID');
 return {folderPath:pin.folderPath};
}

export function actorAssemblyRecord({id,name,npcId,tts,motions,movement}){
 name=typeof name==='string'?name.trim():'';
 if(!validId(id)||!name||name.length>100||!validId(npcId)||!Array.isArray(motions))throw Error('ACTOR_FIELDS_REQUIRED');
 if(tts!==null&&(!validId(tts?.id)||!hash.test(tts.sha256??'')))throw Error('ACTOR_TTS_INVALID');
 const seen=new Set(),list=motions.map(({key,slots,variants,framePercent,durationMs})=>{
  key=typeof key==='string'?key.trim():'';
  const canonical=key.toLowerCase();
  if(!motionKey.test(key)||seen.has(canonical))throw Error('ACTOR_MOTION_KEY_INVALID');
  seen.add(canonical);
  if(framePercent!==undefined&&(!Number.isSafeInteger(framePercent)||framePercent<0||framePercent>100))throw Error('ACTOR_FRAME_PERCENT_INVALID');
  if(durationMs!==undefined&&(!Number.isSafeInteger(durationMs)||durationMs<100||durationMs>10000))throw Error('ACTOR_DURATION_INVALID');
  const playback={...(framePercent===undefined?{}:{framePercent}),...(durationMs===undefined?{}:{durationMs})};
  const build=values=>{
   if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(id=>!directions.has(id)))throw Error('ACTOR_ANIMATION_INVALID');
   return Object.fromEntries(actorDirections.map(([d])=>[d,values[d]?checkedPin(values[d],npcId):null]));
  };
  if(variants!==undefined){
   if(slots!==undefined||!variants||typeof variants!=='object'||Array.isArray(variants)||Object.keys(variants).some(x=>!actorVariants.includes(x)))throw Error('ACTOR_ANIMATION_INVALID');
   return {key,...playback,variants:Object.fromEntries(actorVariants.map(v=>[v,build(variants[v]??{})]))};
  }
  return {key,...playback,slots:build(slots)};
 });
 return {schemaVersion,id,name,npcId,motions:list,...(movement===undefined?{}:{movement}),tts:tts===null?null:{id:tts.id,sha256:tts.sha256}};
}

// Keep the original cadence and duration; skipped ticks hold the last sample.
export function actorFrameTicks(count,percent=100){
 if(count<=1)return count?[0]:[];
 if(percent===0)return [0];
 const keep=Math.min(count,Math.max(2,Math.ceil(count*percent/100)));
 const chosen=new Set(Array.from({length:keep},(_,i)=>Math.round(i*(count-1)/(keep-1))));
 let frame=0;
 return Array.from({length:count},(_,i)=>chosen.has(i)?frame=i:frame);
}

// Use the same decoded two-buffer renderer for the picker and published detail.
function loopActorFrames(el,stage,preview,onError){
 const images=[el('img'),el('img')];images.forEach(image=>{image.alt='';image.dataset.presented='false';});
 stage.replaceChildren(...images);
 const presenter=createImageFramePresenter(images);
 let stopped=false,timer,index=0,front;
 const fps=Number.isFinite(preview.fps)&&preview.fps>0?preview.fps:16;
 const interval=preview.durationMs?preview.durationMs/preview.urls.length:1000/fps;
 let deadline;
 async function tick(){
  const start=performance.now(),url=preview.urls[index];
  if(url!==front){
   const commit=await presenter.stage(url);
   if(stopped)return;
   if(!commit?.()){onError();return;}
   front=url;
  }
  if(stopped||preview.urls.length===1)return;
  index=(index+1)%preview.urls.length;
  deadline=(deadline??start)+interval;
  timer=setTimeout(tick,Math.max(0,deadline-performance.now()));
 }
 void tick();
 return (keepFrame=false)=>{stopped=true;clearTimeout(timer);if(!keepFrame)stage.replaceChildren();};
}

export function publishedActorMotionChoices(settings,workspace){
 if(workspace?.npc?.id!==settings.npcId)return [];
 const eligible=new Map(actorAnimationChoices(workspace).filter(row=>row.pin&&row.preview?.kind==='frames')
  .map(row=>[frameFolderKey(row.pin),row]));
 return settings.motions.map(motion=>({key:motion.key,framePercent:motion.framePercent??100,durationMs:motion.durationMs??actorDefaultDurationMs,lanes:(motion.variants?actorVariants:['legacy']).map(variant=>{
  const slots=variant==='legacy'?motion.slots:motion.variants[variant];
  return {variant,directions:actorDirections.map(([direction,label])=>{
   const pin=slots[direction];
   return {direction,label,assigned:!!pin,clip:(pin&&eligible.get(frameFolderKey(pin)))??null};
  })};
 })}));
}

export function publishedActorVoice(settings,rows){
 return settings.tts?rows.find(row=>row.ttsKind==='voice'&&
  row.id===settings.tts.id&&row.sha256===settings.tts.sha256)??null:null;
}

export async function mountActorWorkspace({items,detail,tools,projectId,request,submit,deleteActor,signal,storage,item}){
 const doc=detail.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(text)=>{const b=el('button',text,'prop-control');b.type='button';return b;};
 const option=(title,value='')=>{const o=el('option',title);o.value=value;return o;};
 const field=(title,input)=>{const f=el('label',title,'prop-form-field');f.append(input);return f;};
 const storeKey='ngs:actor-drafts:v2:'+projectId;
 let actors=[];
 try{storage??=globalThis.localStorage;actors=(JSON.parse(storage.getItem(storeKey)??'[]')??[]).map(actorAssemblyRecord);}catch{}
 let roster=[],voices=[],published=[],active=null,readSequence=0,refreshEditor,closeFramePicker,closeActorDialog,listError=false;
 const add=button('+');add.disabled=!submit;
 const message=el('p',undefined,'meta');message.setAttribute('role','status');
 const content=el('section');
 detail.replaceChildren(content,message);
 const layout=mountCatalogRosterLayout({items,tools,signal,create:()=>add,createLabel:'Actor 생성 요청',searchLabel:'Actor 이름 검색',
  searchId:'actor-search',searchKey:'ngs:actor-search:'+projectId,onChange:draw,
  deleteItem:deleteActor?row=>deleteActor({actorId:row.id,...row.expected}):undefined,canDelete:row=>Boolean(row.expected),
  confirmDelete:true,deleteMessage:'선택한 Actor마다 정식 삭제 요청을 보내요. 연결된 NPC, 프레임, 음성은 그대로 남습니다. 스토리가 사용 중인 Actor는 삭제할 수 없어요.',
  refresh:async()=>{
   await loadActors();if(signal.aborted)return;
   draw();if(active)showActor(published.find(a=>a.actorId===active)??null);
   if(refreshEditor){await loadChoices();if(!signal.aborted)await refreshEditor?.();}
  }});
 function draw(){
  const all=[...published.map(row=>({id:row.actorId,name:row.settings.name,published:row})),
    ...actors.map(draft=>({id:draft.id,name:draft.name+' · 브라우저 초안',draft}))];
  const records=layout.page(searchCatalogRoster(all,layout.query,['name']));
  const rows=records.map(row=>{
   const r=layout.row({id:row.id,title:row.name,href:'#actor-'+row.id,current:row.id===active,
    expected:row.published?{revision:row.published.revision,officialRequestId:row.published.officialRequestId}:undefined});
   r.link.addEventListener('click',e=>{e.preventDefault();if(row.published)showActor(row.published);else if(submit)void openEditor(row.draft);});
   return r.entry;
  });
  layout.replace(rows.length?rows:[el('li',listError?'게시 목록을 불러오지 못했어요. 새로고침으로 다시 확인할 수 있습니다.':'게시된 Actor가 없습니다.','meta')]);
 }
 let stopDetail;
 signal.addEventListener('abort',()=>stopDetail?.(),{once:true});
 const actorUrl=actorPath+'?'+new URLSearchParams({projectId});
 function showActor(row){
  stopDetail?.();stopDetail=null;
  active=row?.actorId??null;draw();
  if(!row){
   content.replaceChildren(el('h3','Actor 제작'),el('p',submit?'+를 눌러 새 Actor를 요청하세요.':'게시된 Actor를 목록에서 확인할 수 있어요.','meta'));
   return;
  }
  const editButton=button('메타 수정');editButton.hidden=!submit;
  editButton.addEventListener('click',()=>void openEditor({id:row.actorId,...row.settings},row));
  const deleteButton=button('삭제 요청');deleteButton.hidden=!deleteActor;
  deleteButton.addEventListener('click',()=>confirmDelete(row));
  const motionHost=el('section',undefined,'actor-detail-media'),voiceHost=el('section',undefined,'actor-detail-media');
  content.replaceChildren(el('h3',row.settings.name),el('p','리비전 '+row.revision+' · NPC '+row.settings.npcId,'meta'),
   el('p','이동 속도 · 걷기 '+(row.settings.movement??actorDefaultMovement).walkSpeed+' / 달리기 '+(row.settings.movement??actorDefaultMovement).runSpeed+' 단위/초'+(row.settings.movement?'':' (기본값)'),'meta'),
   el('p','QHD 표시 배율 · '+(row.settings.displayScalePercent??100)+'%','meta'),
   el('h4','캐릭터 메타'),el('p',row.characterNotes,'actor-notes'),el('h4','생성 요청 사항'),el('p',row.intent,'actor-notes'),
   motionHost,voiceHost,editButton,deleteButton);
  const scope=new AbortController();
  let stopFrames,stopVoice;
  stopDetail=()=>{scope.abort();stopFrames?.();stopVoice?.();};
  const motionHeading=el('h4','최종 애니메이션'),voiceHeading=el('h4','연결된 TTS');
  motionHost.append(motionHeading,el('p',row.settings.motions.length?'연결된 프레임을 확인하는 중입니다.':'연결된 모션이 없습니다.','meta'));
  voiceHost.append(voiceHeading,el('p',row.settings.tts?'연결된 음성을 확인하는 중입니다.':'연결된 음성이 없습니다.','meta'));
  if(row.settings.motions.length)void (async()=>{
   try{
    const data=await request(npcUrl(row.settings.npcId),{signal:scope.signal});
    if(scope.signal.aborted)return;
    const groups=publishedActorMotionChoices(row.settings,data);
    drawMotionPreview(groups);
   }catch{if(!scope.signal.aborted)motionHost.replaceChildren(motionHeading,el('p','연결된 프레임을 불러오지 못했어요. 목록을 갱신해 주세요.','meta'));}
  })();
  if(row.settings.tts)void (async()=>{
   try{
    const rows=await readAudioCatalogRows({kind:'tts',request:path=>request(path,{signal:scope.signal}),signal:scope.signal});
    if(scope.signal.aborted)return;
    const voice=publishedActorVoice(row.settings,rows);
    if(!voice){voiceHost.replaceChildren(voiceHeading,el('p','정확히 일치하는 게시된 음성을 찾지 못했어요.','meta'));return;}
    const audio=el('audio'),status=el('p',undefined,'meta');
    audio.controls=true;audio.preload='none';audio.src=voice.url;
    audio.setAttribute('aria-label',voice.title);
    status.setAttribute('role','status');
    audio.addEventListener('error',()=>{status.textContent='연결된 음성을 재생할 수 없어요.';},{signal:scope.signal});
    stopVoice=()=>{audio.pause();audio.removeAttribute('src');audio.load();};
    voiceHost.replaceChildren(voiceHeading,el('p',voice.title,'meta'),audio,status);
   }catch{if(!scope.signal.aborted)voiceHost.replaceChildren(voiceHeading,el('p','연결된 음성을 불러오지 못했어요. 목록을 갱신해 주세요.','meta'));}
  })();
  function drawMotionPreview(groups){
   if(!groups.length){motionHost.replaceChildren(motionHeading,el('p','이 NPC의 연결된 프레임을 찾지 못했어요.','meta'));return;}
   const keySelect=el('select'),lanes=el('div',undefined,'actor-frame-types'),dirs=el('div',undefined,'actor-direction-grid');
   const stage=el('div',undefined,'actor-frame-preview'),info=el('p',undefined,'meta'),toggle=button('일시 정지');
   const controls=el('div',undefined,'actor-detail-controls');
   let laneId,direction,visible,framePercent,durationMs;
   keySelect.append(...groups.map(m=>option(m.key,m.key)));
   keySelect.value=groups.find(m=>m.lanes.some(l=>l.directions.some(d=>d.clip)))?.key??groups[0].key;
   lanes.setAttribute('role','group');lanes.setAttribute('aria-label','프레임 버전');
   dirs.setAttribute('role','group');dirs.setAttribute('aria-label','방향');
   info.setAttribute('role','status');toggle.hidden=true;
   controls.append(field('모션 키',keySelect),lanes,dirs);
   motionHost.replaceChildren(motionHeading,controls,stage,toggle,info);
   function play(){
    stopFrames?.();stopFrames=null;
    const preview=visible?.clip?.preview;toggle.hidden=!preview||framePercent===0;stage.hidden=!preview;
    if(!preview){stage.replaceChildren();return;}
    toggle.textContent='일시 정지';
    stopFrames=loopActorFrames(el,stage,{...preview,durationMs,urls:actorFrameTicks(preview.urls.length,framePercent).map(i=>preview.urls[i])},()=>{
     info.textContent='연결된 프레임을 불러오지 못했어요.';toggle.hidden=true;stopFrames?.();stopFrames=null;
    });
   }
   toggle.addEventListener('click',()=>{
    if(!stopFrames){play();return;}
    // Keep the currently visible frame when paused.
    stopFrames(true);stopFrames=null;toggle.textContent='다시 재생';
   },{signal:scope.signal});
   function draw(){
    const group=groups.find(m=>m.key===keySelect.value);
    framePercent=group.framePercent;durationMs=group.durationMs;
    const lane=group.lanes.find(l=>l.variant===laneId)??group.lanes.find(l=>l.directions.some(d=>d.clip))??group.lanes[0];
    laneId=lane.variant;
    const selected=lane.directions.find(d=>d.direction===direction&&d.clip)??lane.directions.find(d=>d.clip);
    direction=selected?.direction;visible=selected;
    lanes.replaceChildren(...group.lanes.map(({variant})=>{
     const control=button(variantLabels[variant]??'기존 프레임');
     control.dataset.actorDetailVariant=variant;control.setAttribute('aria-pressed',String(variant===laneId));
     control.addEventListener('click',()=>{laneId=variant;draw();lanes.querySelector('[aria-pressed=true]')?.focus();});return control;
    }));
    dirs.replaceChildren(...[...lane.directions.slice(0,4),null,...lane.directions.slice(4)].map(d=>{
     if(!d){const center=el('span','8방향','actor-direction-center');center.setAttribute('aria-hidden','true');return center;}
     const control=button(d.label);control.dataset.actorDetailDirection=d.direction;control.disabled=!d.clip;
     control.setAttribute('aria-pressed',String(d.direction===direction));
     if(!d.clip)control.title=d.assigned?'연결된 최종 프레임을 찾지 못했어요.':'프레임 폴더가 연결되지 않았어요.';
     control.addEventListener('click',()=>{direction=d.direction;draw();dirs.querySelector('[aria-pressed=true]')?.focus();});return control;
    }));
    info.textContent=selected?.clip?selected.clip.label+' · 프레임 '+framePercent+'% · '+durationMs+'ms/회':'이 버전에 재생 가능한 최종 프레임이 없습니다.';
    play();
   }
   keySelect.addEventListener('change',()=>{laneId=null;draw();},{signal:scope.signal});
   draw();
  }
 }
 function confirmDelete(row){
  const modal=el('dialog',undefined,'actor-frame-picker');modal.setAttribute('aria-label','Actor 삭제 요청');
  const cancel=button('취소'),apply=button('삭제 요청 보내기'),status=el('p',undefined,'meta');
  status.setAttribute('role','status');
  modal.append(el('h3',row.settings.name+' 삭제 요청'),el('p','이 Actor만 삭제 요청합니다. 연결된 NPC, 프레임, 음성은 남습니다. 스토리가 사용 중인 Actor는 삭제할 수 없어요.'),status,cancel,apply);
  doc.body.append(modal);modal.showModal();
  const stop=()=>modal.close();
  signal.addEventListener('abort',stop,{once:true});
  modal.addEventListener('close',()=>{signal.removeEventListener('abort',stop);modal.remove();},{once:true});
  modal.addEventListener('cancel',event=>{if(apply.disabled)event.preventDefault();});
  cancel.addEventListener('click',stop);
  apply.addEventListener('click',async()=>{
   apply.disabled=true;cancel.disabled=true;
   try{
    await deleteActor(row);
    if(signal.aborted)return;
    message.textContent='Actor 삭제 요청을 접수했어요. 처리가 끝나면 목록을 새로고침해 주세요.';
    modal.close();
   }catch{
    if(signal.aborted)return;
    status.textContent='삭제 요청을 접수하지 못했어요. 다시 시도해 주세요.';
    apply.disabled=false;cancel.disabled=false;
   }
  });
 }
 async function loadActors(){
  try{const index=await request(actorUrl);if(!Array.isArray(index.actors))throw Error('ACTOR_READ_INVALID');published=index.actors.filter(validActorRecord);listError=false;}
  catch{listError=true;}
 }
 const npcUrl=(id)=>'/api/npc-workspace?'+new URLSearchParams({projectId,...(id?{npcId:id}:{})});
 async function loadChoices(){
  const index=await request(npcUrl());
  roster=(index.npcs??[]).filter(x=>validId(x.id));
  voices=await readAudioCatalogRows({kind:'tts',request,signal}).catch(()=>[]);
 }
 let opening=false;
 async function openEditor(initial,record=null){
  if(!submit||opening||closeActorDialog)return;
  opening=true;
  try{await loadChoices();if(!signal.aborted)edit(initial,record);}
  catch{message.textContent='NPC 목록을 읽지 못했어요. 다시 시도해 주세요.';}
  finally{opening=false;}
 }
 function edit(initial,publishedActor){
  closeFramePicker?.();readSequence++;if(signal.aborted)return;
  const dialog=el('dialog',undefined,'actor-frame-picker actor-editor');
  dialog.setAttribute('aria-label',publishedActor?'Actor 메타 수정':'Actor 생성 요청');
  const returnFocus=doc.activeElement;
  let closed=false,saving=false;
  const cleanup=()=>{
   if(closed)return;
   closed=true;closeFramePicker?.();readSequence++;refreshEditor=null;closeActorDialog=null;
   signal.removeEventListener('abort',close);dialog.remove();if(!signal.aborted&&returnFocus?.isConnected)returnFocus.focus();
  };
  const close=()=>{if(dialog.open)dialog.close();cleanup();};
  closeActorDialog=close;signal.addEventListener('abort',close,{once:true});
  dialog.addEventListener('close',cleanup,{once:true});
  dialog.addEventListener('cancel',event=>{if(saving)event.preventDefault();});
  const name=el('input'),npc=el('select'),tts=el('select'),motionList=el('div',undefined,'actor-motion-list');
  const note=el('p',undefined,'meta');note.setAttribute('role','status');
  const save=button(publishedActor?'메타 수정 요청':'생성 요청'),cancel=button('닫기'),addMotion=button('모션 추가'),brief=el('textarea');
  brief.maxLength=4000;brief.value=publishedActor?.characterNotes??'';brief.rows=5;
  const audio=el('audio');audio.controls=true;audio.preload='none';audio.hidden=true;
  const id=initial.id,motions=structuredClone(initial.motions);
  let choices=[],wantedTts=initial.tts,loading=false;
  name.value=initial.name;name.maxLength=100;name.required=true;
  const movement=initial.movement??actorDefaultMovement;
  const speedInput=value=>{
   const input=el('input');input.type='number';input.min='1';input.max='2000';input.step='1';input.required=true;input.value=String(value);
   return input;
  };
  const walkSpeed=speedInput(movement.walkSpeed),runSpeed=speedInput(movement.runSpeed);
  const displayScale=speedInput(initial.displayScalePercent??100);displayScale.max='400';
  displayScale.dataset.actorDisplayScale='true';
  function npcOptions(value){
   npc.replaceChildren(option('NPC 선택'),...roster.map(row=>option(row.name??row.id,row.id)));
   if(value&&!roster.some(row=>row.id===value)){const missing=option('기존 NPC를 찾을 수 없음',value);missing.disabled=true;npc.append(missing);}
   npc.value=value;
  }
  npcOptions(initial.npcId);
  dialog.append(el('h3',dialog.getAttribute('aria-label')),
   el('p',publishedActor?'게시된 메타만 수정합니다. 기존 프레임과 음원은 그대로 둡니다.':'선택한 NPC·프레임·TTS를 바탕으로 문서 워커가 캐릭터 메타를 작성합니다.','meta'),
   field('Actor 이름',name),field('NPC',npc),field('TTS',tts),audio,field('걷기 속도 (단위/초)',walkSpeed),field('달리기 속도 (단위/초)',runSpeed),
   el('p','맵 좌표 1,000 단위 기준입니다. 움직이는 거리만 바뀌고 애니메이션 재생 속도는 유지됩니다.','meta'),
   field('QHD 표시 배율 (%)',displayScale),el('p','2560×1440 배경에서 100%는 원본 프레임과 같은 픽셀 크기입니다.','meta'),motionList,addMotion,
   field(publishedActor?'캐릭터 메타':'요청 사항',brief),save,cancel,note);
  cancel.addEventListener('click',close);

  function pickFrameFolder(slots,variant,direction,label,initial,trigger){
   closeFramePicker?.();
   const modal=el('dialog',undefined,'actor-frame-picker');
   const heading=el('h3',label+' 프레임 폴더 선택'),types=el('div',undefined,'actor-frame-types');
   modal.setAttribute('aria-label',heading.textContent);types.setAttribute('role','group');types.setAttribute('aria-label','애니메이션 종류');
   const list=el('ul',undefined,'actor-frame-choices'),stage=el('div',undefined,'actor-frame-preview');
   const info=el('p','애니메이션 종류를 먼저 선택하세요.','meta');info.setAttribute('role','status');
   const confirm=button('프레임 폴더 사용'),clear=button('연결 해제'),cancel=button('닫기');
   const body=el('div',undefined,'actor-frame-picker-body'),foot=el('div',undefined,'actor-frame-picker-actions');
   body.append(list,stage);foot.append(clear,cancel,confirm);modal.append(heading,types,body,info,foot);
   let selected=null,source=null,closed=false,stopPreview;
   const cleanup=()=>{
    if(closed)return;
    closed=true;stopPreview?.();signal.removeEventListener('abort',close);modal.remove();
    if(closeFramePicker===close)closeFramePicker=null;
   };
   const close=()=>{if(modal.open)modal.close();cleanup();};
   closeFramePicker=close;signal.addEventListener('abort',close,{once:true});
   modal.addEventListener('close',cleanup,{once:true});
   function play(row){
    stopPreview?.();stopPreview=null;stage.replaceChildren();
    const p=row?.preview;
    if(!p)return;
    if(p.kind==='video'){
     const v=el('video');v.src=p.url;v.loop=v.muted=v.autoplay=v.playsInline=true;v.controls=true;
     v.addEventListener('error',()=>{info.textContent='동영상 미리보기를 불러오지 못했어요.';},{once:true});
     stage.append(v);void v.play().catch(()=>{});
     stopPreview=()=>{v.pause();v.removeAttribute('src');v.load();};
     return;
    }
    stopPreview=loopActorFrames(el,stage,p,()=>{info.textContent='프레임 미리보기를 불러오지 못했어요.';});
   }
   function drawChoices(selectedKey){
    const rows=choices.filter(r=>r.source===source&&(!variant||!r.variant||r.variant===variant)).sort((a,b)=>Number(b.direction===direction)-Number(a.direction===direction)||a.label.localeCompare(b.label,'ko'));
    const buttons=new Map();
    function highlight(row){
     selected=row;confirm.disabled=!row?.pin;
     for(const [key,b] of buttons)b.setAttribute('aria-pressed',String(key===row?.key));
     info.textContent=!row?'목록에서 항목을 선택하면 미리보기가 재생됩니다.':!row.pin?'I2V MP4는 미리보기만 가능해요. Actor 연결에는 프레임 폴더가 필요합니다.':row.pin.folderPath;
     play(row);
    }
    list.replaceChildren(...rows.map(row=>{
     const li=el('li'),b=button(row.label);buttons.set(row.key,b);li.append(b);
     b.addEventListener('click',()=>highlight(row));return li;
    }));
    if(!rows.length)list.append(el('li','표시할 애니메이션이 없어요.','meta'));
    highlight(rows.find(r=>r.key===selectedKey)??null);
   }
   const tabs=Object.entries(sourceLabels).map(([id,title])=>{
    const b=button(title);b.setAttribute('aria-pressed','false');
    b.addEventListener('click',()=>chooseSource(id));
    return [id,b];
   });
   function chooseSource(id,key){
    source=id;for(const [candidate,b] of tabs)b.setAttribute('aria-pressed',String(candidate===id));
    drawChoices(key);
   }
   types.append(...tabs.map(([,b])=>b));
   confirm.disabled=true;clear.hidden=!slots[direction];
   const apply=pin=>{
    slots[direction]=pin;close();renderMotions();
    motionList.querySelectorAll('[data-actor-frame-slot]')[slotIndex]?.focus();
   };
   const slotIndex=[...motionList.querySelectorAll('[data-actor-frame-slot]')].indexOf(trigger);
   confirm.addEventListener('click',()=>{if(selected?.pin)apply(selected.pin);});
   clear.addEventListener('click',()=>apply(null));
   cancel.addEventListener('click',()=>{close();trigger.focus();});
   if(initial)chooseSource(initial.source,initial.key);
   doc.body.append(modal);modal.showModal();
  }

  function renderMotions(){
   closeFramePicker?.();
   const entries=new Map(choices.filter(row=>row.pin).map(row=>[frameFolderKey(row.pin),row]));
   motionList.replaceChildren(...motions.map((motion,index)=>{
    const box=el('section',undefined,'actor-motion'),key=el('input'),remove=button('모션 제거');
    key.value=motion.key;key.maxLength=64;key.placeholder='walk, run, heavy_attack';
    key.addEventListener('input',()=>{motion.key=key.value;});
    remove.addEventListener('click',()=>{motions.splice(index,1);renderMotions();});
    function renderGrid(slots,variant){
     const laneLabel=variant?variantLabels[variant]:'기존 프레임';
     const grid=el('div',undefined,'actor-direction-grid');
     grid.setAttribute('role','group');grid.setAttribute('aria-label',laneLabel+' 8방향');
     for(const cell of [...actorDirections.slice(0,4),null,...actorDirections.slice(4)]){
     if(!cell){const center=el('span','8방향','actor-direction-center');center.setAttribute('aria-hidden','true');grid.append(center);continue;}
     const [direction,label]=cell,chosen=slots[direction],current=chosen&&entries.get(frameFolderKey(chosen));
     const open=button(current?.label??(chosen?'기존 참조를 찾을 수 없음':'프레임 폴더 선택'));
     open.dataset.actorFrameSlot=direction;if(variant)open.dataset.actorFrameVariant=variant;open.disabled=loading||saving||!npc.value;open.setAttribute('aria-label',(variant?laneLabel+' ':'')+label+' 프레임 폴더');
     open.setAttribute('aria-haspopup','dialog');
     open.addEventListener('click',()=>pickFrameFolder(slots,variant,direction,variant?laneLabel+' '+label:label,current,open));
     const path=el('code',chosen?.folderPath??'', 'actor-frame-folder');path.hidden=!chosen;
     const control=el('div',undefined,'prop-form-field');control.append(el('span',label),open,path);grid.append(control);
    }
     box.append(el('h4',laneLabel),grid);
    }
    const percent=el('input');percent.type='number';percent.min='0';percent.max='100';percent.step='1';
    percent.value=String(motion.framePercent??100);percent.dataset.actorFramePercent=String(index);
    percent.addEventListener('input',()=>{motion.framePercent=percent.value===''?NaN:Number(percent.value);});
    const duration=el('input');duration.type='number';duration.min='100';duration.max='10000';duration.step='1';
    duration.value=String(motion.durationMs??actorDefaultDurationMs);duration.dataset.actorDuration=String(index);
    duration.addEventListener('input',()=>{motion.durationMs=duration.validity.valid&&duration.value!==''?duration.valueAsNumber:NaN;});
    box.append(field('모션 키 (영문)',key),field('프레임 사용률 (%) · 0은 첫 장 고정',percent),field('한 번 재생 시간 (ms)',duration),remove);
    if(motion.variants)for(const v of actorVariants)renderGrid(motion.variants[v],v);
    else{
     renderGrid(motion.slots,null);
     for(const v of actorVariants){
      const migrate=button('기존 프레임을 '+variantLabels[v]+'로 옮기기');
      migrate.addEventListener('click',()=>{
       motion.variants=Object.fromEntries(actorVariants.map(x=>[x,x===v?motion.slots:{}]));
       delete motion.slots;renderMotions();
      });
      box.append(migrate);
     }
    }
    return box;
   }));
  }
  let voiceOptions=new Map();
  function refreshVoice(){
   voiceOptions=new Map(voices.filter(row=>row.ttsKind==='voice'&&(!row.npcId||row.npcId===npc.value||wantedTts&&voiceKey(row)===voiceKey(wantedTts))).map(row=>[voiceKey(row),row]));
   tts.replaceChildren(option('TTS 없음'),...Array.from(voiceOptions,([key,row])=>option(row.title,key)));
   const value=wantedTts?voiceKey(wantedTts):'';
   if(value&&!voiceOptions.has(value)){
    const missing=option('기존 TTS를 찾을 수 없음',value);missing.disabled=true;tts.append(missing);
   }
   tts.value=value;
   const voice=voiceOptions.get(value);
   audio.hidden=!voice;
   if(voice)audio.src=voice.url;else audio.removeAttribute('src');
  }
  async function refreshNpc(){
   const seq=++readSequence;loading=Boolean(npc.value);save.disabled=loading||saving;
   choices=[];refreshVoice();renderMotions();
   if(!npc.value)return;
   try{
    const result=await request(npcUrl(npc.value));
    if(signal.aborted||seq!==readSequence)return;
    choices=actorAnimationChoices(result);
    note.textContent=choices.some(row=>row.pin)?'':'이 NPC에 선택할 수 있는 프레임 폴더가 없어요.';
   }catch{
    if(signal.aborted||seq!==readSequence)return;
    note.textContent='이 NPC의 애니메이션을 읽지 못했어요.';
   }
   if(signal.aborted||seq!==readSequence)return;
   loading=false;save.disabled=saving;renderMotions();
  }
  npc.addEventListener('change',()=>{
   for(const motion of motions){if(motion.variants)for(const v of actorVariants)motion.variants[v]={};else motion.slots={};}wantedTts=null;void refreshNpc();
  });
  tts.addEventListener('change',()=>{
   const voice=voiceOptions.get(tts.value);
   wantedTts=voice?{id:voice.id,sha256:voice.sha256}:null;refreshVoice();
  });
  addMotion.addEventListener('click',()=>{if(motions.length>=24)return;motions.push({key:'',framePercent:100,variants:{pixel:{},quarter:{}}});renderMotions();});
  let previous=null;
  save.addEventListener('click',async()=>{
   if(saving||loading)return;
   const move={walkSpeed:walkSpeed.valueAsNumber,runSpeed:runSpeed.valueAsNumber};
   if(!walkSpeed.validity.valid||!runSpeed.validity.valid||move.runSpeed<move.walkSpeed){
    note.textContent='이동 속도는 1~2000 정수로 입력하고, 달리기는 걷기보다 느리지 않게 지정해 주세요.';return;
   }
   if(!displayScale.validity.valid){note.textContent='표시 배율은 1~400% 사이의 정수로 입력해 주세요.';return;}
   let settings;
   try{
    const {name:actorName,npcId,tts:ttsPin,motions:motionPins}=actorAssemblyRecord({id,name:name.value,npcId:npc.value,tts:wantedTts,motions});
    settings={name:actorName,npcId,tts:ttsPin,motions:motionPins.map(m=>({...m,durationMs:m.durationMs??actorDefaultDurationMs})),movement:move,displayScalePercent:displayScale.valueAsNumber};
   }catch(e){note.textContent=e.message==='ACTOR_MOTION_KEY_INVALID'?'모션 키는 영문자로 시작하며 중복될 수 없어요.':e.message==='ACTOR_DURATION_INVALID'?'한 번 재생 시간은 100~10000ms 정수로 입력해 주세요.':'Actor 이름, NPC와 연결 정보를 확인해 주세요.';return;}
   const i=publishedActor?1:0,requestType=actorTypes[i];
   const payload={schemaVersion:actorSchemas[i],projectId,settings,...(publishedActor?
    {actorId:publishedActor.actorId,expectedRevision:publishedActor.revision,expectedOfficialRequestId:publishedActor.officialRequestId,characterNotes:brief.value.trim()}:
    {intent:brief.value.trim()})};
   if(!validActorSettings(settings)||!validActorRequest(payload,requestType)){
    note.textContent=publishedActor?'수정할 메타와 연결 정보를 확인해 주세요.':'요청 사항과 연결 정보를 확인해 주세요.';return;
   }
   const fingerprint=JSON.stringify(payload);
   if(previous?.fingerprint!==fingerprint)previous={fingerprint,command:{requestType,payload,idempotencyKey:browserRequestId()}};
   saving=true;
   const controls=[...dialog.querySelectorAll('input,select,textarea,button')].map(node=>[node,node.disabled]);
   for(const [node] of controls)node.disabled=true;
   note.textContent='접수 확인 중입니다.';
   try{
    const response=await submit(previous.command);
    const outcome=await response.json().catch(()=>null);
    if(closed)return;
    if(!isQueuedRequest(response,outcome)){
     note.textContent=response.status===409?'게시본이 변경됐어요. 목록을 갱신하고 다시 열어 주세요.':
      response.status===503||response.status===404?'Actor 요청 서비스를 사용할 수 없어요.':'요청 접수를 확인하지 못했어요.';
     return;
    }
    message.textContent=publishedActor?'메타 수정 요청을 접수했어요. 게시 후 목록에 반영됩니다.':
     'Actor 생성 요청을 접수했어요. 게시 후 목록에서 확인할 수 있습니다.';
    close();
   }catch{if(!closed)note.textContent='접수 여부를 확인하지 못했어요. 같은 요청으로 다시 확인할 수 있습니다.';}
   finally{saving=false;for(const [node,disabled] of controls)node.disabled=disabled;}
  });
  refreshEditor=()=>{npcOptions(npc.value);return refreshNpc();};
  doc.body.append(dialog);dialog.showModal();name.focus();void refreshNpc();
 }
 function newActor(){void openEditor({id:'actor.'+browserRequestId(),name:'',npcId:'',tts:null,motions:[]});}
 add.addEventListener('click',newActor,{signal});
 await loadActors();
 if(signal.aborted)return;
 showActor(published.find(row=>row.actorId===item)??published[0]??null);
}
