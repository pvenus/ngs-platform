import {npcSpriteId,validNpcSpriteFrameGeometry} from './npc-spritesheet-contract.mjs';
import {browserRequestId} from './browser-request-id.mjs';
import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {readAudioCatalogRows} from './local-audio-workspace.mjs';

export const actorDirections=[['nw','북서'],['n','북'],['ne','북동'],['w','서'],['e','동'],['sw','남서'],['s','남'],['se','남동']];
const directions=new Set(actorDirections.map(([id])=>id));
const safeId=/^[a-z0-9][a-z0-9._:-]{0,159}$/iu;
const hash=/^[a-f0-9]{64}$/u;
const motionKey=/^[a-z][a-z0-9_-]{0,63}$/iu;
const schemaVersion='ngs.actor-assembly.v2';
const validId=id=>typeof id==='string'&&safeId.test(id);
const frameFolderKey=pin=>pin.folderPath;
const voiceKey=({id,sha256})=>JSON.stringify([id,sha256]);
const layerLabels={raw:'원본',alpha:'투명',pixel:'픽셀'};
const pathComponent=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const nativeLayers={'animation-sequences':'raw','animation-alpha':'alpha','animation-processed-directions':'pixel','animation-frames':'pixel'};
export function actorFrameFolderInfo(folderPath,npcId){
 if(typeof folderPath!=='string'||folderPath.length>700)return null;
 const p=folderPath.split('/');
 if(!p.every(x=>pathComponent.test(x))||p[0]!=='npcs'||p[1]!==npcId)return null;
 if(p.length===7&&p[2]==='spritesheets'&&npcSpriteId.test(p[3])&&directions.has(p[4])&&['quarter','pixel'].includes(p[5])&&p[6]==='frames')
  return {direction:p[4],layer:p[5]==='pixel'?'pixel':'raw'};
 if(p.length===7&&p[2]==='animation-items'&&/^animation\.[a-f0-9]{64}$/u.test(p[3])&&p[4]==='assets'&&p[5]==='raw'&&directions.has(p[6]))
  return {direction:p[6],layer:'raw'};
 if(p.length===7&&p[2]==='assets'&&Object.hasOwn(nativeLayers,p[3])&&
    ['idle','combat','representative'].includes(p[4])&&directions.has(p[6]))
  return {direction:p[6],layer:nativeLayers[p[3]]};
 return null;
}

export function actorAnimationChoices(data){
 const rows=new Map(),npcId=data?.npc?.id;
 const add=(track,label)=>{
  for(const pin of track.frameFolders??[]){
   const info=actorFrameFolderInfo(pin.folderPath,npcId);
   if(!info||info.direction!==track.direction||info.layer!==pin.layer)continue;
   const directionLabel=actorDirections.find(([d])=>d===info.direction)[1];
   rows.set(pin.folderPath,{pin:{folderPath:pin.folderPath},direction:info.direction,label:label+' · '+directionLabel+' · '+layerLabels[info.layer]});
  }
 };
 for(const row of data?.animationCatalog??[])
  for(const set of row.frameSets??[])for(const d of set.directions??[])add(d,row.name);
 for(const set of data?.frameSets??[])
  for(const d of set.directions??[])add(d,set.presetId+' · '+set.posePreset);
 for(const row of data?.spriteAnimations??[])
  for(const d of row.directions??[])for(const [variant,a] of Object.entries(d.artifacts??{}))
   if(Array.isArray(a.frames)&&a.frames.length===a.frameCount&&validNpcSpriteFrameGeometry(a))add({direction:d.direction,frameFolders:a.frameFolders},row.name+' · SpriteSheet'+(variant==='quarter'?' 축소':' 픽셀'));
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
 const seen=new Set(),list=motions.map(({key,slots})=>{
  key=typeof key==='string'?key.trim():'';
  const canonical=key.toLowerCase();
  if(!motionKey.test(key)||seen.has(canonical))throw Error('ACTOR_MOTION_KEY_INVALID');
  seen.add(canonical);
  if(!slots||typeof slots!=='object'||Object.keys(slots).some(id=>!directions.has(id)))throw Error('ACTOR_ANIMATION_INVALID');
  return {key,slots:Object.fromEntries(actorDirections.map(([d])=>[d,slots[d]?checkedPin(slots[d],npcId):null]))};
 });
 return {schemaVersion,id,name,npcId,motions:list,tts:tts===null?null:{id:tts.id,sha256:tts.sha256}};
}

export async function mountActorWorkspace({items,detail,tools,projectId,request,signal,storage}){
 const doc=detail.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=(text)=>{const b=el('button',text,'prop-control');b.type='button';return b;};
 const option=(title,value='')=>{const o=el('option',title);o.value=value;return o;};
 const field=(title,input)=>{const f=el('label',title,'prop-form-field');f.append(input);return f;};
 const storeKey='ngs:actor-drafts:v2:'+projectId;
 let actors=[];
 try{storage??=globalThis.localStorage;actors=(JSON.parse(storage.getItem(storeKey)??'[]')??[]).map(actorAssemblyRecord);}catch{}
 let roster=[],voices=[],active=null,readSequence=0,refreshEditor;
 const add=button('+');
 const layout=mountCatalogRosterLayout({items,tools,signal,create:()=>add,createLabel:'Actor 추가',searchLabel:'Actor 이름 검색',
  searchId:'actor-search',searchKey:'ngs:actor-search:'+projectId,onChange:draw,refresh:async()=>{await loadChoices();if(!signal.aborted){draw();await refreshEditor?.();}}});
 function draw(){
  const records=layout.page(searchCatalogRoster(actors,layout.query,['name']));
  const rows=records.map(row=>{
   const r=layout.row({id:row.id,title:row.name,href:'#actor-'+row.id,current:row.id===active});
   r.link.addEventListener('click',e=>{e.preventDefault();edit(row);});return r.entry;
  });
  layout.replace(rows.length?rows:[el('li','저장된 Actor 초안이 없습니다.','meta')]);
 }
 const npcUrl=(id)=>'/api/npc-workspace?'+new URLSearchParams({projectId,...(id?{npcId:id}:{})});
 async function loadChoices(){
  const index=await request(npcUrl());
  roster=(index.npcs??[]).filter(x=>validId(x.id));
  voices=await readAudioCatalogRows({kind:'tts',request,signal}).catch(()=>[]);
 }
 function edit(initial){
  active=initial.id;readSequence++;draw();if(signal.aborted)return;
  const name=el('input'),npc=el('select'),tts=el('select'),motionList=el('div',undefined,'actor-motion-list');
  const note=el('p',undefined,'meta');note.setAttribute('role','status');
  const save=button('초안 저장'),download=button('JSON 내보내기'),addMotion=button('모션 추가');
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
  detail.replaceChildren(el('h3','Actor 제작'),el('p','이 브라우저에 초안을 저장하거나 JSON으로 내보낼 수 있어요.','meta'),
   field('Actor 이름',name),field('NPC',npc),field('TTS',tts),audio,motionList,addMotion,save,download,note);

  function renderMotions(){
   const entries=new Map(choices.map(row=>[frameFolderKey(row.pin),row]));
   motionList.replaceChildren(...motions.map((motion,index)=>{
    const box=el('section',undefined,'actor-motion'),key=el('input'),remove=button('모션 제거'),grid=el('div',undefined,'actor-direction-grid');
    key.value=motion.key;key.maxLength=64;key.placeholder='walk, run, heavy_attack';
    key.addEventListener('input',()=>{motion.key=key.value;});
    remove.addEventListener('click',()=>{motions.splice(index,1);renderMotions();});
    for(const cell of [...actorDirections.slice(0,4),null,...actorDirections.slice(4)]){
     if(!cell){const center=el('span','8방향','actor-direction-center');center.setAttribute('aria-hidden','true');grid.append(center);continue;}
     const [direction,label]=cell,select=el('select');select.append(option('프레임 폴더 선택'));
     select.disabled=loading||!npc.value;select.setAttribute('aria-label',label+' 프레임 폴더');
     const chosen=motion.slots[direction],value=chosen?frameFolderKey(chosen):'';
     if(chosen&&!entries.has(value)){const lost=option('기존 참조를 찾을 수 없음',value);lost.disabled=true;select.append(lost);}
     const sorted=[...choices].sort((a,b)=>Number(b.direction===direction)-Number(a.direction===direction)||a.label.localeCompare(b.label,'ko'));
     select.append(...sorted.map(row=>option(row.label,frameFolderKey(row.pin))));select.value=value;
     const path=el('code',chosen?.folderPath??'', 'actor-frame-folder');path.hidden=!chosen;
     select.addEventListener('change',()=>{
      const pin=entries.get(select.value)?.pin??null;motion.slots[direction]=pin;
      path.textContent=pin?.folderPath??'';path.hidden=!pin;
     });
     const control=field(label,select);control.append(path);grid.append(control);
    }
    box.append(field('모션 키 (영문)',key),remove,grid);return box;
   }));
  }
  let voiceOptions=new Map();
  function refreshVoice(){
   voiceOptions=new Map(voices.filter(row=>row.npcId===npc.value).map(row=>[voiceKey(row),row]));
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
   const seq=++readSequence;loading=Boolean(npc.value);save.disabled=download.disabled=loading;
   choices=[];refreshVoice();renderMotions();
   if(!npc.value)return;
   try{
    const result=await request(npcUrl(npc.value));
    if(signal.aborted||seq!==readSequence)return;
    choices=actorAnimationChoices(result);
    note.textContent=choices.length?'':'이 NPC에 선택할 수 있는 프레임 폴더가 없어요.';
   }catch{
    if(signal.aborted||seq!==readSequence)return;
    note.textContent='이 NPC의 애니메이션을 읽지 못했어요.';
   }
   if(signal.aborted||seq!==readSequence)return;
   loading=false;save.disabled=download.disabled=false;renderMotions();
  }
  npc.addEventListener('change',()=>{
   for(const motion of motions)motion.slots={};wantedTts=null;void refreshNpc();
  });
  tts.addEventListener('change',()=>{
   const voice=voiceOptions.get(tts.value);
   wantedTts=voice?{id:voice.id,sha256:voice.sha256}:null;refreshVoice();
  });
  addMotion.addEventListener('click',()=>{motions.push({key:'',slots:{}});renderMotions();});
  function record(){
   try{return actorAssemblyRecord({id,name:name.value,npcId:npc.value,tts:wantedTts,motions});}
   catch(e){note.textContent=e.message==='ACTOR_MOTION_KEY_INVALID'?'모션 키는 영문자로 시작하고 영문·숫자·_·-를 사용할 수 있어요. 같은 키는 한 번만 써 주세요.':'Actor 이름, NPC와 연결 정보를 확인해 주세요.';return null;}
  }
  save.addEventListener('click',()=>{
   const row=record();if(!row)return;
   const next=[row,...actors.filter(x=>x.id!==id)];
   try{storage.setItem(storeKey,JSON.stringify(next));actors=next;draw();note.textContent='브라우저에 Actor 초안을 저장했어요.';}
   catch{note.textContent='이 브라우저에 저장할 수 없어요. JSON 내보내기를 사용해 주세요.';}
  });
  download.addEventListener('click',()=>{
   const row=record();if(!row)return;
   const a=el('a'),url=URL.createObjectURL(new Blob([JSON.stringify(row,null,2)+'\n'],{type:'application/json'}));
   a.href=url;a.download=row.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  refreshEditor=()=>{npcOptions(npc.value);return refreshNpc();};
  void refreshNpc();
 }
 function newActor(){edit({id:'actor.'+browserRequestId(),name:'',npcId:'',tts:null,motions:[{key:'',slots:{}}]});}
 add.addEventListener('click',newActor,{signal});
 await loadChoices();
 if(signal.aborted)return;
 if(actors[0])edit(actors[0]);else newActor();
}
