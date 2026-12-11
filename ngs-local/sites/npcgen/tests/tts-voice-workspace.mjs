import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ttsVoiceSchema,ttsVoiceSample,validTtsVoicePayload} from '../build/local-audio-workspace.mjs';
import {playlist,audioFile} from '../build/object-replica-view.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const id='request.official.'+'e'.repeat(64),npcId='npc.seojin-b09',path='tts/'+id+'/';
const wav=Buffer.alloc(4044);wav.write('RIFF');wav.write('WAVE',8);
const sha256=hash(wav);
const meta={schemaVersion:'ngs.audio-tts-voice-result.v1',kind:'tts',ttsKind:'voice',projectId:'binari',title:'서진 기준 목소리',
 officialRequestId:id,npcId,planningSha256:'c'.repeat(64),referenceText:ttsVoiceSample,payloadSha256:'a'.repeat(64),
 taskId:'workflow.task.'+hash(JSON.stringify([id,'tts_voice_generate'])),language:'ko',generatedAt:Date.now(),
 audio:{path:'audio.wav',mimeType:'audio/wav',sampleRate:8000,channels:1,bitsPerSample:16,frames:2000,durationSeconds:.25,bytes:wav.length,sha256}};
const query=new URLSearchParams({projectId:'binari',kind:'tts'});
const json=x=>Buffer.from(JSON.stringify(x));

test('TTS authoring accepts a standalone voice brief with exact sample text but without Actor, NPC or model',()=>{
 const v={schemaVersion:ttsVoiceSchema,projectId:'binari',model:'qwen3-tts',label:'서진 목소리',referenceText:'그래, 왔구나?\n여기 앉거라!',voiceDirection:'단호하다가 부드러워짐'};
 assert.equal(validTtsVoicePayload(v),true);
 for(const bad of [{npcId:'npc.seojin-b09'},{actorId:id},{referenceText:''},{referenceText:' English only '},{model:'other'},{model:undefined},{model:['qwen3-tts','voxcpm2']},{voiceDirection:'ㅏ'.repeat(1100)}])
  assert.equal(validTtsVoicePayload({...v,...bad}),false);
});
test('TTS finds only canonically indexed, hash-bound current replica output with range playback',async()=>{
 const raw=json(meta),index={schemaVersion:'ngs.audio-folder-catalog.v1',kind:'tts',itemIds:[id],entries:{[id]:{sha256:hash(raw)}}};
 const map=new Map([['tts/meta/content.json',json(index)],[path+'metadata.json',raw],[path+'audio.wav',wav]]);
 const info=b=>({size:b.length,etag:hash(b),customMetadata:{sha256:hash(b)}});
 const replica={
  async head(key){const b=map.get(key);return b&&info(b);},
  async get(key,{range}={}){const b=map.get(key);if(!b)return null;const body=range?b.subarray(range.offset,range.offset+range.length):b;
   return {...info(b),body,arrayBuffer:async()=>Uint8Array.from(body).buffer};},
 };
 const result=await playlist(replica,query);
 assert.equal(result.results.length,1);
 assert.equal(result.results[0].npcId,npcId);
 assert.equal(result.results[0].referenceText,ttsVoiceSample);
 const q=new URLSearchParams({projectId:'binari',kind:'tts',id,sha256});
 const response=await audioFile(new Request('http://localhost/?'+q,{headers:{Range:'bytes=0-11'}}),replica,q);
 assert.equal(response.status,206);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav.subarray(0,12));
 map.set(path+'metadata.json',json({...meta,title:'changed'}));
 assert.deepEqual((await playlist(replica,query)).results,[]);
});

test('direct dialogue result reads indexed exact WAV without becoming a voice choice', async()=>{
 const {filterTtsActors}=await import('../build/local-audio-workspace.mjs');
 const actorId='request.official.'+'b'.repeat(64);
 const dialogue={...meta,schemaVersion:'ngs.audio-tts-dialogue-result.v1',ttsKind:'dialogue-direct',mode:'direct',
  actorId,voice:{id:'request.official.'+'a'.repeat(64),sha256:'f'.repeat(64)},
  spokenText:'조심해서 가거라.',direction:'',cue:'cautious',taskId:'workflow.task.'+hash(JSON.stringify([id,'tts_dialogue_generate']))};
 delete dialogue.planningSha256;delete dialogue.referenceText;
 const raw=json(dialogue),index={schemaVersion:'ngs.audio-folder-catalog.v1',kind:'tts',itemIds:[id],entries:{[id]:{sha256:hash(raw)}}};
 const map=new Map([['tts/meta/content.json',json(index)],[path+'metadata.json',raw],[path+'audio.wav',wav]]);
 const info=b=>({size:b.length,etag:hash(b),customMetadata:{sha256:hash(b)}});
 const replica={
  async head(key){const b=map.get(key);return b&&info(b);},
  async get(key,{range}={}){const b=map.get(key);if(!b)return null;const body=range?b.subarray(range.offset,range.offset+range.length):b;
   return {...info(b),body,arrayBuffer:async()=>Uint8Array.from(body).buffer};},
 };
 const {results}=await playlist(replica,query);
 assert.equal(results.length,1);assert.equal(results[0].ttsKind,'dialogue-direct');
 assert.equal(results[0].spokenText,dialogue.spokenText);assert.equal(results[0].story,undefined);
 assert.deepEqual(filterTtsActors([{actorId,settings:{npcId,name:'Actor',tts:{id,sha256}}}],results),[]);
 const q=new URLSearchParams({projectId:'binari',kind:'tts',id,sha256});
 const response=await audioFile(new Request('http://localhost/?'+q,{headers:{Range:'bytes=0-11'}}),replica,q);
 assert.equal(response.status,206);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),wav.subarray(0,12));
 map.delete(path+'audio.wav');
 assert.deepEqual((await playlist(replica,query)).results,[]);
});


test('exact dialogue score admits more than four word cues and rejects changed speech', async()=>{
 const {validTtsDirectPayload,ttsDialogueSchema}=await import('../build/local-audio-workspace.mjs');
 const {audioTtsVoiceSummary}=await import('../build/audio-result-index.mjs');
 const spokenText='그리고, 지금은 내가 먼저 간다.';
 const performanceText='[low] 그리고, [thoughtful pause] [higher] 지금은 [warmly rising] 내가 [quick and low] 먼저 [short and falling] 간다.';
 const voice={id,sha256}, actorId='request.official.'+'b'.repeat(64),direction='큐시트: '+performanceText;
 const payload={schemaVersion:ttsDialogueSchema,mode:'direct',projectId:'binari',actorId,npcId,voice,direction,text:spokenText};
 assert.equal(validTtsDirectPayload(payload),true);
 assert.equal(validTtsDirectPayload({...payload,direction:direction.replace('간다.','간다고.')}),false);
 const record={...meta,schemaVersion:'ngs.audio-tts-dialogue-result.v1',ttsKind:'dialogue-direct',mode:'direct',actorId,voice,
  spokenText,direction,cue:'low',performanceText,guideSha256:'c'.repeat(64),taskId:'workflow.task.'+hash(JSON.stringify([id,'tts_dialogue_generate']))};
 assert.equal(audioTtsVoiceSummary(record,id)?.performanceText,performanceText);
 assert.equal(audioTtsVoiceSummary({...record,direction:direction.replace('[low]','[high]')},id),null);
});

test('nested dialogue replica and Local playback use the indexed voice folder, preserving logical links and deletion IDs',async t=>{
 const {localAudioResults}=await import('../build/local-audio-results.mjs');
 const {ttsFolderDeletePayload}=await import('../build/prop-folder-delete-contract.mjs');
 const {mkdtempSync,mkdirSync,rmSync,writeFileSync,realpathSync}=await import('node:fs');
 const {dirname,join}=await import('node:path');
 const {tmpdir}=await import('node:os');
 const root=mkdtempSync(join(realpathSync(tmpdir()),'tts-nested-local-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const child='request.official.'+'b'.repeat(64),other='request.official.'+'d'.repeat(64);
 const childWav=Buffer.from(wav);childWav.write('NEST',44);
 const childSha=hash(childWav);
 const dialogue={...meta,schemaVersion:'ngs.audio-tts-dialogue-result.v1',ttsKind:'dialogue-direct',mode:'direct',
  officialRequestId:child,actorId:other,voice:{id,sha256},spokenText:'조심해서 가거라.',direction:'',cue:'cautious',
  audio:{...meta.audio,sha256:childSha},taskId:'workflow.task.'+hash(JSON.stringify([child,'tts_dialogue_generate']))};
 delete dialogue.planningSha256;delete dialogue.referenceText;
 const index={schemaVersion:'ngs.audio-folder-catalog.v1',kind:'tts',itemIds:[id,child],
  entries:{[id]:{sha256:hash(json(meta))},[child]:{sha256:hash(json(dialogue)),voiceId:id}}};
 const nested=path+'dialogues/'+child+'/',map=new Map();
 const write=(key,buf)=>{
  map.set(key,buf);const disk=join(root,'binari',key);
  mkdirSync(dirname(disk),{recursive:true,mode:0o700});writeFileSync(disk,buf,{mode:0o600});
 };
 const info=b=>({size:b.length,etag:hash(b),customMetadata:{sha256:hash(b)}});
 const replica={
  async head(key){const b=map.get(key);return b&&info(b);},
  async get(key,{range}={}){const b=map.get(key);if(!b)return null;const body=range?b.subarray(range.offset,range.offset+range.length):b;
   return {...info(b),body,arrayBuffer:async()=>Uint8Array.from(body).buffer};},
 };
 write(path+'metadata.json',json(meta));write(path+'audio.wav',wav);
 write(nested+'metadata.json',json(dialogue));write(nested+'audio.wav',childWav);
 // Flat storage is not a fallback for an explicitly nested result.
 write('tts/'+child+'/metadata.json',json(dialogue));write('tts/'+child+'/audio.wav',wav);
 write('tts/meta/content.json',json(index));
 const local=params=>localAudioResults({root,query:params,authorize:project=>assert.equal(project,'binari')});
 const args=new URLSearchParams({projectId:'binari',kind:'tts',id:child,sha256:childSha});
 for(const rows of [(await playlist(replica,query)).results,local(query).json.results]){
  assert.equal(rows.length,2);
  for(const result of rows){
   const payload=ttsFolderDeletePayload({id:result.id,expected:result.deleteExpected});
   assert.deepEqual(payload.target,{root:'canonical-files/binari/tts',path:result.id,kind:'directory'});
   assert.equal(payload.expected.sha256,index.entries[result.id].sha256);
  }
  assert.equal(rows.find(row=>row.id===child).url,'/api/audio-workspace?'+args);
 }
 const request=new Request('http://localhost/?'+args,{headers:{Range:'bytes=44-47'}});
 const response=await audioFile(request,replica,args);
 assert.equal(response.status,206);assert.equal(await response.text(),'NEST');
 assert.deepEqual(local(args).bytes,childWav);

 const wrong={...dialogue,voice:{id:other,sha256}};
 write(nested+'metadata.json',json(wrong));index.entries[child].sha256=hash(json(wrong));
 write('tts/meta/content.json',json(index));
 assert.deepEqual((await playlist(replica,query)).results.map(row=>row.id),[id]);
 assert.deepEqual(local(query).json.results.map(row=>row.id),[id]);
 assert.throws(()=>local(args),/NOT_FOUND/);
 await assert.rejects(audioFile(request,replica,args),{status:404});

 index.entries[child]={sha256:hash(json(dialogue)),voiceId:'../not-a-voice'};
 write('tts/meta/content.json',json(index));
 assert.deepEqual((await playlist(replica,query)).results.map(row=>row.id),[id]);
 assert.deepEqual(local(query).json.results.map(row=>row.id),[id]);
});

test('reference-only voices omit legacy NPC planning fields without losing playback pins',async()=>{
 const {audioTtsVoiceSummary}=await import('../build/audio-result-index.mjs');
 const standalone={...meta};delete standalone.npcId;delete standalone.planningSha256;
 const projected=audioTtsVoiceSummary(standalone,id);
 assert.equal(audioTtsVoiceSummary({...standalone,model:'voxcpm2'},id)?.model,'voxcpm2');
 assert.equal(audioTtsVoiceSummary({...standalone,model:['voxcpm2']},id),null);
 assert.equal(projected.model,undefined);
 assert.equal(projected?.ttsKind,'voice');
 assert.equal(projected.sha256,sha256);
 assert.equal(Object.hasOwn(projected,'npcId'),false);
 assert.equal(audioTtsVoiceSummary({...standalone,npcId},id),null);
 assert.equal(audioTtsVoiceSummary(meta,id)?.npcId,npcId);
});
