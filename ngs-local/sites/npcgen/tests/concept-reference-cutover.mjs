import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {soundGuideIds} from '../build/concept-reference-roles.mjs';
import {soundConceptOptions} from '../build/local-audio-workspace.mjs';
import {propDesignPin} from '../build/prop-design-pin.mjs';

const sha=body=>createHash('sha256').update(body).digest('hex');
const json=value=>Buffer.from(JSON.stringify(value));
const rid=ch=>'request.official.'+ch.repeat(64);
function metadata(id,title,text){
 return json({id,title,updatedAt:23,officialRequestId:rid('c'),revision:2,intent:'modify',markdownSha256:sha(text)});
}

test('mapped audio accepts only the verified replacements even when the old group still exists',()=>{
 const [a,b]=soundGuideIds,targets={[a]:rid('a'),[b]:rid('b')};
 const options=soundConceptOptions({projectId:'binari',tab:'concept',groups:[{id:'group.sound'}],
  items:[{id:a,label:'Legacy',groupId:'group.sound'},{id:rid('a'),label:'New'}]},targets);
 assert.deepEqual(options,[{id:rid('a'),label:'New'}]);
});

test('mapped prop proof ignores the old catalog and never falls back if its new digest is stale',async()=>{
 const prop='category.add.26710502f5713d99018b77a29384d5da',targets={expression:rid('a'),[prop]:rid('b')};
 const expression=Buffer.from([
  '<!-- ngs/category:{"id":"expression","fieldIds":["visualStyle","visualProhibitions"]} -->',
  '<!-- ngs/field:{"id":"visualStyle"} -->','```text','{"schemaVersion":"ngs.character-style-contract.v1"}','```',
  '<!-- ngs/field:{"id":"visualProhibitions"} -->','```text','{"schemaVersion":"ngs.character-style-constraints.v1"}','```','',
 ].join('\n'));
 const body=Buffer.from('# 프랍 디자인 설계\n\n## 형태와 식별\n형태\n## 재료와 색\n색\n## 상태 사이의 일관성\n상태\n## 납품과 검수\n검수\n');
 const map=new Map([['concept/meta/content.json',Buffer.from('{old')],
  ['concept/'+rid('a')+'/metadata.json',metadata(rid('a'),'표현 기준',expression)],
  ['concept/'+rid('b')+'/metadata.json',metadata(rid('b'),'프랍 디자인 설계',body)],
  ['concept/'+rid('a')+'/content.md',expression],['concept/'+rid('b')+'/content.md',body]]);
 const accesses=[];
 const open=()=>({readBytes:async path=>{accesses.push(path);return map.get(path)??null;}});
 assert.match((await propDesignPin(open,'binari',targets)).designContextSha256,/^[a-f0-9]{64}$/u);
 assert(!accesses.includes('concept/meta/content.json'));
 map.set('concept/'+rid('b')+'/content.md',Buffer.from('stale'));
 await assert.rejects(propDesignPin(open,'binari',targets),{status:503});
});
