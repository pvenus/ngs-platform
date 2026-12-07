import {detailDepthGroup,detailEightResultGroup,isSplitSixSource,fixedLayerRoles,groundPropPublishedSpec,groundPropSlots,hasOrderedLayerMembers,splitSpec,sharedFarLayers,freshFinalLayers,finalLayerLabel} from './background-layer-request-contract.mjs';
// Full QHD composition; native far plates carry their own source dimensions and layout.
export function paintedLayerComparison(set){
 const width=2560,height=1440, split=set?.previewAssets?[freshFinalLayers,sharedFarLayers].find(spec=>hasOrderedLayerMembers(set.layers,spec)):splitSpec(set?.depthGroup);
 const roles=groundPropPublishedSpec(set)??split?.filter(l=>!Object.hasOwn(set.skippedLayers??{},l.id))??fixedLayerRoles.map(role=>({id:role,role}));
 if(set?.decomposition||!split&&set?.depthGroup||set?.aspectRatio||set?.assets?.length!==roles.length+1||
    set.assets[0]?.role!=='original'||!hasOrderedLayerMembers(set.layers,roles)||
    !hasOrderedLayerMembers(set.assets.slice(1),roles))return null;
 const depths={far:0,middle:.5,near:1};
 return {width,height,parts:roles.map(({id,role,label,source,band,depth},i)=>({id,band:band??source??role,...(label?{label:set.previewAssets?(finalLayerLabel(id)??label):label}:{}),
  meaning:set.layers[i].direction,depth:depth??depths[source??role],x:0,y:0,width,height,
  ...(set.assets[i+1].placement?{width:set.assets[i+1].width,height:set.assets[i+1].height,placement:set.assets[i+1].placement}:{})}))};
}
export function containedFarPlacement(part){
 const p=part.placement, scale=Math.min(p.width/part.width,p.height/part.height);
 const w=part.width*scale,h=part.height*scale;
 return [p.x+(p.width-w)/2,p.y+(p.height-h)*({top:0,center:.5,bottom:1}[p.alignY]),w,h];
}
function drawNativeFar(ctx,canvas,image,part){
 const [x,y,w,h]=containedFarPlacement(part);
 if(part.id==='sky'){
  // Continue the skybox edges only at display time. Never fill scenery's transparent pixels.
  const right=canvas.width-x-w,bottom=canvas.height-y-h;
  if(x>0)ctx.drawImage(image,0,0,1,part.height,0,y,x,h);
  if(right>0)ctx.drawImage(image,part.width-1,0,1,part.height,x+w,y,right,h);
  ctx.drawImage(image,x,y,w,h);
  if(bottom>0){
   if(x>0)ctx.drawImage(image,0,part.height-1,1,1,0,y+h,x,bottom);
   ctx.drawImage(image,0,part.height-1,part.width,1,x,y+h,w,bottom);
   if(right>0)ctx.drawImage(image,part.width-1,part.height-1,1,1,x+w,y+h,right,bottom);
  }
 }else ctx.drawImage(image,x,y,w,h);
}
const depthLabel={...Object.fromEntries(groundPropSlots.map(x=>[x.id,x.label])),far:'원경',middle:'중경',near:'근경',occluder:'가림'};
// Compare the published reference and the depth plates on the same canvas, at once.
export function baseDepthAssets(set){
 const spec=groundPropPublishedSpec(set)??fixedLayerRoles.map(role=>({id:role,role}));
 return [set?.previewAssets,set?.assets?.slice(1)].find(assets=>hasOrderedLayerMembers(assets,spec))??null;
}
export function appendBackgroundImageReview({owner,set,assetUrl,signal,includeOriginal=true}){
 const original=set?.assets?.find(a=>a.id==='original');
 if(!original)return;
 const create=(type,label)=>{const el=document.createElement(type);if(label)el.textContent=label;return el;};
 const section=create('section');section.className='prop-surface background-layer-comparison';
 const plates=baseDepthAssets(set);
 if(plates){
  const toggles=create('fieldset'),stage=create('div'),canvas=create('canvas'),status=create('p');
  toggles.className='background-layer-comparison-toggles';toggles.append(create('legend','표시할 레이어'));
  stage.className='background-layer-comparison-stage';stage.style.aspectRatio='16 / 9';stage.append(canvas);
  canvas.width=2560;canvas.height=1440;canvas.setAttribute('aria-label','3단 레이어 합성본');
  status.className='meta';status.setAttribute('role','status');status.textContent='레이어를 불러오는 중';
  const ctx=canvas.getContext('2d'),images=[];
  const redraw=()=>{if(signal.aborted||!ctx)return;ctx.clearRect(0,0,canvas.width,canvas.height);
   for(const [i,img] of images.entries())if(img&&checks[i].checked)ctx.drawImage(img,0,0);};
  const checks=plates.map(({id})=>{const label=create('label'),input=create('input');
   input.type='checkbox';input.checked=true;label.append(input,create('span',depthLabel[id]));toggles.append(label);
   input.addEventListener('change',redraw,{signal});return input;});
  section.append(create('h4',groundPropPublishedSpec(set)?'원경·통바닥·프랍 합성본':'3단 레이어 합성본'),toggles,stage,status);
  if(set.skippedLayers?.['whole-props']==='no_props')section.append(create('p','전체 프랍 · 정상 패스 (원본에 분리 대상 없음)'));
  void Promise.all(plates.map((asset,i)=>new Promise((resolve,reject)=>{
   const img=create('img');
   img.onload=()=>{if(img.naturalWidth!==canvas.width||img.naturalHeight!==canvas.height)return reject(Error('BACKGROUND_LAYER_DIMENSIONS_MISMATCH'));images[i]=img;resolve();};
   img.onerror=reject;img.src=assetUrl(asset.sha256);
  }))).then(()=>{if(!signal.aborted){redraw();status.textContent='';}},()=>{if(!signal.aborted)status.textContent='3단 레이어를 불러오지 못했습니다.';});
 }else section.append(create('p','게시된 기준 3단 레이어가 없습니다.'));
 if(includeOriginal){
  const figure=create('figure');figure.className='background-layer-preview';
  const img=create('img');img.alt='첫 원본';img.src=assetUrl(original.sha256);
  figure.append(create('figcaption','첫 원본'),img);section.append(figure);
 }
 owner.append(section);
}
export function appendBackgroundLayerComparison({owner,set,assetUrl,signal,finalOnly=false}){
 const painted=paintedLayerComparison(set), manifest=set.decomposition??painted;
 if(!manifest)return;
 const create=(type,txt)=>{const e=document.createElement(type);if(txt)e.textContent=txt;return e;};
 const section=create('section'), controls=create('div'), toggles=create('fieldset'), stage=create('div'), status=create('p');
 const preview=create('img'), canvas=create('canvas');
 section.className='prop-surface background-layer-comparison';
 for(const [id,label] of [['middle-props','중경 건축물'],['near-props','근경 건축물'],['middle-background','중경 자연 배경'],['near-background','근경 자연 배경']]){
  const reason=set.skippedLayers?.[id];
  if(reason) section.append(create('p',label+' · 정상 패스 (원본에 '+(reason==='no_architecture'?'건축물':'자연 요소')+' 없음)'));
 }
 controls.className='background-layer-comparison-controls';
 status.setAttribute('role','status');
 canvas.width=manifest.width;canvas.height=manifest.height;
 stage.className='background-layer-comparison-stage';stage.style.aspectRatio=manifest.width+'/'+manifest.height;
 preview.alt='배경 원본';preview.src=assetUrl(set.assets[0].sha256);stage.append(preview,canvas);
 const three=hasOrderedLayerMembers(set.previewAssets,fixedLayerRoles.map(role=>({id:role,role})))?
  set.previewAssets.map(({id})=>({id,label:depthLabel[id],width:manifest.width,height:manifest.height,x:0,y:0})):null;
 let active='original', epoch=0;const assets=new Map(),paired=Boolean(set.sourceLayerSha256);
 const depthOnly=isSplitSixSource(set);
 const buttons=[], visible=manifest.parts.map(()=>true),previewVisible=three?.map(()=>true);
 let showingPreviewToggles=false;
 toggles.className='background-layer-comparison-toggles';
 const legend=create('legend','표시할 레이어');
 const switchMode=async mode=>{
  active=mode;const token=++epoch;
  for(const [id,b] of buttons)b.setAttribute('aria-pressed',String(mode===id));
  const previewMode=mode==='preview';
  preview.hidden=mode!=='original';canvas.hidden=mode==='original';toggles.hidden=mode==='original';
  parts.hidden=previewMode;
  if(three&&mode!=='original'&&previewMode!==showingPreviewToggles){
   showingPreviewToggles=previewMode;
   toggles.replaceChildren(legend,...(previewMode?previewRows:finalRows));
  }
  if(mode==='original'){status.textContent=(three||depthOnly)?'첫 원본 · 분리용 참조, 합성 제외':'원본 · 동일 카메라와 배율';return;}
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
  status.textContent='레이어를 불러오는 중';
  try {
   const layers=previewMode?three:manifest.parts,selection=previewMode?previewVisible:visible;
   const key=['ordinary','preview'].includes(mode)?mode:'stack';
   if(!assets.has(key))assets.set(key,Promise.all(layers.map((part,i)=>new Promise((resolve,reject)=>{
    const image=create('img');image.onload=()=>resolve(image);image.onerror=reject;
    image.src=assetUrl(key==='preview'?set.previewAssets[i].sha256:key==='ordinary'?set.sourceLayerSha256[part.id]:set.assets[i+1].sha256);
   }))).catch(error=>{assets.delete(key);throw error;}));
   const images=await assets.get(key);
   if(epoch!==token||signal.aborted)return;
   // Keep raw recomposition as a separate mode. Source pixels and blend masks remain unchanged.
   const order=!previewMode&&set.depthGroup===detailEightResultGroup?[0,1,3,2,4,5,6,7]:!previewMode&&set.depthGroup===detailDepthGroup?[0,1,3,2,4,5,6]:layers.map((_,i)=>i);
   for(const i of order){
    const p=layers[i];
    if(!selection[i])continue;
    const image=images[i];
    if(image.naturalWidth!==p.width||image.naturalHeight!==p.height)throw Error('BACKGROUND_LAYER_DIMENSIONS_MISMATCH');
    if(active==='graded'&&p.shade){
     const shade=create('canvas');shade.width=p.width;shade.height=p.height;
     const layer=shade.getContext('2d');layer.drawImage(image,0,0);
     layer.globalCompositeOperation='source-atop';layer.fillStyle='rgba(0,0,0,'+p.shade*.35+')';layer.fillRect(0,0,p.width,p.height);
     ctx.drawImage(shade,p.x,p.y);
    }else if(p.placement){
     drawNativeFar(ctx,canvas,image,p);
    }else{
     const offset=mode==='move'?(p.band==='near'?-36:p.band==='middle'?-12:0):0;
     ctx.drawImage(image,p.x+offset,p.y);
    }
   }
   status.textContent=active==='preview'?'3단 레이어 합성본 · 원경·중경·근경':active==='move'?'이동 검수 · 중경과 근경을 옆으로 움직여 가림 뒤를 확인합니다.':active==='graded'?'거리별 근경 음영 · 원경 붓결 효과는 아직 적용하지 않습니다.':paired?(active==='ordinary'?'비영안 재합성':'영안 재합성'):'재합성 · 원본 위치와 순서, 거리 효과 없음';
   status.textContent+=' · '+(selection.filter(Boolean).length+'/'+selection.length)+'장 표시';
  }catch{if(epoch===token&&!signal.aborted){ctx.clearRect(0,0,canvas.width,canvas.height);status.textContent='분리 레이어를 확인하지 못했습니다.';}}
 };
 for(const [mode,label] of (finalOnly?[]:three?[['original','첫 원본'],['preview','3단 레이어 합성본'],['stack','최종 레이어 합성본']]:depthOnly?[['original','첫 원본'],['stack','3단 레이어 합성본']]:paired?[['original','비영안 메인 원본'],['ordinary','비영안 재합성'],['stack','영안 재합성']]:[['original','원본'],['stack','재합성'],painted?['move','이동 검수']:['graded','근경 음영']])){
  const b=create('button',label);b.type='button';b.className='prop-control';b.addEventListener('click',()=>void switchMode(mode),{signal});buttons.push([mode,b]);controls.append(b);
 }
 const toggleRows=(layers,selection,previewOnly)=>layers.map((p,i)=>{
  const wrap=create('label'), input=create('input');
  input.type='checkbox';input.checked=true;
  input.addEventListener('change',()=>{selection[i]=input.checked;if((active==='preview')===previewOnly)void switchMode(active);},{signal});
  wrap.append(input,create('span',p.label??(depthLabel[p.band]??'레이어')+' '+(i+1)));
  return wrap;
 });
 const finalRows=toggleRows(manifest.parts,visible,false),previewRows=three?toggleRows(three,previewVisible,true):[];
 toggles.append(legend,...finalRows);
 const parts=create('details'), summary=create('summary','분리한 요소와 깊이');parts.append(summary);
 const list=create('ol');
 for(const p of manifest.parts)list.append(create('li',p.meaning+' · '+(p.label??depthLabel[p.band])+' · 깊이 '+p.depth.toFixed(2)));parts.append(list);
 if(!finalOnly)section.append(controls);section.append(toggles,stage,status,parts);owner.append(section);void switchMode(finalOnly||paired?'stack':'original');
}
