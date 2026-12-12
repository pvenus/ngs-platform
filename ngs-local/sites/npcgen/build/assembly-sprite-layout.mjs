import {mapDecorPinKey,mapDecorationRotation,validPropZOrder,propZMin,validImageScalePercent,propImageScalePercents} from './map-contract.mjs';
/** Convert source PNG pixels to map units; viewport zoom never changes a placement. */
export const spriteRoles=['table','bowl','well','lid'];
export const spriteParents={table:'altar',bowl:'altar',well:'well',lid:'well',spirit:'spirit'};
export const exactScale=s=>Number.isInteger(s)&&s>=10&&s<=300;
export const scaleOf=(scale,role)=>exactScale(scale?.[role])?scale[role]:100;
export const decorationZOrder=row=>validPropZOrder(row?.zOrder)?row.zOrder:0;
const defaultPuzzleZ={table:-100,bowl:-99,well:-100,lid:-99,spirit:100};
export const puzzleZOrder=(values,role)=>validPropZOrder(values?.[role])?values[role]:defaultPuzzleZ[role]??0;
export function paintPropDepth(node,value,kind='decoration'){
 const tie=kind==='spirit'?2:kind==='puzzle'?1:0;
 if(node)node.style.zIndex=String(((validPropZOrder(value)?value:0)-propZMin)*3+tie+1);
}
export const imageSize=art=>Number.isInteger(art?.width)&&art.width>0&&Number.isInteger(art?.height)&&art.height>0;
export function assemblySpriteBox({role,layout,attachments,scale,asset,region}){
 const base=layout?.[spriteParents[role]];
 if(!base||base.regionId!==region?.id||!imageSize(asset)||!imageSize(region))return null;
 const offset=(role==='bowl'||role==='lid')?attachments?.[role]:null;
 const size=scaleOf(scale,role);
 return {x:base.x+(offset?.x??0),y:base.y+(offset?.y??0),width:asset.width*size/region.width,height:asset.height*size/region.height};
}
export function applyAssemblySpriteBox(element,box){
 element.hidden=!box;
 if(box)Object.assign(element.style,{left:box.x+'%',top:box.y+'%',width:box.width+'%',height:box.height+'%'});
}

/** A published variant is a resource choice, not a render transform. */
const lane=x=>x?.mediaType==='image/png'&&imageSize(x)&&typeof x.url==='string'&&x.url.startsWith('/api/prop-workspace?')?x:null;
export function propPlacementScaleOptions(art,visibility='both'){
 return propImageScalePercents.filter(n=>{
  const lane=art?.variants.get(n);
  return lane&&(visibility==='both'?lane.pixel&&lane.cinematic:lane[visibility]);
 });
}
export function defaultPropPlacementScale(art,options=propPlacementScaleOptions(art)){
 return options.includes(art?.defaultScalePercent)?art.defaultScalePercent:
  [...options].sort((a,b)=>Math.abs(a-20)-Math.abs(b-20)||a-b)[0];
}
export const propImageVariantArt=(art,scalePercent)=>scalePercent===undefined?
 (art?.defaultScalePercent===undefined?art:art.variants.get(art.defaultScalePercent)??null):art?.variants?.get(scalePercent)??null;
export function decorationArt(prop,pin){
 if(prop?.propId!==pin.propId||prop.source?.revision!==pin.revision||prop.source?.sha256!==pin.sha256)return null;
 const variants=new Map();
 for(const v of Array.isArray(prop.scaleVariants)?prop.scaleVariants:[]){
  if(!validImageScalePercent(v?.scalePercent)||variants.has(v.scalePercent))continue;
  const pixel=lane(v.pixel),cinematic=lane(v.spirit);
  if(pixel||cinematic)variants.set(v.scalePercent,{pixel,cinematic});
 }
 return {title:typeof prop.title==='string'?prop.title:pin.propId,pixel:lane(prop.media?.pixel),cinematic:lane(prop.media?.spirit),detail:lane(prop.media?.detail),variants,...(variants.has(prop.defaultScalePercent)?{defaultScalePercent:prop.defaultScalePercent}:{})};
}
/** Placement imagery may be scaled; the F portrait is always the pinned full PNG. */
export function decorationPortraitCandidates(placements,loaded,regionId,spirit,show){
 const mode=spirit?'cinematic':'pixel';
 return (placements??[]).flatMap(row=>{
  if(row.inspectPortrait!==true||row.regionId!==regionId||row.visibility!=='both'&&row.visibility!==mode)return [];
  const art=loaded?.get(mapDecorPinKey(row.prop));
  if(!art?.detail||!propImageVariantArt(art,row.imageScalePercent)?.[mode])return [];
  return [{id:'prop:'+row.id,point:{regionId,x:row.anchor.x/10,y:row.anchor.y/10},
   label:(art.title??row.prop.propId)+' 조사',activate:()=>{show(art.title??row.prop.propId,art.detail);return false;}}];
 });
}

export function createDecorationPortraitDialog(host,{signal,focusTarget,onChange=()=>{}}={}){
 let current=null;
 const dispose=()=>{
  const dialog=current;current=null;
  if(dialog){dialog.remove();onChange(false);}
 };
 signal?.addEventListener('abort',dispose,{once:true});
 return {
  get open(){return Boolean(current);},
  show(title,portrait){
   if(signal?.aborted||current)return;
   const doc=host.ownerDocument,dialog=doc.createElement('dialog'),heading=doc.createElement('h3'),
    close=doc.createElement('button'),stage=doc.createElement('div'),image=doc.createElement('img'),status=doc.createElement('p');
   dialog.className='prop-workspace-dialog background-media-dialog';
   dialog.setAttribute('aria-label',title+' 조사');
   heading.textContent=title;close.type='button';close.className='prop-control';close.textContent='닫기';
   stage.className='npc-media-enlarge-stage';image.alt=title+' 원본';image.width=portrait.width;image.height=portrait.height;
   status.setAttribute('role','status');status.hidden=true;
   image.addEventListener('error',()=>{image.hidden=true;status.textContent='선택한 프랍 원본을 읽을 수 없어요.';status.hidden=false;},{once:true});
   image.src=portrait.url;stage.append(image,status);dialog.append(heading,stage,close);
   close.onclick=()=>dialog.close();
   dialog.addEventListener('keydown',ev=>ev.stopPropagation());
   dialog.addEventListener('keyup',ev=>ev.stopPropagation());
   dialog.addEventListener('close',()=>{
    if(dialog!==current)return;
    dispose();if(!signal?.aborted)focusTarget?.focus({preventScroll:true});
   },{once:true});
   host.append(dialog);current=dialog;dialog.showModal();onChange(true);close.focus();
  }
 };
}
export function decorationBox(row,art,region,spirit){
 const mode=spirit?'cinematic':'pixel';
 if((row.visibility!=='both'&&row.visibility!==mode)||!imageSize(region))return null;
 const asset=propImageVariantArt(art,row.imageScalePercent)?.[mode];
 if(!imageSize(asset))return null;
 return {src:asset.url,x:row.anchor.x/10,y:row.anchor.y/10,width:asset.width*row.scale/region.width,height:asset.height*row.scale/region.height,rotation:mapDecorationRotation(row),flipX:row.flipX===true,flipY:row.flipY===true,zOrder:decorationZOrder(row)};
}
export function paintDecoration(node,box,kind='decoration'){
 applyAssemblySpriteBox(node,box);
 if(box){
  paintPropDepth(node,box.zOrder,kind);
  // The image's bottom center remains pinned to its placement marker.
  node.style.transformOrigin='50% 100%';
  const translateY=box.flipY?' translateY(-100%)':'';
  const mirror=box.flipX||box.flipY?' scale('+(box.flipX?-1:1)+','+(box.flipY?-1:1)+')':'';
  node.style.transform='translate(-50%,-100%) rotate('+box.rotation+'deg)'+translateY+mirror;
  if(node.getAttribute('src')!==box.src)node.src=box.src;
 }
}
export function renderMapDecorations(host,placements,loaded,region,spirit,keyOf){
 host.replaceChildren(...placements.filter(p=>p.regionId===region?.id).flatMap(p=>{
  const box=decorationBox(p,loaded.get(keyOf(p.prop)),region,spirit);
  if(!box)return [];
  const img=document.createElement('img');img.className='map-decor-sprite';
  img.alt='';img.draggable=false;img.dataset.decorationId=p.id;paintDecoration(img,box);return [img];
 }));
}

export function missingDecorationImage(row,art){
 const chosen=propImageVariantArt(art,row.imageScalePercent);
 return !chosen||(row.visibility==='both'?!(chosen.pixel&&chosen.cinematic):!chosen[row.visibility]);
}
export function decorationsLoader(request,projectId){
 const cache=new Map(),pending=new Map(),catalog=new Map(),catalogReads=new Map();
 let active=0;const queue=[];
 function dequeue(){
  while(active<4&&queue.length){
   const job=queue.shift();active++;
   Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{active--;dequeue();});
  }
 }
 const schedule=work=>new Promise((resolve,reject)=>{queue.push({work,resolve,reject});dequeue();});
 function read(pin){
  const key=mapDecorPinKey(pin);
  if(cache.has(key))return Promise.resolve();
  if(!pending.has(key))pending.set(key,schedule(async()=>{
   try{
    const readProp=async query=>(await request('/api/prop-workspace?'+new URLSearchParams({projectId,propId:pin.propId,...query}))).prop;
    if(!catalog.has(pin.propId)){
     if(!catalogReads.has(pin.propId))catalogReads.set(pin.propId,readProp({}).then(prop=>{
      if(prop)catalog.set(pin.propId,prop);
      return prop;
     }).finally(()=>catalogReads.delete(pin.propId)));
     await catalogReads.get(pin.propId);
    }
    let art=decorationArt(catalog.get(pin.propId),pin);
    if(!art)art=decorationArt(await readProp({revision:String(pin.revision),sha256:pin.sha256}),pin);
    cache.set(key,art);
   }catch{/* unavailable decoration does not stop play; next load may retry */}
  }).finally(()=>pending.delete(key)));
  return pending.get(key);
 }
 return {cache,load:async rows=>{await Promise.all(rows.map(row=>read(row.prop)));return cache;}};
}
