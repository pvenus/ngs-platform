export const backgroundPlacementRoot='canonical-files/binari/cinematics/background-layer-sets';
export const backgroundPlacementCanvas=Object.freeze({width:2560,height:1440});
export const backgroundPlacementIds=Object.freeze(['sky','distant-scenery','whole-ground','scene-props','left-foreground-props','right-foreground-props']);
export const backgroundPlacementBundleId=v=>typeof v==='string'&&/^background[.]layers[.][a-f0-9]{64}$/u.test(v);
const pin=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
export const isBackgroundPlacementProp=id=>backgroundPlacementIds.indexOf(id)>=3;
const exact=(x,keys)=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const coord=n=>Number.isInteger(n)&&Math.abs(n)<=16384;
const crop=r=>exact(r,['x','y','width','height'])&&['x','y','width','height'].every(k=>Number.isInteger(r[k])&&r[k]>=0)&&r.width>0&&r.height>0&&r.x+r.width<=2560&&r.y+r.height<=1440;
export function validateBackgroundPlacement(v){
 return exact(v,['canvas','assets'])&&exact(v.canvas,['width','height'])&&v.canvas.width===2560&&v.canvas.height===1440&&
  Array.isArray(v.assets)&&v.assets.length===backgroundPlacementIds.length&&
  v.assets.every((a,i)=>exact(a,['id','sourceBundleId','sha256','crop','x','y','scale','visible'])&&a.id===backgroundPlacementIds[i]&&
   backgroundPlacementBundleId(a.sourceBundleId)&&pin(a.sha256)&&(isBackgroundPlacementProp(a.id)?crop(a.crop):a.crop===null)&&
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
