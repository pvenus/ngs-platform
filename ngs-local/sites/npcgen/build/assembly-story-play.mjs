import {storyAssetId,storyPath,validStoryRecord} from './story-contract.mjs';
import {actorOfficialId,actorPath,validActorRecord} from './actor-contract.mjs';
import {validCinematicSequenceResult} from './cinematic-sequence-contract.mjs';
import {mountCinematicPlayer} from './cinematic-player.mjs';
import {validCinematicPlayback} from './cinematic-timeline.mjs';

const hash=/^[a-f0-9]{64}$/u;
const q=(path,projectId,extra={})=>path+'?'+new URLSearchParams({projectId,...extra});
export function storyPlayBeats(story,actorRows=[]){
 if(!validStoryRecord(story))return [];
 const actors=new Map(actorRows.filter(validActorRecord).map(a=>[a.actorId,a]));
 const roles=new Map(story.script.roles.map(r=>[r.id,r.label]));
 const roleActors=new Map(story.bindings.actors.map(r=>[r.roleId,actors.get(r.actorId)]));
 const tts=new Map(story.bindings.tts.map(r=>[r.beatId,r]));
 const cinematic=new Map(story.bindings.cinematics.map(r=>[r.beatId,r.cinematicId]));
 return story.script.beats.map(b=>({...b,label:roles.get(b.roleId)??'',actor:roleActors.get(b.roleId),
  voice:tts.get(b.id),cinematicId:cinematic.get(b.id)}));
}
export function storyPortrait(result,projectId,npcId){
 if(result?.npc?.id!==npcId)return null;
 const row=(result.portraits??[]).find(p=>p.posePreset==='representative'&&p.referenceType==='portrait'&&(p.direction===undefined||p.direction==='center'));
 if(typeof row?.url!=='string'||!row.url.startsWith('/api/npc-workspace?'))return null;
 const u=new URL(row.url,'https://ngs.invalid');
 return u.origin==='https://ngs.invalid'&&u.pathname==='/api/npc-workspace'&&u.searchParams.get('projectId')===projectId&&
  u.searchParams.get('npcId')===npcId&&hash.test(u.searchParams.get('sha256')??'')?u.pathname+u.search:null;
}
export async function mountAssemblyStoryPlay({parent,request,projectId,assembly,signal}){
 const doc=parent.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=text=>{const b=el('button',text,'prop-control');b.type='button';return b;};
 const status=el('p','조립된 스토리를 읽고 있어요.','meta');status.setAttribute('role','status');
 const picker=el('select'),start=button('스토리 플레이'),stop=button('종료'),next=button('다음');
 const label=el('label','게시 스토리','prop-form-field');label.append(picker);
 const stage=el('section',null,'assembly-story-stage'),scene=el('div',null,'assembly-story-cinema'),
  bar=el('div',null,'assembly-story-dialogue'),art=el('img'),lines=el('div'),
  speaker=el('strong'),words=el('p'),narration=el('p',null,'assembly-story-narration');
 const actions=el('div',null,'prop-actions');
 actions.append(start,stop,next);lines.append(speaker,words);bar.append(art,lines);
 stage.append(scene,narration,bar);parent.append(label,actions,status,stage);
 stage.hidden=stop.hidden=next.hidden=true;picker.disabled=start.disabled=true;
 let rows=[],run,step,advanceCurrent,background=null;
 const read=(path,p={})=>request(q(path,projectId,p));
 if(assembly?.map?.mapId)void read('/api/map-workspace',{item:assembly.map.mapId}).then(({map})=>{
  const r=map?.mapId===assembly.map.mapId&&map.graph?.regions?.find(x=>x.id===map.graph.startRegionId);
  if(r&&hash.test(r.imageSha256))background=q('/api/background-workspace',projectId,{image:r.imageSha256});
  if(background&&!signal.aborted)stage.style.backgroundImage='url("'+background+'")';
 }).catch(()=>{});
 const reset=()=>{
  step?.abort();run?.abort();advanceCurrent=null;scene.replaceChildren();bar.hidden=narration.hidden=true;
  stop.hidden=next.hidden=stage.hidden=true;picker.disabled=start.disabled=!rows.length;
 };
 signal.addEventListener('abort',reset,{once:true});
 stop.addEventListener('click',()=>{reset();status.textContent='스토리 플레이를 종료했어요.';},{signal});
 next.addEventListener('click',()=>advanceCurrent?.(),{signal});
 start.addEventListener('click',async()=>{
  const chosen=picker.value;if(!actorOfficialId(chosen)||!rows.some(r=>r.storyId===chosen))return;
  reset();run=new AbortController();const life=AbortSignal.any([signal,run.signal]);
  start.disabled=picker.disabled=true;stop.hidden=false;status.textContent='대본과 Actor 연결을 불러오는 중이에요.';
  try{
   const [{story},{actors}]=await Promise.all([read(storyPath,{item:chosen}),read(actorPath)]);
   life.throwIfAborted();if(!validStoryRecord(story)||story.storyId!==chosen)throw Error('STORY_MISSING');
   const beats=storyPlayBeats(story,Array.isArray(actors)?actors:[]),portraits=new Map();
   for(const b of beats)if(b.actor){
    const id=b.actor.settings.npcId;
    if(!portraits.has(id))portraits.set(id,read('/api/npc-workspace',{npcId:id}).then(row=>storyPortrait(row,projectId,id)).catch(()=>null));
   }
   const preview=async i=>{
    if(life.aborted)return;
    step?.abort();step=new AbortController();const phase=AbortSignal.any([life,step.signal]);
    scene.replaceChildren();scene.hidden=bar.hidden=narration.hidden=true;advanceCurrent=null;next.hidden=true;
    if(i>=beats.length){reset();status.textContent='이 스토리의 마지막 장면까지 재생했어요.';start.focus();return;}
    const b=beats[i];
    stage.hidden=false;status.textContent=(i+1)+' / '+beats.length+' · '+story.title;
    const go=()=>{if(!phase.aborted)void preview(i+1);};
    const manual=(hint='')=>{if(phase.aborted)return;if(hint)status.textContent+=' · '+hint;next.hidden=false;advanceCurrent=go;};
    if(b.kind==='direction'){narration.textContent=b.direction;narration.hidden=false;manual();return;}
    if(b.kind==='dialogue'){
     speaker.textContent=b.label;words.textContent=b.text;bar.hidden=false;art.hidden=true;art.removeAttribute('src');
     if(b.actor)void portraits.get(b.actor.settings.npcId)?.then(src=>{if(src&&!phase.aborted){art.alt=b.label+' 대표 포트레이트';art.src=src;art.hidden=false;}});
     const pin=b.voice;
     if(!pin||!b.actor?.settings.tts||!storyAssetId(pin.voiceId)||!hash.test(pin.sha256)){manual();return;}
     const audio=el('audio');audio.preload='auto';audio.src=q('/api/audio-workspace',projectId,{kind:'tts',id:pin.voiceId,sha256:pin.sha256});
     phase.addEventListener('abort',()=>{audio.pause();audio.removeAttribute('src');audio.load();},{once:true});
     audio.addEventListener('ended',()=>manual(),{signal:phase});
     audio.addEventListener('playing',()=>{next.hidden=true;advanceCurrent=null;},{signal:phase});
     audio.addEventListener('error',()=>{if(advanceCurrent!==go)manual('음성을 재생하지 못했어요.');},{once:true,signal:phase});
     try{await audio.play();}
     catch{if(!phase.aborted&&advanceCurrent!==go){audio.controls=true;lines.append(audio);phase.addEventListener('abort',()=>audio.remove(),{once:true});manual('음성을 재생하거나 다음으로 갈 수 있어요.');}}
     return;
    }
    if(!storyAssetId(b.cinematicId)){narration.textContent=b.direction;narration.hidden=false;manual('연결된 시네마틱 없음');return;}
    scene.hidden=false;
    try{
     let data;
     try{data=await read('/api/cinematic-workspace',{sequence:b.cinematicId});}
     catch(error){
      if(phase.aborted)throw error;
      const {scenes}=await read('/api/cinematic-workspace',{grouped:'2'});
      phase.throwIfAborted();
      if(!Array.isArray(scenes)||!scenes.some(s=>s.clips?.includes(b.cinematicId)))throw error;
      const video=el('video');
      video.controls=true;video.playsInline=true;video.preload='auto';
      video.src=q('/api/cinematic-workspace',projectId,{clip:b.cinematicId,video:'1'});
      video.setAttribute('aria-label','연결된 시네마틱 영상');
      video.addEventListener('ended',go,{once:true,signal:phase});
      video.addEventListener('error',()=>manual('시네마틱을 재생하지 못했어요.'),{once:true,signal:phase});
      phase.addEventListener('abort',()=>{video.pause();video.removeAttribute('src');video.load();},{once:true});
      scene.append(video);try{await video.play();}catch{if(!phase.aborted)status.textContent+=' · 영상의 재생 버튼을 눌러주세요.';}
      return;
     }
     const {sequence}=data;
     phase.throwIfAborted();if(!validCinematicSequenceResult(sequence)||sequence.officialRequestId!==b.cinematicId)throw Error('CINEMATIC_INVALID');
     const manifest=validCinematicPlayback(data.playback)?{...sequence,playback:data.playback}:sequence;
     const paint=await mountCinematicPlayer(scene,{manifest,frameUrl:i=>q('/api/cinematic-workspace',projectId,{sequence:b.cinematicId,frame:i}),signal:phase,edit:false,externalClock:true});
     let then=null,frame=-1,raf;
     const tick=now=>{
      if(phase.aborted)return;
      then??=now;const elapsed=Math.floor((now-then)*sequence.masterFps/1000),f=Math.min(elapsed,manifest.playback.durationFrames-1);
      if(f!==frame){paint(f);frame=f;}
      if(elapsed>=manifest.playback.durationFrames){go();return;}
      raf=requestAnimationFrame(tick);
     };
     if(!phase.aborted){raf=requestAnimationFrame(tick);phase.addEventListener('abort',()=>cancelAnimationFrame(raf),{once:true});}
    }catch{if(!phase.aborted){scene.hidden=true;narration.textContent=b.direction;narration.hidden=false;manual('시네마틱을 재생하지 못했어요.');}}
   };
   void preview(0);
  }catch{if(!life.aborted){reset();status.textContent='게시된 스토리 또는 Actor 연결을 읽지 못했어요.';}}
 },{signal});
 try{
  const {stories}=await read(storyPath);signal.throwIfAborted();
  rows=(Array.isArray(stories)?stories:[]).filter(validStoryRecord).filter(s=>Object.values(s.bindings).some(v=>v.length));
  for(const r of rows){const o=el('option',r.title);o.value=r.storyId;picker.append(o);}
  picker.disabled=start.disabled=!rows.length;
  status.textContent=rows.length?'게시된 대본의 순서로 재생합니다. 지문과 대사는 다음 버튼, 영상은 종료 시 이어져요.':'스토리 조립에서 먼저 Actor나 연출을 연결하세요.';
 }catch{if(!signal.aborted)status.textContent='스토리 목록을 불러오지 못했어요.';}
}
