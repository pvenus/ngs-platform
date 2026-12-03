import {assemblyFadeFrame} from './assembly-story-play.mjs';
import {assemblyOutroAudioFadeMs,validAssemblyOutro} from './assembly-contract.mjs';
import {mountCinematicPlayer} from './cinematic-player.mjs';
import {nativeCinematicPlayback,validCinematicSequenceResult} from './cinematic-sequence-contract.mjs';

const url=(path,values)=>path+'?'+new URLSearchParams(values);
const unit=n=>Math.min(1,Math.max(0,n));
export function assemblyOutroEnvelope(elapsed,duration,fade=assemblyOutroAudioFadeMs){
 const span=Math.min(fade,duration/2);
 if(!span)return elapsed>=0&&elapsed<duration?1:0;
 const x=unit(Math.min(elapsed,duration-elapsed)/span);
 return x*x*(3-2*x);
}
export function assemblyOutroClipDuration(mediaMs,{inMs,outMs,overlap}){
 return mediaMs+(overlap?0:inMs+outMs);
}
// Native frame-only media. Nothing here reads or edits a Story.
export async function mountAssemblyOutro({parent,outro,projectId,request,assetUrl=u=>u,signal,musicEnabled=true,onExit,onRestart,onComplete}){
 if(!validAssemblyOutro(outro))throw Error('ASSEMBLY_OUTRO_INVALID');
 signal.throwIfAborted();
 const doc=parent.ownerDocument,el=(tag,cls)=>{const n=doc.createElement(tag);if(cls)n.className=cls;return n;};
 const modal=el('dialog','assembly-outro'),screen=el('div','assembly-outro-screen'),message=el('p','assembly-outro-message');
 const fade=el('div','assembly-cinematic-fade'),exit=el('button','prop-control assembly-outro-exit');
 const restart=el('button','prop-control assembly-outro-restart'),audio=el('audio');
 modal.setAttribute('aria-label','프롤로그 시네마틱');message.setAttribute('role','status');message.textContent='스테이지 종료';
 audio.dataset.assemblyMusic='outro';audio.hidden=true;
 exit.type='button';exit.textContent='플레이 종료';exit.hidden=true;exit.addEventListener('click',()=>onExit?.(),{signal});
 fade.setAttribute('aria-hidden','true');fade.style.opacity='1';
 restart.type='button';restart.textContent='처음부터';restart.hidden=true;restart.addEventListener('click',()=>onRestart?.(),{signal});
 modal.append(screen,message,audio,restart,exit);parent.append(modal);
 // Lock gameplay behind the black cinema layer. The player can still leave on errors.
 modal.addEventListener('cancel',e=>{e.preventDefault();if(!exit.hidden)onExit?.();},{signal});
 modal.showModal();
 const own=new AbortController(),life=AbortSignal.any([own.signal,signal]);
 signal.addEventListener('abort',()=>{own.abort();audio.pause();audio.removeAttribute('src');audio.load();modal.remove();},{once:true});
 const baseVolume=.35;
 audio.volume=0;
 if(musicEnabled){
  audio.preload='auto';
  audio.src=assetUrl(url('/api/audio-workspace',{projectId,...outro.bgm}));
 }
 const playMusic=()=>{if(musicEnabled&&!doc.hidden&&!life.aborted)void audio.play().catch(()=>{});};
 const paths=(clip,extra={})=>url('/api/cinematic-workspace',{projectId,sequence:clip.sequenceId,...extra});
 let initial;
 try{
  const rows=await Promise.all(outro.clips.map(async clip=>{
   const {sequence}=await request(paths(clip),{signal:life});
   life.throwIfAborted();
   if(!validCinematicSequenceResult(sequence)||sequence.officialRequestId!==clip.sequenceId||sequence.masterFps!==16||sequence.frameCount!==81)throw Error('ASSEMBLY_OUTRO_MEDIA_INVALID');
   const mediaMs=1000*sequence.frameCount/(sequence.masterFps*clip.playbackRate);
   return {clip,manifest:{...sequence,playback:nativeCinematicPlayback(sequence.frameCount)},mediaMs,duration:assemblyOutroClipDuration(mediaMs,clip.fade)};
  }));
  // Keep only the current and next clip decoded. Audio pauses on slow storage instead of running ahead.
  const total=rows.reduce((sum,row)=>sum+row.duration,0);
  function prepare(row){
   const scene=el('div','assembly-story-cinema');
   const load=mountCinematicPlayer(scene,{manifest:row.manifest,frameUrl:i=>assetUrl(paths(row.clip,{frame:i})),signal:life,edit:false,externalClock:true});
   const slot={ready:false};
   slot.result=load.then(paint=>{slot.ready=true;return {scene,paint};},error=>({error}));
   return slot;
  }
  function playCut(row,paint,start){
   return new Promise((resolve,reject)=>{
    let at=0,previous=null,frame=-1,raf=0,done=false;
    const stop=()=>{if(done)return;done=true;cancelAnimationFrame(raf);reject(life.reason);};
    life.addEventListener('abort',stop,{once:true});
    const visibility=()=>{
     previous=null;
     if(doc.hidden)audio.pause();else playMusic();
    };
    doc.addEventListener('visibilitychange',visibility,{signal:life});
    const tick=now=>{
     if(!doc.hidden&&previous!==null)at+=now-previous;
     previous=doc.hidden?null:now;
     const step=assemblyFadeFrame(at,row.mediaMs,row.clip.fade);
     const next=Math.min(row.manifest.frameCount-1,Math.floor(step.media*row.manifest.masterFps*row.clip.playbackRate/1000));
     if(next!==frame){paint(next);frame=next;}
     fade.style.opacity=String(step.darkness);
     audio.volume=baseVolume*assemblyOutroEnvelope(start+Math.min(at,row.duration),total,outro.audioFadeMs);
     if(step.done){
      done=true;life.removeEventListener('abort',stop);doc.removeEventListener('visibilitychange',visibility);resolve();
     }else raf=requestAnimationFrame(tick);
    };
    playMusic();raf=requestAnimationFrame(tick);
   });
  }
  let elapsed=0;
  initial=prepare(rows[0]);
  for(let i=0;i<rows.length;i++){
   const {scene,paint,error}=await initial.result;
   life.throwIfAborted();if(error)throw error;
   initial=i+1<rows.length?prepare(rows[i+1]):null;
   modal.dataset.outroClipId=rows[i].clip.sequenceId;
   modal.dataset.outroClipIndex=String(i+1);
   screen.replaceChildren(scene);
   const card=rows[i].clip.titleCard;
   if(card){
    const lockup=el('div','assembly-outro-title-card'),title=el('h2'),subtitle=el('p');
    title.textContent=card.title;subtitle.textContent=card.subtitle;
    lockup.append(title,subtitle);scene.append(lockup);
   }
   scene.append(fade);fade.style.opacity=rows[i].clip.fade.inMs?'1':'0';
   message.textContent='';await playCut(rows[i],paint,elapsed);
   elapsed+=rows[i].duration;
   if(initial&&!initial.ready)audio.pause();
  }
  audio.volume=0;audio.pause();
  screen.replaceChildren();delete modal.dataset.outroClipId;
  modal.dataset.outroComplete='true';message.textContent='스테이지 종료';
  exit.hidden=false;restart.hidden=!onRestart;(onRestart?restart:exit).focus({preventScroll:true});onComplete?.();
 }catch(error){
  audio.pause();screen.replaceChildren();delete modal.dataset.outroClipId;
  if(!signal.aborted){message.textContent='프롤로그 시네마틱을 읽지 못했어요.';exit.hidden=false;restart.hidden=!onRestart;(onRestart?restart:exit).focus({preventScroll:true});throw error;}
 }finally{own.abort();}
}
