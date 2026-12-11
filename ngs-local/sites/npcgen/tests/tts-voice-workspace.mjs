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

test('TTS authoring accepts one NPC, one brief and no caller-supplied speech/model',()=>{
 const v={schemaVersion:ttsVoiceSchema,projectId:'binari',npcId,label:'서진 목소리',voiceDirection:'단호하다가 부드러워짐'};
 assert.equal(validTtsVoicePayload(v),true);
 for(const bad of [{npcId:'../bad'},{npcId:null},{referenceText:'변조'},{model:'other'},{voiceDirection:'ㅏ'.repeat(1100)}])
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
