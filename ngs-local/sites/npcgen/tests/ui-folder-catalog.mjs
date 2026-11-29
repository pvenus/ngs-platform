import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {uiWorkspaceRead} from '../build/ui-workspace.mjs';
import {titleWorkspaceRead} from '../build/title-workspace.mjs';
import {titleDefaults} from '../build/title-contract.mjs';

const ID=d=>'request.official.'+d.repeat(64);
const enc=v=>new TextEncoder().encode(JSON.stringify(v));
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const read=async(reader,files,id)=>{
 const project={
  readBytes:async path=>files.get(path)??null,
  head:async path=>files.has(path)?{size:files.get(path).length}:null,
  listChildren:async()=>{throw Error('published catalog should not enumerate group');},
 };
 return (await reader({query:new URLSearchParams({projectId:'binari',...(id?{id}:{})}),
  openProject:async()=>project,authorize:async()=>true})).json;
};

test('published UI index is authoritative and exact manifest pins fail closed',async()=>{
 const id=ID('1'),unlisted=ID('9'),root='ui/assets/';
 const asset=new Uint8Array(64);
 const art={schemaVersion:'ngs.ui-asset-result.v1',projectId:'binari',officialRequestId:id,kind:'logo',title:'sample',
  sha256:sha(asset),bytes:asset.length,width:1,height:1,origin:'manual',designSha256:null};
 const manifest=enc(art);
 const catalog={schemaVersion:'ngs.ui-folder-catalog.v1',group:'assets',itemIds:[id],entries:{[id]:{sha256:sha(manifest)}}};
 const files=new Map([[root+'meta/content.json',enc(catalog)],[root+id+'/manifest.json',manifest],[root+id+'/asset.png',asset],
  [root+unlisted+'/manifest.json',enc({...art,officialRequestId:unlisted})],[root+unlisted+'/asset.png',asset]]);
 assert.deepEqual((await read(uiWorkspaceRead,files)).assets.map(x=>x.id),[id]);
 await assert.rejects(read(uiWorkspaceRead,files,unlisted),{status:404});
 files.set(root+id+'/manifest.json',enc({...art,title:'tamper'}));
 await assert.rejects(read(uiWorkspaceRead,files,id),{status:503});
});

test('published title index uses exact head bytes and refuses partially synchronized revisions',async()=>{
 const id=ID('2'),root='ui/titles/';
 const content=titleDefaults();content.displayName='테스트 타이틀';
 content.background.sequence={id:ID('3'),sha256:'a'.repeat(64)};
 const body={id,revision:1,officialRequestId:id,content};
 const raw=enc(body);
 const files=new Map([[root+'meta/content.json',enc({schemaVersion:'ngs.ui-folder-catalog.v1',group:'titles',
  itemIds:[id],entries:{[id]:{sha256:sha(raw)}}})],[root+id+'/metadata.json',raw]]);
 assert.deepEqual((await read(titleWorkspaceRead,files,id)).title,body);
 files.delete(root+id+'/metadata.json');
 await assert.rejects(read(titleWorkspaceRead,files),{status:503});
});
