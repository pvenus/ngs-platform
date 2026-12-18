// Side-effect-free NGS placement compilation. Network and output destination are injected by the exporter.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {
 backgroundPlacementRenderPlan,backgroundPropDepthMasks,backgroundPropOpaqueRects,
 backgroundFullCollisionMinAlpha,backgroundPlacementMaxMaskRects,backgroundPlacementMaxPlanBytes,
} from './ngs-map-contract/background-layer-placement-contract.mjs';
import {splitBackgroundPlacementMetadata} from './ngs-map-contract/background-placement-metadata.mjs';
import {decodeBackgroundPropMask} from './ngs-map-contract/prop-package-contract.mjs';

const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const pngSignature=Buffer.from('89504e470d0a1a0a','hex');
const input=JSON.parse(await new Promise((resolve,reject)=>{
 let chunks='';process.stdin.setEncoding('utf8');
 process.stdin.on('data',chunk=>chunks+=chunk).on('end',()=>resolve(chunks)).on('error',reject);
}));
const {binding,reference,response,presentation,folder}=input;
const {set,placement}=response;
const plan=backgroundPlacementRenderPlan(set,placement);
check(plan&&plan.bundleId===binding.bundleId&&plan.revision===binding.placementRevision&&
 plan.officialRequestId===binding.placementOfficialRequestId&&placement.source.sha256===reference.sourceSha256,
 'The published map layout does not match the assembly pin.');
const metadata=splitBackgroundPlacementMetadata(placement,plan,presentation);
if(Object.hasOwn(response,'placementMeta'))
 check(isDeepStrictEqual(response.placementMeta,metadata),'Published 3D map settings changed or are inconsistent.');
if(folder){
 for(const layer of plan.layers){
  const b=await readFile(join(folder,layer.png));
  check(b.length===layer.bytes&&createHash('sha256').update(b).digest('hex')===layer.sha256&&
   b.subarray(0,8).equals(pngSignature)&&b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'&&
   b.readUInt32BE(16)===layer.imageWidth&&b.readUInt32BE(20)===layer.imageHeight,'PNG pin, type or size mismatch: '+layer.id);
  if(!(layer.visible&&layer.clip&&(layer.depth||layer.fullCollision)))continue;
  const mask=await decodeBackgroundPropMask(b,layer.imageWidth,layer.imageHeight);
  if(layer.depth)Object.assign(layer.depth,backgroundPropDepthMasks(layer.depth,mask));
  else layer.fullCollision=backgroundPropOpaqueRects(mask,0,mask.height,0,mask.width,backgroundFullCollisionMinAlpha);
  check((layer.depth?.collisionRects??layer.fullCollision??[]).length<=backgroundPlacementMaxMaskRects&&
   (layer.depth?.frontOpaqueRects??[]).length<=backgroundPlacementMaxMaskRects,'Collision geometry too complex: '+layer.id);
 }
}
check(Buffer.byteLength(JSON.stringify(plan))<=backgroundPlacementMaxPlanBytes,'Placement plan too large.');
process.stdout.write(JSON.stringify({plan,spatial:metadata.spatial})+'\n');
