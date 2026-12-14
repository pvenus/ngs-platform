/** Read exact published R2/Filex replica files; never browse mutable staging or local authoring paths. */
import {validTitlePublication,titleGroup} from './title-contract.mjs';
import {uiId,uiKind,uiSha,uiText,uiPath,uiMaxPng} from './ui-asset-contract.mjs';
import {hashReplicaBytes,readReplicaObject,workspaceItemIds,replicaUnavailable} from './workspace-read-storage.mjs';
const fail=(message,status)=>Object.assign(Error(message),{status});
const root='ui-assets';
const bounded=(n,max)=>Number.isSafeInteger(n)&&n>=1&&n<=max;
const png=[137,80,78,71,13,10,26,10];
export async function uiFolderCatalog(project,group){
 if(!['assets','titles'].includes(group))throw replicaUnavailable();
 const m=await readReplicaObject(project,(group==='assets'?root:'ui/'+group)+'/meta/content.json');
 if(m===null)return null; // Installed flat group views still work before bootstrap.
 const ids=m.itemIds,entries=m.entries;
 if(Object.keys(m).length!==4||m.schemaVersion!=='ngs.ui-folder-catalog.v1'||m.group!==group||
  !Array.isArray(ids)||ids.length>4096||!entries||typeof entries!=='object'||Array.isArray(entries)||
  Object.keys(entries).length!==ids.length||ids.some((id,i)=>!uiId(id)||i>0&&ids[i-1]>=id||
   !Object.hasOwn(entries,id)||!entries[id]||Object.keys(entries[id]).length!==1||!uiSha(entries[id].sha256)))
  throw replicaUnavailable();
 return m;
}
export async function uiFolderMetadata(project,path,max,pin){
 if(!pin)return readReplicaObject(project,path,max);
 const raw=await project.readBytes(path,max);
 if(!(raw instanceof Uint8Array)||raw.length>max||await hashReplicaBytes(raw)!==pin.sha256)throw replicaUnavailable();
 try{
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  if(value&&typeof value==='object'&&!Array.isArray(value))return value;
 }catch{}
 throw replicaUnavailable();
}
const details=(id,r)=>{
 if(!r||r.schemaVersion!=='ngs.ui-asset-result.v1'||r.projectId!=='binari'||r.officialRequestId!==id||!uiKind(r.kind)||
  !uiText(r.title,120)||!uiSha(r.sha256)||!bounded(r.bytes,uiMaxPng)||!bounded(r.width,4096)||!bounded(r.height,4096)||
  !(r.origin==='manual'&&r.designSha256===null||r.origin==='imagegen'&&uiSha(r.designSha256)))return null;
 const url=uiPath+'?'+new URLSearchParams({projectId:'binari',id,sha256:r.sha256});
 return {id,title:r.title,kind:r.kind,sha256:r.sha256,bytes:r.bytes,width:r.width,height:r.height,origin:r.origin,designSha256:r.designSha256,url};
};
async function asset(project,id,catalog){
 if(catalog&&!Object.hasOwn(catalog.entries,id))return null;
 const manifest=await uiFolderMetadata(project,root+'/'+id+'/manifest.json',16*1024,catalog?.entries[id]);
 if(manifest===null)return null;
 const row=details(id,manifest);
 if(!row)throw replicaUnavailable();
 const h=await project.head(root+'/'+id+'/asset.png');
 if(h?.size===row.bytes)return row;
 if(catalog)throw replicaUnavailable();
 return null;
}
async function currentTitlePins(project){
 // Only attest eligibility when the authoritative published title index and
 // all current title metadata are present together in this replica.
 const catalog=await uiFolderCatalog(project,'titles');
 if(!catalog)return null;
 const pins=new Set();
 for(let i=0;i<catalog.itemIds.length;i+=8){
  const ids=catalog.itemIds.slice(i,i+8);
  const titles=await Promise.all(ids.map(async id=>{
   const row=await uiFolderMetadata(project,titleGroup+'/'+id+'/metadata.json',32*1024,catalog.entries[id]);
   if(!validTitlePublication(row,id))throw replicaUnavailable();
   return row.content;
  }));
  for(const {logo,buttons} of titles){
   if(logo)pins.add(logo.id);
   for(const button of buttons)if(button.asset)pins.add(button.asset.id);
  }
 }
 return pins;
}
export async function uiWorkspaceRead({query,openProject,authorize}){
 const id=query.get('id'),expected=query.get('sha256'),fields=[...query.keys()];
 if(query.get('projectId')!=='binari'||(id!==null&&!uiId(id))||
  (expected!==null&&(!uiSha(expected)||id===null))||
  new Set(fields).size!==fields.length||fields.some(k=>!['projectId','id','sha256'].includes(k)))throw fail('NGS_UI_QUERY_INVALID',400);
 if(await authorize('binari','ui-assets')===false)throw fail('PROJECT_OR_RESOURCE_DENIED',403);
 const project=await openProject('binari');
 if(!project)throw replicaUnavailable();
 const catalog=await uiFolderCatalog(project,'assets');
 if(id){
  const row=await asset(project,id,catalog);
  if(!row||expected!==null&&row.sha256!==expected)throw fail('NGS_UI_ASSET_NOT_FOUND',404);
  if(expected===null)return {json:{asset:row}};
  const data=await project.readBytes(root+'/'+id+'/asset.png',row.bytes);
  if(!(data instanceof Uint8Array)||data.length!==row.bytes||data.length<33||!png.every((v,i)=>data[i]===v)||await hashReplicaBytes(data)!==expected)throw replicaUnavailable();
  const header=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if(header.getUint32(16)!==row.width||header.getUint32(20)!==row.height||data[24]!==8||data[25]!==6)throw replicaUnavailable();
  return {bytes:data,mime:'image/png'};
 }
 const ids=catalog?[...catalog.itemIds].reverse():(await workspaceItemIds(project,root,true)).filter(uiId).reverse();
 const assets=[];
 const pins=catalog?await currentTitlePins(project).catch(()=>null):null;
 for(let i=0;i<ids.length;i+=8)assets.push(...(await Promise.all(ids.slice(i,i+8).map(id=>asset(project,id,catalog)))).filter(Boolean));
 if(pins)for(const row of assets)if(!pins.has(row.id))row.deleteExpected={sha256:catalog.entries[row.id].sha256};
 return {json:{projectId:'binari',assets}};
}
