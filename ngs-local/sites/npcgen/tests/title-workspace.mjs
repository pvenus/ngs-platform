import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {promisify} from 'node:util';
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
 readBytes:async path=>{if(path==='ui/titles/meta/content.json')return null;assert.equal(path,'ui/titles/'+row.id+'/metadata.json');return enc.encode(JSON.stringify(row));}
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


test('UI and Title share paged cards and replica-only refresh in Chromium',{skip:!process.env.CHROME_BIN},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'ui-title-roster-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const fixture=JSON.stringify(defaults());
 const html=`<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/local-project-page.css"></head>
 <body><main class="catalog-roster-workspace"><div class="project-content-heading"><span class="overline">프로젝트</span><h2>섹션 이름</h2></div><div class="catalog-grid"><aside class="catalog-list" id="aside"><div class="concept-category-heading"><span id="tools" hidden></span></div><ul id="items"></ul></aside><section id="detail"></section></div></main><p id="result">RUN</p>
 <script type="module">
 import {mountUiWorkspace} from '/ui-workspace-ui.mjs';
 import {mountTitleWorkspace} from '/title-workspace-ui.mjs';
 const el=id=>document.getElementById(id),items=el('items'),detail=el('detail'),tools=el('tools'),result=el('result');
 const ok=(a,msg)=>{if(!a)throw Error(msg)},abort=new AbortController(),address=location.href;
 const params=new URLSearchParams(location.search),isTitle=params.has('title'),deleteReady=params.has('delete');
 const fixture=${fixture};
 const rows=Array.from({length:32},(_,i)=>({id:'request.official.'+i.toString(16).padStart(64,'0'),title:'리소스 '+i,displayName:'리소스 '+i,revision:1,kind:i%2?'logo':'button',width:20,height:40,origin:'manual',sha256:'a'.repeat(64),...(i===29?{}:{deleteExpected:{sha256:'b'.repeat(64)}})}));
 const selected=rows[30].id;
 let reads=0,details=0,version=1;const deleted=[];
 const request=async url=>{
  const p=new URL(url,location.origin).searchParams;
  if(p.get('id')===selected){details++;return {title:{...fixture,id:selected,revision:version,content:{...fixture.content,displayName:'리소스 30 · 게시 v'+version}}};}
  if(p.has('sequence'))return {sha256:'b'.repeat(64)};
  reads++;
  const items=rows.map(row=>row.id===selected?{...row,title:'리소스 30 · 게시 v'+version,displayName:'리소스 30 · 게시 v'+version,revision:version}:row);
  return isTitle?{titles:items}:{assets:items};
 };
 try{
  await (isTitle?mountTitleWorkspace:mountUiWorkspace)({items,detail,tools,request,submit:()=>{throw Error('unexpected request submission');},
   deleteItem:deleteReady?async row=>{deleted.push(row);}:undefined,projectId:'binari',item:selected,navigate:({item})=>'?item='+item,signal:abort.signal});
  const search=el('aside').querySelector('input[type="search"]'),pager=el('aside').querySelector('.concept-roster-pager');
  const refresh=tools.querySelector('[aria-label="목록 새로고침"]');
  const current=()=>items.querySelector('a[aria-current="page"]');
  ok(search&&pager&&pager.textContent.includes('2 / 2')&&current()?.classList.contains('npc-roster-entry'),'missing selected shared row on page 2');
  ok(getComputedStyle(document.querySelector('.project-content-heading h2')).display==='none','compact heading visible');
  ok(tools.querySelector('.category-roster-create')?.getAttribute('aria-label')===(isTitle?'타이틀 제작':'UI 이미지 생성'),'supported create missing');
  const modify=tools.querySelector('[aria-label="목록 편집"]');
  ok(modify&&modify.disabled!==deleteReady,'modify capability state is wrong');
  if(deleteReady){
   ok([...items.querySelectorAll('.catalog-roster-checkbox')].every(b=>b.hidden),'checkboxes initially visible');
   modify.click();
   const pinned=items.querySelector('input[aria-label^="리소스 29 "]'),selectedBox=items.querySelector('input[aria-label^="리소스 30 "]');
   ok(pinned?.disabled&&!pinned.hidden&&selectedBox&&!selectedBox.disabled&&!selectedBox.hidden,'delete eligibility is incorrect');
   selectedBox.click();tools.querySelector('.prop-animation-delete').click();
   for(let i=0;i<50&&!deleted.length;i++)await new Promise(resolve=>setTimeout(resolve,4));
   ok(deleted.length===1&&deleted[0].id===selected&&deleted[0].expected.sha256==='b'.repeat(64),'the common roster did not send the exact deletion pin');
  }
  ok(refresh?.tagName==='BUTTON','refresh navigates instead of rereading the replica');
  ok(isTitle?detail.textContent.includes('Unity 타이틀 패키지 받기')&&detail.textContent.includes('메타 수정'):
   !el('aside').textContent.includes('PNG 등록')&&detail.querySelector('a[download]')?.textContent==='PNG 다운로드','existing detail or removed import action incorrect');
  search.value='리소스 30';search.dispatchEvent(new Event('input'));
  ok(items.querySelectorAll('a').length===1&&pager.textContent.includes('1 / 1')&&pager.querySelector('[data-page=next]').disabled,'search and pager did not update');
  if(!isTitle){
   const type=el('aside').querySelector('select');type.value='logo';type.dispatchEvent(new Event('change'));
   ok(!current(),'UI type filter no longer works');type.value='button';type.dispatchEvent(new Event('change'));
  }
  version=2;refresh.click();
  for(let i=0;i<50&&refresh.disabled;i++)await new Promise(resolve=>setTimeout(resolve,4));
  ok(reads===2&&details===(isTitle?2:0)&&location.href===address,'expected exactly one list refresh and matching title revision read');
  ok(search.value==='리소스 30'&&current()?.textContent.includes('게시 v2')&&detail.textContent.includes('게시 v2'),'refresh lost query, selection, or current detail');
  result.textContent='PASS';
 }catch(e){result.textContent=e.message;}
 </script></body></html>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return;}
  if(!/^\/[a-z0-9-]+\.(mjs|css)$/.test(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 for(const tab of ['ui','title','ui&delete','title&delete']){
  const url='http://127.0.0.1:'+server.address().port+'/?'+tab;
  const {stdout}=await promisify(execFile)(process.env.CHROME_BIN,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
   '--user-data-dir='+profile,'--virtual-time-budget=3500','--dump-dom',url],{timeout:25000,maxBuffer:1024*1024});
  assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
 }
});
