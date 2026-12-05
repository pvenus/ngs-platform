import {loadDecodedFrames,presentDecodedFrame} from './animation-frame-player.mjs';
import {validCinematicSequenceResult} from './cinematic-sequence-contract.mjs';
import {backgroundLoopFrame,validBackgroundLoopPlayback,isShortBackgroundLoop} from './cinematic-timeline.mjs';

export const spiritSightFlag='seojin.spiritSight';
export const backgroundTransitionSeconds=.55;
export const backgroundPhase=backgroundLoopFrame;
/** Runtime views use only the two published gameplay artifacts, never source art. */
export function backgroundSightVariants(row){
 const variant=key=>{
  const value=row?.[key]??row?.variants?.[key];
  return typeof value?.sha256==='string'&&/^[a-f0-9]{64}$/u.test(value.sha256)&&value.sha256!==row?.original?.sha256&&
   Number.isSafeInteger(value.width)&&value.width>0&&Number.isSafeInteger(value.height)&&value.height>0?value:null;
 };
 return {normal:variant('normal')??variant('pixel'),spirit:variant('spiritual')};
}
export function createSpiritBlend(seconds=backgroundTransitionSeconds){
 let value=0,target=0,initial=0,elapsed=0,duration=0;
 return {
  get value(){return value;},
  set(enabled){
   if(Number(enabled)===target)return;
   target=Number(enabled);initial=value;elapsed=0;duration=Math.max(seconds*.25,seconds*Math.abs(target-initial));
  },
  advance(delta){
   if(duration<=0)return value=target;
   elapsed=Math.min(duration,elapsed+Math.max(0,delta));
   const t=elapsed/duration,eased=t*t*(3-2*t);
   return value=initial+(target-initial)*eased;
  },
 };
}

export function playableBackgroundManifest(normalFrames=0,spiritFrames=0){
 function track(key,count){
  return {still:key+'/still.png',frames:Array.from({length:count},(_,i)=>key+'/frames/'+String(i).padStart(4,'0')+'.png'),
   ticksPerFrame:count===45?3:6,fps:24};
 }
 return {schemaVersion:'ngs.background-playable.v1',flag:spiritSightFlag,transitionSeconds:backgroundTransitionSeconds,
  normal:track('normal',normalFrames),spirit:track('spirit',spiritFrames)};
}

export function mountPlayableBackground(parent,{stills,loadPair,signal,onEnlarge}){
 const node=(tag,txt)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;return el;};
 const toggle=node('button','영적 시야 켜기'),status=node('p','기본 시야 · 이미지'),stage=node('span');
 toggle.type='button';toggle.className='prop-control';toggle.dataset.flag=spiritSightFlag;toggle.setAttribute('aria-pressed','false');
 status.className='meta';status.setAttribute('role','status');
 stage.className='background-playable-stage';
 Object.assign(stage.style,{display:'block',position:'relative',overflow:'hidden',width:'100%',aspectRatio:String(stills.normal.width/stills.normal.height),background:'#141414'});
 stage.setAttribute('role','img');stage.setAttribute('aria-label',stills.title);
 const layers={};
 for(const key of ['normal','spirit']){
  const layer=node('span'),img=node('img'),canvas=loadPair?node('canvas'):null;
  img.src=stills[key].url;img.alt='';layer.dataset.layer=key;
  const stack={position:'absolute',inset:'0',width:'100%',height:'100%'};
  const media={...stack,objectFit:'contain',imageRendering:key==='normal'?'pixelated':'auto'};
  Object.assign(layer.style,stack,{opacity:key==='normal'?'1':'0'});
  Object.assign(img.style,media);layer.append(img);
  if(canvas){Object.assign(canvas.style,media);canvas.hidden=true;layer.append(canvas);}
  stage.append(layer);layers[key]={layer,img,canvas,ctx:canvas?.getContext('2d')};
 }
 let view=stage;
 if(onEnlarge){
  view=node('button');view.type='button';view.className='npc-media-enlarge-trigger background-still-enlarge';
  view.setAttribute('aria-haspopup','dialog');view.addEventListener('click',()=>onEnlarge(flag),{signal});view.append(stage);
 }
 parent.append(toggle,status,view);
 const transition=createSpiritBlend();
 let flag=false,prior,origin,raf,tracks,timeline,published=false;
 const frameIndices={normal:-1,spirit:-1};
 function updateStatus(){
  if(onEnlarge)view.setAttribute('aria-label',(flag?'영적 시야 이미지':'일반 픽셀 이미지')+' 확대');
  status.textContent=(flag?'영적 시야':'기본 시야')+' · '+(tracks?'반복 애니메이션':'이미지'+(published?' (두 애니메이션을 함께 불러오지 못했어요)':''));
 }
 function tick(now){
  if(signal.aborted)return;
  origin??=now;
  const blend=transition.advance((now-(prior??now))/1000);
  prior=now;
  // The base remains opaque. Compositing only the upper layer avoids a dark midpoint.
  layers.spirit.layer.style.opacity=String(blend);
  if(tracks){
   const ticks=(now-origin)*24/1000;
   for(const key of ['normal','spirit']){
    const track=tracks[key],i=backgroundPhase(ticks,track.frames.length,timeline[key].ticksPerFrame);
    if(i!==frameIndices[key]){
     const target=layers[key],image=track.decoded[i],canvas=target.canvas;
     if(canvas.width!==image.naturalWidth)canvas.width=image.naturalWidth;
     if(canvas.height!==image.naturalHeight)canvas.height=image.naturalHeight;
     if(!presentDecodedFrame(target.ctx,image,0,0))continue;
     canvas.hidden=false;target.img.hidden=true;target.layer.dataset.frame=String(i);frameIndices[key]=i;
    }
   }
  }
  if(tracks||blend!==Number(flag))raf=requestAnimationFrame(tick);else raf=undefined;
 }
 function wake(){if(raf===undefined){prior=undefined;raf=requestAnimationFrame(tick);}}
 function setFlag(key,enabled){
  if(key!==spiritSightFlag||typeof enabled!=='boolean'||signal.aborted)return false;
  if(flag!==enabled){
   flag=enabled;transition.set(flag);toggle.setAttribute('aria-pressed',String(flag));toggle.textContent=flag?'영적 시야 끄기':'영적 시야 켜기';
   updateStatus();wake();
  }
  return true;
 }
 toggle.addEventListener('click',()=>setFlag(spiritSightFlag,!flag),{signal});
 signal.addEventListener('abort',()=>cancelAnimationFrame(raf),{once:true});
 updateStatus();

 async function prepare(){
  let candidate;
  try{
   candidate=await loadPair();signal.throwIfAborted();if(!candidate)return;
   if(!Object.values(layers).every(layer=>layer.ctx))throw Error('BACKGROUND_CANVAS_UNAVAILABLE');
   // Keep both visible stills until both tracks are ready. Limit decode across the pair.
   const [normal,spirit]=[candidate.normal,candidate.spirit];
   const decoded=await loadDecodedFrames([...normal.frames,...spirit.frames],{signal,parallel:6});
   normal.decoded=decoded.slice(0,normal.frames.length);
   spirit.decoded=decoded.slice(normal.frames.length);
   signal.throwIfAborted();
   timeline=playableBackgroundManifest(candidate.normal.frames.length,candidate.spirit.frames.length);
   tracks=candidate;stage.dataset.motion='paired';updateStatus();wake();
  }catch{if(!signal.aborted){published=Boolean(candidate);updateStatus();}}
 }
 return {setFlag,ready:loadPair?prepare():Promise.resolve()};
}

// Region metadata pins the published result; a newer or unrelated loop is
// never silently substituted. Sampling stays on the original loop clock.
export function mapBackgroundFrameIndices(count,percent=100){
 if(!Number.isInteger(count)||count<1||!Number.isInteger(percent)||percent<1||percent>100)
  throw Error('MAP_BACKGROUND_FRAME_RATIO_INVALID');
 const keep=Math.min(count,Math.max(1,Math.round(count*percent/100)));
 return Array.from({length:keep},(_,i)=>Math.floor(i*count/keep));
}
export function mapBackgroundFrameAt(milliseconds,track){
 const time=Math.max(0,milliseconds);
 const tick=track.native?Math.floor(time*track.fps/1000)%track.totalFrames:
  backgroundLoopFrame(time*24/1000,track.totalFrames,track.totalFrames===8?6:3);
 let i=track.frames.length-1;
 if(!track.native||tick>=track.frames[0].index)
  while(i>0&&track.frames[i].index>tick)i--;
 return track.frames[i];
}
export function mapBackgroundVariantsForGroups(groups,asset){
 const out={pixel:[],spiritual:[]};
 for(const group of groups??[])for(const variant of Object.keys(out)){
  const row=group.variants?.[variant];
  if(row&&row.sourceSha256===asset?.variants?.[variant]?.sha256)out[variant].push(row);
 }
 return out;
}
export function mapBackgroundTrack(manifest,region,asset,variant,projectId,validate=validCinematicSequenceResult){
 const pin=region.backgroundPlayback?.[variant],source=asset?.variants?.[variant]?.sha256;
 if(!pin||!source||!validate(manifest)||manifest.officialRequestId!==pin||manifest.sourceSha256!==source||
    manifest.group?.backgroundSha256!==region.imageSha256||manifest.group?.variant!==variant||
    !validBackgroundLoopPlayback(manifest.playback))throw Error('MAP_BACKGROUND_ANIMATION_UNAVAILABLE');
 const indices=mapBackgroundFrameIndices(manifest.frameCount,region.backgroundPlayback.framePercent);
 return {fps:manifest.masterFps,native:isShortBackgroundLoop(manifest.playback),totalFrames:manifest.frameCount,
  frames:indices.map(index=>({index,bytes:manifest.frames[index].bytes,sha256:manifest.frames[index].sha256,
   url:'/api/cinematic-workspace?'+new URLSearchParams({projectId,sequence:pin,frame:String(index)})}))};
}
export async function loadMapBackgroundTracks({region,asset,projectId,request,signal}){
 if(!region.backgroundPlayback)return {};
 const found=await Promise.all(['pixel','spiritual'].map(async variant=>{
  const sequence=region.backgroundPlayback[variant];
  if(!sequence)return null;
  signal?.throwIfAborted();
  const {sequence:manifest}=await request('/api/cinematic-workspace?'+new URLSearchParams({projectId,sequence}),{signal});
  signal?.throwIfAborted();
  return [variant,mapBackgroundTrack(manifest,region,asset,variant,projectId)];
 }));
 return Object.fromEntries(found.filter(Boolean));
}
export function mountMapBackgroundLoop(image,{signal,epoch,paint=(img,url)=>{if(url)img.src=url;else img.removeAttribute('src');}}={}){
 const win=image.ownerDocument.defaultView;
 let raf,clock,active,fallback,last;
 const stop=()=>{if(raf!==undefined)win.cancelAnimationFrame(raf);raf=undefined;};
 function frame(now){
  raf=undefined;
  if(signal?.aborted||!image.isConnected||!active)return;
  clock??=epoch??now;
  const row=mapBackgroundFrameAt(now-clock,active);
  show(row.url);
  if(active.frames.length>1)raf=win.requestAnimationFrame(frame);
 }
 function show(url){if(url!==last){last=url;paint(image,url);}}
 image.addEventListener('error',()=>{if(active&&last!==fallback){active=null;stop();show(fallback);}},{signal});
 signal?.addEventListener('abort',stop,{once:true});
 return (still,track)=>{
  if(signal?.aborted)return;
  if(still===fallback&&track===active&&(raf!==undefined||!active||active.frames.length===1))return;
  stop();fallback=still;active=track;clock=undefined;
  if(!track){show(still);return;}
  show(track.frames[0].url);
  if(track.frames.length>1)raf=win.requestAnimationFrame(frame);
 };
}
