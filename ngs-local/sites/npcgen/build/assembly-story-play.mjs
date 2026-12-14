import {storyAssetId,storyPath,validStoryRecord} from './story-contract.mjs';
import {actorOfficialId,actorPath,validActorRecord} from './actor-contract.mjs';
import {validCinematicSequenceResult} from './cinematic-sequence-contract.mjs';
import {mountCinematicPlayer} from './cinematic-player.mjs';
import {validCinematicPlayback} from './cinematic-timeline.mjs';

import {readAudioCatalogRows} from './local-audio-workspace.mjs';
import {validAssemblyBgm} from './assembly-contract.mjs';

const hash=/^[a-f0-9]{64}$/u;
const q=(path,projectId,extra={})=>path+'?'+new URLSearchParams({projectId,...extra});
export function storyPlayBeats(story,actorRows=[]){
 if(!validStoryRecord(story)||!story.script)return [];
 const actors=new Map(actorRows.filter(validActorRecord).map(a=>[a.actorId,a]));
 const roles=new Map(story.script.roles.map(r=>[r.id,r.label]));
 const roleActors=new Map(story.bindings.actors.map(r=>[r.roleId,actors.get(r.actorId)]));
 const tts=new Map(story.bindings.tts.map(r=>[r.beatId,r]));
 const cinematic=new Map(story.bindings.cinematics.map(r=>[r.beatId,r.cinematicId]));
 return story.script.beats.map(b=>({...b,label:roles.get(b.roleId)??'',actor:roleActors.get(b.roleId),
  voice:tts.get(b.id),cinematicId:cinematic.get(b.id)}));
}
// This authored pairing has its own staging; other stories keep their own layout.
export function assemblyDialogueLayout(roles,roleId){
 const has=(id,label)=>roles.some(role=>role.id===id&&role.label===label);
 if(!has('seojin','서진')||!has('gyeol','결'))return '';
 return roleId==='seojin'?'seojin':roleId==='gyeol'?'gyeol':'';
}
export function storyPortrait(result,projectId,npcId){
 if(result?.npc?.id!==npcId)return null;
 const row=(result.portraits??[]).find(p=>p.posePreset==='representative'&&p.referenceType==='portrait'&&(p.direction===undefined||p.direction==='center'));
 if(typeof row?.url!=='string'||!row.url.startsWith('/api/npc-workspace?'))return null;
 const u=new URL(row.url,'https://ngs.invalid');
 return u.origin==='https://ngs.invalid'&&u.pathname==='/api/npc-workspace'&&u.searchParams.get('projectId')===projectId&&
  u.searchParams.get('npcId')===npcId&&hash.test(u.searchParams.get('sha256')??'')?u.pathname+u.search:null;
}
// Direction is a production note, never a substitute for narration.
// One independent loop per play session. Pausing never changes audio.currentTime.
export function mountAssemblyBgm({pin,projectId,signal,host,assetUrl=url=>url,createAudio=()=>host.ownerDocument.createElement('audio')}){
 if(!pin||!validAssemblyBgm(pin)||signal.aborted)return null;
 const doc=host.ownerDocument,audio=createAudio(),control=doc.createElement('button'),status=doc.createElement('span');
 control.type='button';control.className='prop-control';status.className='meta';status.setAttribute('role','status');
 audio.hidden=true;audio.dataset&&(audio.dataset.assemblyMusic='base');host.append(control,status,audio);
 let enabled=true,error=false,baseEpoch=0,special=null,cutEpoch=0;
 const refresh=()=>{
  control.setAttribute('aria-pressed',String(enabled));control.textContent=enabled?'BGM 끄기':'BGM 켜기';
  status.textContent=error?'BGM을 불러오지 못했어요.':special?.playing&&enabled?'시네마틱 전용 BGM 재생 중':'';
 };
 const play=media=>{try{return Promise.resolve(media.play()).then(()=>true,()=>false);}catch{return Promise.resolve(false);}};
 const playBase=async()=>{
  const epoch=++baseEpoch;
  if(signal.aborted||!enabled||error||special?.playing)return false;
  if(!audio.paused)return true;
  const ok=await play(audio);
  if(epoch===baseEpoch&&!signal.aborted&&!ok&&!error){
   enabled=false;refresh();status.textContent='자동 재생이 제한됐어요. BGM 켜기를 눌러 주세요.';
  }
  return ok;
 };
 const release=media=>{media.pause();media.removeAttribute('src');media.load();media.remove();};
 const clearSpecial=()=>{const prior=special;special=null;if(prior)release(prior.audio);};
 const activateSpecial=async(current,epoch)=>{
  if(!current||!enabled)return;
  const ok=await play(current.audio);
  if(signal.aborted||epoch!==cutEpoch||special!==current||!enabled)return;
  if(!ok){clearSpecial();void playBase();refresh();return;}
  current.playing=true;baseEpoch++;audio.pause();refresh();
 };
 audio.loop=true;audio.volume=.35;audio.preload='auto';
 audio.addEventListener('error',()=>{error=true;refresh();},{signal});
 control.addEventListener('click',()=>{
  enabled=!enabled;const epoch=++cutEpoch;baseEpoch++;
  if(!enabled){audio.pause();if(special){special.playing=false;special.audio.pause();}}
  else if(special){void playBase();void activateSpecial(special,epoch);}else void playBase();
  refresh();
 },{signal});
 signal.addEventListener('abort',()=>{cutEpoch++;baseEpoch++;clearSpecial();release(audio);control.remove();status.remove();},{once:true});
 audio.src=assetUrl(q('/api/audio-workspace',projectId,pin));
 refresh();const ready=playBase();
 return {ready,stopForOutro(){
  const wasEnabled=enabled;
  enabled=false;cutEpoch++;baseEpoch++;clearSpecial();audio.pause();control.disabled=true;refresh();
  return wasEnabled;
 },setCinematic(active,linked){
  const next=active&&linked&&validAssemblyBgm(linked)&&linked.sha256!==pin.sha256?linked:null;
  if(!next&&!special||next&&special?.pin.id===next.id&&special.pin.sha256===next.sha256)return;
  const epoch=++cutEpoch;
  clearSpecial();void playBase();
  if(!next){refresh();return;}
  const media=createAudio();media.hidden=true;media.dataset&&(media.dataset.assemblyMusic='cinematic');
  media.loop=true;media.volume=.35;media.preload='auto';
  media.src=assetUrl(q('/api/audio-workspace',projectId,next));
  const current=special={pin:next,audio:media,playing:false};host.appendChild?.(media);
  media.addEventListener('error',()=>{if(special===current){cutEpoch++;clearSpecial();void playBase();refresh();}},{signal});
  void activateSpecial(current,epoch);refresh();
 }};
}

export const defaultAssemblyFade=Object.freeze({inMs:350,outMs:350,overlap:false});
const noAssemblyFade=Object.freeze({inMs:0,outMs:0,overlap:false});
const unit=n=>Math.min(1,Math.max(0,n));
// elapsed and duration are wall-clock milliseconds after media is ready.
export function assemblyFadeFrame(elapsed,duration,{inMs,outMs,overlap}){
 const pre=overlap?0:inMs, post=overlap?0:outMs;
 const media=Math.min(duration,Math.max(0,elapsed-pre));
 const enter=inMs?unit(1-elapsed/inMs):0;
 const leave=outMs?unit(1-(duration+pre+post-elapsed)/outMs):0;
 return {media,darkness:Math.max(enter,leave),done:elapsed>=pre+duration+post};
}
export const isAssemblyPlaybackBeat=b=>b.kind==='dialogue'||b.kind==='cinematic'&&storyAssetId(b.cinematicId);
export async function mountAssemblyStoryPlay({parent,request,assetUrl=url=>url,projectId,assembly,signal,fixedStory=null,range=null,onComplete,onCinematic,onPlaybackBlocking,onBeatComplete,dialogueActor,playbackRate=1}){
 const doc=parent.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=text=>{const b=el('button',text,'prop-control');b.type='button';return b;};
 const status=el('p','조립된 스토리를 읽고 있어요.','meta');status.setAttribute('role','status');
 const picker=el('select'),start=button('스토리 플레이'),stop=button('종료'),next=button('다음');
 const label=el('label','게시 스토리','prop-form-field');label.append(picker);
 const stage=el('section',null,'assembly-story-stage'),scene=el('div',null,'assembly-story-cinema'),
  portrait=el('div',null,'assembly-story-portrait'),companion=el('div',null,'assembly-story-companion'),companionArt=el('img'),bar=el('div',null,'assembly-story-dialogue'),art=el('img'),lines=el('div'),
  speaker=el('strong'),words=el('p');
 const actions=el('div',null,'prop-actions');
 actions.append(start,stop,next);lines.append(speaker,words);bar.append(lines);portrait.append(art);companion.append(companionArt);companionArt.alt='결';
 stage.append(scene,portrait,companion,bar);parent.append(label,actions,status,stage);
 if(fixedStory){label.hidden=start.hidden=stop.hidden=true;stage.classList.add('assembly-story-overlay-stage');}
 companion.hidden=portrait.hidden=stage.hidden=stop.hidden=next.hidden=true;picker.disabled=start.disabled=true;
 let rows=[],run,step,advanceCurrent,background=null;
 const read=(path,p={})=>request(q(path,projectId,p));
 if(assembly?.map?.mapId)void read('/api/map-workspace',{item:assembly.map.mapId}).then(({map})=>{
  const r=map?.mapId===assembly.map.mapId&&map.graph?.regions?.find(x=>x.id===map.graph.startRegionId);
  if(r&&hash.test(r.imageSha256))background=q('/api/background-workspace',projectId,{image:r.imageSha256});
  if(background&&!signal.aborted)stage.style.backgroundImage='url("'+background+'")';
 }).catch(()=>{});
 const clearDialogue=()=>{delete stage.dataset.dialogueLayout;companion.hidden=portrait.hidden=bar.hidden=true;
  art.removeAttribute('src');companionArt.removeAttribute('src');};
 const reset=()=>{
  step?.abort();run?.abort();onCinematic?.(false);advanceCurrent=null;scene.replaceChildren();clearDialogue();
  stop.hidden=next.hidden=stage.hidden=true;picker.disabled=start.disabled=!rows.length;
 };
 signal.addEventListener('abort',reset,{once:true});
 stop.addEventListener('click',()=>{reset();status.textContent='스토리 플레이를 종료했어요.';},{signal});
 next.addEventListener('click',()=>advanceCurrent?.(),{signal});
 start.addEventListener('click',async()=>{
  const chosen=fixedStory?.storyId??picker.value;if(!actorOfficialId(chosen)||!rows.some(r=>r.storyId===chosen))return;
  reset();run=new AbortController();const life=AbortSignal.any([signal,run.signal]);
  start.disabled=picker.disabled=true;stop.hidden=Boolean(fixedStory);status.textContent='대본과 Actor 연결을 불러오는 중이에요.';
  try{
   const [{story},{actors}]=await Promise.all([fixedStory?{story:fixedStory}:read(storyPath,{item:chosen}),read(actorPath)]);
   life.throwIfAborted();if(!validStoryRecord(story)||!story.script||story.storyId!==chosen)throw Error('STORY_MISSING');
   const actorRows=Array.isArray(actors)?actors:[];
   let beats=storyPlayBeats(story,actorRows);
   const companionId=story.bindings.actors.find(binding=>binding.roleId==='gyeol')?.actorId;
   const gyeolActor=actorRows.find(actor=>actor?.actorId===companionId&&validActorRecord(actor));
   if(range){const from=beats.findIndex(b=>b.id===range.fromBeatId),to=beats.findIndex(b=>b.id===range.toBeatId);
    if(from<0||to<from)throw Error('STORY_BEAT_RANGE');
    beats=beats.slice(from,to+1);}
   beats=beats.filter(isAssemblyPlaybackBeat);
   const portraits=new Map();
   for(const actor of [...beats.map(b=>b.actor),gyeolActor])if(actor){
    const id=actor.settings.npcId;
    if(!portraits.has(id))portraits.set(id,read('/api/npc-workspace',{npcId:id}).then(row=>storyPortrait(row,projectId,id)).catch(()=>null));
   }
   const preview=async i=>{
    if(life.aborted)return;
    step?.abort();step=new AbortController();const phase=AbortSignal.any([life,step.signal]);
    scene.replaceChildren();scene.hidden=true;clearDialogue();advanceCurrent=null;next.hidden=true;
    if(i>=beats.length){reset();status.textContent='연출을 마쳤어요.';if(onComplete)onComplete();else start.focus();return;}
    const b=beats[i],layout=b.kind==='dialogue'?assemblyDialogueLayout(story.script.roles,b.roleId):'';
    onPlaybackBlocking?.(layout!=='gyeol');
    onCinematic?.(b.kind==='cinematic',range?.cinematicBgm?.[b.id]);
    stage.hidden=false;status.textContent=(i+1)+' / '+beats.length+' · '+story.title;
    const go=()=>{if(!phase.aborted){onBeatComplete?.(b);void preview(i+1);}};
    const manual=(hint='')=>{if(phase.aborted)return;if(hint)status.textContent+=' · '+hint;next.hidden=false;advanceCurrent=go;};
    if(b.kind==='dialogue'){
     const auto=layout==='gyeol';
     let waitForReading,decided=false;
     const noAudio=(hint='')=>{
      if(phase.aborted||decided||waitForReading)return;
      if(!auto){manual(hint);return;}
      if(hint)status.textContent+=' · '+hint;
      const readingMs=Math.max(1800,Math.min(10000,700+[...b.text].length*100));
      waitForReading=setTimeout(()=>{decided=true;go();},readingMs);
      phase.addEventListener('abort',()=>clearTimeout(waitForReading),{once:true});
     };
     if(layout)stage.dataset.dialogueLayout=layout;
     speaker.textContent=b.label;words.textContent=b.text;bar.hidden=false;
     if(dialogueActor&&layout==='seojin'){
      stage.dataset.dialogueAnchor='actor';
      const place=()=>{
       const frame=(bar.offsetParent??parent).getBoundingClientRect(),actor=dialogueActor.getBoundingClientRect();
       stage.style.setProperty('--dialogue-anchor-bottom',Math.max(32,Math.min(frame.height-12,actor.top-frame.top-10))+'px');
      };
      place();
      const watch=new ResizeObserver(place);watch.observe(bar.offsetParent??parent);watch.observe(dialogueActor);
      phase.addEventListener('abort',()=>{watch.disconnect();delete stage.dataset.dialogueAnchor;stage.style.removeProperty('--dialogue-anchor-bottom');},{once:true});
     }
     const showPortrait=(actor,img,container)=>{if(actor)void portraits.get(actor.settings.npcId)?.then(src=>{
      if(!src||phase.aborted)return;
      img.src=assetUrl(src);
      void img.decode().then(()=>{if(!phase.aborted)container.hidden=false;}).catch(()=>{});
     });};
     art.alt=b.label+' 대표 포트레이트';
     showPortrait(b.actor,art,portrait);
     if(layout==='seojin')showPortrait(gyeolActor,companionArt,companion);
     const pin=b.voice;
     if(!pin||!b.actor?.settings.tts||!storyAssetId(pin.voiceId)||!hash.test(pin.sha256)){noAudio();return;}
     const audio=el('audio');audio.preload='auto';audio.src=assetUrl(q('/api/audio-workspace',projectId,{kind:'tts',id:pin.voiceId,sha256:pin.sha256}));
     phase.addEventListener('abort',()=>{audio.pause();audio.removeAttribute('src');audio.load();},{once:true});
     audio.addEventListener('ended',()=>{if(decided)return;decided=true;clearTimeout(waitForReading);if(auto)go();else manual();},{once:true,signal:phase});
     audio.addEventListener('playing',()=>{clearTimeout(waitForReading);waitForReading=null;next.hidden=true;advanceCurrent=null;},{signal:phase});
     audio.addEventListener('error',()=>{if(advanceCurrent!==go)noAudio('음성을 재생하지 못했어요.');},{once:true,signal:phase});
     try{await audio.play();}
     catch{if(!phase.aborted&&advanceCurrent!==go){audio.controls=true;lines.append(audio);phase.addEventListener('abort',()=>audio.remove(),{once:true});noAudio(auto?'음성을 재생할 수 없어서 읽을 시간을 준 뒤 넘어가요.':'음성을 재생하거나 다음으로 갈 수 있어요.');}}
     return;
    }
    const fade=range?(range.cinematicFades?.[b.id]??defaultAssemblyFade):noAssemblyFade;
    const matte=el('div',null,'assembly-cinematic-fade');
    matte.setAttribute('aria-hidden','true');
    const dark=value=>{matte.style.opacity=String(value);};
    dark(fade.inMs?1:0);
    scene.hidden=false;scene.append(matte);
    function frames(fn){
     let raf;
     const tick=now=>{if(!phase.aborted&&fn(now)!==false)raf=requestAnimationFrame(tick);};
     raf=requestAnimationFrame(tick);
     phase.addEventListener('abort',()=>cancelAnimationFrame(raf),{once:true});
    }
    try{
     let data;
     try{data=await read('/api/cinematic-workspace',{sequence:b.cinematicId});}
     catch(error){
      if(phase.aborted)throw error;
      const {scenes}=await read('/api/cinematic-workspace',{grouped:'2'});
      phase.throwIfAborted();
      if(!Array.isArray(scenes)||!scenes.some(s=>s.clips?.includes(b.cinematicId)))throw error;
      const video=el('video');
      video.controls=true;video.playsInline=true;video.preload='auto';video.playbackRate=playbackRate;
      video.src=assetUrl(q('/api/cinematic-workspace',projectId,{clip:b.cinematicId,video:'1'}));
      video.setAttribute('aria-label','연결된 시네마틱 영상');
      const playVideo=async()=>{try{await video.play();}catch{if(!phase.aborted)status.textContent+=' · 영상의 재생 버튼을 눌러주세요.';}};
      if(fade.overlap){
       frames(()=>{
        const d=video.duration,ms=1000/video.playbackRate;
        if(Number.isFinite(d)&&d>0)dark(assemblyFadeFrame(video.currentTime*ms,d*ms,fade).darkness);
       });
       video.addEventListener('ended',go,{once:true,signal:phase});
      }else video.addEventListener('ended',()=>{
       if(!fade.outMs){go();return;}
       let since;
       frames(now=>{since??=now;const p=unit((now-since)/fade.outMs);dark(p);if(p===1){go();return false;}});
      },{once:true,signal:phase});
      video.addEventListener('error',()=>{scene.hidden=true;onCinematic?.(false);manual('시네마틱을 재생하지 못했어요.');},{once:true,signal:phase});
      phase.addEventListener('abort',()=>{video.pause();video.removeAttribute('src');video.load();},{once:true});
      scene.prepend(video);
      if(fade.overlap||!fade.inMs)void playVideo();
      else{
       video.controls=false;
       const appear=()=>{let since;frames(now=>{since??=now;const p=unit((now-since)/fade.inMs);
        dark(1-p);if(p===1){video.controls=true;void playVideo();return false;}});};
       if(video.readyState>=2)appear();else video.addEventListener('loadeddata',appear,{once:true,signal:phase});
      }
      return;
     }
     const {sequence}=data;
     phase.throwIfAborted();if(!validCinematicSequenceResult(sequence)||sequence.officialRequestId!==b.cinematicId)throw Error('CINEMATIC_INVALID');
     const manifest=validCinematicPlayback(data.playback)?{...sequence,playback:data.playback}:sequence;
     const paint=await mountCinematicPlayer(scene,{manifest,frameUrl:i=>assetUrl(q('/api/cinematic-workspace',projectId,{sequence:b.cinematicId,frame:i})),signal:phase,edit:false,externalClock:true});
     scene.append(matte);
     const duration=manifest.playback.durationFrames*1000/(sequence.masterFps*playbackRate);
     let start=null,frame=-1;
     frames(now=>{
      start??=now;
      const tick=assemblyFadeFrame(now-start,duration,fade);
      const f=Math.min(Math.floor(tick.media*sequence.masterFps*playbackRate/1000),manifest.playback.durationFrames-1);
      if(f!==frame){paint(f);frame=f;}
      dark(tick.darkness);
      if(tick.done){go();return false;}
     });
    }catch{if(!phase.aborted){scene.hidden=true;onCinematic?.(false);manual('시네마틱을 재생하지 못했어요.');}}
   };
   void preview(0);
  }catch{if(!life.aborted){reset();status.textContent='게시된 스토리 또는 Actor 연결을 읽지 못했어요.';if(onComplete)onComplete();}}
 },{signal});
 try{
  const {stories}=fixedStory?{stories:[fixedStory]}:await read(storyPath);signal.throwIfAborted();
  rows=(Array.isArray(stories)?stories:[]).filter(validStoryRecord).filter(s=>s.script&&Object.values(s.bindings).some(v=>v.length));
  for(const r of rows){const o=el('option',r.title);o.value=r.storyId;picker.append(o);}
  picker.disabled=start.disabled=!rows.length;
  if(fixedStory&&rows.length){start.click();return;}
  status.textContent=rows.length?'게시된 대본의 순서로 재생합니다. 지문과 대사는 다음 버튼, 영상은 종료 시 이어져요.':'스토리 조립에서 먼저 Actor나 연출을 연결하세요.';
 }catch{if(!signal.aborted){status.textContent='스토리 목록을 불러오지 못했어요.';if(onComplete)onComplete();}}
}


// Playback belongs to one published assembly run. Revisiting a region cannot
// fire the same cue twice; puzzle completion stays latched during playback.
export function assemblyStoryFinished(flow,checkpoint){
 return Boolean(flow?.finishAfterTriggerId&&checkpoint?.index===flow.triggers.length&&!checkpoint.activeId);
}
export function createAssemblyStoryTriggerRun(flow,play,isAmbient=()=>false,{resume,onProgress}={}){
 const known=new Set(flow.triggers.map(t=>t.id));
 const pending=known.has(resume?.activeId)?resume.activeId:null;
 let index=Number.isInteger(resume?.index)?Math.min(flow.triggers.length,Math.max(0,resume.index)):0;
 if(pending)index=flow.triggers.findIndex(t=>t.id===pending);
 let replay=Boolean(pending),running=false,closed=false,location,interrupt,activeStop,activeId=null,generation=0;
 const donePuzzles=new Set(Array.isArray(resume?.donePuzzles)?resume.donePuzzles.filter(id=>flow.triggers.some(t=>t.kind==='puzzle.completed'&&t.targetId===id)):[]);
 // Observe arrivals even while the previous cue (e.g. a long ambient
 // line after the opening) is still playing. Only latch the next contiguous
 // steps, so the first courtyard visit cannot count as a later return.
 let matched=Math.max(index,Number.isInteger(resume?.matchedThrough)?Math.min(flow.triggers.length,resume.matchedThrough):index);
 const matches=t=>t.kind==='puzzle.completed'?donePuzzles.has(t.targetId):
  location?.regionId===t.targetId&&(t.kind==='region.enter'||
   location.position&&Math.hypot(location.position.x/10-t.area.x,location.position.y/10-t.area.y)<=t.area.radius);
 const publish=()=>onProgress?.({index,activeId,donePuzzles:[...donePuzzles],...(matched>index?{matchedThrough:matched}:{})});
 const observe=()=>{
  const before=matched;
  matched=Math.max(matched,index);
  while(matched<flow.triggers.length&&matches(flow.triggers[matched]))matched++;
  if(matched>Math.max(index,before)&&running)publish();
 };
 const settle=()=>{
  const t=flow.triggers[index];
  if(closed||!t)return;
  observe();
  if(!replay&&matched<=index)return;
  if(running){interrupt?.();return;}
  running=true;activeId=t.id;index++;replay=false;publish();
  let ended=false;const token=generation;
  const stop=play(t,()=>{if(ended||token!==generation)return;ended=true;running=false;interrupt=undefined;activeStop=undefined;activeId=null;publish();settle();});
  if(!ended&&token===generation&&typeof stop==='function'){activeStop=stop;if(isAmbient(t))interrupt=stop;}
 };
 return {move(state){location=state;settle();},completed(id){if(!donePuzzles.has(id)){donePuzzles.add(id);publish();}settle();},
  reset(){generation++;const end=activeStop;activeStop=interrupt=undefined;running=false;activeId=null;index=0;matched=0;replay=false;location=null;donePuzzles.clear();end?.();publish();},
  close(){closed=true;generation++;}};
}

export async function prepareAssemblyStoryRun({flow,request,assetUrl,projectId,signal,resume,onProgress}){
 if(!flow)return null;
 const story=(await request(q(storyPath,projectId,{item:flow.storyId}),{signal})).story;
 signal.throwIfAborted();
 if(!validStoryRecord(story)||!story.script||story.storyId!==flow.storyId||story.revision!==flow.storyRevision||
    story.officialRequestId!==flow.storyOfficialId)throw Error('ASSEMBLY_STORY_PIN_STALE');
 const beats=storyPlayBeats(story),index=new Map(beats.map((b,i)=>[b.id,i]));
 const ambientBeat=b=>b?.kind==='dialogue'&&assemblyDialogueLayout(story.script.roles,b.roleId)==='gyeol';
 const playableRange=range=>{
  const from=index.get(range.fromBeatId),to=index.get(range.toBeatId);
  return from===undefined||to===undefined?[]:beats.slice(from,to+1).filter(isAssemblyPlaybackBeat);
 };
 const isAmbient=range=>{const cues=playableRange(range);return !range.lockControls&&!range.warp&&cues.length>0&&cues.every(ambientBeat);};
 let stage;
 const play=(range,finish)=>{
  if(signal.aborted)return;
  const cues=playableRange(range);
  if(!stage){finish();return;}
  if(!cues.length){
   if(!range.warp||stage.warpTo?.(range.warp))stage.onCueComplete?.(range);
   else stage.onCueError?.('스토리에 설정된 이동 위치를 찾지 못했어요.',range);
   finish();return;
  }
  const {surface,scene,setPaused}=stage,doc=surface.ownerDocument,
   overlay=doc.createElement('section'),body=doc.createElement('section'),close=doc.createElement('button');
  overlay.className='assembly-story-overlay assembly-story-inline';
  overlay.setAttribute('aria-label','스토리 장면');
  close.type='button';close.textContent='연출 건너뛰기';close.className='prop-control assembly-story-skip';
  overlay.append(body,close);surface.append(overlay);
  let blocking;
  function present(next){
   if(blocking===next)return;
   const wasBlocking=blocking;blocking=next;
   overlay.classList.toggle('assembly-story-ambient',!next);close.hidden=!next;
   if(next||wasBlocking)setPaused(next);
   if(next)close.focus({preventScroll:true});
   else if(wasBlocking)scene.focus({preventScroll:true});
  }
  present(Boolean(range.lockControls||range.warp)||!ambientBeat(cues[0]));
  const lower=Boolean(range.warp&&range.kind==='puzzle.completed');
  const local=new AbortController(),life=AbortSignal.any([signal,local.signal]);
  function end(completed=false){
   if(local.signal.aborted)return;
   local.abort();overlay.remove();
   if(lower&&!signal.aborted)stage.frameDialogue?.(false);
   if(!signal.aborted){if(blocking){setPaused(false);scene.focus({preventScroll:true});}if(completed)stage.onCueComplete?.(range);finish();}
  }
  overlay.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();if(!close.disabled)end(true);}},{signal:life});
  close.addEventListener('click',()=>end(true),{signal:life});
  signal.addEventListener('abort',end,{once:true,signal:local.signal});
  async function begin(){
   // A puzzle-triggered landing that opens with dialogue has no cinematic
   // to mask the teleport. Fade the game itself and do not emit cinematic audio events.
   const useFade=lower&&cues[0].kind==='dialogue';
   let matte;
   async function fade(from,to){
    if(!matte?.animate||doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    const animation=matte.animate([{opacity:from},{opacity:to}],{duration:220,easing:'ease-in-out',fill:'forwards'});
    const cancel=()=>animation.cancel();
    life.addEventListener('abort',cancel,{once:true});
    try{await animation.finished;}catch(e){if(!life.aborted)throw e;}
    finally{life.removeEventListener('abort',cancel);}
   }
   if(useFade){
    matte=doc.createElement('div');matte.className='assembly-warp-matte';matte.setAttribute('aria-hidden','true');overlay.append(matte);
    close.disabled=true;
    await fade(0,1);if(life.aborted)return;
   }
   if(lower)stage.frameDialogue?.(true);
   if(range.warp&&!stage.warpTo?.(range.warp)){
    stage.onCueError?.('스토리에 설정된 이동 위치를 찾지 못했어요. 트리거의 워프 좌표를 확인해 주세요.',range);
    end();return;
   }
   if(useFade){
    await fade(1,0);if(life.aborted)return;
    matte.remove();close.disabled=false;close.focus({preventScroll:true});
   }
   await mountAssemblyStoryPlay({parent:body,request,assetUrl,projectId,signal:life,fixedStory:story,range,onComplete:()=>end(true),dialogueActor:lower?scene.querySelector('.assembly-actor'):null,onCinematic:stage.onCinematic,onBeatComplete:stage.onBeatComplete,onPlaybackBlocking:value=>present(Boolean(range.lockControls)||Boolean(range.warp)||value),playbackRate:range.playbackRate??1});
  }
  void begin().catch(error=>{
   if(!life.aborted){stage.onCueError?.(error?.message??'스토리 장면을 불러오지 못했어요.',range);end();}
  });
  return end;
 };
 const runtime=createAssemblyStoryTriggerRun(flow,play,isAmbient,{resume,onProgress});
 signal.addEventListener('abort',()=>runtime.close(),{once:true});
 return {...runtime,story,bindStage(value){stage=value;}};
}

export async function mountAssemblyStoryEditor({parent,projectId,request,submit,assembly,signal}){
 const doc=parent.ownerDocument;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const button=text=>{const b=el('button',text,'prop-control');b.type='button';return b;};
 const field=(label,input)=>{const l=el('label',label,'prop-form-field');l.append(input);return l;};
 const option=(v,title)=>{const o=el('option',title);o.value=v;return o;};
 const values=(s,rows,wanted)=>{s.replaceChildren(...rows.map(([v,n])=>option(v,n)));if(rows.some(([v])=>v===wanted))s.value=wanted;};
 const storyPicker=el('select'),grid=el('div',null,'assembly-story-trigger-grid'),status=el('p','연결할 맵과 스토리를 읽고 있어요.','meta'),
  add=button('트리거 추가'),save=button('연결 적용'),bgm=el('select'),bgmStatus=el('p',null,'meta'),graphHost=el('section',null,'assembly-scene-graph-host'),transitionHost=el('section');
 status.setAttribute('role','status');save.disabled=add.disabled=storyPicker.disabled=true;
 parent.append(el('h3','스토리·연출 연결'),el('p','게시본 플레이는 이 순서대로 트리거를 기다립니다. 대사와 시네마틱은 플레이 화면에서 이어져요. 결의 대사를 트리거에 연결하면 이동 중 왼쪽 말풍선으로 재생되고 자동으로 닫혀요.','meta'),
  field('상시 BGM',bgm),bgmStatus,field('스토리 조립본',storyPicker),graphHost,grid,add,transitionHost,save,status);
 bgm.disabled=true;bgmStatus.setAttribute('role','status');bgmStatus.textContent='게시된 BGM을 불러오는 중…';
 let draftScene=structuredClone(assembly.storyFlow?.sceneState??null),mapGraph=null,graphMount,stories=[],regions=[],rows=structuredClone(assembly.storyFlow?.triggers??[]),sequence=0,dirty=false,bgmDirty=false,tracks=new Map(),pending=null,saving=false;
 const req=(p,other={})=>request(q(p,projectId,other));
 const nameFor=b=>b.kind==='dialogue'?b.text:(b.direction.split('\n')[0]??'').trim();
 const puzzles=assembly.puzzles.flatMap(p=>[
  [p.id,p.type==='binari.ritual-well-water-demo'?'물 올리기 · '+p.id:'영물 현현 · '+p.id],
  ...(p.sprinkle?[[p.sprinkle.id,'물 뿌리기 · '+p.sprinkle.id]]:[]),
  ...(p.trail?.points?.length?[[p.trail.points.at(-1).id,'마지막 흔적 · '+p.trail.points.at(-1).id]]:[])
 ]);
 const selected=()=>stories.find(s=>s.storyId===storyPicker.value);
 function renderGraph(story=selected()){
  if(!story||!graphMount||!mapGraph)return;
  if(graphMount&&mapGraph)graphMount(graphHost,{
   flow:{triggers:rows,...(draftScene?{sceneState:draftScene}:{})},graph:mapGraph,story,puzzles:assembly.puzzles,signal,
   canEdit:Boolean(submit&&!saving&&!pending),onChange:value=>{draftScene=value;dirty=true;pending=null;save.disabled=!submit||(storyPicker.value!==''&&!rows.length);},
   onSelectTrigger:i=>{const target=grid.children[i];target?.scrollIntoView({block:'nearest'});target?.querySelector('select')?.focus();}
  });
 }
 const transitionKey=r=>JSON.stringify([r.scopeId,r.fromSequenceId,r.toSequenceId]);
 const authoredTransitions=new Map((assembly.cinematicTransitions??[]).map(r=>[transitionKey(r),r]));
 let transitionsDirty=false;
 function transitionEdges(story){
  const result=[],all=story?.script.beats??[],byBeat=new Map((story?.bindings.cinematics??[]).map(row=>[row.beatId,row.cinematicId]));
  const add=(scopeId,fromSequenceId,toSequenceId,label)=>{
   if(fromSequenceId&&toSequenceId)result.push({scopeId,fromSequenceId,toSequenceId,label});
  };
  for(const row of rows){
   const start=all.findIndex(b=>b.id===row.fromBeatId),end=all.findIndex(b=>b.id===row.toBeatId);
   if(start<0||end<start)continue;
   for(let i=start;i<end;i++)if(all[i].kind==='cinematic'&&all[i+1].kind==='cinematic')
    add(row.id,byBeat.get(all[i].id),byBeat.get(all[i+1].id),(nameFor(all[i])||all[i].id)+' → '+(nameFor(all[i+1])||all[i+1].id));
  }
  const clips=assembly.outro?.clips??[];
  for(let i=1;i<clips.length;i++)add('outro',clips[i-1].sequenceId,clips[i].sequenceId,'아웃트로 '+i+' → '+(i+1));
  return [...new Map(result.map(row=>[transitionKey(row),row])).values()];
 }
 function renderTransitions(story){
  transitionHost.replaceChildren();
  const edges=transitionEdges(story);
  if(!edges.length)return;
  transitionHost.append(el('h4','시네마틱 컷 사이 전환'));
  for(const {label,...edge} of edges){
   const key=transitionKey(edge),prior=authoredTransitions.get(key),mode=el('select'),ms=el('input');
   values(mode,[['','기존 방식 유지'],['fade','페이드 인/아웃'],['burnDissolve','불타듯 사라짐'],['paperTurn','종이 넘김']],prior?.mode??'');
   ms.type='number';ms.min='100';ms.max='1800';ms.step='1';ms.value=prior?.durationMs>0?String(prior.durationMs):'480';
   const disabled=!submit||saving||Boolean(pending);
   mode.disabled=disabled;ms.disabled=disabled||!mode.value||mode.value==='fade';
   const set=()=>{
    if(!mode.value)authoredTransitions.delete(key);
    else if(mode.value==='fade'||ms.checkValidity()&&Number.isInteger(ms.valueAsNumber))
     authoredTransitions.set(key,{...edge,mode:mode.value,durationMs:mode.value==='fade'?0:ms.valueAsNumber});
    else{ms.value=String(authoredTransitions.get(key)?.durationMs||480);return;}
    transitionsDirty=true;pending=null;save.disabled=!submit;
   };
   mode.addEventListener('change',()=>{ms.disabled=!mode.value||mode.value==='fade';if(mode.value==='burnDissolve')ms.value='700';if(mode.value==='paperTurn')ms.value='480';set();},{signal});
   ms.addEventListener('change',set,{signal});
   const group=el('section',null,'story-beat');group.append(el('p',label),field('전환 효과',mode),field('겹침 시간 (ms)',ms));transitionHost.append(group);
  }
 }
 const redraw=()=>{
  if(signal.aborted)return;
  grid.replaceChildren();
  const story=selected();
  renderTransitions(story);
  add.disabled=!submit||!story||rows.length>=32||saving||Boolean(pending);
  save.disabled=!submit||(!dirty&&!bgmDirty&&!transitionsDirty)||saving||(dirty&&storyPicker.value!==''&&(!story||!rows.length));
  if(!story){graphHost.replaceChildren();return;}
  renderGraph(story);
  const beats=story.script.beats.map(b=>[b.id,nameFor(b).slice(0,68)||b.id]);
  for(const [i,row] of rows.entries()){
   const card=el('section',null,'story-beat');
   const kind=el('select'),target=el('select'),from=el('select'),to=el('select'),remove=button('삭제'),up=button('앞으로'),down=button('뒤로');
   const selectedLink=()=>row.kind==='puzzle.completed'?puzzles:regions;
   const pickTarget=()=>{const targetValues=selectedLink();values(target,[['','지점을 선택하세요.'],...targetValues],row.targetId);row.targetId=target.value;};
   values(kind,[['region.enter','맵 구역 도착'],['area.enter','맵 좌표 근처 도착'],['puzzle.completed','퍼즐 완료']],row.kind);pickTarget();
   values(from,[['','시작 장면 선택'],...beats],row.fromBeatId);
   values(to,[['','끝 장면 선택'],...beats],row.toBeatId);
   const changed=()=>{pending=null;dirty=true;save.disabled=!submit;renderGraph();};
   kind.addEventListener('change',()=>{row.kind=kind.value;row.targetId='';if(row.kind==='area.enter')row.area={x:50,y:50,radius:8};else delete row.area;changed();redraw();},{signal});
   target.addEventListener('change',()=>{row.targetId=target.value;changed();},{signal});
   const clipsInRange=()=>{
    const all=story.script.beats,l=all.findIndex(b=>b.id===row.fromBeatId),r=all.findIndex(b=>b.id===row.toBeatId);
    const linked=new Set(story.bindings.cinematics.map(c=>c.beatId));
    return l<0||r<l?[]:all.slice(l,r+1).filter(b=>b.kind==='cinematic'&&linked.has(b.id));
   };
   const pruneFades=()=>{
    if(!row.cinematicFades)return;
    const ids=new Set(clipsInRange().map(b=>b.id));
    for(const id of Object.keys(row.cinematicFades))if(!ids.has(id))delete row.cinematicFades[id];
    if(!Object.keys(row.cinematicFades).length)delete row.cinematicFades;
   };
   from.addEventListener('change',()=>{row.fromBeatId=from.value;if(!row.toBeatId)row.toBeatId=from.value;pruneFades();changed();redraw();},{signal});
   to.addEventListener('change',()=>{row.toBeatId=to.value;pruneFades();changed();redraw();},{signal});
   card.append(el('h4','트리거 '+(i+1)),field('시작 조건',kind),field('도착 구역 또는 퍼즐',target));
   if(row.kind==='area.enter'){
    for(const [key,caption,max] of [['x','가로 위치 (%)',100],['y','세로 위치 (%)',100],['radius','반경 (%)',35]]){
     const input=el('input');input.type='number';input.min=key==='radius'?'1':'0';input.max=String(max);input.step='1';input.value=String(row.area[key]);
     input.addEventListener('input',()=>{row.area[key]=input.valueAsNumber;changed();},{signal});card.append(field(caption,input));
    }
   }
   const warp=el('input'),lock=el('input');warp.type=lock.type='checkbox';
   warp.checked=Boolean(row.warp);lock.checked=row.lockControls===true;
   warp.disabled=lock.disabled=!submit||saving||Boolean(pending);
   warp.addEventListener('change',()=>{
    if(warp.checked)row.warp={regionId:regions.some(([id])=>id===row.targetId)?row.targetId:regions[0]?.[0]??'',x:50,y:65,facing:'n'};
    else delete row.warp;
    changed();redraw();
   },{signal});
   lock.addEventListener('change',()=>{if(lock.checked)row.lockControls=true;else delete row.lockControls;changed();},{signal});
   card.append(field('대사·연출 전에 워프',warp),field('이 연출이 끝날 때까지 플레이 조작 잠금',lock));
   if(row.warp){
    const destination=el('select'),facing=el('select');
    values(destination,[['','도착 구역 선택'],...regions],row.warp.regionId);
    values(facing,[['n','북 ↑'],['ne','북동 ↗'],['e','동 →'],['se','남동 ↘'],['s','남 ↓'],['sw','남서 ↙'],['w','서 ←'],['nw','북서 ↖']],row.warp.facing);
    destination.disabled=facing.disabled=warp.disabled;
    destination.addEventListener('change',()=>{row.warp.regionId=destination.value;changed();},{signal});
    facing.addEventListener('change',()=>{row.warp.facing=facing.value;changed();},{signal});
    card.append(field('워프 도착 구역',destination));
    for(const [key,caption] of [['x','워프 가로 위치 (%)'],['y','워프 세로 위치 (%)']]){
     const input=el('input');input.type='number';input.min='0';input.max='100';input.step='1';input.value=String(row.warp[key]);input.disabled=warp.disabled;
     input.addEventListener('input',()=>{row.warp[key]=input.valueAsNumber;changed();},{signal});
     card.append(field(caption,input));
    }
    card.append(field('도착 시 바라보는 방향',facing));
   }
   const rate=el('input');rate.type='number';rate.min='.1';rate.max='2';rate.step='.1';rate.value=String(row.playbackRate??1);rate.disabled=warp.disabled;
   rate.addEventListener('change',()=>{if(rate.valueAsNumber===1)delete row.playbackRate;else row.playbackRate=rate.valueAsNumber;changed();},{signal});
   card.append(field('이 연출의 시네마틱 배속',rate));
   remove.disabled=up.disabled=down.disabled=!submit||saving||Boolean(pending);
   up.disabled||=i===0;down.disabled||=i===rows.length-1;
   const move=delta=>{[rows[i],rows[i+delta]]=[rows[i+delta],rows[i]];changed();redraw();};
   remove.addEventListener('click',()=>{rows.splice(i,1);changed();redraw();},{signal});
   up.addEventListener('click',()=>move(-1),{signal});down.addEventListener('click',()=>move(1),{signal});
   card.append(field('재생 시작',from),field('재생 끝',to));
   for(const clip of clipsInRange()){
    const section=el('fieldset'),legend=el('legend','시네마틱 · '+(nameFor(clip).slice(0,60)||clip.id));
    const fade={...defaultAssemblyFade,...row.cinematicFades?.[clip.id]};
    const remember=()=>{
     if(Object.keys(defaultAssemblyFade).every(key=>fade[key]===defaultAssemblyFade[key])){
      if(row.cinematicFades){delete row.cinematicFades[clip.id];if(!Object.keys(row.cinematicFades).length)delete row.cinematicFades;}
     }else (row.cinematicFades??={})[clip.id]={...fade};
     changed();
    };
    section.append(legend);
    for(const [key,title] of [['inMs','페이드 인 (ms)'],['outMs','페이드 아웃 (ms)']]){
     const input=el('input');input.type='number';input.min='0';input.max='10000';input.step='1';input.value=String(fade[key]);input.disabled=warp.disabled;
     input.addEventListener('change',()=>{if(input.checkValidity()&&Number.isInteger(input.valueAsNumber)){fade[key]=input.valueAsNumber;remember();}else input.value=String(fade[key]);},{signal});
     section.append(field(title,input));
    }
    const overlap=el('input');overlap.type='checkbox';overlap.checked=fade.overlap;overlap.disabled=warp.disabled;
    overlap.addEventListener('change',()=>{fade.overlap=overlap.checked;remember();},{signal});
    section.append(field('영상 재생과 페이드 오버랩',overlap));card.append(section);
   }
   card.append(up,down,remove);grid.append(card);
  }
 };
 bgm.addEventListener('change',()=>{bgmDirty=true;pending=null;redraw();},{signal});
 void readAudioCatalogRows({kind:'bgm',request,signal}).then(list=>{
  if(signal.aborted)return;
  tracks=new Map(list.map(row=>[row.id+':'+row.sha256,{id:row.id,sha256:row.sha256,title:row.title}]));
  const old=assembly.bgm,chosen=old?old.id+':'+old.sha256:'';
  if(old&&!tracks.has(chosen))tracks.set(chosen,{...old,title:'현재 연결된 음원을 찾을 수 없음'});
  values(bgm,[['','사용 안 함'],...[...tracks].map(([id,row])=>[id,row.title])],chosen);
  bgm.disabled=!submit;bgmStatus.textContent='탐색·대사 중에는 반복 재생하고 시네마틱 동안만 멈춥니다.';
 }).catch(()=>{if(!signal.aborted)bgmStatus.textContent='BGM 목록을 읽지 못했어요. 기존 연결은 유지됩니다.';});
 storyPicker.addEventListener('change',()=>{rows=[];draftScene=null;pending=null;dirty=true;redraw();},{signal});
 add.addEventListener('click',()=>{let id;do{id='trigger-'+(++sequence);}while(rows.some(r=>r.id===id));
  rows.push({id,kind:'region.enter',targetId:'',fromBeatId:'',toBeatId:''});dirty=true;redraw();},{signal});
 save.addEventListener('click',async()=>{
  const story=selected();
  const finishId=assembly.storyFlow?.finishAfterTriggerId;
  const flow=story?{storyId:story.storyId,storyRevision:story.revision,storyOfficialId:story.officialRequestId,triggers:structuredClone(rows),...(draftScene?{sceneState:structuredClone(draftScene)}:{}),
   ...(finishId&&rows.at(-1)?.id===finishId?{finishAfterTriggerId:finishId}:{})}:null;
  const {validStoryFlow,validAssemblySceneStateLinks,validCinematicTransitions}=await import('./assembly-contract.mjs');
  if(signal.aborted||saving||!submit)return;
  if(dirty&&assembly.outro&&flow?.finishAfterTriggerId!==finishId){
   status.textContent='프롤로그 시네마틱과 연결된 마지막 트리거는 지우거나 이동할 수 없어요.';return;
  }
  const index=new Map(story?.script.beats.map((b,i)=>[b.id,i])??[]);
  if(dirty&&(!validStoryFlow(flow)||!validAssemblySceneStateLinks(assembly.puzzles,flow,mapGraph)||flow?.triggers.some((r,i)=>!index.has(r.fromBeatId)||!index.has(r.toBeatId)||(r.warp&&!regions.some(([id])=>id===r.warp.regionId))||
    index.get(r.fromBeatId)>index.get(r.toBeatId)||(i>0&&index.get(r.fromBeatId)<=index.get(flow.triggers[i-1].toBeatId))))){
   status.textContent='트리거의 조건·장면·워프 목적지를 지정하고 겹치지 않는 대본 순서로 정렬하세요.';return;
  }
  const {browserRequestId}=await import('./browser-request-id.mjs');
  const {isQueuedRequest}=await import('./local-request-queue-browser.mjs');
  const transitionPayload=(transitionsDirty||dirty&&assembly.cinematicTransitions)?transitionEdges(story)
   .map(edge=>authoredTransitions.get(transitionKey(edge))).filter(Boolean):null;
  if(transitionPayload&&!validCinematicTransitions(transitionPayload,flow,assembly.outro)){status.textContent='컷 전환의 연결 또는 시간을 확인하세요.';return;}
  const payload={schemaVersion:'ngs.file-update.v1',projectId,
   target:{root:'canonical-files/binari/cinematics/assemblies',path:assembly.assemblyId,kind:'metadata'},
   expected:{revision:assembly.revision,officialRequestId:assembly.officialRequestId},
   content:{title:assembly.title,mapId:assembly.map.mapId,puzzles:assembly.puzzles,...(dirty||transitionPayload?{storyFlow:flow}:{}),
    ...(transitionPayload?{cinematicTransitions:transitionPayload,...(assembly.outro?{outro:assembly.outro}:{})}:{}),
    ...(bgmDirty?{bgm:bgm.value?{id:tracks.get(bgm.value).id,sha256:tracks.get(bgm.value).sha256}:null}:{})}};
  pending??={requestType:'file.update',idempotencyKey:browserRequestId(),payload};saving=true;bgm.disabled=true;redraw();
  try{
   const r=await submit(pending),body=await r.json();
   if(!isQueuedRequest(r,body)){if(r.status>=400&&r.status<500)pending=null;throw Error(body.error??'요청 오류');}
   storyPicker.disabled=true;dirty=false;bgmDirty=false;transitionsDirty=false;status.textContent='정식 연결 수정 요청을 접수했어요. 적용 후 퍼즐 배치의 조립 플레이에서 확인하세요.';
  }catch(e){if(!signal.aborted)status.textContent='저장하지 못했어요. '+(e.message??'같은 요청으로 다시 확인해 주세요.');}
  finally{saving=false;if(submit&&bgm.options.length)bgm.disabled=false;redraw();}
 },{signal});
 try{
  const [{stories:list},{map},graphModule]=await Promise.all([req(storyPath),req('/api/map-workspace',{item:assembly.map.mapId}),import('./assembly-scene-graph.mjs')]);
  mapGraph=map.graph;graphMount=graphModule.mountAssemblySceneGraph;
  signal.throwIfAborted();
  stories=list.filter(validStoryRecord).filter(s=>s.script&&Object.values(s.bindings).some(v=>v.length));
  regions=map.graph.regions.map(r=>[r.id,r.name+' · '+r.id]);
  values(storyPicker,[['','연결 안 함'],...stories.map(s=>[s.storyId,s.title+' · r'+s.revision])],assembly.storyFlow?.storyId);
  storyPicker.disabled=!submit;
  status.textContent=!submit?'게시된 연결을 보는 중이에요.':assembly.storyFlow?
   '저장된 트리거 '+assembly.storyFlow.triggers.length+'개. 스토리 리비전 '+assembly.storyFlow.storyRevision+'.':
   '맵 도착이나 퍼즐 완료에 재생할 장면을 지정하세요.';
  if(assembly.storyFlow&&selected()?.revision!==assembly.storyFlow.storyRevision)dirty=true;
  redraw();
 }catch{if(!signal.aborted)status.textContent='스토리 또는 조립 맵을 읽지 못했어요.';}
}
