/** Shared verified audio metadata and keyset projection. No object I/O. */
import {createHash} from 'node:crypto';
export const audioSummaryLimit=64*1024;
export const audioPageSize=30;
export const audioOfficialId=/^request\.official\.[a-f0-9]{64}$/u;
export const audioImportId=/^audio\.import\.[a-f0-9]{64}$/u;
export const isAudioResourceId=id=>typeof id==='string'&&(audioOfficialId.test(id)||audioImportId.test(id));
const sha=/^[a-f0-9]{64}$/u,sourceId=/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;
const resultPath=/^(?:bgm\/|audio\/(?:bgm\/)?)((?:request\.official|audio\.import)\.[a-f0-9]{64})\/(metadata\.json|audio\.wav)$/u;
const cursorPattern=/^(a[12])\.(0|[1-9][0-9]{0,15})\.([a-f0-9]{64})$/u;
const digest=x=>createHash('sha256').update(x).digest('hex');
const fits=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const invalid=()=>{throw Object.assign(Error('AUDIO_RESULT_INPUT_INVALID'),{status:400});};
export function audioIndexPath(path){return resultPath.exec(path);}
export const bgmFolder=id=>'bgm/'+id;
export const bgmNestedFolder=id=>'audio/bgm/'+id;
export const bgmLegacyFolder=id=>'audio/'+id;
export const bgmFolders=id=>[bgmFolder(id),bgmNestedFolder(id),bgmLegacyFolder(id)];
export const effectRoots=['effect','audio/effect'];
export const audioPathPriority=path=>path.startsWith('bgm/')?3:path.startsWith('audio/bgm/')?2:1;
const scopeId=(path,id)=>audioPathPriority(path)===3?'new/'+id:audioPathPriority(path)===2?'bgm/'+id:id;
const folderFromKey=id=>id.startsWith('new/')?bgmFolder(id.slice(4)):id.startsWith('bgm/')?bgmNestedFolder(id.slice(4)):bgmLegacyFolder(id);
export function audioEffectSummary(meta,id){
 const a=meta?.audio,shaOK=x=>typeof x==='string'&&sha.test(x);
 const trimmed=meta?.taskId==='workflow.task.'+digest(JSON.stringify([id,'audio_effect_trim']));
 if(!audioOfficialId.test(id)||!meta||Object.keys(meta).sort().join(',')!=='audio,durationSeconds,generatedAt,kind,officialRequestId,payloadSha256,projectId,schemaVersion,taskId,title'||
    meta.schemaVersion!=='workflow.audio-result.v1'||meta.projectId!=='binari'||meta.kind!=='effect'||meta.officialRequestId!==id||
    (!trimmed&&meta.taskId!=='workflow.task.'+digest(JSON.stringify([id,'audio_effect_generate'])))||!shaOK(meta.payloadSha256)||!fits(meta.generatedAt,1,Number.MAX_SAFE_INTEGER)||
    typeof meta.title!=='string'||!meta.title.isWellFormed()||meta.title.trim()!==meta.title||![...meta.title].length||[...meta.title].length>120||
    !a||Object.keys(a).sort().join(',')!=='bitsPerSample,bytes,channels,durationSeconds,frames,mimeType,path,sampleRate,sha256'||
    a.path!=='audio.wav'||a.mimeType!=='audio/wav'||!shaOK(a.sha256)||!([1,2].includes(a.channels))||a.bitsPerSample!==16||
    !fits(a.sampleRate,8000,96000)||!fits(a.frames,1,a.sampleRate*8)||a.bytes!==44+a.frames*a.channels*2||
    a.durationSeconds!==a.frames/a.sampleRate||(trimmed?!(typeof meta.durationSeconds==='number'&&meta.durationSeconds>=.25&&meta.durationSeconds<=8&&
     a.durationSeconds<=meta.durationSeconds+.025):a.durationSeconds<.25||meta.durationSeconds!==a.durationSeconds))return null;
 return {id,title:meta.title,sha256:a.sha256,bytes:a.bytes,durationSeconds:a.durationSeconds,generatedAt:meta.generatedAt};
}
export function audioEffectResult({id,title,sha256,durationSeconds,generatedAt,deleteExpected}){
 return {id,title,sha256,durationSeconds,...(generatedAt?{generatedAt}:{}),...(deleteExpected?{deleteExpected}:{}),url:'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',kind:'effect',id,sha256})};
}
export function manualAudioSummary(meta,id){
 if(typeof id!=='string'||!audioImportId.test(id)||meta?.schemaVersion!=='ngs.audio-import-result.v1'||
    Object.keys(meta).sort().join(',')!=='audio,id,kind,projectId,provenance,publishedAt,schemaVersion,title'||
    meta.id!==id||meta.projectId!=='binari'||meta.kind!=='bgm'||!fits(meta.publishedAt,1,Number.MAX_SAFE_INTEGER)||
    typeof meta.title!=='string'||!meta.title.isWellFormed()||!meta.title||meta.title.trim()!==meta.title||
    [...meta.title].length>120||/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(meta.title))return null;
 const p=meta.provenance,a=meta.audio,validHash=x=>typeof x==='string'&&sha.test(x);
 if(!p||Object.keys(p).sort().join(',')!=='mode,source'||p.mode!=='owner-manual'||
    a?.path!=='audio.wav'||a.mimeType!=='audio/wav'||!validHash(a.sha256)||!fits(a.bytes,44,24*1024*1024)||
    ![1,2].includes(a.channels)||a.bitsPerSample!==16||!fits(a.sampleRate,8000,96000)||!fits(a.frames,1,24*1024*1024)||
    a.bytes!==44+a.frames*a.channels*2||a.durationSeconds!==a.frames/a.sampleRate||a.durationSeconds<10||a.durationSeconds>120)return null;
 const source=p.source;
 if(source!==null&&(!source||Object.keys(source).sort().join(',')!=='sourceOfficialRequestId,sourceSha256'||
    typeof source.sourceOfficialRequestId!=='string'||!audioOfficialId.test(source.sourceOfficialRequestId)||
    !validHash(source.sourceSha256)||source.sourceSha256===a.sha256))return null;
 const canonicalSource=source===null?null:{sourceOfficialRequestId:source.sourceOfficialRequestId,sourceSha256:source.sourceSha256};
 if(id!=='audio.import.'+digest(JSON.stringify(['ngs.audio-import.v1','binari',meta.title,canonicalSource,a.sha256])))return null;
 return {id,title:meta.title,bpm:null,separated:false,generatedAt:meta.publishedAt,sha256:a.sha256,bytes:a.bytes,durationSeconds:a.durationSeconds};
}
export function audioResultSummary(meta,id){
 if(audioImportId.test(id))return manualAudioSummary(meta,id);
 const a=meta?.audio,s=meta?.separation;
 const separated=meta!=null&&Object.hasOwn(meta,'separation');
 if(separated&&(!s||Object.keys(s).sort().join(',')!=='sourceOfficialRequestId,sourceSha256'||
    typeof s.sourceOfficialRequestId!=='string'||!audioOfficialId.test(s.sourceOfficialRequestId)||s.sourceOfficialRequestId===id||
    typeof s.sourceSha256!=='string'||!sha.test(s.sourceSha256)))return null;
 const validHash=x=>typeof x==='string'&&sha.test(x);
 const task=separated?'audio_separate':'audio_generate';
 if(meta?.schemaVersion!=='workflow.audio-result.v1'||meta.officialRequestId!==id||meta.projectId!=='binari'||meta.kind!=='bgm'||
    meta.taskId!=='workflow.task.'+digest(JSON.stringify([id,task]))||!validHash(meta.payloadSha256)||
    typeof meta.conceptId!=='string'||!sourceId.test(meta.conceptId)||meta.source?.conceptId!==meta.conceptId||
    !validHash(meta.source.sectionSha256)||typeof meta.title!=='string'||!meta.title.isWellFormed()||!meta.title.trim()||[...meta.title].length>120||
    a?.path!=='audio.wav'||a.mimeType!=='audio/wav'||!validHash(a.sha256)||!fits(a.bytes,44,24*1024*1024)||
    ![1,2].includes(a.channels)||a.bitsPerSample!==16||!fits(a.sampleRate,8000,96000)||!fits(a.frames,1,24*1024*1024)||
    a.bytes!==44+a.frames*a.channels*2||a.durationSeconds!==a.frames/a.sampleRate)return null;
 return {id,title:meta.title,bpm:meta.bpmBasis==='model'&&fits(meta.bpm,30,300)?meta.bpm:null,separated,
  generatedAt:fits(meta.generatedAt,1,Number.MAX_SAFE_INTEGER)?meta.generatedAt:0,sha256:a.sha256,bytes:a.bytes,durationSeconds:a.durationSeconds};
}
export function readAudioIndexBytes(bytes,id,sha256){
 if(!bytes||bytes.byteLength>audioSummaryLimit||digest(bytes)!==sha256)return null;
 try{return audioResultSummary(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),id);}catch{return null;}
}
export function audioIndexQuery(query){
 const projectId=query.get('projectId'),keys=[...query.keys()].sort().join(',');
 if(projectId!=='binari')return invalid();
 if(keys==='projectId')return {projectId};
 if(keys==='cursor,projectId'){const cursor=query.get('cursor');parseAudioCursor(cursor);return {projectId,cursor};}
 if(keys==='projectId,resultId'){
  const resultId=query.get('resultId');
  if(isAudioResourceId(resultId))return {projectId,resultId};
 }
 return invalid();
}
export function parseAudioCursor(cursor){
 const m=typeof cursor==='string'&&cursorPattern.exec(cursor);
 if(!m||!Number.isSafeInteger(Number(m[2])))return invalid();
 return {date:Number(m[2]),id:(m[1]==='a1'?'request.official.':'audio.import.')+m[3]};
}
export const audioCursor=({generated_at,id})=>(audioImportId.test(id)?'a2.':'a1.')+generated_at+'.'+id.slice(-64);
export function audioIndexResult({id,title,bpm,separated,duration_seconds,metadata_audio_sha}){
 return {title,bpm,bpmBasis:bpm===null?'unavailable':'model',durationSeconds:duration_seconds,...(separated?{separated:true}:{}),...(audioImportId.test(id)?{manual:true}:{}),
  url:'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',id,sha256:metadata_audio_sha})};
}

const table='ngs_audio_result_index_v1', progress='ngs_audio_result_index_progress_v1', versions='ngs_replica_version_v2';
const visibility='title IS NOT NULL AND metadata_audio_sha=wav_sha AND metadata_audio_size=wav_size';
const pageFields='id, generated_at, title, bpm, separated, duration_seconds, metadata_audio_sha';
export function createAudioResultIndex(db){
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
 const first=(sql,...args)=>stmt(sql,...args).first();
 const current=path=>`COALESCE((SELECT MAX(version) FROM ${versions} WHERE path=${path}),0)`;
 const measures=summary=>summary?[summary.generatedAt,summary.title,summary.bpm,Number(summary.separated),summary.durationSeconds,
  summary.sha256,summary.bytes]:Array(7).fill(null);
 const metadata=(id,summary,source,...bindings)=>stmt(`INSERT INTO ${table}
  (id,generated_at,title,bpm,separated,duration_seconds,metadata_audio_sha,metadata_audio_size,metadata_version)
  SELECT ?,?,?,?,?,?,?,?,version FROM (${source}) WHERE 1
  ON CONFLICT(id) DO UPDATE SET metadata_version=excluded.metadata_version,generated_at=excluded.generated_at,
  title=excluded.title,bpm=excluded.bpm,separated=excluded.separated,duration_seconds=excluded.duration_seconds,
  metadata_audio_sha=excluded.metadata_audio_sha,metadata_audio_size=excluded.metadata_audio_size
  WHERE excluded.metadata_version>${table}.metadata_version`,id,...measures(summary),...bindings);
 const wav=(id,source,...bindings)=>stmt(`INSERT INTO ${table}(id,wav_version,wav_sha,wav_size)
  SELECT ?,version,sha256,size FROM (${source}) WHERE 1
  ON CONFLICT(id) DO UPDATE SET wav_version=excluded.wav_version,wav_sha=excluded.wav_sha,wav_size=excluded.wav_size
  WHERE excluded.wav_version>${table}.wav_version`,id,...bindings);
 function publish(path,summary,key){
  const match=audioIndexPath(path);
  if(!match)return [];
  const [,publicId,name]=match,id=scopeId(path,publicId);
  const source=`SELECT version,sha256,size FROM ${versions} WHERE object_key=? AND path=?
   AND version=${current('?')}`;
  return [name==='metadata.json'?metadata(id,summary,source,key,path,path):wav(id,source,key,path,path)];
 }
 function remove(path,sha256,sync){
  const match=audioIndexPath(path);
  if(!match)return [];
  const [,publicId,name]=match,id=scopeId(path,publicId);
  const source=`SELECT version,NULL AS sha256,NULL AS size FROM ${versions} WHERE path=? AND sync_id=? AND sha256=?
    AND object_key IS NULL AND version=${current('?')}`;
  return [name==='metadata.json'?metadata(id,null,source,path,sync,sha256,path):wav(id,source,path,sync,sha256,path)];
 }
 async function lookupVersion(path){
  const row=await first(`SELECT version,object_key,sha256,size FROM ${versions} WHERE path=? ORDER BY version DESC LIMIT 1`,path);
  return row??{version:0};
 }
 async function backfillOne(id,head,get){
  const folder=folderFromKey(id),publicId=id.includes('/')?id.slice(4):id;
  const mp=folder+'/metadata.json',wp=folder+'/audio.wav';
  const [mv,wv]=await Promise.all([lookupVersion(mp),lookupVersion(wp)]);
  // Versioned WAV evidence was already byte-verified at publication. For a
  // pre-versioned legacy key verify its current replica digest and size once.
  const oldWav=wv.version===0?await head(wp):null;
  let summary=null;
  if(mv.version===0||mv.object_key){
   const object=await get(mp);
   if(object){
    if(mv.version>0&&object.customMetadata?.sha256!==mv.sha256)throw Error('AUDIO_INDEX_REPLICA_CHANGED');
    if(fits(object.size,2,audioSummaryLimit))summary=readAudioIndexBytes(new Uint8Array(await object.arrayBuffer()),publicId,object.customMetadata.sha256);
    else await object.body?.cancel();
   }
  }
  const expectedWav=wv.version===0?{sha:oldWav?.customMetadata?.sha256??null,size:oldWav?.size??null}:
   {sha:wv.object_key?wv.sha256:null,size:wv.object_key?wv.size:null};
  await db.batch([
   metadata(id,summary,`SELECT ? AS version WHERE ${current('?')}=?`,mv.version,mp,mv.version),
   wav(id,`SELECT ? AS version,? AS sha256,? AS size WHERE ${current('?')}=?`,
    wv.version,expectedWav.sha,expectedWav.size,wp,wv.version),
  ]);
 }
 async function backfill(inventory,head,get){
  // Called only by machine sync, never by browser page loads. Reuses the
  // already-read sync inventory. Each pass consumes at most 12 legacy rows.
  const s=await first(`SELECT last_id,complete FROM ${progress} WHERE id=1`);
  if(s?.complete===1)return;
  const last=s?.last_id??'';
  const found=inventory.flatMap(({path})=>{
   const match=audioIndexPath(path),key=match&&scopeId(path,match[1]);return match?.[2]==='metadata.json'&&key>last?[key]:[];
  }).sort();
  const picked=found.slice(0,12);
  for(const id of picked)await backfillOne(id,head,get);
  await stmt(`INSERT INTO ${progress}(id,last_id,complete) VALUES(1,?,?)
   ON CONFLICT(id) DO UPDATE SET last_id=excluded.last_id,complete=excluded.complete
   WHERE ${progress}.last_id<=excluded.last_id AND ${progress}.complete=0`,
   picked.at(-1)??last,Number(found.length<=picked.length)).run();
 }
 async function read(args){
  if(!args||args.projectId!=='binari'||Object.keys(args).some(k=>!['projectId','cursor','resultId'].includes(k))||
     (args.resultId!==undefined&&(args.cursor!==undefined||!isAudioResourceId(args.resultId))))return invalid();
  const {projectId,resultId,cursor}=args;
  if((await first(`SELECT complete FROM ${progress} WHERE id=1`))?.complete!==1)
   throw Object.assign(Error('AUDIO_INDEX_PREPARING'),{status:503});
  const visible=`WITH candidates AS (
   SELECT CASE WHEN instr(id,'/')>0 THEN substr(id,5) ELSE id END AS public_id,
    CASE WHEN id LIKE 'new/%' THEN 3 WHEN id LIKE 'bgm/%' THEN 2 ELSE 1 END AS priority,${pageFields}
   FROM ${table} WHERE ${visibility}
  ), ranked AS (
   SELECT candidates.*,row_number() OVER (PARTITION BY public_id ORDER BY priority DESC) AS ordinal FROM candidates
  ), playable AS (
   SELECT public_id AS id,generated_at,title,bpm,separated,duration_seconds,metadata_audio_sha FROM ranked WHERE ordinal=1
  )
  `;
  if(resultId!==undefined){
   const row=await first(visible+`SELECT ${pageFields} FROM playable WHERE id=?`,resultId);
   return {projectId,result:row?audioIndexResult(row):null};
  }
  const bound=cursor===undefined?null:parseAudioCursor(cursor);
  const rows=(await stmt(visible+`SELECT ${pageFields} FROM playable
   ${bound?'WHERE (generated_at,id)<(?,?)':''} ORDER BY generated_at DESC,id DESC LIMIT ${audioPageSize+1}`,
   ...(bound?[bound.date,bound.id]:[])).all()).results;
  const page=rows.slice(0,audioPageSize);
  return {projectId,results:page.map(audioIndexResult),nextCursor:rows.length>audioPageSize?audioCursor(page.at(-1)):null};
 }
 return {publish,remove,backfill,read};
}

// Keep the public result ID independent of the physical folder. Flat entries
// remain valid for results published before dialogue folders were nested.
export function audioTtsResultLocation(index,ids,id){
 if(typeof id!=='string'||!audioOfficialId.test(id)||!ids.has(id))return null;
 const entry=index.entries?.[id],sha256=entry?.sha256;
 if(typeof sha256!=='string'||!sha.test(sha256))return null;
 if(!Object.hasOwn(entry,'voiceId'))return {folder:id,sha256};
 const voiceId=entry.voiceId;
 if(typeof voiceId!=='string'||!audioOfficialId.test(voiceId)||id===voiceId||!ids.has(voiceId))return null;
 const parent=index.entries?.[voiceId];
 if(typeof parent?.sha256!=='string'||!sha.test(parent.sha256)||Object.hasOwn(parent,'voiceId'))return null;
 return {folder:voiceId+'/dialogues/'+id,sha256,voiceId};
}

export function audioTtsVoiceSummary(meta,id,voiceId){
 const a=meta?.audio,hash=v=>typeof v==='string'&&sha.test(v);
 const voice=meta?.schemaVersion==='ngs.audio-tts-voice-result.v1'&&meta.ttsKind==='voice',
       dialogue=meta?.schemaVersion==='ngs.audio-tts-dialogue-result.v1'&&meta.ttsKind==='dialogue'&&!Object.hasOwn(meta,'mode'),
       direct=meta?.schemaVersion==='ngs.audio-tts-dialogue-result.v1'&&meta.ttsKind==='dialogue-direct'&&meta.mode==='direct';
 if(voiceId!==undefined&&(voice||meta?.voice?.id!==voiceId))return null;
 if(!audioOfficialId.test(id)||!(voice||dialogue||direct)||meta.projectId!=='binari'||meta.kind!=='tts'||
  meta.officialRequestId!==id||meta.language!=='ko'||(!voice&&!sourceId.test(meta.npcId??''))||
  !hash(meta.payloadSha256)||meta.taskId!=='workflow.task.'+digest(JSON.stringify([id,voice?'tts_voice_generate':'tts_dialogue_generate']))||
  !fits(meta.generatedAt,1,Number.MAX_SAFE_INTEGER)||typeof meta.title!=='string'||!meta.title.trim()||new TextEncoder().encode(meta.title).length>160||
  a?.path!=='audio.wav'||a.mimeType!=='audio/wav'||a.channels!==1||a.bitsPerSample!==16||
  !hash(a.sha256)||!fits(a.bytes,46,4*1024*1024)||!fits(a.sampleRate,8000,96000)||!fits(a.frames,1,60*a.sampleRate)||
  a.bytes!==44+a.frames*2||a.durationSeconds!==a.frames/a.sampleRate||a.durationSeconds<.25)return null;
 const bounded=(v,max)=>typeof v==='string'&&v.isWellFormed()&&v.trim()===v&&v.length>0&&new TextEncoder().encode(v).length<=max;
 const pin=p=>p&&Object.keys(p).sort().join(',')==='id,sha256'&&audioOfficialId.test(p.id??'')&&hash(p.sha256);
 let record;
 if(voice){
  const legacy=Object.hasOwn(meta,'npcId')||Object.hasOwn(meta,'planningSha256');
  if((legacy&&(!sourceId.test(meta.npcId??'')||!hash(meta.planningSha256)))||!bounded(meta.referenceText,3200))return null;
  if(Object.hasOwn(meta,'model')&&!['qwen3-tts','voxcpm2'].includes(meta.model))return null;
  record={referenceText:meta.referenceText,...(meta.model?{model:meta.model}:{})};
 }else{
  if(!audioOfficialId.test(meta.actorId??'')||!pin(meta.voice)||!bounded(meta.spokenText,3200)||!bounded(meta.cue,96))return null;
  if(direct){
   if(['story','lineId','lineTextSha256'].some(key=>Object.hasOwn(meta,key))||
      !/\p{Script=Hangul}/u.test(meta.spokenText)||/[\[\]\x00-\x1f\x7f]/u.test(meta.spokenText)||
      !(meta.direction===''||bounded(meta.direction,typeof meta.direction==='string'&&meta.direction.startsWith('큐시트: ')?16384:3200)))return null;
   record={actorId:meta.actorId,voice:meta.voice,spokenText:meta.spokenText,direction:meta.direction,cue:meta.cue};
  }else{
   if(!pin(meta.story)||!sourceId.test(meta.lineId??'')||!hash(meta.lineTextSha256)||
      digest(meta.spokenText)!==meta.lineTextSha256||!bounded(meta.direction,12000))return null;
   if(Object.hasOwn(meta,'performanceRequest')&&!bounded(meta.performanceRequest,3200))return null;
   record={...(meta.performanceRequest?{performanceRequest:meta.performanceRequest}:{}),actorId:meta.actorId,story:meta.story,lineId:meta.lineId,lineTextSha256:meta.lineTextSha256,spokenText:meta.spokenText,direction:meta.direction,cue:meta.cue};
  }
 }
 if(!voice&&(Object.hasOwn(meta,'performanceText')||Object.hasOwn(meta,'guideSha256'))){
  const tag=/(?<!\S)\[([A-Za-z]+(?:[ -][A-Za-z]+){0,3})\] /gu, input=meta.performanceText;
  if(!bounded(input,16384)||!hash(meta.guideSha256))return null;
  const tags=[...input.matchAll(tag)].map(m=>m[1]);
  if(tags.length<1||tags.some(t=>t.length>32)||tags[0]!==meta.cue||input.replace(tag,'')!==meta.spokenText||
     meta.ttsKind==='dialogue-direct'&&meta.direction.startsWith('큐시트: ')&&meta.direction.slice('큐시트: '.length)!==input)return null;
  record={...record,performanceText:input,guideSha256:meta.guideSha256};
 }
 return {id,title:meta.title,...(meta.npcId?{npcId:meta.npcId}:{}),ttsKind:meta.ttsKind,...record,sha256:a.sha256,bytes:a.bytes,
  durationSeconds:a.durationSeconds,generatedAt:meta.generatedAt,
  url:'/api/audio-workspace?'+new URLSearchParams({projectId:'binari',kind:'tts',id,sha256:a.sha256})};
}
