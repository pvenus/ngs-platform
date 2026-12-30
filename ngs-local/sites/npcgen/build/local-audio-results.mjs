/** Read the active PDS replica only. No request, worker, or archive access. */
import {audioIndexQuery,parseAudioCursor,audioCursor,audioPageSize,audioTtsResultLocation,audioTtsVoiceSummary,audioImportId,isAudioResourceId,manualAudioSummary,audioOfficialId,audioEffectSummary,audioEffectResult,bgmFolders,effectRoots} from './audio-result-index.mjs';
import {createHash} from 'node:crypto';
import {lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {localWorkspaceReplica as defaultFs} from './local-project-workspace.mjs';
import {audioResultTaskKey} from './local-audio-workspace.mjs';

const sha=/^[a-f0-9]{64}$/;
const sourceId=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const maximum=24*1024*1024;
const fault=(code,status)=>Object.assign(Error(code),{status});
const missing=()=>fault('AUDIO_RESULT_NOT_FOUND',404);
const invalid=()=>fault('AUDIO_RESULT_INPUT_INVALID',400);
const unavailable=()=>fault('AUDIO_RESULT_UNAVAILABLE',503);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

function record(root,id,fs){
 for(const folder of bgmFolders(id)){const result=recordIn(root,id,folder,fs);if(result)return result;}
 return null;
}
function recordIn(root,id,directory,fs){
 const meta=fs.readObject(root,directory+'/metadata.json');
 const a=meta?.audio,task=meta&&audioResultTaskKey(meta,id),manual=audioImportId.test(id);
 if(manual?!manualAudioSummary(meta,id):meta?.schemaVersion!=='workflow.audio-result.v1'||meta.officialRequestId!==id||meta.projectId!=='binari'||meta.kind!=='bgm'||
    !task||meta.taskId!=='workflow.task.'+hash(JSON.stringify([id,task]))||
    typeof meta.payloadSha256!=='string'||!sha.test(meta.payloadSha256)||typeof meta.conceptId!=='string'||!sourceId.test(meta.conceptId)||
    meta.source?.conceptId!==meta.conceptId||typeof meta.source.sectionSha256!=='string'||!sha.test(meta.source.sectionSha256)||
    typeof meta.title!=='string'||!meta.title.trim()||[...meta.title].length>120||
    a?.path!=='audio.wav'||a.mimeType!=='audio/wav'||typeof a.sha256!=='string'||!sha.test(a.sha256)||
    !Number.isSafeInteger(a.bytes)||a.bytes<44||a.bytes>maximum||![1,2].includes(a.channels)||a.bitsPerSample!==16||
    !Number.isSafeInteger(a.sampleRate)||a.sampleRate<8000||a.sampleRate>96000||
    !Number.isSafeInteger(a.frames)||a.frames<1||a.bytes!==44+a.frames*a.channels*2||
    !Number.isFinite(a.durationSeconds)||a.durationSeconds!==a.frames/a.sampleRate)return null;
 const physical=fs.safeDirectory(root,directory),relative=directory+'/audio.wav';
 if(!physical)return null;
 let st;
 try{st=lstatSync(join(physical,'audio.wav'));}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!st.isFile()||st.uid!==process.getuid()||st.mode&(fs.modeMask??0o077)||st.nlink!==1||st.size!==a.bytes)return null;
 return {meta,a,relative,manual,separated:task==='audio_separate'};
}
export function localAudioSeparationSource(root,{sourceOfficialRequestId,sourceSha256},fs=defaultFs){
 const project=fs.safeDirectory(root,'binari'),row=project&&record(project,sourceOfficialRequestId,fs);
 return Boolean(row&&!row.manual&&!row.separated&&row.a.sha256===sourceSha256);
}
function userResult({meta,a,separated,manual}){
 const bpm=meta.bpmBasis==='model'&&Number.isInteger(meta.bpm)&&meta.bpm>=30&&meta.bpm<=300?meta.bpm:null;
 return {title:meta.title,bpm,bpmBasis:bpm===null?'unavailable':'model',durationSeconds:a.durationSeconds,
  ...(separated?{separated:true}:{}),...(manual?{manual:true}:{}),
  url:'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',id:manual?meta.id:meta.officialRequestId,sha256:a.sha256})};
}

export function localAudioResults({root,query,authorize,fs=defaultFs}){
 const projectId=query.get('projectId'),id=query.get('id'),digest=query.get('sha256'),keys=[...query.keys()].sort().join(',');
 const kind=query.get('kind'),effect=kind==='effect';
 const directIndex=fs.modeMask===0o022&&kind===null&&id===null?audioIndexQuery(query):null;
 if(directIndex?.resultId){authorize(projectId);const project=fs.safeDirectory(root,projectId),row=project&&record(project,directIndex.resultId,fs);return {json:{projectId,result:row?userResult(row):null}};}
 if(kind==='tts'){
  if(projectId!=='binari'||keys!==(id===null?'kind,projectId':'id,kind,projectId,sha256')||
     id!==null&&(!audioOfficialId.test(id)||!sha.test(digest??'')))throw invalid();
  authorize(projectId);
  const project=fs.safeDirectory(root,projectId),idx=project&&fs.readObject(project,'tts/meta/content.json');
  const items=idx?.schemaVersion==='ngs.audio-folder-catalog.v1'&&idx.kind==='tts'&&Array.isArray(idx.itemIds)?idx.itemIds:[];
  const ids=new Set(items);
  const read=id=>{
   const loc=audioTtsResultLocation(idx,ids,id);
   if(!loc)return null;
   const folder='tts/'+loc.folder,meta=fs.readBytes(project,folder+'/metadata.json',64*1024);
   if(!meta||hash(meta)!==loc.sha256)return null;
   let row;
   try{row=audioTtsVoiceSummary(JSON.parse(meta),id,loc.voiceId);}catch{return null;}
   return row?{row:{...row,deleteExpected:{sha256:loc.sha256}},folder}:null;
  };
  if(id!==null){
   const match=read(id);if(!match||match.row.sha256!==digest)throw missing();
   const {row,folder}=match,bytes=fs.readBytes(project,folder+'/audio.wav',row.bytes);
   if(!bytes||bytes.length!==row.bytes||hash(bytes)!==digest)throw unavailable();
   return {bytes,mime:'audio/wav'};
  }
  const results=items.filter(id=>typeof id==='string'&&audioOfficialId.test(id)).map(read).filter(match=>{
   if(!match)return false;
   const folder=fs.safeDirectory(project,match.folder);
   if(!folder)return false;
   try{const info=lstatSync(join(folder,'audio.wav'));return info.isFile()&&info.size===match.row.bytes;}
   catch(error){if(error.code==='ENOENT')return false;throw error;}
  }).map(match=>match.row);
  return {json:{projectId,results:results.sort((a,b)=>b.generatedAt-a.generatedAt||b.id.localeCompare(a.id))}};
 }
 if(!projectId||!directIndex&&keys!==(effect?(id===null?'kind,projectId':'id,kind,projectId,sha256'):(id===null?'projectId':'id,projectId,sha256'))||
    id!==null&&(!(effect?audioOfficialId.test(id):isAudioResourceId(id))||typeof digest!=='string'||!sha.test(digest)))throw invalid();
 authorize(projectId);
 if(projectId!=='binari')throw missing();
 const project=fs.safeDirectory(root,projectId);
 if(effect){
  const roots=effectRoots.filter(root=>project&&fs.safeDirectory(project,root));
  const get=(key,root)=>{
   const loc=root+'/'+key,raw=fs.readBytes(project,loc+'/metadata.json',64*1024);
   if(!raw)return null;
   let parsed;try{parsed=JSON.parse(raw);}catch{return null;}
   const pin=audioEffectSummary(parsed,key);
   if(pin&&root==='effect')pin.deleteExpected={sha256:hash(raw)};
   return pin;
  };
  if(id!==null){
   for(const root of roots){
    const pin=get(id,root);
    if(!pin||pin.sha256!==digest)continue;
    const bytes=fs.readBytes(project,root+'/'+id+'/audio.wav',pin.bytes);
    if(!bytes||bytes.length!==pin.bytes||hash(bytes)!==digest||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw unavailable();
    return {bytes,mime:'audio/wav'};
   }
   throw missing();
  }
  const matches=new Map();
  for(const root of roots){
   const directory=fs.safeDirectory(project,root);
   for(const item of readdirSync(directory,{withFileTypes:true})){
    if(!item.isDirectory()||!audioOfficialId.test(item.name)||matches.has(item.name))continue;
    try{
     const pin=get(item.name,root),folder=fs.safeDirectory(project,root+'/'+item.name);
     const st=pin&&folder&&lstatSync(join(folder,'audio.wav'));
     if(st?.isFile()&&st.size===pin.bytes&&st.uid===process.getuid()&&st.nlink===1&&!(st.mode&(fs.modeMask??0o077)))matches.set(item.name,audioEffectResult(pin));
    }catch{}
   }
  }
  return {json:{projectId,results:[...matches.values()].sort((a,b)=>b.generatedAt-a.generatedAt||b.id.localeCompare(a.id))}};
 }
 if(id!==null){
  const row=project&&record(project,id,fs);
  if(!row||row.a.sha256!==digest)throw missing();
  const bytes=fs.readBytes(project,row.relative,maximum);
  if(!bytes||bytes.length!==row.a.bytes||hash(bytes)!==digest||
     bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WAVE')throw unavailable();
  // Match current proof again before returning any bytes, including Range responses.
  const current=record(project,id,fs);
  if(!current||current.a.sha256!==digest||current.a.bytes!==bytes.length)throw unavailable();
  return {bytes,mime:'audio/wav'};
 }
 const dirs=project?['bgm','audio/bgm','audio'].map(path=>fs.safeDirectory(project,path)).filter(Boolean):[];
 const entries=dirs.flatMap(directory=>readdirSync(directory,{withFileTypes:true}));
 if(entries.length>4096)throw unavailable();
 const results=[];
 const seen=new Set();
 for(const entry of entries){
  if(!entry.isDirectory()||!isAudioResourceId(entry.name)||seen.has(entry.name))continue;
  seen.add(entry.name);
  try{const row=record(project,entry.name,fs);if(row)results.push(row);}
  catch{/* An unreadable result never becomes a playable or complete-looking item. */}
 }
 // Publication time is canonical metadata, never replica file mtime or title.
 // Unknown historical dates sort before dated results in a stable order.
 const generatedAt=row=>row.manual?row.meta.publishedAt:Number.isSafeInteger(row.meta.generatedAt)&&row.meta.generatedAt>0?row.meta.generatedAt:0;
 const rid=row=>row.meta.officialRequestId??row.meta.id;
 if(directIndex){
  const bound=directIndex.cursor?parseAudioCursor(directIndex.cursor):null;
  const filtered=results.filter(row=>!bound||generatedAt(row)<bound.date||generatedAt(row)===bound.date&&rid(row)<bound.id);
  filtered.sort((a,b)=>generatedAt(b)-generatedAt(a)||(rid(a)<rid(b)?1:rid(a)>rid(b)?-1:0));
  const page=filtered.slice(0,audioPageSize),last=page.at(-1);
  return {json:{projectId,results:page.map(userResult),nextCursor:filtered.length>audioPageSize?audioCursor({generated_at:generatedAt(last),id:rid(last)}):null}};
 }
 results.sort((a,b)=>generatedAt(a)-generatedAt(b)||rid(a).localeCompare(rid(b)));
 return {json:{projectId,results:results.map(userResult)}};
}

export function audioResponseRange(header,size){
 if(header===undefined)return {start:0,end:size-1};
 const m=typeof header==='string'&&/^bytes=(\d{0,12})-(\d{0,12})$/.exec(header);
 if(!m||!m[1]&&!m[2])return null;
 const suffix=!m[1],end=suffix||!m[2]?size-1:Math.min(size-1,Number(m[2]));
 const start=suffix?Math.max(0,size-Number(m[2])):Number(m[1]);
 return start<=end?{start,end}:null;
}
