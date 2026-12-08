import {actorPath,validActorRecord,actorDefaultMovement} from './actor-contract.mjs';
import {actorFrameTicks,publishedActorMotionChoices} from './actor-workspace-ui.mjs';
import {createImageFramePresenter} from './animation-frame-player.mjs';

const motionKeys=new Set(['idle','walk','run','attack','interaction','spirit_vision_on','spirit_vision_off']);
const q=(path,projectId,extra={})=>path+'?'+new URLSearchParams({projectId,...extra});
// Frame pixels are world pixels on the 1440 px reference map, not screen CSS pixels.
export function assemblyFrameScale(width,height,percent=100){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1)return null;
 return {height:((height/1440)*percent)+'%',aspect:width+' / '+height};
}
export function assemblyFacing(x,y,fallback='s'){
 return (y<0?'n':y>0?'s':'')+(x<0?'w':x>0?'e':'')||fallback;
}

export function assemblyPlayerClips(actor,workspace,variant='quarter'){
 const groups=publishedActorMotionChoices(actor.settings,workspace);
 const clips=new Map();
 for(const group of groups){
  const key=group.key.toLowerCase();
  if(!motionKeys.has(key))continue;
  // Keep a whole motion on one lane; never substitute a different facing.
  const lane=group.lanes.find(l=>l.variant===variant)??group.lanes.find(l=>l.variant==='legacy');
  for(const direction of lane?.directions??[]){
   const p=direction.clip?.preview;
   if(!p?.urls.length||direction.clip.direction!==direction.direction)continue;
   const urls=actorFrameTicks(p.urls.length,group.framePercent).map(i=>p.urls[i]);
   const fps=urls.length*1000/group.durationMs;
   clips.set(key+':'+direction.direction,{fps,urls});
  }
 }
 return (motion,direction)=>{
  const exact=clips.get(motion+':'+direction);
  if(exact)return exact;
  if(motion==='idle'){
   const walk=clips.get('walk:'+direction);
   return walk?{fps:walk.fps,urls:walk.urls.slice(0,1)}:null;
  }
  if(motion==='spirit_vision_off'){
   const on=clips.get('spirit_vision_on:'+direction);
   return on?{...on,urls:[...on.urls].reverse()}:null;
  }
  return null;
 };
}

export async function readAssemblyPlayer({story,request,projectId,signal}){
 const pin=story?.bindings.actors.find(b=>b.roleId==='seojin');
 if(!pin)return null;
 const {actors}=await request(q(actorPath,projectId),{signal});
 signal.throwIfAborted();
 const actor=actors?.find(row=>row.actorId===pin.actorId&&validActorRecord(row));
 if(!actor)throw Error('ASSEMBLY_PLAYER_ACTOR_MISSING');
 const workspace=await request(q('/api/npc-workspace',projectId,{npcId:actor.settings.npcId}),{signal});
 signal.throwIfAborted();
 if(workspace?.npc?.id!==actor.settings.npcId)throw Error('ASSEMBLY_PLAYER_ACTOR_MISSING');
 const quarter=assemblyPlayerClips(actor,workspace),pixel=assemblyPlayerClips(actor,workspace,'pixel');
 // A sight transition uses the destination style; all subsequent motions stay in that style.
 const clip=(motion,direction,{sight=false}={})=>sight?
  quarter(motion,direction)??pixel(motion,direction):pixel(motion,direction)??quarter(motion,direction);
 const directions=['n','ne','e','se','s','sw','w','nw'];
 const missing=['walk','run','attack','spirit_vision_on'].flatMap(m=>directions.filter(d=>!clip(m,d)||!clip(m,d,{sight:true})).map(d=>m+':'+d));
 return {name:actor.settings.name,movement:actor.settings.movement??actorDefaultMovement,displayScalePercent:actor.settings.displayScalePercent??100,clip,missing};
}

// Keep one decode in flight, and retain the last good image while changing pose.
export function mountAssemblyActorFrames(marker,{player,signal,requestFrame,cancelFrame}){
 const images=[0,1].map(()=>{
  const img=marker.ownerDocument.createElement('img');img.alt='';img.draggable=false;img.dataset.presented='false';marker.append(img);return img;
 });
 const presenter=createImageFramePresenter(images);
 marker.setAttribute('aria-label',player.name);
 marker.style.setProperty?.('--actor-display-scale',String((player.displayScalePercent??100)/100));
 let plan,frame=null,busy=false,disposed=false,shown;
 function schedule(){if(!disposed&&!busy&&frame===null)frame=requestFrame(tick);}
 async function tick(now){
  frame=null;
  const p=plan;
  if(!p||disposed)return;
  const index=p.index,url=p.clip.urls[index];
  if(shown!==url){
   busy=true;const commit=await presenter.stage(url);busy=false;
   if(disposed)return;
   if(plan!==p){schedule();return;}
   if(!commit?.()){
    marker.dataset.frameError='true';
    if(p.once){plan=null;p.done?.();}
    return;
   }
   delete marker.dataset.frameError;
   const painted=images.find(img=>img.dataset.presented==='true');
   const size=assemblyFrameScale(painted?.naturalWidth,painted?.naturalHeight,player.displayScalePercent);
   if(size){
    marker.style.setProperty('--actor-canvas-height',size.height);
    marker.style.setProperty('--actor-native-frame-height',assemblyFrameScale(painted.naturalWidth,painted.naturalHeight).height);
    marker.style.setProperty('--actor-canvas-aspect',size.aspect);
   }
   shown=url;marker.dataset.animationReady='true';
  }
  // One-shots start at frame zero and show the last pose before returning.
  const at=marker.ownerDocument.defaultView?.performance.now()??now;
  p.until??=at+1000/p.clip.fps;
  if(at>=p.until){
   if(index+1===p.clip.urls.length&&p.once){plan=null;p.done?.();return;}
   p.index=(index+1)%p.clip.urls.length;p.until+=1000/p.clip.fps;
  }
  if(p.clip.urls.length>1||p.once)schedule();
 }
 function play(motion,direction,{once=false,done,sight=false}={}){
  const clip=player.clip(motion,direction,{sight});
  if(!clip)return false;
  if(plan?.motion===motion&&plan.direction===direction&&plan.sight===sight)return true;
  plan={motion,direction,clip,once,done,sight,index:0,until:null};
  marker.dataset.motion=motion;marker.dataset.direction=direction;schedule();return true;
 }
 function dispose(){
  disposed=true;plan=null;if(frame!==null)cancelFrame(frame);
  for(const img of images){img.removeAttribute('src');img.remove();}
 }
 signal?.addEventListener('abort',dispose,{once:true});
 return {play};
}
