import {hashReplicaBytes,readReplicaObject,replicaUnavailable} from './workspace-read-storage.mjs';
import {exact,revision,propAssemblyId,propAssemblyOfficialId,propAssemblyDigest,propAssemblySubtree,propAssemblyCatalogSchema,
 propAssemblyName,propAssemblyRequirements,propAssemblyKinds,validPropAssemblyReference} from './prop-assembly-contract.mjs';
const err=(message,status)=>Object.assign(Error(message),{status});
const maxAssetBytes=16*1024*1024;
const dim=value=>Number.isSafeInteger(value)&&value>=1&&value<=8192;
const isAsset=(a,id)=>a?.id===id&&a.role===id&&propAssemblyDigest(a.sha256)&&dim(a.width)&&dim(a.height)&&
 Number.isSafeInteger(a.bytes)&&a.bytes>=57&&a.bytes<=maxAssetBytes;
export function validPropAssemblyRow(row){
 const pending=row?.status==='saving'||row?.status==='running'||row?.status==='failed'||row?.status==='blocked'||row?.status==='cancelled';
 return propAssemblyId(row?.id)&&propAssemblyName(row.name)&&propAssemblyRequirements(row.requirements)&&Object.hasOwn(propAssemblyKinds,row.propKind)&&
   validPropAssemblyReference(row.reference)&&revision(row.revision)&&propAssemblyOfficialId(row.officialRequestId)&&revision(row.publishedAt)&&
   (pending||row.status===undefined||row.status==='published')&&Array.isArray(row.assets)&&
   (pending?row.assets.length===1:row.assets.length===2)&&isAsset(row.assets[0],'original')&&
   (pending||isAsset(row.assets[1],'sprite-sheet'));
}
const rowOrder=(a,b)=>b.publishedAt-a.publishedAt||b.revision-a.revision||a.id.localeCompare(b.id);
export async function propAssemblyWorkspaceRead({query,openProject,authorize,capabilities=()=>({})}){
 const fields=[...query.keys()],projectId=query.get('projectId'),asset=query.get('assetSha256'),id=query.get('itemId');
 if(projectId!=='binari'||new Set(fields).size!==fields.length||!fields.every(k=>['projectId','assetSha256','itemId'].includes(k))||
   (!!id!==!!asset)||id!==null&&!propAssemblyId(id)||asset!==null&&!propAssemblyDigest(asset))throw err('PROP_ASSEMBLY_QUERY_INVALID',400);
 await authorize(projectId);
 const p=await openProject(projectId);
 if(!p)throw replicaUnavailable();
 const catalog=await readReplicaObject(p,propAssemblySubtree+'/meta/content.json',1024*1024);
 const rows=[];
 const syncingItemIds=[];
 if(catalog!==null){
  const {schemaVersion,itemIds,entries}=catalog;
  if(schemaVersion!==propAssemblyCatalogSchema||!Array.isArray(itemIds)||itemIds.length>512||new Set(itemIds).size!==itemIds.length||
   !exact(entries,itemIds)||!itemIds.every(v=>propAssemblyId(v)&&propAssemblyDigest(entries[v]?.sha256)))throw replicaUnavailable();
  if(id!==null&&!itemIds.includes(id))throw err('PROP_ASSEMBLY_ASSET_NOT_FOUND',404);
  const selected=id===null?itemIds:[id], decoder=new TextDecoder('utf-8',{fatal:true});
  for(let i=0;i<selected.length;i+=8){
   const checked=await Promise.all(selected.slice(i,i+8).map(async id=>{
    try{
     const bytes=await p.readBytes(propAssemblySubtree+'/'+id+'/source.json',64*1024);
     if(!(bytes instanceof Uint8Array)||bytes.length>64*1024||await hashReplicaBytes(bytes)!==entries[id].sha256)return null;
     const row=JSON.parse(decoder.decode(bytes));
     return validPropAssemblyRow(row)&&row.id===id?row:null;
    }catch{return null;}
   }));
   for(const [index,row] of checked.entries()){if(row)rows.push(row);else syncingItemIds.push(selected[i+index]);}
  }
 }
 if(asset!==null){
  if(syncingItemIds.length)throw replicaUnavailable();
  const resource=rows[0]?.assets.find(a=>a.sha256===asset);
  if(!resource)throw err('PROP_ASSEMBLY_ASSET_NOT_FOUND',404);
  const bytes=await p.readBytes(propAssemblySubtree+'/'+id+'/'+asset+'.png',resource.bytes);
  if(!(bytes instanceof Uint8Array)||bytes.length!==resource.bytes||await hashReplicaBytes(bytes)!==asset)throw replicaUnavailable();
  return {mime:'image/png',bytes};
 }
 const flags=await capabilities();
 return {json:{items:rows.sort(rowOrder),syncing:syncingItemIds.length,syncingItemIds,createEnabled:flags?.createEnabled===true,updateEnabled:flags?.updateEnabled===true,deleteEnabled:flags?.deleteEnabled===true}};
}
