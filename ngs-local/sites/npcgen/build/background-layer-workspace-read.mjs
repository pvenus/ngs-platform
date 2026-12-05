import {hashReplicaBytes, readReplicaObject, replicaUnavailable} from './workspace-read-storage.mjs';
const base='cinematics/background-layer-sets',catalogPath=base+'/meta/content.json';
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const setId=v=>typeof v==='string'&&/^background\.layers\.[a-f0-9]{64}$/u.test(v);
const key=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,35}$/u.test(v);
const projectId='binari';
const invalid=(code,status)=>Object.assign(Error(code),{status});
const paths=new Set(['projectId','assetSha256']);
const roles=new Set(['original','far','middle','near','occluder']);

function validSet(s) {
 return setId(s?.id)&&typeof s.title==='string'&&s.title.trim().length>0&&s.title.length<=210&&
  Number.isSafeInteger(s.revision)&&s.revision>0&&Number.isSafeInteger(s.publishedAt)&&s.publishedAt>0&&
  typeof s.scene==='string'&&s.scene.length<=2800&&Array.isArray(s.layers)&&s.layers.length>=2&&s.layers.length<=6&&
  s.layers.every(l=>key(l?.id)&&roles.has(l.role)&&l.role!=='original'&&typeof l.direction==='string')&&
  new Set(s.layers.map(l=>l.id)).size===s.layers.length&&
  Array.isArray(s.assets)&&s.assets.length===s.layers.length+1&&s.assets.every((a,i)=>
   digest(a?.sha256)&&Number.isSafeInteger(a.bytes)&&a.bytes>=57&&a.bytes<=16*1024*1024&&
   (i===0?a.id==='original'&&a.role==='original':a.id===s.layers[i-1].id&&a.role===s.layers[i-1].role));
}
export async function backgroundLayerWorkspaceRead({query,openProject,authorize,capabilities=()=>({})}){
 const fields=[...query.keys()],asset=query.get('assetSha256');
 if(new Set(fields).size!==fields.length||fields.some(x=>!paths.has(x))||query.get('projectId')!==projectId||
  asset!==null&&!digest(asset))throw invalid('BACKGROUND_LAYER_QUERY_INVALID',400);
 await authorize(projectId);
 const p=await openProject(projectId);
 if(!p)throw replicaUnavailable();
 const catalog=await readReplicaObject(p,catalogPath,1024*1024);
 if(catalog!==null&&(catalog.schemaVersion!=='ngs.background-layer-catalog.v1'||!Array.isArray(catalog.sets)||
  catalog.sets.length>512||!catalog.sets.every(validSet)||new Set(catalog.sets.map(s=>s.id)).size!==catalog.sets.length))
  throw replicaUnavailable();
 const sets=catalog?.sets??[];
 if(asset!==null){
  const owner=sets.find(s=>s.assets.some(a=>a.sha256===asset)),row=owner?.assets.find(a=>a.sha256===asset);
  if(!row)throw invalid('BACKGROUND_LAYER_ASSET_NOT_FOUND',404);
  const bytes=await p.readBytes(base+'/'+owner.id+'/'+asset+'.png',row.bytes);
  if(!(bytes instanceof Uint8Array)||bytes.length!==row.bytes||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
  return {mime:'image/png',bytes};
 }
 const caps=await capabilities();
 return {json:{sets,createEnabled:caps?.createEnabled===true,updateEnabled:caps?.updateEnabled===true}};
}
