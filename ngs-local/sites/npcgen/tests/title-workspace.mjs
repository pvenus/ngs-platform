import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {titleDefaults,titleEntryFraming,titleFrameTicks,titleType,titlePath,validTitleGenerate,validTitleMeta,validTitlePublication} from '../build/title-contract.mjs';
import {validWorkspaceMapAssemblyCommand,admitWorkspaceMapAssembly} from '../build/workspace-map-assembly-admission.mjs';
import {dispatchWorkspaceRead} from '../build/workspace-read-registry.mjs';
import {downloadTitlePackage,titleUrls} from '../build/title-package.mjs';
import {sha256Hex} from '../build/browser-sha256.mjs';

const official=x=>'request.official.'+x.repeat(64),hash=x=>x.repeat(64),enc=new TextEncoder();
const defaults=()=>{
 const content=titleDefaults();Object.assign(content,{displayName:'비나리 프롤로그'});
 content.background.sequence={id:official('1'),sha256:hash('a')};
 return {id:official('9'),revision:2,officialRequestId:official('8'),content};
};
test('title creation and revision update share strict immutable pin/asset contracts',async()=>{
 const row=defaults(),create={schemaVersion:'ngs.title-generate.v1',projectId:'binari',title:row.content.displayName,intent:'타이틀 씬을 준비합니다.',content:row.content};
 assert(validTitlePublication(row,row.id));assert(validTitleGenerate(create));
 assert(validWorkspaceMapAssemblyCommand(titleType,create));
 const update={schemaVersion:'ngs.file-update.v1',projectId:'binari',target:{root:'canonical-files/binari/ui/titles',path:row.id,kind:'metadata'},
  expected:{revision:row.revision,officialRequestId:row.officialRequestId},content:row.content};
 assert(validWorkspaceMapAssemblyCommand('file.update',update));
 const read=()=>assert.fail('published title authoring uses backend authoritative pins, not a startup replica lookup');
 await admitWorkspaceMapAssembly({command:{requestType:titleType,payload:create},read});
 await admitWorkspaceMapAssembly({command:{requestType:'file.update',payload:update},read});
 for(const [key,value] of Object.entries({framePercent:-1,loopFolder:'../unsafe',fadeSeconds:Infinity,sequence:{id:official('1'),sha256:'bad'}})){
  assert.equal(validTitleMeta({...row.content,background:{...row.content.background,[key]:value}}),false);
 }
 const ticks=Array.from({length:45},(_,i)=>i);
 for(const [ratio,frames] of [[0,1],[1,2],[30,14],[50,23],[100,45]]){
  const out=titleFrameTicks(ticks,45,ratio);assert.equal(out.length,45);assert.equal(new Set(out).size,frames);
  assert.equal(out[0],0);assert.equal(out.at(-1),ratio?44:0);
 }
});
test('catalog reads only its UI-scoped published titles and validates before returning',async()=>{
 const row=defaults(),p={
 listChildren:async path=>{assert.equal(path,'ui/titles');return [{name:row.id,kind:'directory'}];},
 readBytes:async path=>{assert.equal(path,'ui/titles/'+row.id+'/metadata.json');return enc.encode(JSON.stringify(row));}
 };
 const input={pathname:titlePath,query:new URLSearchParams({projectId:'binari'}),openProject:async id=>{assert.equal(id,'binari');return p;},
  authorize:async (id,resource)=>id==='binari'&&resource==='ui-assets'};
 assert.deepEqual(await dispatchWorkspaceRead(input),{json:{titles:[{id:row.id,revision:2,displayName:row.content.displayName}]}});
 input.query.set('id',row.id);assert.deepEqual(await dispatchWorkspaceRead(input),{json:{title:row}});
 await assert.rejects(()=>dispatchWorkspaceRead({...input,authorize:()=>false}),{status:403});
});
test('ZIP export preserves exact published media, raw manifest and Unity metadata based on the saved revision',async t=>{
 const root=await mkdtemp(join(tmpdir(),'title-export-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const row=defaults(),frame=enc.encode('png-test-bytes'),seq={officialRequestId:row.content.background.sequence.id,
  masterFps:24,frameCount:1,frames:[{index:0,bytes:frame.length,sha256:await sha256Hex(frame)}]};
 const manifest=JSON.stringify(seq)+'\n';row.content.background.sequence.sha256=await sha256Hex(enc.encode(manifest));
 row.content.background.framePercent=0;
 const request=async url=>{assert.equal(url,titleUrls.sequence(seq.officialRequestId));return {sequence:seq,manifest,sha256:row.content.background.sequence.sha256};};
 const result=await downloadTitlePackage(row,{request,read:async url=>{assert.equal(url,titleUrls.frame(seq.officialRequestId,0));return frame;}});
 assert.match(result.name,/-r2\.zip$/);const zip=join(root,'package.zip');await writeFile(zip,new Uint8Array(await result.blob.arrayBuffer()));
 const unpack=execFileSync('python3',['-B','-c',`from zipfile import ZipFile
import json, sys, hashlib
with ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 assert z.read("Frames/Loop/0000.png")==b"png-test-bytes"
 assert z.read("Frames/Loop/sequence.json")==b'{"sequence":'+sys.argv[2].encode()+b'}'
 id=json.loads(z.read("package.json")); assert len(id["files"])==4
 for f in id["files"]: assert hashlib.sha256(z.read(f["path"])).hexdigest()==f["sha256"]
 m=json.loads(z.read("title.json")); assert m["background"]["framePercent"]==0 and m["nextScene"]==""
 print(m["id"])`,zip,manifest]).toString();
 assert.match(unpack,/^title-9{32}/);
 await assert.rejects(()=>downloadTitlePackage(row,{request,read:async()=>enc.encode('other')}),/PIN_CHANGED/);
});

test('entry fit supports immediate and three-second transitions but never waits for identical or omitted fit',()=>{
 const instant={fit:'cover',entryFit:'contain',entryFitSeconds:0,entryFitCurve:'smooth'};
 const tween={...instant,entryFitSeconds:3};
 assert.deepEqual(titleEntryFraming(instant,0,false),{ratio:0,waiting:false});
 assert.deepEqual(titleEntryFraming(instant,0,true),{ratio:1,waiting:false});
 assert.deepEqual(titleEntryFraming(instant,1,true),{ratio:1,waiting:false});
 assert.deepEqual(titleEntryFraming(tween,0,true),{ratio:0,waiting:true});
 assert.deepEqual(titleEntryFraming(tween,1.5,true),{ratio:.5,waiting:true});
 assert.deepEqual(titleEntryFraming(tween,3,true),{ratio:1,waiting:false});
 assert.deepEqual(titleEntryFraming({...tween,entryFit:'cover'},0,true),{ratio:0,waiting:false});
 assert.deepEqual(titleEntryFraming({fit:'cover',entryFitSeconds:3},0,true),{ratio:0,waiting:false});
});
