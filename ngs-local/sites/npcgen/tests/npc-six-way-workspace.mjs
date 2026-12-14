import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {npcWorkspaceRead} from '../build/npc-workspace.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const png=txt=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from(txt)]);
const json=value=>Buffer.from(JSON.stringify(value));
test('six-direction original replica reads are exact and excluded from regular portraits and animation source options',async()=>{
 const npc='npc.fixture',prefix='npcs/'+npc+'/',source='named-calm',oid='request.official.'+'a'.repeat(64);
 const input=png('fixture original character');
 const dirs=['n','ne','se','s','sw','nw'],directionBytes=new Map();
 const data=new Map([
  ['npcs/meta/content.json',json({actId:'act.fixture',characterOrder:[npc]})],
  [prefix+'assets/portraits/calm/image.png',input],
 ]);
 const directions={};
 for(const [i,direction] of dirs.entries()){
  const bytes=png('fixture raw direction '+direction);directionBytes.set(direction,bytes);
  directions[direction]={assetId:sha(bytes)+'.png',width:1024+i,height:1500};
  data.set(prefix+'assets/portraits/raw-expansions/'+oid+'/'+source+'/'+direction+'.png',bytes);
 }
 data.set(prefix+'metadata.json',json({id:npc,name:'검증 NPC',role:'인물',kind:'npc',chapters:[],
  planningCategoryOrder:[],namedPortraits:{calm:{name:'차분함',assetId:sha(input)+'.png',officialRequestId:'request.official.'+'b'.repeat(64)}},
  portraitRawExpansions:{[oid]:{[source]:{sourceSha256:sha(input),directions}}}}));
 const openProject=async()=>({
  listFiles:async relative=>[...data].flatMap(([path,bytes])=>path.startsWith(relative+'/')?[{path,size:bytes.length}]:[]),
  readBytes:async file=>data.get(file)??null,
 });
 const read=query=>npcWorkspaceRead({openProject,query,authorize:()=>{}});
 const result=await read(new URLSearchParams({projectId:'binari',npcId:npc}));
 assert.deepEqual(result.json.portraitExpansionStates,[]);
 assert.deepEqual(result.json.i2vPortraits,[]);
 assert.deepEqual(result.json.portraits.map(x=>x.id),['named-portrait/calm']);
 assert.deepEqual(result.json.rawSixWay.map(row=>row.direction),['center',...dirs]);
 for(const item of result.json.rawSixWay.slice(1)){
  const query=new URLSearchParams(item.url.split('?')[1]);
  assert.equal(query.get('sha256'),sha(directionBytes.get(item.direction)));
  assert.deepEqual((await read(query)).bytes,directionBytes.get(item.direction));
  query.set('sha256','0'.repeat(64));
  await assert.rejects(read(query));
 }
});
