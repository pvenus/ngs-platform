import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {accessSync,createReadStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';

const chrome=process.env.CHROME_BIN;
function available(){try{accessSync(chrome);return true;}catch{return false;}}
test('Prop document Markdown, multi-image design links, and Story document links use official requests',{skip:!available()},async t=>{
 const profile=await mkdtemp(join(tmpdir(),'prop-document-'));t.after(()=>rm(profile,{recursive:true,force:true}));
 const html=`<!doctype html><meta charset="utf-8"><aside id="tools"></aside><ul id="items"></ul><section id="detail"></section><p id="result">running</p>
 <script type="module">
 import {mountPropDocuments} from '/prop-document-ui.mjs';
 import {mountStoryWorkspace} from '/story-workspace-ui.mjs';
 import {propDocumentFolderDeletePayload} from '/prop-folder-delete-contract.mjs';
 const id=x=>'request.official.'+x.repeat(64),docId=id('a'),storyId=id('b'),otherId=id('c');
 const get=x=>document.getElementById(x),detail=get('detail'),sent=[],deleted=[],dialog=()=>document.querySelector('dialog[open]');
 const base=(storyId,title,markdown)=>({schemaVersion:'ngs.story-metadata.v1',projectId:'binari',storyId,title,
  officialRequestId:storyId,revision:1,intent:'문서 의도',markdown});
 const doc={...base(docId,'태항아리 문서','# 태항아리 개요'),propDocument:{imagePropIds:[]}};
 const story={...base(storyId,'스토리','# 한밤의 굿'),propDocumentReferences:[docId],propReferences:['ritual-jar']};
 const rows=[doc,{...base(otherId,'다른 문서','# 다른 개요'),propDocument:{imagePropIds:[]}}];
 const props=[{propId:'ritual-jar',title:'온전한 태항아리'},{propId:'broken-jar',title:'깨진 태항아리'},
  {propId:'cracked-variant',title:'금 간 변형',sourceProp:{propId:'ritual-jar'}},
  {propId:'chipped-variant',title:'이 빠진 변형',sourceProp:{propId:'ritual-jar'}}];
 let lifetime=new AbortController();
 const args=()=>({items:get('items'),tools:get('tools'),detail,projectId:'binari',signal:lifetime.signal,
  navigate:x=>'/?'+new URLSearchParams(x),
  request:async path=>{
   const u=new URL(path,location.href);
   if(u.pathname==='/api/prop-workspace'){
    const prop=props.find(row=>row.propId===u.searchParams.get('propId'));
    return prop?{prop:{...prop,media:{detail:{mediaType:'image/png',url:'/api/prop-workspace?detail='+prop.propId},pixel:{mediaType:'image/png',url:'/api/prop-workspace?pixel='+prop.propId}}}}:{props};
   }
   return u.searchParams.get('view')==='prop-documents'?{rows}:{stories:[story],variants:[]};
  },
  deleteItem:async row=>{deleted.push(propDocumentFolderDeletePayload(row));return {accepted:true};},
  submit:async cmd=>{sent.push(cmd);return Response.json({status:'queued',queueId:'ngs.local.00000000-0000-4000-8000-000000000000'},{status:202});}});
 const check=(value,label)=>{if(!value)throw Error(label);};
 const will=async f=>{for(let i=0;i<50&&!f();i++)await new Promise(r=>setTimeout(r,16));return f();};
 const button=(root,name)=>[...root.querySelectorAll('button')].find(x=>x.textContent===name||x.getAttribute('aria-label')===name);
 try{
  await mountPropDocuments({...args(),item:docId});
  check(detail.querySelector('.concept-markdown h4')?.textContent==='태항아리 개요','Markdown rendered');
  const edit=button(get('tools'),'목록 편집');check(edit&&!edit.disabled,'document edit control enabled');
  edit.click();get('items').querySelector('[aria-label="다른 문서 선택"]').click();
  button(get('tools'),'선택 삭제 (1)').click();
  check(dialog()?.textContent.includes('연결된 프랍 이미지는 삭제하지 않습니다'),'non-cascade confirmation');
  button(dialog(),'삭제 요청').click();
  check(await will(()=>deleted.length===1&&!dialog())&&
   deleted[0].target.root==='canonical-files/binari/prop-documents'&&deleted[0].target.path===otherId&&
   deleted[0].expected.officialRequestId===otherId&&deleted[0].expected.revision===1,'selected document exact file delete pin');
  button(get('tools'),'프랍 문서 추가').click();
  dialog().querySelector('input').value='새 문서';dialog().querySelector('textarea').value='분리 생성';
  button(dialog(),'생성 요청 보내기').click();
  check(await will(()=>sent.length===1&&!dialog())&&sent[0].payload.source===null,'generate type or shape');
  const regen=button(detail,'개요 재생성'),glyph=control=>control?.querySelector('svg path')?.getAttribute('d');
  check(glyph(regen)==='M12 3H5v18h14V12M12 3v5h3M8 13h4m-4 4h7M19 3l.9 2.1L22 6l-2.1.9L19 9l-.9-2.1L16 6l2.1-.9Z'&&regen.title==='개요 재생성','prop document sparkle icon');
  check(glyph(edit)!==glyph(regen),'edit and regeneration icons must differ');
  const refresh=get('tools').querySelector('[aria-label="목록 새로고침"]');
  check(glyph(refresh)==='M20 4v5h-5m5 0a8 8 0 1 0 .5 5','refresh keeps the circular arrow');
  regen.click();
  dialog().querySelector('textarea').value='기존 본문 보완';
  button(dialog(),'재생성 요청 보내기').click();
  check(await will(()=>sent.length===2&&!dialog())&&sent[1].payload.source.officialRequestId===docId,'exact regeneration pin');
  detail.querySelector('#prop-document-tab-image').click();
  check(await will(()=>button(detail,'프랍 설계 참조 추가')),'image reference actions');
  button(detail,'프랍 설계 참조 추가').click();
  check(await will(()=>dialog()?.querySelectorAll('[type=checkbox]').length===2),'root-only published image picker '+(dialog()?.textContent??'no dialog'));
  for(const c of dialog().querySelectorAll('[type=checkbox]'))c.click();
  button(dialog(),'추가 요청 보내기').click();
  check(await will(()=>sent.length===3&&!dialog()),'link images');
  check(sent[2].payload.imagePropIds.join(',')==='ritual-jar,broken-jar'&&sent[2].payload.source.id===docId,'exact multiple image IDs');
  doc.propDocument.imagePropIds=[...sent[2].payload.imagePropIds,'cracked-variant','chipped-variant'];
  lifetime.abort();lifetime=new AbortController();
  await mountPropDocuments({...args(),item:docId,propDocumentTab:'image',propDocumentImage:'cracked-variant'});
  check(await will(()=>detail.querySelector('img')?.src.endsWith('detail=ritual-jar')),'legacy variant resolves to the source portrait');
  check(detail.querySelectorAll('.cinematic-animation-list li a').length===2&&!detail.textContent.includes('금 간 변형')
   &&sent.length===3&&doc.propDocument.imagePropIds.length===4,'grouping should not migrate or duplicate saved references');
  button(detail,'목록 편집').click();
  check(await will(()=>detail.querySelector('[aria-label="온전한 태항아리 선택"]:not([hidden])')),'unlink published group');
  detail.querySelector('[aria-label="온전한 태항아리 선택"]').click();
  button(detail,'선택 연결 해제 (1)').click();
  check(dialog()?.textContent.includes('기존 변형 참조도 해제'),'confirmation explains grouped unlink');
  if(dialog())button(dialog(),'연결 해제 요청')?.click();
  check(await will(()=>sent.length===4)&&sent[3].payload.imagePropIds.join(',')==='broken-jar','unlink uses metadata replacement');
  lifetime.abort();lifetime=new AbortController();
  await mountStoryWorkspace({...args(),item:storyId,storyTab:'props',storyVariant:docId});
  check(await will(()=>detail.querySelector('.concept-markdown h4')?.textContent==='태항아리 개요'),'Story links to prop document Markdown');
  check(!detail.querySelector('img')&&!detail.textContent.includes('ritual-jar'),'Story must not load direct design reference');
  button(detail,'프랍 문서 참조 추가').click();
  check(await will(()=>dialog()?.querySelectorAll('[type=checkbox]').length===1),'only unused doc in Story picker');
  dialog().querySelector('[type=checkbox]').click();button(dialog(),'추가 요청 보내기').click();
  check(await will(()=>sent.length===5)&&sent[4].requestType==='story.update'&&
   sent[4].payload.propDocumentReferences.join(',')===[docId,otherId].join(',')&&!('propReferences' in sent[4].payload),'Story update only links documents');
  get('result').textContent='PASS';
 }catch(e){get('result').textContent='FAIL '+e.stack.replaceAll(String.fromCharCode(10),' ');}finally{lifetime.abort();}
 </script>`;
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html);}
  if(path==='/api/prop-workspace'){res.setHeader('Content-Type','image/png');return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+b1uoAAAAASUVORK5CYII=','base64'));}
  if(!/^\/[a-z0-9-]+\.mjs$/.test(path))return res.writeHead(404).end();
  res.setHeader('Content-Type','text/javascript; charset=utf-8');
  createReadStream(new URL('../build'+path,import.meta.url)).on('error',()=>res.end()).pipe(res);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const {stdout}=await promisify(execFile)(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run',
  '--user-data-dir='+profile,'--virtual-time-budget=6000','--dump-dom','http://127.0.0.1:'+server.address().port+'/'],{timeout:25000});
 assert.match(stdout,/<p id="result">PASS<\/p>/,stdout.match(/<p id="result">.*?<\/p>/)?.[0]);
});
