/** Authoritative spatial view of an existing published background placement. */
export const backgroundSpatialSchema='ngs.background-spatial-placement';
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
const finite=Number.isFinite;
export function validSpatialObstacle(o,canvas){
 return o!=null&&['box','ellipse'].includes(o.shape)&&[o.x,o.y,o.width,o.height,o.angle].every(finite)
  &&o.x>=0&&o.y>=0&&o.width>0&&o.height>0&&o.x+o.width<=canvas.width&&o.y+o.height<=canvas.height&&Math.abs(o.angle)<=180;
}
export function backgroundSpatialPlacement(plan,{obstacles,perspective=null}={}){
 const {bundleId,revision,officialRequestId,canvas,layers}=plan??{};
 if(!bundleId||!Number.isInteger(revision)||!officialRequestId||canvas?.width!==2560||canvas?.height!==1440||!Array.isArray(layers))
  throw new Error('BACKGROUND_SPATIAL_SOURCE_INVALID');
 const list=obstacles??[];
 if(!Array.isArray(list)||list.length>64||!list.every(o=>validSpatialObstacle(o,canvas)))throw new Error('BACKGROUND_SPATIAL_OBSTACLE_INVALID');
 const authored=plan.actorPerspective;
 // Existing 2D scale values are import hints, never a second sprite-scale table.
 const near=authored?.start?.scale,far=authored?.end?.scale;
 const strength=finite(near)&&near>0&&finite(far)?clamp((1-far/near)/.72,0,1):.8;
 const control=perspective??{strength,depthUnits:0};
 if(!finite(control.strength)||control.strength<0||control.strength>1||!finite(control.depthUnits)||control.depthUnits<0||control.depthUnits>72||(control.depthUnits>0&&control.depthUnits<8))
  throw new Error('BACKGROUND_SPATIAL_PERSPECTIVE_INVALID');
 return {
  schema:backgroundSpatialSchema,bundleId,revision,officialRequestId,canvas:{width:canvas.width,height:canvas.height},
  camera:{pitch:2,fov:31.018127,eyeHeight:2.927711,eyeZ:-14.407089},
  perspective:{strength:control.strength,depthUnits:control.depthUnits},
  boundary:{left:.025,right:.975,near:1460,fallbackFar:830},
  props:layers.filter(x=>['scene-props','left-foreground-props','right-foreground-props'].includes(x.id))
   .map(x=>({id:x.id,height:x.id==='scene-props'?2.4:.58,setsDepth:x.id==='scene-props',contact:x.depth?'authoredBand':'opaqueBase'})),
  obstacles:list.map(o=>({shape:o.shape,x:o.x,y:o.y,width:o.width,height:o.height,angle:o.angle})),
 };
}
