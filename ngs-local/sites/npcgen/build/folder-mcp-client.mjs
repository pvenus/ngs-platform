/** Transport-neutral folder tool contract for local NGS and approved hosted transport. */
const maxManifest=16*1024*1024,maxEntries=32768,maxChunk=1024*1024;
const responseBytes=64*1024*1024; // metadata JSON can include both structured and textual MCP results
const rpcError=()=>Error('FOLDER_MCP_UNAVAILABLE');

function decodedBase64(encoded){
 if(typeof encoded!=='string'||encoded.length>Math.ceil(maxChunk/3)*4)throw rpcError();
 let binary;
 try{binary=atob(encoded);}catch{throw rpcError();}
 if(binary.length>maxChunk||btoa(binary)!==encoded)throw rpcError();
 const raw=new Uint8Array(binary.length);
 for(let i=0;i<raw.length;i++)raw[i]=binary.charCodeAt(i);
 return raw;
}

export function createFolderMcpClient({call}){
 const discover=()=>call('npc_project_folders_list',{});
 const folders=async(scope,{motionPresetScopes=false}={})=>{
  if(motionPresetScopes){
   try{return await call('npc_project_sync_folders',{scope,motionPresetScopes:true});}
   catch{/* A legacy PDS only accepts the original read-only discovery arguments. */}
  }
  return call('npc_project_sync_folders',{scope});
 };
 async function compare(scope,files,{includeDeleted=false,folder}={}){
  if(typeof includeDeleted!=='boolean')throw rpcError();
  const params={scope,files,...(includeDeleted?{includeDeleted:true}:{}),...(folder===undefined?{}:{folder})};
  if(files.length>maxEntries||new TextEncoder().encode(JSON.stringify(params)).byteLength>maxManifest)throw rpcError();
  return call('npc_folders_compare',params,{limit:responseBytes});
 }
 function file(scope,path,sha256,size){
  let offset=0;
  const body=new ReadableStream({
   async pull(controller){
    try{
     const row=await call('npc_folder_file_chunk',{scope,path,sha256,offset});
     if(!row||Object.keys(row).sort().join(',')!=='base64,nextOffset,offset,path,scope,sha256,size'
      ||row.scope!==scope||row.path!==path||row.sha256!==sha256||row.size!==size||row.offset!==offset)throw rpcError();
     const bytes=decodedBase64(row.base64),end=offset+bytes.byteLength;
     if(row.nextOffset!==(end===size?null:end)||end>size||end<size&&bytes.length===0)throw rpcError();
     if(bytes.length)controller.enqueue(bytes);
     if(row.nextOffset===null)controller.close();
     else offset=row.nextOffset;
    }catch(error){controller.error(error);}
   },
  },{highWaterMark:0});
  return {headers:{get:name=>name==='content-length'?String(size):null},body};
 }
 return {discover,folders,compare,file};
}


// Concept items are independent scopes. The bare domain covers its direct
// files only; publish its catalog after all item scopes in this round.
export const nestedCatalogScope=v=>typeof v==='string'&&/^(?:concept|npcs|motion-presets)\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(v);
export const scopeContains=(path,scope)=>scope===undefined||(scope===''?!path.includes('/'):
 ['concept','npcs'].includes(scope)?path.startsWith(scope+'/')&&!path.slice(scope.length+1).includes('/'):path.startsWith(scope+'/'));
export const motionPresetFolder=folder=>folder==='motion-presets'||folder.startsWith('motion-presets/');
export function motionPresetSyncScopes(source,destination,{motionPresetScopes=false}={}){
 const combined=[...source,...destination];
 if(!source.includes('motion-presets/meta')){
  const destinationAlreadyCanonical=destination.includes('motion-presets/meta');
  return combined.filter(folder=>!motionPresetFolder(folder)||!destinationAlreadyCanonical&&folder==='motion-presets');
 }
 if(!motionPresetScopes)return combined.filter(folder=>!motionPresetFolder(folder));
 // Keep a legacy replica readable until new item folders AND its new
 // index have landed. Cleanup can only target exact former subtrees.
 return combined.filter(folder=>folder!=='motion-presets');
}
export function orderSyncScopes(values){
 const folders=[...new Set(values)].sort();
 const motion='motion-presets/';
 const catalog=folders.indexOf(motion+'meta');
 if(catalog>=0){
  const cleanup=[motion+'assets',motion+'presets'];
  const ordered=folders.filter(folder=>folder.startsWith(motion)&&folder!==motion+'meta'&&!cleanup.includes(folder));
  ordered.push(motion+'meta',...cleanup.filter(folder=>folders.includes(folder)));
  const first=folders.findIndex(folder=>folder.startsWith(motion));
  for(let i=folders.length-1;i>=first;i--)if(folders[i].startsWith(motion))folders.splice(i,1);
  folders.splice(first,0,...ordered);
 }
 for(const domain of ['concept','npcs']){
  const last=folders.indexOf(domain+'/meta');
  if(last<0)continue;
  folders.splice(last,1);
  let tail=folders.findIndex(f=>f>domain+'/'&&!f.startsWith(domain+'/'));
  if(tail<0)tail=folders.length;
  folders.splice(tail,0,domain+'/meta');
 }
 return folders;
}
