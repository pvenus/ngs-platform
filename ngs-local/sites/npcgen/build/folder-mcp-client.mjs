/** Transport-neutral folder tool contract for local NGS and approved hosted transport. */
import {cinematicDirectScope,backgroundDirectScope,mapStartScope,mapWorkspaceSyncFolder} from './replica-whole-file-wire.mjs';
export {cinematicDirectScope,backgroundDirectScope,nestedCatalogScope,directCatalogRoot,scopeStoragePath,scopeContains} from './replica-whole-file-wire.mjs';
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
 const folders=async(scope,{motionPresetScopes=false,catalogScopes=false,actorScopes=false,backgroundLayerScopes=false,propAssemblyScopes=false,mapStartScopes=false}={})=>{
  if(catalogScopes===3&&mapStartScopes){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:3,mapStartScopes:true,
    ...(propAssemblyScopes?{propAssemblyScopes:true}:{}),...(backgroundLayerScopes?{backgroundLayerScopes:true}:{}),...(actorScopes?{actorScopes:true}:{})});}
   catch{/* Previous source does not expose start-map placement. */}
  }
  if(catalogScopes===3&&propAssemblyScopes){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:3,propAssemblyScopes:true,
    ...(backgroundLayerScopes?{backgroundLayerScopes:true}:{}),...(actorScopes?{actorScopes:true}:{})});}
   catch{/* Old source; do not prune a previously synced assembly-prop scope. */}
  }
  if(catalogScopes===3&&backgroundLayerScopes){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:3,backgroundLayerScopes:true,...(actorScopes?{actorScopes:true}:{})});}
   catch{/* The previous source did not advertise the layer catalog. */}
  }
  if(catalogScopes===3&&actorScopes){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:3,actorScopes:true});}
   catch{/* A pre-Actor PDS supports only the original discovery. */}
  }
  if(catalogScopes===3){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:3});}
   catch{/* Fall back only during discovery. */}
  }
  if(catalogScopes===2||catalogScopes===3){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:2});}
   catch{/* Existing catalog version only. */}
  }
  if(catalogScopes){
   try{return await call('npc_project_sync_folders',{scope,catalogScopes:true});}
   catch{/* Older PDS: negotiate the previous motion-only discovery next. */}
  }
  if(motionPresetScopes){
   try{return await call('npc_project_sync_folders',{scope,motionPresetScopes:true});}
   catch{/* A legacy PDS only accepts the original read-only discovery arguments. */}
  }
  return call('npc_project_sync_folders',{scope});
 };
 async function compare(scope,files,{includeDeleted=false,folder,excludeStoryDocuments=false}={}){
  if(typeof includeDeleted!=='boolean')throw rpcError();
  const params={scope,files,...(includeDeleted?{includeDeleted:true}:{}),...(folder===undefined?{}:{folder}),...(excludeStoryDocuments?{excludeStoryDocuments:true}:{})};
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


// Negotiated layouts share the same routing/digest contracts across Local,
 // Space and Viewer. Child enumeration is shallow and catalog files land last.
const under=(folder,root)=>folder===root||folder.startsWith(root+'/');
export const motionPresetFolder=folder=>under(folder,'motion-presets');
const layoutRules=[
 {root:'ui-assets',marker:'ui-assets/meta',level:3,cleanup:[]},
 {root:'motion-presets',marker:'motion-presets/meta',level:'motion',cleanup:['motion-presets/assets','motion-presets/presets']},
 {root:'cinematics',marker:'cinematics/meta',level:'catalog',cleanup:[...['scene-index','sources','results','sequences'].map(x=>'cinematics/'+x),cinematicDirectScope]},
 {root:'cinematics/background-archive',marker:'cinematics/background-archive/meta',level:2,cleanup:[backgroundDirectScope]},
 ...['maps','assemblies','assembly-props'].map(name=>({root:'cinematics/'+name,marker:'cinematics/'+name+'/meta',level:3,cleanup:[]})),
 {root:'background-layers',marker:'background-layers/meta',level:3,cleanup:[]},
 {root:'props',marker:'props/meta',level:2,cleanup:[]},
 {root:'ui/assets',marker:'ui/assets/meta',level:'catalog',cleanup:[]},
 {root:'ui/titles',marker:'ui/titles/meta',level:'catalog',cleanup:[]},
 ...['maps','assemblies','titles'].map(root=>({root,marker:root+'/meta',level:3,cleanup:[],independent:true})),
];
export function catalogSyncScopes(source,destination,{motionPresetScopes=false,catalogScopes=false}={}){
 let combined=[...new Set([...source,...destination])];
 const remove=root=>{combined=combined.filter(folder=>!under(folder,root));};
 for(const rule of layoutRules){
  const {root,marker,level}=rule;
  if(rule.independent&&!source.includes(marker)&&!destination.includes(marker)){
   if(root==='maps'&&(source.includes(mapWorkspaceSyncFolder)||destination.includes(mapWorkspaceSyncFolder))){
    remove(root);
    if(Number(catalogScopes)>=level)combined.push(mapWorkspaceSyncFolder);
   }
   continue;
  }
  const canonical=source.includes(marker),wasCanonical=destination.includes(marker);
  if(!canonical&&!wasCanonical){
   const independentlyGranted=Number(catalogScopes)>=3&&root==='cinematics'?
    ['maps','assemblies','actors','character-designs','assembly-props','map-start'].filter(name=>[...source,...destination].includes('cinematics/'+name+(['actors','character-designs','map-start'].includes(name)?'':'/meta'))):[];
   combined=combined.filter(folder=>!under(folder,root)||folder===root&&!independentlyGranted.length||
    independentlyGranted.some(name=>under(folder,'cinematics/'+name)));
  }else if(!canonical||!(typeof level==='number'?Number(catalogScopes)>=level:catalogScopes||level==='motion'&&motionPresetScopes)){
   remove(root);
  }else{
   combined=combined.filter(folder=>folder!==root);
   for(const direct of rule.cleanup.filter(x=>x.endsWith('/@root')))if(!combined.includes(direct))combined.push(direct);
  }
 }
 if(catalogScopes&&combined.some(f=>f.startsWith('scenes/')))combined=combined.filter(f=>f!=='scenes');
 if(Number(catalogScopes)<3)remove(mapStartScope);
 const sourceUi=source.some(f=>f==='ui/assets/meta'||f==='ui/titles/meta');
 const destUi=destination.some(f=>f==='ui/assets/meta'||f==='ui/titles/meta');
 if(sourceUi||destUi){
  combined=combined.filter(folder=>folder!=='ui');
  if(!catalogScopes)remove('ui');
 }else combined=combined.filter(folder=>!under(folder,'ui')||folder==='ui');
 return combined;
}
export const motionPresetSyncScopes=catalogSyncScopes;
export function orderSyncScopes(values){
 const folders=[...new Set(values)].sort();
 // Complete the canonical header folder before retiring its older alias.
 if(folders.includes('projectMeta')&&folders.includes('info')){
  folders.splice(folders.indexOf('projectMeta'),1);
  folders.splice(folders.indexOf('info'),0,'projectMeta');
 }
 for(const {root,marker,cleanup} of [...layoutRules,...['concept','npcs'].map(root=>({root,marker:root+'/meta',cleanup:[]}))]){
  if(!folders.includes(marker))continue;
  const prefix=root+'/';
  const ordered=folders.filter(folder=>folder.startsWith(prefix)&&folder!==marker&&!cleanup.includes(folder));
  ordered.push(marker,...cleanup.filter(folder=>folders.includes(folder)));
  const first=folders.findIndex(folder=>folder.startsWith(prefix));
  for(let i=folders.length-1;i>=first;i--)if(folders[i].startsWith(prefix))folders.splice(i,1);
  folders.splice(first,0,...ordered);
 }
 // A moved scene must be copied before its old path is cleaned up.
 if(folders.some(folder=>folder.startsWith('scenes/'))){
  const old=folders.findIndex(folder=>under(folder,'cinematics'));
  if(old!==-1){
   const moved=folders.filter(folder=>folder.startsWith('scenes/'));
   for(let i=folders.length-1;i>=0;i--)if(folders[i].startsWith('scenes/'))folders.splice(i,1);
   folders.splice(old,0,...moved);
  }
 }
 return folders;
}
