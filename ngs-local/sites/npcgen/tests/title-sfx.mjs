import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {audioEffectSchema,validAudioEffectPayload} from '../build/local-audio-workspace.mjs';
import {audioEffectSummary} from '../build/audio-result-index.mjs';
import {playlist,audioFile} from '../build/object-replica-view.mjs';
import {titleDefaults,validTitleMeta} from '../build/title-contract.mjs';
import {titleUrls,downloadTitlePackage,unityTitleMeta} from '../build/title-package.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex'),id=c=>'request.official.'+c.repeat(64);
const effectId=id('e'),version='binari';
const wave=Buffer.alloc(44+4000,2);wave.write('RIFF');wave.write('WAVE',8);
const effect={id:effectId,sha256:hash(wave)};
const root='audio/effect/'+effectId+'/';
const metadata={schemaVersion:'workflow.audio-result.v1',kind:'effect',projectId:version,officialRequestId:effectId,
 taskId:'workflow.task.'+hash(JSON.stringify([effectId,'audio_effect_generate'])),generatedAt:Date.now(),payloadSha256:'a'.repeat(64),
 title:'문턱의 방울',durationSeconds:.25,audio:{path:'audio.wav',sha256:effect.sha256,bytes:wave.length,mimeType:'audio/wav',
 sampleRate:8000,channels:1,bitsPerSample:16,frames:2000,durationSeconds:.25}};
const fixtures=new Map([[root+'metadata.json',Buffer.from(JSON.stringify(metadata))],[root+'audio.wav',wave]]);
const info=bytes=>({size:bytes.length,etag:hash(bytes),customMetadata:{sha256:hash(bytes)}});
const readScopes=[];
const replica={async head(path){const b=fixtures.get(path);return b&&info(b);},async get(path,{range}={}){
 const b=fixtures.get(path);if(!b)return null;
 const body=range?b.subarray(range.offset,range.offset+range.length):b;
 return {...info(b),arrayBuffer:async()=>Uint8Array.from(body).buffer,body};
},async list(scope){readScopes.push(scope);return [...fixtures].map(([path,v])=>({path,sha256:hash(v)}));},
 async audioIndex(){return {results:[]};}};

test('formal effect request is distinct from BGM and rejected outside supported duration',()=>{
 const v={schemaVersion:audioEffectSchema,projectId:version,title:'문턱의 방울',prompt:'Single brass handbell strike.',durationSeconds:2};
 assert.equal(validAudioEffectPayload(v),true);
 for(const patch of [{kind:'bgm'},{title:'x\ny'},{durationSeconds:0.24},{durationSeconds:8.01},{durationSeconds:'2'}])
  assert.equal(validAudioEffectPayload({...v,...patch}),false);
 assert.equal(audioEffectSummary({...metadata,kind:'bgm'},effectId),null);
});

test('trimmed effects below 250 ms remain visible without weakening legacy validation',async()=>{
 const id2=id('f'),folder='audio/effect/'+id2+'/',bytes=wave.subarray(0,44+800);
 const audio={...metadata.audio,bytes:bytes.length,frames:400,durationSeconds:.05,sha256:hash(bytes)};
 const trimmed={...metadata,audio,officialRequestId:id2,
  taskId:'workflow.task.'+hash(JSON.stringify([id2,'audio_effect_trim'])),durationSeconds:1};
 assert.equal(audioEffectSummary({...trimmed,taskId:'workflow.task.'+hash(JSON.stringify([id2,'audio_effect_generate']))},id2),null);
 assert.equal(audioEffectSummary(trimmed,id2).durationSeconds,.05);
 fixtures.set(folder+'metadata.json',Buffer.from(JSON.stringify(trimmed)));fixtures.set(folder+'audio.wav',bytes);
 try{
  const out=await playlist(replica,new URLSearchParams('projectId=binari&kind=effect'));
  assert.equal(out.results.find(r=>r.id===id2).durationSeconds,.05);
  const u=titleUrls.effect({id:id2,sha256:audio.sha256});
  const result=await audioFile(new Request('http://localhost'+u),replica,new URL(u,'http://localhost').searchParams);
  assert.equal(hash(Buffer.from(await result.arrayBuffer())),audio.sha256);
 }finally{fixtures.delete(folder+'metadata.json');fixtures.delete(folder+'audio.wav');readScopes.length=0;}
});

test('effect read is scoped to audio/effect and cannot resolve the same ID without the typed query or with a wrong pin',async()=>{
 const list=await playlist(replica,new URLSearchParams('projectId=binari&kind=effect'));
 assert.deepEqual(readScopes,['effect','audio/effect']);
 assert.deepEqual(list.results.map(r=>r.url),[titleUrls.effect(effect)]);
 const request=url=>new Request('http://localhost'+url);
 const u=titleUrls.effect(effect);
 const response=await audioFile(request(u),replica,new URL(u,'http://localhost').searchParams);
 assert.equal(response.headers.get('content-type'),'audio/wav');
 assert.equal(hash(Buffer.from(await response.arrayBuffer())),effect.sha256);
 for(const url of [titleUrls.audio(effect),titleUrls.effect({...effect,sha256:'0'.repeat(64)})]){
  await assert.rejects(()=>audioFile(request(url),replica,new URL(url,'http://localhost').searchParams),e=>e.status===404);
 }
});

test('old titles still export and new title packages include only the exact button WAV path and pin',async()=>{
 const content=titleDefaults(),frame=Uint8Array.of(1,3,3,7);
 const seq={officialRequestId:id('b'),masterFps:24,frameCount:1,frames:[{sha256:hash(frame),bytes:frame.length}]};
 const manifest=JSON.stringify(seq);
 content.displayName='비나리';content.background.sequence={id:seq.officialRequestId,sha256:hash(manifest)};
 const row={id:id('a'),revision:1,officialRequestId:id('a'),content};
 assert.equal(validTitleMeta(content),true);
 assert.equal(Object.hasOwn(unityTitleMeta(row,24).buttons[0],'sound'),false);
 content.buttons[0].sound={asset:effect,volume:.6};
 assert.equal(validTitleMeta(content),true);
 assert.deepEqual(unityTitleMeta(row,24).buttons[0].sound,{file:'Art/enter.wav',volume:.6});
 assert.equal(Object.hasOwn(unityTitleMeta(row,24).buttons[1],'sound'),false);
 const request=async()=>({manifest,sha256:hash(manifest),sequence:seq});
 const opts={request,read:async url=>url===titleUrls.effect(effect)?wave:frame};
 const made=await downloadTitlePackage(row,opts);
 const zip=Buffer.from(await made.blob.arrayBuffer());
 assert.ok(zip.includes('Art/enter.wav'));assert.equal(zip.includes('Art/quit.wav'),false);
 await assert.rejects(()=>downloadTitlePackage(row,{request,read:async url=>url===titleUrls.effect(effect)?Uint8Array.of(6):frame}),/MEDIA_PIN_CHANGED/);
 content.buttons[0].sound={asset:{...effect,id:'audio.import.'+'a'.repeat(64)},volume:.6};
 assert.equal(validTitleMeta(content),false);
});
