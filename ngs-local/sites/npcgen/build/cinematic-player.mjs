import {isShortBackgroundLoop} from './cinematic-timeline.mjs';
import {loadDecodedFrames,presentDecodedFrame} from './animation-frame-player.mjs';
import {MASTER_FPS,backgroundLoopFrame,validCinematicPlayback,compileCinematicTimeline,cinematicSpeedAt,cinematicStageRect} from './cinematic-timeline.mjs';

export function layoutTimelineControls(parent,initial,onValid,{signal,onSaveRequest,allowDownload=true,fps=MASTER_FPS}={}){
 const d=parent.ownerDocument,make=(tag,text)=>{const n=d.createElement(tag);if(text)n.textContent=text;return n;};
 const group=make('section'),legend=make('h4','시네마틱 카메라·프레임 곡선');
 const duration=make('input');duration.type='number';duration.step='any';duration.min=String(1/fps);duration.max='60';duration.value=String(initial.durationFrames/fps);
 const speeds=make('textarea');speeds.rows=4;speeds.value=initial.speedCurve.map(p=>[p.frame/fps,p.rate].join(', ')).join('\n');
 const cameras=make('textarea');cameras.rows=4;cameras.value=initial.cameraCurve.map(p=>[p.frame/fps,p.zoom,p.x,p.y].join(', ')).join('\n');
 const label=(s,input)=>{const l=make('label',s);l.className='prop-form-field';l.append(input);return l;};
 const note=make('p','입력한 시점의 배속을 기준으로 그 사이를 부드럽게 가감속해요. 같은 배속을 두 시점에 적으면 그 구간은 일정하고, 둘 다 0이면 멈춰요.');
 const hint=make('p','');hint.setAttribute('role','status');
 const svgns='http://www.w3.org/2000/svg',svg=d.createElementNS(svgns,'svg');
 svg.setAttribute('viewBox','0 0 360 96');svg.setAttribute('role','img');svg.setAttribute('aria-label','시간별 재생 속도와 줌 곡선');
 svg.style.display='block';svg.style.width='min(100%, 420px)';svg.style.height='auto';
 const info=make('small','파랑: 배속 · 주황: 줌');
 const save=make('button','재생 메타 JSON 다운로드');save.type='button';save.className='prop-control';
 const upload=make('input');upload.type='file';upload.accept='.json,application/json';
 const publish=make('button','메타 수정 요청');publish.type='button';publish.className='prop-control prop-primary-control';publish.hidden=typeof onSaveRequest!=='function';
 let sending=false,sent=false,valid=true;
 const frameSec=raw=>Math.round(Number(raw)*fps);
 let current=structuredClone(initial);

 function plot(t){
  svg.replaceChildren();
  const line=(points,max,color)=>{
   const p=d.createElementNS(svgns,'polyline');
   p.setAttribute('points',points.map(x=>`${10+x.frame/t.durationFrames*340},${84-x.value/max*68}`).join(' '));
   p.setAttribute('fill','none');p.setAttribute('stroke',color);p.setAttribute('stroke-width','2');
   svg.append(p);
  };
  const speedPoints=t.speedCurve.flatMap(({frame},i)=>{
   const end=t.speedCurve[i+1]?.frame??t.durationFrames;
   return Array.from({length:12},(_,n)=>frame+(end-frame)*n/12);
  });
  speedPoints.push(t.durationFrames);
  line(speedPoints.map(frame=>({frame,value:cinematicSpeedAt(t.speedCurve,frame)})),4,'#5ac9ff');
  // The camera curve is smoothly interpolated at runtime. Plot the same samples.
  const sample=compileCinematicTimeline(t,45);
  const cameraPoints=Array.from({length:49},(_,i)=>({frame:i*t.durationFrames/48,value:sample(i*t.durationFrames/48).zoom-1}));
  line(cameraPoints,2,'#ffa34f');
 }
 const num=s=>{if(!s.trim())return NaN;return Number(s);};
 function readKeys(v,arity){
  return v.trim().split(/\r?\n/).map(row=>{
   const vals=row.split(',').map(num);
   if(vals.length!==arity||!vals.every(Number.isFinite))throw Error('INVALID_KEY');
   return vals;
  });
 }
 function evaluate(){
  let next;
  try{
   next={durationFrames:frameSec(duration.value),
    speedCurve:readKeys(speeds.value,2).map(([sec,rate])=>({frame:frameSec(sec),rate})),
    cameraCurve:readKeys(cameras.value,4).map(([sec,zoom,x,y])=>({frame:frameSec(sec),zoom,x,y}))};
  }catch{}
  if(!validCinematicPlayback(next)){
   valid=false;save.disabled=true;publish.disabled=true;hint.textContent='0초 키가 필요해요. 시간은 중복 없이 오름차순, 배속 0–4, 줌 1–3배, 중심 0–1로 입력해 주세요.';
   onValid(null);return;
  }
  current=next;valid=true;save.disabled=false;publish.disabled=sending||sent;hint.textContent=(next.durationFrames/fps).toFixed(3)+'초 · '+fps+'fps';
  plot(next);onValid(next);
 }
 for(const el of [duration,speeds,cameras])el.addEventListener('input',evaluate,{signal});
 save.addEventListener('click',()=>{
  const href=URL.createObjectURL(new Blob([JSON.stringify({schemaVersion:'ngs.cinematic-playback.v1',masterFps:fps,playback:current},null,2)],{type:'application/json'}));
  const a=make('a');a.href=href;a.download='cinematic-playback.json';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
 },{signal});
 upload.addEventListener('change',async()=>{
  const f=upload.files?.[0];upload.value='';
  if(!f)return;
  try{
   if(f.size<2||f.size>64*1024)throw Error('INVALID_JSON');
   const raw=JSON.parse(await f.text());
   if(signal?.aborted)return;
   const next=raw?.schemaVersion==='ngs.cinematic-playback.v1'&&raw.masterFps===fps?raw.playback:raw;
   if(!validCinematicPlayback(next))throw Error('INVALID_JSON');
   duration.value=String(next.durationFrames/fps);
   speeds.value=next.speedCurve.map(p=>[p.frame/fps,p.rate].join(', ')).join('\n');
   cameras.value=next.cameraCurve.map(p=>[p.frame/fps,p.zoom,p.x,p.y].join(', ')).join('\n');
   evaluate();hint.textContent+=' · 파일을 읽었어요. 아직 저장하지 않았어요.';
  }catch{if(!signal?.aborted)hint.textContent='재생 메타 JSON을 읽을 수 없어요.';}
 },{signal});
 publish.addEventListener('click',async()=>{
  if(!valid||sending||sent)return;
  sending=true;publish.disabled=true;
  try{
   await onSaveRequest(structuredClone(current));
   if(signal?.aborted)return;sent=true;hint.textContent='정식 메타 수정 요청을 접수했어요. 반영 뒤 화면을 새로고침해 주세요.';
  }catch(err){
   if(!signal?.aborted)hint.textContent=err?.message==='CINEMATIC_PLAYBACK_REVISION_CONFLICT'
    ?'다른 수정이 먼저 반영됐어요. 화면을 새로고침해 주세요.':'메타 수정 요청 접수를 확인하지 못했어요.';
  }finally{sending=false;publish.disabled=!valid||sent;}
 },{signal});
 group.append(legend,note,label('컷 길이(초)',duration),label('속도 곡선: 초, 배속',speeds),
  label('카메라 곡선: 초, 줌, 중심 X, 중심 Y',cameras),svg,info,hint);
 if(allowDownload)group.append(save);
 group.append(label('직접 편집한 메타 JSON 가져오기',upload),publish);
 parent.append(group);evaluate();
}

export async function mountCinematicPlayer(parent,{manifest,frameUrl,signal,edit=true,onSaveRequest,autoplay=false,externalClock=false,inspectFrames=false,loop=false,readFrames,transparent=false,artLabel,frameDurationsMs}){
 const d=parent.ownerDocument,make=(tag,text)=>{const e=d.createElement(tag);if(text)e.textContent=text;return e;};
 const fps=manifest.masterFps??MASTER_FPS;
 const timeline=frameDurationsMs?.reduce((a,ms)=>(a.push(a.at(-1)+ms),a),[0]);
 const stage=make('canvas');stage.width=manifest.width;stage.height=manifest.height;
 stage.style.maxWidth='100%';stage.style.display='block';stage.setAttribute('aria-label',artLabel??'시네마틱 전용 카메라 화면');
 const canvas=stage.getContext('2d',{alpha:transparent});
 const transport=make('div');transport.className='cinematic-player-transport';
 const native=make('input');native.type='range';native.min='1';native.max=String(manifest.frameCount);native.step='1';native.value='1';native.disabled=true;
 native.setAttribute('aria-label','PNG 원본 프레임');
 const prev=make('button','이전 프레임'),nextFrame=make('button','다음 프레임');
 for(const button of [prev,nextFrame]){button.type='button';button.className='prop-control';button.disabled=true;}
 const toggle=make('button','재생'),range=make('input'),status=make('p','시네마틱 PNG 프레임을 읽고 있어요.');
 toggle.type='button';toggle.className='prop-control';toggle.disabled=true;
 range.type='range';range.min='0';range.max=String(manifest.playback.durationFrames-1);range.step='1';range.value='0';range.disabled=true;range.setAttribute('aria-label','시네마틱 시간');
 status.setAttribute('role','status');parent.append(stage);
 if(!externalClock){
  transport.append(toggle,range);
  if(inspectFrames){
   const scrub=make('label','PNG 원본 프레임');scrub.append(native);
   const frameControls=make('div');frameControls.className='cinematic-player-transport background-frame-controls';
   frameControls.append(prev,scrub,nextFrame);
   parent.append(transport,frameControls);
  }else parent.append(toggle,range);
 }
 parent.append(status);
 let playback=manifest.playback,evaluate=compileCinematicTimeline(playback,manifest.frameCount);
 let tick=0,base=0,started=null,handle=null,frames,sourceIndex=0,showingNative=false;
 function disable(){if(handle!==null)cancelAnimationFrame(handle);handle=null;started=null;toggle.textContent='재생';}
 function setSourceIndex(index){
  sourceIndex=index;
  if(!inspectFrames)return;
  native.value=String(index+1);prev.disabled=index===0;nextFrame.disabled=index===manifest.frameCount-1;
 }
 function paintNative(index){
  if(!frames||index<0||index>=manifest.frameCount)return;
  disable();showingNative=true;setSourceIndex(index);
  presentDecodedFrame(canvas,frames[index],0,0);
  status.textContent='PNG 원본 프레임 '+(index+1)+' / '+manifest.frameCount;
 }
 function paint(masterFrame){
  const frame=Math.min(masterFrame,playback.durationFrames-1);
  const camera=timeline?{source:frame,zoom:1,x:.5,y:.5}:loop?{source:isShortBackgroundLoop(playback)?frame:backgroundLoopFrame(frame,manifest.frameCount),zoom:1,x:.5,y:.5}:evaluate(frame);const source=frames[camera.source];
  showingNative=false;setSourceIndex(camera.source);
  const r=cinematicStageRect(stage.width,stage.height,manifest.width,manifest.height,camera);
  presentDecodedFrame(canvas,source,r.left,r.top,r.width,r.height);
  range.value=String(frame);
  status.textContent=(timeline?timeline[frame]/1000:frame/fps).toFixed(2)+'초 / '+(timeline?timeline.at(-1)/1000:playback.durationFrames/fps).toFixed(2)+'초';
 }
 function advance(now){
  if(signal.aborted)return disable();
  if(started===null)started=now;
  const raw=base+Math.floor((now-started)*fps/1000);
  const elapsed=timeline?(timeline[base]+now-started)%timeline.at(-1):0;
  const next=timeline?Math.max(0,timeline.findLastIndex(t=>t<=elapsed)):loop?raw%playback.durationFrames:raw;
  if(next!==tick){tick=Math.min(next,playback.durationFrames-1);paint(tick);}
  if(next>=playback.durationFrames){disable();return;}
  handle=requestAnimationFrame(advance);
 }
 function start(){
  if(handle!==null)return;
  if(!loop&&tick>=playback.durationFrames-1){tick=0;paint(tick);}
  if(showingNative)paint(tick);
  base=tick;toggle.textContent='일시 정지';handle=requestAnimationFrame(advance);
 }
 toggle.addEventListener('click',()=>handle===null?start():disable(),{signal});
 range.addEventListener('input',()=>{disable();tick=Number(range.value);paint(tick);},{signal});
 if(inspectFrames){
  native.addEventListener('input',()=>paintNative(Number(native.value)-1),{signal});
  prev.addEventListener('click',()=>paintNative(sourceIndex-1),{signal});
  nextFrame.addEventListener('click',()=>paintNative(sourceIndex+1),{signal});
 }
 signal.addEventListener('abort',disable,{once:true});
 try{
  frames=readFrames?await readFrames():await loadDecodedFrames(manifest.frames.map(frame=>frameUrl(frame.index)),{signal});
  if(frames.length!==manifest.frameCount)throw Error('NGS_FRAME_COUNT');
  signal.throwIfAborted();
 }catch(error){if(!signal.aborted)status.textContent='PNG 프레임을 읽지 못했어요.';throw error;}
 toggle.disabled=false;range.disabled=false;native.disabled=false;paint(0);
 if(externalClock){status.hidden=true;return paint;}
 if(autoplay)start();
 if(edit)layoutTimelineControls(parent,playback,value=>{
  if(!value)return;
  disable();playback=value;evaluate=compileCinematicTimeline(playback,manifest.frameCount);
  range.max=String(playback.durationFrames-1);tick=Math.min(tick,playback.durationFrames-1);paint(tick);
 },{signal,fps,onSaveRequest});
}

/** A native-frame loop with a dimension-preserving, keyboard-accessible inspector. */
export async function mountNativeCinematicPreview(parent,{manifest,frameUrl,signal,decorateInspector}){
 const d=parent.ownerDocument,make=(tag,cls,text)=>{const n=d.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
 const trigger=make('button','cinematic-preview-trigger');trigger.type='button';trigger.disabled=true;
 trigger.setAttribute('aria-label','원본 크기 애니메이션 보기');trigger.setAttribute('aria-haspopup','dialog');
 const canvas=()=>{const c=make('canvas');c.width=manifest.width;c.height=manifest.height;return c;};
 const preview=canvas();trigger.append(preview);parent.append(trigger);
 const frames=await loadDecodedFrames(manifest.frames.map(f=>frameUrl(f.index)),{signal});
 signal.throwIfAborted();
 const main=preview.getContext('2d',{alpha:false});
 let index=0,phase=0,handle=null,anchor=null,base=0,inspector=null,pingPong=false;
 function paint(){
  if(inspector){
   presentDecodedFrame(inspector.ctx,frames[index],0,0);inspector.count.textContent=(index+1)+' / '+frames.length;
   inspector.range.value=String(index+1);
  }else presentDecodedFrame(main,frames[index],0,0);
 }
 function stop(){
  if(handle!==null)cancelAnimationFrame(handle);
  handle=null;anchor=null;
 }
 function tick(now){
  if(signal.aborted)return stop();
  if(anchor===null)anchor=now;
  const span=pingPong?Math.max(1,2*frames.length-2):frames.length;
  phase=(base+Math.floor((now-anchor)*manifest.masterFps/1000))%span;
  const next=pingPong?backgroundLoopFrame(phase,frames.length,1):phase;
  if(next!==index){index=next;paint();}
  handle=requestAnimationFrame(tick);
 }
 function play(){if(handle===null){anchor=null;base=phase;handle=requestAnimationFrame(tick);}}
 function toggleIcon(button,playing){
  const label=playing?'일시 정지':'재생',ns='http://www.w3.org/2000/svg';
  const svg=d.createElementNS(ns,'svg'),path=d.createElementNS(ns,'path');
  svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('width','17');svg.setAttribute('height','17');svg.setAttribute('fill','currentColor');
  path.setAttribute('d',playing?'M7 5h4v14H7zM13 5h4v14h-4z':'M8 5v14l11-7z');
  svg.append(path);button.replaceChildren(svg);button.setAttribute('aria-label',label);button.title=label;
 }
 function open(){
  if(inspector||signal.aborted)return;
  const dialog=make('dialog','prop-workspace-dialog cinematic-frame-dialog');
  dialog.setAttribute('aria-label','원본 크기 애니메이션');
  const count=make('p','cinematic-frame-count');
  count.setAttribute('aria-label','재생 프레임 / 전체 프레임');
  const viewport=make('div','cinematic-frame-viewport'),frame=canvas();
  viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','원본 크기 프레임');
  viewport.append(frame);
  const controls=make('div','cinematic-frame-controls');
  const toggle=make('button','prop-control category-roster-icon');toggle.type='button';
  const range=make('input','cinematic-frame-progress');range.type='range';range.min='1';range.max=String(frames.length);range.step='1';
  range.setAttribute('aria-label','재생 프레임');
  const close=make('button','prop-control category-roster-icon cinematic-frame-close','×');close.type='button';close.setAttribute('aria-label','닫기');
  dialog.append(count,viewport,controls,close);controls.append(toggle,range);
  const focusOverride=decorateInspector?.(dialog,trigger);parent.append(dialog);
  inspector={dialog,count,range,ctx:frame.getContext('2d',{alpha:false})};
  toggleIcon(toggle,true);paint();
  toggle.addEventListener('click',()=>{
   if(handle===null)play();else stop();
   toggleIcon(toggle,handle!==null);
  },{signal});
  range.addEventListener('input',()=>{stop();phase=index=Number(range.value)-1;paint();toggleIcon(toggle,false);},{signal});
  close.addEventListener('click',()=>dialog.close(),{signal});
  dialog.addEventListener('close',()=>{
   dialog.remove();inspector=null;
   if(!signal.aborted){paint();play();if(!focusOverride?.())trigger.focus();}
  },{once:true});
  dialog.showModal();
 }
 trigger.addEventListener('click',open,{signal});
 signal.addEventListener('abort',()=>{stop();inspector?.dialog.close();},{once:true});
 trigger.disabled=false;paint();play();
 return {setPingPong(value){
  const on=value===true;if(on===pingPong||signal.aborted)return;
  const running=handle!==null;stop();pingPong=on;phase=index;
  if(running)play();
 }};
}
