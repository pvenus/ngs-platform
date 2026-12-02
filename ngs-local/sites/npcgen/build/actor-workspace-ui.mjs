import {createImageFramePresenter} from './animation-frame-player.mjs';
import {validNpcSpriteFrameGeometry} from './npc-spritesheet-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';

import {actorDirections,actorVariants,actorFrameFolderInfo,validActorSettings,validActorRequest,actorTypes,actorSchemas,actorPath,validActorRecord,validActorInputId as validId} from './actor-contract.mjs';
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
   if(Array.isArray(a.frames)&&a.frames.length===a.frameCount&&validNpcSpriteFrameGeometry(a))add({...a,direction:d.direction,fps:d.fps??row.fps,frameFolders:a.frameFolders},row.name+' · '+(variant==='quarter'?'축소':'픽셀'),'spritesheet');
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

export function actorAssemblyRecord({id,name,npcId,tts,motions}){
 name=typeof name==='string'?name.trim():'';
 if(!validId(id)||!name||name.length>100||!validId(npcId)||!Array.isArray(motions))throw Error('ACTOR_FIELDS_REQUIRED');
 if(tts!==null&&(!validId(tts?.id)||!hash.test(tts.sha256??'')))throw Error('ACTOR_TTS_INVALID');
 const seen=new Set(),list=motions.map(({key,slots,variants})=>{
  key=typeof key==='string'?key.trim():'';
  const canonical=key.toLowerCase();
  if(!motionKey.test(key)||seen.has(canonical))throw Error('ACTOR_MOTION_KEY_INVALID');
  seen.add(canonical);
  const build=values=>{
   if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(id=>!directions.has(id)))throw Error('ACTOR_ANIMATION_INVALID');
   return Object.fromEntries(actorDirections.map(([d])=>[d,values[d]?checkedPin(values[d],npcId):null]));
  };
  if(variants!==undefined){
   if(slots!==undefined||!variants||typeof variants!=='object'||Array.isArray(variants)||Object.keys(variants).some(x=>!actorVariants.includes(x)))throw Error('ACTOR_ANIMATION_INVALID');
   return {key,variants:Object.fromEntries(actorVariants.map(v=>[v,build(variants[v]??{})]))};
  }
  return {key,slots:build(slots)};
 });
 return {schemaVersion,id,name,npcId,motions:list,tts:tts===null?null:{id:tts.id,sha256:tts.sha256}};
}

export async function mountActorWorkspace({items,detail,tools,projectId,request,submit,signal,storage}){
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
  searchId:'actor-search',searchKey:'ngs:actor-search:'+projectId,onChange:draw,refresh:async()=>{
   await loadActors();if(signal.aborted)return;
   draw();if(active)showActor(published.find(a=>a.actorId===active)??null);
   if(refreshEditor){await loadChoices();if(!signal.aborted)await refreshEditor?.();}
  }});
 function draw(){
  const all=[...published.map(row=>({id:row.actorId,name:row.settings.name,published:row})),
    ...actors.map(draft=>({id:draft.id,name:draft.name+' · 브라우저 초안',draft}))];
  const records=layout.page(searchCatalogRoster(all,layout.query,['name']));
  const rows=records.map(row=>{
   const r=layout.row({id:row.id,title:row.name,href:'#actor-'+row.id,current:row.id===active});
   r.link.addEventListener('click',e=>{e.preventDefault();if(row.published)showActor(row.published);else if(submit)void openEditor(row.draft);});
   return r.entry;
  });
  layout.replace(rows.length?rows:[el('li',listError?'게시 목록을 불러오지 못했어요. 새로고침으로 다시 확인할 수 있습니다.':'게시된 Actor가 없습니다.','meta')]);
 }
 const actorUrl=actorPath+'?'+new URLSearchParams({projectId});
 function showActor(row){
  active=row?.actorId??null;draw();
  if(!row){
   content.replaceChildren(el('h3','Actor 제작'),el('p',submit?'+를 눌러 새 Actor를 요청하세요.':'게시된 Actor를 목록에서 확인할 수 있어요.','meta'));
   return;
  }
  const editButton=button('메타 수정');editButton.hidden=!submit;
  editButton.addEventListener('click',()=>void openEditor({id:row.actorId,...row.settings},row));
  const motions=el('ul');
  for(const motion of row.settings.motions){
   const count=lane=>Object.values(lane).filter(Boolean).length+'/8';
   const summary=motion.variants?actorVariants.map(v=>variantLabels[v]+' '+count(motion.variants[v])).join(' · '):'기존 '+count(motion.slots);
   motions.append(el('li',motion.key+' · '+summary+' 방향 연결'));
  }
  content.replaceChildren(el('h3',row.settings.name),el('p','리비전 '+row.revision+' · NPC '+row.settings.npcId,'meta'),
   el('h4','캐릭터 메타'),el('p',row.characterNotes,'actor-notes'),el('h4','생성 요청 사항'),el('p',row.intent,'actor-notes'),
   el('p','TTS: '+(row.settings.tts?.id??'없음'),'meta'),motions,editButton);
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
  function npcOptions(value){
   npc.replaceChildren(option('NPC 선택'),...roster.map(row=>option(row.name??row.id,row.id)));
   if(value&&!roster.some(row=>row.id===value)){const missing=option('기존 NPC를 찾을 수 없음',value);missing.disabled=true;npc.append(missing);}
   npc.value=value;
  }
  npcOptions(initial.npcId);
  dialog.append(el('h3',dialog.getAttribute('aria-label')),
   el('p',publishedActor?'게시된 메타만 수정합니다. 기존 프레임과 음원은 그대로 둡니다.':'선택한 NPC·프레임·TTS를 바탕으로 문서 워커가 캐릭터 메타를 작성합니다.','meta'),
   field('Actor 이름',name),field('NPC',npc),field('TTS',tts),audio,motionList,addMotion,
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
    const images=[el('img'),el('img')];images.forEach(i=>{i.alt='';i.dataset.presented='false';});
    stage.append(...images);
    const presenter=createImageFramePresenter(images);
    let stopped=false,timer,index=0;
    const fps=Number.isFinite(p.fps)&&p.fps>0?Math.min(60,p.fps):16;
    async function tick(){
     const start=performance.now(),commit=await presenter.stage(p.urls[index]);
     if(stopped)return;
     if(!commit?.()){info.textContent='프레임 미리보기를 불러오지 못했어요.';return;}
     index=(index+1)%p.urls.length;
     timer=setTimeout(tick,Math.max(0,1000/fps-(performance.now()-start)));
    }
    stopPreview=()=>{stopped=true;clearTimeout(timer);};
    void tick();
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
    box.append(field('모션 키 (영문)',key),remove);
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
   voiceOptions=new Map(voices.filter(row=>row.npcId===npc.value&&row.ttsKind!=='dialogue').map(row=>[voiceKey(row),row]));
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
  addMotion.addEventListener('click',()=>{if(motions.length>=24)return;motions.push({key:'',variants:{pixel:{},quarter:{}}});renderMotions();});
  let previous=null;
  save.addEventListener('click',async()=>{
   if(saving||loading)return;
   let settings;
   try{
    const {name:actorName,npcId,tts:ttsPin,motions:motionPins}=actorAssemblyRecord({id,name:name.value,npcId:npc.value,tts:wantedTts,motions});
    settings={name:actorName,npcId,tts:ttsPin,motions:motionPins};
   }catch(e){note.textContent=e.message==='ACTOR_MOTION_KEY_INVALID'?'모션 키는 영문자로 시작하며 중복될 수 없어요.':'Actor 이름, NPC와 연결 정보를 확인해 주세요.';return;}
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
 showActor(published[0]??null);
}
