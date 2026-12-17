// Shared timeline semantics: cut lengths include transition time; subtitles use the group clock.
const clamp01=n=>Math.max(0,Math.min(1,n));
const smooth=n=>{const t=clamp01(n);return t*t*(3-2*t)};
const elapsedMs=n=>Number.isFinite(n)?Math.max(0,n):0;

function compile(group){
 let end=0;
 const timeline=group.cuts.map((cut,index)=>{
  const start=end;
  end=start+cut.durationMs;
  return {cut,index,start,end};
 });
 return {timeline,durationMs:end};
}

function sample(group,{timeline,durationMs},ms){
 const time=elapsedMs(ms);
 const fade=(length,remaining)=>length>0?smooth(remaining/length):1;
 const opacity=time>=durationMs?0:Math.min(fade(group.fadeInMs,time),fade(group.fadeOutMs,durationMs-time));
 const cuts=[];
 const layer=(x,t,opacity)=>{
  const progress=clamp01((t-x.start)/x.cut.durationMs);
  const scale=x.cut.framing==='push-in'?1+x.cut.pushPercent/100*smooth(progress):1;
  return {index:x.index,directionId:x.cut.directionId,progress,opacity,framing:x.cut.framing,
   scale,coverWeight:x.cut.framing==='cover-to-fit'?1-smooth(progress):0};
 };
 const active=timeline.find(x=>time>=x.start&&time<x.end);
 if(active){
  cuts.push(layer(active,time,1));
  const next=timeline[active.index+1],cross=next&&Math.min(group.crossfadeMs,active.cut.durationMs,next.cut.durationMs);
  if(next&&cross&&time>active.end-cross)
   cuts.push(layer(next,next.start,smooth((time-active.end+cross)/cross)));
 }
 const subtitles=group.subtitles.filter(x=>time>=x.startMs&&time<x.endMs).map(x=>{
  const ramp=Math.min(220,(x.endMs-x.startMs)/2);
  return {text:x.text,opacity:Math.min(fade(ramp,time-x.startMs),fade(ramp,x.endMs-time))};
 });
 return {durationMs,opacity,cuts,subtitles,finished:time>=durationMs};
}

export function sampleSceneCinematic(group,ms){return sample(group,compile(group),ms)}

function mediaUrl(doc,raw){
 if(typeof raw!=='string'||!raw.trim())throw new Error('연출 미디어 주소가 없어요.');
 const href=new URL(raw,doc.baseURI);
 if(!['http:','https:','blob:'].includes(href.protocol)||
    href.protocol!=='blob:'&&href.origin!==new URL(doc.baseURI).origin)throw new Error('연출 미디어 주소가 올바르지 않아요.');
 return href.href;
}

function loadImage(doc,raw,signal){
 const href=mediaUrl(doc,raw);
 return new Promise((resolve,reject)=>{
  const img=doc.createElement('img');
  const finish=error=>{
   img.onload=img.onerror=null;
   signal.removeEventListener('abort',aborted);
   if(error){img.removeAttribute('src');reject(error)}else resolve(img);
  };
  const aborted=()=>finish(signal.reason??new DOMException('Preview aborted','AbortError'));
  if(signal.aborted)return aborted();
  signal.addEventListener('abort',aborted,{once:true});
  img.alt='';img.decoding='async';img.draggable=false;
  img.onload=()=>img.naturalWidth&&img.naturalHeight?finish():finish(new Error('비어 있는 연출 이미지예요.'));
  img.onerror=()=>finish(new Error('연출 이미지를 불러오지 못했어요.'));
  img.src=href;
 });
}

export async function mountSceneCinematicPreview({dialog,group,imageUrl,audioUrl,signal,onFinish,onFrame,onAudioError}){
 const doc=dialog.ownerDocument,win=doc.defaultView,local=new AbortController(),life=local.signal;
 let frame=0,stage,started=null,skipStart=null,skipFrame=null,observer,stopped=false;
 const tracks=[];
 const stopAudio=()=>{
  stopped=true;
  for(const {media} of tracks){media.pause();media.removeAttribute('src');media.load()}
 };
 const dispose=()=>{
  if(life.aborted)return;
  local.abort();
  if(frame)win.cancelAnimationFrame(frame);
  observer?.disconnect();
  stopAudio();
  dialog.removeEventListener('close',dispose);
  signal?.removeEventListener('abort',dispose);
  stage?.remove();
 };
 if(signal?.aborted)return {dispose};
 signal?.addEventListener('abort',dispose,{once:true});
 dialog.addEventListener('close',dispose,{once:true});
 try{
  const images=await Promise.all(group.cuts.map(async cut=>loadImage(doc,await imageUrl(cut),life)));
  if(life.aborted)return {dispose};
  stage=doc.createElement('div');
  stage.className='scene-cinematic-preview';
  Object.assign(stage.style,{position:'relative',width:'min(80vw, 960px)',maxWidth:'100%',aspectRatio:'16 / 9',overflow:'hidden',background:'#000'});
  const picture=doc.createElement('div');
  Object.assign(picture.style,{position:'absolute',inset:'0',overflow:'hidden'});
  const subtitle=doc.createElement('div');
  Object.assign(subtitle.style,{position:'absolute',bottom:'9%',left:'9%',right:'9%',textAlign:'center',color:'#fff',
   fontSize:'clamp(14px, 2vw, 27px)',whiteSpace:'pre-wrap',textShadow:'0 2px 4px #000, 0 0 8px #000',pointerEvents:'none'});
  const skip=doc.createElement('button');
  skip.type='button';skip.textContent='건너뛰기';
  Object.assign(skip.style,{position:'absolute',right:'8px',bottom:'8px'});
  for(const img of images){
   Object.assign(img.style,{position:'absolute',left:'50%',top:'50%',transform:'translate(-50%, -50%)',maxWidth:'none',maxHeight:'none',display:'none'});
   picture.append(img);
  }
  stage.append(picture,subtitle,skip);dialog.append(stage);
  const compiled=compile(group);
  if(audioUrl)for(const kind of ['bgm','effect']){
   const pin=group[kind];
   if(!pin)continue;
   Promise.resolve().then(()=>audioUrl(kind,pin)).then(raw=>{
    if(life.aborted||stopped)return;
    const media=doc.createElement('audio');
    media.src=mediaUrl(doc,raw);media.loop=kind==='bgm'&&pin.loop===true;media.volume=0;
    tracks.push({kind,pin,media});
    return media.play();
   }).catch(error=>{if(!life.aborted&&!stopped)onAudioError?.(kind,error)});
  }
  let size={width:stage.clientWidth,height:stage.clientHeight};
  if(win.ResizeObserver){
   observer=new win.ResizeObserver(()=>{size={width:stage.clientWidth,height:stage.clientHeight}});
   observer.observe(stage);
  }
  skip.addEventListener('click',()=>{if(skipStart===null){skipStart=win.performance.now();skip.disabled=true}});
  const draw=(data,multiplier)=>{
   picture.style.opacity=String(data.opacity*multiplier);
   for(const img of images)img.style.display='none';
   for(const cut of data.cuts){
    const img=images[cut.index],x=size.width/img.naturalWidth,y=size.height/img.naturalHeight;
    const fit=Math.min(x,y),cover=Math.max(x,y);
    const ratio=(fit+(cover-fit)*cut.coverWeight)*cut.scale;
    Object.assign(img.style,{display:'block',width:img.naturalWidth*ratio+'px',height:img.naturalHeight*ratio+'px',opacity:String(cut.opacity)});
   }
   subtitle.replaceChildren(...data.subtitles.map(cue=>{
    const line=doc.createElement('div');line.textContent=cue.text;line.style.opacity=String(cue.opacity*multiplier);return line;
   }));
  };
  const tick=now=>{
   if(life.aborted)return;
   started??=now;
   const ms=now-started;
   const data=sample(group,compiled,ms);
   if(skipStart!==null)skipFrame??=data;
   const weight=skipStart===null?1:1-smooth((now-skipStart)/300);
   draw(skipFrame??data,weight);
   for(const {kind,pin,media} of tracks){
    if(kind==='bgm'){
     const enter=pin.fadeInMs?smooth(ms/pin.fadeInMs):1;
     const leave=pin.fadeOutMs?smooth((compiled.durationMs-ms)/pin.fadeOutMs):1;
     media.volume=clamp01(pin.gainPercent/100*Math.min(enter,leave)*weight);
    }else{
     const cycle=pin.cycleMs?(1-Math.cos(2*Math.PI*ms/pin.cycleMs))/2:0;
     media.volume=clamp01((pin.minGainPercent+cycle*(pin.maxGainPercent-pin.minGainPercent))/100*weight);
    }
   }
   onFrame?.({ms,opacity:data.opacity*weight});
   if(weight<=0||skipStart===null&&data.finished){
    skip.disabled=true;
    stopAudio();
    onFinish?.({skipped:skipStart!==null});
    return;
   }
   frame=win.requestAnimationFrame(tick);
  };
  frame=win.requestAnimationFrame(tick);
  return {dispose,durationMs:compiled.durationMs};
 }catch(error){
  if(life.aborted)return {dispose};
  dispose();
  throw error;
 }
}
