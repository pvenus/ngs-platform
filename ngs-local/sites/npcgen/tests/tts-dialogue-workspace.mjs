import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {ttsDialogueType,ttsLinePayload,validTtsDialoguePayload} from '../build/local-audio-workspace.mjs';
import {audioTtsVoiceSummary} from '../build/audio-result-index.mjs';
const oid=ch=>'request.official.'+ch.repeat(64),sha=x=>createHash('sha256').update(x).digest('hex');
const storyId=oid('1'),actorId=oid('2'),id=oid('3'),voiceId=oid('4'),voice={id:voiceId,sha256:'a'.repeat(64)},pin='b'.repeat(64);
const text='문을 여시오. “기다리겠습니다.”',direction='문 너머의 낯선 종소리를 듣고 반 박자 쉰다.';
const actor={actorId,settings:{npcId:'npc.seojin',tts:voice}};
const line={id:'opening',kind:'dialogue',roleId:'hero',text,direction};
const record={storyId,script:{beats:[line]},bindings:{actors:[{roleId:'hero',actorId}]}};

test('Actor-bound dialogue selects exact story and unmodified spoken line, never author-supplied audio',async()=>{
 const payload=await ttsLinePayload(actor,record,pin,line.id);
 assert.equal(ttsDialogueType,'audio.tts.dialogue.generate');
 assert.deepEqual(payload,{schemaVersion:'ngs.audio-tts-dialogue.v1',projectId:'binari',actorId,npcId:'npc.seojin',
  story:{id:storyId,sha256:pin},lineId:line.id,lineTextSha256:sha(text),voice});
 assert.equal(validTtsDialoguePayload({...payload,text}),false);
 const alternate=await ttsLinePayload(actor,record,pin,line.id,'속삭이고 멈춘다.');
 assert.deepEqual(alternate,{...payload,performanceRequest:'속삭이고 멈춘다.'});
 assert.equal(validTtsDialoguePayload({...alternate,performanceRequest:'가'.repeat(1067)}),false);
 assert.equal(validTtsDialoguePayload({...payload,voice:{...voice,id:'../anything'}}),false);
 for(const change of [{bindings:{actors:[]}},{script:{beats:[{...line,kind:'direction'}]}}])
  await assert.rejects(ttsLinePayload(actor,{...record,...change},pin,line.id),/NGS_AUDIO_TTS_PAYLOAD_INVALID/);
});

test('TTS catalogue identifies spoken story output independently from reference voice',()=>{
 const meta={schemaVersion:'ngs.audio-tts-dialogue-result.v1',projectId:'binari',kind:'tts',language:'ko',ttsKind:'dialogue',
  officialRequestId:id,taskId:'workflow.task.'+sha(JSON.stringify([id,'tts_dialogue_generate'])),payloadSha256:pin,generatedAt:2,
  title:'굿판 · opening',actorId,npcId:'npc.seojin',story:{id:storyId,sha256:pin},lineId:line.id,lineTextSha256:sha(text),
  spokenText:text,direction,cue:'quiet apprehension',voice,
  audio:{path:'audio.wav',mimeType:'audio/wav',sha256:pin,bytes:16044,sampleRate:16000,frames:8000,durationSeconds:.5,channels:1,bitsPerSample:16}};
 const output=audioTtsVoiceSummary(meta,id);
 assert.equal(output.ttsKind,'dialogue');assert.equal(output.spokenText,text);assert.equal(output.direction,direction);
 assert.equal(audioTtsVoiceSummary({...meta,performanceRequest:'울음을 참는다.'},id).performanceRequest,'울음을 참는다.');
 assert.equal(output.story.id,storyId);assert.equal(output.lineId,line.id);
 assert.equal(audioTtsVoiceSummary({...meta,spokenText:'바뀐 말'},id),null);
});

test('direct dialogue validates exact Actor/reference and editable optional direction without a story pin',()=>{
 const direct={schemaVersion:'ngs.audio-tts-dialogue.v1',projectId:'binari',mode:'direct',actorId,npcId:'npc.seojin',voice,text,direction};
 assert.ok(validTtsDialoguePayload(direct));
 assert.ok(validTtsDialoguePayload({...direct,direction:''}));
 for(const patch of [{text:'Only English'},{text:'[기쁨] 왔구나'},{text:'가'.repeat(1067)},{story:record},
  {voice:{...voice,sha256:'old'}},{direction:'가'.repeat(1067)},{mode:'story'}])assert.equal(validTtsDialoguePayload({...direct,...patch}),false);
});
