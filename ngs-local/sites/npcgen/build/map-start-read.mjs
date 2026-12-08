import {mapStartPath,mapStartSchema,mapStartExpected,validMapStartContent,mapPortalSchema,validMapPortalContent} from './map-start-contract.mjs';
import {projectMapLayerSnapshot} from './map-layer-source.mjs';
import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';

export {mapStartPath};
const base='cinematics/map-start';
const fail=(status,message)=>Object.assign(Error(message),{status});
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);

export async function mapStartRead({query,openProject,authorize}){
 const keys=[...query.keys()],asset=query.get('image'),portals=query.get('portals');
 if(query.get('projectId')!=='binari'||new Set(keys).size!==keys.length||
  keys.some(k=>!['projectId','image','portals'].includes(k))||asset!==null&&!sha(asset)||portals!==null&&(portals!=='1'||asset!==null))throw fail(400,'MAP_START_QUERY_INVALID');
 await authorize('binari');
 const project=await openProject('binari');
 if(!project)throw replicaUnavailable();
 if(portals!==null){
  const state=await readReplicaObject(project,base+'/portals.json',64*1024);
  if(state!==null&&(state.schemaVersion!==mapPortalSchema||state.projectId!=='binari'||state.revision===0||
   !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||!validMapPortalContent(state.content)))throw replicaUnavailable();
  return {json:{mapPortals:state}};
 }
 const state=await readReplicaObject(project,base+'/placement.json',512*1024);
 if(state===null){
  if(asset!==null)throw fail(404,'MAP_START_IMAGE_NOT_FOUND');
  return {json:{startMap:null}};
 }
 if(state.schemaVersion!==mapStartSchema||state.projectId!=='binari'||state.revision===0||
  !mapStartExpected({revision:state.revision,officialRequestId:state.officialRequestId})||!validMapStartContent(state.content)||
  !state.snapshots||Object.keys(state.snapshots).length!==state.content.layers.length)throw replicaUnavailable();
 const imageSizes=new Map();
 for(const pin of state.content.layers){
  const snapshot=state.snapshots[pin.bundleId];
  const layer=projectMapLayerSnapshot(snapshot,pin);
  if(!layer||typeof snapshot.title!=='string'||!snapshot.title.trim())throw replicaUnavailable();
  for(const item of layer.plan.layers){
   if(imageSizes.has(item.sha256)&&imageSizes.get(item.sha256)!==item.bytes)throw replicaUnavailable();
   imageSizes.set(item.sha256,item.bytes);
  }
 }
 if(asset===null)return {json:{startMap:state}};
 const size=imageSizes.get(asset);
 if(!size)throw fail(404,'MAP_START_IMAGE_NOT_FOUND');
 const bytes=await project.readBytes(base+'/images/'+asset+'.png',size);
 if(!(bytes instanceof Uint8Array)||bytes.length!==size||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
 return {mime:'image/png',bytes};
}
