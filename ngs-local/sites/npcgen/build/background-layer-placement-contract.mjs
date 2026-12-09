export const backgroundPlacementRoot='canonical-files/binari/cinematics/background-layer-sets';
export const backgroundPlacementCanvas=Object.freeze({width:2560,height:1440});
export const backgroundPlacementIds=Object.freeze(['sky','distant-scenery','whole-ground','scene-props','left-foreground-props','right-foreground-props']);
export const backgroundPlacementBundleId=v=>typeof v==='string'&&/^background[.]layers[.][a-f0-9]{64}$/u.test(v);
const pin=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
export const isBackgroundPlacementProp=id=>backgroundPlacementIds.indexOf(id)>=3;
const exact=(x,keys)=>Boolean(x)&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const coord=n=>Number.isInteger(n)&&Math.abs(n)<=16384;
const assetFields=['id','sourceBundleId','sha256','x','y','scale','visible'];
export function validBackgroundPropHeightBand(b,height=4096,width=4096){
 const rotation=b&&Object.hasOwn(b,'angle')?['angle']:[];
 if(rotation.length&&(!Number.isSafeInteger(b.angle)||Math.abs(b.angle)>180))return false;
 const fullWidth=exact(b,['start','end',...rotation]);
 const bounded=exact(b,['start','end','left','right',...rotation])&&Number.isSafeInteger(b.left)&&Number.isSafeInteger(b.right)&&0<=b.left&&b.left<b.right&&b.right<=width;
 return (fullWidth||bounded)&&Number.isSafeInteger(b.start)&&Number.isSafeInteger(b.end)&&
  b.start>=0&&b.start<b.end&&b.end<=height;
}
const validAssetFields=a=>exact(a,assetFields)||
  exact(a,[...assetFields,'heightBand'])&&isBackgroundPlacementProp(a.id)&&validBackgroundPropHeightBand(a.heightBand);
export const backgroundCollisionRegionLimit=16;
export function validBackgroundCollisionOverrides(v){
 return exact(v,['clearances','extra'])&&[v.clearances,v.extra].every(list=>Array.isArray(list)&&
  list.length<=backgroundCollisionRegionLimit&&list.every(r=>(exact(r,['x','y','width','height'])||
   exact(r,['x','y','width','height','angle'])&&r.angle>=-180&&r.angle<=180)&&
   Object.values(r).every(Number.isSafeInteger)&&r.x>=0&&r.y>=0&&r.width>0&&r.height>0&&
   r.x+r.width<=backgroundPlacementCanvas.width&&r.y+r.height<=backgroundPlacementCanvas.height));
}
export function validBackgroundHillZones(zones){
 return exact(zones,['left','right'])&&validBackgroundCollisionOverrides({clearances:zones.left,extra:zones.right});
}
// Canvas position has Y downward. Input follows the game direction (north is Y positive).
export function backgroundHillMotion(zones,foot,x,y){
 if(!zones||!foot||(!x&&!y))return null;
 for(const side of ['left','right']){
  if(!zones[side]?.some(r=>{
   const corners=backgroundCollisionRegionCorners(r);
   return corners.every((a,i)=>sideOf(a,corners[(i+1)%4],foot)>=0);
  }))continue;
  const west=side==='left';
  if(x*y*(west?1:-1)>0)return {side,direction:null,blocked:true};
  const uphill=y>0||(y===0&&(west?x<0:x>0));
  return {side,direction:west?(uphill?'nw':'se'):(uphill?'ne':'sw'),blocked:false};
 }
 return null;
}
const sideOf=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
export function backgroundCollisionRegionCorners(r){
 const a=(r.angle??0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),cx=r.x+r.width/2,cy=r.y+r.height/2;
 return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>{
  const x=i*r.width/2,y=j*r.height/2;return {x:cx+c*x-s*y,y:cy+s*x+c*y};
 });
}
function side(a,b,p){return (b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);}
function clipCollisionPoly(poly,a,b,sign){
 const out=[];
 for(let i=0;i<poly.length;i++){
  const p=poly[i],q=poly[(i+1)%poly.length],d=sign*side(a,b,p),e=sign*side(a,b,q);
  if(d>=0)out.push(p);
  if(d*e<0){const t=d/(d-e);out.push({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});}
 }
 return out;
}
function usableCollisionPoly(p){
 return p.length>=3&&Math.abs(p.reduce((area,a,i)=>area+a.x*p[(i+1)%p.length].y-a.y*p[(i+1)%p.length].x,0))>1e-8;
}
function subtractCollisionPolygons(poly,holes){
 let out=[poly];
 for(const h of holes){
  const next=[];
  for(let rest of out){
   for(let i=0;i<h.length&&usableCollisionPoly(rest);i++){
    const a=h[i],b=h[(i+1)%h.length],outside=clipCollisionPoly(rest,a,b,-1);
    if(usableCollisionPoly(outside))next.push(outside);
    rest=clipCollisionPoly(rest,a,b,1);
   }
  }
  out=next;
 }
 return out;
}
function backgroundFootOverlapsRect(foot,r){
 const dx=Math.max(r.x-foot.x,0,foot.x-r.x-r.width),dy=Math.max(r.y-foot.y,0,foot.y-r.y-r.height);
 return dx*dx+dy*dy<foot.radius*foot.radius;
}
function footOverlapsCollisionPoly(foot,poly){
 if(poly.every((a,i)=>side(a,poly[(i+1)%poly.length],foot)>=0))return true;
 return poly.some((a,i)=>{
  const b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y,d=dx*dx+dy*dy;
  if(d<=1e-14)return false;
  const t=Math.max(0,Math.min(1,((foot.x-a.x)*dx+(foot.y-a.y)*dy)/d));
  return (foot.x-a.x-t*dx)**2+(foot.y-a.y-t*dy)**2<foot.radius**2;
 });
}
export function backgroundMapExtraHitsFoot(overrides,foot){
 if(!overrides)return false;
 const holes=overrides.clearances.map(backgroundCollisionRegionCorners);
 return overrides.extra.some(r=>{
  const poly=backgroundCollisionRegionCorners(r);
  return footOverlapsCollisionPoly(foot,poly)&&subtractCollisionPolygons(poly,holes).some(part=>footOverlapsCollisionPoly(foot,part));
 });
}
export function validateBackgroundActorPerspective(v){
 return exact(v,['start','end'])&&['start','end'].every(k=>exact(v[k],['height','scale'])&&
  Number.isInteger(v[k].height)&&v[k].height>=0&&v[k].height<=1440&&
  Number.isInteger(v[k].scale)&&v[k].scale>=1&&v[k].scale<=400)&&v.start.height!==v.end.height;
}
export function backgroundActorPerspectiveScale(v,height){
 if(!validateBackgroundActorPerspective(v)||!Number.isFinite(height))return 1;
 const t=Math.min(1,Math.max(0,(height-v.start.height)/(v.end.height-v.start.height)));
 return (v.start.scale+(v.end.scale-v.start.scale)*t)/100;
}
export function validateBackgroundPlacement(v){
 const areas=v?.collisionOverrides!==undefined,perspective=v?.actorPerspective!==undefined,hills=v?.hillZones!==undefined;
 return exact(v,['canvas','assets',...(areas?['collisionOverrides']:[]),...(perspective?['actorPerspective']:[]),...(hills?['hillZones']:[])])&&
  (!areas||validBackgroundCollisionOverrides(v.collisionOverrides))&&(!perspective||validateBackgroundActorPerspective(v.actorPerspective))&&(!hills||validBackgroundHillZones(v.hillZones))&&exact(v.canvas,['width','height'])&&v.canvas.width===2560&&v.canvas.height===1440&&
  Array.isArray(v.assets)&&v.assets.length===backgroundPlacementIds.length&&
  v.assets.every((a,i)=>validAssetFields(a)&&a.id===backgroundPlacementIds[i]&&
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
export const backgroundPlacementPngLimit=16*1024*1024;
export const backgroundPropTexturePngLimit=64*1024*1024;
export function validBackgroundPlacementTexture(part){
 if(!part||!size(part.width)||!size(part.height)||!Number.isSafeInteger(part.bytes)||part.bytes<57)return false;
 if(!Object.hasOwn(part,'textureScale'))return part.bytes<=backgroundPlacementPngLimit;
 return isBackgroundPlacementProp(part.id)&&part.textureScale===2&&
  part.width<=backgroundPlacementCanvas.width&&part.height<=backgroundPlacementCanvas.height&&part.bytes<=backgroundPropTexturePngLimit;
}
// Alpha stays in placement coordinates, even when the rendering texture has
// twice the sampling density. Using the maximum alpha retains fine coverage.
export function backgroundPropLogicalAlpha(alpha,width,height,textureScale=1){
 if(![1,2].includes(textureScale)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
  width<1||height<1||alpha?.length!==width*height*textureScale*textureScale)throw Error('BACKGROUND_PLACEMENT_ALPHA_MASK');
 if(textureScale===1)return {width,height,alpha};
 const logical=new Uint8Array(width*height),stride=width*2;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*2*stride+x*2;
  logical[y*width+x]=Math.max(alpha[i],alpha[i+1],alpha[i+stride],alpha[i+stride+1]);
 }
 return {width,height,alpha:logical};
}
export function backgroundPlacementFiles(set){
 if(!backgroundPlacementBundleId(set?.id)||set.depthGroup!=='detail-prop-sheet'||
    !Array.isArray(set.assets)||!Array.isArray(set.placementAssets))return null;
 const files=new Map();
 for(const part of [...set.assets,...set.placementAssets]){
  if(!backgroundPlacementIds.includes(part?.id))continue;
  if(files.has(part.id)||!pin(part.sha256)||!validBackgroundPlacementTexture(part))return null;
  files.set(part.id,part);
 }
 return files.size===backgroundPlacementIds.length? backgroundPlacementIds.map(id=>files.get(id)):null;
}
const farPlacementScales=Object.freeze({sky:110,'distant-scenery':120});
export function backgroundPlacementDefault(id,width=backgroundPlacementCanvas.width,height=backgroundPlacementCanvas.height){
 const scale=Object.hasOwn(farPlacementScales,id)?farPlacementScales[id]:100;
 return backgroundPlacementCenteredScale({x:0,y:0,scale:100},width,height,scale);
}
export function backgroundPlacementCenteredScale(row,width,height,scale){
 const offset=(row.scale-scale)/200;
 return {x:Math.round(row.x+width*offset),y:Math.round(row.y+height*offset),scale};
}
// The editor exposes the image center relative to the canvas center. Storage
// and rendering retain the existing integer top-left layout coordinates.
export function backgroundPlacementCenter(row,width,height){
 return {x:row.x+width*row.scale/200-backgroundPlacementCanvas.width/2,
  y:row.y+height*row.scale/200-backgroundPlacementCanvas.height/2};
}
export function backgroundPlacementAtCenter({x,y},width,height,scale){
 return {x:x+backgroundPlacementCanvas.width/2-width*scale/200,
  y:y+backgroundPlacementCanvas.height/2-height*scale/200};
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
 if(rows.some((a,i)=>a.sourceBundleId!==set.id||a.sha256!==files[i].sha256||a.heightBand&&!validBackgroundPropHeightBand(a.heightBand,files[i].height,files[i].width)))return null;
 return {schemaVersion:backgroundPlacementRenderSchema,bundleId:set.id,revision:head.revision,
  officialRequestId:head.officialRequestId,canvas:{...backgroundPlacementCanvas},
  ...(head.content.collisionOverrides?{collisionOverrides:head.content.collisionOverrides}:{}),
  ...(head.content.hillZones?{hillZones:structuredClone(head.content.hillZones)}:{}),
  ...(head.content.actorPerspective?{actorPerspective:structuredClone(head.content.actorPerspective)}:{}),
  layers:rows.map((row,sortOrder)=>{
   const f=files[sortOrder],perspective=backgroundPropPerspective(row,f.width,f.height),parallax=backgroundFarParallax(row,f.width,f.height);
   return {id:row.id,sha256:f.sha256,png:f.sha256+'.png',imageWidth:f.width,imageHeight:f.height,
    ...(f.textureScale?{textureScale:f.textureScale}:{}),
    bytes:f.bytes,sortOrder,visible:row.visible,...backgroundPlacementRect(row,f.width,f.height),
    ...(perspective?{perspective}:{}),...(parallax?{parallax}:{}),...(row.heightBand?{depth:backgroundPropDepth(row,f.width,f.height)}:isBackgroundPlacementProp(row.id)?{fullCollision:[]}:{} )};
  })};
}

// Heights are source PNG pixels measured upward from the sprite bottom.
// Convert once to the web/Unity shared top-left layout coordinate system.
export function backgroundPropDrawsInFront(depth,footY){
 return !!depth&&Number.isFinite(footY)&&footY<depth.startY;
}
export function backgroundPropDepth(row,width,height){
 if(!validBackgroundPropHeightBand(row?.heightBand,height,width))return null;
 const scale=row.scale/100,cut=height-row.heightBand.start,end=height-row.heightBand.end;
 const below=height-cut;
 const back=below?backgroundPlacementRect({...row,y:row.y+cut*scale},width,below).clip:null;
 if(back)back.sourceY+=cut;
 const collisionLeft=row.heightBand.left??0,collisionRight=row.heightBand.right??width;
 return {startY:row.y+cut*scale,endY:row.y+end*scale,collisionLeft,collisionRight,
  ...(row.heightBand.angle?{collisionPolygon:backgroundCollisionRegionCorners({x:collisionLeft,y:end,width:collisionRight-collisionLeft,height:cut-end,angle:row.heightBand.angle})}:{}),
  back,
  front:backgroundPlacementRect(row,width,cut).clip,splitSourceY:cut,endSourceY:end};
}
export const backgroundPropFadeMinAlpha=64;
export const backgroundFullCollisionMinAlpha=64;
function opaqueMaskOverlap(mask,left,top,right,bottom,accept,minAlpha=1){
 if(left>=right||top>=bottom)return false;
 for(let y=Math.max(0,Math.floor(top));y<Math.min(mask.height,Math.ceil(bottom));y++)
  for(let x=Math.max(0,Math.floor(left));x<Math.min(mask.width,Math.ceil(right));x++)
   if(mask.alpha[y*mask.width+x]>=minAlpha&&accept(x,y))return true;
 return false;
}
function gameplayProp(row,mask){
 return row?.visible&&mask?.alpha?.length===mask.width*mask.height&&
  isBackgroundPlacementProp(row.id)&&(!row.heightBand||validBackgroundPropHeightBand(row.heightBand,mask.height,mask.width))&&row.scale>0;
}
function polygonBounds(p){
 return {left:Math.min(...p.map(q=>q.x)),right:Math.max(...p.map(q=>q.x)),top:Math.min(...p.map(q=>q.y)),bottom:Math.max(...p.map(q=>q.y))};
}
export function backgroundPropHitsFoot(row,mask,foot,clearances=[]){
 if(!gameplayProp(row,mask))return false;
 const band=row.heightBand;
 const scale=row.scale/100,start=band?mask.height-band.start:mask.height,end=band?mask.height-band.end:0;
 const x=(foot.x-row.x)/scale,y=(foot.y-row.y)/scale,r=foot.radius/scale;
 const holes=clearances.map(c=>backgroundCollisionRegionCorners(c).map(p=>({x:(p.x-row.x)/scale,y:(p.y-row.y)/scale})));
 if(band?.angle){
  const poly=backgroundCollisionRegionCorners({x:band.left??0,y:end,width:(band.right??mask.width)-(band.left??0),height:start-end,angle:band.angle});
  const f={x,y,radius:r},bounds=polygonBounds(poly);
  if(!footOverlapsCollisionPoly(f,poly))return false;
  return opaqueMaskOverlap(mask,Math.max(bounds.left,x-r),Math.max(bounds.top,y-r),Math.min(bounds.right,x+r),Math.min(bounds.bottom,y+r),(ix,iy)=>{
   let pixel=backgroundCollisionRegionCorners({x:ix,y:iy,width:1,height:1});
   for(let i=0;i<4&&pixel.length;i++)pixel=clipCollisionPoly(pixel,poly[i],poly[(i+1)%4],1);
   return usableCollisionPoly(pixel)&&subtractCollisionPolygons(pixel,holes).some(part=>footOverlapsCollisionPoly(f,part));
  });
 }
 return opaqueMaskOverlap(mask,Math.max(band?.left??0,x-r),Math.max(end,y-r),Math.min(band?.right??mask.width,x+r),Math.min(start,y+r),(ix,iy)=>{
  const l=Math.max(ix,band?.left??0),t=Math.max(iy,end),w=Math.min(ix+1,band?.right??mask.width)-l,h=Math.min(iy+1,start)-t;
  const pixel={x:l,y:t,width:w,height:h},f={x,y,radius:r};
  return backgroundFootOverlapsRect(f,pixel)&&
   (!holes.length||subtractCollisionPolygons(backgroundCollisionRegionCorners(pixel),holes).some(part=>footOverlapsCollisionPoly(f,part)));
 },band?1:backgroundFullCollisionMinAlpha);
}
export function backgroundPropFadesAtFoot(row,mask,foot){
 if(!row?.heightBand||!gameplayProp(row,mask))return false;
 const scale=row.scale/100,start=mask.height-row.heightBand.start,end=mask.height-row.heightBand.end;
 const x=(foot.x-row.x)/scale,y=(foot.y-row.y)/scale,r=foot.radius/scale;
 if(y>=end||!(r>0))return false;
 return opaqueMaskOverlap(mask,x-r,y-r,x+r,Math.min(start,y+r),(ix,iy)=>{
  const dx=Math.max(ix-x,0,x-ix-1),dy=Math.max(iy-y,0,y-iy-1);
  return dx*dx+dy*dy<r*r;
 },backgroundPropFadeMinAlpha);
}
export function stepBackgroundPlayer(foot,dx,dy,blocked){
 const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/3)),r=foot.radius;
 let next={...foot};
 for(let i=0;i<steps;i++){
  const x=Math.min(backgroundPlacementCanvas.width-r,Math.max(r,next.x+dx/steps));
  if(!blocked({...next,x}))next.x=x;
  const y=Math.min(backgroundPlacementCanvas.height-r,Math.max(r,next.y+dy/steps));
  if(!blocked({...next,y}))next.y=y;
 }
 return next;
}

// Collapse equal adjacent alpha runs into one rect. Coordinates are in original
// PNG pixels; Unity receives geometry, not duplicated sprite-separation rules.
export function backgroundPropOpaqueRects(mask,top,bottom,xStart=0,xEnd=mask?.width,minAlpha=1){
 if(!Number.isSafeInteger(mask?.width)||!Number.isSafeInteger(mask?.height)||mask.width<1||mask.height<1||
    mask.alpha?.length!==mask.width*mask.height||!Number.isSafeInteger(top)||!Number.isSafeInteger(bottom)||
    top<0||top>bottom||bottom>mask.height||!Number.isSafeInteger(xStart)||!Number.isSafeInteger(xEnd)||xStart<0||xStart>=xEnd||xEnd>mask.width)throw Error('BACKGROUND_PLACEMENT_ALPHA_MASK');
 const result=[];let active=new Map();
 for(let y=top;y<bottom;y++){
  const next=new Map();
  for(let x=xStart;x<xEnd;){
   while(x<xEnd&&mask.alpha[y*mask.width+x]<minAlpha)x++;
   const left=x;
   while(x<xEnd&&mask.alpha[y*mask.width+x]>=minAlpha)x++;
   if(left===x)break;
   const width=x-left,key=left+':'+width,prior=active.get(key);
   if(prior){prior.height++;next.set(key,prior);}
   else{
    const rect={x:left,y,width,height:1};
    result.push(rect);next.set(key,rect);
   }
  }
  active=next;
 }
 return result;
}
export function backgroundPropDepthMasks(depth,mask){
 const p=depth.collisionPolygon;
 const bounds=p?polygonBounds(p):{left:depth.collisionLeft,right:depth.collisionRight,top:depth.endSourceY,bottom:depth.splitSourceY};
 return {collisionRects:backgroundPropOpaqueRects(mask,Math.max(0,Math.floor(bounds.top)),Math.min(mask.height,Math.ceil(bounds.bottom)),Math.max(0,Math.floor(bounds.left)),Math.min(mask.width,Math.ceil(bounds.right))),
  frontOpaqueRects:backgroundPropOpaqueRects(mask,0,depth.splitSourceY,0,mask.width,backgroundPropFadeMinAlpha)};
}

export const backgroundPlacementMaxMaskRects=24000;
export const backgroundPlacementMaxPlanBytes=16*1024*1024;
// This transient visual state never changes the placement, collision or alpha mask.
export function createBackgroundPropOpacityTransition(){
 let from=1,to=1,value=1,elapsed=0;
 return (target,dt=0)=>{
  if(target!==to){from=value;to=target;elapsed=0;}
  if(value!==to){
   const duration=to<from ? .18 : .24;
   elapsed=Math.min(duration,elapsed+Math.max(0,Math.min(.05,dt)));
   const t=elapsed/duration;
   value=t>=1?to:from+(to-from)*t*t*(3-2*t);
  }
  return {value,active:value!==to};
 };
}

export function createBackgroundPropInteraction(row,mask){
 if(!gameplayProp(row,mask))return null;
 const prop={...row,...(row.heightBand?{heightBand:{...row.heightBand}}:{})};
 const depth=backgroundPropDepth(prop,mask.width,mask.height);
 return Object.freeze({
  depth,
  collidesWithActor:(foot,renderRow=prop,clearances=[])=>backgroundPropHitsFoot(renderRow,mask,foot,clearances),
  frontOpacityForActor:(foot,renderRow=prop)=>backgroundPropFadesAtFoot(renderRow,mask,foot)?0.5:1,
 });
}

// A fixed reference frame prevents feedback: enlarging a prop must never
// move the threshold used to decide when its perspective effect begins.
export function backgroundPropPerspective(row,width,height){
 if(!isBackgroundPlacementProp(row?.id)||!row.visible||!size(width)||!size(height)||!validBackgroundPropHeightBand(row.heightBand,height,width))return null;
 const rect=backgroundPlacementRect(row,width,height),span=320;
 // A tall custom-sized prop must not expand upward faster than the actor can rise.
 const increase=Math.min(.01,span/(3*rect.height));
 const startY=rect.top+(height-row.heightBand.start)*row.scale/100;
 return {top:startY,pivotX:rect.left+rect.width*.5,pivotY:rect.top+rect.height,span,
  scales:Array.from({length:17},(_,i)=>{const t=i/16;return 1+increase*t*t*(3-2*t);})};
}
export function backgroundPropPerspectiveScale(profile,footY){
 if(!profile||!Number.isFinite(footY)||footY>=profile.top)return 1;
 const n=profile.scales.length-1,index=Math.min(1,(profile.top-footY)/profile.span)*n;
 const a=Math.floor(index),b=Math.min(a+1,n);
 return profile.scales[a]+(profile.scales[b]-profile.scales[a])*(index-a);
}
export function backgroundPropPerspectiveRow(profile,row,footY){
 const f=backgroundPropPerspectiveScale(profile,footY);
 if(f===1)return row;
 return {...row,x:profile.pivotX+(row.x-profile.pivotX)*f,y:profile.pivotY+(row.y-profile.pivotY)*f,scale:row.scale*f};
}

// The saved placement already contains the scale. Only horizontal movement
// is layered on top, capped by the smaller side of the canvas overhang.
const farMotionFactor=.2;
const farParallaxRates=Object.freeze({sky:.005,'distant-scenery':.025});
export function backgroundFarParallax(row,width,height){
 const rate=Object.hasOwn(farParallaxRates,row?.id)?farParallaxRates[row.id]:null;
 if(rate===null||!size(width)||!size(height))return null;
 const r=backgroundPlacementRect(row,width,height);
 return {scale:1,pivotX:r.left+r.width/2,pivotY:r.top+r.height/2,
  referenceX:backgroundPlacementCanvas.width/2,rate:rate*farMotionFactor,
  maxShift:farMotionFactor*Math.max(0,Math.min(-r.left,r.left+r.width-backgroundPlacementCanvas.width))};
}
export function backgroundFarParallaxRect(profile,rect,actorX=profile?.referenceX){
 if(!profile)return rect;
 const shift=Math.min(profile.maxShift,Math.max(-profile.maxShift,-(actorX-profile.referenceX)*profile.rate));
 return {left:rect.left+shift,top:rect.top,width:rect.width,height:rect.height};
}
