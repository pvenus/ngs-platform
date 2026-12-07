export const backgroundPlacementRoot='canonical-files/binari/cinematics/background-layer-sets';
export const backgroundPlacementCanvas=Object.freeze({width:2560,height:1440});
export const backgroundPlacementIds=Object.freeze(['sky','distant-scenery','whole-ground','scene-props','left-foreground-props','right-foreground-props']);
export const backgroundPlacementBundleId=v=>typeof v==='string'&&/^background[.]layers[.][a-f0-9]{64}$/u.test(v);
const pin=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
export const isBackgroundPlacementProp=id=>backgroundPlacementIds.indexOf(id)>=3;
const exact=(x,keys)=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const coord=n=>Number.isInteger(n)&&Math.abs(n)<=16384;
export function validateBackgroundPlacement(v){
 return exact(v,['canvas','assets'])&&exact(v.canvas,['width','height'])&&v.canvas.width===2560&&v.canvas.height===1440&&
  Array.isArray(v.assets)&&v.assets.length===backgroundPlacementIds.length&&
  v.assets.every((a,i)=>exact(a,['id','sourceBundleId','sha256','x','y','scale','visible'])&&a.id===backgroundPlacementIds[i]&&
   backgroundPlacementBundleId(a.sourceBundleId)&&pin(a.sha256)&&
   coord(a.x)&&coord(a.y)&&Number.isInteger(a.scale)&&a.scale>=1&&a.scale<=400&&typeof a.visible==='boolean');
}
export function backgroundPlacementPoint(rect,clientX,clientY){
 if(!rect.width||!rect.height)return null;
 return {x:Math.round((clientX-rect.left)*2560/rect.width),y:Math.round((clientY-rect.top)*1440/rect.height)};
}
export function backgroundPlacementPin(row){
 const meta=row?.placement;
 return {revision:meta?.revision??row?.revision,officialRequestId:meta?.officialRequestId??row?.officialRequestId};
}

export function validBackgroundPlacementHead(head,set){
 const current=head?.source;
 return exact(head,['schemaVersion','projectId','bundleId','revision','officialRequestId','updatedAt','source','content'])&&
  head.schemaVersion==='ngs.background-layer-placement.v1'&&head.projectId==='binari'&&head.bundleId===set?.id&&
  Number.isSafeInteger(head.revision)&&head.revision>set.revision&&/^request[.]official[.][a-f0-9]{64}$/u.test(head.officialRequestId)&&
  Number.isSafeInteger(head.updatedAt)&&head.updatedAt>0&&exact(current,['bundleId','revision','officialRequestId','sha256'])&&
  current.bundleId===set.id&&current.revision===set.revision&&current.officialRequestId===set.officialRequestId&&
  pin(current.sha256)&&validateBackgroundPlacement(head.content);
}

// No browser or Unity dependency. The saved source is QHD pixels with a
// top-left origin; both renderers consume the same asset order and rectangles.
export const backgroundPlacementRenderSchema='ngs.background-layer-render-plan.v1';
const size=n=>Number.isSafeInteger(n)&&n>0&&n<=4096;
export function backgroundPlacementFiles(set){
 if(!backgroundPlacementBundleId(set?.id)||set.depthGroup!=='detail-prop-sheet'||
    !Array.isArray(set.assets)||!Array.isArray(set.placementAssets))return null;
 const files=new Map();
 for(const part of [...set.assets,...set.placementAssets]){
  if(!backgroundPlacementIds.includes(part?.id))continue;
  if(files.has(part.id)||!pin(part.sha256)||!size(part.width)||!size(part.height)||
     !Number.isSafeInteger(part.bytes)||part.bytes<57||part.bytes>16*1024*1024)return null;
  files.set(part.id,part);
 }
 return files.size===backgroundPlacementIds.length? backgroundPlacementIds.map(id=>files.get(id)):null;
}
export function backgroundPlacementRect(row,width,height){
 const scale=row.scale/100,left=row.x,top=row.y,w=width*scale,h=height*scale;
 const x=Math.max(0,left),y=Math.max(0,top);
 const right=Math.min(backgroundPlacementCanvas.width,left+w),bottom=Math.min(backgroundPlacementCanvas.height,top+h);
 const clippedWidth=Math.max(0,right-x),clippedHeight=Math.max(0,bottom-y);
 const clip=clippedWidth>0&&clippedHeight>0?{
  left:x,top:y,width:clippedWidth,height:clippedHeight,
  sourceX:Math.max(0,(x-left)/scale),sourceY:Math.max(0,(y-top)/scale),
  sourceWidth:Math.min(width,clippedWidth/scale),sourceHeight:Math.min(height,clippedHeight/scale),
 }:null;
 return {left,top,width:w,height:h,clip};
}
export function backgroundPlacementRenderPlan(set,head){
 const files=backgroundPlacementFiles(set);
 if(!files||!validBackgroundPlacementHead(head,set))return null;
 const rows=head.content.assets;
 if(rows.some((a,i)=>a.sourceBundleId!==set.id||a.sha256!==files[i].sha256))return null;
 return {schemaVersion:backgroundPlacementRenderSchema,bundleId:set.id,revision:head.revision,
  officialRequestId:head.officialRequestId,canvas:{...backgroundPlacementCanvas},
  layers:rows.map((row,sortOrder)=>{
   const f=files[sortOrder];
   return {id:row.id,sha256:f.sha256,png:f.sha256+'.png',imageWidth:f.width,imageHeight:f.height,
    bytes:f.bytes,sortOrder,visible:row.visible,...backgroundPlacementRect(row,f.width,f.height)};
  })};
}
