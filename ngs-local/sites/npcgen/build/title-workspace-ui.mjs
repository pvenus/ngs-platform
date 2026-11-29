import {mountCatalogRosterLayout,searchCatalogRoster} from './catalog-roster-edit.mjs';
import {titleDefaults,titleEntryFraming,titleFrameTicks,titlePath,titleType,titleGenerateSchema,titleUpdateRoot,officialTitleId,titleHash,validTitleMeta,validTitleGenerate,validTitlePublication} from './title-contract.mjs';
import {downloadTitlePackage,titleUrls} from './title-package.mjs';
import {compileCinematicTimeline} from './cinematic-timeline.mjs';
import {sha256Hex} from './browser-sha256.mjs';
import {isQueuedRequest} from './local-request-queue-browser.mjs';
const style=(node,css)=>{
 for(const declaration of css.split(';')){
  const colon=declaration.indexOf(':');if(colon!==-1)node.style.setProperty(declaration.slice(0,colon),declaration.slice(colon+1));
 }
};
const make=(tag,text,css)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(css)style(n,css);return n;};
const button=(label,fn)=>{const node=make('button',label);node.type='button';node.addEventListener('click',fn);return node;};
const query=(path,options={})=>path+'?'+new URLSearchParams({projectId:'binari',...options});
const cast=n=>Number(n.value);
const json=v=>JSON.stringify(v,null,2);
const phases={cover:'화면 꽉 채움 (원본 비율 유지)',contain:'전체 이미지 표시 (레터박스)'};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const ease=(t,seconds,curve)=>{const x=seconds===0?1:clamp(t/seconds,0,1);return curve==='smooth'?x*x*(3-2*x):x;};
const safeMotion=async(read,limit=6)=>{
 const options=[],seen=new Set();let cursor=null;
 for(let i=0;i<limit;i++){
  const body=await read(query('/api/audio-workspace',cursor?{cursor}:{}));
  if(!Array.isArray(body?.results))throw Error('음원 목록을 읽지 못했습니다.');
  for(const row of body.results){
   if(typeof row?.url!=='string'||!row.url.startsWith('/api/audio-workspace?'))continue;
   const q=new URLSearchParams(row.url.split('?')[1]),id=q.get('id'),sha256=q.get('sha256');
   if(titleHash(sha256)&&(officialTitleId(id)||/^audio\.import\.[a-f0-9]{64}$/u.test(id??''))&&!seen.has(id)){
    seen.add(id);options.push({id,sha256,title:row.title});
   }
  }
  if(!body.nextCursor||body.nextCursor===cursor)break;cursor=body.nextCursor;
 }
 return options;
};
function select(values,value=''){
 const input=make('select');
 for(const [key,label] of values){const o=make('option',label);o.value=key;input.append(o);}
 input.value=value;return input;
}
function field(container,name,input){
 const label=make('label',name,'display:grid;gap:4px;margin:8px 0');label.append(input);container.append(label);return input;
}
const toggle=(parent,label,value=true)=>{const input=make('input');input.type='checkbox';input.checked=value;return field(parent,label,input);};
const num=(parent,label,value,min,max,step='any')=>{
 const n=make('input');Object.assign(n,{type:'number',value,min,max,step,required:true});
 return field(parent,label,n);
};
const txt=(parent,label,value,maxLength=120,required=true)=>{
 const n=make('input');Object.assign(n,{value,maxLength,required});return field(parent,label,n);
};
function pinOption(rows,old,format=x=>x.title){
 const choices=new Map(rows.map(x=>[x.id,x]));
 if(old&&!choices.has(old.id))choices.set(old.id,{...old,title:'기존 리소스 · '+old.id.slice(-10)});
 const input=select([['','선택하지 않음'],...[...choices].map(([id,row])=>[id,format(row)])],old?.id??'');
 return {input,value:()=>input.value?{id:choices.get(input.value).id,sha256:choices.get(input.value).sha256}:null};
}
function group(parent,label,open=false){
 const area=make('details');area.open=open;area.append(make('summary',label));parent.append(area);return area;
}
function readTypography(parent,initial){
 const mode=field(parent,'표시 방식',select([['image','이미지'],['text','텍스트'],['overlay','이미지 + 텍스트']],initial.mode));
 const fontSize=num(parent,'글자 크기',initial.fontSize,1,200,1);
 const color=txt(parent,'글자 색상 (#RRGGBB 또는 #RRGGBBAA)',initial.color,9);
 const letterSpacing=num(parent,'자간',initial.letterSpacing,-20,50);
 const alignment=field(parent,'정렬',select([['left','왼쪽'],['center','중앙'],['right','오른쪽']],initial.alignment));
 return ()=>({mode:mode.value,fontSize:cast(fontSize),color:color.value.trim(),letterSpacing:cast(letterSpacing),alignment:alignment.value});
}
const speedCurves=[['linear','선형'],['smooth','부드럽게']];
const phaseFields=[
 ['opening','시작 연출',[['fadeSeconds','화면·음악 페이드인(초)',0,20],['hudRevealSeconds','로고·버튼 등장(초)',0,10],['fadeCurve','페이드인 속도'],['hudRevealCurve','등장 속도']]],
 ['closing','종료 연출',[['hudHideSeconds','로고·버튼 숨김(초)',0,10],['hudHideCurve','숨김 속도'],['fadeCurve','페이드아웃 속도'],['replayText','다시 보기 문구','text']]],
];
const layoutNames=['그룹 왼쪽 위치','그룹 위쪽 위치','로고 폭 비율','버튼 폭 비율','로고 최대 폭','텍스트 로고 높이','버튼 최소 폭','버튼 최대 폭','버튼 높이 비율',
 '버튼 간격','로고와 버튼 간격','왼쪽 여백','위쪽 여백','아래쪽 여백','등장 이동 거리','다시 보기 폭','다시 보기 높이','다시 보기 아래 위치'];
function optionsBlock(parent,content){
 const phases=Object.fromEntries(phaseFields.map(([key,label,rows])=>{
  const sec=group(parent,label);
  const fields=rows.map(([id,name,a,b])=>[id,a===undefined?field(sec,name,select(speedCurves,content[key][id])):a==='text'?
   txt(sec,name,content[key][id],50,false):num(sec,name,content[key][id],a,b),a]);
  return [key,()=>Object.fromEntries(fields.map(([id,input,a])=>[id,typeof a==='number'?cast(input):input.value.trim()]))];
 }));
 const section=group(parent,'배치와 크기 고급 설정');
 const scales=[1,1,1,1,4096,1024,4096,4096,5,512,512,512,512,512,512,2048,1024,1024];
 const coords=Object.keys(titleDefaults().layout).map((key,i)=>[key,num(section,layoutNames[i],content.layout[key],0,scales[i])]);
 return ()=>({...Object.fromEntries(Object.entries(phases).map(([k,fn])=>[k,fn()])),layout:Object.fromEntries(coords.map(([k,n])=>[k,cast(n)]))});
}
function artNode(asset,text,type,imgPath){
 const box=make('div',undefined,'position:absolute;overflow:hidden');
 const image=asset&&type.mode!=='text'?make('img',undefined,'position:absolute;width:100%;height:100%;object-fit:contain;inset:0'):null;
 const overlay=type.mode==='overlay'||!image?make('span',text,'display:flex;position:absolute;inset:0;align-items:center;overflow:hidden;white-space:nowrap;pointer-events:none'):null;
 if(image){image.src=imgPath(asset);image.alt='';box.append(image);}
 if(overlay){overlay.style.justifyContent={left:'start',center:'center',right:'end'}[type.alignment];overlay.style.color=type.color;overlay.style.letterSpacing=type.letterSpacing+'px';box.append(overlay);}
 return {box,image,text:overlay,type};
}
function stagePreview(host,content,sequence,signal){
 const launch=button('타이틀 미리보기 재생',()=>play()),end=make('p','Unity의 배경·페이드·버튼 설정을 확인할 수 있습니다.');
 const stage=make('div',undefined,'aspect-ratio:16/9;position:relative;overflow:hidden;background:#000;margin-top:10px');
 const background=make('img',undefined,'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);max-width:none;pointer-events:none');
 const overlay=make('div',undefined,'position:absolute;inset:0');
 const logo=artNode(content.logo,content.displayName,content.titleTypography,titleUrls.ui);
 const effects=[],playEffect=effect=>{if(effect){effect.currentTime=0;void effect.play().catch(()=>{});}};
 const buttons=content.buttons.map(row=>{
  const effect=row.sound?new Audio(titleUrls.effect(row.sound.asset)):null;
  if(effect){effect.preload='auto';effect.volume=row.sound.volume;effects.push(effect);}
  const a=artNode(row.asset,row.text,row.typography,titleUrls.ui);
  const control=button(a.image?'':row.text,()=>{if(row.action==='enter'&&phase==='loop'){playEffect(effect);entered=performance.now();
   if(titleEntryFraming(content.background,0,true).waiting)phase='framing';
   else {phase='fade';fadeAt=entered;}
  }else if(row.action==='quit'&&phase==='loop'){playEffect(effect);stop();}});
  control.setAttribute('aria-label',row.text);
  style(control,'position:absolute;inset:0;width:100%;height:100%;border:0;padding:0;color:transparent;'+(a.image?'background:transparent':'opacity:.2'));
  a.box.append(control);return {...a,control};
 });
 const audio=content.bgm?new Audio(titleUrls.audio(content.bgm.asset)):null;
 if(audio)audio.loop=content.bgm.loopMode==='loop';
 overlay.append(logo.box,...buttons.map(r=>r.box));stage.append(background,overlay);host.replaceChildren(launch,end,stage);
 const source=compileCinematicTimeline(sequence.playback,sequence.frameCount);
 const raw=Array.from({length:sequence.playback.durationFrames},(_,i)=>source(i).source);
 const full=titleFrameTicks(raw,sequence.frameCount,100),ticks=titleFrameTicks(raw,sequence.frameCount,content.background.framePercent);
 let limit=full.length-1;while(limit>0&&full[limit-1]===full[limit])limit--;
 const turn=limit>0?limit:full.length, loaded=new Map(), timing=content.background, layout=content.layout;
 let clock=0,start=0,entered=0,fadeAt=0,phase='end',previous=-1;
 const dims=(w,h,fit)=>{
  const k=(fit==='cover'?Math.max:Math.min)(w/sequence.width,h/sequence.height);
  const W=sequence.width*k,H=sequence.height*k;return {w:W,h:H,x:(w-W)/2,y:(h-H)/2};
 };
 const box=(n,x,y,w,h)=>{
  const {style}=n.box;style.left=x+'px';style.top=y+'px';style.width=w+'px';style.height=h+'px';
  if(n.text)n.text.style.fontSize=n.type.fontSize+'px';
 };
 const stop=()=>{cancelAnimationFrame(clock);phase='end';audio?.pause();launch.disabled=false;};
 function fetchImage(index){
  if(!loaded.has(index)){
   const img=new Image();img.src=titleUrls.frame(sequence.officialRequestId,index);loaded.set(index,img);
  }
  return loaded.get(index);
 }
 function paint(now){
  const elapsed=Math.max(0,(now-start)/1000),fromClick=Math.max(0,(now-entered)/1000);
  const afterEntry=phase==='framing'||phase==='fade';
  const framing=titleEntryFraming(timing,fromClick,afterEntry);
  if(phase==='framing'&&!framing.waiting){phase='fade';fadeAt=now;}
  const frameRatio=framing.ratio;
  const light=phase==='fade'?1-ease((now-fadeAt)/1000,timing.fadeSeconds,content.closing.fadeCurve):ease(elapsed,content.opening.fadeSeconds,content.opening.fadeCurve);
  const hud=afterEntry?1-ease(fromClick,content.closing.hudHideSeconds,content.closing.hudHideCurve):
   elapsed<content.opening.fadeSeconds?0:ease(elapsed-content.opening.fadeSeconds,content.opening.hudRevealSeconds,content.opening.hudRevealCurve);
  if(audio)audio.volume=clamp(light*content.bgm.volume,0,1);
  const ping=timing.loopMode==='pingpong',t=(elapsed*timing.loopSpeed*sequence.masterFps)%(ping?2*turn:ticks.length);
  const pos=Math.min(ticks.length-1,Math.floor(ping&&t>turn?2*turn-t:t+1e-6)),index=ticks[pos];
  const img=fetchImage(index);
  if(img.complete&&img.naturalWidth&&index!==previous){background.src=img.src;previous=index;}
  const w=stage.clientWidth,h=stage.clientHeight,a=dims(w,h,timing.fit),b=dims(w,h,timing.entryFit);
  const lerp=(x,y)=>x+(y-x)*frameRatio;
  background.style.width=lerp(a.w,b.w)+'px';background.style.height=lerp(a.h,b.h)+'px';background.style.opacity=String(light);
  const authored=(fit,d)=>fit==='cover'?{x:0,y:0,w,h}:d;
  const A=authored(timing.fit,a),B=authored(timing.entryFit,b);
  const x0=lerp(A.x,B.x),y0=lerp(A.y,B.y),sw=lerp(A.w,B.w),sh=lerp(A.h,B.h);
  const logoW=Math.min(sw*layout.logoWidthRatio,layout.maxLogoWidth);
  const logoH=logo.image?.naturalWidth?logoW*logo.image.naturalHeight/logo.image.naturalWidth:layout.fallbackLogoHeight;
  const bw=clamp(sw*layout.buttonWidthRatio,layout.minButtonWidth,layout.maxButtonWidth),bh=bw*layout.buttonHeightRatio;
  const top=Math.min(layout.topSafePadding,sh*.25),bottom=Math.min(layout.bottomSafePadding,sh*.25),left=Math.min(layout.leftSafePadding,sw*.25);
  const stack=logoH+layout.logoSpacing+buttons.length*(bh+layout.buttonSpacing)+layout.revealRisePixels;
  const ratio=Math.min(1,(sw-left)/Math.max(1,logoW,bw),(sh-top-bottom)/Math.max(1,stack));
  const x=clamp(x0+sw*layout.leftRatio,x0+left,x0+sw-Math.max(logoW,bw)*ratio);
  let y=clamp(y0+sh*layout.topRatio,y0+top,y0+sh-bottom-stack*ratio)+(!afterEntry?layout.revealRisePixels*ratio*(1-hud):0);
  box(logo,x,y,logoW*ratio,logoH*ratio);y+=(logoH+layout.logoSpacing)*ratio;
  for(const row of buttons){
   const W=bw*ratio,H=bh*ratio;
   box(row,x,y,W,H);row.control.disabled=hud<1||afterEntry;
   const image=row.image;
   if(image?.naturalWidth&&image?.naturalHeight){
    const k=Math.min(W/image.naturalWidth,H/image.naturalHeight),iw=k*image.naturalWidth,ih=k*image.naturalHeight;
    row.control.style.left=(W-iw)/2+'px';row.control.style.top=(H-ih)/2+'px';row.control.style.width=iw+'px';row.control.style.height=ih+'px';
   }
   y+=(bh+layout.buttonSpacing)*ratio;
  }
  overlay.style.opacity=String(hud*light);
  if(phase==='fade'&&light<=0){stop();end.textContent='미리보기 종료';}
  else if(!signal.aborted)clock=requestAnimationFrame(paint);
 }
 function play(){
  start=performance.now();phase='loop';launch.disabled=true;end.textContent='로고와 버튼이 나타나면 들어가기를 눌러 전환을 확인하세요.';
  if(audio){audio.currentTime=0;audio.volume=0;void audio.play().catch(()=>{});}
  clock=requestAnimationFrame(paint);
 }
 const initial=fetchImage(0);background.src=initial.src;background.style.width='100%';
 logo.box.style.visibility='hidden';buttons.forEach(r=>{r.box.style.visibility='hidden';});
 launch.addEventListener('click',()=>{logo.box.style.visibility='';buttons.forEach(r=>{r.box.style.visibility='';});},{once:true});
 signal.addEventListener('abort',()=>{stop();for(const effect of effects)effect.pause();},{once:true});
}
async function readBytes(url,max,signal){
 const response=await fetch(url,{cache:'no-store',signal,credentials:'same-origin',redirect:'error'});
 if(!response.ok||!response.body)throw Error('게시 리소스를 읽지 못했습니다.');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;
   size+=value.length;if(size>max)throw Error('리소스 용량 한도를 초과했습니다.');chunks.push(value);}
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const output=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){output.set(chunk,offset);offset+=chunk.length;}
 return output;
}
async function options(request,initial){
 const [art,cinema,audio,effects]=await Promise.all([
  request(query('/api/ui-workspace')).catch(()=>({assets:[]})),
  request(query('/api/cinematic-workspace',{grouped:'2'})),
  safeMotion(request).catch(()=>[]),
  request(query('/api/audio-workspace',{kind:'effect'})).catch(()=>({results:[]})),
 ]);
 const sequences=[];
 for(const scene of cinema.scenes??[])for(const item of scene.sequences??[]){
  const id=typeof item==='string'?item:item?.id??item?.sequenceId;
  if(officialTitleId(id))sequences.push({id,title:scene.animationTitles?.[id]||(typeof item==='object'&&item?.title)||[scene.title,id.slice(-10)].filter(Boolean).join(' · ')});
 }
 if(initial?.background.sequence&&!sequences.some(x=>x.id===initial.background.sequence.id))
  sequences.unshift({id:initial.background.sequence.id,title:'기존 루프 · '+initial.background.sequence.id.slice(-10)});
 return {assets:art.assets??[],sequences,audio,effects:(effects?.results??[]).filter(x=>officialTitleId(x?.id)&&titleHash(x?.sha256)&&typeof x.title==='string')};
}
function formFor({detail,existing,resources,request,submit,signal}){
 const initial=existing?structuredClone(existing.content):titleDefaults();
 const form=make('form'),status=make('p');status.setAttribute('role','status');
 const title=txt(form,'타이틀 이름',initial.displayName,80);
 const intent=existing?null:field(form,'제작 의도',make('textarea'));
 if(intent)Object.assign(intent,{required:true,maxLength:1200,rows:3,placeholder:'이 타이틀을 어떤 목적으로 쓰나요?'});
 const media=group(form,'배경 루프와 로고',true);
 const sequence=field(media,'게시된 시네마틱 PNG 루프',select([['','루프 선택'],...resources.sequences.map(s=>[s.id,s.title])],initial.background.sequence?.id??''));
 sequence.required=true;
 const logo=pinOption(resources.assets.filter(x=>x.kind==='logo'),initial.logo);field(media,'로고 PNG',logo.input);
 const typ=readTypography(group(media,'로고 텍스트 스타일'),initial.titleTypography);
 const b=initial.background;
 const framePercent=num(media,'루프 프레임 사용률 (%) · 0은 첫 장 고정',b.framePercent,0,100,1);
 const loopMode=field(media,'반복 방식',select([['loop','일반 반복'],['pingpong','왕복']],b.loopMode));
 const playback=group(media,'프레이밍과 재생 속도');
 const fit=field(playback,'시작 화면 맞춤',select(Object.entries(phases),b.fit));
 const entryFit=field(playback,'들어가기 후 화면 맞춤',select(Object.entries(phases),b.entryFit));
 const entryFitSeconds=num(playback,'화면 맞춤 전환(초) · 0은 즉시',b.entryFitSeconds,0,20);
 const entryFitCurve=field(playback,'화면 맞춤 곡선',select(speedCurves,b.entryFitCurve));
 const loopSpeed=num(playback,'루프 재생 속도',b.loopSpeed,.05,8);
 const fadeSeconds=num(playback,'화면·음악 페이드아웃(초)',b.fadeSeconds,0,20);
 const music=group(form,'배경 음악',true);
 const bgm=pinOption(resources.audio,initial.bgm?.asset);field(music,'BGM',bgm.input);
 const volume=num(music,'배경 음악 볼륨',initial.bgm?.volume??.77,0,1);
 const audioMode=field(music,'재생 방식',select([['loop','반복'],['once','한 번']],initial.bgm?.loopMode??'loop'));
 const menu=group(form,'버튼',true),enter=initial.buttons[0],quit=initial.buttons[1]??titleDefaults().buttons[1];
 const quitOn=toggle(menu,'끄기 버튼 포함',!!initial.buttons[1]);
 const buttonFields=[enter,quit].map((data,i)=>{
  const sec=group(menu,i?'끄기 버튼':'들어가기 버튼');
  const label=txt(sec,'버튼 문구',data.text,50);
  const art=pinOption(resources.assets.filter(x=>x.kind==='button'),data.asset);field(sec,'버튼 PNG',art.input);
  const sound=pinOption(resources.effects,data.sound?.asset);field(sec,'클릭 효과음',sound.input);
  const soundVolume=num(sec,'클릭 효과음 볼륨',data.sound?.volume??.6,0,1);
  const style=readTypography(group(sec,'버튼 텍스트 스타일'),data.typography);
  const toggleQuit=()=>{if(i){sec.hidden=!quitOn.checked;for(const input of sec.querySelectorAll('input,select'))input.disabled=!quitOn.checked;}};
  quitOn.addEventListener('change',toggleQuit);toggleQuit();
  art.input.addEventListener('change',()=>{if(art.input.value&&sec.querySelector('details select')?.value==='text')sec.querySelector('details select').value='image';});
  return ()=>({action:data.action,text:label.value.trim(),asset:art.value(),typography:style(),...(sound.value()?{sound:{asset:sound.value(),volume:cast(soundVolume)}}:{})});
 });
 const advanced=optionsBlock(form,initial);
 logo.input.addEventListener('change',()=>{if(logo.input.value&&media.querySelector('details select')?.value==='text')media.querySelector('details select').value='image';});
 const send=make('button',existing?'정식 수정 요청':'정식 생성 요청');send.type='submit';
 const cancel=button('취소',()=>detail.querySelector('dialog')?.close());
 form.append(status,send,cancel);
 const dialog=make('dialog',undefined,'max-width:720px;width:min(90vw,720px);max-height:85vh');
 dialog.append(make('h3',existing?'타이틀 메타 수정':'타이틀 메타 제작'),form);detail.append(dialog);
 const cleanup=()=>dialog.remove();dialog.addEventListener('close',cleanup,{once:true});signal.addEventListener('abort',cleanup,{once:true});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(send.disabled)return;
  send.disabled=cancel.disabled=true;
  try{
   status.textContent='정식 요청을 준비하는 중…';
   const snap=await request(titleUrls.sequence(sequence.value));
   if(snap.sequence?.officialRequestId!==sequence.value||!titleHash(snap.sha256))throw Error('루프의 게시 파일을 확인하세요.');
   if(existing?.content.background.sequence.id===sequence.value&&existing.content.background.sequence.sha256!==snap.sha256)
    throw Error('루프 원본 버전이 바뀌었습니다. 다른 게시 루프를 선택하세요.');
   const content={schemaVersion:initial.schemaVersion,displayName:title.value.trim(),logo:logo.value(),
    background:{sequence:{id:sequence.value,sha256:snap.sha256},fit:fit.value,entryFit:entryFit.value,entryFitSeconds:cast(entryFitSeconds),
     entryFitCurve:entryFitCurve.value,loopMode:loopMode.value,framePercent:cast(framePercent),loopSpeed:cast(loopSpeed),fadeSeconds:cast(fadeSeconds)},
    bgm:bgm.value()?{asset:bgm.value(),volume:cast(volume),loopMode:audioMode.value}:null,
    buttons:buttonFields.slice(0,quitOn.checked?2:1).map(fn=>fn()),titleTypography:typ(),...advanced()};
   const payload=existing?{schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:titleUpdateRoot,path:existing.id,kind:'metadata'},
    expected:{revision:existing.revision,officialRequestId:existing.officialRequestId},content}:
    {schemaVersion:titleGenerateSchema,projectId:'binari',title:content.displayName,intent:intent.value.trim(),content};
   if(!validTitleMeta(content)||!existing&&!validTitleGenerate(payload))throw Error('메타 입력 범위와 리소스 선택을 확인하세요.');
   const hash=await sha256Hex(new TextEncoder().encode(JSON.stringify(payload)));
   const response=await submit({requestType:existing?'file.update':titleType,idempotencyKey:'title:'+hash,payload});
   const result=await response.json().catch(()=>null);
   if(!isQueuedRequest(response,result))throw Error(response.status===409?'이미 수정된 타이틀입니다. 목록을 새로고침하세요.':'정식 요청을 접수하지 못했습니다.');
   dialog.close();
   detail.querySelector('[data-title-status]').textContent='정식 요청을 접수했습니다. 게시 후 목록에서 확인할 수 있어요.';
  }catch(err){status.textContent=err?.message??'정식 요청에 실패했습니다.';}
  finally{send.disabled=cancel.disabled=false;}
 });
 dialog.showModal();title.focus();
}
export async function mountTitleWorkspace({items,detail,tools,request,submit,deleteItem,projectId,item,navigate,signal}){
 if(projectId!=='binari')throw Error('TITLE_PROJECT_NOT_SUPPORTED');
 const readTitles=async()=>(await request(query(titlePath)))?.titles??[];
 let titles=await readTitles();if(signal.aborted)return;
 const status=make('p');status.dataset.titleStatus='';status.setAttribute('role','status');
 let activeDetail;
 signal.addEventListener('abort',()=>activeDetail?.abort(),{once:true});
 async function create(existing){
  try{status.textContent='게시 리소스를 읽는 중…';const resources=await options(request,existing?.content);
   if(signal.aborted)return;status.textContent='';formFor({detail,existing,resources,request,submit,signal});}
  catch{status.textContent='게시 리소스를 읽지 못했습니다.';}
 }
 const layout=mountCatalogRosterLayout({items,tools,signal,searchLabel:'타이틀 검색',deleteItem,canDelete:row=>Boolean(row.expected),createLabel:'타이틀 제작',
  create:submit?()=>button('',()=>create(null)):undefined,onChange:render,
  refresh:async()=>{
   try{const refreshed=await readTitles();if(signal.aborted)return;titles=refreshed;render();await renderDetail();if(!signal.aborted)status.textContent='';}
   catch{if(!signal.aborted)status.textContent='타이틀 목록과 상세를 갱신하지 못했습니다.';}
  }});
 function render(){
  const matching=searchCatalogRoster(titles,layout.query,['displayName'],{predicate:t=>officialTitleId(t.id)});
  const rows=layout.page(matching,item);
  layout.replace(rows.map(row=>layout.row({id:row.id,title:row.displayName+' · v'+row.revision,expected:row.deleteExpected,href:navigate({item:row.id}),current:item===row.id}).entry)
   .concat(rows.length?[]:[make('li','게시된 타이틀이 없습니다.')]));
 }
 async function renderDetail(){
  if(!officialTitleId(item)||!titles.some(row=>row.id===item)){
   activeDetail?.abort();
   detail.replaceChildren(make('p','게시된 PNG 루프, UI, 음원을 조합해 Unity에서 쓸 타이틀을 만듭니다.'),status);
   return;
  }
  const row=(await request(query(titlePath,{id:item})))?.title;
  if(signal.aborted)return;
  if(!validTitlePublication(row,item))throw Error('TITLE_RESULT_NOT_PUBLISHED');
  activeDetail?.abort();activeDetail=new AbortController();
  const viewSignal=activeDetail.signal;
  const preview=make('section'),raw=group(make('div'),'게시된 타이틀 메타');raw.append(make('pre',json(row.content)));
  const exportButton=button('Unity 타이틀 패키지 받기',async()=>{
   exportButton.disabled=true;
   try{
    const {name,blob}=await downloadTitlePackage(row,{request,read:(u,m)=>readBytes(u,m,viewSignal),signal:viewSignal,
     progress:(done,total)=>status.textContent='게시 리소스 검증 '+done+'/'+total});
    const url=URL.createObjectURL(blob),link=make('a');link.href=url;link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent='Unity에서 Tools → NGS → 타이틀 패키지 가져오기를 선택하세요.';
   }catch{if(!viewSignal.aborted)status.textContent='게시 버전의 리소스를 읽거나 검증하지 못했습니다.';}
   finally{exportButton.disabled=false;}
  });
  detail.replaceChildren(make('h3',row.content.displayName),make('p','게시된 메타 · v'+row.revision),exportButton,
   ...(submit?[button('메타 수정',()=>create(row))]:[]),status,preview,raw);
  try{
   const snap=await request(titleUrls.sequence(row.content.background.sequence.id));
   if(snap.sha256!==row.content.background.sequence.sha256)throw Error('TITLE_RESOURCE_VERSION_CHANGED');
   if(!viewSignal.aborted)stagePreview(preview,row.content,snap.sequence,viewSignal);
  }catch{if(!viewSignal.aborted)preview.append(make('p','게시된 루프를 미리볼 수 없습니다.'));}
 }
 render();await renderDetail();
}
