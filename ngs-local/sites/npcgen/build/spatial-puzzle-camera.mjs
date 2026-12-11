import {validSpatialObstacle} from './background-spatial-placement.mjs';
import {snapSpatial} from './spatial-puzzle-contract.mjs';
const rad=Math.PI/180;
// Map-camera reference for 3D authoring, not a collision or render simulation.
// Keeps the near floor edge fixed while fitting the published depth.
export function spatialPuzzleCamera(meta,plan){
 if(meta?.schema!=='ngs.background-spatial-placement'||meta.bundleId!==plan?.bundleId||
  meta.revision!==plan?.revision||meta.officialRequestId!==plan?.officialRequestId||
  meta.canvas?.width!==plan?.canvas?.width||meta.canvas?.height!==plan?.canvas?.height)return null;
 const {camera,boundary,perspective,canvas:{width,height}}=meta;
 const main=plan.layers.find(r=>r.id==='scene-props'&&r.visible);
 const far=main?.depth?Math.max(685,Math.min(height,main.depth.startY)):boundary.fallbackFar;
 const t=Math.tan(camera.fov*rad/2),a=camera.pitch*rad,near=boundary.near;
 const q=row=>(1-2*row/height)*t,d=(row,p)=>Math.sin(p)-q(row)*Math.cos(p);
 const nearDistance=camera.eyeHeight/d(near,a);
 const h=p=>nearDistance*d(near,p);
 const gz=(row,p)=>h(p)*(Math.cos(p)+q(row)*Math.sin(p))/d(row,p);
 const depth=p=>gz(far,p)-gz(near,p);
 const target=perspective.depthUnits||Math.min(depth(a),30+14*perspective.strength);
 let pitch=a;
 if(Math.abs(depth(a)-target)>.01){
  let lo=Math.max(rad,Math.atan(q(far))+.2*rad),hi=42*rad;
  for(let i=0;i<30;i++){const m=(lo+hi)/2;if(depth(m)>target)lo=m;else hi=m;}
  pitch=(lo+hi)/2;
 }
 const eyeY=h(pitch),eyeZ=camera.eyeZ+gz(near,a)-gz(near,pitch),s=Math.sin(pitch),c=Math.cos(pitch);
 const project=({x,y,z})=>{
  const dy=y-eyeY,dz=z-eyeZ,dep=-dy*s+dz*c;
  if(dep<=.2)return null;
  return {x:(.5+x/dep/(2*t*(width/height)))*width,y:(.5-(dy*c+dz*s)/dep/(2*t))*height};
 };
 const atHeight=(x,y,level)=>{
  const v=q(y),u=(2*x/width-1)*t*(width/height);
  const distance=(eyeY-level)/(s-v*c);
  return Number.isFinite(distance)&&distance>.2?{x:distance*u,y:level,z:eyeZ+distance*(c+v*s)}:null;
 };
 return {project,atHeight,ground(x,y,level){const p=atHeight(x,y,level);return p?{x:snapSpatial(p.x),y:level,z:snapSpatial(p.z)}:null;},
  frame:{left:boundary.left*width,right:boundary.right*width,near,far}};
}

// Match Unity's authored obstacle footprint: rotate in screen coordinates,
// clip to the camera's walking perimeter, then unproject the ground outline.
export function spatialObstacleFootprint(obstacle,meta,camera){
 const canvas=meta?.canvas,frame=camera?.frame;
 if(!canvas||!frame||!validSpatialObstacle(obstacle,canvas))return [];
 const {x,y,width,height,shape,angle}=obstacle,n=shape==='ellipse'?24:4;
 const c=Math.cos(angle*rad),s=Math.sin(angle*rad);
 let points=Array.from({length:n},(_,i)=>{
  const a=(shape==='box'?45+i*90:i*360/n)*rad;
  const dx=(shape==='box'?Math.sign(Math.cos(a)):Math.cos(a))*width/2;
  const dy=(shape==='box'?Math.sign(Math.sin(a)):Math.sin(a))*height/2;
  return {x:x+width/2+dx*c-dy*s,y:y+height/2+dx*s+dy*c};
 });
 for(const distance of [p=>p.x-frame.left,p=>frame.right-p.x,p=>p.y-frame.far,p=>frame.near-p.y]){
  points=points.flatMap((p,i)=>{
   const next=points[(i+1)%points.length],a=distance(p),b=distance(next),row=a>=0?[p]:[];
   if(a*b<0){const t=a/(a-b);row.push({x:p.x+t*(next.x-p.x),y:p.y+t*(next.y-p.y)});}
   return row;
  });
 }
 return points.length>=3?points:[];
}
