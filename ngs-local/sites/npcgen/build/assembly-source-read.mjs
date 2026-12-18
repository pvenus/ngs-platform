import {hashReplicaBytes,replicaUnavailable,validWorkspacePath} from './workspace-read-storage.mjs';

export const assemblySourcePath='/api/assembly-source';
const official='request[.]official[.][0-9a-f]{64}';
const name='[A-Za-z0-9][A-Za-z0-9._-]{0,127}';
const sha=/^[0-9a-f]{64}$/u;
const patterns=[
 ['cinematics',`actors/${official}/metadata[.]json`],
 ['cinematics',`stories/${official}/overview/metadata[.]json`],
 ['cinematics',`stories/${official}/dialogues/${official}/(?:metadata[.]json|dialogue[.]md)`],
 ['cinematics',`stories/(?:${official}/)?directions/${official}/(?:metadata[.]json|source[.]png)`],
 ['audio',`(?:bgm|effect)/${official}/audio[.]wav`],
 ['props',`prop-documents/${official}/overview/metadata[.]json`],
 ['props',`props/${name}/(?:metadata[.]json|releases/[1-9][0-9]{0,15}/manifest[.]json|assets/[0-9a-f]{64}[.]png)`],
 ['npcs',`npcs/${name}/spritesheets/${official}/(?:n|ne|e|se|s|sw|w|nw)/quarter/(?:metadata[.]json|frames/raw-[0-9]{1,5}[.]png)`],
 ['npcs',`npcs/${name}/assets/portraits(?:/${name}){0,6}/${name}[.]png`],
].map(([resource,pattern])=>[resource,new RegExp('^'+pattern+'$','u')]);
const portraitRoot=new RegExp('^npcs/'+name+'/assets/portraits$','u');
const fault=(message,status)=>Object.assign(Error(message),{status});

export async function assemblySourceRead({query,openProject,authorize}){
 const id=query.get('projectId'),file=query.get('path'),digest=query.get('sha256'),view=query.get('view');
 const keys=[...query.keys()];
 const media=typeof file==='string'&&/[.](png|wav)$/u.test(file);
 const listed=view==='portrait-files';
 const resource=listed&&portraitRoot.test(file??'')?'npcs':patterns.find(([,p])=>p.test(file??''))?.[0];
 if(id!=='binari'||!validWorkspacePath(file)||file.length>512||!resource||
    keys.length!==new Set(keys).size||keys.some(k=>!['projectId','path','sha256','view'].includes(k))||
    view!==null&&!listed||listed&&(!portraitRoot.test(file)||!sha.test(digest??''))||
    !listed&&(media?typeof digest!=='string'||!sha.test(digest):digest!==null))
  throw fault('ASSEMBLY_SOURCE_QUERY_INVALID',400);
 // Assembly read permission is not a grant to read the referenced resource.
 if(await authorize(id,'assembly')===false||await authorize(id,resource)===false)
  throw fault('PROJECT_OR_RESOURCE_DENIED',403);
 const project=await openProject(id);
 if(!project)throw replicaUnavailable();
 if(listed){
  const files=[];let visited=0;
  async function walk(dir,depth){
   if(depth>6)return;
   for(const row of await project.listChildren(dir)){
    if(++visited>4096)throw replicaUnavailable();
    const path=dir+'/'+row.name;
    if(!validWorkspacePath(path))continue;
    if(row.kind==='directory')await walk(path,depth+1);
    if(row.kind==='file'&&patterns.at(-1)[1].test(path)){
     const indexed=row.sha256??(await project.head(path))?.sha256;
     const bytes=indexed===undefined?await project.readBytes(path,32*1024*1024):null;
     if(indexed===digest||bytes&&await hashReplicaBytes(bytes)===digest)files.push(path);
    }
   }
  }
  await walk(file,0);
  return {json:{files:files.sort()}};
 }
 const max=media?32*1024*1024:16*1024*1024;
 const bytes=await project.readBytes(file,max);
 if(bytes===null)throw fault('ASSEMBLY_SOURCE_NOT_FOUND',404);
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>max)throw replicaUnavailable();
 if(media&&await hashReplicaBytes(bytes)!==digest)throw fault('ASSEMBLY_SOURCE_DIGEST_MISMATCH',409);
 return {bytes,mime:'application/octet-stream'};
}
