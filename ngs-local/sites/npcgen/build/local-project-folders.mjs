import {createHash} from 'node:crypto';
import {closeSync,constants,createReadStream,fstatSync,lstatSync,openSync,readFileSync,readSync,
 readdirSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {Readable} from 'node:stream';

const metadataLimit=64*1024;
const png=Buffer.from([137,80,78,71,13,10,26,10]);
const uid=()=>process.getuid();
const unavailable=()=>Error('PROJECT_FOLDERS_UNAVAILABLE');
export const validProjectId=id=>typeof id==='string'&&id===id.trim()&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);

function exists(path){
 try{return lstatSync(path);}catch(e){if(e.code==='ENOENT')return null;throw e;}
}
function directory(path,mask=0o077){
 const st=exists(path);
 if(!st)return null;
 if(!st.isDirectory()||st.uid!==uid()||(st.mode&mask)||realpathSync(path)!==path)throw unavailable();
 return path;
}
function openFile(path,mask=0o077){
 let fd;
 try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
 catch(e){if(e.code==='ENOENT')return null;throw e;}
 try{
  const st=fstatSync(fd);
  if(!st.isFile()||st.uid!==uid()||st.nlink!==1||(st.mode&mask))throw unavailable();
  return {fd,st};
 }catch(error){closeSync(fd);throw error;}
}
function readMetadata(path,mask=0o077){
 if(!path)return null;
 const file=openFile(path,mask);
 if(!file)return null;
 try{if(file.st.size>metadataLimit)throw unavailable();return readFileSync(file.fd);}
 finally{closeSync(file.fd);}
}
function openIcon(path,mask=0o077){
 if(!path)return null;
 const file=openFile(path,mask);
 if(!file)return null;
 const {fd,st}=file;
 try{
  if(!Number.isSafeInteger(st.size)||st.size<8)throw unavailable();
  const h=createHash('sha256'),block=Buffer.allocUnsafe(256*1024),prefix=Buffer.alloc(8);
  let pos=0;
  while(pos<st.size){
   const count=readSync(fd,block,0,Math.min(block.length,st.size-pos),pos);
   if(!count)throw unavailable();
   if(pos<8)block.copy(prefix,pos,0,Math.min(count,8-pos));
   h.update(block.subarray(0,count));pos+=count;
  }
  validateProjectFolderFile('icon.png',prefix);
  const end=fstatSync(fd);
  if(end.size!==st.size||end.mtimeMs!==st.mtimeMs||end.ctimeMs!==st.ctimeMs)throw unavailable();
  return {...file,sha256:h.digest('hex')};
 }catch(error){closeSync(fd);throw error;}
}
export function validateProjectFolderFile(name,bytes){
 if(name==='icon.png'){
  if(!bytes.subarray(0,8).equals(png))throw unavailable();
  return;
 }
 if(bytes.length>metadataLimit)throw unavailable();
 let body;
 try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw unavailable();}
 if(!body||typeof body!=='object'||Array.isArray(body))throw unavailable();
 return body;
}


export function createLocalProjectFolders({root=join(homedir(),'Workspaces','NGS','data','project-catalog'),canonical=false}={}){
 root=resolve(root);const mask=canonical?0o022:0o077;
 const folder=id=>{
  if(!validProjectId(id))throw unavailable();
  return directory(root,mask)?directory(join(root,id),mask):null;
 };
 function headerPath(dir,name){
  if(!dir)return null;
  for(const label of ['projectMeta','info']){
   const info=directory(join(dir,label),mask);
   if(info&&exists(join(info,'project.json')))return join(info,name);
  }
  return join(dir,name);
 }
 function summary(projectId,dir){
  const bytes=readMetadata(headerPath(dir,'project.json'),mask);
  if(!bytes)return null;
  const data=validateProjectFolderFile('project.json',bytes);
  const name=[data.name,data.displayName,data.title].find(v=>typeof v==='string'&&v.trim())?.trim()??projectId;
  const icon=openIcon(headerPath(dir,'icon.png'),mask);
  if(icon)closeSync(icon.fd);
  const iconUrl=icon?'/api/project-folders/icon?'+new URLSearchParams({projectId,sha256:icon.sha256}):null;
  return {projectId,name,iconUrl,needsRefresh:false};
 }
 function list(allowed){
  if(!directory(root,mask))return [];
  return readdirSync(root).filter(id=>validProjectId(id)&&allowed(id)).sort()
   .map(id=>summary(id,folder(id))).filter(Boolean);
 }
 function icon(projectId,hash,{method='GET'}={}){
  const file=openIcon(headerPath(folder(projectId),'icon.png'),mask);
  if(!file)return null;
  let stream;
  try{
   if(file.sha256!==hash)return null;
   const headers={'Content-Type':'image/png','Content-Length':String(file.st.size),'Content-Security-Policy':"sandbox; default-src 'none'"};
   if(method==='HEAD')return new Response(null,{headers});
   stream=createReadStream(null,{fd:file.fd,start:0,end:file.st.size-1,autoClose:true});
   return new Response(Readable.toWeb(stream),{headers});
  }finally{if(!stream)closeSync(file.fd);}
 }
 return {list,icon};
}
